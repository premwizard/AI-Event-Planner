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
from app.services.quote_words import (
    find_words,
    read_amount,
    read_date,
    says_amount,
    says_date,
    says_text,
)

MAX_ITEMS = 100
MAX_TERMS = 8
MOST = Decimal("9999999999.99")


def _source(place: tuple[int, str] | None, claim: Found | FoundItem, backed: bool) -> dict:
    page, words = place or (claim.page, claim.words[:300])
    return {"page": page, "words": words, "verified": place is not None and backed}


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
        self.keep("deposit", claim, lambda words: "%" in words and says_amount(words, share))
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
        # "Included" would silence a warning, so it needs words that are really there.
        if place is not None:
            included = claim.included
            draft.sources["tax_included"] = {"page": place[0], "words": place[1], "verified": True}
    if included == TaxIncluded.UNKNOWN and amount is not None:
        # A stated tax is on top of the lines, unless the lines alone already make the total.
        included = TaxIncluded.YES if lines == total else TaxIncluded.NO
    return included, amount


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

    currency = draft.text("currency", reading.currency, 3).upper()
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
        currency=currency if len(currency) == 3 and currency.isalpha() else None,
        terms="\n".join(terms),
        notes="",
        sources=draft.sources,
        items=items,
    )
