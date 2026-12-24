"""Collects what the pricing rules need from the database and saves the planner's choices."""

import uuid
from decimal import Decimal

from sqlalchemy import and_, delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models.client_quote import PriceOverride
from app.models.enums import Category, Stage
from app.models.event import Event
from app.models.vendor_quote import VendorQuote
from app.models.workspace import Workspace
from app.schemas.pricing import PriceUpdate
from app.services.events import get_event
from app.services.pricing import PastEvent, PriceInput, PriceResult, suggest_price
from app.services.quote_checks import category_totals
from app.services.stages import check_active
from app.services.workspaces import check_charge

# High enough that a rarely used category still finds events that had it, while the query and
# the reply stay small.
MAX_PAST_EVENTS = 200


async def find_past_events(session: AsyncSession, event: Event) -> list[Event]:
    """The latest completed events of the same type and a similar size."""
    # The same rule as is_similar_size, turned into a range that the index can search.
    margin = event.guest_count * 3 // 10
    query = (
        select(Event)
        .where(
            Event.workspace_id == event.workspace_id,
            Event.event_type == event.event_type,
            Event.stage == Stage.COMPLETED,
            Event.guest_count.between(event.guest_count - margin, event.guest_count + margin),
            Event.id != event.id,
        )
        # The id settles which events of the same day make the cut.
        .order_by(Event.event_date.desc(), Event.id.desc())
        .limit(MAX_PAST_EVENTS)
    )
    return list(await session.scalars(query))


async def _selected_quotes(session: AsyncSession, event: Event) -> list[VendorQuote]:
    query = (
        select(VendorQuote)
        .where(
            VendorQuote.workspace_id == event.workspace_id,
            VendorQuote.event_id == event.id,
            VendorQuote.selected,
        )
        .order_by(VendorQuote.created_at, VendorQuote.id)
    )
    return list(await session.scalars(query))


async def selected_quote_totals(session: AsyncSession, event: Event) -> dict[Category, Decimal]:
    """What the chosen vendors cost per category, tax included."""
    totals: dict[Category, Decimal] = {}
    for quote in await _selected_quotes(session, event):
        for category, amount in category_totals(quote).items():
            totals[category] = totals.get(category, Decimal(0)) + amount
    return totals


async def selected_vendors(session: AsyncSession, event: Event) -> dict[Category, list[str]]:
    """The names behind those totals, for the planner's own screens."""
    vendors: dict[Category, list[str]] = {}
    for quote in await _selected_quotes(session, event):
        for category in category_totals(quote):
            vendors.setdefault(category, []).append(quote.vendor_name)
    return vendors


async def _saved_overrides(session: AsyncSession, event: Event) -> dict[Category, Decimal]:
    query = select(PriceOverride.category, PriceOverride.amount).where(
        PriceOverride.workspace_id == event.workspace_id, PriceOverride.event_id == event.id
    )
    return {category: amount for category, amount in await session.execute(query)}


async def read_price(
    session: AsyncSession, workspace: Workspace, event_id: uuid.UUID
) -> tuple[Event, PriceResult]:
    """The price as last saved, without making other requests wait."""
    # One statement sees one moment, so a save in between cannot mix its charge with
    # older overrides. The event repeats on each row, once per override.
    query = (
        select(Event, PriceOverride)
        .outerjoin(
            PriceOverride,
            # Here and not in WHERE, which would drop an event that has no overrides.
            and_(
                PriceOverride.event_id == Event.id,
                PriceOverride.workspace_id == Event.workspace_id,
            ),
        )
        .where(Event.workspace_id == workspace.id, Event.id == event_id)
    )
    rows = (await session.execute(query)).all()
    if not rows:
        raise AppError(404, "event_not_found", "Event not found")
    event = rows[0][0]
    overrides = {override.category: override.amount for _, override in rows if override}
    return event, await _calculate(session, workspace, event, event, overrides)


async def build_price(session: AsyncSession, workspace: Workspace, event: Event) -> PriceResult:
    """For saves, which hold the event's lock, so its overrides cannot change meanwhile."""
    overrides = await _saved_overrides(session, event)
    return await _calculate(session, workspace, event, event, overrides)


async def _calculate(
    session: AsyncSession,
    workspace: Workspace,
    event: Event,
    charge: Event | PriceUpdate,
    overrides: dict[Category, Decimal],
) -> PriceResult:
    """`charge` is where the planner's charge is read from: the saved event or a request."""
    selected = await selected_quote_totals(session, event)
    # The event's list decides what is priced, and saving a price adds to it. The rest is a
    # safety net, so that no known cost is ever left out. A preview, which must not change
    # the list, gets its new categories this way.
    used = {*event.needed_categories, *selected, *overrides}
    past = [
        PastEvent(
            id=found.id,
            name=found.name,
            guest_count=found.guest_count,
            year=found.event_date.year,
            costs=found.costs,
            charged=found.charged_amount,
        )
        for found in await find_past_events(session, event)
    ]
    data = PriceInput(
        guest_count=event.guest_count,
        year=event.event_date.year,
        categories=[category for category in Category if category in used],
        charge_kind=charge.charge_kind,
        charge_value=charge.charge_value,
        yearly_increase=workspace.yearly_increase,
        client_tax_rate=workspace.client_tax_rate,
        selected=selected,
        overrides=overrides,
    )
    try:
        return suggest_price(data, past)
    except ValueError as error:
        # The API keeps such events out, so this takes data changed some other way.
        message = "This event cannot be priced. Check its guest count and categories"
        raise AppError(409, "price_unavailable", message) from error


def _check_update(event: Event, data: PriceUpdate) -> None:
    check_active(event.stage)
    check_charge(data.charge_kind, data.charge_value)


async def preview_price(
    session: AsyncSession, workspace: Workspace, event_id: uuid.UUID, data: PriceUpdate
) -> tuple[Event, PriceResult]:
    """What saving would give. Runs while the planner types, so it takes no lock."""
    event = await get_event(session, workspace.id, event_id)
    _check_update(event, data)
    # The event is left as it is: changing it here would send an update to the database.
    return event, await _calculate(session, workspace, event, data, data.overrides)


async def save_price(
    session: AsyncSession, workspace: Workspace, event_id: uuid.UUID, data: PriceUpdate
) -> tuple[Event, PriceResult]:
    """Replace the charge and every override together or not at all.

    A category priced here joins the event's list. Only an edit of the event takes one off.
    """
    event = await get_event(session, workspace.id, event_id, lock=True)
    # Loaded before the wait for the lock, so its settings may have changed since.
    await session.refresh(workspace)
    _check_update(event, data)
    event.charge_kind = data.charge_kind
    event.charge_value = data.charge_value
    added = [c for c in Category if c in data.overrides and c not in event.needed_categories]
    event.needed_categories = [*event.needed_categories, *added]

    await session.execute(
        delete(PriceOverride).where(
            PriceOverride.workspace_id == workspace.id, PriceOverride.event_id == event.id
        )
    )
    session.add_all(
        PriceOverride(
            workspace_id=workspace.id, event_id=event.id, category=category, amount=amount
        )
        for category, amount in data.overrides.items()
    )
    # Priced before the commit, so the reply shows this save and not a later one.
    result = await _calculate(session, workspace, event, data, data.overrides)
    await session.commit()
    return event, result
