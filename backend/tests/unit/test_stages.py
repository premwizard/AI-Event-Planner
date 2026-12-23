import pytest

from app.core.errors import AppError
from app.models.enums import Stage
from app.services.stages import ACTIVE_STAGES, check_active, check_move


def test_active_stages_move_freely():
    for current in ACTIVE_STAGES:
        for target in ACTIVE_STAGES:
            check_move(current, target)


@pytest.mark.parametrize("current", ACTIVE_STAGES)
def test_any_active_stage_can_be_cancelled(current):
    check_move(current, Stage.CANCELLED)
    check_active(current)


@pytest.mark.parametrize(
    "current,target",
    [
        (Stage.COMPLETED, Stage.PLANNING),
        (Stage.CANCELLED, Stage.INQUIRY),
        (Stage.COMPLETED, Stage.CANCELLED),
        (Stage.PLANNING, Stage.COMPLETED),
    ],
)
def test_blocked_moves(current, target):
    with pytest.raises(AppError) as e:
        check_move(current, target)
    assert e.value.status == 409
