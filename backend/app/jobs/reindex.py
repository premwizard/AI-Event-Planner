"""Queues the documents that search does not know yet, or knows by another model's vectors.

For documents from before search existed, and after a change of EMBEDDING_MODEL. The worker does
the work. Run in backend/:  uv run python -m app.jobs.reindex
"""

import asyncio

from sqlalchemy import exists, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.database import create_engine, create_session_factory
from app.core.event_loop import new_event_loop
from app.core.settings import get_settings
from app.jobs.queue import enqueue_indexing
from app.models.document import Document, DocumentPage
from app.services.passages import without_passages


async def queue_documents(
    sessions: async_sessionmaker[AsyncSession], model_name: str | None
) -> int:
    """How many were queued. Queueing one twice is harmless: the second job finds it done."""
    async with sessions() as session:
        was_read = exists().where(DocumentPage.document_id == Document.id)
        query = select(Document.id).where(was_read, without_passages(model_name))
        ids = list(await session.scalars(query.order_by(Document.created_at, Document.id)))
        for id_ in ids:
            await enqueue_indexing(session, id_)
        await session.commit()
        return len(ids)


async def _run() -> int:
    settings = get_settings()
    engine = create_engine(settings)
    try:
        sessions = create_session_factory(engine, settings)
        return await queue_documents(sessions, settings.embedding_model.strip() or None)
    finally:
        await engine.dispose()


def main() -> None:
    count = asyncio.run(_run(), loop_factory=new_event_loop)
    print(f"Documents queued: {count}. The worker prepares them for search.")


if __name__ == "__main__":
    main()
