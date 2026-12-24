"""Ends what nobody finished: old suggestions, runs of a stopped server, and saved graphs."""

from datetime import timedelta

from sqlalchemy import text, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.checkpoints import SCHEMA
from app.models.assistant import AssistantRun
from app.models.base import utc_now
from app.models.enums import RunStatus
from app.services.assistant_runs import close_decided
from app.services.assistant_views import STOPPED
from app.services.proposals import expire_proposals

# An answer that reaches its time limit still has to be saved.
SAVING = timedelta(minutes=1)
CHECKPOINT_TABLES = ("checkpoint_writes", "checkpoint_blobs", "checkpoints")


async def clean_up(sessions: async_sessionmaker[AsyncSession], answer_timeout: float) -> None:
    """Safe to run twice, and in several workers at once."""
    async with sessions() as session:
        await expire_proposals(session)
        await close_decided(session)
        await _end_stale_runs(session, answer_timeout)
        await _delete_checkpoints(session)


async def _end_stale_runs(session: AsyncSession, answer_timeout: float) -> None:
    oldest = utc_now() - timedelta(seconds=answer_timeout) - SAVING
    await session.execute(
        update(AssistantRun)
        .where(AssistantRun.status == RunStatus.RUNNING, AssistantRun.created_at <= oldest)
        .values(status=RunStatus.FAILED, failure=STOPPED, updated_at=utc_now())
        .execution_options(synchronize_session=False)
    )
    await session.commit()


async def _delete_checkpoints(session: AsyncSession) -> None:
    """Also those of deleted runs. A run is always stored before its first checkpoint."""
    for table in CHECKPOINT_TABLES:
        await session.execute(
            text(
                f"DELETE FROM {SCHEMA}.{table} WHERE NOT EXISTS (SELECT FROM assistant_runs "
                "WHERE id::text = thread_id AND status IN (:running, :waiting))"
            ),
            {"running": RunStatus.RUNNING, "waiting": RunStatus.WAITING},
        )
        await session.commit()
