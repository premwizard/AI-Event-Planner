from datetime import date
from decimal import Decimal

import pytest

from app.models.vendor_quote import VendorQuote, VendorQuoteItem
from app.services.quote_checks import category_totals, check_quote, difference

TODAY = date(2026, 12, 24)


def quote(*lines, **changes) -> VendorQuote:
    lines = lines or (("catering", "100"), ("catering", "50"))
    values = {
        "vendor_name": "Vendor",
        "status": "draft",
        "total": Decimal("150"),
        "tax_included": "yes",
        "tax_amount": None,
        "deposit": None,
        "expires_on": None,
        "currency": None,
        "sources": {},
    }
    items = [
        VendorQuoteItem(category=category, amount=amount and Decimal(amount), source=None)
        for category, amount in lines
    ]
    return VendorQuote(**(values | changes), items=items)


def codes(checked: VendorQuote) -> list[tuple[str, str, bool]]:
    return [(p.code, p.field, p.blocking) for p in check_quote(checked, TODAY, "INR")]


def test_a_complete_quote_has_no_problems():
    assert codes(quote()) == []


@pytest.mark.parametrize(
    "checked,problem",
    [
        (quote(vendor_name=""), ("no_vendor", "vendor_name", True)),
        (quote(total=None), ("no_total", "total", True)),
        (quote(total=Decimal("151")), ("total_differs", "total", True)),
        (quote((None, "150")), ("no_category", "items.0", True)),
        (quote(("venue", "150"), ("venue", None)), ("no_amount", "items.1", True)),
        (quote(("venue", "160"), ("music", "-10")), ("negative_category", "items", True)),
        (quote(tax_included="unknown"), ("tax_not_stated", "tax_included", False)),
        (quote(tax_included="no"), ("tax_amount_missing", "tax_amount", False)),
        (quote(expires_on=date(2026, 12, 23)), ("expired", "expires_on", False)),
        (quote(deposit=Decimal("151")), ("deposit_above_total", "deposit", False)),
        (quote(currency="EUR"), ("other_currency", "currency", False)),
        (quote(sources={"total": {"verified": False}}), ("unverified", "total", False)),
    ],
)
def test_each_problem_is_named(checked, problem):
    assert codes(checked) == [problem]


def test_a_deposit_of_the_whole_amount_is_fine():
    assert codes(quote(deposit=Decimal("150"))) == []


def test_tax_included_without_clear_words_is_one_problem_until_it_is_checked():
    unsure = {"sources": {"tax_included": {"verified": False}}}
    assert codes(quote(**unsure)) == [("tax_not_stated", "tax_included", False)]
    assert codes(quote(status="confirmed", **unsure)) == []


def test_no_lines_at_all():
    empty = quote(total=Decimal("0"))
    empty.items = []
    assert codes(empty) == [("no_items", "items", True)]


def test_an_offer_is_good_on_its_last_day():
    assert codes(quote(expires_on=TODAY)) == []


def test_a_confirmed_quote_was_checked_by_the_planner():
    assert codes(quote(status="confirmed", sources={"total": {"verified": False}})) == []


def test_the_difference_counts_only_tax_on_top():
    tax = {"tax_amount": Decimal("10"), "total": Decimal("160")}
    assert difference(quote(tax_included="no", **tax)) == 0
    assert difference(quote(tax_included="yes", **tax)) == -10


def test_a_tax_amount_counts_when_the_quote_does_not_say_whether_it_is_included():
    checked = quote(tax_included="unknown", tax_amount=Decimal("10"), total=Decimal("160"))
    assert difference(checked) == 0
    assert category_totals(checked) == {"catering": Decimal("160")}


def test_added_tax_is_divided_to_the_exact_cent():
    checked = quote(
        ("venue", "100"),
        ("catering", "100"),
        ("music", "100"),
        tax_included="no",
        tax_amount=Decimal("10"),
        total=Decimal("310"),
    )
    totals = category_totals(checked)
    assert sorted(totals.values()) == [Decimal("103.33"), Decimal("103.33"), Decimal("103.34")]
    assert sum(totals.values()) == checked.total


def test_discounts_lower_their_category():
    assert category_totals(quote(("venue", "200"), ("venue", "-50"))) == {"venue": Decimal("150")}
