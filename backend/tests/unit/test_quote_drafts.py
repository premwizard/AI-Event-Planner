import uuid
from datetime import date
from decimal import Decimal

import pytest

from app.models.document import Document
from app.services.document_text import PageText
from app.services.quote_checks import check_quote
from app.services.quote_drafts import draft_quote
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


def test_the_total_is_not_found_inside_the_subtotal():
    text = "Hall 400.00\nSubtotal 400.00\nTotal 400.00"
    quote = draft(text, total=found("400.00", "Total 400.00"))
    assert quote.sources["total"] == {"page": 1, "words": "Total 400.00", "verified": True}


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
    quote = draft(QUOTE_TEXT + "All prices include GST", tax=claim)
    assert (quote.tax_included, quote.sources["tax_included"]["verified"]) == ("yes", True)


@pytest.mark.parametrize("words", ["Prices exclude GST.", "GST 18% applicable", "Total 1000.00"])
def test_tax_included_is_kept_but_marked_when_the_words_do_not_say_it(words):
    claim = {"included": "yes", "words": words, "page": 1}
    quote = draft(QUOTE_TEXT + words, tax=claim)
    assert (quote.tax_included, quote.sources["tax_included"]["verified"]) == ("yes", False)
    problems = [p for p in check_quote(quote, date(2026, 12, 1), "INR")]
    assert [(p.code, p.field) for p in problems] == [("tax_not_stated", "tax_included")]


def test_a_european_quote_is_never_a_hundred_times_too_large():
    text = "Saal 850,50\nTotal 850,50"
    copied = {
        "items": [item("Saal", "850,50", "Saal 850,50")],
        "total": found("850,50", "Total 850,50"),
    }
    quote = draft(text, **copied)
    assert (quote.items[0].amount, quote.total) == (None, None)
    rewritten = {"items": [item("Saal", "850.50", "Saal 850,50")]}
    line = draft(text, **rewritten).items[0]
    assert (line.amount, line.source["verified"]) == (Decimal("850.50"), True)


def test_a_line_is_checked_against_its_own_words():
    quote = draft(items=[item("Dessert table", "450.00", "Dessert table 180 at 3.00 540.00")])
    assert (quote.items[0].amount, quote.items[0].source["verified"]) == (Decimal("450.00"), False)


def test_a_cut_total_is_marked():
    cut = {"items": [item("Hall", "4800.00", "4,800.00")], "total": found("4800.00", "4,800.00")}
    quote = draft("Hall 14,800.00", **cut)
    assert (quote.items[0].source["verified"], quote.sources["total"]["verified"]) == (False, False)


def test_a_percentage_is_not_a_deposit_amount():
    words = "A deposit of 50% holds the date."
    quote = draft(deposit=found("50", words))
    assert (quote.deposit, quote.sources["deposit"]["verified"]) == (Decimal("50"), False)
    other = draft(deposit=found("5%", words))
    assert other.sources["deposit"]["verified"] is False


PRICES = "Hall 5,000.00\nTotal 5,000.00\n"
QUESTION, NOTHING = "question", "nothing"
# A sign that several countries share: a question only where the workspace does not use it.
SHARED_RS = "shared rs"


@pytest.mark.parametrize(
    "text,claim,expected",
    [
        # The document names one currency. What the model says does not matter.
        ("Total Rs 5,000", None, SHARED_RS),
        ("Total Rs 5,000", ("INR", "Total Rs 5,000"), "INR"),
        ("Total Rs 5,000", ("USD", "Total Rs 5,000"), QUESTION),
        ("Prices in USD", None, "USD"),
        ("Prices in USD", ("INR", "Prices in USD"), QUESTION),
        ("Amount (EUR)", None, "EUR"),
        ("Total \u20ac 5.000,00", ("Euro", "Total \u20ac 5.000,00"), "EUR"),
        ("Total USD 500 ($)", None, "USD"),
        ("Rate per plate USD\nSoup 40.00", None, "USD"),
        ("Prices in Indian Rs", None, "INR"),
        ("Total\u20b9500", None, "INR"),
        ("US $ 500, U.S. dollars", None, "USD"),
        # It names an unclear one, or several.
        ("Prices in $", None, QUESTION),
        ("Prices in $", ("INR", "Prices in $"), QUESTION),
        ("Prices in $", ("USD", "Prices in $"), "USD"),
        ("Total Sri Lankan Rs 5,000", ("INR", "Total Sri Lankan Rs 5,000"), QUESTION),
        ("PKR Rs. 500", ("INR", "PKR Rs. 500"), QUESTION),
        ("Dhs 5,000", None, QUESTION),
        ("Total \u0e3f 5,000", None, "THB"),
        ("Total Rs 5,000\nAbout USD 60", None, QUESTION),
        # Several, and the model points at the words that settle it.
        ("Total Rs 5,000\nAbout USD 60", ("INR", "Total Rs 5,000"), "INR"),
        # Words from a bank footer do not settle what the prices are in.
        ("Prices in $\nINR account at our bank", ("INR", "INR account"), QUESTION),
        # No mark at all.
        ("", None, NOTHING),
        ("Butter, 5 pounds of it", None, NOTHING),
        ("Australian wines, British staff, ALL PRICES, TOP TABLE", None, NOTHING),
        ("Pay to our bank: USD account, SWIFT ABCD", None, NOTHING),
        ("Total Rs 5,000\nPay to our bank: USD account", None, SHARED_RS),
        ("Pay USD 5,000 to our bank account", None, "USD"),
        # A name that only the model knows.
        ("500 taler", ("taler", "500 taler"), QUESTION),
    ],
)
def test_the_document_decides_about_its_currency(text, claim, expected):
    claim = claim and found(*claim)
    facts = {}
    if claim and text == "Total Rs 5,000\nAbout USD 60":
        # Only the line of the real total settles a mixed quote.
        facts["total"] = found("5000.00", "Total Rs 5,000")
    quote = draft(PRICES + text, currency=claim, **facts)
    source = quote.sources.get("currency")
    if expected == NOTHING:
        assert (quote.currency, source) == (None, None)
    elif expected == QUESTION:
        assert (quote.currency, source["verified"]) == (None, False)
        assert source["words"] in PRICES + text
    elif expected == SHARED_RS:
        asking = {
            workspace: any(
                p.field == "currency" for p in check_quote(quote, date(2026, 12, 1), workspace)
            )
            for workspace in ("INR", "LKR", "USD")
        }
        assert (quote.currency, asking) == (None, {"INR": False, "LKR": False, "USD": True})
    else:
        assert (quote.currency, source["verified"]) == (expected, True)


def test_a_guess_without_any_mark_stays_unverified():
    quote = draft(PRICES, currency=found("INR", "Total 5,000.00"))
    assert (quote.currency, quote.sources["currency"]["verified"]) == ("INR", False)


def test_the_question_shows_the_words_that_do_not_fit():
    quote = draft("Total Rs 5,000\nHall Rs 5,000\nabout $ 60", currency=None)
    assert quote.sources["currency"]["words"] == "about $ 60"


@pytest.mark.parametrize(
    "text,workspace,problems",
    [
        ("Prices in $", "USD", []),
        ("Prices in $", "SGD", []),
        ("A $500 deposit", "USD", []),
        ("TOTAL IS $500", "USD", []),
        ("Prices in Jamaican dollars", "USD", ["other_currency"]),
        ("Total R$ 500", "USD", ["other_currency"]),
        ("Prices in $", "INR", ["other_currency"]),
        ("Prices in $\nor Rs 5,000", "USD", ["other_currency"]),
        ("Rs 5,000\nor $ 60", "USD", ["other_currency"]),
    ],
)
def test_a_dollar_workspace_takes_a_bare_dollar_as_its_own(text, workspace, problems):
    quote = draft(text, currency=None)
    checked = check_quote(quote, date(2026, 12, 1), workspace)
    assert [p.code for p in checked if p.field == "currency"] == problems


def test_an_offer_with_another_year_is_marked():
    words = "This offer stands until 28 December 2026."
    assert draft(expires_on=found("2027-12-28", words)).sources["expires_on"]["verified"] is False


def test_words_that_cannot_be_stored_are_cleaned():
    quote = draft(
        total=found("9.00", "Total\x00 9.00"), items=[item("Hall", "9.00", "Hall\x00 9.00")]
    )
    assert "\x00" not in quote.sources["total"]["words"] + quote.items[0].source["words"]


def test_a_stated_tax_is_on_top_unless_the_lines_already_make_the_total():
    tax = found("100.00", "GST 100.00")
    assert draft(QUOTE_TEXT + "GST 100.00", tax_amount=tax).tax_included == "yes"
    more = {"tax_amount": tax, "total": found("6280.00", "Total 6,280.00")}
    assert draft(QUOTE_TEXT + "GST 100.00", **more).tax_included == "no"
