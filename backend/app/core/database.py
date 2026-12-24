from collections.abc import AsyncIterator

from fastapi import Request
from sqlalchemy import Connection, event
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import Session, SessionTransaction

from app.core.settings import Settings

CONNECT_ARGS = {
    # A transaction pooler cannot keep prepared statements between transactions.
    "prepare_threshold": None,
    # Fail quickly when the server is unreachable instead of holding the request open.
    "connect_timeout": 5,
}


class TimeoutSession(Session):
    """A session whose every transaction limits statement time and reads times as UTC."""


@event.listens_for(TimeoutSession, "after_begin")
def prepare_transaction(
    session: Session, transaction: SessionTransaction, connection: Connection
) -> None:
    # SET LOCAL lasts for one transaction, so it is safe behind a connection pooler.
    milliseconds = int(session.info["statement_timeout_ms"])
    # Postgres returns timestamps in the server's zone unless told otherwise.
    # Both settings are sent together to keep it to one round trip.
    connection.exec_driver_sql(
        f"SET LOCAL statement_timeout = {milliseconds}; SET LOCAL timezone = 'UTC'"
    )


def create_engine(settings: Settings) -> AsyncEngine:
    # Creating an engine opens no connection, so the app can start while the database is down.
    return create_async_engine(
        settings.database_url,
        pool_size=settings.db_pool_size,
        max_overflow=settings.db_max_overflow,
        # A long queue only adds delay; answer "busy" while the caller is still waiting.
        pool_timeout=settings.db_pool_timeout_seconds,
        pool_pre_ping=True,
        # Keeps query values out of error messages.
        hide_parameters=True,
        connect_args=CONNECT_ARGS,
    )


def create_session_factory(
    bind: AsyncEngine | AsyncConnection, settings: Settings
) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(
        bind,
        # Objects stay readable after commit; async code cannot reload them implicitly.
        expire_on_commit=False,
        sync_session_class=TimeoutSession,
        info={"statement_timeout_ms": settings.statement_timeout_ms},
    )


def get_sessions(request: Request) -> async_sessionmaker[AsyncSession]:
    """For work that opens a session only when it needs one, such as beside a slow model."""
    return request.app.state.sessions


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    """One session per request. Services commit; anything uncommitted is rolled back."""
    async with request.app.state.sessions() as session:
        yield session
