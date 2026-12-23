"""Saved client quotes: numbered copies of a price that never change."""

import uuid
from decimal import Decimal

from sqlalchemy import Row, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.core.pagination import decode_cursor, encode_cursor, read_page
from app.models.client_quote import ClientQuote
from app.models.enums import ChargeKind
from app.models.event import Event
from app.models.workspace import Workspace
from app.schemas.pricing import ClientQuotePrint, PriceBreakdown, QuoteSnapshot, SimilarEventOut
from app.services.events import get_event
from app.services.price_builder import build_price
from app.services.pricing import Basis, PriceResult
from app.services.stages import check_active

# The most that the Numeric(12, 2) total column can hold.
MAX_TOTAL = Decimal("9999999999.99")


def _check_can_be_saved(result: PriceResult) -> None:
    if not result.complete:
        details = [
            {"field": line.category.value, "message": "Enter an amount"}
            for line in result.lines
            if line.basis == Basis.MISSING
        ]
        message = "Enter an amount for every category before saving a quote"
        raise AppError(409, "price_incomplete", message, details)
    if result.total > MAX_TOTAL:
        raise AppError(409, "price_too_large", f"The total must be at most {MAX_TOTAL}")


def _snapshot(workspace: Workspace, event: Event, result: PriceResult) -> dict:
    snapshot = QuoteSnapshot(
        business_name=workspace.business_name,
        currency=workspace.currency,
        client_name=event.client_name,
        event_name=event.name,
        event_type=event.event_type,
        event_date=event.event_date,
        guest_count=event.guest_count,
        charge_kind=event.charge_kind,
        charge_value=event.charge_value,
        client_tax_rate=workspace.client_tax_rate,
        yearly_increase=workspace.yearly_increase,
        price=PriceBreakdown.model_validate(result),
        similar_events=[SimilarEventOut.from_past(past) for past in result.similar],
    )
    # JSON mode writes money as text, so no amount passes through a floating point number.
    return snapshot.model_dump(mode="json")


async def save_client_quote(
    session: AsyncSession,
    workspace: Workspace,
    event_id: uuid.UUID,
    expected_total: Decimal | None = None,
) -> ClientQuote:
    # The lock makes a second save wait, so it counts this version before choosing its own.
    event = await get_event(session, workspace.id, event_id, lock=True)
    # Loaded before the wait for the lock, so its settings may have changed since.
    await session.refresh(workspace)
    check_active(event.stage)
    result = await build_price(session, workspace, event)
    _check_can_be_saved(result)
    if expected_total is not None and result.total != expected_total:
        # The client would be offered an amount that the planner has not seen.
        message = "The price has changed. Check it again before saving the quote"
        raise AppError(409, "price_changed", message)

    latest = await session.scalar(
        select(func.max(ClientQuote.version)).where(
            ClientQuote.workspace_id == workspace.id, ClientQuote.event_id == event.id
        )
    )
    quote = ClientQuote(
        workspace_id=workspace.id,
        event_id=event.id,
        version=(latest or 0) + 1,
        total=result.total,
        snapshot=_snapshot(workspace, event, result),
    )
    session.add(quote)
    await session.commit()
    return quote


async def list_client_quotes(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    event_id: uuid.UUID,
    cursor: str | None,
    limit: int,
) -> tuple[list[Row], str | None]:
    """Newest version first. Only the summary columns are read, not the snapshots."""
    # An unknown event is a 404, not an empty list.
    event = await get_event(session, workspace_id, event_id)
    own = (ClientQuote.workspace_id == workspace_id, ClientQuote.event_id == event.id)
    query = select(
        ClientQuote.id, ClientQuote.version, ClientQuote.total, ClientQuote.created_at
    ).where(*own)
    if cursor is not None:
        # Versions are the exact order; server clocks may disagree about creation times.
        _, last_id = decode_cursor(cursor)
        last_version = await session.scalar(
            select(ClientQuote.version).where(*own, ClientQuote.id == last_id)
        )
        if last_version is None:
            message = "The page cursor does not belong to this list. Start from the first page"
            raise AppError(400, "invalid_cursor", message)
        query = query.where(ClientQuote.version < last_version)
    query = query.order_by(ClientQuote.version.desc())
    return await read_page(
        session.execute, query, limit, lambda last: encode_cursor(last.created_at, last.id)
    )


async def get_client_quote(
    session: AsyncSession, workspace_id: uuid.UUID, quote_id: uuid.UUID
) -> ClientQuote:
    query = select(ClientQuote).where(
        ClientQuote.workspace_id == workspace_id, ClientQuote.id == quote_id
    )
    quote = await session.scalar(query)
    if quote is None:
        # The same answer for another workspace's quote, so its existence stays private.
        raise AppError(404, "client_quote_not_found", "Client quote not found")
    return quote


def print_view(quote: ClientQuote) -> ClientQuotePrint:
    """Built from the snapshot alone, field by field, so nothing internal slips through."""
    saved = QuoteSnapshot.model_validate(quote.snapshot)
    hidden = saved.charge_kind == ChargeKind.MARKUP
    return ClientQuotePrint(
        business_name=saved.business_name,
        client_name=saved.client_name,
        event_name=saved.event_name,
        event_date=saved.event_date,
        guest_count=saved.guest_count,
        currency=saved.currency,
        services=[line.category for line in saved.price.lines],
        planning_fee=None if hidden else saved.price.fee,
        tax=saved.price.tax,
        total=saved.price.total,
        version=quote.version,
        created_at=quote.created_at,
    )
