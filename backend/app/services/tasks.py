"""Reading and changing the tasks of one event."""

import uuid

from sqlalchemy import select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.core.pagination import decode_cursor, encode_cursor, read_page
from app.models.event import Event, EventTask
from app.schemas.task import TaskCreate, TaskUpdate
from app.services.events import get_event
from app.services.stages import check_active


async def list_tasks(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    event_id: uuid.UUID,
    cursor: str | None,
    limit: int,
) -> tuple[list[EventTask], str | None]:
    """Oldest first, which is the order a checklist is worked through."""
    await get_event(session, workspace_id, event_id)
    query = select(EventTask).where(
        EventTask.workspace_id == workspace_id, EventTask.event_id == event_id
    )
    if cursor is not None:
        query = query.where(tuple_(EventTask.created_at, EventTask.id) > decode_cursor(cursor))
    query = query.order_by(EventTask.created_at, EventTask.id)
    return await read_page(
        session.scalars, query, limit, lambda last: encode_cursor(last.created_at, last.id)
    )


async def open_event(session: AsyncSession, workspace_id: uuid.UUID, event_id: uuid.UUID) -> Event:
    """Locked, so the event cannot be closed while one of its tasks is being changed."""
    event = await get_event(session, workspace_id, event_id, lock=True)
    check_active(event.stage)
    return event


async def open_task(
    session: AsyncSession, workspace_id: uuid.UUID, task_id: uuid.UUID
) -> EventTask:
    """A task that may be changed, read only after its event is locked."""
    mine = (EventTask.workspace_id == workspace_id, EventTask.id == task_id)
    not_found = AppError(404, "task_not_found", "Task not found")
    event_id = await session.scalar(select(EventTask.event_id).where(*mine))
    if event_id is None:
        raise not_found
    await open_event(session, workspace_id, event_id)
    # Read now and not before, so a change saved while waiting for the lock is seen.
    task = await session.scalar(select(EventTask).where(*mine))
    if task is None:
        raise not_found
    return task


async def add_task(
    session: AsyncSession, workspace_id: uuid.UUID, event_id: uuid.UUID, data: TaskCreate
) -> EventTask:
    """Leaves the commit to the caller, who may have more to save with it."""
    event = await open_event(session, workspace_id, event_id)
    task = EventTask(
        workspace_id=workspace_id,
        event_id=event.id,
        stage=data.stage or event.stage,
        title=data.title,
        due_date=data.due_date,
    )
    session.add(task)
    return task


async def create_task(
    session: AsyncSession, workspace_id: uuid.UUID, event_id: uuid.UUID, data: TaskCreate
) -> EventTask:
    task = await add_task(session, workspace_id, event_id, data)
    await session.commit()
    return task


async def update_task(
    session: AsyncSession, workspace_id: uuid.UUID, task_id: uuid.UUID, changes: TaskUpdate
) -> EventTask:
    task = await open_task(session, workspace_id, task_id)
    for name, value in changes.model_dump(exclude_unset=True).items():
        setattr(task, name, value)
    await session.commit()
    return task


async def delete_task(session: AsyncSession, workspace_id: uuid.UUID, task_id: uuid.UUID) -> None:
    await session.delete(await open_task(session, workspace_id, task_id))
    await session.commit()
