"""Shared by the past-event tests."""

from datetime import date

import pytest

from app.core.errors import AppError
from app.services.csv_import import parse_past_events

HEADER = (
    "name,event_type,event_date,guest_count,charged,venue,catering,photography,decor,music,other\n"
)
GOOD = "Rao,wedding,2025-02-10,150,14500,4200,6300,,,,\n"
TODAY = date(2026, 3, 1)


@pytest.fixture(autouse=True)
def fixed_today(monkeypatch):
    # Pinned so that no test depends on the day it happens to run.
    monkeypatch.setattr("app.schemas.past_event.utc_today", lambda: TODAY)


def csv_bytes(*rows: str, header: str = HEADER) -> bytes:
    return (header + "".join(rows)).encode()


def failure(data: bytes) -> AppError:
    with pytest.raises(AppError) as caught:
        parse_past_events(data)
    return caught.value


def places(error: AppError) -> list[tuple[int, str]]:
    return [(item["row"], item["column"]) for item in error.details]
