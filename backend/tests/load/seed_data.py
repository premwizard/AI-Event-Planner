"""Made-up events in a mix a working planner might have."""

import random
import uuid
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Event, EventCost, EventTask, PriceOverride, Workspace
from app.models.enums import Category, ChargeKind, EventType, Stage
from app.services.default_tasks import DEFAULT_TASKS
from app.services.stages import ACTIVE_STAGES

# Mostly weddings, so pricing one has far more matches than the 50 it reads.
EVENT_TYPES = list(EventType)
TYPE_WEIGHTS = [70, 15, 10, 5]
# The share of events that are finished, still running and called off.
ENDINGS = [Stage.COMPLETED, None, Stage.CANCELLED]
ENDING_WEIGHTS = [60, 35, 5]
# A typical cost per category, scaled up or down for each event.
COSTS = {
    Category.VENUE: 150_000,
    Category.CATERING: 300_000,
    Category.PHOTOGRAPHY: 60_000,
    Category.DECOR: 80_000,
    Category.MUSIC: 40_000,
}


def amount(category: Category, chooser: random.Random) -> Decimal:
    return Decimal(int(COSTS[category] * chooser.uniform(0.6, 1.4)))


def build_event(workspace: Workspace, number: int, chooser: random.Random) -> Event:
    today = date.today()
    ending = chooser.choices(ENDINGS, ENDING_WEIGHTS)[0]
    stage = ending or chooser.choice(ACTIVE_STAGES)
    days = chooser.randint(10, 1000) if ending else -chooser.randint(10, 400)
    categories = [Category.VENUE, Category.CATERING]
    categories += chooser.sample(list(COSTS)[2:], chooser.randint(0, 3))
    event = Event(
        id=uuid.uuid4(),
        workspace_id=workspace.id,
        name=f"Celebration {number}",
        client_name=f"Client {number}",
        event_type=chooser.choices(EVENT_TYPES, TYPE_WEIGHTS)[0],
        guest_count=chooser.randint(80, 400),
        event_date=today - timedelta(days=days),
        stage=stage,
        needed_categories=categories,
        charge_kind=ChargeKind.MARKUP,
        charge_value=Decimal("20"),
        # Spread over two years, so newest-first paging has a real order to work with.
        created_at=datetime.now(UTC) - timedelta(minutes=chooser.randint(1, 1_000_000)),
        cost_rows=[],
    )
    if stage == Stage.COMPLETED:
        event.cost_rows = [EventCost(category=c, amount=amount(c, chooser)) for c in categories]
        event.charged_amount = sum(row.amount for row in event.cost_rows) * Decimal("1.2")
    return event


def build_tasks(event: Event, chooser: random.Random) -> list[EventTask]:
    return [
        EventTask(
            id=uuid.uuid4(),
            workspace_id=event.workspace_id,
            event_id=event.id,
            stage=stage,
            title=title,
            done=event.stage == Stage.COMPLETED or chooser.random() < 0.4,
            created_at=event.created_at + timedelta(microseconds=position),
        )
        for position, (stage, title) in enumerate(DEFAULT_TASKS)
    ]


async def build_workspace(
    session: AsyncSession, owner: uuid.UUID, name: str, count: int, chooser: random.Random
) -> dict:
    workspace = Workspace(
        owner_user_id=owner,
        business_name=name,
        currency="INR",
        yearly_increase=Decimal("6"),
        client_tax_rate=Decimal("18"),
    )
    session.add(workspace)
    await session.flush()

    events = [build_event(workspace, number, chooser) for number in range(count)]
    session.add_all(events)
    # Tasks and overrides point at events, so the events have to be inserted first.
    await session.flush()

    active = [event for event in events if event.stage in ACTIVE_STAGES]
    tasks = [task for event in events for task in build_tasks(event, chooser)]
    session.add_all(tasks)
    session.add_all(
        PriceOverride(
            workspace_id=workspace.id,
            event_id=event.id,
            category=Category.VENUE,
            amount=amount(Category.VENUE, chooser),
        )
        for event in active[::5]
    )
    await session.commit()

    editable = {event.id for event in active}
    return {
        "workspace_id": workspace.id,
        "event_ids": [str(event.id) for event in events],
        "active_event_ids": [str(event.id) for event in active],
        "task_ids": [str(task.id) for task in tasks if task.event_id in editable],
    }
