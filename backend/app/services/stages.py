"""Which moves an event may make through its stages.

A planner moves freely among the active stages and may cancel from any of them.
Completing needs the real costs, so it has its own action. Both endings are final.
"""

from app.core.errors import AppError
from app.models.enums import Stage

ACTIVE_STAGES = (Stage.INQUIRY, Stage.QUOTED, Stage.BOOKED, Stage.PLANNING, Stage.EVENT_WEEK)


def check_active(stage: Stage) -> None:
    """A completed or cancelled event is history and cannot be changed."""
    if stage not in ACTIVE_STAGES:
        message = f"This event is {stage.value} and can no longer be changed"
        raise AppError(409, "event_closed", message)


def check_move(current: Stage, target: Stage) -> None:
    check_active(current)
    if target == Stage.COMPLETED:
        message = "Complete the event to record its final costs"
        raise AppError(409, "use_complete", message)
