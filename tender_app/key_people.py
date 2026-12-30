"""Key people of a company: who would deliver the contract, with their role, qualifications and licences (with expiry
dates) and CV (10 Dec client request: "update resumes for people who may assist or be part of the tender ... technical
manager, certified electrical engineers, ground worker with specific licence or certificate").

Each person belongs to ONE company profile, so a Windows Etc bid can only name Windows Etc people. The bid writer gets
them as a KEY PEOPLE block; match(...) checks the tender's required roles against them and expired(...) lists
qualifications that have run out, so the draft never presents an expired card as current.
"""
from __future__ import annotations

import datetime as _dt
import json
import re
from typing import Any, Iterable

MAX_PEOPLE = 60
MAX_QUALS = 20
CV_MAX_BYTES = 5 * 1024 * 1024
CV_TEXT_CHARS = 20000
EXPIRING_DAYS = 60

DDL = """
CREATE TABLE IF NOT EXISTS company_people (
    id SERIAL PRIMARY KEY,
    username TEXT NOT NULL,
    profile_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    role TEXT DEFAULT '',
    years_experience INTEGER,
    summary TEXT DEFAULT '',
    qualifications TEXT DEFAULT '[]',
    cv_filename TEXT,
    cv_text TEXT,
    cv_bytes BYTEA,
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS company_people_owner ON company_people (username, profile_id);
"""

COLUMNS = "id, profile_id, name, role, years_experience, summary, qualifications, cv_filename, cv_text, sort_order, updated_at"


def ensure_schema(cur) -> None:
    from tender_app.db import schema_cursor
    cur = schema_cursor(cur)
    cur.execute(DDL)


def _s(v: Any, limit: int) -> str:
    return re.sub(r"\s+", " ", str(v or "")).strip()[:limit]


def parse_date(v: Any) -> str:
    """'2027-03-31', '31/03/2027', '03/2027', 'Mar 2027' -> ISO date ('' when none or unreadable)."""
    t = str(v or "").strip()
    if not t:
        return ""
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%d %b %Y", "%d %B %Y"):
        try:
            return _dt.datetime.strptime(t, fmt).date().isoformat()
        except ValueError:
            pass
    for fmt in ("%m/%Y", "%b %Y", "%B %Y", "%Y-%m"):
        try:  # a month only: the card runs to the end of that month
            d = _dt.datetime.strptime(t, fmt).date()
            nxt = (d.replace(day=28) + _dt.timedelta(days=4)).replace(day=1)
            return (nxt - _dt.timedelta(days=1)).isoformat()
        except ValueError:
            pass
    return ""


def clean_quals(raw: Any) -> list[dict]:
    if isinstance(raw, str):
        try:
            raw = json.loads(raw or "[]")
        except ValueError:
            raw = []
    out = []
    for q in raw if isinstance(raw, list) else []:
        if isinstance(q, str):
            q = {"name": q}
        if not isinstance(q, dict):
            continue
        name = _s(q.get("name"), 160)
        if not name:
            continue
        out.append({"name": name, "number": _s(q.get("number"), 80), "expires": parse_date(q.get("expires"))})
    return out[:MAX_QUALS]


def clean(body: dict) -> dict:
    """The fields a person can be saved with; raises ValueError for a missing name."""
    name = _s(body.get("name"), 120)
    if not name:
        raise ValueError("Enter the person's name.")
    years = body.get("years_experience")
    try:
        years = int(years) if years not in (None, "") else None
        if years is not None and not 0 <= years <= 70:
            years = None
    except (TypeError, ValueError):
        years = None
    return {"name": name, "role": _s(body.get("role"), 160), "years_experience": years,
            "summary": str(body.get("summary") or "").strip()[:3000], "qualifications": clean_quals(body.get("qualifications"))}


def row_to_dict(r: tuple, with_cv_text: bool = False) -> dict:
    d = {"id": r[0], "profile_id": r[1], "name": r[2], "role": r[3] or "", "years_experience": r[4], "summary": r[5] or "",
         "qualifications": clean_quals(r[6]), "cv_filename": r[7] or "", "has_cv": bool(r[7]),
         "sort_order": r[9] or 0, "updated_at": r[10].isoformat() if hasattr(r[10], "isoformat") else r[10]}
    if with_cv_text:
        d["cv_text"] = r[8] or ""
    return d


def status(expires: str, today: _dt.date | None = None) -> str:
    """'expired', 'expiring' (within 60 days), 'valid', or '' when no date is given."""
    if not expires:
        return ""
    today = today or _dt.date.today()
    try:
        d = _dt.date.fromisoformat(expires)
    except ValueError:
        return ""
    if d < today:
        return "expired"
    return "expiring" if (d - today).days <= EXPIRING_DAYS else "valid"


def expired(people: Iterable[dict], today: _dt.date | None = None) -> list[dict]:
    out = []
    for p in people or []:
        for q in p.get("qualifications") or []:
            st = status(q.get("expires", ""), today)
            if st in ("expired", "expiring"):
                out.append({"person": p.get("name"), "qualification": q.get("name"), "expires": q.get("expires"), "status": st})
    return out


def block(people: list[dict], today: _dt.date | None = None) -> str:
    """The KEY PEOPLE block for the bid writers."""
    if not people:
        return ""
    lines = ["KEY PEOPLE (this company's own staff for this contract; name only these people for roles, and only with the "
             "qualifications listed as current. A qualification marked EXPIRED must not be presented as held; one marked "
             "EXPIRING may be named with its expiry date. A role the tender needs that none of these people fills is "
             "written as [NEEDS INPUT: name and CV of the <role>]):"]
    for p in people:
        head = p["name"] + (f", {p['role']}" if p.get("role") else "")
        if p.get("years_experience") is not None:
            head += f", {p['years_experience']} years' experience"
        quals = []
        for q in p.get("qualifications") or []:
            st = status(q.get("expires", ""), today)
            tag = {"expired": f" (EXPIRED {q['expires']})", "expiring": f" (EXPIRING {q['expires']})",
                   "valid": f" (valid to {q['expires']})"}.get(st, "")
            quals.append(q["name"] + (f" no. {q['number']}" if q.get("number") else "") + tag)
        lines.append("- " + head)
        if quals:
            lines.append("  Qualifications: " + "; ".join(quals))
        if p.get("summary"):
            lines.append("  Summary: " + _s(p["summary"], 500))
        if p.get("cv_text"):
            lines.append("  CV extract: " + _s(p["cv_text"], 1200))
    return "\n".join(lines)


_STOP = {"the", "a", "an", "and", "or", "of", "for", "to", "with", "in", "on", "be", "is", "are", "must", "shall", "will",
         "should", "have", "has", "hold", "holds", "held", "provide", "provided", "named", "suitably", "qualified", "required",
         "requirement", "requirements", "minimum", "least", "years", "year", "experience", "experienced", "relevant", "valid",
         "current", "staff", "person", "persons", "people", "personnel", "key", "team", "member", "members", "contract",
         "including", "such", "as", "e.g", "eg", "who", "all", "any", "each", "their", "they", "your", "you", "by", "from",
         "cv", "cvs", "bio", "bios", "details", "role", "roles", "evidence", "copy", "copies", "appropriate", "competent"}
_SYN = {"electrician": "electrical", "electricians": "electrical", "engineers": "engineer", "managers": "manager",
        "supervisors": "supervisor", "groundworker": "groundwork", "groundworkers": "groundwork", "ground": "groundwork",
        "operatives": "operative", "surveyors": "surveyor", "licence": "license", "licences": "license", "licenses": "license",
        "certificate": "certified", "certification": "certified", "card": "certified", "cards": "certified",
        "h&s": "safety", "health": "safety", "smsts": "smsts", "sssts": "sssts", "18th": "18th", "bs7671": "18th"}
_ROLEISH = re.compile(r"(manager|engineer|electric|supervisor|surveyor|operative|groundwork|foreman|director|lead|officer|"
                      r"coordinator|co-ordinator|technician|installer|plumber|fitter|carpenter|joiner|scaffold|driver|"
                      r"operator|designer|architect|consultant|administrator|estimator|smsts|sssts|cscs|cpcs|npors|ipaf|pasma|"
                      r"niceic|napit|gas safe|18th edition|first aid|asbestos|licen[cs]e|certif|qualif|chartered|accredited|"
                      r"key personnel|named person|staff)", re.I)


_ORG_CERT = re.compile(r"\b(ISO\s?/?\s?(?:IEC\s?)?\d{4,5}|Cyber Essentials|CHAS|SafeContractor|Constructionline|SMAS|Acclaim|"
                       r"Builders'? Profile|PAS\s?\d{2,4}|BS\s?EN\s?\d+)", re.I)
_PERSON = re.compile(r"(manager|engineer|electrician|supervisor|surveyor|operative|foreman|director|\blead\b|officer|coordinator|"
                     r"co-ordinator|technician|installer|plumber|fitter|carpenter|joiner|driver|operator|designer|architect|"
                     r"consultant|administrator|estimator|auditor|staff|personnel|employee|named person|individual|\bcvs?\b)", re.I)


def _words(t: str) -> set[str]:
    out = set()
    for w in re.findall(r"[a-z0-9&]+(?:th)?", str(t or "").lower()):
        w = _SYN.get(w, w)
        if len(w) >= 3 and w not in _STOP:
            out.add(w)
    return out


def role_requirements(texts: Iterable[Any], limit: int = 25) -> list[str]:
    """The tender's asks that are about people (roles, qualifications, licences), from the dissection and the draft's own
    list of roles needing CVs."""
    out, seen = [], set()
    for t in texts or []:
        if isinstance(t, dict):
            t = t.get("requirement") or t.get("text") or t.get("item") or t.get("name") or ""
        t = _s(t, 240)
        if not t or not _ROLEISH.search(t):
            continue
        # 14 Dec: "the supplier must hold a current ISO 9001 certificate" is the company's certificate, not a person to name
        if _ORG_CERT.search(t) and not _PERSON.search(t):
            continue
        k = t.lower()
        if k in seen:
            continue
        seen.add(k)
        out.append(t)
    return out[:limit]


def match(requirements: Iterable[str], people: list[dict], today: _dt.date | None = None) -> dict:
    """Which required roles a key person fills. A requirement is filled by the person whose role, qualifications and
    summary share the most of its distinctive words (at least one role or qualification word)."""
    filled, missing = [], []
    profiles = []
    for p in people or []:
        current = [q for q in p.get("qualifications") or [] if status(q.get("expires", ""), today) != "expired"]
        text = " ".join([p.get("role") or "", " ".join(q["name"] for q in current), p.get("summary") or ""])
        profiles.append((p, _words(text), _words(p.get("role") or "") | _words(" ".join(q["name"] for q in current))))
    for req in requirements or []:
        want = _words(req)
        best, score = None, 0
        for p, words, core in profiles:
            hit = len(want & words)
            if hit and (want & core) and hit > score:
                best, score = p, hit
        if best is not None:
            filled.append({"requirement": req, "person": best["name"], "role": best.get("role") or ""})
        else:
            missing.append(req)
    return {"filled": filled, "missing": missing, "expired": expired(people, today)}


def qa_issues(result: dict) -> list[dict]:
    issues = []
    for req in result.get("missing") or []:
        issues.append({"check": "key_people", "severity": "P2", "section": "Team and personnel",
                       "detail": f"The tender asks for: {req}. None of your key people matches it. Add the person and their CV "
                                 f"in Company profiles → Key people, or name them in the draft."})
    for e in result.get("expired") or []:
        word = "expired on" if e["status"] == "expired" else "expires on"
        issues.append({"check": "key_people", "severity": "P1" if e["status"] == "expired" else "P2",
                       "section": "Team and personnel",
                       "detail": f"{e['person']}'s {e['qualification']} {word} {e['expires']}. Renew it or update the date in "
                                 f"Company profiles → Key people before you submit."})
    return issues


def guard_text(people: Iterable[dict]) -> str:
    """Lines for the company check (company_guard), so another company's key people are known by name."""
    return "\n".join(f"Key Personnel: {p['name']}" + (f", {p['role']}" if p.get("role") else "")
                     for p in people or [] if p.get("name"))
