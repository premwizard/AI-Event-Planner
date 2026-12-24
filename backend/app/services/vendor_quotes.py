"""Vendor quotes: reading, typing, correcting, confirming and choosing them."""

import uuid

from sqlalchemy import func, select, tuple_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.core.pagination import decode_cursor, encode_cursor, read_page
from app.jobs.queue import enqueue_file_deletion
from app.models.document import Document
from app.models.enums import DocumentKind, DocumentStatus, QuoteStatus
from app.models.vendor_quote import VendorQuote, VendorQuoteItem
from app.models.workspace import Workspace
from app.schemas.fields import utc_today
from app.schemas.vendor_quote import (
    VendorQuoteCreate,
    VendorQuoteFields,
    VendorQuoteIn,
    VendorQuoteItemIn,
)
from app.services.chosen_quotes import Overlap, overlap_of
from app.services.documents import lock_document
from app.services.events import get_event
from app.services.price_builder import selected_quotes
from app.services.quote_checks import QuoteProblem, check_quote, currency_problem
from app.services.stages import check_active
from app.services.tasks import open_event

MAX_QUOTES = 100
REQUEST_CONSTRAINT = "uq_vendor_quotes_workspace_id_request_id"
# The fields that are copied as they are, and that a source can belong to.
FIELDS = (
    "vendor_name",
    "total",
    "tax_included",
    "tax_amount",
    "deposit",
    "expires_on",
    "currency",
    "terms",
    "notes",
)


def problems_of(quote: VendorQuote, workspace: Workspace) -> list[QuoteProblem]:
    return check_quote(quote, utc_today(), workspace.currency)


def quote_changed() -> AppError:
    message = "This quote was changed somewhere else. Load it again before you change it"
    return AppError(409, "quote_changed", message)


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


def _check_currency(quote: VendorQuote, workspace: Workspace) -> None:
    """Nothing is converted, so another currency must never enter the price."""
    if message := currency_problem(quote, workspace.currency):
        raise AppError(409, "currency_differs", message)


def _change(quote: VendorQuote, data: VendorQuoteFields, workspace: Workspace) -> None:
    sources, currency_changed = dict(quote.sources), False
    for name in FIELDS:
        if name == "currency" and name not in data.model_fields_set:
            # An older caller does not know the field, and must not remove a warning unseen.
            continue
        value = getattr(data, name)
        if name == "currency" and (value is None or value != quote.currency):
            # Any answer, also "the workspace's own", replaces what was read.
            sources.pop(name, None)
        if getattr(quote, name) != value:
            setattr(quote, name, value)
            # What was read there no longer explains the value.
            if name in sources and not sources[name]["verified"]:
                del sources[name]
            currency_changed |= name == "currency"
    quote.sources = sources
    if currency_changed and quote.selected:
        _check_currency(quote, workspace)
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
    # Locked, so the same request sent twice waits here and then finds the first one's quote.
    event = await get_event(session, workspace.id, event_id, lock=True)
    if saved := await _saved_before(session, workspace.id, data.request_id):
        return saved
    check_active(event.stage)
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
        request_id=data.request_id,
        version=1,
        status=QuoteStatus.DRAFT,
        selected=False,
        sources={},
        items=[],
    )
    _change(quote, data, workspace)
    try:
        async with session.begin_nested():
            session.add(quote)
    except IntegrityError as error:
        if error.orig.diag.constraint_name != REQUEST_CONSTRAINT:
            raise
        # The same id was used for two events at once, and the other one was first.
        return await _saved_before(session, workspace.id, data.request_id)
    await session.commit()
    return quote


async def _saved_before(
    session: AsyncSession, workspace_id: uuid.UUID, request_id: uuid.UUID | None
) -> VendorQuote | None:
    if request_id is None:
        return None
    query = select(VendorQuote).where(
        VendorQuote.workspace_id == workspace_id, VendorQuote.request_id == request_id
    )
    return await session.scalar(query)


async def _take_document(
    session: AsyncSession, workspace_id: uuid.UUID, event_id: uuid.UUID, document_id: uuid.UUID
) -> None:
    """The planner reads it, so the worker no longer has to."""
    document: Document = await lock_document(session, workspace_id, document_id)
    if document.event_id != event_id or document.kind != DocumentKind.QUOTE:
        raise AppError(404, "document_not_found", "Document not found")
    taken = select(VendorQuote.id).where(VendorQuote.document_id == document_id)
    if quote_id := await session.scalar(taken):
        message = "This document already has a quote"
        raise AppError(409, "document_has_quote", message, [{"quote_id": quote_id}])
    document.status, document.failure = DocumentStatus.READY, None


async def update_quote(
    session: AsyncSession, workspace: Workspace, quote_id: uuid.UUID, data: VendorQuoteIn
) -> VendorQuote:
    quote = await _open_quote(session, workspace.id, quote_id)
    _check_version(quote, data.version)
    # No half-changed quote is ever sent to the database while it is being checked.
    with session.no_autoflush:
        _change(quote, data, workspace)
        quote.version += 1
    await session.commit()
    return quote


def check_choice(quote: VendorQuote, workspace: Workspace) -> None:
    """Only checked amounts in the workspace's own currency may enter the price."""
    if quote.status != QuoteStatus.CONFIRMED:
        raise AppError(409, "quote_not_confirmed", "Check and confirm this quote first")
    _check_currency(quote, workspace)


def _check_version(quote: VendorQuote, version: int | None) -> None:
    """Older callers send no version, and are not checked."""
    if version is not None and version != quote.version:
        raise quote_changed()


async def choose_quote(
    session: AsyncSession,
    workspace: Workspace,
    quote_id: uuid.UUID,
    selected: bool,
    version: int | None = None,
) -> tuple[VendorQuote, Overlap]:
    """Leaves the commit to the caller, who may have more to save with it."""
    quote = await _open_quote(session, workspace.id, quote_id)
    _check_version(quote, version)
    if selected:
        check_choice(quote, workspace)
    quote.selected = selected
    # Sends the choice to the database first, so that this quote is among them.
    chosen = await selected_quotes(session, workspace.id, quote.event_id)
    return quote, overlap_of(quote, chosen)


async def select_quote(
    session: AsyncSession, workspace: Workspace, quote_id: uuid.UUID, selected: bool
) -> tuple[VendorQuote, Overlap]:
    """Choosing changes the event's live price. Saved client quotes stay as they were."""
    quote, overlap = await choose_quote(session, workspace, quote_id, selected)
    await session.commit()
    return quote, overlap


async def delete_quote(session: AsyncSession, workspace_id: uuid.UUID, quote_id: uuid.UUID) -> None:
    """Its document goes too, because the planner sees them as one thing."""
    quote = await _open_quote(session, workspace_id, quote_id)
    if quote.document_id is not None:
        document = await lock_document(session, workspace_id, quote.document_id)
        await enqueue_file_deletion(session, [document.storage_key])
        await session.delete(document)
    await session.delete(quote)
    await session.commit()
