"""Test data builders and helpers shared by the integration tests."""

import uuid
from contextlib import contextmanager
from datetime import date
from decimal import Decimal

from sqlalchemy import Engine
from sqlalchemy import event as sqlalchemy_event

from app.models.enums import Category, EventType, Stage
from app.models.event import Event, EventCost


def event_data(**changes) -> dict:
    """A valid body for POST /events."""
    body = {
        "name": "Meera and Ravi",
        "client_name": "Meera",
        "event_type": "wedding",
        "guest_count": 150,
        "event_date": "2027-03-20",
        "needed_categories": ["venue", "catering"],
    }
    return body | changes


def completion_data(**changes) -> dict:
    """A valid body for completing the event made by event_data."""
    body = {"charged_amount": "9000", "costs": {"venue": "3000", "catering": "4500.5"}}
    return body | changes


async def create_event(client, **changes) -> dict:
    response = await client.post("/events", json=event_data(**changes))
    response.raise_for_status()
    return response.json()


async def add_past_event(session, like_event_id, *, costs=None, **changes) -> Event:
    """A completed wedding in the same workspace as the given event, saved directly."""
    current = await session.get(Event, uuid.UUID(like_event_id))
    costs = {"venue": "3000", "catering": "4500"} if costs is None else costs
    values = {
        "name": "Past wedding",
        "client_name": "",
        "event_type": EventType.WEDDING,
        "guest_count": 150,
        "event_date": date(2027, 1, 10),
        "stage": Stage.COMPLETED,
        "needed_categories": list(costs),
        "charge_kind": current.charge_kind,
        "charge_value": current.charge_value,
        "charged_amount": Decimal("9000"),
    }
    past = Event(workspace_id=current.workspace_id, **(values | changes))
    past.cost_rows = [
        EventCost(category=Category(name), amount=Decimal(amount)) for name, amount in costs.items()
    ]
    session.add(past)
    await session.commit()
    return past


@contextmanager
def count_queries():
    """Collects every SQL statement run inside the block, on any engine."""
    statements: list[str] = []

    def record(connection, cursor, statement, *arguments):
        statements.append(statement)

    sqlalchemy_event.listen(Engine, "before_cursor_execute", record)
    try:
        yield statements
    finally:
        sqlalchemy_event.remove(Engine, "before_cursor_execute", record)
