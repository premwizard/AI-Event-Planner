"""The questions about an event and their answers, for the screen and for the model."""

import uuid
from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.assistant_prompts import Earlier, decision_line
from app.core.settings import Settings
from app.models.assistant import AssistantProposal, AssistantRun, AssistantSource
from app.models.base import utc_now
from app.models.document import Document
from app.models.enums import ProposalStatus, RunStatus
from app.models.passage import DocumentPassage
from app.schemas.assistant import AssistantOut, ProposalOut, RunFailure, RunOut
from app.schemas.search import SourceOut
from app.services.document_failures import AI_BUSY, AI_CUT_OFF, AI_REFUSED, AI_UNREADABLE
from app.services.events import get_event
from app.services.proposals import show_proposals

STOPPED = "stopped"
MESSAGES = {
    AI_BUSY: "The assistant is busy. Try again shortly.",
    AI_REFUSED: "The AI service did not accept the key or the model name. Check both settings.",
    AI_UNREADABLE: "The assistant found no answer. Try asking in other words.",
    AI_CUT_OFF: "The answer was cut off before its end. Ask again, or ask for less at once.",
    STOPPED: "This was stopped before the answer was finished. Ask again.",
}

# An answer starts a little after its question is stored, and still has to be saved at its limit.
SAVING = timedelta(minutes=1)
SHOWN_RUNS = 30
# How many earlier questions the model is told about.
REMEMBERED_RUNS = 6


def oldest_running(answer_timeout: float) -> datetime:
    """A run from before this has lost its server, because every answer has a time limit."""
    return utc_now() - timedelta(seconds=answer_timeout) - SAVING


def _explain(code: str) -> RunFailure:
    return RunFailure(code=code, message=MESSAGES.get(code, MESSAGES[STOPPED]))


def unsaved_failure(run: AssistantRun, code: str) -> RunOut:
    """For the screen when the database cannot be asked. The cleanup ends the stored run."""
    return RunOut(
        id=run.id,
        question=run.question,
        answer=None,
        status=RunStatus.FAILED,
        failure=_explain(code),
        sources=[],
        proposals=[],
        created_at=run.created_at,
    )


async def count_documents(session: AsyncSession, workspace_id: uuid.UUID, event_id) -> int:
    """The documents of the event that can be searched."""
    query = select(func.count(DocumentPassage.document_id.distinct())).where(
        DocumentPassage.workspace_id == workspace_id, DocumentPassage.event_id == event_id
    )
    return await session.scalar(query)


async def read_assistant(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    event_id: uuid.UUID,
    settings: Settings,
    *,
    ready: bool,
) -> AssistantOut:
    await get_event(session, workspace_id, event_id)
    query = (
        select(AssistantRun)
        .where(AssistantRun.workspace_id == workspace_id, AssistantRun.event_id == event_id)
        .order_by(AssistantRun.created_at.desc(), AssistantRun.id.desc())
        .limit(SHOWN_RUNS)
    )
    runs = list(await session.scalars(query))[::-1]
    return AssistantOut(
        ready=ready,
        documents=await count_documents(session, workspace_id, event_id),
        runs=await show_runs(session, runs, oldest_running(settings.answer_timeout_seconds)),
    )


async def show_runs(
    session: AsyncSession, runs: list[AssistantRun], oldest: datetime | None = None
) -> list[RunOut]:
    """In the given order. All must belong to one event."""
    ids = [run.id for run in runs]
    sources: dict[uuid.UUID, list[SourceOut]] = {id_: [] for id_ in ids}
    query = (
        select(AssistantSource, Document.filename)
        .join(Document, Document.id == AssistantSource.document_id)
        .where(AssistantSource.run_id.in_(ids))
        .order_by(AssistantSource.number)
    )
    for source, filename in await session.execute(query):
        sources[source.run_id].append(
            SourceOut(
                document_id=source.document_id,
                filename=filename,
                page=source.page,
                heading=None,
                quote=source.quote,
            )
        )
    proposals: dict[uuid.UUID, list[ProposalOut]] = {id_: [] for id_ in ids}
    stored = await _proposals_of(session, ids)
    for proposal, shown in zip(stored, await show_proposals(session, stored), strict=True):
        proposals[proposal.run_id].append(shown)
    return [_show(run, sources[run.id], proposals[run.id], oldest) for run in runs]


async def _proposals_of(session: AsyncSession, run_ids: list) -> list[AssistantProposal]:
    query = (
        select(AssistantProposal)
        .where(AssistantProposal.run_id.in_(run_ids))
        .order_by(AssistantProposal.created_at, AssistantProposal.id)
    )
    return list(await session.scalars(query))


def _show(
    run: AssistantRun,
    sources: list[SourceOut],
    proposals: list[ProposalOut],
    oldest: datetime | None,
) -> RunOut:
    """The cleanup runs once an hour. What it will find is shown right away."""
    status, failure = run.status, run.failure
    if status == RunStatus.RUNNING and oldest and run.created_at <= oldest:
        status, failure = RunStatus.FAILED, STOPPED
    pending = any(proposal.status == ProposalStatus.PENDING for proposal in proposals)
    if status == RunStatus.WAITING and not pending:
        status = RunStatus.DONE
    return RunOut(
        id=run.id,
        question=run.question,
        answer=run.answer,
        status=status,
        failure=_explain(failure) if failure else None,
        sources=sources,
        proposals=proposals,
        created_at=run.created_at,
    )


async def earlier_runs(session: AsyncSession, run: AssistantRun) -> list[Earlier]:
    """The last answered questions about the same event, oldest first."""
    query = (
        select(AssistantRun)
        .where(
            AssistantRun.workspace_id == run.workspace_id,
            AssistantRun.event_id == run.event_id,
            AssistantRun.id != run.id,
            AssistantRun.answer.is_not(None),
        )
        .order_by(AssistantRun.created_at.desc(), AssistantRun.id.desc())
        .limit(REMEMBERED_RUNS)
    )
    runs = list(await session.scalars(query))[::-1]
    decisions: dict[uuid.UUID, list[str]] = {one.id: [] for one in runs}
    stored = await _proposals_of(session, list(decisions))
    for proposal, shown in zip(stored, await show_proposals(session, stored), strict=True):
        content = shown.content.model_dump(mode="json")
        decisions[proposal.run_id].append(decision_line(shown.kind, content, shown.status))
    return [Earlier(one.question, one.answer, decisions[one.id]) for one in runs]
