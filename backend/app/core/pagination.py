"""Cursor pagination: a page starts right after the last row of the one before.

Unlike a page number, this never skips or repeats rows when new ones are added, and
it stays fast however far the list is read.
"""

import base64
import uuid
from collections.abc import Awaitable, Callable, Iterable
from datetime import date, datetime

from pydantic import BaseModel
from sqlalchemy import Select

from app.core.errors import AppError

DEFAULT_LIMIT = 25
MAX_LIMIT = 100


class Page[T](BaseModel):
    items: list[T]
    # None on the last page.
    next_cursor: str | None


async def read_page[Row](
    run: Callable[[Select], Awaitable[Iterable[Row]]],
    query: Select,
    limit: int,
    cursor_after: Callable[[Row], str],
) -> tuple[list[Row], str | None]:
    """One page of an ordered query, and the cursor of the next page if there is one.

    `run` is session.scalars for whole objects, or session.execute for selected columns.
    """
    # One extra row tells whether another page exists without counting them all.
    rows = list(await run(query.limit(limit + 1)))
    if len(rows) <= limit:
        return rows, None
    return rows[:limit], cursor_after(rows[limit - 1])


def encode_cursor(created_at: datetime, id: uuid.UUID) -> str:
    return _encode(created_at.isoformat(), id)


def decode_cursor(cursor: str) -> tuple[datetime, uuid.UUID]:
    try:
        time_text, id = _decode(cursor)
        created_at = datetime.fromisoformat(time_text)
        if created_at.tzinfo is None:
            raise ValueError("no time zone")
        return created_at, id
    except ValueError as error:
        raise _damaged() from error


def encode_date_cursor(day: date, id: uuid.UUID) -> str:
    """For lists ordered by a calendar date instead of the creation time."""
    return _encode(day.isoformat(), id)


def decode_date_cursor(cursor: str) -> tuple[date, uuid.UUID]:
    try:
        day_text, id = _decode(cursor)
        return date.fromisoformat(day_text), id
    except ValueError as error:
        raise _damaged() from error


def _encode(position: str, id: uuid.UUID) -> str:
    return base64.urlsafe_b64encode(f"{position}|{id}".encode()).decode().rstrip("=")


def _decode(cursor: str) -> tuple[str, uuid.UUID]:
    """Raises ValueError for anything that was not made by _encode."""
    padded = cursor + "=" * (-len(cursor) % 4)
    # validate refuses stray characters, which would otherwise be silently dropped.
    text = base64.b64decode(padded, altchars=b"-_", validate=True).decode()
    position, id_text = text.split("|")
    return position, uuid.UUID(id_text)


def _damaged() -> AppError:
    message = "The page cursor is damaged. Start again from the first page"
    return AppError(400, "invalid_cursor", message)
