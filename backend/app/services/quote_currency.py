"""Which currency a quote is in, by the marks in its own text: codes, signs and names.

- A mark counts where it says something about money: beside a number, in brackets, or after a
  word such as "in" or "price". So "Australian wines" and "our bank: USD account" do not count.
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
    "AUD BBD BMD BND BSD BZD CAD FJD GYD HKD JMD KYD LRD NAD NZD SBD SGD SRD TTD TWD USD XCD".split()
)
NAMES = {
    "INR": ("\u20b9", "rs", "rupee", "rupees", "indian rupee", "indian rupees"),
    "EUR": ("\u20ac", "euro", "euros"),
    "GBP": ("\u00a3", "pound", "pounds", "british pounds", "pound sterling", "pounds sterling"),
    "USD": ("us$", "us dollar", "us dollars", "american dollars", "united states dollars"),
    "AUD": ("a$", "au$", "australian dollar", "australian dollars"),
    "CAD": ("c$", "ca$", "canadian dollar", "canadian dollars"),
    "SGD": ("s$", "singapore dollar", "singapore dollars"),
}
CODE_OF = {name: code for code, names in NAMES.items() for name in names}
# Marks that do not name one currency.
DOLLAR, UNKNOWN = "$", "?"
VAGUE = ("$", "dollar", "dollars", "-")
# Countries with rupees, pounds or dollars of their own that have no name above.
ELSEWHERE = (
    "lankan?|pakistani?|nepal(?:i|ese)?|mauriti(?:an|us)|seychell(?:es|ois)|egypt(?:ian)?|"
    "leban(?:ese|on)|syrian?|sudan(?:ese)?|hong kong|(?:new )?zealand|jamaican?|fiji(?:an)?|"
    "taiwan(?:ese)?|namibian?|bahamian|barbados|brunei"
)
OTHER_NAMES = "dhs?|dirhams?|yen|yuan|baht|taka|ringgit|riyals?|rials?|pesos?|francs?|kron(?:er|or)"
OTHER_SIGNS = "\u00a5\u0e3f\u20a0-\u20cf"
# "ALL PRICES" and "TOP 10" are words. In a quote they are never Albanian or Tongan money.
_CODES = "|".join(sorted(CODES - {"ALL", "TOP", "CUP"}))
_NAMES = "|".join(re.escape(name) for name in sorted(CODE_OF, key=len, reverse=True))
MARK = re.compile(
    rf"(?<![A-Za-z])(?P<code>{_CODES})(?![A-Za-z])|"
    rf"(?<![A-Za-z])(?i:(?P<other>(?:{ELSEWHERE}) (?:rs|rupees?|pounds?|dollars?)|{OTHER_NAMES})|"
    rf"(?P<name>{_NAMES})|(?P<dollar>dollars?))(?![A-Za-z])(?! of\b)|"
    rf"(?P<sign>(?<![A-Za-z])[A-Za-z]{{1,3}}\$|[{OTHER_SIGNS}])|(?P<bare>\$)"
)
# Marks beside each other, as in "USD ($)" or "PKR Rs", belong together.
TOGETHER = re.compile(rf"(?:{re.sub(r'[?]P<[a-z]+>', '?:', MARK.pattern)})(?:[ /()-]{{0,3}}MORE)*")
