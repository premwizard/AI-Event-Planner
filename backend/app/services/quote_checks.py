"""What is wrong with a vendor quote, and what it costs per category. Plain values, no database."""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from fractions import Fraction
from math import floor

from app.models.enums import Category, QuoteStatus, TaxIncluded
from app.models.vendor_quote import VendorQuote
from app.services.quote_currency_lists import DOLLARS

ZERO = Decimal("0.00")


@dataclass(frozen=True)
class QuoteProblem:
    code: str
    # A field of the quote, or "items.2" for its third line.
    field: str
    message: str
    # A blocking problem must be solved before the quote can be confirmed.
    blocking: bool


def lines_total(quote: VendorQuote) -> Decimal:
    return sum((item.amount for item in quote.items if item.amount is not None), ZERO)


def added_tax(quote: VendorQuote) -> Decimal:
    """Tax that comes on top of the lines. Included tax is already in them."""
    if quote.tax_included == TaxIncluded.YES or quote.tax_amount is None:
        return ZERO
    return quote.tax_amount


def difference(quote: VendorQuote) -> Decimal | None:
    """How far the lines and tax are above the stated total. Shown, never corrected."""
    if quote.total is None:
        return None
    return lines_total(quote) + added_tax(quote) - quote.total


def _item_problems(quote: VendorQuote) -> list[QuoteProblem]:
    problems = []
    for number, item in enumerate(quote.items):
        field = f"items.{number}"
        if item.amount is None:
            problems.append(QuoteProblem("no_amount", field, "Enter an amount", True))
        if item.category is None:
            message = "Choose what this pays for. Split the line if it covers several things"
            problems.append(QuoteProblem("no_category", field, message, True))
    return problems


def _total_problems(quote: VendorQuote) -> list[QuoteProblem]:
    gap = difference(quote)
    if gap is None:
        return [QuoteProblem("no_total", "total", "Enter the quote total", True)]
    if gap and all(item.amount is not None for item in quote.items):
        side = "over" if gap > 0 else "under"
        message = f"The lines are {abs(gap):,.2f} {side} the quote total"
        return [QuoteProblem("total_differs", "total", message, True)]
    by_category = _lines_by_category(quote)
    if any(amount < 0 for amount in by_category.values()):
        message = "A discount is larger than the lines of its category. Choose another category"
        return [QuoteProblem("negative_category", "items", message, True)]
    return []


def currency_unclear(quote: VendorQuote, currency: str) -> bool:
    """The document names money, such as "$", that may not be the workspace's."""
    source = quote.sources.get("currency")
    if quote.currency is not None or source is None:
        return False
    # Quotes that were read earlier have "only_dollar" instead of the list.
    allowed = DOLLARS if source.get("only_dollar") else source.get("may_be", ())
    return currency not in allowed


def currency_problem(quote: VendorQuote, currency: str) -> str | None:
    """Why the amounts cannot be taken as the workspace's currency. A chosen quote has none."""
    if currency_unclear(quote, currency):
        # A question until the planner answers it, also after confirming, because the amounts
        # could be in any currency.
        return "The quote's currency is not clear. Choose the currency its prices are in"
    if quote.currency is not None and quote.currency != currency:
        return f"This quote is in {quote.currency}, and your prices are in {currency}"
    # A quote that names no currency is taken to be in the workspace's own.
    return None


def _tax_unsure(quote: VendorQuote) -> bool:
    """Tax is said to be included, but the quote's words do not clearly say so."""
    source = quote.sources.get("tax_included")
    checked = quote.status == QuoteStatus.CONFIRMED or source is None or source["verified"]
    return quote.tax_included == TaxIncluded.YES and not checked


def _warnings(quote: VendorQuote, today: date, currency: str) -> list[QuoteProblem]:
    found = []
    if _tax_unsure(quote):
        message = "Check this. The quote does not clearly say that tax is included"
        found.append(QuoteProblem("tax_not_stated", "tax_included", message, False))
    elif quote.tax_included == TaxIncluded.UNKNOWN and quote.tax_amount is None:
        message = "The quote does not say whether tax is included"
        found.append(QuoteProblem("tax_not_stated", "tax_included", message, False))
    elif quote.tax_included == TaxIncluded.NO and quote.tax_amount is None:
        message = "Tax is added later, and the quote does not say how much"
        found.append(QuoteProblem("tax_amount_missing", "tax_amount", message, False))
    if quote.deposit is not None and quote.total is not None and quote.deposit > quote.total:
        message = "The deposit is more than the quote total"
        found.append(QuoteProblem("deposit_above_total", "deposit", message, False))
    if quote.expires_on and quote.expires_on < today:
        found.append(QuoteProblem("expired", "expires_on", "This offer has ended", False))
    if message := currency_problem(quote, currency):
        found.append(QuoteProblem("other_currency", "currency", message, False))
    return found


def _unverified(quote: VendorQuote) -> list[QuoteProblem]:
    # Confirming means that the planner has checked these.
    if quote.status == QuoteStatus.CONFIRMED:
        return []
    # An unsure tax claim and an unclear currency have their own warnings already.
    told = {"tax_included"} if _tax_unsure(quote) else set()
    if quote.currency is None:
        told.add("currency")
    fields = [n for n, source in quote.sources.items() if not source["verified"] and n not in told]
    fields += [
        f"items.{number}"
        for number, item in enumerate(quote.items)
        if item.source and not item.source["verified"]
    ]
    message = "Check this. The quote's own words do not clearly say it"
    return [QuoteProblem("unverified", field, message, False) for field in fields]


def check_quote(quote: VendorQuote, today: date, currency: str) -> list[QuoteProblem]:
    problems = []
    if not quote.vendor_name:
        problems.append(QuoteProblem("no_vendor", "vendor_name", "Enter the vendor's name", True))
    if not quote.items:
        problems.append(QuoteProblem("no_items", "items", "Add at least one line", True))
    problems += _item_problems(quote)
    problems += _total_problems(quote)
    return problems + _warnings(quote, today, currency) + _unverified(quote)


def _lines_by_category(quote: VendorQuote) -> dict[Category, Decimal]:
    totals: dict[Category, Decimal] = {}
    for item in quote.items:
        if item.category is not None and item.amount is not None:
            totals[item.category] = totals.get(item.category, ZERO) + item.amount
    return totals


def tax_shares(quote: VendorQuote) -> dict[Category, Decimal]:
    """The added tax divided over the categories in proportion, to the exact cent."""
    lines = _lines_by_category(quote)
    whole, cents = sum(lines.values(), ZERO), int(added_tax(quote) * 100)
    if whole <= 0:
        # Free lines with a tax: all of it goes to the first one.
        return {c: added_tax(quote) if n == 0 else ZERO for n, c in enumerate(lines)}
    exact = {c: Fraction(amount) * cents / Fraction(whole) for c, amount in lines.items()}
    shares = {category: floor(share) for category, share in exact.items()}
    # Rounding down leaves a few cents over. They go to the largest remainders.
    left = cents - sum(shares.values())
    for category in sorted(exact, key=lambda c: exact[c] - shares[c], reverse=True)[:left]:
        shares[category] += 1
    return {category: Decimal(share).scaleb(-2) for category, share in shares.items()}


def category_totals(quote: VendorQuote) -> dict[Category, Decimal]:
    """What the planner pays per category, tax included. Together exactly the quote's total."""
    taxes = tax_shares(quote)
    return {c: amount + taxes[c] for c, amount in _lines_by_category(quote).items()}
