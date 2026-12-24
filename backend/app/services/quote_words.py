"""Checks what the model claims against the document's own words. Numbers, tax and currency
have rules of their own in quote_numbers.py, quote_tax.py and quote_currency.py.
"""

import re
import unicodedata
from datetime import date

from app.services.document_text import PageText
from app.services.quote_numbers import inside_numbers

LONGEST_WORDS = 600

# English and German. The place in the list is the number of the month.
MONTH_NAMES = (
    "jan january januar",
    "feb february februar",
    "mar march mär märz",
    "apr april",
    "may mai",
    "jun june juni",
    "jul july juli",
    "aug august",
    "sep sept september",
    "oct october okt oktober",
    "nov november",
    "dec december dez dezember",
)
MONTH_NUMBERS = {
    name: number for number, names in enumerate(MONTH_NAMES, 1) for name in names.split()
}
MONTHS = "|".join(MONTH_NUMBERS)
# Two digits are a year only after a mark, or at the end: "28 Dec 18:30" gives a time.
YEAR = (
    r"(?P<year>\d{4}(?![\d:])|(?<=[-/'\u2019])\d{2}(?![\d:])|"
    r"\d{2}(?=\s*(?:$|[;)]|[.,](?!\d))))"
)
YEAR_FIRST = re.compile(r"(?<!\d)(\d{4})[./-](\d{1,2})[./-](\d{1,2})(?!\d)")
SHORT_DATE = re.compile(r"(?<!\d)(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})(?!\d)")
NAMED_DATES = (
    re.compile(
        rf"(?<!\d)(?P<day>\d{{1,2}})(?:st|nd|rd|th)?(?:\s+of)?[\s.-]*"
        rf"(?P<month>{MONTHS})\b[\s.,'\u2019-]*{YEAR}",
        re.IGNORECASE,
    ),
    re.compile(
        rf"\b(?P<month>{MONTHS})\b[\s.]*(?P<day>\d{{1,2}})(?:st|nd|rd|th)?\b[\s.,'\u2019-]*{YEAR}",
        re.IGNORECASE,
    ),
)


def find_words(words: str, claimed_page: int, pages: list[PageText]) -> tuple[int, str] | None:
    """The page and its exact text, whatever the spacing. None when no page says it."""
    parts = words[:LONGEST_WORDS].split()
    if not parts:
        return None
    pattern = re.compile(r"\s+".join(re.escape(part) for part in parts), re.IGNORECASE)
    # The claimed page first: the same words can stand on several.
    for page in sorted(pages, key=lambda page: page.number != claimed_page):
        cutting = None
        for match in pattern.finditer(page.text):
            if cutting is None:
                cutting = inside_numbers(page.text)
            # "4,800.00" is not what a page with 14,800.00 says.
            if match.start() not in cutting and match.end() not in cutting:
                return page.number, match.group()
    return None


def read_date(value: str) -> date | None:
    try:
        return date.fromisoformat(value.strip())
    except ValueError:
        return None


def _full_year(year: str) -> int:
    return int(year) if len(year) == 4 else 2000 + int(year)


def _dates(words: str) -> set[tuple[int, int, int]]:
    """Every date, as year, month and day, that the words give without doubt."""
    words = unicodedata.normalize("NFKC", words)
    found = {(int(m[1]), int(m[2]), int(m[3])) for m in YEAR_FIRST.finditer(words)}
    for match in SHORT_DATE.finditer(words):
        day, month = int(match[1]), int(match[2])
        if day <= 12 and month <= 12 and day != month:
            continue  # 04/05/2027 is two dates.
        if month > 12:
            day, month = month, day
        found.add((_full_year(match[3]), month, day))
    for pattern in NAMED_DATES:
        for match in pattern.finditer(words):
            month = MONTH_NUMBERS[match["month"].lower()]
            found.add((_full_year(match["year"]), month, int(match["day"])))
    return found


def says_date(words: str, day: date) -> bool:
    return (day.year, day.month, day.day) in _dates(words)


def says_text(words: str, value: str) -> bool:
    return " ".join(value.split()).casefold() in " ".join(words.split()).casefold()
