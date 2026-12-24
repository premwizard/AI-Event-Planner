"""What the worker does with an uploaded document: read its text, then what it says.

Every step saves its result, and a step that is already done is skipped. So a job that was
stopped halfway can simply run again.
"""

import uuid
from dataclasses import dataclass

from langchain_core.language_models import BaseChatModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.ai.embedding import Embedder
from app.ai.models import AIError
from app.ai.quote_extraction import extract_quote
from app.jobs.queue import enqueue_indexing
from app.models.document import Document, DocumentPage
from app.models.enums import DocumentKind, DocumentStatus
from app.models.event import Event
from app.models.vendor_quote import VendorQuote
from app.services.document_failures import (
    AI_BUSY,
    AI_NOT_SET_UP,
    EVENT_CLOSED,
    FILE_MISSING,
    INTERRUPTED,
)
from app.services.document_text import (
    DocumentError,
    Interrupted,
    Limits,
    PageText,
    read_document_async,
)
from app.services.quote_drafts import draft_quote
from app.services.stages import ACTIVE_STAGES
from app.services.storage import FolderStorage

UNFINISHED = (DocumentStatus.QUEUED, DocumentStatus.READING)


class EventClosed(Exception):
    """A draft for a completed or cancelled event could never be checked or removed."""


class TryLater(Exception):
    """The job queue runs the job again after a wait."""


@dataclass(frozen=True)
class Tools:
    """What a job needs from outside. Made once per worker, or by a test."""

    sessions: async_sessionmaker[AsyncSession]
    storage: FolderStorage
    model: BaseChatModel | None
    embedder: Embedder | None = None


async def _unfinished(session: AsyncSession, document_id: uuid.UUID) -> Document | None:
    """Locked. None when it was deleted, or finished by an earlier run."""
    # The event first, as requests do it. The other way round, the two could wait on each other.
    event = select(Document.event_id).where(Document.id == document_id).scalar_subquery()
    await session.execute(
        select(Event.id).where(Event.id == event).with_for_update(read=True, key_share=True)
    )
    query = select(Document).where(Document.id == document_id).with_for_update()
    document = await session.scalar(query)
    return document if document and document.status in UNFINISHED else None


async def set_state(
    tools: Tools, document_id: uuid.UUID, status: DocumentStatus, failure: str | None = None
) -> Document | None:
    async with tools.sessions() as session:
        document = await _unfinished(session, document_id)
        if document is None:
            return None
        document.status = status
        # While reading, the reason of the last wait stays visible.
        if status != DocumentStatus.READING:
            document.failure = failure
        await session.commit()
        return document


async def process_document(tools: Tools, document_id: uuid.UUID, last_try: bool) -> None:
    document = await set_state(tools, document_id, DocumentStatus.READING)
    if document is None:
        return
    try:
        await _read(tools, document)
        return
    except DocumentError as error:
        reason = error.code
    except FileNotFoundError:
        reason = FILE_MISSING
    except EventClosed:
        reason = EVENT_CLOSED
    except Interrupted:
        reason = INTERRUPTED
    except AIError as error:
        reason = error.code
    if reason in (AI_BUSY, INTERRUPTED) and not last_try:
        # Only the wait for the service is explained; an interruption is over in seconds.
        shown = AI_BUSY if reason == AI_BUSY else None
        await set_state(tools, document_id, DocumentStatus.QUEUED, shown)
        # Raised here and not above, because the queue logs what an error came from, and the
        # provider's message can quote the document.
        raise TryLater
    await set_state(tools, document_id, DocumentStatus.FAILED, reason)


async def _read(tools: Tools, document: Document) -> None:
    pages = await _saved_pages(tools, document) or await _read_text(tools, document)
    if pages is None:
        return
    if document.kind == DocumentKind.QUOTE:
        await _read_quote(tools, document, pages)
    else:
        await set_state(tools, document.id, DocumentStatus.READY)


async def _saved_pages(tools: Tools, document: Document) -> list[PageText]:
    async with tools.sessions() as session:
        query = (
            select(DocumentPage.number, DocumentPage.text)
            .where(
                DocumentPage.workspace_id == document.workspace_id,
                DocumentPage.document_id == document.id,
            )
            .order_by(DocumentPage.number)
        )
        return [PageText(number, text) for number, text in await session.execute(query)]


async def _read_text(tools: Tools, document: Document) -> list[PageText] | None:
    """None when it was deleted meanwhile, so that its text goes nowhere."""
    data = await tools.storage.open(document.storage_key)
    pages = await read_document_async(data, Limits())
    async with tools.sessions() as session:
        current = await _unfinished(session, document.id)
        if current is None:
            return None
        current.page_count = len(pages)
        current.unread_pages = [page.number for page in pages if page.unread]
        session.add_all(
            DocumentPage(
                workspace_id=document.workspace_id,
                document_id=document.id,
                number=page.number,
                text=page.text,
            )
            for page in pages
        )
        # With the pages, so that a quote the AI could not read can still be searched.
        await enqueue_indexing(session, document.id)
        await session.commit()
    return pages


async def _check_open(session: AsyncSession, document: Document) -> None:
    stage = await session.scalar(select(Event.stage).where(Event.id == document.event_id))
    # Without an event the document is gone too, which the next step notices.
    if stage is not None and stage not in ACTIVE_STAGES:
        raise EventClosed


async def _read_quote(tools: Tools, document: Document, pages: list[PageText]) -> None:
    # Before the model, so that a cancelled event's papers are not sent anywhere.
    async with tools.sessions() as session:
        await _check_open(session, document)
    if tools.model is None:
        # The text is saved, so the planner can type the quote in beside it.
        raise AIError(AI_NOT_SET_UP)
    reading = await extract_quote(tools.model, pages)
    async with tools.sessions() as session:
        current = await _unfinished(session, document.id)
        if current is None:
            return
        await _check_open(session, document)
        # The planner may have typed it in while the model was reading.
        typed = select(VendorQuote.id).where(VendorQuote.document_id == document.id)
        if await session.scalar(typed) is None:
            session.add(draft_quote(reading, current, pages))
        current.status = DocumentStatus.READY
        current.failure = None
        await session.commit()
