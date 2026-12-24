"""What the chosen vendor quotes mean together. Plain values, no database."""

from dataclasses import dataclass, field
from decimal import Decimal
from itertools import permutations

from app.models.enums import Category, Service, TaxIncluded, services_of
from app.models.vendor_quote import VendorQuote
from app.services.quote_checks import category_totals


@dataclass(frozen=True)
class ChosenVendors:
    """Everything the price needs per category. Made at once, so that it always fits together."""

    # Tax included, as far as the quotes give it.
    totals: dict[Category, Decimal] = field(default_factory=dict)
    # For the planner's own screens only.
    names: dict[Category, list[str]] = field(default_factory=dict)
    # Where a vendor's tax may still come on top, and nobody has said how much.
    tax_not_stated: set[Category] = field(default_factory=set)


@dataclass(frozen=True)
class Overlap:
    """What more than one chosen vendor of a category may be paid for."""

    # The same service from several vendors.
    paid_twice: list[Service]
    # Services that another vendor's "other" line may cover too.
    may_overlap: list[Service]


def add_up(quotes: list[VendorQuote]) -> ChosenVendors:
    chosen = ChosenVendors()
    for quote in quotes:
        tax_missing = quote.tax_included != TaxIncluded.YES and quote.tax_amount is None
        for category, amount in category_totals(quote).items():
            chosen.totals[category] = chosen.totals.get(category, Decimal(0)) + amount
            chosen.names.setdefault(category, []).append(quote.vendor_name)
            if tax_missing:
                chosen.tax_not_stated.add(category)
    return chosen


def _paid_services(quote: VendorQuote, category: Category) -> set[Service]:
    """Nearly every vendor delivers something, and a discount is not something paid for."""
    lines = (item for item in quote.items if item.category == category)
    return {item.service for item in lines if item.amount >= 0} - {Service.DELIVERY}


def find_overlap(quotes: list[VendorQuote], category: Category) -> Overlap:
    offers = [services for quote in quotes if (services := _paid_services(quote, category))]
    twice, maybe = set(), set()
    for one, another in permutations(offers, 2):
        twice |= one & another - {Service.OTHER}
        if Service.OTHER in another:
            maybe |= one | {Service.OTHER}
    order = services_of(category)
    return Overlap(
        paid_twice=[service for service in order if service in twice],
        may_overlap=[service for service in order if service in maybe - twice],
    )


def overlap_of(quote: VendorQuote, chosen: list[VendorQuote]) -> Overlap:
    """The comparison's warnings for every category of this quote, in one list each."""
    categories = {item.category for item in quote.items}
    found = [find_overlap(chosen, category) for category in categories]
    twice = {service for overlap in found for service in overlap.paid_twice}
    maybe = {service for overlap in found for service in overlap.may_overlap}
    return Overlap(
        paid_twice=[service for service in Service if service in twice],
        may_overlap=[service for service in Service if service in maybe],
    )


def paid_twice_with(quote: VendorQuote, chosen: list[VendorQuote]) -> list[Service]:
    """What this quote and another chosen vendor both charge for. The quote itself may be
    chosen or not. What two other vendors share has nothing to do with it."""
    others = [other for other in chosen if other.id != quote.id]
    twice = {
        service for other in others for service in overlap_of(quote, [quote, other]).paid_twice
    }
    return [service for service in Service if service in twice]
