"""Suggested client price, worked out from plain values with no database or web code."""

from dataclasses import dataclass
from decimal import Decimal
from enum import StrEnum
from fractions import Fraction
from math import floor
from statistics import median
from uuid import UUID

from app.models.enums import Category, ChargeKind

# With fewer matches than this, one unusual event can swing the median.
CONFIDENT_MATCHES = 3


class Basis(StrEnum):
    """Where a line amount came from."""

    OVERRIDE = "override"
    SELECTED_QUOTE = "selected_quote"
    PAST_EVENTS = "past_events"
    MISSING = "missing"


@dataclass(frozen=True)
class PastEvent:
    id: UUID
    name: str
    guest_count: int
    year: int
    costs: dict[Category, Decimal]
    charged: Decimal | None


@dataclass(frozen=True)
class PriceInput:
    guest_count: int
    year: int
    categories: list[Category]
    charge_kind: ChargeKind
    charge_value: Decimal
    yearly_increase: Decimal  # percent per year
    client_tax_rate: Decimal  # percent
    selected: dict[Category, Decimal]  # totals of the chosen vendor quotes
    overrides: dict[Category, Decimal]  # amounts typed in by the planner


@dataclass(frozen=True)
class Evidence:
    """One past cost behind an estimate, after any yearly increase."""

    event_id: UUID
    name: str
    guest_count: int  # of the past event
    amount: Decimal  # for the new event's guest count, so it compares with the line amount
    per_guest: Decimal | None  # catering only


@dataclass(frozen=True)
class PriceLine:
    category: Category
    amount: Decimal | None
    low: Decimal | None
    high: Decimal | None
    basis: Basis
    match_count: int
    low_confidence: bool
    per_guest: Decimal | None  # catering only
    evidence: list[Evidence]  # oldest first, also when the planner's number or a quote won
    past_amount: Decimal | None  # the middle of the past events, whichever amount won


@dataclass(frozen=True)
class PriceResult:
    lines: list[PriceLine]
    cost: Decimal | None
    cost_low: Decimal | None
    cost_high: Decimal | None
    fee: Decimal | None
    subtotal: Decimal | None
    tax: Decimal | None
    total: Decimal | None
    complete: bool
    similar: list[PastEvent]
    # What can be said while amounts are missing. None when no line is priced, as zero
    # would look like a real price.
    missing: list[Category]
    known_cost: Decimal | None
    known_charge: Decimal | None
    known_total: Decimal | None


@dataclass(frozen=True)
class Totals:
    cost: Decimal
    fee: Decimal
    subtotal: Decimal
    tax: Decimal
    total: Decimal


def money(value: Decimal | Fraction) -> Decimal:
    """Round to two places, halves away from zero."""
    exact = Fraction(value)
    cents = floor(abs(exact) * 100 + Fraction(1, 2))
    return Decimal(cents if exact >= 0 else -cents).scaleb(-2)


def is_similar_size(new: int, past: int) -> bool:
    """True when the past guest count is within 30 percent of the new one, edges included."""
    # Whole numbers only, so an event exactly on the edge is never lost to float error.
    return abs(past - new) * 10 <= new * 3


def _growth(data: PriceInput, event: PastEvent) -> Fraction:
    """How much a past price has risen since. An event dated later is never discounted."""
    return (1 + Fraction(data.yearly_increase) / 100) ** max(0, data.year - event.year)


def _past_amount(category: Category, data: PriceInput, event: PastEvent) -> Fraction:
    """What the past event's cost would be for this new event."""
    # Fractions, because a per-guest price rarely ends and a cut-off one can round the wrong way.
    amount = Fraction(event.costs[category]) * _growth(data, event)
    if category == Category.CATERING:
        # Food is bought per head.
        amount = amount * data.guest_count / event.guest_count
    return amount


def _evidence(category: Category, data: PriceInput, event: PastEvent) -> Evidence:
    per_guest = None
    if category == Category.CATERING:
        cost = Fraction(event.costs[category]) * _growth(data, event)
        per_guest = money(cost / event.guest_count)
    return Evidence(
        event_id=event.id,
        name=event.name,
        guest_count=event.guest_count,
        amount=money(_past_amount(category, data, event)),
        per_guest=per_guest,
    )


def _price_line(category: Category, data: PriceInput, events: list[PastEvent]) -> PriceLine:
    # Events arrive latest first; the evidence reads better in the order they happened.
    used = [event for event in reversed(events) if category in event.costs]
    amounts = [_past_amount(category, data, event) for event in used]
    # The planner's own number wins, then a real quote, then history.
    if category in data.overrides:
        basis, amount = Basis.OVERRIDE, data.overrides[category]
        low = high = amount
    elif category in data.selected:
        basis, amount = Basis.SELECTED_QUOTE, data.selected[category]
        low = high = amount
    elif amounts:
        basis, amount = Basis.PAST_EVENTS, median(amounts)
        low, high = min(amounts), max(amounts)
    else:
        return PriceLine(category, None, None, None, Basis.MISSING, 0, False, None, [], None)

    return PriceLine(
        category=category,
        amount=money(amount),
        low=money(low),
        high=money(high),
        basis=basis,
        match_count=len(amounts),
        low_confidence=basis == Basis.PAST_EVENTS and len(amounts) < CONFIDENT_MATCHES,
        # From the exact amount, because dividing the rounded one could be a cent off.
        per_guest=money(Fraction(amount) / data.guest_count)
        if category == Category.CATERING
        else None,
        evidence=[_evidence(category, data, event) for event in used],
        past_amount=money(median(amounts)) if amounts else None,
    )


def _check_input(data: PriceInput, past: list[PastEvent]) -> None:
    """Last guard: the API should prevent these, but each would give a wrong price silently."""
    if not data.categories:
        raise ValueError("at least one category is needed")
    if len(set(data.categories)) != len(data.categories):
        raise ValueError("duplicate categories would be charged twice")
    if data.guest_count < 1:
        raise ValueError("guest_count must be at least 1")
    if any(event.guest_count < 1 for event in past):
        raise ValueError("every past event needs a guest_count of at least 1")
    if data.yearly_increase <= -100:
        raise ValueError("yearly_increase must be above -100")
    unused = (set(data.selected) | set(data.overrides)) - set(data.categories)
    if unused:
        # Otherwise a quote or typed amount would be left out of the total.
        raise ValueError(f"amounts given for categories not needed: {', '.join(sorted(unused))}")


def _totals(lines: list[PriceLine], data: PriceInput) -> Totals:
    """Add the planner's charge and the client tax to lines that all have an amount."""
    # Sum the rounded lines so the planner can add up what is on screen and get the same cost.
    cost = sum((line.amount for line in lines), Decimal("0.00"))

    # Markup is hidden inside the subtotal; a fee is shown to the client as its own line.
    fee = Decimal("0.00")
    if data.charge_kind == ChargeKind.MARKUP:
        subtotal = money(cost * (1 + data.charge_value / 100))
    else:
        if data.charge_kind == ChargeKind.FLAT_FEE:
            fee = money(data.charge_value)
        else:
            fee = money(cost * data.charge_value / 100)
        subtotal = cost + fee

    tax = money(subtotal * data.client_tax_rate / 100)
    return Totals(cost=cost, fee=fee, subtotal=subtotal, tax=tax, total=subtotal + tax)


def suggest_price(data: PriceInput, past: list[PastEvent]) -> PriceResult:
    """Price the needed categories.

    `past` must already be filtered to the same event type, with the latest event first.
    """
    _check_input(data, past)
    similar = [e for e in past if is_similar_size(data.guest_count, e.guest_count)]
    lines = [_price_line(category, data, similar) for category in data.categories]

    priced = [line for line in lines if line.basis != Basis.MISSING]
    known = _totals(priced, data) if priced else None
    # A total that silently leaves out a category would underquote the client.
    complete = len(priced) == len(lines)
    full = known if complete else None
    return PriceResult(
        lines=lines,
        cost=full and full.cost,
        cost_low=sum((line.low for line in lines), Decimal("0.00")) if complete else None,
        cost_high=sum((line.high for line in lines), Decimal("0.00")) if complete else None,
        fee=full and full.fee,
        subtotal=full and full.subtotal,
        tax=full and full.tax,
        total=full and full.total,
        complete=complete,
        similar=similar,
        missing=[line.category for line in lines if line.basis == Basis.MISSING],
        known_cost=known and known.cost,
        known_charge=known and known.subtotal - known.cost,
        known_total=known and known.total,
    )
