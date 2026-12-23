"""Finished events. They are ordinary completed events, so pricing learns from all of them."""

import uuid

from sqlalchemy import select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.pagination import decode_date_cursor, encode_date_cursor, read_page
from app.models.enums import Category, Stage
from app.models.event import Event, EventCost
from app.models.workspace import Workspace
from app.schemas.past_event import PastEventIn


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


async def save_past_events(
    session: AsyncSession, workspace: Workspace, items: list[PastEventIn]
) -> list[Event]:
    """Save all of them or none. SQLAlchemy batches the rows into bulk inserts."""
    events = [_completed_event(workspace, item) for item in items]
    session.add_all(events)
    await session.commit()
    return events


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
        needed_categories=[category for category in Category if category in item.costs],
        charge_kind=workspace.charge_kind,
        charge_value=workspace.charge_value,
        charged_amount=item.charged_amount,
        cost_rows=[
            EventCost(category=category, amount=amount) for category, amount in item.costs.items()
        ],
    )
