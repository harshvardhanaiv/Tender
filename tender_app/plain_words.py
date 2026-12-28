"""Plain words for what the AI writes about a tender.

The AI is given our own data and sometimes names its fields to the reader: "bid_addressee is null", "contract_awarded_in_lots:
No", "(submission_deadline field in crawled notice data)" (live AI run, 28 Dec). This says the same in words a bidder knows.
Links, e-mail addresses and file names are left alone.
"""
from __future__ import annotations

import re
from typing import Any

_NAMES = {"bid_addressee": "the person the bid is addressed to"}
# values the program reads, not the bidder
_KEEP = {"url", "status_flag", "placeholder_text", "placeholder_label", "type", "id"}
_LINK = re.compile(r"(https?://\S+|\S+@\S+)")
_FIELD = r"[a-z]+(?:_[a-z]+)+"
_FIELD_SOURCE = re.compile(rf"\b(?:the )?{_FIELD}(?:(?:/|, | and ){_FIELD}|(?:, | and )[a-z]+)* fields? (?:in|of) (?:the )?crawled notice (?:data|page)", re.I)
_TOKEN = re.compile(rf"(?<![\w/@.=&?-]){_FIELD}(?![\w/@=-]|\.\w)")
_NULL = re.compile(r"\b(is|are|both|all) null\b(?! and void)", re.I)


def _plain(text: str) -> str:
    text = _FIELD_SOURCE.sub("the notice", text)
    text = re.sub(r"\bcrawled notice (data|page)\b", "notice", text)
    text = re.sub(r"\bthe crawled text\b", "the text we read", text)
    text = re.sub(r"\bcrawled text\b", "text we read", text)
    text = re.sub(r"\bThe crawled text\b", "The text we read", text)
    text = re.sub(r"\b(was|were|been|is|are|versions?) crawled\b", r"\1 read", text)
    text = re.sub(r"\b(notice) \(the notice\)", r"\1", text, flags=re.I)
    text = _TOKEN.sub(lambda m: _NAMES.get(m.group(0), m.group(0).replace("_", " ")), text)
    return _NULL.sub(lambda m: f"{m.group(1)} not stated", text)


def plain_text(text: str) -> str:
    return "".join(part if i % 2 else _plain(part) for i, part in enumerate(_LINK.split(text)))


def plain_words(value: Any, key: str = "") -> Any:
    """The same value with every text in it said plainly. Never changes its shape."""
    if isinstance(value, str):
        return value if key in _KEEP else plain_text(value)
    if isinstance(value, list):
        return [plain_words(v, key) for v in value]
    if isinstance(value, dict):
        return {k: plain_words(v, str(k)) for k, v in value.items()}
    return value


_FLAGS = {"MANDATORY": "Mandatory", "SCORED": "Scored", "DESIRABLE": "Desirable", "SIGN_REQUIRED": "Signature needed",
          "PLACEHOLDER_NEEDED": "You supply this"}


def flag_label(flag: Any) -> str:
    """A checklist item's kind as printed in Word: "PLACEHOLDER_NEEDED" is "You supply this"."""
    raw = str(flag or "").strip()
    return _FLAGS.get(raw.upper(), raw.replace("_", " ").capitalize() if "_" in raw else raw)


def stated(*parts: Any, extra: Any = None) -> str:
    """"12 Jan 2027 12:00 (GMT)", leaving out what the notice does not give; "Not stated" when it gives nothing."""
    def clean(v: Any) -> str:
        t = str(v if v is not None else "").strip()
        return "" if re.fullmatch(r"not stated|not specified|null|n/?a|unknown|tbc|—|-", t, re.I) else t
    said = " ".join(filter(None, map(clean, parts)))
    return (said + (f" ({clean(extra)})" if clean(extra) else "")) if said else "Not stated"
