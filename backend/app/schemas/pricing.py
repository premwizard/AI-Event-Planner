"""Request and response shapes for prices and saved client quotes."""

import uuid
from datetime import date, datetime

from pydantic import BaseModel, ConfigDict

from app.models.enums import Category, ChargeKind, EventType
from app.models.event import Event
from app.schemas.fields import ChargeValue, Money, TwoPlaces
from app.services.chosen_quotes import ChosenVendors
from app.services.pricing import Basis, PastEvent, PriceResult


class PriceUpdate(BaseModel):
    """Replaces the charge and every override, so nothing may be left out."""

    model_config = ConfigDict(extra="forbid")

    charge_kind: ChargeKind
    charge_value: ChargeValue
    overrides: dict[Category, Money]


class PriceLineOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    category: Category
    amount: TwoPlaces | None
    low: TwoPlaces | None
    high: TwoPlaces | None
    basis: Basis
    match_count: int
    low_confidence: bool


class PriceBreakdown(BaseModel):
    """The part of a price that saved quotes keep. Totals are null while an amount is missing."""

    model_config = ConfigDict(from_attributes=True)

    lines: list[PriceLineOut]
    cost: TwoPlaces | None
    cost_low: TwoPlaces | None
    cost_high: TwoPlaces | None
    fee: TwoPlaces | None
    subtotal: TwoPlaces | None
    tax: TwoPlaces | None
    total: TwoPlaces | None


class EvidenceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    event_id: uuid.UUID
    name: str
    guest_count: int
    amount: TwoPlaces
    per_guest: TwoPlaces | None


class PriceLineDetail(PriceLineOut):
    # Catering only.
    per_guest: TwoPlaces | None
    evidence: list[EvidenceOut]
    # The middle of the past events, also when another amount is used.
    past_amount: TwoPlaces | None
    # Who was chosen for this. Never part of a saved quote.
    vendors: list[str]
    # A chosen vendor's tax may come on top of this amount: the quote gives no amount for it.
    tax_not_stated: bool


class SimilarEventOut(BaseModel):
    id: uuid.UUID
    name: str
    guest_count: int
    year: int
    charged_amount: TwoPlaces | None

    @classmethod
    def from_past(cls, past: PastEvent) -> "SimilarEventOut":
        return cls(
            id=past.id,
            name=past.name,
            guest_count=past.guest_count,
            year=past.year,
            charged_amount=past.charged,
        )


class PriceOut(PriceBreakdown):
    """The price screen. What is added here stays out of saved quotes."""

    lines: list[PriceLineDetail]
    complete: bool
    missing: list[Category]
    # Cover the priced lines only, and are null when there are none.
    known_cost: TwoPlaces | None
    known_charge: TwoPlaces | None
    known_total: TwoPlaces | None
    charge_kind: ChargeKind
    charge_value: TwoPlaces
    similar_events: list[SimilarEventOut]

    @classmethod
    def from_result(
        cls, charge: Event | PriceUpdate, result: PriceResult, chosen: ChosenVendors
    ) -> "PriceOut":
        """The charge is the event's saved one, or the one being tried in a preview."""
        return cls(
            **PriceBreakdown.model_validate(result).model_dump(exclude={"lines"}),
            lines=[
                PriceLineDetail(
                    **vars(line),
                    vendors=chosen.names.get(line.category, []),
                    # The planner's own amount does not depend on what the quote says.
                    tax_not_stated=line.basis == Basis.SELECTED_QUOTE
                    and line.category in chosen.tax_not_stated,
                )
                for line in result.lines
            ],
            complete=result.complete,
            missing=result.missing,
            known_cost=result.known_cost,
            known_charge=result.known_charge,
            known_total=result.known_total,
            charge_kind=charge.charge_kind,
            charge_value=charge.charge_value,
            similar_events=[SimilarEventOut.from_past(past) for past in result.similar],
        )


class QuoteSnapshot(BaseModel):
    """Everything a saved quote shows, copied so that later edits cannot change it.

    Saved quotes are read back through this class. A field added later needs a default,
    and none may be renamed or removed, or older quotes would no longer open.
    """

    # Raise this when the meaning of a saved field changes.
    format: int = 1
    business_name: str
    currency: str
    client_name: str
    event_name: str
    event_type: EventType
    event_date: date
    guest_count: int
    charge_kind: ChargeKind
    charge_value: TwoPlaces
    client_tax_rate: TwoPlaces
    yearly_increase: TwoPlaces
    price: PriceBreakdown
    # Why each estimate was that amount. For the planner only.
    similar_events: list[SimilarEventOut]


class ClientQuoteRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # What the planner was looking at. Left out, the price is saved whatever it is now.
    expected_total: Money = None


class ClientQuoteSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    version: int
    total: TwoPlaces
    created_at: datetime


class ClientQuoteOut(ClientQuoteSummary):
    """For the planner only: the snapshot includes vendor costs."""

    event_id: uuid.UUID
    snapshot: QuoteSnapshot


class ClientQuotePrint(BaseModel):
    """What the client may see. Vendor costs and markup must never be added here."""

    business_name: str
    client_name: str
    event_name: str
    event_date: date
    guest_count: int
    currency: str
    services: list[Category]
    # Null for a markup, which the client is not told about.
    planning_fee: TwoPlaces | None
    tax: TwoPlaces
    total: TwoPlaces
    version: int
    created_at: datetime
