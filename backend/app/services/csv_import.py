"""Turns a planner's spreadsheet export into past events, or explains what to fix."""

import csv
import io
import re

from pydantic import ValidationError

from app.core.errors import AppError
from app.models.enums import Category
from app.schemas.fields import GUEST_LIMIT, NAME_LIMIT
from app.schemas.past_event import PastEventRow

MAX_BYTES = 1024 * 1024
MAX_ROWS = 1000
# Enough to fix a file in one pass without sending back a huge response.
MAX_ERRORS = 50
# Column names come from the file, so they are shortened before being sent back.
MAX_COLUMN_NAME = 50

SAVE_AS_UTF8 = "The file could not be read. Save it as CSV UTF-8 and upload it again."
# Schema errors that already carry our own plain wording.
OWN_WORDING = {"future_date", "unsupported_year", "bad_name"}

CATEGORY_COLUMNS = [category.value for category in Category]
COLUMNS = ["name", "event_type", "event_date", "guest_count", "charged", *CATEGORY_COLUMNS]

# Commas must group digits properly, so "4,20" is not read as 420. Both styles are accepted:
# thousands (145,000) and Indian (1,45,000), where only the last group has three digits.
NUMBER = re.compile(r"-?(\d+|\d{1,3}(,\d{3})+|\d{1,2}(,\d{2})+,\d{3})(\.\d+)?", re.ASCII)
# Passed on in place of badly written values so that the schema refuses them.
UNREADABLE = "unreadable"

# Our own wording, because the validation library's messages mean little to a planner.
MONEY_MESSAGE = (
    "Enter an amount from 0 to 9,999,999,999.99 with at most two decimals, "
    "for example 4200 or 4,200.50."
)
MESSAGES = {
    "name": f"Enter an event name of up to {NAME_LIMIT} characters.",
    "event_type": "Event type must be wedding, corporate, birthday or other.",
    "event_date": "Enter a real date as YYYY-MM-DD, for example 2025-02-10.",
    "guest_count": "Guest count must be a whole number above zero.",
    "costs": "Add at least one cost for this event.",
}


def parse_past_events(data: bytes) -> list[PastEventRow]:
    """Return every event in the file. A single bad row rejects the whole file."""
    header, rows = _read_table(data)
    events: list[PastEventRow] = []
    errors: list[dict] = []
    for number, cells in rows:
        problem = _layout_problem(header, cells)
        if problem:
            errors.append(_problem(number, *problem))
            continue
        # Short rows simply have blank cells at the end.
        values = dict(zip(header, cells, strict=False))
        try:
            events.append(_to_event(number, values))
        except ValidationError as invalid:
            errors.extend(_row_problems(number, invalid))
        if len(errors) > MAX_ERRORS:
            break
    if errors:
        raise _rejected(errors)
    return events


def _read_table(data: bytes) -> tuple[list[str], list[tuple[int, list[str]]]]:
    """Split the file into its header and the rows that have something in them."""
    if len(data) > MAX_BYTES:
        raise AppError(413, "file_too_large", "The file is larger than the 1 MB limit.")
    try:
        # utf-8-sig drops the invisible mark Excel puts at the start of the file.
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise _invalid(SAVE_AS_UTF8) from None
    # NUL characters usually mean a spreadsheet or UTF-16 file rather than plain text.
    if "\x00" in text:
        raise _invalid(SAVE_AS_UTF8)
    _check_separator(text)
    try:
        records = list(csv.reader(io.StringIO(text, newline=""), strict=True))
    except csv.Error as error:
        # The csv module only tells these apart by the wording of its message.
        if "field limit" in str(error):
            message = "One cell in the file is too long. A missing quote mark can also cause this."
        else:
            message = "The file is not a readable CSV. Check for a missing or extra quote mark."
        raise _invalid(message) from None

    # Numbering records, not text lines, matches the row numbers shown by a spreadsheet.
    numbered = [
        (number, [cell.strip() for cell in cells]) for number, cells in enumerate(records, 1)
    ]
    if not numbered or not any(numbered[0][1]):
        raise _invalid("The file is empty or its first row has no column names.")
    header = [cell.lower() for cell in numbered[0][1]]
    _check_header(header)

    rows = [(number, cells) for number, cells in numbered[1:] if any(cells)]
    if not rows:
        raise _invalid("The file has column names but no events below them.")
    if len(rows) > MAX_ROWS:
        raise _invalid("The file has more than 1,000 events. Split it into smaller files.")
    return header, rows


def _check_separator(text: str) -> None:
    first_line = next(iter(text.splitlines()), "")
    if "," not in first_line and (";" in first_line or "\t" in first_line):
        raise _invalid(
            "The columns must be separated by commas, not semicolons or tabs. "
            "Save the file as CSV (comma delimited) and upload it again."
        )


def _layout_problem(header: list[str], cells: list[str]) -> tuple[str, str] | None:
    """Find values that do not sit under a named column. Guessing could corrupt amounts."""
    # Even blank extra cells count: "4,200" without quotes can push only blanks off the end.
    if len(cells) > len(header):
        return "row", (
            "This row has more values than there are columns. "
            'Put quotes around amounts that contain commas, for example "4,200".'
        )
    for position, (column, cell) in enumerate(zip(header, cells, strict=False), 1):
        if cell and not column:
            return f"column {position}", (
                "This value is in a column with no name. Name the column or clear the value."
            )
    return None


def _check_header(header: list[str]) -> None:
    errors = [
        _problem(1, column, f"The column {column} is missing.")
        for column in COLUMNS
        if column not in header
    ]
    # Ignoring an unknown column could silently drop costs and lower future prices.
    errors += [
        _problem(1, name, f"The column {name} is not one we recognise. Remove or rename it.")
        for name in (_shorten(column) for column in dict.fromkeys(header) if column not in COLUMNS)
        if name
    ]
    errors += [
        _problem(1, column, f"The column {column} appears more than once.")
        for column in COLUMNS
        if header.count(column) > 1
    ]
    if errors:
        raise _rejected(errors)


def _to_event(number: int, values: dict[str, str]) -> PastEventRow:
    guests = values.get("guest_count", "")
    charged = values.get("charged", "")
    return PastEventRow.model_validate(
        {
            "row": number,
            "name": values.get("name", ""),
            "event_type": values.get("event_type", "").lower(),
            "event_date": values.get("event_date", ""),
            # The schema would round "150.0" down to 150, so decimals are refused here.
            "guest_count": UNREADABLE if "." in guests else _number(guests),
            "charged_amount": _number(charged) if charged else None,
            # A blank cost means the service was not used.
            "costs": {
                column: _number(values[column]) for column in CATEGORY_COLUMNS if values.get(column)
            },
        }
    )


def _number(text: str) -> str:
    return text.replace(",", "") if NUMBER.fullmatch(text) else UNREADABLE


def _row_problems(number: int, invalid: ValidationError) -> list[dict]:
    return [_problem(number, *describe_error(error)) for error in invalid.errors()]


def describe_error(error: dict) -> tuple[str, str]:
    """The column and our own wording for one schema error. The JSON endpoint uses it too."""
    location = error["loc"]
    # Checked first: an unknown field may be named like one of the known ones below.
    if error["type"] == "extra_forbidden":
        return str(location[0]), "This field is not one we recognise. Remove it."
    # A single cost is reported as ("costs", category); the category is the column.
    if location[0] == "costs" and len(location) > 1:
        return str(location[1]), MONEY_MESSAGE
    if location[0] == "charged_amount":
        return "charged", MONEY_MESSAGE
    column = str(location[0])
    if error["type"] in OWN_WORDING:
        return column, error["msg"]
    if column == "guest_count" and error["type"] == "less_than_equal":
        return column, f"Guest count cannot be more than {GUEST_LIMIT:,}."
    return column, MESSAGES[column]


def _shorten(name: str) -> str:
    return name if len(name) <= MAX_COLUMN_NAME else name[: MAX_COLUMN_NAME - 3] + "..."


def _problem(row: int, column: str, message: str) -> dict:
    return {"row": row, "column": column, "message": message}


def _invalid(message: str, details: list | None = None) -> AppError:
    return AppError(422, "invalid_csv", message, details)


def _rejected(errors: list[dict]) -> AppError:
    message = "Nothing was imported. Fix the problems listed and upload the file again."
    if len(errors) > MAX_ERRORS:
        message += f" Only the first {MAX_ERRORS} problems are shown."
    return _invalid(message, errors[:MAX_ERRORS])
