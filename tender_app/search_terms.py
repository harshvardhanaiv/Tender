"""Comma-separated keyword searches ("software, dashboard" = software OR dashboard).

One place decides how a search string becomes terms, so the portals, the saved-tender lookup and the page
agree. Words with no comma between them stay together as one AND-style term ("software development")."""
from __future__ import annotations

import re
import unicodedata

MAX_TERMS = 5
_PREFIX = re.compile(r"^(?:supplier|winner|contractor|buyer|authority|title):\s*", re.I)


def clean_text(text: str | None) -> str:
    """The text without invisible formatting characters (Unicode "Cf": word joiner U+2060, zero-width space, BOM,
    bidi marks, soft hyphen). Text pasted from WhatsApp or Word carries them, and they are not whitespace, so
    strip()/split() kept them and the portals were sent "\\u2060residential refurbishment" (3 Dec 2026, client search)."""
    s = str(text or "")
    if s.isascii():
        return s
    return "".join(ch for ch in s if unicodedata.category(ch) != "Cf")


_OR = re.compile(r"\s+OR\s+|\s*\|\s*")
_NOT = re.compile(r'(?:(?<=\s)|^)(?:NOT\s+|-)("[^"]+"|[^\s,;]+)')


def parse_operators(query: str | None) -> tuple[str, list[str]]:
    """Splits "software OR cloud NOT legacy -hardware" into ("software, cloud", ["legacy", "hardware"]).

    OR (upper case, or "|") becomes the comma the rest of the app already treats as OR; NOT word / -word / -"a phrase"
    are returned as exclusions to be filtered from the results. A hyphen inside a word ("e-tender") is not an exclusion,
    and lower-case "or" / "not" stay ordinary words. Quote marks around a phrase are dropped, so it is searched as the plain words."""
    text = clean_text(query)
    excludes =[m.group(1).strip('"').lower() for m in _NOT.finditer(text)]
    text = _NOT.sub(" ", text)
    # a quoted phrase ("fire safety") is one term: the quote marks are not part of it, or it would never match
    text = text.replace('"', " ").replace("\u201c", " ").replace("\u201d", " ")
    text = _OR.sub(", ", text)
    text = re.sub(r"\s*,\s*(,\s*)+", ", ", text)
    return re.sub(r"\s+", " ", text).strip(" ,;"), [e for e in excludes if e]


def split_terms(query: str | None, limit: int = MAX_TERMS) -> list[str]:
    """Lower-cased, trimmed, de-duplicated terms of a search string, at most `limit`. A leading
    supplier:/buyer:/title: prefix is dropped (the scope is handled elsewhere). "" and "all" give []."""
    text = _PREFIX.sub("", parse_operators(str(query or "").strip())[0])
    seen: list[str] = []
    for part in re.split(r"[,;]+", text):
        term = " ".join(part.split()).lower()
        if term and term != "all" and term not in seen:
            seen.append(term)
        if len(seen) >= limit:
            break
    return seen


_TERM_STOP = {"and", "the", "of", "for", "to", "a", "an", "in", "on", "at", "by", "with", "or"}

# "M&E", "R&D", "A&E", "O&M", "D&B": letters joined by "&" are one abbreviation. Split into words they became "m" and "e",
# and every notice with a word starting with m and one starting with e matched ("grounds maintenance ... east midlands"):
# 1,013 Contracts Finder rows for "M&E" on 3 Dec 2026.
_ABBREV = re.compile(r"(?<![a-z0-9])([a-z0-9]{1,2})\s*&\s*([a-z0-9]{1,2})(?![a-z0-9])")


def _abbrev_in(a: str, b: str, hay: str) -> bool:
    """"m&e" in the text, also written "M & E" or HTML-escaped "m&amp;e"."""
    return re.search(r"(?<![a-z0-9])" + re.escape(a) + r"\s*(?:&amp;|&#0*38;|&)\s*" + re.escape(b) + r"(?![a-z0-9])", hay) is not None


def term_matches(term: str, hay: str) -> bool:
    """A term matches when it appears as written, or when every meaningful word of it starts a word in the text.
    "EEF Digital Public Service" finds "...the EEF&#039;s Digital Public Service" (fix plan H5: the notice was
    missing from its own title search), and "print and signage" finds "Print & Signage" (R11)."""
    if not term:
        return True
    if re.search(r"(?<![a-z0-9])" + re.escape(term), hay):  # as written, starting a word ("eef" is not in "beef")
        return True
    term = term.lower()
    abbrevs = _ABBREV.findall(term)
    if abbrevs:
        if not all(_abbrev_in(a, b, hay) for a, b in abbrevs):
            return False
        term = _ABBREV.sub(" ", term)
    words = [w for w in re.findall(r"[a-z0-9]+", term.replace("&", " and ")) if w not in _TERM_STOP]
    if not words:
        return bool(abbrevs)
    return all(re.search(r"(?<![a-z0-9])" + re.escape(w), hay) for w in words)


def matched_terms(terms: list[str], *texts: str) -> list[str]:
    """The terms that appear in any of the texts."""
    hay = " ".join(t for t in texts if t).lower()
    return [t for t in terms if term_matches(t, hay)]
