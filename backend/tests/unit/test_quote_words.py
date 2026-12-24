"""Whether the words of a quote really say a date, a currency or something about tax."""

from datetime import date

import pytest

from app.services.document_text import PageText
from app.services.quote_currency import read_currency, says_currency
from app.services.quote_tax import says_tax
from app.services.quote_words import find_words, says_date


@pytest.mark.parametrize(
    "words,day,sure",
    [
        ("until 5 April 2027", "2027-04-05", True),
        ("until 5th of April, 2027", "2027-04-05", True),
        ("until April 5, 2027", "2027-04-05", True),
        ("until 05-Apr-27", "2027-04-05", True),
        ("until 2027-04-05", "2027-04-05", True),
        ("until 25/04/2027", "2027-04-25", True),
        ("until 04/25/27", "2027-04-25", True),
        ("until 05.05.2027", "2027-05-05", True),
        ("until 28 Dec 26", "2026-12-28", True),
        ("bis 28. Dezember 2026", "2026-12-28", True),
        ("bis 5. M\u00e4rz 2027", "2027-03-05", True),
        ("bis 1. Okt. 2027", "2027-10-01", True),
        ("28 December 18:30", "2018-12-28", False),
        ("28 December 18 guests", "2018-12-28", False),
        ("bis 28. Dezember 2026", "2026-11-28", False),
        # Two meanings.
        ("until 05/04/2027", "2027-04-05", False),
        ("until 05/04/2027", "2027-05-04", False),
        # Another day, month or year.
        ("until 25/04/2027", "2027-04-05", False),
        ("until 28 December 2026", "2027-12-28", False),
        ("until 28 December 2026", "2026-11-28", False),
        ("until 28 December 2026", "2026-12-08", False),
        ("until 28 December 2026", "2026-12-28", True),
        # Nothing to check the month or the year by.
        ("until the 28th", "2026-12-28", False),
        ("until 28 December", "2026-12-28", False),
        ("until 31 February 2027", "2027-03-03", False),
        # The right one among several.
        ("Sent 1 December 2026, open until 28 December 2026", "2026-12-28", True),
    ],
)
def test_a_date_needs_its_day_month_and_year(words, day, sure):
    assert says_date(words, date.fromisoformat(day)) is sure


@pytest.mark.parametrize(
    "text,code",
    [
        ("INR", "INR"),
        ("eur", "EUR"),
        ("Rupees", "INR"),
        ("Rs.", "INR"),
        ("\u20b9", "INR"),
        ("\u20ac", "EUR"),
        ("pounds", "GBP"),
        ("US$", "USD"),
        ("Rs./-", "INR"),
        ("Indian rupees", "INR"),
        ("INR (\u20b9)", "INR"),
        ("US dollars", "USD"),
        ("U.S. Dollar", "USD"),
        ("US $", "USD"),
        ("USD ($)", "USD"),
        ("Australian dollars", "AUD"),
        ("pounds sterling", "GBP"),
        # Three letters that are no currency.
        ("nil", None),
        ("Dhs", None),
        # Two at once, or the money of another country.
        ("INR / USD", None),
        ("Pakistani rupees", None),
        # Several countries have a dollar.
        ("$", None),
        ("dollars", None),
        ("Indian money", None),
        ("", None),
    ],
)
def test_a_currency_is_a_code_or_a_known_sign(text, code):
    assert read_currency(text) == code


@pytest.mark.parametrize(
    "words,code,backed",
    [
        ("Prices in INR", "INR", True),
        ("INR4,680", "INR", True),
        ("Rs 4,680", "INR", True),
        ("Rs.4,680", "INR", True),
        ("\u20b94,680", "INR", True),
        ("one lakh rupees", "INR", True),
        ("Total 500 \u20ac", "EUR", True),
        ("Total US $500", "USD", True),
        ("500 U.S. dollars", "USD", True),
        ("Total $500", "USD", False),
        ("Total Rs 500", "USD", False),
        ("Sri Lankan Rs 500", "INR", False),
        ("500 Pakistani rupees", "INR", False),
        ("PKR Rs. 500", "INR", False),
        ("500 Egyptian pounds", "GBP", False),
        ("Total USD 500 ($)", "USD", True),
        ("chairs 500", "INR", False),
    ],
)
def test_a_currency_needs_its_code_or_sign(words, code, backed):
    assert says_currency(words, code) is backed


@pytest.mark.parametrize(
    "words",
    [
        "All prices include GST",
        "all taxes included",
        "Inclusive of VAT",
        "Inclusive of all applicable taxes",
        "Value Added Tax included",
        "Total (incl. 18% GST)",
        "GST (18%) included",
        "GST @ 18% is included",
        "Tax-inclusive price",
        "taxes and fees are included",
        "Preise inkl. 19% MwSt.",
        "MwSt. enthalten",
        "Prices include G.S.T.",
        "GST No. 27AAAPL1234C1ZV, prices include GST",
        # What else is extra says nothing about tax.
        "GST included, delivery extra",
        "Prices include GST. Extra hours billed separately",
        "Travel not included; all taxes included",
        "Total 500 inc. VAT",
        "Total (inc GST)",
        "inklusive Mehrwertsteuer",
        "GST is included in the price",
        "Taxes included in all prices",
        "Hall for 180 guests incl. GST",
    ],
)
def test_words_that_clearly_include_tax(words):
    assert says_tax(words, included=True) is True
    # The opposite claim is not backed by them.
    assert says_tax(words, included=False) is False


@pytest.mark.parametrize(
    "words",
    [
        # Tax on top.
        "Prices exclude GST.",
        "GST extra",
        "plus 19% VAT",
        "1,000 + tax",
        "Tax is not included",
        "Not included: GST",
        "Prices do not include tax",
        "Prices don't include tax",
        "Prices do not contain VAT",
        "Not including GST",
        "additional tax applies",
        "Price before tax",
        "GST will be added",
        "zzgl. MwSt",
        # Tax is mentioned, and nothing says that it is included.
        "GST 18% applicable",
        "Taxes as applicable",
        "GST will be charged at 18%",
        "GST payable by client",
        "Subject to GST",
        "ex GST",
        "net of tax",
        "GST 5% 10,450.00",
        "GST to be included in the final bill",
        # "Included" is about something else.
        "Chairs included, GST 18%",
        "Chairs included\nGST 18% 1,800.00",
        "Includes hall and chairs GST 18%",
        "Delivery included, GST extra",
        # Only a part of the quote.
        "Prices include GST for food items",
        "GST included for hall. Catering taxed at 5%",
        "Includes GST on food, not on hall",
        "Taxes included in final bill",
        "GST included for all food items",
        # Another amount than the quoted one.
        "1,00,000 (1,18,000 incl. GST)",
        "Including GST: 1,18,000. Quoted: 1,00,000",
        # A company, not an abbreviation.
        "Lakeside Inc. GST 18%",
        # Included, but not for everything, or as a question or a form field.
        "GST included, service tax extra",
        "GST included except on drinks",
        "Tax included: No",
        "Tax included? No",
    ],
)
def test_words_about_tax_that_do_not_clearly_include_it(words):
    assert says_tax(words, included=True) is False
    # "No" needs words about tax, not words that show how it is added.
    assert says_tax(words, included=False) is True


@pytest.mark.parametrize("words", ["Total 1000.00", "Everything is included", "Taxi included"])
def test_words_without_a_tax_word_back_no_claim(words):
    assert says_tax(words, included=True) is False
    assert says_tax(words, included=False) is False


def test_words_are_looked_for_on_other_pages_too():
    pages = [PageText(1, "Total 5"), PageText(2, "Total   5\nTotal 6")]
    assert find_words("total 5", 2, pages) == (2, "Total   5")
    assert find_words("Total 6", 1, pages) == (2, "Total 6")
    assert find_words("  ", 1, pages) is None


@pytest.mark.parametrize(
    "words,page,found",
    [
        ("Total 400.00", "Subtotal 400.00\nTotal 400.00", "Total 400.00"),
        ("Total 400.00", "Subtotal 400.00", None),
        ("Hall", "Hallway", None),
        ("Hall", "Hallway\nHall", "Hall"),
        # A soft hyphen does not make two words. A mark for the reading direction is no letter.
        ("total 400", "Sub\u00adtotal 400", None),
        ("Total 400", "\u200eTotal 400", "Total 400"),
        # Other scripts, also where a vowel sign follows the last letter.
        ("\u0438\u0442\u043e\u0433 400", "\u043f\u043e\u0434\u0438\u0442\u043e\u0433 400", None),
        ("\u0915\u0941\u0932", "\u0915\u0941\u0932\u093e 400", None),
        ("\u0915\u0941\u0932 400", "\u0915\u0941\u0932 400", "\u0915\u0941\u0932 400"),
        # A letter beside a number is no cut.
        ("500", "Rs500", "500"),
        # A line of its own wins.
        ("total 400", "Sub Total 400\n  TOTAL 400 ", "TOTAL 400"),
        ("total 400", "Sub Total 400\nGrand TOTAL 400", "Total 400"),
    ],
)
def test_words_are_whole_words_and_a_whole_line_wins(words, page, found):
    assert find_words(words, 1, [PageText(1, page)]) == (found and (1, found))
