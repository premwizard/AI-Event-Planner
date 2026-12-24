"""Which currency a quote is in, by the marks in its own text: codes, signs and names.

- A mark counts where it says something about money: beside a number, in brackets, after "in",
  or on a line after a word such as "price". So "Australian wines" and "our bank: USD account"
  do not count.
- "$" and "dollars" are used in many countries, and "Sri Lankan Rs" are not Indian ones. Such
  marks do not name one currency.
- One currency named everywhere is sure. A "$" beside a dollar currency adds nothing to it.
"""

import re
import unicodedata
from dataclasses import dataclass

from app.services.document_text import PageText

CODES = frozenset(
    "AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD "
    "CAD CDF CHF CLP CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS "
    "GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW "
    "KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR "
    "MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR "
    "SDG SEK SGD SHP SLE SOS SRD SSP STN SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD "
    "UYU UZS VES VND VUV WST XAF XCD XOF XPF YER ZAR ZMW".split()
)
DOLLARS = frozenset(
    "AUD BBD BMD BND BSD BZD CAD FJD GYD HKD JMD KYD LRD NAD NZD SBD SGD SRD TTD TWD USD "
    "XCD".split()
)
NAMES = {
    "INR": ("\u20b9", "rs", "rupee", "rupees", "indian rs", "indian rupee", "indian rupees"),
    "EUR": ("\u20ac", "euro", "euros"),
    "GBP": ("\u00a3", "pound", "pounds", "british pounds", "pound sterling", "pounds sterling"),
    "USD": ("us$", "us dollar", "us dollars", "american dollars", "united states dollars"),
    "AUD": ("a$", "au$", "australian dollar", "australian dollars"),
    "CAD": ("c$", "ca$", "canadian dollar", "canadian dollars"),
    "SGD": ("s$", "singapore dollar", "singapore dollars"),
}
CODE_OF = {name: code for code, names in NAMES.items() for name in names}
# These add nothing to a currency that is named beside them, as in "USD ($)".
VAGUE = ("$", "dollar", "dollars", "-")
# What a mark means when it does not name one currency.
DOLLAR, UNKNOWN = "$", "?"
# Countries with rupees, pounds or dollars that have no name above.
ELSEWHERE = (
    "(?:sri )?lankan?|pakistani?|nepal(?:i|ese)?|mauriti(?:an|us)|seychell(?:es|ois)|egypt(?:ian)?|"
    "leban(?:ese|on)|syrian?|sudan(?:ese)?|hong kong|new zealand|jamaican?|fiji(?:an)?|"
    "taiwan(?:ese)?|namibian?|bahamian|barbados|brunei"
)
OTHERS = "dhs?|dirhams?|yen|yuan|baht|taka|ringgit|riyals?|rials?|pesos?|francs?|kron(?:er|or)"
WORDS = "|".join(
    sorted((name for name in CODE_OF if name.isascii() and "$" not in name), key=len)[::-1]
)
MARK = (
    # "ALL PRICES" and "TOP 10" are words here, and not the money of Albania or Tonga.
    rf"(?:(?<![A-Za-z])(?:{'|'.join(sorted(CODES - {'ALL', 'CUP', 'TOP'}))}|"
    rf"(?i:(?:{ELSEWHERE}) (?:rs|rupees?|pounds?|dollars?)|{OTHERS}|{WORDS}|dollars?))"
    # Five pounds of butter are no money.
    r"(?![A-Za-z])(?! of\b)|(?<![A-Za-z])[A-Za-z]{1,3}\$|[$\u00a3\u00a5\u0e3f\u20a0-\u20cf])"
)
# Marks beside each other, as in "USD ($)" or "PKR Rs", are one place.
PLACE = re.compile(rf"{MARK}(?:[ /()-]{{0,3}}{MARK})*")
AFTER_NUMBER = re.compile(r"\d(?:,-|/-)?[ (-]{0,2}$")
AFTER_WORD = re.compile(
    r"\bin[ :(]*$|\b(?:currency|prices?|amounts?|totals?|rates?|costs?|fees?|charges?|figures|"
    r"quoted|betrag|preise?|summe|gesamt)\b",
    re.IGNORECASE,
)
FOLLOWED_BY = re.compile(r"[\s:=-]{0,3}\d")


@dataclass(frozen=True)
class DocumentCurrency:
    """What the marks near the amounts say, and the line that shows it."""

    marks: frozenset[str]
    page: int
    words: str

    @property
    def code(self) -> str | None:
        return _one_currency(self.marks)


def _simple(text: str) -> str:
    """ "U.S. dollars" and "US $" become "US dollars" and "US$". Lines stay lines."""
    text = unicodedata.normalize("NFKC", text).replace(".", "")
    # Not "A $", which is also how a sentence starts: "A $500 deposit".
    return re.sub(r"\b(US|AU|CA|HK|NZ) \$", r"\1$", re.sub(r"[^\S\n]+", " ", text))


def _meaning(mark: str) -> str:
    if mark in CODES:
        return mark
    if mark.lower() in ("$", "dollar", "dollars"):
        return DOLLAR
    return CODE_OF.get(mark.lower(), UNKNOWN)


def _meanings(text: str) -> set[str]:
    return {_meaning(match[0]) for match in re.finditer(MARK, text)}


def _one_currency(marks: set[str] | frozenset[str]) -> str | None:
    if marks & DOLLARS:
        marks = marks - {DOLLAR}
    [first, *others] = marks or [UNKNOWN]
    return first if first in CODES and not others else None


def _near_money(text: str, start: int, end: int) -> bool:
    # The line so far, but not all of one that never ends.
    before = text[max(0, start - 200) : start].rpartition("\n")[2]
    in_brackets = before.endswith("(") and text.startswith(")", end)
    return bool(
        in_brackets
        or AFTER_NUMBER.search(before)
        or AFTER_WORD.search(before)
        or FOLLOWED_BY.match(text, end)
    )


def document_currency(pages: list[PageText]) -> DocumentCurrency | None:
    """None when the document has no mark near an amount at all."""
    found: list[tuple[set[str], int, str]] = []
    for page in pages:
        text, lines = _simple(page.text), page.text.split("\n")
        for place in PLACE.finditer(text):
            if _near_money(text, *place.span()):
                line = lines[text.count("\n", 0, place.start())].strip()
                found.append((_meanings(place[0]), page.number, line[:300]))
    if not found:
        return None
    marks = frozenset().union(*(meanings for meanings, _, _ in found))
    code = _one_currency(marks)
    # The line that names the currency, or else the first one that does not fit the line before.
    telling = [f for f in found if (code in f[0] if code else f[0] != found[0][0])]
    _, number, words = (telling or found)[0]
    return DocumentCurrency(marks, number, words)


def read_currency(value: str) -> str | None:
    """The code of the one currency that the model names, or None when that is not sure."""
    parts = [part.strip() for part in re.split(r"[()/]", _simple(value))]
    codes = {
        part.upper() if part.upper() in CODES else CODE_OF.get(part.lower())
        for part in parts
        if part and part.lower() not in VAGUE
    }
    return codes.pop() if len(codes) == 1 else None


def says_currency(words: str, code: str) -> bool:
    return _one_currency(_meanings(_simple(words))) == code
