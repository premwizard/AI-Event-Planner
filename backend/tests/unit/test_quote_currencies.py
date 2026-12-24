"""Whole quotes, and what a planner sees: a home quote never asks, a foreign one is never home."""

import uuid
from datetime import date

import pytest

from app.models.document import Document
from app.models.vendor_quote import VendorQuote
from app.services.document_text import PageText
from app.services.quote_checks import check_quote
from app.services.quote_drafts import draft_quote
from tests.ai.fake_model import found, item, reading

ASKS = "asks"


def read(text: str, claim=None, **facts) -> VendorQuote:
    """`claim` is the model's currency, alone or with the words that it points at."""
    if claim:
        value, words = (claim, text.split("\n")[-1]) if isinstance(claim, str) else claim
        claim = found(value, words)
    document = Document(id=uuid.uuid4(), workspace_id=uuid.uuid4(), event_id=uuid.uuid4())
    answer = reading(currency=claim, **({"items": []} | facts))
    return draft_quote(answer, document, [PageText(1, text)])


def currency_in(workspace: str, quote: VendorQuote) -> str:
    """The currency that the amounts are taken to be in, or that the planner is asked."""
    problems = check_quote(quote, date(2026, 12, 1), workspace)
    if any(p.code == "unverified" and p.field == "currency" for p in problems):
        return ASKS
    if quote.currency is None and any(p.field == "currency" for p in problems):
        return ASKS
    return quote.currency or workspace


HOME = [
    ("INR", "Hall Rs. 5,000/-\nTotal Rs. 5,000/-", None),
    ("INR", "Hall Rs. 5,000/-\nTotal Rs. 5,000/-", "INR"),
    ("INR", "Total \u20b95,000", None),
    ("INR", "Total 5000INR", "INR"),
    ("INR", "Total 5,000 rupees", "Rs"),
    ("INR", "Hall 5,000\nTotal 5,000", None),
    ("INR", "Total Rs 5,000\nFlat 12, Hong Kong Street, Mumbai", None),
    ("INR", "Total Rs 5,000\nCake 2 pounds", None),
    ("INR", "Rice 40 kgs\nTry 3 of our desserts\nAll 5 courses, top 10 hits\nTotal Rs 5,000", None),
    ("INR", "Total Rs 5,000\nPay to our bank: USD account", None),
    ("INR", "About Rs 5 lak\nPhp 8 website, 2 ars\nTotal Rs 5,000", None),
    ("INR", "Total \u20b95,000", "Indian money"),
    ("INR", "Total Rs 5,000", " "),
    ("USD", "Total: $5,000", None),
    ("USD", "Total: $5,000", "USD"),
    ("USD", "Prime rib, 40 pounds\nTotal: $5,000", "USD"),
    ("USD", "Prime rib 40 pounds $500.00\nTotal $500.00", None),
    ("USD", "Item Qty USD\nHall 1 5,000\nTotal 5,000", None),
    ("EUR", "Gesamt 5.000,00 \u20ac", None),
    ("EUR", "Total 5,000 Euro (EUR)", "EUR"),
    ("GBP", "Total \u00a35,000", None),
    ("GBP", "Total 5,000 pounds", "GBP"),
    ("GBP", "Deposit 50 pounds\nTotal \u00a3500", None),
    ("JPY", "Total \u00a55,000", None),
    ("JPY", "Total 5,000 yen", "JPY"),
    ("JPY", "Total JPY 5,000 (\u00a5)", None),
    ("JPY", "Total \u00a55,000\nPrices in JPY", "JPY"),
    ("THB", "Total \u0e3f5,000", None),
    ("THB", "Total 5,000 baht", "THB"),
    ("THB", "Total 5,000 Baht (THB)", None),
    ("AED", "Total Dhs 5,000", None),
    ("AED", "Total 5,000 dirhams", "AED"),
    ("AED", "Total AED 5,000 (Dirhams Five Thousand Only)", "AED"),
    ("MXN", "Total $5,000", None),
    ("MXN", "Total $5,000 MXN", None),
    ("MXN", "Total 5,000 pesos", "MXN"),
    ("LKR", "Total Rs 5,000", None),
    ("LKR", "Total Rs 5,000", "LKR"),
    ("LKR", "Total SLRs 5,000", None),
    ("NPR", "Total Rs. 5,000", None),
    ("NPR", "Total NRs 5,000 (Nepalese rupees)", "NPR"),
    ("PKR", "Total PKR Rs. 5,000", None),
    ("HKD", "Total HK$5,000", None),
    ("NZD", "Total NZ$ 5,000", None),
    ("TWD", "Total NT$5,000", None),
    ("PHP", "Total \u20b15,000", None),
]


@pytest.mark.parametrize("workspace,text,claim", HOME)
def test_a_home_quote_does_not_ask(workspace, text, claim):
    assert currency_in(workspace, read(text, claim)) == workspace


NEPAL = "All prices in Nepalese currency\nTotal Rs. 5,000"
VISA = "All prices usd\nTotal 5,000\nVisa fee Rs 200"
FOREIGN = [
    ("INR", NEPAL, ("NPR", "All prices in Nepalese currency"), "NPR"),
    ("INR", NEPAL, None, "NPR"),
    ("INR", "Colombo, Sri Lanka\nTotal Rs. 5,000", "LKR", "LKR"),
    ("INR", VISA, ("USD", "All prices usd"), ASKS),
    ("INR", VISA, None, ASKS),
    ("USD", "Prices in Canadian funds\nTotal $5,000", ("CAD", "Canadian funds"), "CAD"),
    ("USD", "Total $5,000\nToronto", "CAD", "CAD"),
    ("USD", "Total $5,000", "INR", ASKS),
    ("INR", "Total usd 5,000", None, "USD"),
    ("INR", "Total usd 5,000", "INR", ASKS),
    ("INR", "Total 5,000 Usd", None, "USD"),
    ("INR", "Item Qty USD\nHall 1 5,000", None, "USD"),
    ("INR", "Sr. No. Particulars (USD)\n1 Hall 5,000", None, "USD"),
    ("INR", "Hall 5,000\nPayable USD only", None, "USD"),
    ("INR", "USD\nHall 5,000", None, "USD"),
    ("INR", "US Dollars\nHall 5,000", None, "USD"),
    ("INR", "Total RM 5,000", None, "MYR"),
    ("INR", "Total SLRs 5,000", None, "LKR"),
    ("INR", "Total NRs. 5,000", None, "NPR"),
    ("INR", "Total PKRs 5,000", None, "PKR"),
    ("INR", "Total Tk 5,000", None, "BDT"),
    ("INR", "Total Rp5.000.000", None, "IDR"),
    ("INR", "Razem 5 000 z\u0142", None, "PLN"),
    ("INR", "Total 5,000 kr", None, ASKS),
    ("INR", "Total 5,000 kr", "SEK", "SEK"),
    ("INR", "Total Rs (Sri Lanka) 5,000", None, "LKR"),
    ("INR", "Sri Lanka Rupees\nTotal Rs 5,000", None, "LKR"),
    ("INR", "Prices in Sri Lankan Rs\nTotal 5,000", "INR", ASKS),
    ("INR", "Total USD 5,000\nVisa fee Rs 200", ("INR", "Visa fee Rs 200"), ASKS),
    ("INR", "Total USD 5,000\nVisa fee Rs 200", None, ASKS),
    ("INR", "Total USD 5,000", "INR", ASKS),
    ("INR", "Total $5,000", "INR", ASKS),
    ("INR", "Total \u00a55,000", None, ASKS),
    ("INR", "Total 5,000 pesos", None, ASKS),
    ("INR", "Total Dhs 5,000", None, ASKS),
    ("USD", "Total Rs 5,000", None, ASKS),
    ("USD", "Total R$ 5,000", None, "BRL"),
    ("USD", "Total XX$ 5,000", None, ASKS),
    ("USD", "Total 50 pounds\nabout $ 62", None, ASKS),
    ("GBP", "Total 5,000 Egyptian pounds", None, "EGP"),
    ("LKR", "Total \u20b95,000", None, "INR"),
    ("LKR", "Total Rs 5,000", "INR", "INR"),
    ("JPY", "Total \u00a55,000", "CNY", "CNY"),
    ("JPY", "Total 5,000 yuan", None, "CNY"),
    ("EUR", "Total Rs 5,000", "INR", "INR"),
    ("MXN", "Total $5,000", "USD", "USD"),
    ("AED", "Total 5,000 dirhams", "MAD", "MAD"),
    ("THB", "Total 5,000", "USD", ASKS),
    # The model names a currency in a way that is not understood.
    ("JPY", "Total \u00a55,000", "RMB", ASKS),
    ("USD", "Total $5,000", "Canadian", ASKS),
    ("USD", "Total $5,000", "Colombian money", ASKS),
    ("INR", "Total Rs 5,000", "Nepali", ASKS),
    ("USD", "Total $5,000", "Colombian pesos", ASKS),
    ("INR", "Total 5,000 LAK", None, "LAK"),
    ("INR", "Total PHP 5,000", None, "PHP"),
    ("INR", "Total ARS 5,000", None, "ARS"),
]


@pytest.mark.parametrize("workspace,text,claim,expected", FOREIGN)
def test_a_foreign_quote_is_never_taken_as_the_workspaces(workspace, text, claim, expected):
    assert currency_in(workspace, read(text, claim)) == expected


MIXED = "Hall USD 4,000\nTotal USD 5,000\nVisa fee Rs 200"
HALL = [item("Hall", "4000.00", "Hall USD 4,000", "venue", "hire")]
TOTAL = found("5000.00", "Total USD 5,000")


@pytest.mark.parametrize(
    "claim,facts,expected",
    [
        (("USD", "Total USD 5,000"), {"total": TOTAL}, "USD"),
        (("USD", "USD 4,000"), {"items": HALL}, "USD"),
        (("INR", "Visa fee Rs 200"), {"total": TOTAL, "items": HALL}, ASKS),
        # The line must name the claimed currency, and hold the real total.
        (("INR", "Total USD 5,000"), {"total": TOTAL}, ASKS),
        (("INR", "Visa fee Rs 200"), {"total": found("5000.00", "Visa fee Rs 200")}, ASKS),
        (("INR", "Total USD 5,000\nVisa fee Rs 200"), {"total": TOTAL}, ASKS),
        (("USD", "Total USD 5,000"), {"total": None}, ASKS),
        (("USD", "not in the quote"), {"total": TOTAL}, ASKS),
    ],
)
def test_only_the_line_of_the_total_or_an_item_settles_a_mixed_quote(claim, facts, expected):
    assert currency_in("INR", read(MIXED, claim, **facts)) == expected


VISA_LINE = [item("Visa fee", "200.00", "Visa fee Rs 200", "other", "other")]


@pytest.mark.parametrize(
    "text,claim,total,expected",
    [
        # The total has a line with a mark, so an item cannot settle it.
        (MIXED, ("INR", "Visa fee Rs 200"), "Total USD 5,000", ASKS),
        (MIXED, ("USD", "Total USD 5,000"), "Total USD 5,000", "USD"),
        # Also when the model leaves the mark out of the words of the total.
        ("Total 5,000 USD\nVisa fee Rs 200", ("INR", "Visa fee Rs 200"), "Total 5,000", ASKS),
        # Two currencies on the total's own line settle nothing.
        (
            "Total Rs 5,000 (USD 60)\nVisa fee Rs 200",
            ("INR", "Total Rs 5,000"),
            "Total Rs 5,000",
            ASKS,
        ),
        # Without a mark on the total's line, or a total that is backed, the items count.
        ("Total 5,000\nVisa fee Rs 200\nor USD 3", ("INR", "Rs 200"), "Total 5,000", "INR"),
        ("Total 5,100\nVisa fee Rs 200\nor USD 3", ("INR", "Rs 200"), "Total 5,100", "INR"),
    ],
)
def test_the_line_of_the_total_wins_over_an_item(text, claim, total, expected):
    quote = read(text, claim, total=found("5000.00", total), items=VISA_LINE)
    assert currency_in("INR", quote) == expected


@pytest.mark.parametrize("workspace,expected", [("USD", "USD"), ("SGD", "SGD"), ("INR", ASKS)])
def test_a_dollar_quote_read_before_this_rule_still_works(workspace, expected):
    source = {"page": 1, "words": "$", "verified": False, "only_dollar": True}
    quote = VendorQuote(currency=None, sources={"currency": source}, items=[])
    assert currency_in(workspace, quote) == expected


def test_an_unclear_quote_read_before_this_rule_still_asks():
    source = {"page": 1, "words": "$ or Rs", "verified": False, "only_dollar": False}
    quote = VendorQuote(currency=None, sources={"currency": source}, items=[])
    assert currency_in("USD", quote) == ASKS
