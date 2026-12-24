"""Whether a quote's words clearly say that tax is included. When in doubt, they do not.

"Included" would silence a warning about money, so it needs all of this:
- a word for included right beside a word for tax: "incl. 18% GST", "all taxes are included";
- no word against it in any part of the text that is about tax: "GST included, cess extra";
- no exception, condition or question anywhere: "GST included except on drinks";
- not for a part only: "GST included for hall";
- no second amount, which could be the quoted one: "1,00,000 (1,18,000 incl. GST)".
What is extra apart from tax does not matter: "GST included, delivery extra".
"""

import re
import unicodedata

from app.services.quote_numbers import different_amounts

TAX = r"\b(?:tax|taxes|[csi]?gst|hst|vat|tva|iva|btw|ust|mwst|mehrwertsteuer|cess)\b"
# The only words that may stand between "included" and the tax.
BETWEEN = (
    r"(?:\W+(?:of|all|any|the|and|is|are|was|already|at|applicable|local|government|govt|"
    r"service|sales|value|added|tax|taxes|fees|charges|duties|\d[\d.,]*))*\W+"
)
INCLUDED = re.compile(
    # "Inc" with a capital is a company.
    rf"\b(?:incl|(?-i:inc)|inkl|inklusive|includes?|including|inclusive){BETWEEN}{TAX}|"
    rf"{TAX}{BETWEEN}(?:incl|(?-i:inc)|included|inclusive|inkl|inklusive|enthalten|inbegriffen)\b",
    re.IGNORECASE,
)
PART_ONLY = re.compile(
    rf"(?:{INCLUDED.pattern})[\W\d]+(?:for|on|in)\s+"
    r"(?!(?:(?:all|the|our|above)\s+)*(?:all(?!\s+\w)|everything|prices?|rates?|totals?)\b)",
    re.IGNORECASE,
)
AGAINST = re.compile(
    r"\+|n['\u2019]t\b|\b(?:exclu\w*|excl|exkl|zzgl|ex|net|extra|plus|additional\w*|separate\w*|"
    r"on top|before|pre|without|ohne|hors|nicht|not?|non|never|cannot|(?<!value )added)\b",
    re.IGNORECASE,
)
EXCEPTION = re.compile(r"\?|\b(?:except|unless|if|but|however|only)\b", re.IGNORECASE)

ABBREVIATION = re.compile(r"\b((?-i:inc)|incl|inkl|excl|exkl|zzgl|mwst|ust)\.", re.IGNORECASE)
LETTERS_WITH_DOTS = re.compile(r"\b[a-z](?:\.[a-z])+\b\.?", re.IGNORECASE)
# The "No" of "GST No. 27..." is not a negative, and the number is no amount.
TAX_NUMBER = re.compile(rf"{TAX}\s+no\.?\s*:?\s*\w*\d\w*", re.IGNORECASE)
# Not inside a number, such as 10,450.00. Two lines of a table are two parts.
PARTS = re.compile(r"[;\n]|[.,](?!\d)")


def _tidy(words: str) -> str:
    text = unicodedata.normalize("NFKC", words)
    text = LETTERS_WITH_DOTS.sub(lambda match: match[0].replace(".", ""), text)
    return ABBREVIATION.sub(r"\1 ", text)


def _clearly_included(text: str) -> bool:
    text = TAX_NUMBER.sub(" ", text)
    parts = PARTS.split(text)
    about_tax = [part for part in parts if re.search(TAX, part, re.IGNORECASE)]
    return (
        any(INCLUDED.search(part) for part in about_tax)
        and not any(AGAINST.search(part) for part in about_tax)
        and not any(PART_ONLY.search(part) for part in about_tax)
        and not EXCEPTION.search(text)
        and different_amounts(text) < 2
    )


def says_tax(words: str, *, included: bool) -> bool:
    """Whether the words back the claim. "Not included" needs words about tax and no more."""
    text = _tidy(words)
    if not re.search(TAX, text, re.IGNORECASE):
        return False
    return _clearly_included(text) is included
