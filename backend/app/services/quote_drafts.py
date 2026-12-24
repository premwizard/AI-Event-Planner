"""Turns the model's answer into a draft quote, and marks everything the document does not back."""

from decimal import Decimal

from app.ai.quote_extraction import Found, FoundItem, QuoteReading
from app.models.document import Document
from app.models.enums import Service, TaxIncluded, services_of
from app.models.vendor_quote import VendorQuote, VendorQuoteItem
from app.schemas.fields import FIRST_YEAR, LAST_YEAR
from app.services.document_reader import clean_text
from app.services.document_text import PageText
from app.services.pricing import money
from app.services.quote_currency import DOLLAR, document_currency, read_currency, says_currency
from app.services.quote_numbers import read_amount, says_amount, says_percent
from app.services.quote_tax import says_tax
from app.services.quote_words import (
    find_words,
    read_date,
    says_date,
    says_text,
)

MAX_ITEMS = 100
MAX_TERMS = 8
MOST = Decimal("9999999999.99")


def _source(place: tuple[int, str] | None, claim: Found | FoundItem, backed: bool) -> dict:
    # The page's text is clean already. The model's own words may hold what cannot be stored.
    page, words = place or (claim.page, clean_text(claim.words[:300]))
    return {"page": page, "words": words, "verified": place is not None and bool(backed)}


def _one_line(text: str, limit: int) -> str:
    return " ".join(clean_text(text).split())[:limit].strip()


class _Draft:
    """Collects the values and their sources while the answer is read field by field."""

    def __init__(self, pages: list[PageText]):
        self.pages = pages
        self.sources: dict[str, dict] = {}

    def keep(self, field: str, claim: Found, says) -> None:
        place = find_words(claim.words, claim.page, self.pages)
        self.sources[field] = _source(place, claim, place is not None and says(place[1]))

    def text(self, field: str, claim: Found | None, limit: int) -> str:
        value = _one_line(claim.value, limit) if claim else ""
        if value:
            self.keep(field, claim, lambda words: says_text(words, value))
        return value

    def amount(self, field: str, claim: Found | None) -> Decimal | None:
        amount = read_amount(claim.value) if claim else None
        if amount is None or amount < 0:
            return None
        self.keep(field, claim, lambda words: says_amount(words, amount))
        return amount

    def deposit(self, claim: Found | None, total: Decimal | None) -> Decimal | None:
        """A share of the total is worked out here, because the model must not calculate."""
        if claim is None or not claim.value.strip().endswith("%"):
            return self.amount("deposit", claim)
        share = read_amount(claim.value.strip().rstrip("% "))
        if share is None or not 0 <= share <= 100 or total is None:
            return None
        self.keep("deposit", claim, lambda words: says_percent(words, share))
        return money(total * share / 100)

    def item(self, claim: FoundItem, position: int) -> VendorQuoteItem:
        amount, numbers = read_amount(claim.amount), []
        if amount is not None:
            numbers = [amount]
        else:
            quantity, unit_price = read_amount(claim.quantity), read_amount(claim.unit_price)
            if quantity is not None and unit_price is not None:
                product = money(quantity * unit_price)
                if abs(product) <= MOST:
                    amount, numbers = product, [quantity, unit_price]
        service = claim.service or (Service.OTHER if claim.category else None)
        if claim.category is None:
            service = None
        elif service not in services_of(claim.category):
            service = Service.OTHER
        place = find_words(claim.words, claim.page, self.pages)
        backed = place is not None and all(says_amount(place[1], number) for number in numbers)
        return VendorQuoteItem(
            position=position,
            category=claim.category,
            service=service,
            description=_one_line(claim.description, 300) or "Item",
            amount=amount,
            source=_source(place, claim, backed),
        )


def _tax(
    draft: _Draft, reading: QuoteReading, lines: Decimal, total: Decimal | None
) -> tuple[TaxIncluded, Decimal | None]:
    amount = draft.amount("tax_amount", reading.tax_amount)
    included = TaxIncluded.UNKNOWN
    claim = reading.tax
    if claim and claim.included != TaxIncluded.UNKNOWN:
        place = find_words(claim.words, claim.page, draft.pages)
        # Words that are nowhere in the document are no claim at all. Words that do not clearly
        # say it leave the claim unverified, and that still shows a warning.
        if place is not None:
            included = claim.included
            sure = says_tax(place[1], included=included == TaxIncluded.YES)
            draft.sources["tax_included"] = {"page": place[0], "words": place[1], "verified": sure}
    if included == TaxIncluded.UNKNOWN and amount is not None:
        # A stated tax is on top of the lines, unless the lines alone already make the total.
        included = TaxIncluded.YES if lines == total else TaxIncluded.NO
    return included, amount


def _currency(draft: _Draft, reading: QuoteReading) -> str | None:
    """The document's own marks decide. The model only settles which of several is meant.

    An unclear currency is None with a source: a question that stays until the planner answers.
    """
    claim, claimed = reading.currency, None
    if claim and claim.value.strip():
        claimed = read_currency(claim.value)
        draft.keep("currency", claim, lambda words: claimed and says_currency(words, claimed))
    seen = document_currency(draft.pages)
    if seen is None:
        return claimed
    verified = claimed in seen.marks and draft.sources["currency"]["verified"]
    if verified and seen.code in (None, claimed):
        return claimed
    draft.sources["currency"] = {
        "page": seen.page,
        "words": seen.words,
        "verified": seen.code is not None,
        # A bare "$" is no question for a workspace that uses dollars itself.
        "only_dollar": seen.marks == {DOLLAR},
    }
    return seen.code


def draft_quote(reading: QuoteReading, document: Document, pages: list[PageText]) -> VendorQuote:
    draft = _Draft(pages)
    items = [draft.item(claim, number) for number, claim in enumerate(reading.items[:MAX_ITEMS])]
    lines = sum((item.amount for item in items if item.amount is not None), Decimal(0))
    total = draft.amount("total", reading.total)
    included, tax_amount = _tax(draft, reading, lines, total)

    expires_on = read_date(reading.expires_on.value) if reading.expires_on else None
    if expires_on and not FIRST_YEAR <= expires_on.year <= LAST_YEAR:
        expires_on = None
    if expires_on:
        draft.keep("expires_on", reading.expires_on, lambda words: says_date(words, expires_on))

    # Terms that the document does not contain are dropped: there is no amount to check them by.
    terms = [
        " ".join(place[1].split())
        for claim in reading.terms[:MAX_TERMS]
        if (place := find_words(claim.words, claim.page, pages))
    ]
    if terms:
        first = next(c for c in reading.terms if find_words(c.words, c.page, pages))
        draft.keep("terms", first, lambda words: True)
    return VendorQuote(
        workspace_id=document.workspace_id,
        event_id=document.event_id,
        document_id=document.id,
        vendor_name=draft.text("vendor_name", reading.vendor_name, 200),
        total=total,
        tax_included=included,
        tax_amount=tax_amount,
        deposit=draft.deposit(reading.deposit, total),
        expires_on=expires_on,
        currency=_currency(draft, reading),
        terms="\n".join(terms),
        notes="",
        sources=draft.sources,
        items=items,
    )
