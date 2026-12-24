"""Whether a quote's words clearly say that tax is included. When in doubt, they do not.

"Included" would silence a warning about money, so it needs all of this:
- a word for included right beside a word for tax: "incl. 18% GST", "all taxes are included";
- no word against it in any part of the text that is about tax: "GST included, cess extra";
- no exception, condition or question anywhere: "GST included except on drinks".
What is extra apart from tax does not matter: "GST included, delivery extra".
"""

import re
import unicodedata

TAX = r"\b(?:tax|taxes|[csi]?gst|hst|vat|tva|iva|btw|ust|mwst|mehrwertsteuer|cess)\b"
# The only words that may stand between "included" and the tax.
BETWEEN = (
    r"(?:\W+(?:of|all|any|the|and|is|are|was|already|at|applicable|local|government|govt|"
    r"service|sales|value|added|tax|taxes|fees|charges|duties|\d[\d.,]*))*\W+"
)
INCLUDED = re.compile(
    rf"\b(?:incl|inkl|includes?|including|inclusive){BETWEEN}{TAX}|"
    rf"{TAX}{BETWEEN}(?:incl|included|inclusive|inkl|enthalten|inbegriffen)\b",
    re.IGNORECASE,
)
AGAINST = re.compile(
    r"\+|n['\u2019]t\b|\b(?:exclu\w*|excl|exkl|zzgl|ex|net|extra|plus|additional\w*|separate\w*|"
    r"on top|before|pre|without|ohne|hors|nicht|not?|non|never|cannot|(?<!value )added)\b",
    re.IGNORECASE,
)
EXCEPTION = re.compile(r"\?|\b(?:except|unless|if|but|however|only)\b", re.IGNORECASE)

ABBREVIATION = re.compile(r"\b(incl|inkl|excl|exkl|zzgl|mwst|ust)\.", re.IGNORECASE)
LETTERS_WITH_DOTS = re.compile(r"\b[a-z](?:\.[a-z])+\b\.?", re.IGNORECASE)
# The "No" of "GST No. 27..." is not a negative.
TAX_NUMBER = re.compile(rf"{TAX}\s+no\.?\s*:?\s*(?=\w*\d)", re.IGNORECASE)
# Not inside a number, such as 10,450.00. Two lines of a table are two parts.
PARTS = re.compile(r"[;\n]|[.,](?!\d)")


def _tidy(words: str) -> str:
    text = unicodedata.normalize("NFKC", words)
    text = LETTERS_WITH_DOTS.sub(lambda match: match[0].replace(".", ""), text)
    return ABBREVIATION.sub(r"\1 ", text)


def _clearly_included(text: str) -> bool:
    parts = PARTS.split(TAX_NUMBER.sub(" ", text))
    about_tax = [part for part in parts if re.search(TAX, part, re.IGNORECASE)]
    return (
        any(INCLUDED.search(part) for part in about_tax)
        and not any(AGAINST.search(part) for part in about_tax)
        and not EXCEPTION.search(text)
    )


def says_tax(words: str, *, included: bool) -> bool:
    """Whether the words back the claim. "Not included" needs words about tax and no more."""
    text = _tidy(words)
    if not re.search(TAX, text, re.IGNORECASE):
        return False
    return _clearly_included(text) is included
