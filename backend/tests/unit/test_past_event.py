"""The rules for a past event sent as a JSON body."""

from datetime import timedelta

import pytest
from pydantic import ValidationError

from app.schemas.past_event import PastEventIn
from tests.unit.csv_helpers import TODAY, fixed_today

__all__ = ["fixed_today"]

BODY = {
    "name": "  Rao  ",
    "event_type": "wedding",
    "event_date": "2025-02-10",
    "guest_count": 150,
    "costs": {"venue": "4200.50"},
}


def test_valid_body():
    event = PastEventIn.model_validate(BODY)
    assert (event.name, event.charged_amount) == ("Rao", None)


@pytest.mark.parametrize(
    "change",
    [
        {"name": "   "},
        {"name": "Rao\x00"},
        {"name": "Rao\nfamily"},
        {"name": "\u200b"},
        {"event_date": 0},
        {"event_date": 1699920000},
        {"event_date": 1.5},
        {"event_date": True},
        {"event_date": "1699920000"},
        {"guest_count": 0},
        {"guest_count": True},
        {"guest_count": False},
        {"costs": {}},
        {"costs": {"venue": "-1"}},
        {"costs": {"venue": "1.005"}},
        {"charged_amount": "10000000000"},
    ],
)
def test_bad_values_are_rejected(change):
    with pytest.raises(ValidationError):
        PastEventIn.model_validate(BODY | change)


def test_future_date_is_rejected():
    day = TODAY + timedelta(days=2)
    with pytest.raises(ValidationError, match="cannot be in the future"):
        PastEventIn.model_validate(BODY | {"event_date": day.isoformat()})
