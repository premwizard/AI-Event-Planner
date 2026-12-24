import uuid

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from app.ai.assistant_answer import answer_question
from app.mcp_server.scope import ToolScope
from app.routers.dependencies import CurrentWorkspace, Session, Sessions
from app.schemas.assistant import AssistantOut, QuestionIn
from app.services.assistant_runs import start_run
from app.services.assistant_views import read_assistant

router = APIRouter(tags=["assistant"])

EVENT_STREAM = {200: {"content": {"text/event-stream": {"schema": {"type": "string"}}}}}


@router.get("/events/{event_id}/assistant", response_model=AssistantOut)
async def read(
    event_id: uuid.UUID, request: Request, workspace: CurrentWorkspace, session: Session
):
    state = request.app.state
    ready = state.assistant.model is not None
    return await read_assistant(session, workspace.id, event_id, state.settings, ready=ready)


@router.post(
    "/events/{event_id}/assistant/questions",
    # For the API's description, which cannot read our own class.
    response_class=StreamingResponse,
    responses=EVENT_STREAM,
)
async def ask(
    event_id: uuid.UUID,
    data: QuestionIn,
    request: Request,
    workspace: CurrentWorkspace,
    session: Session,
    sessions: Sessions,
):
    state = request.app.state
    ready = state.assistant.model is not None
    run = await start_run(session, workspace, event_id, data, state.settings, ready=ready)
    # Refused here, the question is not saved and does not count for the hour.
    state.answers.take_place()
    try:
        # Also gives the connection back, before the model is asked.
        await session.commit()
    except BaseException:
        state.answers.give_back()
        raise
    scope = ToolScope(sessions, state.embedder, workspace.id, event_id, run.id)
    return state.answers.start(answer_question(state.assistant, scope, run))
