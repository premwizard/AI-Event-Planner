"""Starts and ends the questions asked about an event. assistant_views.py shows them."""

import uuid

from sqlalchemy import delete, exists, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.errors import AppError
from app.core.rate_limit import count_use
from app.core.settings import Settings
from app.models.assistant import AssistantProposal, AssistantRun, AssistantSource
from app.models.base import utc_now
from app.models.document import Document
from app.models.enums import ProposalStatus, RunStatus
from app.models.workspace import Workspace
from app.schemas.assistant import QuestionIn, RunOut
from app.services.assistant_views import STOPPED, oldest_running, show_runs, unsaved_failure
from app.services.document_failures import AI_NOT_SET_UP
from app.services.events import get_event
from app.services.search import FoundPassage
from app.services.stages import check_active

# Running in one workspace at the same time. One event has at most one.
RUNNING_AT_ONCE = 2

HAS_PROPOSALS = exists().where(AssistantProposal.run_id == AssistantRun.id)
HAS_PENDING = HAS_PROPOSALS.where(AssistantProposal.status == ProposalStatus.PENDING)


async def start_run(
    session: AsyncSession,
    workspace: Workspace,
    event_id: uuid.UUID,
    data: QuestionIn,
    settings: Settings,
    *,
    ready: bool,
) -> AssistantRun:
    """Stores the question, or refuses it. The caller commits once it can really be answered, so
    that a question without a place is neither stored nor counted."""
    event = await get_event(session, workspace.id, event_id)
    check_active(event.stage)
    if not ready:
        raise AppError(409, AI_NOT_SET_UP, "The assistant needs an AI key, and none is set up")

    # Two questions at the same moment are counted one after the other, in every API process.
    # key_share lets other rows of the workspace be added meanwhile.
    lock = select(Workspace.id).where(Workspace.id == workspace.id)
    await session.execute(lock.with_for_update(key_share=True))
    mine = AssistantRun.workspace_id == workspace.id
    query = select(AssistantRun.id).where(mine, AssistantRun.request_id == data.request_id)
    if await session.scalar(query):
        raise AppError(409, "question_repeated", "This question was already asked")

    oldest = oldest_running(settings.answer_timeout_seconds)
    running = list(
        await session.scalars(
            select(AssistantRun.event_id).where(
                mine, AssistantRun.status == RunStatus.RUNNING, AssistantRun.created_at > oldest
            )
        )
    )
    if event_id in running or len(running) >= RUNNING_AT_ONCE:
        message = "Another question is being answered. Wait for it, then ask again"
        raise AppError(409, "question_running", message)

    failed = or_(
        AssistantRun.status == RunStatus.FAILED,
        (AssistantRun.status == RunStatus.RUNNING) & (AssistantRun.created_at <= oldest),
    )
    # They have nothing to show. One with a suggestion stays, as that can still be approved.
    await session.execute(
        delete(AssistantRun)
        .where(mine, AssistantRun.event_id == event_id, failed, ~HAS_PROPOSALS)
        .execution_options(synchronize_session=False)
    )
    run = AssistantRun(
        workspace_id=workspace.id,
        event_id=event_id,
        request_id=data.request_id,
        question=data.question,
    )
    session.add(run)
    await count_use(session, workspace.id, "question", settings.questions_per_hour)
    await session.flush()
    return run


async def end_run(
    sessions: async_sessionmaker[AsyncSession],
    run: AssistantRun,
    status: RunStatus,
    *,
    answer: str | None = None,
    failure: str | None = None,
    sources: dict[int, FoundPassage] | None = None,
) -> RunOut:
    """Saves how it ended, and returns it as the screen shows it."""
    async with sessions() as session:
        mine = (AssistantRun.workspace_id == run.workspace_id, AssistantRun.id == run.id)
        result = await session.execute(
            update(AssistantRun)
            # Only once: the cleanup may have ended it already.
            .where(*mine, AssistantRun.status == RunStatus.RUNNING)
            .values(status=status, answer=answer, failure=failure, updated_at=utc_now())
            .execution_options(synchronize_session=False)
        )
        if result.rowcount and sources:
            await _add_sources(session, run, sources)
        await session.commit()
        stored = await session.scalar(select(AssistantRun).where(*mine))
        # Gone when the event was deleted meanwhile.
        return (await show_runs(session, [stored]))[0] if stored else unsaved_failure(run, STOPPED)


async def _add_sources(
    session: AsyncSession, run: AssistantRun, sources: dict[int, FoundPassage]
) -> None:
    # A document may have been deleted during the answer. The lock keeps the others until the end.
    ids = {passage.document_id for passage in sources.values()}
    query = select(Document.id).where(
        Document.workspace_id == run.workspace_id, Document.id.in_(ids)
    )
    there = set(await session.scalars(query.with_for_update(read=True, key_share=True)))
    session.add_all(
        AssistantSource(
            workspace_id=run.workspace_id,
            run_id=run.id,
            document_id=passage.document_id,
            page=passage.page,
            number=number,
            quote=passage.text,
        )
        for number, passage in sources.items()
        if passage.document_id in there
    )


async def is_decided(session: AsyncSession, run_id: uuid.UUID) -> bool:
    """Whether a waiting run has nothing left to wait for."""
    query = select(AssistantRun.id).where(
        AssistantRun.id == run_id, AssistantRun.status == RunStatus.WAITING, ~HAS_PENDING
    )
    return await session.scalar(query) is not None


async def close_decided(session: AsyncSession, *only: uuid.UUID) -> int:
    """Ends waiting runs whose suggestions are all decided: the given ones, or every one."""
    query = update(AssistantRun).where(AssistantRun.status == RunStatus.WAITING, ~HAS_PENDING)
    if only:
        query = query.where(AssistantRun.id.in_(only))
    result = await session.execute(
        query.values(status=RunStatus.DONE, updated_at=utc_now()).execution_options(
            synchronize_session=False
        )
    )
    await session.commit()
    return result.rowcount
