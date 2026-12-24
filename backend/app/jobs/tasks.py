"""The jobs themselves. Each hands its ids to a service, which does the work."""

import logging
import uuid

from procrastinate import JobContext, RetryStrategy

from app.jobs.queue import DELETE_FILES, READ_DOCUMENT, queue
from app.models.enums import DocumentStatus
from app.services.document_failures import INTERRUPTED
from app.services.document_processing import TryLater, process_document, set_state

logger = logging.getLogger("app")

MAX_TRIES = 6
# Waits of 4 and 16 seconds, then 1, 4 and 17 minutes: enough for a per-minute limit to pass.
RETRY = RetryStrategy(max_attempts=MAX_TRIES - 1, exponential_wait=4)


@queue.task(name=READ_DOCUMENT, retry=RETRY, pass_context=True)
async def read_document(context: JobContext, document_id: str) -> None:
    tools, id = context.additional_context["tools"], uuid.UUID(document_id)
    tries_before = context.job.attempts
    if tries_before >= MAX_TRIES:
        # Only a job whose worker kept disappearing gets this far.
        await set_state(tools, id, DocumentStatus.FAILED, INTERRUPTED)
        return
    last_try = tries_before >= MAX_TRIES - 1
    try:
        await process_document(tools, id, last_try)
    except TryLater:
        raise
    except Exception as error:
        logger.error("job_failed", extra={"error": type(error).__name__}, exc_info=error)
        if not last_try:
            raise
        # Otherwise the planner would see "reading" for ever.
        await set_state(tools, id, DocumentStatus.FAILED, INTERRUPTED)


@queue.task(name=DELETE_FILES, retry=RETRY, pass_context=True)
async def delete_files(context: JobContext, storage_keys: list[str]) -> None:
    for key in storage_keys:
        await context.additional_context["tools"].storage.delete(key)
