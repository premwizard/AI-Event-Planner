"""Checks what the model claims against the document's own words."""

import re
import unicodedata
from datetime import date
from decimal import Decimal, InvalidOperation

from app.services.document_text import PageText

LONGEST_WORDS = 600
PLAIN_NUMBER = re.compile(r"-?\d{1,10}(\.\d{1,2})?")
# Digits with the marks that may stand between them. Spaces group digits in some countries.
NUMBERS = (re.compile(r"\d[\d.,'’]*"), re.compile(r"\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:[.,]\d+)?"))
SHORT_DATE = re.compile(r"\b(\d{1,2})[./-](\d{1,2})[./-](?:\d{2}|\d{4})\b")


def find_words(words: str, claimed_page: int, pages: list[PageText]) -> tuple[int, str] | None:
    """The page and its exact text, whatever the spacing. None when no page says it."""
    parts = words[:LONGEST_WORDS].split()
    if not parts:
        return None
    pattern = re.compile(r"\s+".join(re.escape(part) for part in parts), re.IGNORECASE)
    # The claimed page first: the same words can stand on several.
    for page in sorted(pages, key=lambda page: page.number != claimed_page):
        if match := pattern.search(page.text):
            return page.number, match.group()
    return None


def read_amount(value: str | None) -> Decimal | None:
    """A plain number, as the model is told to write it. Anything else stays empty."""
    text = re.sub(r",(?=\d{2,3}(\D|$))", "", (value or "").strip())
    return Decimal(text) if PLAIN_NUMBER.fullmatch(text) else None


def _readings(text: str) -> set[Decimal]:
    """What a written number can mean: 1.234,50 and 1,234.50 are the same amount."""
    text = re.sub(r"[ '’\u00a0\u202f]", "", text).rstrip(".,")
    found = set()
    for thousands, decimal in ((",", "."), (".", ",")):
        try:
            found.add(Decimal(text.replace(thousands, "").replace(decimal, ".")))
        except InvalidOperation:
            continue
    return found


def says_amount(words: str, amount: Decimal) -> bool:
    """Whether the words really hold this number, so that a misread digit is noticed."""
    text = unicodedata.normalize("NFKC", words)
    written = {n for shape in NUMBERS for match in shape.findall(text) for n in _readings(match)}
    return abs(amount) in written


def read_date(value: str) -> date | None:
    try:
        return date.fromisoformat(value.strip())
    except ValueError:
        return None


def says_date(words: str, day: date) -> bool:
    """Whether the words hold this day without doubt. 04/05/2027 is two dates."""
    if short := SHORT_DATE.search(words):
        first, second = int(short[1]), int(short[2])
        if first <= 12 and second <= 12 and first != second:
            return False
    return re.search(rf"(?<!\d)0?{day.day}(?!\d)", words) is not None


def says_text(words: str, value: str) -> bool:
    return " ".join(value.split()).casefold() in " ".join(words.split()).casefold()
