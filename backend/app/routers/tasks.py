import uuid

from fastapi import APIRouter

from app.core.pagination import DEFAULT_LIMIT, Page
from app.routers.dependencies import CurrentWorkspace, Limit, Session
from app.schemas.task import TaskCreate, TaskOut, TaskUpdate
from app.services import tasks

# Tasks are listed and added under their event, then changed by their own id.
router = APIRouter(tags=["tasks"])


@router.get("/events/{event_id}/tasks", response_model=Page[TaskOut])
async def read_list(
    event_id: uuid.UUID,
    workspace: CurrentWorkspace,
    session: Session,
    cursor: str | None = None,
    limit: Limit = DEFAULT_LIMIT,
):
    items, next_cursor = await tasks.list_tasks(session, workspace.id, event_id, cursor, limit)
    return {"items": items, "next_cursor": next_cursor}


@router.post("/events/{event_id}/tasks", status_code=201, response_model=TaskOut)
async def create(
    event_id: uuid.UUID, data: TaskCreate, workspace: CurrentWorkspace, session: Session
):
    return await tasks.create_task(session, workspace.id, event_id, data)


@router.patch("/tasks/{task_id}", response_model=TaskOut)
async def update(
    task_id: uuid.UUID, changes: TaskUpdate, workspace: CurrentWorkspace, session: Session
):
    return await tasks.update_task(session, workspace.id, task_id, changes)


@router.delete("/tasks/{task_id}", status_code=204)
async def delete(task_id: uuid.UUID, workspace: CurrentWorkspace, session: Session):
    await tasks.delete_task(session, workspace.id, task_id)
