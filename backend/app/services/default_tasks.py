"""The checklist every new event starts with, and what is still open on it.

Kept apart from services/tasks.py, which needs the event service: the event service
needs these, and the two would otherwise import each other.
"""

from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.base import utc_now
from app.models.enums import Stage
from app.models.event import Event, EventTask

DEFAULT_TASKS = (
    (Stage.INQUIRY, "Confirm date and guest count"),
    (Stage.INQUIRY, "Ask for budget and priorities"),
    (Stage.QUOTED, "Collect vendor quotes"),
    (Stage.QUOTED, "Send client price"),
    (Stage.BOOKED, "Sign client contract"),
    (Stage.BOOKED, "Pay vendor deposits"),
    (Stage.PLANNING, "Confirm menu"),
    (Stage.PLANNING, "Finalise schedule"),
    (Stage.EVENT_WEEK, "Confirm vendor arrival times"),
    (Stage.EVENT_WEEK, "Share final guest count"),
)


def add_default_tasks(session: AsyncSession, event: Event) -> None:
    """The caller commits, so an event is never saved without its tasks."""
    now = utc_now()
    for position, (stage, title) in enumerate(DEFAULT_TASKS):
        session.add(
            EventTask(
                workspace_id=event.workspace_id,
                event_id=event.id,
                stage=stage,
                title=title,
                # Tasks are listed by creation time, then id. Ids are random, so each
                # task is a microsecond later than the one before to keep this order.
                created_at=now + timedelta(microseconds=position),
            )
        )


async def count_unfinished(session: AsyncSession, event: Event, stage: Stage) -> int:
    query = select(func.count()).where(
        EventTask.workspace_id == event.workspace_id,
        EventTask.event_id == event.id,
        EventTask.stage == stage,
        EventTask.done.is_(False),
    )
    return await session.scalar(query)
