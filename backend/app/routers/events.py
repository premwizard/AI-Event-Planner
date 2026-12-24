import uuid

from fastapi import APIRouter

from app.core.pagination import DEFAULT_LIMIT, Page
from app.models.enums import Stage
from app.models.event import Event
from app.routers.dependencies import CurrentWorkspace, Limit, Session
from app.schemas.event import (
    EventCompletion,
    EventCreate,
    EventDetail,
    EventOut,
    EventUpdate,
    StageChange,
    StageResult,
)
from app.services import events

router = APIRouter(prefix="/events", tags=["events"])


async def _detail(session: Session, event: Event) -> EventDetail:
    columns = EventOut.model_validate(event).model_dump()
    return EventDetail(**columns, cost_categories=await events.cost_categories(session, event))


@router.post("", status_code=201, response_model=EventDetail)
async def create(data: EventCreate, workspace: CurrentWorkspace, session: Session):
    event = await events.create_event(session, workspace, data)
    return await _detail(session, event)


@router.get("", response_model=Page[EventOut])
async def read_list(
    workspace: CurrentWorkspace,
    session: Session,
    stage: Stage | None = None,
    cursor: str | None = None,
    limit: Limit = DEFAULT_LIMIT,
):
    items, next_cursor = await events.list_events(session, workspace.id, stage, cursor, limit)
    return {"items": items, "next_cursor": next_cursor}


@router.get("/{event_id}", response_model=EventDetail)
async def read(event_id: uuid.UUID, workspace: CurrentWorkspace, session: Session):
    event = await events.get_event(session, workspace.id, event_id)
    return await _detail(session, event)


@router.patch("/{event_id}", response_model=EventDetail)
async def update(
    event_id: uuid.UUID, changes: EventUpdate, workspace: CurrentWorkspace, session: Session
):
    return await _detail(
        session, await events.update_event(session, workspace.id, event_id, changes)
    )


@router.post("/{event_id}/stage", response_model=StageResult)
async def change_stage(
    event_id: uuid.UUID, change: StageChange, workspace: CurrentWorkspace, session: Session
):
    event, unfinished = await events.change_stage(session, workspace.id, event_id, change.stage)
    return {"event": await _detail(session, event), "unfinished_tasks": unfinished}


@router.post("/{event_id}/complete", response_model=EventDetail)
async def complete(
    event_id: uuid.UUID, data: EventCompletion, workspace: CurrentWorkspace, session: Session
):
    return await _detail(
        session, await events.complete_event(session, workspace.id, event_id, data)
    )
