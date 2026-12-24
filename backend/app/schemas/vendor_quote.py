"""Request and response shapes for vendor quotes and their comparison."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Self

from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StrictBool,
    StrictInt,
    StringConstraints,
    model_validator,
)
from pydantic_core import PydanticCustomError

from app.models.enums import Category, QuoteStatus, Service, TaxIncluded, services_of
from app.models.vendor_quote import VendorQuote
from app.schemas.fields import Day, Money, TwoPlaces, readable_name
from app.schemas.workspace import Currency
from app.services.document_reader import clean_text
from app.services.quote_checks import QuoteProblem, difference
from app.services.quote_drafts import MAX_ITEMS

# A discount is a line below zero.
LineAmount = Annotated[Decimal, Field(max_digits=12, decimal_places=2)]


def _readable_or_empty(value: str) -> str:
    return readable_name(value) if value else value


Text = Annotated[
    str, StringConstraints(strip_whitespace=True, max_length=5000), AfterValidator(clean_text)
]


class VendorQuoteItemIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # The line this one was, or was split from. It keeps its place in the document.
    id: uuid.UUID | None = None
    category: Category | None = None
    service: Service | None = None
    description: Annotated[
        str,
        StringConstraints(strip_whitespace=True, min_length=1, max_length=300),
        AfterValidator(readable_name),
    ]
    amount: LineAmount | None = None

    @model_validator(mode="after")
    def service_fits(self):
        if self.category is None:
            self.service = None
        elif self.service is None:
            self.service = Service.OTHER
        elif self.service not in services_of(self.category):
            raise PydanticCustomError("bad_service", "This service is not part of the category.")
        return self


class VendorQuoteFields(BaseModel):
    """Everything the planner can change. An unfinished quote may be saved as a draft."""

    model_config = ConfigDict(extra="forbid")

    vendor_name: Annotated[
        str,
        StringConstraints(strip_whitespace=True, max_length=200),
        AfterValidator(_readable_or_empty),
    ] = ""
    total: Money | None = None
    tax_included: TaxIncluded = TaxIncluded.UNKNOWN
    tax_amount: Money | None = None
    deposit: Money | None = None
    expires_on: Day | None = None
    terms: Text = ""
    notes: Text = ""
    # Empty means the workspace's own. Left out of a change, the stored one is kept.
    currency: Annotated[Currency | None, BeforeValidator(lambda value: value or None)] = None
    items: Annotated[list[VendorQuoteItemIn], Field(max_length=MAX_ITEMS)] = []
    # True confirms it, which is refused while something blocking is wrong.
    confirm: StrictBool = False


class VendorQuoteIn(VendorQuoteFields):
    # The version that was changed. Left out, the change is saved over whatever is there now.
    version: StrictInt | None = None


class VendorQuoteCreate(VendorQuoteFields):
    # Made by the browser, so that sending it again after a lost reply saves no second quote.
    request_id: uuid.UUID | None = None
    # Typed in beside a document that could not be read.
    document_id: uuid.UUID | None = None


class Selection(BaseModel):
    model_config = ConfigDict(extra="forbid")

    selected: StrictBool


class QuoteSourceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    page: int
    words: str
    verified: bool


class VendorQuoteItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    category: Category | None
    service: Service | None
    description: str
    amount: TwoPlaces | None
    source: QuoteSourceOut | None


class ProblemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    code: str
    field: str
    message: str
    blocking: bool


def _values(quote: VendorQuote) -> dict:
    used = {item.category for item in quote.items}
    columns = {name: getattr(quote, name) for name in VendorQuote.__table__.columns.keys()}
    return columns | {"categories": [category for category in Category if category in used]}


class VendorQuoteSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    event_id: uuid.UUID
    document_id: uuid.UUID | None
    vendor_name: str
    status: QuoteStatus
    selected: bool
    total: TwoPlaces | None
    expires_on: date | None
    created_at: datetime
    categories: list[Category]

    @classmethod
    def build(cls, quote: VendorQuote) -> "VendorQuoteSummary":
        return cls.model_validate(_values(quote))


class VendorQuoteOut(VendorQuoteSummary):
    tax_included: TaxIncluded
    tax_amount: TwoPlaces | None
    deposit: TwoPlaces | None
    # The workspace's own when the quote names none.
    currency: str
    # Goes up with every saved change. Choosing changes nothing in the quote, so it stays.
    version: int
    terms: str
    notes: str
    items: list[VendorQuoteItemOut]
    sources: dict[str, QuoteSourceOut]
    problems: list[ProblemOut]
    # Lines and tax minus the stated total. Not zero means that they do not add up.
    difference: TwoPlaces | None

    @classmethod
    def build_full(
        cls, quote: VendorQuote, problems: list[QuoteProblem], currency: str, **more
    ) -> Self:
        """`currency` is the workspace's."""
        extra = {
            "items": quote.items,
            "problems": problems,
            "difference": difference(quote),
            "currency": quote.currency or currency,
        }
        return cls.model_validate(_values(quote) | extra | more)


class ChosenQuoteOut(VendorQuoteOut):
    """The reply to choosing, with the comparison's warnings for all categories of the quote."""

    paid_twice: list[Service]
    may_overlap: list[Service]


class ComparedQuote(BaseModel):
    id: uuid.UUID
    vendor_name: str
    selected: bool
    # Amounts are in this currency. Nothing is converted. Null while it is unclear.
    currency: str | None
    # The whole quote, and the part of it that is for this category, both with tax.
    total: TwoPlaces
    category_amount: TwoPlaces
    per_guest: TwoPlaces
    # Above zero is dearer than the middle of the past events. Null without any, and for a
    # quote in another currency.
    past_difference: TwoPlaces | None
    tax_included: TaxIncluded
    # The category's share of tax that comes on top. Null when no amount is known.
    tax_amount: TwoPlaces | None
    deposit: TwoPlaces | None
    # Of the whole quote.
    deposit_percent: int | None
    expires_on: date | None
    days_left: int | None
    terms: str
    # Before tax. A service that is not here is not included in the quote.
    services: dict[Service, TwoPlaces]


class QuoteComparison(BaseModel):
    category: Category
    guest_count: int
    # Every service that at least one of the quotes has.
    services: list[Service]
    past_amount: TwoPlaces | None
    past_per_guest: TwoPlaces | None
    past_count: int
    quotes: list[ComparedQuote]
    # Services that more than one chosen vendor would be paid for.
    paid_twice: list[Service]
    # Services that another chosen vendor's "other" line may cover too.
    may_overlap: list[Service]
    # Drafts are not compared before the planner has checked them.
    drafts: int
