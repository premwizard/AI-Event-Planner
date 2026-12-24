"""Which currencies use which sign. Only lists: the rules are in quote_currency.py.

The lists are not complete. A sign that is missing here is not noticed in a quote.
"""

CODES = frozenset(
    "AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD "
    "CAD CDF CHF CLP CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS "
    "GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW "
    "KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR "
    "MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR "
    "SDG SEK SGD SHP SLE SOS SRD SSP STN SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD "
    "UYU UZS VES VND VUV WST XAF XCD XOF XPF YER ZAR ZMW".split()
)
# "ALL PRICES" and "TOP 10" are words, and not the money of Albania or Tonga.
NEVER_CODES = frozenset("ALL CUP TOP".split())
# Words, names or units when they are not in capitals: "try 3", "40 kgs", "5 lak".
ONLY_IN_CAPITALS = frozenset("ARS BAM BOB COP GEL KGS LAK MAD MOP PEN PHP RON SEK SOS TRY".split())

DOLLARS = frozenset(
    "AUD BBD BMD BND BSD BZD CAD FJD GYD HKD JMD KYD LRD NAD NZD SBD SGD SRD TTD TWD USD "
    "XCD".split()
)
PESOS = "ARS CLP COP CUP DOP MXN PHP UYU"
RUPEES = "INR LKR NPR PKR MUR SCR"
RIYALS = "SAR QAR OMR YER IRR"
FRANCS = "CHF XOF XAF XPF BIF CDF DJF GNF KMF RWF"

# A sign or name, and every currency that uses it. One with capitals here counts only when it is
# written so: "RM 5" is money, "rm 5" a room.
_USED_BY = {
    "$": " ".join(DOLLARS) + " ARS CLP COP CUP DOP MXN UYU",
    "dollar dollars": " ".join(DOLLARS),
    "us$": "USD",
    "a$ au$": "AUD",
    "c$ ca$": "CAD",
    "s$": "SGD",
    "hk$": "HKD",
    "nz$": "NZD",
    "nt$": "TWD",
    "mx$": "MXN",
    "r$": "BRL",
    "rs rupee rupees": RUPEES,
    "\u20b9": "INR",
    "slr slrs": "LKR",
    "nrs": "NPR",
    "pkrs": "PKR",
    "\u20ac euro euros": "EUR",
    "\u00a3 pound pounds sterling": "GBP",
    "\u00a5": "JPY CNY",
    "yen": "JPY",
    "yuan": "CNY",
    "\u0e3f baht": "THB",
    "dh dhs dirham dirhams": "AED MAD",
    "peso pesos": PESOS,
    "\u20b1": "PHP",
    "riyal riyals rial rials": RIYALS,
    "franc francs": FRANCS,
    "kr": "DKK ISK NOK SEK",
    "kroner": "DKK NOK",
    "kronor": "SEK",
    "RM ringgit": "MYR",
    "rp": "IDR",
    "tk taka": "BDT",
    "z\u0142": "PLN",
    "\u20a9": "KRW KPW",
    "\u20a6": "NGN",
    "\u20aa": "ILS",
    "\u20ab": "VND",
    "\u20ba": "TRY",
    "\u20bd": "RUB",
    "\u20b4": "UAH",
}
USED_BY = {
    sign: frozenset(codes.split()) for signs, codes in _USED_BY.items() for sign in signs.split()
}
# Not among the countries below, because "us" is also a word: "send us funds".
USED_BY |= dict.fromkeys(("us dollar", "us dollars", "US funds", "US currency"), frozenset({"USD"}))

# A country beside a sign or a word for money, as in "Sri Lankan Rs", names the currency.
MONEY_WORDS = (
    "rs|rupees?|pounds?|dollars?|pesos?|francs?|kroner|kronor|dirhams?|riyals?|rials?|"
    "currency|funds"
)
COUNTRIES = {
    "indian?": "INR",
    "(?:sri )?lankan?": "LKR",
    "nepal(?:i|ese)?": "NPR",
    "pakistani?": "PKR",
    "mauriti(?:an|us)": "MUR",
    "seychell(?:es|ois)": "SCR",
    "american?|united states": "USD",
    "australian?": "AUD",
    "canad(?:a|ian)": "CAD",
    "singapore(?:an)?": "SGD",
    "hong kong": "HKD",
    "new zealand": "NZD",
    "taiwan(?:ese)?": "TWD",
    "jamaican?": "JMD",
    "fiji(?:an)?": "FJD",
    "namibian?": "NAD",
    "bahamian": "BSD",
    "barbados": "BBD",
    "brunei": "BND",
    "british|uk": "GBP",
    "egypt(?:ian)?": "EGP",
    "leban(?:ese|on)": "LBP",
    "syrian?": "SYP",
    "sudan(?:ese)?": "SDG",
    "mexic(?:o|an)": "MXN",
    "philippines?": "PHP",
    "swiss": "CHF",
    "danish": "DKK",
    "norwegian": "NOK",
    "swedish": "SEK",
    "uae|emirati": "AED",
    "moroccan": "MAD",
    "saudi": "SAR",
    "qatari?": "QAR",
    "omani?": "OMR",
}
# A line of only these words and a currency is the heading of a price table.
HEADING_WORDS = (
    "sr|no|nos|item|items|description|particulars|details|service|services|qty|quantity|guests|"
    "pax|unit|units|per|rate|price|amount|amt|total|cost|in|pos|position|artikel|beschreibung|"
    "leistung|menge|anzahl|preis|einzelpreis|gesamtpreis|betrag"
)
PRICE_WORDS = (
    "currency|prices?|amounts?|totals?|rates?|costs?|fees?|charges?|figures|quoted|betrag|"
    "preise?|summe|gesamt"
)
