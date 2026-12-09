"""The contract value read from a notice's description when the value field is empty (S3, 9 Dec 2026: Green Park's
boiler notice says "The estimated value is £152,920" in its description but had no value in the list).

The figure is marked value_source = "description" so the page can say where it came from. Amounts that are about
something else -- insurance cover, turnover, an hourly rate -- are never taken.
"""
from __future__ import annotations

import re
from typing import Any

_MONEY = re.compile(
    r"(?:£|GBP\s?|€|EUR\s?)\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s*(k|m|million|bn|billion)?\b"
    r"|(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s*(?:pounds|GBP|EUR)\b",
    re.I)
_VALUE_WORDS = re.compile(r"\b(value[ds]?|valued|budget|worth|estimated|estimate|approximately|approx\.?|circa|up to|"
                          r"maximum|total|contract sum|cost)\b", re.I)
_NOT_VALUE = re.compile(r"\b(insurance|indemnity|liability|turnover|per (hour|day|week|month|sq|square|unit|annum|year)|"
                        r"an hour|a day|hourly|daily|deposit|bond|penalt|damages|fee of|threshold)\b", re.I)
_SCALE = {"k": 1e3, "m": 1e6, "million": 1e6, "bn": 1e9, "billion": 1e9}


def _amount(m: re.Match[str]) -> float:
    whole, pence, scale = (m.group(1), m.group(2), m.group(3)) if m.group(1) else (m.group(4), m.group(5), None)
    n = float(whole.replace(",", "") + ("." + pence if pence else ""))
    return n * _SCALE.get((scale or "").lower(), 1)


def value_from_text(text: Any) -> float | None:
    """The contract value a description states, or None. A figure next to a value word ("estimated value", "budget",
    "up to") wins; a lone amount with no value word is taken only when it is the only amount in the text."""
    text = str(text or "")
    found: list[tuple[bool, float]] = []
    for m in _MONEY.finditer(text):
        before, after = text[max(0, m.start() - 80):m.start()], text[m.end():m.end() + 40]
        clause_before = re.split(r"[.;\n]", before)[-1]
        clause_after = re.split(r"[.;\n]", after)[0]
        if _NOT_VALUE.search(clause_before + " " + clause_after):
            continue
        n = _amount(m)
        if n < 1000:
            continue
        found.append((bool(_VALUE_WORDS.search(clause_before)), n))
    named = [n for named, n in found if named]
    if named:
        return named[0]
    return found[0][1] if len(found) == 1 else None


_EMPTY = {"", "0", "-1", "none", "null", "not stated", "not available", "n/a"}


def fill_value_from_description(row: dict[str, Any]) -> bool:
    """Set estimated_value from the description when the notice has no value. True when set."""
    for key in ("estimated_value", "estimated_value_eur", "value", "contract_value"):
        if str(row.get(key) or "").strip().lower() not in _EMPTY:
            return False
    n = value_from_text(row.get("description"))
    if n is None:
        return False
    row["estimated_value"] = int(n) if n == int(n) else round(n, 2)
    row["value_source"] = "description"
    return True
