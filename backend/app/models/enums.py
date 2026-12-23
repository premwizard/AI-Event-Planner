"""Fixed choices shared by the database models and the business rules.

Values are stored and sent over the API as they are, so renaming one needs a migration.
"""

from enum import StrEnum


class Stage(StrEnum):
    INQUIRY = "inquiry"
    QUOTED = "quoted"
    BOOKED = "booked"
    PLANNING = "planning"
    EVENT_WEEK = "event_week"
    COMPLETED = "completed"
    CANCELLED = "cancelled"


class EventType(StrEnum):
    WEDDING = "wedding"
    CORPORATE = "corporate"
    BIRTHDAY = "birthday"
    OTHER = "other"


class Category(StrEnum):
    VENUE = "venue"
    CATERING = "catering"
    PHOTOGRAPHY = "photography"
    DECOR = "decor"
    MUSIC = "music"
    OTHER = "other"


class ChargeKind(StrEnum):
    MARKUP = "markup"
    FLAT_FEE = "flat_fee"
    PERCENT_FEE = "percent_fee"
