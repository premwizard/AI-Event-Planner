"""Field types shared by the request and response shapes, each with its own checks."""

import re
import unicodedata
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Annotated

from pydantic import AfterValidator, BeforeValidator, Field, PlainSerializer, StringConstraints
from pydantic_core import PydanticCustomError

from app.services.document_reader import clean_text

NAME_LIMIT = 200
# Far above any real event, and safely inside the database integer column.
GUEST_LIMIT = 1_000_000

DATE = re.compile(r"\d{4}-\d{2}-\d{2}", re.ASCII)
# Anything outside these is a typing mistake.
FIRST_YEAR, LAST_YEAR = 2000, 2100


def readable_name(value: str) -> str:
    kinds = [unicodedata.category(character) for character in value]
    # Controls and line breaks are refused (Postgres cannot even store a NUL byte). Invisible
    # joiners are not, because Indian scripts need them, but a name cannot be only those.
    hidden = any(kind in ("Cc", "Cs", "Zl", "Zp") for kind in kinds)
    if hidden or not any(kind[0] in "LNPS" for kind in kinds):
        raise PydanticCustomError(
            "bad_name",
            "This needs readable text, without line breaks or hidden characters.",
        )
    return value


Name = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=NAME_LIMIT),
    AfterValidator(readable_name),
]


def written_as_a_date(value: object) -> object:
    """A JSON body could otherwise send a number or a timestamp as the day."""
    if isinstance(value, str) and DATE.fullmatch(value):
        return value
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    raise PydanticCustomError("bad_date", "Enter the date as YYYY-MM-DD.")


def in_supported_years(value: date) -> date:
    if not FIRST_YEAR <= value.year <= LAST_YEAR:
        message = f"Use a date between the years {FIRST_YEAR} and {LAST_YEAR}."
        raise PydanticCustomError("unsupported_year", message)
    return value


Day = Annotated[date, BeforeValidator(written_as_a_date), AfterValidator(in_supported_years)]


def utc_today() -> date:
    """Kept separate so tests can choose what day it is."""
    return datetime.now(UTC).date()


def not_true_or_false(value: object) -> object:
    # Python counts true as 1, which would pass as one guest.
    if isinstance(value, bool):
        raise PydanticCustomError("bad_number", "Enter the guest count as a number.")
    return value


GuestCount = Annotated[int, Field(gt=0, le=GUEST_LIMIT), BeforeValidator(not_true_or_false)]

# Matches the Numeric(12, 2) columns, so the database never has to round or refuse.
Money = Annotated[Decimal, Field(ge=0, max_digits=12, decimal_places=2)]
# A percentage or an amount. The upper limit depends on the charge kind, so the service checks it.
ChargeValue = Annotated[Decimal, Field(ge=0, max_digits=12, decimal_places=2)]
Rate = Annotated[Decimal, Field(ge=0, le=100, decimal_places=2)]
# Sent as text so that clients never round it through a floating point number.
TwoPlaces = Annotated[Decimal, PlainSerializer(lambda value: f"{value:.2f}", return_type=str)]


def cleaned(value: object) -> object:
    """Postgres cannot store or search for some characters, such as a NUL byte."""
    return clean_text(value).strip() if isinstance(value, str) else value


# Goes after the length limits, which then count what is left.
Cleaned = BeforeValidator(cleaned)
