"""Request and response shapes for events."""

import uuid
from datetime import date, datetime
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, Field
from pydantic_core import PydanticCustomError

from app.models.enums import Category, ChargeKind, EventType, Stage
from app.schemas.fields import ChargeValue, Day, GuestCount, Money, Name, TwoPlaces


def no_repeats(categories: list[Category]) -> list[Category]:
    if len(set(categories)) != len(categories):
        raise PydanticCustomError("repeated_category", "List each category only once.")
    return categories


Categories = Annotated[list[Category], Field(min_length=1), AfterValidator(no_repeats)]


class EventCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Name
    client_name: Name
    event_type: EventType
    guest_count: GuestCount
    event_date: Day
    needed_categories: Categories


class EventUpdate(BaseModel):
    """Only the fields sent are changed. The stage has its own endpoints."""

    model_config = ConfigDict(extra="forbid")

    # Defaults are never validated, so a field may be left out but not sent as null.
    name: Name = None
    client_name: Name = None
    event_type: EventType = None
    guest_count: GuestCount = None
    event_date: Day = None
    needed_categories: Categories = None
    charge_kind: ChargeKind = None
    charge_value: ChargeValue = None


class StageChange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    stage: Stage


class EventCompletion(BaseModel):
    model_config = ConfigDict(extra="forbid")

    charged_amount: Money
    costs: dict[Category, Money]


class EventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    client_name: str
    event_type: EventType
    guest_count: int
    event_date: date
    stage: Stage
    needed_categories: list[Category]
    charge_kind: ChargeKind
    charge_value: TwoPlaces
    charged_amount: TwoPlaces | None
    costs: dict[Category, TwoPlaces]
    created_at: datetime


class EventDetail(EventOut):
    """One event by itself. A list leaves this out, as it takes a query per event."""

    # Completing the event asks for the actual cost of each: what it needs, and what the
    # chosen vendor quotes cover besides.
    cost_categories: list[Category]


class StageResult(BaseModel):
    """The moved event, and what was left undone in the stage it came from."""

    event: EventDetail
    unfinished_tasks: int
