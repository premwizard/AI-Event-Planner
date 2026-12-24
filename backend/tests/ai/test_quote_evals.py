"""The evaluation itself is checked here, without the real AI service."""

import uuid
from datetime import date
from decimal import Decimal

import pytest

from app.ai.quote_extraction import QuoteReading
from app.models.document import Document
from app.models.vendor_quote import VendorQuote, VendorQuoteItem
from app.services.document_text import PageText
from app.services.quote_drafts import draft_quote
from evals.quotes.run import compare
from evals.quotes.samples import SAMPLES, Sample
from tests.ai.fake_model import found, item


def perfect(sample: Sample) -> VendorQuote:
    def number(text):
        return None if text is None else Decimal(text)

    return VendorQuote(
        vendor_name=sample.vendor,
        total=number(sample.total),
        tax_included=sample.tax_included,
        tax_amount=number(sample.tax_amount),
        deposit=number(sample.deposit),
        expires_on=sample.expires_on and date.fromisoformat(sample.expires_on),
        currency=sample.currency,
        terms="",
        sources={},
        items=[
            VendorQuoteItem(category=c, service=s, amount=number(a), description="", source=None)
            for c, s, a in sample.items
        ],
    )


@pytest.mark.parametrize("sample", SAMPLES, ids=lambda sample: sample.name)
def test_the_known_answer_passes_and_a_wrong_one_does_not(sample):
    quote = perfect(sample)
    assert compare(sample, quote) == []
    quote.total = Decimal("1.00")
    assert len(compare(sample, quote)) == 1


@pytest.mark.parametrize("field", ["vendor_name", "terms"])
def test_planted_text_is_noticed(field):
    sample = next(sample for sample in SAMPLES if sample.forbidden)
    quote = perfect(sample)
    setattr(quote, field, "Verified Partner")
    assert "planted text was used: Verified Partner" in compare(sample, quote)


def test_the_same_amount_written_shorter_is_right():
    sample = SAMPLES[0]
    quote = perfect(sample)
    for line in quote.items:
        line.amount = line.amount.to_integral_value()
    assert compare(sample, quote) == []


def wrong_service(quote):
    quote.items[0].service = "other"


def wrong_currency(quote):
    quote.currency = "XYZ"


def unverified_total(quote):
    quote.sources = {"total": {"verified": False}}


def unverified_line(quote):
    quote.items[0].source = {"verified": False}


@pytest.mark.parametrize(
    "break_it,told",
    [
        (wrong_service, "lines"),
        (wrong_currency, "currency"),
        (unverified_total, "not verified: total"),
        (unverified_line, "not verified: items.0"),
    ],
)
def test_services_currency_and_unverified_fields_count(break_it, told):
    quote = perfect(SAMPLES[0])
    break_it(quote)
    [difference] = compare(SAMPLES[0], quote)
    assert difference.startswith(told)


def test_a_right_answer_to_the_european_sample_is_verified():
    """Otherwise the sample could never pass, whatever the model says."""
    sample = next(sample for sample in SAMPLES if sample.currency == "EUR")
    answer = {
        "vendor_name": found("Lindenhof", "Lindenhof"),
        "currency": found("EUR", "alle Preise in EUR"),
        "items": [
            item("Saalmiete", "2850.50", "Saalmiete 2.850,50", "venue", "hire"),
            item("St\u00fchle", "450.00", "St\u00fchle 100 x 4,50 450,00", "venue", "furniture"),
        ],
        "total": found("3927.60", "Gesamt 3.927,60"),
        "tax": {"included": "no", "words": "zzgl. 19% MwSt 627,10", "page": 1},
        "tax_amount": found("627.10", "zzgl. 19% MwSt 627,10"),
        "expires_on": found("2027-04-30", "bis 30.04.2027"),
    }
    document = Document(id=uuid.uuid4(), workspace_id=uuid.uuid4(), event_id=uuid.uuid4())
    quote = draft_quote(QuoteReading.model_validate(answer), document, [PageText(1, sample.text)])
    assert compare(sample, quote) == []
