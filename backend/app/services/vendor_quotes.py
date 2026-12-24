"""Vendor quotes: reading, typing, correcting, confirming and choosing them."""

import uuid

from sqlalchemy import func, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.core.pagination import decode_cursor, encode_cursor, read_page
from app.jobs.queue import enqueue_file_deletion
from app.models.document import Document
from app.models.enums import DocumentKind, DocumentStatus, QuoteStatus
from app.models.vendor_quote import VendorQuote, VendorQuoteItem
from app.models.workspace import Workspace
from app.schemas.fields import utc_today
from app.schemas.vendor_quote import VendorQuoteCreate, VendorQuoteIn, VendorQuoteItemIn
from app.services.documents import lock_document
from app.services.events import get_event
from app.services.quote_checks import QuoteProblem, check_quote
from app.services.tasks import open_event

MAX_QUOTES = 100
# The fields that are copied as they are, and that a source can belong to.
FIELDS = (
    "vendor_name",
    "total",
    "tax_included",
    "tax_amount",
    "deposit",
    "expires_on",
    "terms",
    "notes",
)


def problems_of(quote: VendorQuote, workspace: Workspace) -> list[QuoteProblem]:
    return check_quote(quote, utc_today(), workspace.currency)


async def list_quotes(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    event_id: uuid.UUID,
    cursor: str | None,
    limit: int,
) -> tuple[list[VendorQuote], str | None]:
    """Newest first."""
    await get_event(session, workspace_id, event_id)
    query = select(VendorQuote).where(
        VendorQuote.workspace_id == workspace_id, VendorQuote.event_id == event_id
    )
    if cursor is not None:
        query = query.where(tuple_(VendorQuote.created_at, VendorQuote.id) < decode_cursor(cursor))
    query = query.order_by(VendorQuote.created_at.desc(), VendorQuote.id.desc())
    return await read_page(
        session.scalars, query, limit, lambda last: encode_cursor(last.created_at, last.id)
    )


async def get_quote(
    session: AsyncSession, workspace_id: uuid.UUID, quote_id: uuid.UUID
) -> VendorQuote:
    quote = await session.scalar(
        select(VendorQuote)
        .where(VendorQuote.workspace_id == workspace_id, VendorQuote.id == quote_id)
        .execution_options(populate_existing=True)
    )
    if quote is None:
        # The same answer for another workspace's quote, so its existence stays private.
        raise AppError(404, "vendor_quote_not_found", "Vendor quote not found")
    return quote


async def _open_quote(
    session: AsyncSession, workspace_id: uuid.UUID, quote_id: uuid.UUID
) -> VendorQuote:
    """A quote that may be changed. Its event is locked, so prices cannot be saved meanwhile."""
    quote = await get_quote(session, workspace_id, quote_id)
    await open_event(session, workspace_id, quote.event_id)
    # Read again, so a change saved while waiting for the lock is seen.
    return await get_quote(session, workspace_id, quote_id)


def _change_items(quote: VendorQuote, items: list[VendorQuoteItemIn]) -> None:
    """Lines keep their id and source. A split line starts with the source of the original."""
    before = {item.id: item for item in quote.items}
    reused, after = set(), []
    for position, data in enumerate(items):
        old = before.get(data.id)
        if old is None or old.id in reused:
            row = VendorQuoteItem(workspace_id=quote.workspace_id, source=old and old.source)
        else:
            row = old
            reused.add(old.id)
        if old is not None and old.amount != data.amount and row.source:
            # The planner's own number needs no warning about where it came from.
            row.source = row.source | {"verified": True}
        row.position = position
        row.category, row.service = data.category, data.service
        row.description, row.amount = data.description, data.amount
        after.append(row)
    quote.items = after


def _change(quote: VendorQuote, data: VendorQuoteIn, workspace: Workspace) -> None:
    sources = dict(quote.sources)
    for name in FIELDS:
        value = getattr(data, name)
        if getattr(quote, name) != value:
            setattr(quote, name, value)
            # What was read there no longer explains the value.
            if name in sources and not sources[name]["verified"]:
                del sources[name]
    quote.sources = sources
    _change_items(quote, data.items)
    # A confirmed quote may be in the price already, so it must stay correct.
    if data.confirm or quote.status == QuoteStatus.CONFIRMED:
        blocking = [problem for problem in problems_of(quote, workspace) if problem.blocking]
        if blocking:
            details = [{"field": p.field, "message": p.message} for p in blocking]
            message = "This quote is not ready to confirm"
            raise AppError(422, "quote_incomplete", message, details)
        quote.status = QuoteStatus.CONFIRMED


async def create_quote(
    session: AsyncSession, workspace: Workspace, event_id: uuid.UUID, data: VendorQuoteCreate
) -> VendorQuote:
    """A quote typed in by hand, alone or beside a document."""
    await open_event(session, workspace.id, event_id)
    mine = (VendorQuote.workspace_id == workspace.id, VendorQuote.event_id == event_id)
    count = select(func.count()).select_from(VendorQuote).where(*mine)
    if await session.scalar(count) >= MAX_QUOTES:
        raise AppError(409, "too_many_quotes", f"An event can have {MAX_QUOTES} vendor quotes")
    if data.document_id is not None:
        await _take_document(session, workspace.id, event_id, data.document_id)
    quote = VendorQuote(
        id=uuid.uuid4(),
        workspace_id=workspace.id,
        event_id=event_id,
        document_id=data.document_id,
        status=QuoteStatus.DRAFT,
        selected=False,
        sources={},
        items=[],
    )
    _change(quote, data, workspace)
    session.add(quote)
    await session.commit()
    return quote


async def _take_document(
    session: AsyncSession, workspace_id: uuid.UUID, event_id: uuid.UUID, document_id: uuid.UUID
) -> None:
    """The planner reads it, so the worker no longer has to."""
    document: Document = await lock_document(session, workspace_id, document_id)
    if document.event_id != event_id or document.kind != DocumentKind.QUOTE:
        raise AppError(404, "document_not_found", "Document not found")
    taken = select(VendorQuote.id).where(VendorQuote.document_id == document_id)
    if await session.scalar(taken):
        raise AppError(409, "document_has_quote", "This document already has a quote")
    document.status, document.failure = DocumentStatus.READY, None


async def update_quote(
    session: AsyncSession, workspace: Workspace, quote_id: uuid.UUID, data: VendorQuoteIn
) -> VendorQuote:
    quote = await _open_quote(session, workspace.id, quote_id)
    # No half-changed quote is ever sent to the database while it is being checked.
    with session.no_autoflush:
        _change(quote, data, workspace)
    await session.commit()
    return quote


async def select_quote(
    session: AsyncSession, workspace: Workspace, quote_id: uuid.UUID, selected: bool
) -> VendorQuote:
    """Choosing changes the event's live price. Saved client quotes stay as they were."""
    quote = await _open_quote(session, workspace.id, quote_id)
    if selected and quote.status != QuoteStatus.CONFIRMED:
        raise AppError(409, "quote_not_confirmed", "Check and confirm this quote first")
    quote.selected = selected
    await session.commit()
    return quote


async def delete_quote(session: AsyncSession, workspace_id: uuid.UUID, quote_id: uuid.UUID) -> None:
    """Its document goes too, because the planner sees them as one thing."""
    quote = await _open_quote(session, workspace_id, quote_id)
    if quote.document_id is not None:
        document = await lock_document(session, workspace_id, quote.document_id)
        await enqueue_file_deletion(session, [document.storage_key])
        await session.delete(document)
    await session.delete(quote)
    await session.commit()
