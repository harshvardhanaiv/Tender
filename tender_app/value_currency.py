"""The currency of a tender's value, from the portal it came from.

Contracts Finder and some other portals send a bare number ("2158665"). The Summary's AI was given that number alone and
wrote "EUR 2,158,665" for a UK tender (local re-test 17 Dec, Birmingham Metropolitan College CA18695). The same map as
CURRENCY_BY_SOURCE in web/js/app/13-format-dialogs.js.
"""
from __future__ import annotations

import re

CURRENCY_BY_SOURCE = {
    **dict.fromkeys(("etenders_ie", "boamp", "bund", "eu_ted"), "EUR"),
    **dict.fromkeys(("find_tender", "contracts_finder", "etenders_ni", "pcs", "sell2wales", "procontract", "yortender",
                     "nepo_open", "gca_agreements"), "GBP"),
    **dict.fromkeys(("sam_gov", "canadabuys"), "USD"),
}
_MARKS = {"GBP": (r"GBP", "£"), "EUR": (r"EUR", "€"), "USD": (r"USD", "$")}
_BARE = re.compile(r"^\s*[\d][\d.,\s]*\s*$")


def currency_for(source: str) -> str:
    return CURRENCY_BY_SOURCE.get(str(source or "").strip(), "")


def value_with_currency(value, source: str) -> str:
    """The value as the AI should see it: a bare number gets the portal's currency code; anything else is left as it is."""
    s = str(value or "").strip()
    cur = currency_for(source)
    if s and cur and _BARE.match(s):
        return f"{s} {cur}"
    return s


def _has(text: str, code: str) -> bool:
    word, sym = _MARKS[code]
    return bool(re.search(rf"\b{word}\b", text, re.I)) or sym in text


def fix_currency(text, source: str):
    """The AI's value text with the portal's currency when it named only another one ("EUR 2,158,665" for a UK portal)."""
    if not isinstance(text, str):
        return text
    want = currency_for(source)
    if not want or _has(text, want):
        return text
    wrong = [c for c in _MARKS if c != want and _has(text, c)]
    if len(wrong) != 1:
        return text
    word, sym = _MARKS[wrong[0]]
    new_word, new_sym = _MARKS[want]
    out = re.sub(rf"\b{word}\b", new_word, text, flags=re.I)
    return out.replace(sym, new_sym)
