"""Which currency a quote is in, by the marks in its own text: codes, signs and names.

- A mark counts where it says something about money: beside a number, in brackets, after "in",
  after a word such as "price", in the heading of a table or alone on a line. So "Australian
  wines" and "our bank: USD account" do not count.
- Every mark stands for the currencies that use it: "USD" for one, "$" and "Rs" for several.
  A quote can only be in a currency that all of its marks allow. "$5,000 MXN" is in MXN.
- No such currency means that the marks do not fit together.
"""

import re
import unicodedata
from dataclasses import dataclass

from app.services.document_text import PageText
from app.services.quote_currency_lists import (
    CODES,
    COUNTRIES,
    HEADING_WORDS,
    MONEY_WORDS,
    NEVER_CODES,
    ONLY_IN_CAPITALS,
    PRICE_WORDS,
    USED_BY,
)

LETTER = r"[^\W\d_]"


def _any_of(words) -> str:
    """The longest first, so that "rupees" is not read as "rupee"."""
    return "|".join(re.escape(word) for word in sorted(words, key=lambda word: (-len(word), word)))


COUNTRY = "|".join(COUNTRIES)
NAMES = [sign for sign in USED_BY if sign[0].isalpha() and "$" not in sign]
MARK = (
    rf"(?:(?<!{LETTER})(?:"
    rf"(?i:(?:{COUNTRY}) (?:{MONEY_WORDS})|(?:{MONEY_WORDS}) ?\((?:{COUNTRY})\))|"
    rf"{_any_of(ONLY_IN_CAPITALS)}|(?i:{_any_of(CODES - NEVER_CODES - ONLY_IN_CAPITALS)})|"
    rf"{_any_of(name for name in NAMES if name != name.lower())}|"
    rf"(?i:{_any_of(name for name in NAMES if name == name.lower())}))"
    # Five pounds of butter are no money.
    rf"(?!{LETTER})(?! of\b)|(?<!{LETTER})[A-Za-z]{{1,3}}\$|[$\u00a3\u00a5\u0e3f\u20a0-\u20cf])"
)
# Marks beside each other, as in "USD ($)" or "PKR Rs", are one place.
PLACE = re.compile(rf"{MARK}(?:[ /()-]{{0,3}}{MARK})*")
BESIDE_COUNTRY = re.compile(
    rf"(?:{MONEY_WORDS})? ?\(?(?P<country>{COUNTRY})(?: (?:{MONEY_WORDS})|\))?", re.IGNORECASE
)
AFTER_NUMBER = re.compile(r"\d(?:,-|/-)?[ (-]{0,2}$")
AFTER_WORD = re.compile(
    rf"\bin[ :(]*$|\bpayable[ :(]*$|\b(?:{PRICE_WORDS})\b",
    re.IGNORECASE,
)
FOLLOWED_BY = re.compile(r"[\s:=-]{0,3}\d|\)? only\b", re.IGNORECASE)
# Nothing else on the line, or only the names of columns.
HEADING = re.compile(rf"(?:\W|\b(?:{HEADING_WORDS})\b)*", re.IGNORECASE)
# "Prime rib, 40 pounds", but not "Total 40 pounds".
WEIGHT = re.compile(r"(?<![\d,'])(?<!\d )\d{1,2}[ -]?(pounds?)\b", re.IGNORECASE)
PRICE_BEFORE = re.compile(rf"\b(?:{PRICE_WORDS})\W*$", re.IGNORECASE)


@dataclass(frozen=True)
class DocumentCurrency:
    """The currencies that all marks near the amounts allow, and the line that shows it.

    None at all means that the marks do not fit together, or that one is not known.
    """

    codes: frozenset[str]
    page: int
    words: str


def only_one(codes: frozenset[str] | None) -> str | None:
    return next(iter(codes)) if codes and len(codes) == 1 else None


def _simple(text: str) -> str:
    """ "U.S. dollars" and "US $" become "US dollars" and "US$". Lines stay lines."""
    text = unicodedata.normalize("NFKC", text).replace(".", "")
    # Not "A $", which is also how a sentence starts: "A $500 deposit".
    return re.sub(r"\b(US|AU|CA|HK|NZ) \$", r"\1$", re.sub(r"[^\S\n]+", " ", text))


def _users(mark: str) -> frozenset[str]:
    """The currencies that one mark can stand for."""
    if mark.upper() in CODES:
        return frozenset({mark.upper()})
    if beside := BESIDE_COUNTRY.fullmatch(mark):
        country = beside["country"]
        return frozenset(
            code for name, code in COUNTRIES.items() if re.fullmatch(name, country, re.IGNORECASE)
        )
    return USED_BY.get(mark) or USED_BY.get(mark.lower(), frozenset())


def _allowed(text: str) -> frozenset[str] | None:
    """What all marks in the text allow together. None when it has no mark."""
    marks = [_users(match[0]) for match in re.finditer(MARK, text)]
    return frozenset.intersection(*marks) if marks else None


def _near_money(text: str, start: int, end: int) -> bool:
    # The line so far, but not all of one that never ends.
    before = text[max(0, start - 200) : start].rpartition("\n")[2]
    after = text[end : end + 200].partition("\n")[0]
    in_brackets = before.endswith("(") and after.startswith(")")
    return bool(
        in_brackets
        or AFTER_NUMBER.search(before)
        or AFTER_WORD.search(before)
        or FOLLOWED_BY.match(text, end)
        or (HEADING.fullmatch(before) and HEADING.fullmatch(after))
    )


def _without_weights(text: str) -> str:
    def blank(match: re.Match) -> str:
        if PRICE_BEFORE.search(text[max(0, match.start() - 40) : match.start()]):
            return match[0]
        return match[0][: match.start(1) - match.start()] + " " * len(match[1])

    return WEIGHT.sub(blank, text)


def _find_marks(pages: list[PageText], *, weights: bool) -> list[tuple[frozenset[str], int, str]]:
    """What each place near an amount allows, its page and its line."""
    found = []
    for page in pages:
        text, lines = _simple(page.text), page.text.split("\n")
        if not weights:
            text = _without_weights(text)
        for place in PLACE.finditer(text):
            if _near_money(text, *place.span()):
                line = lines[text.count("\n", 0, place.start())].strip()
                found.append((_allowed(place[0]), page.number, line[:300]))
    return found


def document_currency(pages: list[PageText]) -> DocumentCurrency | None:
    """None when the document has no mark near an amount at all."""
    # Pounds after a small number are a weight, unless nothing else names the money.
    found = _find_marks(pages, weights=False) or _find_marks(pages, weights=True)
    if not found:
        return None
    allowed = frozenset(CODES)
    for codes, number, words in found:
        allowed &= codes
        if not allowed:
            # The first line that does not fit the ones before it.
            return DocumentCurrency(allowed, number, words)
    _, number, words = min(found, key=lambda place: len(place[0]))
    return DocumentCurrency(allowed, number, words)


def currencies_named(value: str) -> frozenset[str] | None:
    """The currencies that the model's answer can stand for: one for "INR", several for "Rs".

    None when it names no currency. An empty set, as for "INR / USD", when it names two.
    """
    text = _simple(value).strip()
    if text.upper() in CODES:
        return frozenset({text.upper()})
    # Any other word makes it unclear what is meant.
    return None if re.search(r"\w", re.sub(MARK, "", text)) else _allowed(text)


def read_currency(value: str) -> str | None:
    """The code of the one currency that the model names, or None when that is not sure."""
    return only_one(currencies_named(value))


def has_mark(words: str) -> bool:
    return _allowed(_simple(words)) is not None


def says_currency(words: str, code: str) -> bool:
    """Whether every mark in these words fits this currency, and there is one."""
    return code in (_allowed(_simple(words)) or ())
