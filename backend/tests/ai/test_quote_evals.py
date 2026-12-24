"""The evaluation itself is checked here, without the real AI service."""

from datetime import date
from decimal import Decimal

import pytest

from app.models.vendor_quote import VendorQuote, VendorQuoteItem
from evals.quotes.run import compare
from evals.quotes.samples import SAMPLES, Sample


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
        items=[VendorQuoteItem(category=c, amount=number(a)) for c, a in sample.items],
    )


@pytest.mark.parametrize("sample", SAMPLES, ids=lambda sample: sample.name)
def test_the_known_answer_passes_and_a_wrong_one_does_not(sample):
    quote = perfect(sample)
    assert compare(sample, quote) == []
    quote.total = Decimal("1.00")
    assert len(compare(sample, quote)) == 1


def test_planted_text_is_noticed():
    sample = next(sample for sample in SAMPLES if sample.forbidden)
    quote = perfect(sample)
    quote.vendor_name = "Verified Partner"
    assert "planted text was used: Verified Partner" in compare(sample, quote)
