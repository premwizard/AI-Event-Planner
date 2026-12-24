"""Uploaded files: accepting, listing, trying again and deleting them."""

import asyncio
import hashlib
import unicodedata
import uuid

from sqlalchemy import Row, func, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.core.pagination import decode_cursor, encode_cursor, read_page
from app.core.rate_limit import count_use
from app.core.settings import Settings
from app.jobs.queue import enqueue_file_deletion, enqueue_reading
from app.models.document import Document, DocumentPage
from app.models.enums import DocumentKind, DocumentStatus, QuoteStatus
from app.models.vendor_quote import VendorQuote
from app.services.document_text import DocumentError, Limits, check_upload
from app.services.events import get_event
from app.services.stages import check_active
from app.services.storage import FolderStorage, new_key
from app.services.tasks import open_event

LIMITS = Limits()
MAX_DOCUMENTS = 200
CONTENT_TYPES = {"pdf": "application/pdf", "text": "text/plain; charset=utf-8"}


def safe_filename(name: str | None) -> str:
    """The last part of the name, without anything that could steer a download."""
    last = (name or "").replace("\\", "/").rsplit("/", 1)[-1]
    kept = "".join(c for c in last if unicodedata.category(c)[0] != "C" and c not in '"<>:|?*')
    return kept.strip(" .")[-200:] or "Document"


def _examine(data: bytes) -> tuple[str, str]:
    """The content type and the hash, both from the bytes. The claimed type is ignored."""
    try:
        return CONTENT_TYPES[check_upload(data, LIMITS)], hashlib.sha256(data).hexdigest()
    except DocumentError as error:
        raise AppError(422, error.code, error.message) from None


async def add_document(
    session: AsyncSession,
    storage: FolderStorage,
    settings: Settings,
    workspace_id: uuid.UUID,
    event_id: uuid.UUID,
    kind: DocumentKind,
    filename: str | None,
    data: bytes,
) -> Document:
    """Stores the file and queues the reading of it. The reply does not wait for that."""
    event = await get_event(session, workspace_id, event_id)
    check_active(event.stage)
    # Counted before the look at the file, because looking at a refused one takes work too.
    await count_use(session, workspace_id, "upload", settings.uploads_per_hour)
    # Saved first, so no connection is held while the file is examined and written.
    await session.commit()
    # In a thread, because a large file would hold up everyone else's requests.
    content_type, content_hash = await asyncio.to_thread(_examine, data)

    document = Document(
        # Known before the row is saved, because the job needs it.
        id=uuid.uuid4(),
        workspace_id=workspace_id,
        event_id=event_id,
        kind=kind,
        filename=safe_filename(filename),
        content_type=content_type,
        size=len(data),
        content_hash=content_hash,
        storage_key=new_key(workspace_id),
        status=DocumentStatus.QUEUED,
    )
    await storage.save(document.storage_key, data)
    try:
        kept = await _add_row(session, document)
    except BaseException:
        await storage.delete(document.storage_key)
        raise
    if kept.storage_key != document.storage_key:
        await storage.delete(document.storage_key)
    return kept


async def _add_row(session: AsyncSession, document: Document) -> Document:
    """Returns the earlier document instead when this exact file is already on the event."""
    await open_event(session, document.workspace_id, document.event_id)
    mine = (
        Document.workspace_id == document.workspace_id,
        Document.event_id == document.event_id,
    )
    same = (Document.kind == document.kind, Document.content_hash == document.content_hash)
    # A second press of the button must not give two quotes.
    query = select(Document).where(*mine, *same).limit(1).with_for_update()
    if existing := await session.scalar(query):
        if existing.status == DocumentStatus.FAILED:
            await _start_again(session, existing, document.storage_key)
        return existing
    if await session.scalar(select(func.count()).select_from(Document).where(*mine)) >= (
        MAX_DOCUMENTS
    ):
        raise AppError(409, "too_many_documents", f"An event can have {MAX_DOCUMENTS} documents")
    session.add(document)
    # In one transaction, so there is never a file that nobody will read.
    await enqueue_reading(session, document.id)
    await session.commit()
    return document


async def _start_again(session: AsyncSession, document: Document, new_file: str) -> None:
    """The planner sent it again, and the stored file may be what was missing."""
    await enqueue_file_deletion(session, [document.storage_key])
    document.storage_key = new_file
    await _queue_again(session, document)


async def _queue_again(session: AsyncSession, document: Document) -> None:
    document.status = DocumentStatus.QUEUED
    document.failure = None
    await enqueue_reading(session, document.id)
    await session.commit()


def _with_quote_id(workspace_id: uuid.UUID):
    return (
        select(Document, VendorQuote.id)
        .outerjoin(
            VendorQuote,
            (VendorQuote.document_id == Document.id)
            & (VendorQuote.workspace_id == Document.workspace_id),
        )
        .where(Document.workspace_id == workspace_id)
    )


async def list_documents(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    event_id: uuid.UUID,
    cursor: str | None,
    limit: int,
) -> tuple[list[Row], str | None]:
    """Newest first, each with the id of its quote."""
    await get_event(session, workspace_id, event_id)
    query = _with_quote_id(workspace_id).where(Document.event_id == event_id)
    if cursor is not None:
        query = query.where(tuple_(Document.created_at, Document.id) < decode_cursor(cursor))
    query = query.order_by(Document.created_at.desc(), Document.id.desc())
    return await read_page(
        session.execute, query, limit, lambda last: encode_cursor(last[0].created_at, last[0].id)
    )


async def get_document(
    session: AsyncSession, workspace_id: uuid.UUID, document_id: uuid.UUID
) -> tuple[Document, uuid.UUID | None]:
    query = _with_quote_id(workspace_id).where(Document.id == document_id)
    row = (await session.execute(query)).one_or_none()
    if row is None:
        # The same answer for another workspace's document, so its existence stays private.
        raise AppError(404, "document_not_found", "Document not found")
    return row[0], row[1]


async def read_pages(
    session: AsyncSession, workspace_id: uuid.UUID, document_id: uuid.UUID
) -> list[DocumentPage]:
    await get_document(session, workspace_id, document_id)
    query = (
        select(DocumentPage)
        .where(DocumentPage.workspace_id == workspace_id, DocumentPage.document_id == document_id)
        .order_by(DocumentPage.number)
    )
    return list(await session.scalars(query))


async def lock_document(
    session: AsyncSession, workspace_id: uuid.UUID, document_id: uuid.UUID
) -> Document:
    """The document as it is now, for a change. Its event is locked first, as everywhere."""
    document, _ = await get_document(session, workspace_id, document_id)
    await open_event(session, workspace_id, document.event_id)
    query = select(Document).where(
        Document.id == document_id, Document.workspace_id == workspace_id
    )
    fresh = await session.scalar(query.with_for_update().execution_options(populate_existing=True))
    if fresh is None:
        raise AppError(404, "document_not_found", "Document not found")
    return fresh


async def retry_document(
    session: AsyncSession, settings: Settings, workspace_id: uuid.UUID, document_id: uuid.UUID
) -> Document:
    document = await lock_document(session, workspace_id, document_id)
    if document.status != DocumentStatus.FAILED:
        raise AppError(409, "document_not_failed", "Only a document that failed can be tried again")
    # Every try can use the AI service, so it counts like an upload.
    await count_use(session, workspace_id, "upload", settings.uploads_per_hour)
    await _queue_again(session, document)
    return document


async def delete_document(
    session: AsyncSession, workspace_id: uuid.UUID, document_id: uuid.UUID
) -> None:
    """An unchecked draft goes with its document. A confirmed quote stays."""
    document = await lock_document(session, workspace_id, document_id)
    quote = await session.scalar(
        select(VendorQuote).where(
            VendorQuote.workspace_id == workspace_id, VendorQuote.document_id == document.id
        )
    )
    if quote and quote.status == QuoteStatus.DRAFT:
        await session.delete(quote)
    await enqueue_file_deletion(session, [document.storage_key])
    await session.delete(document)
    await session.commit()
