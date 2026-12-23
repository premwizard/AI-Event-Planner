"""One finished event, sent as JSON or read from a CSV row."""

import uuid
from datetime import date, timedelta
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, field_validator
from pydantic_core import PydanticCustomError

from app.models.enums import Category, EventType
from app.schemas.fields import Day, GuestCount, Money, Name, TwoPlaces, utc_today


class PastEventIn(BaseModel):
    # A misspelt field would otherwise be dropped, and with it an amount.
    model_config = ConfigDict(extra="forbid")

    name: Name
    event_type: EventType
    event_date: Day
    guest_count: GuestCount
    charged_amount: Money | None = None
    # An event without any cost cannot teach the price suggestions anything.
    costs: Annotated[dict[Category, Money], Field(min_length=1)]

    @field_validator("event_date")
    @classmethod
    def not_in_the_future(cls, value: date) -> date:
        # One extra day, because a planner ahead of UTC may already be on tomorrow.
        if value > utc_today() + timedelta(days=1):
            raise PydanticCustomError("future_date", "The event date cannot be in the future.")
        return value


class PastEventRow(PastEventIn):
    """An event read from a CSV file, with the row number a spreadsheet shows for it."""

    row: int


class PastEventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    event_type: EventType
    guest_count: int
    event_date: date
    charged_amount: TwoPlaces | None
    costs: dict[Category, TwoPlaces]


class SkippedRow(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    row: int
    name: str
    event_date: date


class ImportResult(BaseModel):
    """What was saved, so the planner can check it, and which rows were there already."""

    imported: int
    skipped: list[SkippedRow]
    events: list[PastEventOut]
