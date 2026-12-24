"""Changes the assistant suggests. They are only stored, until the planner approves them."""

import hashlib
import json
import uuid

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models.assistant import AssistantProposal, AssistantRun
from app.models.base import utc_now
from app.models.enums import ProposalKind, ProposalStatus
from app.models.event import Event
from app.models.vendor_quote import VendorQuote
from app.models.workspace import Workspace
from app.schemas.assistant import (
    CONTENT_OF,
    AnyContent,
    ApprovalIn,
    MessageContent,
    ProposalOut,
    QuoteContent,
    TaskContent,
)
from app.schemas.task import TaskCreate
from app.services.chosen_quotes import paid_twice_with
from app.services.events import get_event
from app.services.price_builder import selected_quotes
from app.services.stages import check_active
from app.services.tasks import add_task, open_event
from app.services.vendor_quotes import check_choice, choose_quote, get_quote, quote_changed

MAX_PROPOSALS = 3


async def create_proposal(
    session: AsyncSession,
    workspace: Workspace,
    event_id: uuid.UUID,
    run_id: uuid.UUID,
    kind: ProposalKind,
    content: TaskContent | MessageContent | uuid.UUID,
) -> AssistantProposal:
    """For a vendor quote the content is only its id. The rest is read from the database."""
    # Locked, so that two suggestions of one run are counted and compared one after the other.
    await open_event(session, workspace.id, event_id)
    await _check_run(session, workspace.id, event_id, run_id)
    quote = None
    if kind == ProposalKind.SELECT_QUOTE:
        quote = await _quote_to_suggest(session, workspace, event_id, content)
        chosen = await selected_quotes(session, workspace.id, event_id)
        content = _quote_content(quote, workspace, chosen)
    elif not isinstance(content, CONTENT_OF[kind]):
        raise TypeError(f"{type(content).__name__} is not the content of {kind}")

    stored = content.model_dump(mode="json")
    # A quote stays the same suggestion until it is edited, whatever else is chosen meanwhile.
    same = [str(quote.id), quote.version] if quote else stored
    content_hash = hashlib.sha256(json.dumps(same, sort_keys=True).encode()).hexdigest()
    in_run = select(AssistantProposal).where(
        AssistantProposal.workspace_id == workspace.id, AssistantProposal.run_id == run_id
    )
    before = list(await session.scalars(in_run))
    for proposal in before:
        if (proposal.kind, proposal.content_hash) == (kind, content_hash):
            return proposal
    if len(before) >= MAX_PROPOSALS:
        message = f"One answer can suggest at most {MAX_PROPOSALS} changes"
        raise AppError(409, "too_many_proposals", message)

    proposal = AssistantProposal(
        workspace_id=workspace.id,
        event_id=event_id,
        run_id=run_id,
        kind=kind,
        content=stored,
        content_hash=content_hash,
        quote_id=quote and quote.id,
        quote_version=quote and quote.version,
    )
    session.add(proposal)
    await session.commit()
    return proposal


async def _check_run(
    session: AsyncSession, workspace_id: uuid.UUID, event_id: uuid.UUID, run_id: uuid.UUID
) -> None:
    """The database keeps workspaces apart, but not two events of one workspace."""
    query = select(func.count(AssistantRun.id)).where(
        AssistantRun.id == run_id,
        AssistantRun.workspace_id == workspace_id,
        AssistantRun.event_id == event_id,
    )
    if not await session.scalar(query):
        raise AppError(404, "run_not_found", "Question not found")


async def _quote_to_suggest(
    session: AsyncSession, workspace: Workspace, event_id: uuid.UUID, quote_id: uuid.UUID
) -> VendorQuote:
    quote = await get_quote(session, workspace.id, quote_id)
    if quote.event_id != event_id:
        raise AppError(404, "vendor_quote_not_found", "Vendor quote not found")
    # What could not be chosen anyway is not suggested either.
    check_choice(quote, workspace)
    return quote


def _quote_content(
    quote: VendorQuote, workspace: Workspace, chosen: list[VendorQuote]
) -> QuoteContent:
    return QuoteContent(
        quote_id=quote.id,
        vendor_name=quote.vendor_name,
        total=quote.total,
        currency=quote.currency or workspace.currency,
        paid_twice=paid_twice_with(quote, chosen),
    )


async def _lock_proposal(
    session: AsyncSession, workspace_id: uuid.UUID, proposal_id: uuid.UUID
) -> tuple[Event, AssistantProposal]:
    """The event is locked first, as everywhere. The second of two decisions waits there."""
    mine = (AssistantProposal.workspace_id == workspace_id, AssistantProposal.id == proposal_id)
    # The same answer for another workspace's proposal, so its existence stays private.
    not_found = AppError(404, "proposal_not_found", "Proposal not found")
    event_id = await session.scalar(select(AssistantProposal.event_id).where(*mine))
    if event_id is None:
        raise not_found
    event = await get_event(session, workspace_id, event_id, lock=True)
    # Its own lock is needed too, because the cleanup does not lock events.
    query = select(AssistantProposal).where(*mine).with_for_update()
    proposal = await session.scalar(query.execution_options(populate_existing=True))
    if proposal is None:
        raise not_found
    return event, proposal


def _status_now(proposal: AssistantProposal) -> ProposalStatus:
    """The time decides, also when the cleanup has not run yet."""
    if proposal.status == ProposalStatus.PENDING and proposal.expires_at <= utc_now():
        return ProposalStatus.EXPIRED
    return proposal.status


def _check_pending(proposal: AssistantProposal) -> None:
    status = _status_now(proposal)
    if status == ProposalStatus.EXPIRED:
        raise AppError(409, "proposal_expired", "This suggestion has expired. Ask again")
    if status != ProposalStatus.PENDING:
        raise AppError(409, "proposal_decided", f"This suggestion was already {status.value}")


def _is_same(proposal: AssistantProposal, data: ApprovalIn) -> bool:
    """Whether the planner's screen shows what is stored here."""
    # Paid twice depends on the other vendors, so it may have changed since the screen loaded.
    ignored = {"paid_twice"}
    sent = data.content.model_dump(mode="json", exclude=ignored)
    stored = {name: value for name, value in proposal.content.items() if name not in ignored}
    is_quote = proposal.kind == ProposalKind.SELECT_QUOTE
    return sent == stored and (not is_quote or data.quote_version == proposal.quote_version)


async def approve_proposal(
    session: AsyncSession, workspace: Workspace, proposal_id: uuid.UUID, data: ApprovalIn
) -> AssistantProposal:
    """Makes the change and marks the proposal in one transaction, so neither is ever alone."""
    event, proposal = await _lock_proposal(session, workspace.id, proposal_id)
    if not isinstance(data.content, CONTENT_OF[proposal.kind]):
        details = [{"field": "body.content", "message": "This belongs to another suggestion"}]
        raise AppError(422, "validation_error", "Some values are not valid", details)
    if proposal.status == ProposalStatus.APPROVED and _is_same(proposal, data):
        # The answer to the first request was lost. Everything is done already.
        return proposal
    _check_pending(proposal)
    check_active(event.stage)
    await _apply(session, workspace, proposal, data)
    proposal.content = data.content.model_dump(mode="json")
    proposal.status, proposal.decided_at = ProposalStatus.APPROVED, utc_now()
    await session.commit()
    return proposal


async def _apply(
    session: AsyncSession, workspace: Workspace, proposal: AssistantProposal, data: ApprovalIn
) -> None:
    content = data.content
    if isinstance(content, TaskContent):
        task = TaskCreate(title=content.title, due_date=content.due_date)
        await add_task(session, workspace.id, proposal.event_id, task)
    elif isinstance(content, QuoteContent):
        # A quote cannot be edited here. A missing version is refused as well.
        if not _is_same(proposal, data):
            raise quote_changed()
        await choose_quote(session, workspace, content.quote_id, True, proposal.quote_version)
    # An approved message is the saved draft itself. Nothing is sent.


async def reject_proposal(
    session: AsyncSession, workspace: Workspace, proposal_id: uuid.UUID
) -> AssistantProposal:
    """Also possible after the event was closed, because it changes nothing there."""
    _, proposal = await _lock_proposal(session, workspace.id, proposal_id)
    if proposal.status == ProposalStatus.REJECTED:
        return proposal
    _check_pending(proposal)
    proposal.status, proposal.decided_at = ProposalStatus.REJECTED, utc_now()
    await session.commit()
    return proposal


async def expire_proposals(session: AsyncSession) -> int:
    """Marks what nobody decided in time, in every workspace. Says how many there were."""
    now = utc_now()
    result = await session.execute(
        update(AssistantProposal)
        .where(
            AssistantProposal.status == ProposalStatus.PENDING,
            AssistantProposal.expires_at <= now,
        )
        .values(status=ProposalStatus.EXPIRED, decided_at=now)
    )
    await session.commit()
    return result.rowcount


async def show_proposals(
    session: AsyncSession, proposals: list[AssistantProposal]
) -> list[ProposalOut]:
    """For the screen, in the given order. All must belong to one event."""
    contents: dict[uuid.UUID, AnyContent] = {
        proposal.id: CONTENT_OF[proposal.kind].model_validate(proposal.content)
        for proposal in proposals
    }
    # A deleted quote has no id here, and keeps what was last known.
    with_quote = [proposal for proposal in proposals if proposal.quote_id is not None]
    if with_quote:
        workspace_id, event_id = with_quote[0].workspace_id, with_quote[0].event_id
        query = select(VendorQuote).where(
            VendorQuote.workspace_id == workspace_id,
            VendorQuote.id.in_([proposal.quote_id for proposal in with_quote]),
        )
        quotes = {quote.id: quote for quote in await session.scalars(query)}
        chosen = await selected_quotes(session, workspace_id, event_id)
        for proposal in with_quote:
            if quote := quotes.get(proposal.quote_id):
                contents[proposal.id].paid_twice = paid_twice_with(quote, chosen)
    return [
        ProposalOut(
            id=proposal.id,
            kind=proposal.kind,
            content=contents[proposal.id],
            quote_version=proposal.quote_version,
            status=_status_now(proposal),
            expires_at=proposal.expires_at,
        )
        for proposal in proposals
    ]
