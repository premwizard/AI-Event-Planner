"""Request and response shapes for tasks."""

import uuid
from datetime import date, datetime
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, StrictBool
from pydantic_core import PydanticCustomError

from app.models.enums import Stage
from app.schemas.fields import Day, Name
from app.services.stages import ACTIVE_STAGES


def still_active(stage: Stage) -> Stage:
    """A finished event takes no more work, so no task can belong to an ending."""
    if stage not in ACTIVE_STAGES:
        choices = ", ".join(active.value for active in ACTIVE_STAGES)
        raise PydanticCustomError("bad_stage", f"Choose one of: {choices}.")
    return stage


ActiveStage = Annotated[Stage, AfterValidator(still_active)]


class TaskCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Name
    # Left out means the stage the event is in now.
    stage: ActiveStage = None
    due_date: Day | None = None


class TaskUpdate(BaseModel):
    """Only the fields sent are changed. A null due date removes the deadline."""

    model_config = ConfigDict(extra="forbid")

    # Defaults are never validated, so a field may be left out but not sent as null.
    title: Name = None
    stage: ActiveStage = None
    due_date: Day | None = None
    done: StrictBool = None


class TaskOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    event_id: uuid.UUID
    stage: Stage
    title: str
    due_date: date | None
    done: bool
    created_at: datetime
