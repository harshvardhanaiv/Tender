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
               "social value", "answer bank", "the company", "our team", "customer care", "resident liaison",
               "companies house", "head office", "registered office", "trading standards", "public liability",
               "employers liability", "professional indemnity", "dun bradstreet", "constructionline gold"}
# "Companies House", "Victoria Street", "Essex County": a place or body, not a person
# (not Lane, Hall, Park, Court, Bank, Way: surnames too)
_ORG_LAST = {"house", "street", "road", "avenue", "office", "council", "county", "trust", "centre", "center",
             "group", "limited", "ltd", "services", "authority", "agency", "board", "square",
             "standards", "insurance", "liability", "certificate", "registration", "number", "gold", "silver", "plus",
             # laws and public bodies (9 Dec: "Data Protection Act" was replaced in an AIVHUB draft as another company's person)
             "act", "acts", "regulations", "regulation", "directive", "order", "rules", "code", "commission", "executive",
             "department", "ministry", "tribunal", "institute", "association", "federation", "society", "scheme",
             "framework", "policy", "procedure", "standard", "register", "bureau", "unit", "partnership", "university",
             "college", "school", "academy", "hospital", "police", "service", "fund", "office", "england", "wales",
             "scotland", "ireland", "britain", "kingdom", "gateway", "portal", "system", "systems"}
# a word that is never part of a person's name ("Data Protection Act", "Health and Safety Executive", "Modern Slavery")
_NOT_NAME_WORD = {"data", "protection", "freedom", "information", "health", "safety", "fire", "building", "environmental",
                  "environment", "modern", "slavery", "equality", "bribery", "public", "contracts", "procurement",
                  "social", "value", "general", "regulations", "national", "local", "government", "housing", "homes",
                  "planning", "highways", "insurance", "employers", "employer", "professional", "indemnity", "quality",
                  "management", "construction", "design", "consumer", "rights", "pensions", "working", "time",
                  "minimum", "wage", "living", "climate", "carbon", "net", "zero", "cyber", "essentials", "gas", "safe",
                  "water", "electricity", "energy", "crown", "commercial", "competition", "markets", "standards",
                  "companies", "charity", "trading", "revenue", "customs", "inland", "registered", "head", "office",
                  "county", "borough", "district", "city", "council", "parish", "town", "royal", "trust", "nhs",
                  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "january", "february",
                  "march", "april", "june", "july", "august", "september", "october", "november", "december",
                  "terms", "conditions", "schedule", "annex", "appendix", "section", "clause", "part", "lot", "form",
                  "invitation", "tender", "specification", "contract", "agreement", "minor", "works", "jct", "nec"}


def is_name(name: str) -> bool:
    """A person's name, not a law, public body, place or common phrase."""
    words = name.split()
    if len(words) < 2 or name.lower() in _NOT_A_NAME:
        return False
    if _PERSON_CUE.fullmatch(words[-1] or "") or words[-1].lower() in _ORG_LAST:
        return False
    return not any(w.lower() in _NOT_NAME_WORD or w.lower() in ("the", "our", "and", "for", "with", "ltd", "limited", "group")
                   for w in words)
_WEBMAIL = {"gmail", "googlemail", "outlook", "hotmail", "live", "yahoo", "icloud", "me", "aol", "btinternet", "btopenworld",
            "sky", "virginmedia", "talktalk", "protonmail", "proton", "mail", "gmx", "zoho", "msn"}
_GENERIC_WORD = {"the", "group", "limited", "ltd", "services", "solutions", "holdings", "company", "plumbing", "heating",
                 "building", "construction", "contractors", "contracting", "property", "properties", "homes", "home",
                 "energy", "electrical", "maintenance", "facilities", "management", "consulting", "consultancy", "united",
                 "british", "national", "general", "global", "international", "north", "south", "east", "west"}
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
            if is_name(name):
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
            if m and is_name(m.group(1)):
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


_CONTACT_KEY = re.compile(r"^(contact_name|contact|name|email|e_mail|contact_email)(?:_(\d+))?$", re.I)


def _brands(companies: Iterable[str]) -> set[str]:
    """Distinctive words of a company's names ("solitaire" from "Solitaire Plumbing and Heating Limited")."""
    out = set()
    for c in companies or ():
        for w in re.findall(r"[a-z0-9]+", str(c).lower()):
            if len(w) >= 4 and w not in _GENERIC_WORD:
                out.add(w)
                break  # the first distinctive word names the company
    return out


def _contact_sets(meta: dict) -> list[dict]:
    groups: dict[int, dict] = {}
    for k, v in (meta or {}).items():
        m = _CONTACT_KEY.match(str(k))
        if m and isinstance(v, str) and v.strip() and "[NEEDS INPUT" not in v:
            kind = "email" if "mail" in m.group(1).lower() else "name"
            groups.setdefault(int(m.group(2) or 1), {})[kind] = v.strip()
    return [groups[i] for i in sorted(groups)]


def own_contact_conflicts(rows: list, own: tuple) -> list[dict]:
    """Contacts in the bidding company's OWN profile whose email belongs to another company on the account
    (10 Dec: Windows Etc's profile gave Caroline Corrigan, Caroline@Solitairegrp.com, as its contact, so every Windows
    Etc bid was signed by a Solitaire person and the company check let her through as Windows Etc's own)."""
    mine = identity(own[1], own[2], own[3] if len(own) > 3 else "")
    my_brands = _brands(mine["companies"])
    out = []
    for c in _contact_sets(_meta(own[2])):
        email = c.get("email", "").lower()
        if "@" not in email:
            continue
        domain = email.split("@", 1)[1]
        base = domain.split(".")[0]
        if base in _WEBMAIL or any(b in base for b in my_brands):
            continue
        for r in rows:
            if str(r[0]) == str(own[0]):
                continue
            ident = identity(r[1], r[2], r[3] if len(r) > 3 else "")
            their_domains = {e.split("@", 1)[1] for e in ident["emails"] if "@" in e}
            if domain in their_domains or any(b in base for b in _brands(ident["companies"])):
                out.append({"name": c.get("name", ""), "email": c.get("email", ""), "belongs_to": str(r[1] or "another company")})
                break
    return out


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
    if own is not None:
        clash = own_contact_conflicts(rows, own)
        if clash:
            out["own_contact"] = clash
            for c in clash:
                out["emails"].setdefault(c["email"].lower(), c["belongs_to"])
                if c["name"] and _PERSON.fullmatch(c["name"]) and is_name(c["name"]):
                    out["people"].setdefault(c["name"], c["belongs_to"])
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


_OLD_TAG = re.compile(r"\[NEEDS INPUT: name of the (.{1,120}?) person \(this said ([^,\]]{1,120}), who is listed under [^\]]{1,200}?\)\]")
_LISTED = re.compile(r"\s*\((?:this said [^()\]]{0,160}?, )?who is listed under [^()\]]{1,200}\)")


def repair_tags(s: str) -> str:
    """Placeholders written by older releases: "[NEEDS INPUT: name of the AIVHUB LTD person (this said Data Protection Act,
    who is listed under Priority Plumbing Services Limited)]" named another company and replaced laws and bodies.
    A law or body goes back to its own words; a person becomes a plain placeholder; a tag inside a tag is flattened."""
    if not isinstance(s, str) or "[NEEDS INPUT" not in s:
        return s
    s = _OLD_TAG.sub(lambda m: m.group(2) if not is_name(m.group(2)) else f"[NEEDS INPUT: name of the {m.group(1)} person]", s)
    s = _LISTED.sub("", s)
    # "[NEEDS INPUT: [NEEDS INPUT: x] y]" -> "[NEEDS INPUT: x y]"
    for _ in range(5):
        new = re.sub(r"\[NEEDS INPUT:\s*([^\[\]]*)\[NEEDS INPUT:\s*([^\[\]]*)\]([^\[\]]*)\]",
                     lambda m: "[NEEDS INPUT: " + re.sub(r"\s+", " ", f"{m.group(1)} {m.group(2)} {m.group(3)}").strip() + "]", s)
        if new == s:
            break
        s = new
    return s


def scrub(obj: Any, foreign: dict, bid_company: str = "") -> tuple[Any, list[dict]]:
    """A finished draft with other companies' people, emails and phones replaced by [NEEDS INPUT] tags.
    Company names are replaced too (9 Dec: no other company's name in any output) and reported in the warning."""
    found: dict[tuple, dict] = {}
    who = bid_company or "your company"

    def fix(s: str) -> str:
        # 10 Dec: an older release's tag ("... who is listed under YOUR SPEC LTD") is tidied first; checked before
        # that, it raised the red warning on a draft whose text no longer named the other company
        s = repair_tags(s)
        # the longest first: "YOUR SPEC LTD" before its short form "YOUR SPEC" (which left a stray "LTD")
        for kind, term, owner in sorted(mentions(s, foreign), key=lambda m: -len(m[1])):
            found.setdefault((kind, term), {"kind": {"people": "person", "emails": "email", "phones": "phone"}.get(kind, "company"), "term": term, "belongs_to": owner})
            # inside an existing tag ("[NEEDS INPUT: job title of Caroline Corrigan]") the name becomes "the signatory",
            # not a tag inside a tag
            s = re.sub(r"\[NEEDS INPUT:[^\]]*\]", lambda m: _pattern(term, kind).sub("the signatory", m.group(0)), s)
            if kind == "people":
                s = _pattern(term, kind).sub(f"[NEEDS INPUT: name of the {who} person]", s)
            elif kind == "emails":
                s = _pattern(term, kind).sub(f"[NEEDS INPUT: {who} email address]", s)
            elif kind == "phones":
                s = _pattern(term, kind).sub(f"[NEEDS INPUT: {who} phone number]", s)
            elif kind == "companies":
                # 9 Dec: no other company's name in any output (it is reported in the warning instead)
                s = _pattern(term, kind).sub(f"[NEEDS INPUT: check this part for {who}]", s)
        return repair_tags(s)

    def walk(o: Any) -> Any:
        if isinstance(o, str):
            return fix(o)
        if isinstance(o, list):
            return [walk(x) for x in o]
        if isinstance(o, dict):
            return {k: walk(v) for k, v in o.items()}
        return o

    if not foreign or not any(foreign.get(k) for k in ("people", "emails", "phones", "companies")):
        def tidy(o: Any) -> Any:
            if isinstance(o, str):
                return repair_tags(o)
            if isinstance(o, list):
                return [tidy(x) for x in o]
            if isinstance(o, dict):
                return {k: tidy(v) for k, v in o.items()}
            return o
        return tidy(obj), []
    return walk(obj), list(found.values())


def warning(found: list[dict], bid_company: str, own_contact: list | None = None) -> str:
    if not found and not own_contact:
        return ""
    fix = ""
    if own_contact:
        c = own_contact[0]
        fix = (f" {bid_company or 'This company'}'s own profile gives {c['name'] or 'a contact'} ({c['email']}) as its bid contact, "
               f"but that is a {c['belongs_to']} email address. Change the contact in Company profiles.")
    if not found:
        return f"This draft is for {bid_company or 'the selected company'}." + fix
    people = [f["term"] for f in found if f["kind"] == "person"]
    comps = sorted({f["term"] for f in found if f["kind"] == "company"})
    # "YOUR SPEC" is the short form of "YOUR SPEC LTD": the company is named once
    comps = [c for c in comps if not any(c != o and c.lower() in o.lower() for o in comps)]
    owners = sorted({f["belongs_to"] for f in found})
    parts = []
    if people:
        parts.append(f"named {', '.join(people)} (now marked NEEDS INPUT)")
    if any(f["kind"] in ("email", "phone") for f in found):
        parts.append("used another company's email or phone (now marked NEEDS INPUT)")
    if comps:
        parts.append(f"mentioned {', '.join(comps)} (now marked NEEDS INPUT)")
    return (f"This draft is for {bid_company or 'the selected company'} but " + "; ".join(parts)
            + f". These belong to {', '.join(owners)}. Check these parts before you send it." + fix)
