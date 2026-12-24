"""Where the assistant's graph waits for the planner. The tables come from our own migrations."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool
from sqlalchemy import make_url

from app.core.settings import Settings

# The schema made by the migration.
SCHEMA = "assistant"


@asynccontextmanager
async def open_checkpoints(settings: Settings) -> AsyncIterator[AsyncPostgresSaver]:
    """The library cannot use SQLAlchemy's connections, so it gets a few of its own."""
    url = make_url(settings.database_url).set(drivername="postgresql")
    pool = AsyncConnectionPool(
        url.render_as_string(hide_password=False),
        # None until one is needed, so the API also starts while the database is down.
        min_size=0,
        max_size=2,
        timeout=settings.db_pool_timeout_seconds,
        open=False,
        # Replaces connections that a restarted server has dropped.
        check=AsyncConnectionPool.check_connection,
        kwargs={
            "autocommit": True,
            "row_factory": dict_row,
            "prepare_threshold": None,
            "connect_timeout": 5,
            "options": f"-c search_path={SCHEMA} -c statement_timeout="
            f"{settings.statement_timeout_ms}",
        },
    )
    await pool.open()
    try:
        yield AsyncPostgresSaver(pool)
    finally:
        await pool.close()
