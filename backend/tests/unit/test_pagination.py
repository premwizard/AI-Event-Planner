import base64
import uuid
from datetime import UTC, datetime

import pytest

from app.core.errors import AppError
from app.core.pagination import decode_cursor, encode_cursor


def encoded(text: str) -> str:
    return base64.urlsafe_b64encode(text.encode()).decode().rstrip("=")


def test_cursor_round_trip_is_url_safe():
    position = (datetime(2026, 1, 2, 3, 4, 5, 6, tzinfo=UTC), uuid.uuid4())
    cursor = encode_cursor(*position)
    assert decode_cursor(cursor) == position
    assert cursor.replace("-", "").replace("_", "").isalnum()


@pytest.mark.parametrize(
    "cursor",
    [
        "",
        "damaged",
        "a",
        "!!!!",
        "ünicode",
        encode_cursor(datetime(2026, 1, 2, tzinfo=UTC), uuid.uuid4()) + "*",
        encoded("no separator"),
        encoded("yesterday|" + str(uuid.uuid4())),
        encoded("2026-01-02T00:00:00+00:00|not-an-id"),
        # Without a time zone the database would have to guess one.
        encoded("2026-01-02T00:00:00|" + str(uuid.uuid4())),
    ],
)
def test_malformed_cursor_is_400(cursor):
    with pytest.raises(AppError) as e:
        decode_cursor(cursor)
    assert (e.value.status, e.value.code) == (400, "invalid_cursor")
