"""The events screen: active events by date, with what each one needs next."""

import uuid
from collections import defaultdict
from datetime import date
from decimal import Decimal

from sqlalchemy import Row, select, tuple_
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.pagination import decode_date_cursor, encode_date_cursor, read_page
from app.models.client_quote import ClientQuote
from app.models.event import Event, EventTask
from app.schemas.event import EventOut
from app.schemas.overview import NextTask, OverviewItem
from app.services.stages import ACTIVE_STAGES


async def list_overview(
    session: AsyncSession, workspace_id: uuid.UUID, today: date, cursor: str | None, limit: int
) -> tuple[list[OverviewItem], str | None]:
    """Nearest date first. A page takes the same few queries however many events it holds."""
    query = select(Event).where(Event.workspace_id == workspace_id, Event.stage.in_(ACTIVE_STAGES))
    if cursor is not None:
        query = query.where(tuple_(Event.event_date, Event.id) > decode_date_cursor(cursor))
    query = query.order_by(Event.event_date, Event.id)
    events, next_cursor = await read_page(
        session.scalars, query, limit, lambda last: encode_date_cursor(last.event_date, last.id)
    )

    ids = [event.id for event in events]
    tasks = await _open_tasks(session, workspace_id, ids)
    totals = await _latest_quote_totals(session, workspace_id, ids)
    items = [_item(event, tasks[event.id], totals.get(event.id), today) for event in events]
    return items, next_cursor


async def _open_tasks(
    session: AsyncSession, workspace_id: uuid.UUID, event_ids: list[uuid.UUID]
) -> dict[uuid.UUID, list[Row]]:
    """Unfinished tasks by event: earliest due first, then undated ones in checklist order."""
    query = (
        select(
            EventTask.id, EventTask.event_id, EventTask.stage, EventTask.title, EventTask.due_date
        )
        .where(
            EventTask.workspace_id == workspace_id,
            EventTask.event_id.in_(event_ids),
            EventTask.done.is_(False),
        )
        .order_by(EventTask.due_date.nulls_last(), EventTask.created_at, EventTask.id)
    )
    by_event = defaultdict(list)
    for task in await session.execute(query):
        by_event[task.event_id].append(task)
    return by_event


async def _latest_quote_totals(
    session: AsyncSession, workspace_id: uuid.UUID, event_ids: list[uuid.UUID]
) -> dict[uuid.UUID, Decimal]:
    # DISTINCT ON keeps the first row of each event, which is its newest version.
    query = (
        select(ClientQuote.event_id, ClientQuote.total)
        .where(ClientQuote.workspace_id == workspace_id, ClientQuote.event_id.in_(event_ids))
        .ext(distinct_on(ClientQuote.event_id))
        .order_by(ClientQuote.event_id, ClientQuote.version.desc())
    )
    return {event_id: total for event_id, total in await session.execute(query)}


def _next_task(event: Event, tasks: list[Row]) -> Row | None:
    """The earliest due task, or else the first one of the stage the event is in."""
    for task in tasks:
        if task.due_date is not None or task.stage == event.stage:
            return task
    return None


def _item(event: Event, tasks: list[Row], quote_total: Decimal | None, today: date) -> OverviewItem:
    due_dates = [task.due_date for task in tasks if task.due_date is not None]
    task = _next_task(event, tasks)
    return OverviewItem(
        **EventOut.model_validate(event).model_dump(),
        needs_attention=event.event_date < today or any(due <= today for due in due_dates),
        next_task=task and NextTask.model_validate(task),
        open_task_dates=sorted(set(due_dates)),
        late_count=sum(due < today for due in due_dates),
        latest_quote_total=quote_total,
    )
