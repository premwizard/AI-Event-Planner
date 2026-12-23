import uuid

from fastapi import APIRouter

from app.core.pagination import DEFAULT_LIMIT, Page
from app.models.enums import Stage
from app.routers.dependencies import CurrentWorkspace, Limit, Session
from app.schemas.event import (
    EventCompletion,
    EventCreate,
    EventOut,
    EventUpdate,
    StageChange,
    StageResult,
)
from app.services import events

router = APIRouter(prefix="/events", tags=["events"])


@router.post("", status_code=201, response_model=EventOut)
async def create(data: EventCreate, workspace: CurrentWorkspace, session: Session):
    return await events.create_event(session, workspace, data)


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


@router.get("/{event_id}", response_model=EventOut)
async def read(event_id: uuid.UUID, workspace: CurrentWorkspace, session: Session):
    return await events.get_event(session, workspace.id, event_id)


@router.patch("/{event_id}", response_model=EventOut)
async def update(
    event_id: uuid.UUID, changes: EventUpdate, workspace: CurrentWorkspace, session: Session
):
    return await events.update_event(session, workspace.id, event_id, changes)


@router.post("/{event_id}/stage", response_model=StageResult)
async def change_stage(
    event_id: uuid.UUID, change: StageChange, workspace: CurrentWorkspace, session: Session
):
    event, unfinished = await events.change_stage(session, workspace.id, event_id, change.stage)
    return {"event": event, "unfinished_tasks": unfinished}


@router.post("/{event_id}/complete", response_model=EventOut)
async def complete(
    event_id: uuid.UUID, data: EventCompletion, workspace: CurrentWorkspace, session: Session
):
    return await events.complete_event(session, workspace.id, event_id, data)
