import uuid
from datetime import timedelta

from sqlalchemy import delete, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.core.pagination import decode_cursor, encode_cursor, read_page
from app.models.client_quote import PriceOverride
from app.models.enums import Category, Stage
from app.models.event import Event, EventCost
from app.models.vendor_quote import VendorQuote, VendorQuoteItem
from app.models.workspace import Workspace
from app.schemas.event import EventCompletion, EventCreate, EventUpdate
from app.schemas.fields import utc_today
from app.services.default_tasks import add_default_tasks, count_unfinished
from app.services.stages import check_active, check_move
from app.services.workspaces import check_charge


async def get_event(
    session: AsyncSession, workspace_id: uuid.UUID, event_id: uuid.UUID, *, lock: bool = False
) -> Event:
    """Lock the row before a change that depends on what the event says now."""
    query = select(Event).where(Event.workspace_id == workspace_id, Event.id == event_id)
    if lock:
        # A second request waits here, then reads what the first one saved.
        query = query.with_for_update()
    event = await session.scalar(query)
    if event is None:
        # The same answer for another workspace's event, so its existence stays private.
        raise AppError(404, "event_not_found", "Event not found")
    return event


async def list_events(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    stage: Stage | None,
    cursor: str | None,
    limit: int,
) -> tuple[list[Event], str | None]:
    """Newest first. The id settles the order of events created at the same moment."""
    query = select(Event).where(Event.workspace_id == workspace_id)
    if stage is not None:
        query = query.where(Event.stage == stage)
    if cursor is not None:
        query = query.where(tuple_(Event.created_at, Event.id) < decode_cursor(cursor))
    query = query.order_by(Event.created_at.desc(), Event.id.desc())
    return await read_page(
        session.scalars, query, limit, lambda last: encode_cursor(last.created_at, last.id)
    )


async def create_event(session: AsyncSession, workspace: Workspace, data: EventCreate) -> Event:
    event = Event(
        workspace_id=workspace.id,
        # Copied, so changing the defaults later does not reprice existing events.
        charge_kind=workspace.charge_kind,
        charge_value=workspace.charge_value,
        # Set here because async code cannot load them later on first use.
        cost_rows=[],
        **data.model_dump(),
    )
    session.add(event)
    # The tasks point at the event, so it has to be inserted first. Nothing is
    # saved until the commit.
    await session.flush()
    add_default_tasks(session, event)
    await session.commit()
    return event


async def set_categories(session: AsyncSession, event: Event, categories: list[Category]) -> None:
    """Replace the list that decides the price. The caller holds the lock and commits."""
    event.needed_categories = categories
    # An amount left behind would still be charged for, or return with its category later.
    await session.execute(
        delete(PriceOverride).where(
            PriceOverride.workspace_id == event.workspace_id,
            PriceOverride.event_id == event.id,
            PriceOverride.category.not_in(categories),
        )
    )


async def update_event(
    session: AsyncSession, workspace_id: uuid.UUID, event_id: uuid.UUID, changes: EventUpdate
) -> Event:
    event = await get_event(session, workspace_id, event_id, lock=True)
    check_active(event.stage)
    values = changes.model_dump(exclude_unset=True)
    check_charge(
        values.get("charge_kind", event.charge_kind),
        values.get("charge_value", event.charge_value),
    )
    if "needed_categories" in values:
        await set_categories(session, event, values.pop("needed_categories"))
    for name, value in values.items():
        setattr(event, name, value)
    await session.commit()
    return event


async def change_stage(
    session: AsyncSession, workspace_id: uuid.UUID, event_id: uuid.UUID, target: Stage
) -> tuple[Event, int]:
    """Also says how many tasks the stage being left still had. They do not block the move."""
    event = await get_event(session, workspace_id, event_id, lock=True)
    check_move(event.stage, target)
    unfinished = 0
    if target != event.stage:
        unfinished = await count_unfinished(session, event, event.stage)
    event.stage = target
    await session.commit()
    return event, unfinished


async def cost_categories(session: AsyncSession, event: Event) -> list[Category]:
    """What the actual cost is needed for: the event's list, then what chosen vendors add."""
    query = (
        select(VendorQuoteItem.category)
        .join(VendorQuote, VendorQuote.id == VendorQuoteItem.quote_id)
        .where(
            VendorQuote.workspace_id == event.workspace_id,
            VendorQuote.event_id == event.id,
            VendorQuote.selected,
        )
        .distinct()
    )
    chosen = set(await session.scalars(query)) - set(event.needed_categories)
    return [*event.needed_categories, *(category for category in Category if category in chosen)]


async def complete_event(
    session: AsyncSession, workspace_id: uuid.UUID, event_id: uuid.UUID, data: EventCompletion
) -> Event:
    """Save the costs, the amount charged and the new stage together or not at all."""
    event = await get_event(session, workspace_id, event_id, lock=True)
    check_active(event.stage)
    # One extra day, because a planner ahead of UTC may already be on tomorrow.
    if event.event_date > utc_today() + timedelta(days=1):
        message = "This event has not taken place yet. Complete it after its date"
        raise AppError(409, "event_not_finished", message)
    needed = await cost_categories(session, event)
    missing = [category for category in needed if category not in data.costs]
    if missing:
        details = [
            {"field": f"body.costs.{category}", "message": "Enter what this cost"}
            for category in missing
        ]
        raise AppError(422, "validation_error", "Some values are not valid", details)

    # This assumes an active event has no costs yet. With old rows present, the new ones
    # would be inserted before those are deleted and clash on (event_id, category).
    event.cost_rows = [
        EventCost(category=category, amount=amount) for category, amount in data.costs.items()
    ]
    event.charged_amount = data.charged_amount
    event.stage = Stage.COMPLETED
    await session.commit()
    return event
