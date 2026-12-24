"""Runs the queued jobs. Start it next to the API: python -m app.jobs.worker

Any number can run at once. SIGTERM and Ctrl+C let the running jobs finish first, however often
they are sent. The wait has no limit of its own, because the steps of a job have theirs. The
longest is the call to the AI, so a host should allow a little more than AI_TIMEOUT_SECONDS before
it kills the worker. If it does kill one, another worker picks the job up again.
"""

import asyncio
import contextlib
import logging
import signal
from datetime import UTC, datetime

from langchain_core.language_models import BaseChatModel
from procrastinate.exceptions import ConnectorException
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

import app.jobs.tasks  # noqa: F401  Registers the jobs.
from app.ai.embedding import Embedder, build_embedder
from app.ai.models import build_model
from app.core.database import create_engine, create_session_factory
from app.core.event_loop import new_event_loop
from app.core.logging import configure_logging
from app.core.settings import Settings, get_settings
from app.jobs.queue import connector_for, queue
from app.services.assistant_cleanup import clean_up
from app.services.document_processing import Tools
from app.services.storage import FolderStorage

logger = logging.getLogger("app")

# A worker reports every ten seconds. Silent for this long means that it is gone.
SILENT_SECONDS = 30
RECOVER_EVERY_SECONDS = 15
CLEAN_EVERY_SECONDS = 3600


async def recover_jobs(jobs) -> None:
    """Queue again what a killed worker was doing."""
    for job in await jobs.job_manager.get_stalled_jobs(seconds_since_heartbeat=SILENT_SECONDS):
        # Another worker may have done this first.
        with contextlib.suppress(ConnectorException):
            await jobs.job_manager.retry_job(job)


async def _keep_recovering(jobs) -> None:
    while True:
        try:
            await recover_jobs(jobs)
        except ConnectorException as error:
            # The database is away for a moment. The next round tries again.
            logger.warning("recovery_failed", extra={"error": type(error).__name__})
        await asyncio.sleep(RECOVER_EVERY_SECONDS)


async def _keep_cleaning(sessions: async_sessionmaker[AsyncSession], answer_timeout: float) -> None:
    while True:
        try:
            await clean_up(sessions, answer_timeout)
        except SQLAlchemyError as error:
            logger.warning("cleanup_failed", extra={"error": type(error).__name__})
        await asyncio.sleep(CLEAN_EVERY_SECONDS)


async def _run_jobs(jobs, at_once: int, tools: Tools, wait: bool) -> None:
    while True:
        await jobs.run_worker_async(
            concurrency=at_once,
            wait=wait,
            # Finished work leaves the table small. Failed jobs stay for a look.
            delete_jobs="successful",
            additional_context={"tools": tools},
            install_signal_handlers=False,
        )
        # Without waiting it misses the jobs that its last jobs added.
        if wait or not await _has_ready_jobs(jobs):
            return


async def _has_ready_jobs(jobs) -> bool:
    now = datetime.now(UTC)
    waiting = await jobs.job_manager.list_jobs_async(status="todo")
    return any(job.scheduled_at is None or job.scheduled_at <= now for job in waiting)


async def run_worker(
    settings: Settings,
    model: BaseChatModel | None,
    embedder: Embedder | None = None,
    *,
    wait: bool = True,
) -> None:
    """With wait=False it stops when the queue is empty, which is what tests need."""
    engine = create_engine(settings)
    tools = Tools(
        sessions=create_session_factory(engine, settings),
        storage=FolderStorage(settings.storage_folder),
        model=model,
        embedder=embedder,
    )
    try:
        with queue.replace_connector(connector_for(settings.database_url)) as jobs:
            async with jobs.open_async():
                beside = [
                    asyncio.create_task(_keep_recovering(jobs)),
                    asyncio.create_task(
                        _keep_cleaning(tools.sessions, settings.answer_timeout_seconds)
                    ),
                ]
                try:
                    await _run_jobs(jobs, settings.worker_jobs, tools, wait)
                finally:
                    for task in beside:
                        task.cancel()
                    await asyncio.gather(*beside, return_exceptions=True)
    finally:
        await engine.dispose()


async def _start(model: BaseChatModel | None) -> None:
    settings = get_settings()
    # Only the worker downloads the embedding model. The API uses it once it is there.
    embedder = build_embedder(settings, may_download=True)
    await run_worker(settings, model or build_model(settings), embedder)


def _stop_on_request(loop: asyncio.AbstractEventLoop, work: asyncio.Task) -> None:
    """The first request cancels the work, which the queue takes as: finish the running jobs."""
    asked = False

    def stop(*_) -> None:
        nonlocal asked
        # A second cancel would break off the jobs that the first one is waiting for.
        if not asked:
            asked = True
            loop.call_soon_threadsafe(work.cancel)

    # Set for each signal, and not left to asyncio: it does not listen to Ctrl+C in a process that
    # was started with Ctrl+C ignored, as a shell script does for a command that ends in "&".
    for name in ("SIGINT", "SIGTERM", "SIGBREAK"):
        if hasattr(signal, name):
            signal.signal(getattr(signal, name), stop)


def main(model: BaseChatModel | None = None) -> None:
    """A model can be passed in by a test. Normally the settings decide."""
    configure_logging()
    with asyncio.Runner(loop_factory=new_event_loop) as runner:
        loop = runner.get_loop()
        work = loop.create_task(_start(model))
        _stop_on_request(loop, work)
        logger.info("worker_started")
        with contextlib.suppress(asyncio.CancelledError):
            loop.run_until_complete(work)
    logger.info("worker_stopped")


if __name__ == "__main__":
    main()
