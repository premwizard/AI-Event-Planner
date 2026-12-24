"""The jobs themselves. Each hands its ids to a service, which does the work."""

import logging
import uuid

from procrastinate import BaseRetryStrategy, JobContext, RetryDecision, RetryStrategy
from procrastinate.jobs import Job

from app.ai.embedding import EmbeddingUnavailable
from app.jobs.queue import DELETE_FILES, INDEX_DOCUMENT, READ_DOCUMENT, queue
from app.models.enums import DocumentStatus
from app.services.document_failures import INTERRUPTED
from app.services.document_processing import TryLater, process_document, set_state
from app.services.passages import index_document as index_passages

logger = logging.getLogger("app")

MAX_TRIES = 6
# Waits of 4 and 16 seconds, then 1, 4 and 17 minutes: enough for a per-minute limit to pass.
RETRY = RetryStrategy(max_attempts=MAX_TRIES - 1, exponential_wait=4)
# After the last try only the result is saved. These runs are for when the database is away then.
SAVE_TRIES = 5


class ReadingRetry(BaseRetryStrategy):
    def get_retry_decision(self, *, exception: BaseException, job: Job) -> RetryDecision | None:
        if job.attempts < MAX_TRIES - 1:
            return RETRY.get_retry_decision(exception=exception, job=job)
        if job.attempts < MAX_TRIES - 1 + SAVE_TRIES:
            return RetryDecision(retry_in={"minutes": 1})
        return None


@queue.task(name=READ_DOCUMENT, retry=ReadingRetry(), pass_context=True)
async def read_document(context: JobContext, document_id: str) -> None:
    tools, id = context.additional_context["tools"], uuid.UUID(document_id)
    tries_before = context.job.attempts
    if tries_before >= MAX_TRIES:
        # Its worker kept disappearing, or the result of the last try could not be saved.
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


@queue.task(name=INDEX_DOCUMENT, retry=RETRY, pass_context=True)
async def index_document(context: JobContext, document_id: str) -> None:
    tools = context.additional_context["tools"]
    try:
        await index_passages(tools.sessions, tools.embedder, uuid.UUID(document_id))
    except EmbeddingUnavailable:
        # Tried again, as the download may work later. After the last try keywords have to do,
        # until app/jobs/reindex.py is run.
        if context.job.attempts < MAX_TRIES - 1:
            raise


@queue.task(name=DELETE_FILES, retry=RETRY, pass_context=True)
async def delete_files(context: JobContext, storage_keys: list[str]) -> None:
    for key in storage_keys:
        await context.additional_context["tools"].storage.delete(key)
