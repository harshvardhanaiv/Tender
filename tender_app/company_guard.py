"""Keep one company's bid free of another company's people (8 Dec client report).

A draft written as Windows Etc Ltd named Caroline Corrigan, who works for Solitaire Group Limited, another company on the
same account. Answer Bank entries and past bids that belong to no company are offered to every company's bid, and a
person named in one of them was copied into the wrong bid.

others(...) collects what identifies the account's OTHER companies (their names, contact people, emails and phones),
leaving out anything the bidding company's own profile also names (a person who works for both is fine).
mentions(...) finds those in a text; scrub(...) replaces people, emails and phones in a finished draft with a
[NEEDS INPUT] tag and lists every company name it found, so the user is told instead of sending it.
"""
from __future__ import annotations

import json
import re
from typing import Any, Iterable

_PERSON_KEY = re.compile(r"(contact|name|signatory|director|person|manager|lead|owner|ceo|md\b|partner)", re.I)
_NOT_PERSON_KEY = re.compile(r"(org|company|business|legal|trading|profile|file|bank|account|brand|product)", re.I)
_EMAIL = re.compile(r"[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}")
_PHONE = re.compile(r"(?:\+44\s?\(?0?\)?|\b0)\d(?:[\s-]?\d){8,10}\b")
# "Jane Smith" / "Mary-Ann O'Neil": two or three capitalised words
_PERSON = re.compile(r"\b([A-Z][a-z]+(?:[-'][A-Z]?[a-z]+)?(?:\s+[A-Z][a-z]+(?:[-'][A-Z]?[a-z]+)?){1,2})\b")
_PERSON_CUE = re.compile(r"(personnel|director|manager|contact|lead|team|signatory|owner|founder|ceo|chair|head of|surveyor|"
                         r"supervisor|officer|coordinator|co-ordinator|administrator|estimator|engineer)", re.I)
_NOT_A_NAME = {"key personnel", "project manager", "contracts manager", "managing director", "health safety", "site manager",
               "quality manager", "account manager", "operations director", "finance director", "technical director",
               "united kingdom", "great britain", "city council", "county council", "borough council", "district council",
               "social value", "answer bank", "the company", "our team", "customer care", "resident liaison"}
_COMPANY_SUFFIX = re.compile(r"\s+(?:ltd\.?|limited|plc|llp|group|uk|holdings|services|co\.?)$", re.I)
_COMPANY_KEYS = ("org_name", "legal_name", "company_name", "trading_name", "business_name")


def _meta(raw: Any) -> dict:
    if isinstance(raw, dict):
        return raw
    try:
        got = json.loads(raw or "{}")
    except (TypeError, ValueError):
        return {}
    return got if isinstance(got, dict) else {}


def _people_in(text: str) -> set[str]:
    """Names on lines that talk about people (Key Personnel: …, Contracts Manager: …)."""
    found: set[str] = set()
    for line in re.split(r"[\n;]+", text or ""):
        if not _PERSON_CUE.search(line):
            continue
        for m in _PERSON.finditer(line):
            name = m.group(1).strip()
            if name.lower() in _NOT_A_NAME or _PERSON_CUE.fullmatch(name.split()[-1] or ""):
                continue
            if any(w.lower() in ("the", "our", "and", "for", "with", "ltd", "limited", "group", "council") for w in name.split()):
                continue
            found.add(name)
    return found


def identity(name: str, meta: Any, profile_text: str = "") -> dict:
    """What names one company: its names, people, emails and phones."""
    meta = _meta(meta)
    companies = {str(name or "").strip()}
    for k in _COMPANY_KEYS:
        v = meta.get(k)
        if isinstance(v, str) and v.strip() and "[" not in v:
            companies.add(v.strip())
    people: set[str] = set()
    emails: set[str] = set()
    phones: set[str] = set()
    blob = [profile_text or ""]
    for k, v in meta.items():
        if not isinstance(v, str) or not v.strip() or "[NEEDS INPUT" in v:
            continue
        blob.append(f"{k.replace('_', ' ')}: {v}")
        emails.update(e.lower() for e in _EMAIL.findall(v))
        phones.update(re.sub(r"\D", "", p) for p in _PHONE.findall(v))
        if _PERSON_KEY.search(k) and not _NOT_PERSON_KEY.search(k):
            m = _PERSON.fullmatch(v.strip())
            if m:
                people.add(m.group(1))
    text = "\n".join(blob)
    people |= _people_in(text)
    emails.update(e.lower() for e in _EMAIL.findall(profile_text or ""))
    phones.update(re.sub(r"\D", "", p) for p in _PHONE.findall(profile_text or ""))
    # a company name alone ("Solitaire Group Limited") and its short form ("Solitaire")
    short = {(_COMPANY_SUFFIX.sub("", _COMPANY_SUFFIX.sub("", c))).strip() for c in companies}
    # a one-word name must be distinctive ("Solitaire"), not a word like "Test" or "Beta"
    companies = {c for c in companies | short if (" " in c and len(c) >= 5) or len(c) >= 6}
    people = {p for p in people if p not in companies}
    return {"companies": companies, "people": people, "emails": emails, "phones": {p for p in phones if len(p) >= 10},
            "text": text.lower()}


def others(profiles: Iterable[tuple], chosen_id: Any) -> dict:
    """The other companies' identities. profiles: (id, name, meta_json, profile_text) rows of the same account."""
    rows = list(profiles or [])
    own = next((r for r in rows if str(r[0]) == str(chosen_id)), None)
    mine = identity(own[1], own[2], own[3] if len(own) > 3 else "") if own else {"companies": set(), "people": set(), "emails": set(), "phones": set(), "text": ""}
    out: dict = {"companies": {}, "people": {}, "emails": {}, "phones": {}}
    for r in rows:
        if own is not None and str(r[0]) == str(own[0]):
            continue
        ident = identity(r[1], r[2], r[3] if len(r) > 3 else "")
        label = str(r[1] or "another company")
        for kind in ("companies", "people", "emails", "phones"):
            for term in ident[kind]:
                # shared with the bidding company (same person in both, or one name inside the other): not foreign
                if term in mine[kind] or term.lower() in mine["text"]:
                    continue
                if kind == "companies" and any(term.lower() in c.lower() or c.lower() in term.lower() for c in mine["companies"] if c):
                    continue
                out[kind].setdefault(term, label)
    return out


def _pattern(term: str, kind: str) -> re.Pattern:
    if kind == "phones":
        return re.compile(r"(?<!\d)" + r"[\s()-]*".join(map(re.escape, term)) + r"(?!\d)")
    return re.compile(r"(?<![\w@])" + re.escape(term) + r"(?![\w])", re.I if kind == "emails" else 0)


def mentions(text: str, foreign: dict) -> list[tuple[str, str, str]]:
    """(kind, term, other company) for each identity of another company found in text."""
    if not text or not foreign:
        return []
    found = []
    for kind in ("people", "emails", "phones", "companies"):
        for term, owner in (foreign.get(kind) or {}).items():
            if _pattern(term, kind).search(text):
                found.append((kind, term, owner))
    return found


def keep_shared(rows: list, foreign: dict, text_of) -> tuple[list, int]:
    """Shared entries (Answer Bank, past bids) that name another company's people or the company are left out."""
    kept, dropped = [], 0
    for r in rows or []:
        if mentions(text_of(r), foreign):
            dropped += 1
        else:
            kept.append(r)
    return kept, dropped


def scrub(obj: Any, foreign: dict, bid_company: str = "") -> tuple[Any, list[dict]]:
    """A finished draft with other companies' people, emails and phones replaced by [NEEDS INPUT] tags.
    Company names are not rewritten (the sentence may be about them); each is reported so the user checks it."""
    found: dict[tuple, dict] = {}
    who = bid_company or "your company"

    def fix(s: str) -> str:
        for kind, term, owner in mentions(s, foreign):
            found.setdefault((kind, term), {"kind": {"people": "person", "emails": "email", "phones": "phone"}.get(kind, "company"), "term": term, "belongs_to": owner})
            if kind == "people":
                s = _pattern(term, kind).sub(f"[NEEDS INPUT: name of the {who} person (this said {term}, who is listed under {owner})]", s)
            elif kind == "emails":
                s = _pattern(term, kind).sub(f"[NEEDS INPUT: {who} email address]", s)
            elif kind == "phones":
                s = _pattern(term, kind).sub(f"[NEEDS INPUT: {who} phone number]", s)
        return s

    def walk(o: Any) -> Any:
        if isinstance(o, str):
            return fix(o)
        if isinstance(o, list):
            return [walk(x) for x in o]
        if isinstance(o, dict):
            return {k: walk(v) for k, v in o.items()}
        return o

    if not foreign or not any(foreign.get(k) for k in ("people", "emails", "phones", "companies")):
        return obj, []
    return walk(obj), list(found.values())


def warning(found: list[dict], bid_company: str) -> str:
    if not found:
        return ""
    people = [f["term"] for f in found if f["kind"] == "person"]
    comps = sorted({f["term"] for f in found if f["kind"] == "company"})
    owners = sorted({f["belongs_to"] for f in found})
    parts = []
    if people:
        parts.append(f"named {', '.join(people)} (now marked NEEDS INPUT)")
    if any(f["kind"] in ("email", "phone") for f in found):
        parts.append("used another company's email or phone (now marked NEEDS INPUT)")
    if comps:
        parts.append(f"mentions {', '.join(comps)}")
    return (f"This draft is for {bid_company or 'the selected company'} but " + "; ".join(parts)
            + f". These belong to {', '.join(owners)}. Check these parts before you send it.")
