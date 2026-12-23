"""Request and response shapes for the events screen."""

import uuid
from datetime import date, timedelta
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict
from pydantic_core import PydanticCustomError

from app.schemas.event import EventOut
from app.schemas.fields import Day, TwoPlaces, utc_today


def near_utc_today(value: date) -> date:
    # Every time zone is on yesterday, today or tomorrow in UTC. Anything else is a wrong clock.
    if abs(value - utc_today()) > timedelta(days=1):
        raise PydanticCustomError("wrong_day", "Send the current date.")
    return value


# The planner's own date, because "late" depends on where they are.
Today = Annotated[Day, AfterValidator(near_utc_today)]


class NextTask(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    due_date: date | None


class OverviewItem(EventOut):
    # A task that is late or due today, or an event date that has passed.
    needs_attention: bool
    next_task: NextTask | None
    # Each day with unfinished work, once, earliest first.
    open_task_dates: list[date]
    late_count: int
    # What the client was last quoted; null before the first quote.
    latest_quote_total: TwoPlaces | None
