"""How numbers in a quote are read. One that could mean two things must never pass as checked."""

from decimal import Decimal

import pytest

from app.services.document_text import PageText
from app.services.quote_numbers import read_amount, says_amount
from app.services.quote_words import find_words


@pytest.mark.parametrize(
    "text,amount",
    [
        # As the model is told to write it.
        ("4680", "4680"),
        ("4680.00", "4680.00"),
        ("4680.5", "4680.5"),
        ("-500.00", "-500.00"),
        (" 950 ", "950"),
        # Thousands and Indian grouping.
        ("4,680.00", "4680.00"),
        ("22,000", "22000"),
        ("1,234,567.89", "1234567.89"),
        ("1,45,000", "145000"),
        ("1,20,00,000.00", "12000000.00"),
        # A comma that may be a decimal mark, or groups that no country uses.
        ("850,50", None),
        ("1,10", None),
        ("1,23,45", None),
        ("1,2345", None),
        ("0,500", None),
        ("1.234,50", None),
        ("12.345", None),
        ("1.234.567", None),
        ("12 500", None),
        # Not a plain amount.
        ("Rs 4,680", None),
        ("50%", None),
        ("1.45 lakh", None),
        ("99999999999", None),
        ("", None),
        (None, None),
    ],
)
def test_amounts_are_read_strictly(text, amount):
    assert read_amount(text) == (amount and Decimal(amount))


@pytest.mark.parametrize(
    "words,amount,backed",
    [
        ("Total 6180", "6180", True),
        ("Total 6,180.", "6180", True),
        ("Rs.4,680/-", "4680", True),
        ("Discount -500", "-500", True),
        ("180 at 26.00 4,680.00", "4680", True),
        ("180 at 26.00 4,680.00", "26", True),
        ("Total 46800", "4680", False),
        # Indian.
        ("Total 1,20,000.00", "120000", True),
        ("Total 1,45,000", "145000", True),
        ("Total 1,20,00,000", "12000000", True),
        ("Total 1,45,000", "45000", False),
        # One separator and three digits: a comma means thousands, a dot means either.
        ("Dessert 22,000", "22000", True),
        ("Dessert 22,000", "22", False),
        ("Total 1.234", "1234", False),
        ("Total 1.234", "1.23", False),
        # European: two digits after the last mark are always decimals.
        ("Total 4.680,50 EUR", "4680.50", True),
        ("Total 1.234.567,00", "1234567", True),
        ("Total 1.234.567", "1234567", True),
        ("Saal 850,50", "850.50", True),
        ("Saal 850,50", "85050", False),
        ("Saal 850.00", "85000", False),
        ("Total 1'234.50", "1234.50", True),
        ("Total 1\u2019234", "1234", True),
        # Marks that no country writes like this.
        ("Total 1,234,50", "1234.50", False),
        ("Total 1.234.50", "1234.50", False),
        ("until 28.12.2026", "28122026", False),
        # Spaces may group one number or stand between two, so neither reading is certain.
        ("Total 12 500", "12500", False),
        ("Total 12 500", "500", False),
        ("Total 12 500", "12", False),
        ("Total 1 234 567", "234", False),
        ("Total 1\u202f234,50", "1234.50", False),
        ("Total 1\u00a0234,50", "234.50", False),
        ("Dinner 180 950.00", "180950", False),
        ("Dinner 180 950.00", "950", False),
        # Indian groups with spaces.
        ("Total 1 45 000", "1", False),
        ("Total 1 45 000", "45000", False),
        ("Total 1 45 000", "145000", False),
        ("Total 4 47 91 388", "4", False),
        ("Total 1\u00a045\u00a0000.00", "45000", False),
        # An invisible character inside a number does not end it.
        ("Total 14\u200b800", "14", False),
        ("Total 1\u00ad4800", "4800", False),
        # Wide columns, line breaks and other shapes do keep numbers apart.
        ("Dinner 180   950.00", "950", True),
        ("Dinner 180   950.00", "180950", False),
        ("180\n950.00", "950", True),
        ("180 950.00 1,71,000.00", "171000", True),
        ("In 2026 540.00", "540", True),
        # The words after a number can change what it means.
        ("50% deposit", "50", False),
        ("a deposit of 50 %", "50", False),
        ("a deposit of 50 percent", "50", False),
        ("Total 1.45 lakh", "1.45", False),
        ("Total 2 Lakhs", "2", False),
        ("Total 3 lacs", "3", False),
        ("Total 1.2 crore", "1.20", False),
        ("Total 1.2 Cr", "1.20", False),
        ("Total 50k", "50", False),
        ("Total 4.8 k", "4.80", False),
        ("Total 1.45-lakh", "1.45", False),
        ("Total 1.45 (lakhs)", "1.45", False),
        ("Total 1.45 \u0932\u093e\u0916", "1.45", False),
        ("Total 2 \u0915\u0930\u094b\u0921\u093c", "2", False),
        ("Total 2,5 Mio", "2.50", False),
        ("Total 5 Tsd. EUR", "5", False),
        ("50-percent deposit", "50", False),
        ("Paid 4,680 M/s Ravi", "4680", True),
        ("Hall - 4,680 - Lakeside", "4680", True),
        ("GST 5% 10,450.00", "10450", True),
        ("20 lamps", "20", True),
        # Full-width digits are ordinary digits.
        ("Total \uff14\uff0c\uff16\uff18\uff10", "4680", True),
    ],
)
def test_words_back_only_what_they_say(words, amount, backed):
    assert says_amount(words, Decimal(amount)) is backed


@pytest.mark.parametrize(
    "page,words,found",
    [
        ("Hall 14,800.00", "4,800.00", False),
        ("Hall 14,800.00", "Hall 14,800", False),
        ("Total 1,10,000.00", "Total 1,10", False),
        ("Total 1,10,000.00", "Total 1,10,000.00", True),
        ("Total 6,180.", "Total 6,180", True),
        ("Total 12 500", "500", False),
        ("Total 12 500", "Total 12", False),
        ("Total 12 500", "Total 12 500", True),
        ("Deposit 50% now", "Deposit 50", False),
        ("Deposit 50% now", "50%", True),
        ("Total 1.45 lakh", "Total 1.45", False),
        ("Total 1.45-lakh", "Total 1.45", False),
        ("Total 1 45 000", "45 000", False),
        ("Hall 14,800.00\nExtra 4,800.00", "4,800.00", True),
        ("Studio 45", "Studio 4", False),
        ("Rs4,680 in all", "4,680", True),
    ],
)
def test_words_never_start_or_end_inside_a_number(page, words, found):
    assert (find_words(words, 1, [PageText(1, page)]) is not None) is found


def test_many_numbers_do_not_make_it_slow():
    page = PageText(1, "1 " * 60_000)
    assert find_words("1", 1, [page]) is not None
    assert find_words("2", 1, [page]) is None
