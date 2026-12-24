import uuid

from fastapi import APIRouter, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.assistant_answer import after_decision
from app.models.assistant import AssistantProposal
from app.routers.dependencies import CurrentWorkspace, Session, Sessions
from app.schemas.assistant import ApprovalIn, ProposalOut
from app.services import proposals

router = APIRouter(tags=["proposals"])


async def _reply(
    request: Request, session: AsyncSession, sessions: Sessions, proposal: AssistantProposal
) -> ProposalOut:
    [shown] = await proposals.show_proposals(session, [proposal])
    # The connection goes back before the graph is asked for its own.
    await session.commit()
    await after_decision(sessions, request.app.state.assistant, proposal.run_id)
    return shown


@router.post("/proposals/{proposal_id}/approve", response_model=ProposalOut)
async def approve(
    proposal_id: uuid.UUID,
    data: ApprovalIn,
    request: Request,
    workspace: CurrentWorkspace,
    session: Session,
    sessions: Sessions,
):
    proposal = await proposals.approve_proposal(session, workspace, proposal_id, data)
    return await _reply(request, session, sessions, proposal)


@router.post("/proposals/{proposal_id}/reject", response_model=ProposalOut)
async def reject(
    proposal_id: uuid.UUID,
    request: Request,
    workspace: CurrentWorkspace,
    session: Session,
    sessions: Sessions,
):
    proposal = await proposals.reject_proposal(session, workspace, proposal_id)
    return await _reply(request, session, sessions, proposal)
