"""How numbers in a quote are read. This is the only place with rules about digits and marks.

A quote may say 1,45,000.00 or 145.000,00 or 145 000. The rules, in short:
- One or two digits after the last mark are decimals: 850,50 is 850.50.
- Commas, dots or apostrophes may group thousands. Commas may also group the Indian way.
- "22,000" is 22000. "1.234" can be either, so it means nothing for sure.
- "12 500" can be one number or two, so neither it nor its parts mean anything for sure.
- "50%", "1.45 lakh" and "2,5 Mio" are not the amounts 50 and 1.45.
A number without a sure meaning never backs a claim. The planner is asked to check it instead.
"""

import re
import unicodedata
from collections.abc import Iterator
from decimal import Decimal

COMMA_GROUPS = r"[1-9]\d{0,2}(?:,\d{3})+|[1-9]\d?(?:,\d{2})+,\d{3}"
OTHER_GROUPS = r"[1-9]\d{0,2}(?:\.\d{3})+|[1-9]\d{0,2}(?:['\u2019]\d{3})+"
WHOLE = re.compile(rf"\d+|{COMMA_GROUPS}|{OTHER_GROUPS}")
WHOLE_AND_DECIMALS = re.compile(r"(.*?)(?:([.,])(\d{1,2}))?")
# What the model is told to write. A decimal comma is not accepted from it.
ANSWER = re.compile(rf"-?(?:\d{{1,10}}|{COMMA_GROUPS})(?:\.\d{{1,2}})?")
TOO_LARGE = Decimal(10) ** 10

SIZES = (
    "dozen|hundred|thousand|lakhs?|lacs?|crores?|cr|million|millionen|mio|mn|"
    "billion|bn|milliarden|mrd|tausend|tsd"
)
# Lakh, crore and thousand.
HINDI_SIZES = "\u0932\u093e\u0916|\u0915\u0930\u094b|\u0939\u091c\u093c?\u093e\u0930"
# A number is always taken as a whole, together with a word that changes its size.
WRITTEN = re.compile(
    r"""
    (?: (?P<spaced>
          (?: \d{1,3} (?:[ ]\d{3})+ | \d{1,2} (?:[ ]\d{2})+ [ ]\d{3} )
          (?:[.,]\d{1,2})? (?![.,'\u2019]?\d) )
      | (?P<number> \d+ (?:[.,'\u2019]\d+)* )
    )
    (?: (?P<percent> [\s(\[-]* (?: % | (?:per[ ]?cent|prozent|pct)\b ) )
      | (?P<scale> [\s(\[-]* (?: (?:SIZES)\b | HINDI_SIZES ) | [ -]?[kml]\b(?!/) )
    )?
    """.replace("HINDI_SIZES", HINDI_SIZES).replace("SIZES", SIZES),
    re.VERBOSE | re.IGNORECASE,
)


def _plain(text: str) -> str:
    """Ordinary digits, marks and spaces instead of special ones. Every place stays the same."""
    # An invisible character, such as a soft hyphen, must not split a number in two. It
    # counts as an apostrophe, so it is a thousands mark or leaves the number unsure.
    simple = (
        "'" if unicodedata.category(character) == "Cf" else unicodedata.normalize("NFKC", character)
        for character in text
    )
    return "".join(s if len(s) == 1 else c for s, c in zip(simple, text, strict=True))


def _meaning(number: str) -> Decimal | None:
    """The one amount that these digits and marks can stand for, or None."""
    whole, mark, decimals = WHOLE_AND_DECIMALS.fullmatch(number).groups()
    if not WHOLE.fullmatch(whole) or (mark and mark in whole):
        return None
    if mark is None and whole.count(".") == 1:
        return None
    return Decimal(f"{re.sub(r'[^0-9]', '', whole)}.{decimals or 0}")


def _written(text: str, *, percent: bool) -> Iterator[Decimal | None]:
    for match in WRITTEN.finditer(_plain(text)):
        if match["number"] and not match["scale"] and bool(match["percent"]) is percent:
            yield _meaning(match["number"])


def says_amount(words: str, amount: Decimal) -> bool:
    """Whether the words surely hold this number, so that a misread digit is noticed."""
    return abs(amount) in _written(words, percent=False)


def different_amounts(words: str) -> int:
    return len(set(_written(words, percent=False)))


def says_percent(words: str, share: Decimal) -> bool:
    return share in _written(words, percent=True)


def inside_numbers(text: str) -> set[int]:
    """The places where a passage may not start or end, because that would cut a number."""
    numbers = (match.span() for match in WRITTEN.finditer(_plain(text)))
    return {place for start, end in numbers for place in range(start + 1, end)}


def read_amount(value: str | None) -> Decimal | None:
    """A plain number, as the model is told to write it. Anything else stays empty."""
    text = (value or "").strip()
    if not ANSWER.fullmatch(text):
        return None
    amount = Decimal(text.replace(",", ""))
    return amount if abs(amount) < TOO_LARGE else None
