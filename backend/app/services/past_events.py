"""Finished events. They are ordinary completed events, so pricing learns from all of them."""

import uuid
from datetime import date

from sqlalchemy import Row, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.core.pagination import decode_date_cursor, encode_date_cursor, read_page
from app.jobs.queue import enqueue_file_deletion
from app.models.client_quote import ClientQuote
from app.models.document import Document
from app.models.enums import Category, Stage
from app.models.event import Event, EventCost
from app.models.workspace import Workspace
from app.schemas.past_event import PastEventIn, PastEventRow
from app.services.events import get_event, set_categories


async def list_past_events(
    session: AsyncSession, workspace_id: uuid.UUID, cursor: str | None, limit: int
) -> tuple[list[Event], str | None]:
    """Latest event date first. The id settles the order of events on the same day."""
    query = select(Event).where(Event.workspace_id == workspace_id, Event.stage == Stage.COMPLETED)
    if cursor is not None:
        query = query.where(tuple_(Event.event_date, Event.id) < decode_date_cursor(cursor))
    query = query.order_by(Event.event_date.desc(), Event.id.desc())
    return await read_page(
        session.scalars, query, limit, lambda last: encode_date_cursor(last.event_date, last.id)
    )


async def create_past_event(
    session: AsyncSession, workspace: Workspace, item: PastEventIn
) -> Event:
    event = _completed_event(workspace, item)
    session.add(event)
    await session.commit()
    return event


async def import_past_events(
    session: AsyncSession, workspace: Workspace, rows: list[PastEventRow]
) -> tuple[list[Event], list[PastEventRow]]:
    """Save every row that is new, all of them or none, and return those left out as repeats."""
    # A second import waits here, then finds what the first one saved. Reading the row again
    # also picks up settings changed since. key_share lets new events be added meanwhile.
    await session.refresh(workspace, with_for_update={"key_share": True})
    known = await _known_events(session, workspace.id, {row.event_date for row in rows})
    new, repeated = [], []
    for row in rows:
        key = _identity(row)
        if key in known:
            repeated.append(row)
        else:
            new.append(row)
            known.add(key)
    # SQLAlchemy batches the rows into bulk inserts.
    events = [_completed_event(workspace, row) for row in new]
    session.add_all(events)
    await session.commit()
    return events, repeated


def _identity(event: Event | PastEventIn | Row) -> tuple:
    """What makes two records the same event. Costs may differ, as they get corrected."""
    name = event.name.strip().casefold()
    return name, event.event_type, event.event_date, event.guest_count


async def _known_events(session: AsyncSession, workspace_id: uuid.UUID, days: set[date]) -> set:
    """Completed events on those days. Names are compared here, as Postgres folds case less well."""
    query = select(Event.name, Event.event_type, Event.event_date, Event.guest_count).where(
        Event.workspace_id == workspace_id,
        Event.stage == Stage.COMPLETED,
        Event.event_date.in_(days),
    )
    return {_identity(row) for row in await session.execute(query)}


async def _lock_past_event(
    session: AsyncSession, workspace_id: uuid.UUID, event_id: uuid.UUID, *stages: Stage
) -> Event:
    event = await get_event(session, workspace_id, event_id, lock=True)
    if event.stage not in stages:
        # It exists, but it is not over.
        raise AppError(404, "event_not_found", "Past event not found")
    return event


async def replace_past_event(
    session: AsyncSession, workspace_id: uuid.UUID, event_id: uuid.UUID, item: PastEventIn
) -> Event:
    """Correct a completed event. Saved client quotes are copies, so they stay as they were."""
    event = await _lock_past_event(session, workspace_id, event_id, Stage.COMPLETED)
    for name, value in item.model_dump(exclude={"costs"}).items():
        setattr(event, name, value)
    # A finished event needs exactly what it has a cost for, as when it was first added.
    await set_categories(session, event, _categories(item))
    # The old rows go first, because an event cannot have two costs for one category.
    event.cost_rows = []
    await session.flush()
    event.cost_rows = _cost_rows(item)
    await session.commit()
    return event


async def delete_past_event(
    session: AsyncSession, workspace_id: uuid.UUID, event_id: uuid.UUID
) -> None:
    """Completed or cancelled ones. An event that is still going on has to be cancelled first."""
    over = (Stage.COMPLETED, Stage.CANCELLED)
    event = await _lock_past_event(session, workspace_id, event_id, *over)
    quotes = select(ClientQuote.id).where(
        ClientQuote.workspace_id == workspace_id, ClientQuote.event_id == event.id
    )
    if await session.scalar(quotes.limit(1)):
        message = "This event has saved client quotes, so it cannot be deleted"
        raise AppError(409, "past_event_in_use", message)
    files = select(Document.storage_key).where(
        Document.workspace_id == workspace_id, Document.event_id == event.id
    )
    await enqueue_file_deletion(session, list(await session.scalars(files)))
    # The database deletes everything that belongs to the event with it.
    await session.delete(event)
    await session.commit()


def _categories(item: PastEventIn) -> list[Category]:
    return [category for category in Category if category in item.costs]


def _cost_rows(item: PastEventIn) -> list[EventCost]:
    return [EventCost(category=category, amount=amount) for category, amount in item.costs.items()]


def _completed_event(workspace: Workspace, item: PastEventIn) -> Event:
    return Event(
        workspace_id=workspace.id,
        name=item.name,
        # A past event is only a price record; the import file names no client.
        client_name="",
        event_type=item.event_type,
        guest_count=item.guest_count,
        event_date=item.event_date,
        stage=Stage.COMPLETED,
        needed_categories=_categories(item),
        charge_kind=workspace.charge_kind,
        charge_value=workspace.charge_value,
        charged_amount=item.charged_amount,
        cost_rows=_cost_rows(item),
    )
