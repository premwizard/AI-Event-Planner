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


class DocumentKind(StrEnum):
    QUOTE = "quote"
    CONTRACT = "contract"
    NOTE = "note"


class DocumentStatus(StrEnum):
    QUEUED = "queued"
    READING = "reading"
    READY = "ready"
    FAILED = "failed"


class QuoteStatus(StrEnum):
    DRAFT = "draft"
    CONFIRMED = "confirmed"


class RunStatus(StrEnum):
    """One question to the assistant. A waiting run has proposals that are not decided yet."""

    RUNNING = "running"
    WAITING = "waiting"
    DONE = "done"
    FAILED = "failed"


class ProposalKind(StrEnum):
    ADD_TASK = "add_task"
    MESSAGE_DRAFT = "message_draft"
    SELECT_QUOTE = "select_quote"


class ProposalStatus(StrEnum):
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"
    EXPIRED = "expired"


class TaxIncluded(StrEnum):
    """Whether the lines of a vendor quote already contain the vendor's tax."""

    YES = "yes"
    NO = "no"
    UNKNOWN = "unknown"


class Service(StrEnum):
    """What one line of a vendor quote pays for, so that quotes can be compared line by line."""

    HIRE = "hire"
    FURNITURE = "furniture"
    FOOD = "food"
    DESSERTS = "desserts"
    DRINKS = "drinks"
    STAFF = "staff"
    TABLEWARE = "tableware"
    PHOTOS = "photos"
    VIDEO = "video"
    ALBUMS = "albums"
    FLOWERS = "flowers"
    LIGHTING = "lighting"
    STYLING = "styling"
    PERFORMANCE = "performance"
    SOUND = "sound"
    DELIVERY = "delivery"
    OTHER = "other"


# Any category can also have delivery and other lines.
SERVICES = {
    Category.VENUE: (Service.HIRE, Service.FURNITURE, Service.STAFF),
    Category.CATERING: (
        Service.FOOD,
        Service.DESSERTS,
        Service.DRINKS,
        Service.STAFF,
        Service.TABLEWARE,
    ),
    Category.PHOTOGRAPHY: (Service.PHOTOS, Service.VIDEO, Service.ALBUMS),
    Category.DECOR: (Service.FLOWERS, Service.LIGHTING, Service.STYLING, Service.FURNITURE),
    Category.MUSIC: (Service.PERFORMANCE, Service.SOUND, Service.LIGHTING),
    Category.OTHER: (),
}


def services_of(category: Category) -> tuple[Service, ...]:
    return (*SERVICES[category], Service.DELIVERY, Service.OTHER)
