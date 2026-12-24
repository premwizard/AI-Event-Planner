"""Work that is too slow for a request. Jobs are rows in Postgres, run by app/jobs/worker.py.

A job carries ids only and reads the rest itself. It may run twice, so running it again
must change nothing.
"""

import uuid

from procrastinate import App, PsycopgConnector
from sqlalchemy import make_url
from sqlalchemy.ext.asyncio import AsyncSession

# Never opened: a job is added on the connection of the request that needs it.
queue = App(connector=PsycopgConnector())

READ_DOCUMENT = "read_document"
INDEX_DOCUMENT = "index_document"
DELETE_FILES = "delete_files"


def connector_for(database_url: str) -> PsycopgConnector:
    url = make_url(database_url).set(drivername="postgresql")
    # The worker's own few connections: fetching, listening and reporting.
    return PsycopgConnector(
        conninfo=url.render_as_string(hide_password=False),
        min_size=1,
        max_size=4,
        kwargs={"prepare_threshold": None, "connect_timeout": 5},
    )


async def _enqueue(
    session: AsyncSession, name: str, lock: str | None = None, priority: int = 0, **values
) -> None:
    """Adds the job in the caller's transaction, so it exists only if the rows do."""
    await session.flush()
    raw = await (await session.connection()).get_raw_connection()
    task = queue.configure_task(
        name, lock=lock, priority=priority, connection=raw.driver_connection
    )
    await task.defer_async(**values)


async def enqueue_reading(session: AsyncSession, document_id: uuid.UUID) -> None:
    # The lock keeps two jobs from reading one document at the same time.
    lock = f"document:{document_id}"
    await _enqueue(session, READ_DOCUMENT, lock, document_id=str(document_id))


async def enqueue_indexing(session: AsyncSession, document_id: uuid.UUID) -> None:
    lock = f"index:{document_id}"
    # After the reading jobs, because a planner waits for those.
    await _enqueue(session, INDEX_DOCUMENT, lock, priority=-1, document_id=str(document_id))


async def enqueue_file_deletion(session: AsyncSession, storage_keys: list[str]) -> None:
    """The files go only after the rows are really gone, and are not forgotten in a crash."""
    if storage_keys:
        await _enqueue(session, DELETE_FILES, storage_keys=storage_keys)
