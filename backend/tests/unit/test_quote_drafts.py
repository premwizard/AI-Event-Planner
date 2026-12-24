import uuid
from datetime import date
from decimal import Decimal

import pytest

from app.models.document import Document
from app.services.document_text import PageText
from app.services.quote_drafts import draft_quote
from app.services.quote_words import find_words, read_amount, says_amount, says_date
from tests.ai.fake_model import QUOTE_TEXT, found, item, reading


def draft(text=QUOTE_TEXT, **changes):
    document = Document(id=uuid.uuid4(), workspace_id=uuid.uuid4(), event_id=uuid.uuid4())
    return draft_quote(reading(**changes), document, [PageText(1, text)])


def test_a_good_answer_becomes_a_verified_draft():
    quote = draft()
    assert (quote.vendor_name, quote.total) == ("Green Fork Kitchen", Decimal("6180.00"))
    assert [i.amount for i in quote.items] == [Decimal("4680.00"), Decimal("540"), Decimal("960")]
    assert quote.expires_on == date(2026, 12, 28)
    assert quote.terms == "Final numbers are needed 30 days before the event."
    assert all(source["verified"] for source in quote.sources.values())
    assert all(i.source["verified"] for i in quote.items)
    # The page's own spacing, so that the screen can find it again.
    assert quote.items[1].source["words"] in QUOTE_TEXT


def test_a_share_is_turned_into_an_amount_by_code():
    assert draft().deposit == Decimal("3090.00")
    assert draft(total=None).deposit is None


def test_missing_fields_stay_empty():
    quote = draft(vendor_name=None, total=None, deposit=None, expires_on=None, items=[], terms=[])
    assert (quote.vendor_name, quote.total, quote.deposit) == ("", None, None)
    assert (quote.expires_on, quote.items, quote.tax_included) == (None, [], "unknown")


def test_words_that_are_not_there_are_marked():
    quote = draft(total=found("9999.00", "Total 9,999.00"), vendor_name=found("Acme", "Acme Ltd"))
    assert quote.sources["total"]["verified"] is False
    assert quote.sources["vendor_name"]["verified"] is False


def test_a_misread_digit_is_marked_although_the_words_exist():
    quote = draft(total=found("6810.00", "Total 6,180.00"))
    assert quote.total == Decimal("6810.00")
    assert quote.sources["total"]["verified"] is False


def test_a_line_without_its_own_price_is_multiplied_by_code():
    text = "Buffet 180 guests at 950.50 each"
    line = item("Buffet", None, text, quantity="180", unit_price="950.50")
    first = draft(text, items=[line]).items[0]
    assert (first.amount, first.source["verified"]) == (Decimal("171090.00"), True)
    only_unit = item("Buffet", None, text, unit_price="950.50")
    assert draft(text, items=[only_unit]).items[0].amount is None


def test_unreadable_amounts_are_left_out():
    quote = draft(items=[item("Dinner", "about 4680", "Seasonal dinner")], total=found("-5", "x"))
    assert (quote.items[0].amount, quote.total) == (None, None)


def test_a_service_of_another_category_becomes_other():
    line = item("Dinner", "540", "Dessert table", category="music", service="food")
    assert draft(items=[line]).items[0].service == "other"
    package = item("Package", "540", "Dessert table", category=None, service="food")
    assert (draft(items=[package]).items[0].service) is None


def test_tax_included_needs_words_that_exist():
    claim = {"included": "yes", "words": "All prices include GST", "page": 1}
    assert draft(tax=claim).tax_included == "unknown"
    assert draft(QUOTE_TEXT + "All prices include GST", tax=claim).tax_included == "yes"


def test_a_stated_tax_is_on_top_unless_the_lines_already_make_the_total():
    tax = found("100.00", "GST 100.00")
    assert draft(QUOTE_TEXT + "GST 100.00", tax_amount=tax).tax_included == "yes"
    more = {"tax_amount": tax, "total": found("6280.00", "Total 6,280.00")}
    assert draft(QUOTE_TEXT + "GST 100.00", **more).tax_included == "no"


@pytest.mark.parametrize(
    "words,amount,found",
    [
        ("Total 1,20,000.00", "120000", True),
        ("Total 4.680,50 EUR", "4680.50", True),
        ("Total 4 680", "4680", True),
        ("180 at 26.00 4,680.00", "4680", True),
        ("180 at 26.00 4,680.00", "26", True),
        ("Total 46800", "4680", False),
        ("Discount -500", "-500", True),
    ],
)
def test_amounts_are_found_however_they_are_written(words, amount, found):
    assert says_amount(words, Decimal(amount)) is found


@pytest.mark.parametrize(
    "text,amount",
    [("4,680.00", "4680.00"), ("1,20,000", "120000"), ("12.345", None), ("", None), (None, None)],
)
def test_amounts_are_read_strictly(text, amount):
    assert read_amount(text) == (amount and Decimal(amount))


@pytest.mark.parametrize(
    "words,sure",
    [
        ("until 5 April 2027", True),
        ("until 05/04/2027", False),
        ("until 25/04/2027", False),
        ("until 05/05/2027", True),
        ("until 15 April", False),
    ],
)
def test_a_date_with_two_meanings_is_not_sure(words, sure):
    assert says_date(words, date(2027, 5 if "05/05" in words else 4, 5)) is sure


def test_words_are_looked_for_on_other_pages_too():
    pages = [PageText(1, "Total 5"), PageText(2, "Total   5\nTotal 6")]
    assert find_words("total 5", 2, pages) == (2, "Total   5")
    assert find_words("Total 6", 1, pages) == (2, "Total 6")
    assert find_words("  ", 1, pages) is None
