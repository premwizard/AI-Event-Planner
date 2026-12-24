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

from langchain_core.language_models import BaseChatModel
from procrastinate.exceptions import ConnectorException

import app.jobs.tasks  # noqa: F401  Registers the jobs.
from app.ai.models import build_model
from app.core.database import create_engine, create_session_factory
from app.core.event_loop import new_event_loop
from app.core.logging import configure_logging
from app.core.settings import Settings, get_settings
from app.jobs.queue import connector_for, queue
from app.services.document_processing import Tools
from app.services.storage import FolderStorage

logger = logging.getLogger("app")

# A worker reports every ten seconds. Silent for this long means that it is gone.
SILENT_SECONDS = 30
RECOVER_EVERY_SECONDS = 15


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


async def run_worker(settings: Settings, model: BaseChatModel | None, *, wait: bool = True) -> None:
    """With wait=False it stops when the queue is empty, which is what tests need."""
    engine = create_engine(settings)
    tools = Tools(
        sessions=create_session_factory(engine, settings),
        storage=FolderStorage(settings.storage_folder),
        model=model,
    )
    try:
        with queue.replace_connector(connector_for(settings.database_url)) as jobs:
            async with jobs.open_async():
                recovery = asyncio.create_task(_keep_recovering(jobs))
                try:
                    await jobs.run_worker_async(
                        concurrency=settings.worker_jobs,
                        wait=wait,
                        # Finished work leaves the table small. Failed jobs stay for a look.
                        delete_jobs="successful",
                        additional_context={"tools": tools},
                        install_signal_handlers=False,
                    )
                finally:
                    recovery.cancel()
                    await asyncio.gather(recovery, return_exceptions=True)
    finally:
        await engine.dispose()


async def _start(model: BaseChatModel | None) -> None:
    settings = get_settings()
    await run_worker(settings, model or build_model(settings))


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
