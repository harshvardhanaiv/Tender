"""Clarification questions, batch C2 of the developer specification (7 Dec 2026).

* The fact sheet: what the notice data and the documents say about deadlines, the channel, the addressee and the
  commercial basics. When two sources give different values, both are kept with their sources.
* The clarification window: the deadline with a countdown, the channel and the addressee, taken from the ITT before
  the notice. When the deadline has passed, the run switches to assumptions.
* The "already answered?" check: every question is checked against the passages of the pack most like it. Answered
  questions are dropped (and listed with where the answer is); partly answered ones become "Please confirm our
  understanding that ...".

Nothing here calls the network except through the ``ask`` function the caller passes in (the AI call).
"""
from __future__ import annotations

import json
import math
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Any, Callable

try:
    from zoneinfo import ZoneInfo
    UK = ZoneInfo("Europe/London")
except Exception:  # pragma: no cover - no tz database
    UK = timezone.utc

NOTICE = "Find a Tender notice"
FORM = "Your custom tender details"  # what the user typed on the "Bid on custom tender" form: never asked of the buyer
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")

# label, and whether the field can hold more than one value (a list of {value, source})
FIELDS: dict[str, str] = {
    "buyer": "Buyer",
    "buyer_reference": "Buyer's reference",
    "consultant_or_agent": "Consultant or agent running the tender",
    "procedure": "Procedure",
    "framework_name_and_lot": "Framework and lot",
    "value_ex_vat": "Value excluding VAT",
    "value_inc_vat": "Value including VAT",
    "clarification_deadline": "Clarification deadline",
    "clarification_channel": "Where to send questions",
    "clarification_addressee": "Named contact for questions",
    "tender_deadline": "Tender deadline",
    "submission_method": "How to submit the tender",
    "site_visit": "Site visit",
    "contract_start": "Contract start",
    "completion_date": "Completion date",
    "award_criteria": "Award criteria and weightings",
    "pass_fail_tests": "Pass/fail tests",
    "contract_form": "Form of contract",
    "contract_term": "Contract term (with any extensions, e.g. 1 year + 1 + 1)",
    "insurance_levels": "Insurance levels",
    "payment_terms": "Payment terms",
    "retention": "Retention",
    "pricing_format": "Pricing document and format",
    "working_hours": "Permitted working hours",
    "liquidated_damages": "Liquidated damages",
    "funding_source": "Funding",
}
DATE_FIELDS = ("clarification_deadline", "tender_deadline")

# For the AI: the fields to read from the documents. Each is a list of {"value", "source"}.
EXTRACT_SCHEMA = {
    k: [{"value": "as stated" + (" - give the date and time as YYYY-MM-DDTHH:MM, UK time" if k in DATE_FIELDS else "")
         + (" - 'email: address' or 'portal: name and link'" if k == "clarification_channel" else ""),
         "source": "document name and section or page"}]
    for k in FIELDS if k != "buyer"
}

EXTRACT_RULES = (
    "FACT SHEET RULES: fill \"fact_sheet\" only from what the documents state; leave a field as [] when they do not say. "
    "When two documents (or the notice data and a document) give different values for the same thing, list BOTH, each with "
    "its own source. The clarification channel and named contact usually sit in the ITT's communications or "
    "clarification section; do not take them from the buyer's general contact details."
)


# ---------------------------------------------------------------------------
# Dates
# ---------------------------------------------------------------------------

def parse_when(value: Any, _loose: bool = True) -> datetime | None:
    """A deadline as a UK-time datetime. ISO with an offset (the notice data) is converted; a bare date or time is UK time.
    Written-out dates ("12:00 (noon) 18th December 26") are read too."""
    text = str(value or "").strip()
    if not text:
        return None
    m = re.match(r"^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?)?\s*(Z|[+-]\d{2}:?\d{2})?$", text)
    if m:
        day, hh, mm, tz = m.groups()
        d = datetime.fromisoformat(f"{day}T{hh or '23'}:{mm or '59'}")
        if tz:
            tz = "+00:00" if tz == "Z" else (tz if ":" in tz else f"{tz[:3]}:{tz[3:]}")
            return datetime.fromisoformat(f"{day}T{hh or '23'}:{mm or '59'}{tz}").astimezone(UK)
        return d.replace(tzinfo=UK)
    # 9 Dec (A3): "02-12-2026" and "02.12.2026" are the UK date 2 December, the same as "02/12/2026"; "2 Dec 2026, 23:59"
    # has a comma. Unread, they looked like a second deadline and were asked as a Critical contradiction.
    text = re.sub(r"^(\d{1,2})[.-](\d{1,2})[.-](\d{4})\b", r"\1/\2/\3", text)
    text = re.sub(r"\s+", " ", re.sub(r",|\bat\b", " ", text)).strip()
    for fmt in ("%d/%m/%Y %H:%M", "%d/%m/%Y", "%d %B %Y %H:%M", "%d %B %Y", "%d %b %Y %H:%M", "%d %b %Y"):
        try:
            d = datetime.strptime(text, fmt)
            if "%H" not in fmt:
                d = d.replace(hour=23, minute=59)
            return d.replace(tzinfo=UK)
        except ValueError:
            continue
    if _loose:
        from tender_app.tender_deadline import from_text
        got = from_text(text)
        return parse_when(got, False) if got else None
    return None


def show_when(d: datetime | None) -> str:
    return f"{d.day} {d:%b %Y}, {d:%H:%M}" if d else ""


# ---------------------------------------------------------------------------
# The fact sheet
# ---------------------------------------------------------------------------

_PLACEHOLDER = re.compile(r"X{3,}|\[\s*\]|\[(?:date|amount|value|sum|name|email|address|insert|add|tbc|tbd)\b[^\]\d]{0,30}\]"
                          r"|_{3,}|\bplaceholder\b|\bto be (?:inserted|completed|confirmed|agreed|advised|filled)\b"
                          r"|\bTB[CD]\b|\binsert (?:amount|value|date|sum)\b", re.I)


def is_placeholder(value: Any) -> bool:
    """A blank of a draft form ("£XXXX excluding VAT (placeholder)", "[date to be inserted]", "TBC"): no digit, so no value
    (v1 re-test A3: Manwood's notice value £178,000 was reported as contradicting the draft contract's £XXXX)."""
    t = str(value or "")
    return bool(_PLACEHOLDER.search(t)) and not re.search(r"\d", t)


_BLANK_MARK = re.compile(r"^[\s\-\u2010-\u2015.\u00b7*/]*$|^(?:£|€|\$|gbp|eur|usd)?\s*0+(?:[.,]0+)?\s*(?:£|€|gbp|eur|usd)?$", re.I)


def is_blank_mark(value: Any) -> bool:
    """A field left blank as the app shows it: "—", "-", "0" or "£0" (local full test 18 Dec, D3: a custom tender with no
    value gave "you entered —, but ... gives GBP 650,000" and a CRITICAL contradiction question)."""
    return bool(_BLANK_MARK.match(str(value or "").strip()))


def _clean_entries(raw: Any, default_source: str) -> list[dict[str, str]]:
    out = []
    for item in raw if isinstance(raw, list) else ([raw] if raw not in (None, "", {}) else []):
        if isinstance(item, dict):
            value, source = item.get("value"), item.get("source")
        else:
            value, source = item, None
        value = str(value if value is not None else "").strip()
        if not value or value.lower() in ("null", "none", "n/a", "not stated", "not specified", "unknown") or is_placeholder(value) \
                or is_blank_mark(value):
            continue
        out.append({"value": value[:400], "source": str(source or default_source).strip()[:300]})
    return out


_TIME_IN = re.compile(r"(\d{1,2})[:.](\d{2})|\bnoon\b|\bmidday\b|\b\d{1,2}\s*[ap]\.?m\b", re.I)


def date_only(value: Any) -> bool:
    """A date with no time of day ('18 December 2026', '11th December 26', or the AI's '2026-12-11T00:00' for one)."""
    t = str(value or "")
    m = _TIME_IN.search(t)
    if not m:
        return True
    return bool(m.group(1)) and m.group(1) in ("0", "00") and m.group(2) == "00" and not re.search(r"midnight", t, re.I)


def _day(value: Any) -> str:
    d = parse_when(re.sub(r"[T ]00:00(?::00)?\b", "", str(value or "")).strip() if date_only(value) else value)
    return d.strftime("%Y-%m-%d") if d else ""


def _norm(key: str, value: str) -> str:
    if key in DATE_FIELDS:
        # 16 Dec local re-test: '2027-01-16T00:00' (the AI's way of writing a date with no time) and '16 January 2027'
        # are one deadline, read as the end of that day; keyed apart they showed "The sources give different deadlines".
        if date_only(value):
            day = _day(value)
            if day:
                return f"{day} 23:59"
        d = parse_when(value)
        return d.strftime("%Y-%m-%d %H:%M") if d else value.lower()
    if key == "clarification_channel":
        emails = sorted(set(e.lower() for e in _EMAIL.findall(value)))
        return "email:" + ",".join(emails) if emails else "portal"
    if key == "value_ex_vat":
        # '£178,000', '178000 GBP' and '178000' are one value
        m = re.search(r"\d[\d,]*(?:\.\d+)?\s*(k|m|million|thousand)?\b", value.lower())
        if m:
            n = float(re.sub(r"[^\d.]", "", m.group(0).split()[0].rstrip("km")) or 0)
            n *= {"k": 1e3, "thousand": 1e3, "m": 1e6, "million": 1e6}.get(m.group(1) or "", 1)
            return f"value:{round(n)}"
    return re.sub(r"[^a-z0-9£%.]+", " ", value.lower()).strip()


def build_fact_sheet(api_facts: dict | None, doc_facts: dict | None, row: dict | None = None) -> dict[str, Any]:
    """{field: {"label", "values": [{"value", "source"}], "conflict"}}. Notice data first, then the documents;
    the same value from two places is listed once (with both sources)."""
    api = api_facts or {}
    row = row or {}
    seeds: dict[str, list] = {k: [] for k in FIELDS}
    if api:
        seeds["buyer"] = _clean_entries(api.get("buyer"), NOTICE)
        seeds["procedure"] = _clean_entries(api.get("procedure"), NOTICE)
        seeds["value_ex_vat"] = _clean_entries(f"£{api['value']:,.0f}" if isinstance(api.get("value"), (int, float)) else None, NOTICE)
        seeds["value_inc_vat"] = _clean_entries(
            f"£{api['value_gross']:,.0f}" if isinstance(api.get("value_gross"), (int, float)) else None, NOTICE)
        seeds["clarification_deadline"] = _clean_entries(api.get("clarification_deadline"), NOTICE)
        seeds["tender_deadline"] = _clean_entries(api.get("tender_deadline"), NOTICE)
        seeds["submission_method"] = _clean_entries(api.get("submission_method_details"), NOTICE)
        seeds["award_criteria"] = _clean_entries(api.get("award_criteria"), NOTICE)
        # The notice's own route for questions: the buyer's portal when the pack is there, else the contact email
        from tender_app.tender_pack import portal_from
        portal = portal_from(api.get("submission_method_details") or "")
        if portal:
            seeds["clarification_channel"] = [{"value": f"portal: {portal['name']} message area ({portal['url']})", "source": NOTICE}]
        elif api.get("contact_email"):
            seeds["clarification_channel"] = [{"value": f"email: {api['contact_email']}", "source": f"{NOTICE} (buyer contact)"}]
    else:  # other portals: what the search row says; a custom tender: what the user typed on its form
        src = FORM if row.get("source") == "custom" else "Notice"
        seeds["buyer"] = _clean_entries(row.get("contracting_authority"), src)
        seeds["clarification_deadline"] = _clean_entries(row.get("end_of_clarification_period"), src)
        seeds["tender_deadline"] = _clean_entries(row.get("submission_deadline"), src)
        seeds["value_ex_vat"] = _clean_entries(row.get("estimated_value_eur"), src)
        seeds["procedure"] = _clean_entries(row.get("procedure"), src)
    custom = row.get("source") == "custom" and not api
    for key, entries in (doc_facts or {}).items():
        if key in seeds:
            got = _clean_entries(entries, "Tender documents")
            if custom:
                # a custom tender has no notice: what the AI read from "Tender details (notice data)" is the user's own
                # form echoed back (8 Dec: "Notice and Tender details (notice data) gives 8 Dec 2026" was asked of the buyer)
                got = [e for e in got if not re.search(r"notice|tender details|custom tender|form\b", e["source"], re.I)]
            seeds[key] += got

    sheet: dict[str, Any] = {}
    for key, label in FIELDS.items():
        merged: dict[str, dict] = {}
        for e in seeds[key]:
            n = _norm(key, e["value"])
            if n in merged:
                if e["source"] not in merged[n]["source"]:
                    merged[n]["source"] += f"; {e['source']}"
            else:
                merged[n] = dict(e)
        values = list(merged.values())
        if key in DATE_FIELDS:
            # "18 December 2026" (Bidder Response) and "18 Dec 2026 12:00" (ITT) are one deadline, not a clash
            timed_days = {_day(v["value"]): v for v in values if not date_only(v["value"])}
            kept = []
            for v in values:
                twin = timed_days.get(_day(v["value"])) if date_only(v["value"]) else None
                if twin is not None and twin is not v:
                    if v["source"] not in twin["source"]:
                        twin["source"] += f"; {v['source']}"
                    continue
                kept.append(v)
            values = kept
            for v in values:
                if date_only(v["value"]):
                    d = parse_when(re.sub(r"[T ]00:00(?::00)?\b", "", v["value"]).strip())
                    v["shown"] = (f"{d.day} {d:%b %Y} (no time stated)" if d else v["value"])
                    if d:
                        v["value"] = d.strftime("%Y-%m-%d")  # read as the end of that day
                else:
                    v["shown"] = show_when(parse_when(v["value"])) or v["value"]
        # Several award criteria or insurance lines are one list, not a disagreement. Dates and channels are single facts.
        conflict = key in DATE_FIELDS + ("submission_method", "value_ex_vat") and len(values) > 1
        if key == "submission_method" and conflict:
            # 8 Dec re-test (A2): "Delta eSourcing portal ... and Social Value Portal" worded two ways is one route, not a
            # contradiction. Only routes naming different portals or addresses disagree.
            conflict = _routes_differ([v["value"] for v in values])
        if key == "clarification_channel":
            # the notice's buyer contact is only a fallback, not a second route: only documents can disagree
            conflict = len([v for v in values if _from_documents(v)]) > 1
        if values:
            sheet[key] = {"label": label, "values": values, "conflict": conflict}
    return sheet


_ROUTE_ID = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+|(?:https?://)?(?:www\.|app\.)?([a-z0-9-]+)\.(?:com|co\.uk|gov\.uk|org|net|uk|eu|ie)\b"
                       r"|\b(delta|proactis|in-?tend|atamis|jaggaer|bravo|procontract|due north|mytenders|etenders|"
                       r"social value portal|supplying the south west|sell2wales|publiccontractsscotland)\b", re.I)


def _route_ids(text: str) -> set[str]:
    out = set()
    for m in _ROUTE_ID.finditer(str(text or "")):
        tok = (m.group(1) or m.group(2) or m.group(0)).lower()
        tok = {"delta-esourcing": "delta", "socialvalueportal": "social value portal", "in-tend": "intend"}.get(tok, tok)
        out.add(tok.replace("-", " "))
    return out


def _routes_differ(values: list[str]) -> bool:
    """Two submission routes disagree when one names a portal or address the other does not and neither covers the other."""
    ids = [_route_ids(v) for v in values]
    if sum(1 for i in ids if i) < 2:
        return False  # wording only: not a clash worth asking the buyer
    named = [i for i in ids if i]
    for a in named:
        for b in named:
            if a is not b and not (a <= b or b <= a):
                return True
    return False


def form_clashes(sheet: dict[str, Any]) -> list[str]:
    """Where the custom tender form and the documents disagree (Colchester review, Block 2: shown to the user, not
    silently picked and not asked of the buyer)."""
    out = []
    for key in ("tender_deadline", "clarification_deadline", "value_ex_vat"):
        f = sheet.get(key) or {}
        vals = f.get("values") or []
        typed = [v for v in vals if FORM in str(v.get("source"))]
        docs = [v for v in vals if FORM not in str(v.get("source"))]
        if typed and docs and f.get("conflict"):
            from tender_app.clarify_packs import short_doc

            def _src(v):
                # "ITT 1 Next Steps for Bidders and Procurement Timetable", not "<file>.docx | section ... and ITT | section ..."
                merged: dict[str, list[str]] = {}
                for part in str(v["source"]).split(";"):
                    p = part.strip()
                    if not p:
                        continue
                    m = re.match(r"^(.*?\.(?:docx?|pdf|xlsx?|odt|rtf))\s*(.*)$", p, re.I)
                    if m:
                        doc, rest = short_doc(m.group(1)), m.group(2)
                    elif "|" in p:
                        doc, _, rest = p.partition("|")
                        doc = short_doc(doc) if len(doc.strip()) > 20 else doc.strip()
                    else:
                        doc, rest = (short_doc(p), "") if len(p) > 60 else (p, "")
                    rest = re.sub(r"\s*\|\s*(?:section\s+)?", " ", rest)
                    rest = re.sub(r"(?i)[,\s]*\bcover page\b|[,\s]*\bp(?:age)?\s*\d+\b", "", rest).strip(" ,|")
                    merged.setdefault(doc.strip(), [])
                    if rest and rest not in merged[doc.strip()]:
                        merged[doc.strip()].append(rest)
                return " and ".join(d + (f" {' and '.join(r)}" if r else "") for d, r in merged.items())
            out.append(f"{f.get('label')}: you entered {typed[0].get('shown') or typed[0]['value']}, but "
                       + "; ".join(f"{_src(v)} {'give' if ' and ' in _src(v) else 'gives'} {v.get('shown') or v['value']}" for v in docs)
                       + ". The documents' date is used; correct the tender details if they are right.")
    return out


def without_form(sheet: dict[str, Any]) -> dict[str, Any]:
    """The fact sheet with the user's own form values set aside, for questions to the buyer."""
    out = {}
    for key, f in sheet.items():
        vals = [v for v in f.get("values") or [] if FORM not in str(v.get("source"))]
        if not vals:
            continue
        g = dict(f, values=vals)
        if key in DATE_FIELDS + ("submission_method", "value_ex_vat"):
            g["conflict"] = len(vals) > 1
        out[key] = g
    return out


# A portal's own technical helpdesk is not where the buyer takes clarification questions (Colchester ITT 5.5.5:
# "Technical queries can be raised as follows: Delta Helpdesk ... helpdesk@delta-esourcing.com")
_TECH_EMAIL = re.compile(r"^(?:helpdesk|help|support|servicedesk|noreply|no-reply|technical)@|@(?:[\w-]+\.)*(?:delta-esourcing|"
                         r"proactis|in-tendhost|intend|bravosolution|jaggaer|due-north|mytenders|tenderlake|socialvalueportal|"
                         r"atamis|supplier\.io)\.", re.I)
_TECH_CUE = re.compile(r"technical (?:queries|questions|issues|support|problems|difficulties)|helpdesk|help desk|"
                       r"uploading|log-?in|registration", re.I)
# "raise them via the messaging facility within the Delta eSourcing portal"
_PORTAL_ASK = re.compile(r"(?:messag\w*|correspondence|discussion)[\w\s]{0,30}?(?:facility|area|centre|center|function|board)?"
                         r"[\w\s,]{0,40}?\b(?:within|on|in|through|via) (?:the )?([A-Z][\w-]*(?: [A-Z][\w-]*){0,3}) "
                         r"(?:e-?sourcing )?portal", re.I)
_ASK_WORDS = re.compile(r"clarification|quer(y|ies)|questions|communications?|further information|additional information", re.I)
_CONTACT = re.compile(r"\b([A-Z][a-z]+(?: [A-Z][a-z'\-]+){1,2})\s*\(([A-Za-z][A-Za-z &/\-]{2,40})\)")


def _chunks(doc: dict) -> list[tuple]:
    out = []
    for c in doc.get("chunks") or []:
        if isinstance(c, (list, tuple)) and len(c) >= 3:
            out.append((c[0], c[1], str(c[2] or "")))
        elif isinstance(c, dict):
            out.append((c.get("page"), c.get("section"), str(c.get("text") or "")))
    return out


def contact_facts(documents: list[dict] | None) -> dict[str, list[dict]]:
    """Where to send questions, and to whom, read straight from the documents' text: the address named in the same
    sentence as clarifications, queries or communications (ITT 2.1 / 2.5: "Any requests for clarification ... by email
    to contracts@..."), and the named person whose role that section names ("directed through the ReEnergise Project
    Manager" -> "Clare Slightam (Project Manager)"). A fallback for when the AI reading of the documents fails, so the
    notice's buyer contact is not used in place of the ITT's address. Returns fact-sheet entries."""
    votes: dict[str, list] = {}
    portal_votes: dict[str, list] = {}
    contacts: list[tuple[str, str, str]] = []
    ask_text = []
    for doc in documents or []:
        name = str(doc.get("name") or "")
        if not name or name.startswith(NOTICE) or doc.get("kind") == "qa_log":
            continue
        for page, section, text in _chunks(doc):
            where = name + (f" {section}" if section else "") + (f", p {page}" if page else "")
            for m in _EMAIL.finditer(text):
                before = text[max(0, m.start() - 260): m.start()]
                # the sentence holding the address
                sentence = re.split(r"(?<=[.!?])\s+(?=[A-Z])", before)[-1]
                if _TECH_EMAIL.search(m.group(0)) or _TECH_CUE.search(sentence):
                    continue
                if _ASK_WORDS.search(sentence):
                    votes.setdefault(m.group(0).lower().rstrip("."), []).append(where)
                    ask_text.append(text[max(0, m.start() - 500): m.end() + 200])
            for sent in re.split(r"(?<=[.!?])\s+", text):
                pm = _PORTAL_ASK.search(sent)
                if pm and _ASK_WORDS.search(sent) and not _TECH_CUE.search(sent):
                    portal_votes.setdefault(pm.group(1).strip(), []).append(where)
            for c in _CONTACT.finditer(text):
                if _EMAIL.search(text[c.end(): c.end() + 120]):
                    contacts.append((c.group(1), c.group(2).strip(), where))
    out: dict[str, list[dict]] = {}
    if votes:
        best = max(votes, key=lambda e: len(votes[e]))
        out["clarification_channel"] = [{"value": f"email: {best}", "source": votes[best][0]}]
    elif portal_votes:
        best = max(portal_votes, key=lambda e: len(portal_votes[e]))
        name = best if re.search(r"portal|sourcing", best, re.I) else f"{best} portal"
        out["clarification_channel"] = [{"value": f"portal: {name} messaging facility", "source": portal_votes[best][0]}]
    asked = " ".join(ask_text).lower()
    for person, role, where in contacts:
        if role.lower() in asked:
            out["clarification_addressee"] = [{"value": f"{person}, {role}", "source": where}]
            break
    return out


_ANNEX = re.compile(r"\b(Annex|Appendix|Schedule|Attachment)\s+([A-Z]{1,2}-?\d{1,3}[a-z]?)\b")


def _annex_code(kind: str, code: str) -> str:
    return f"{kind.title()} {code.upper().replace('-', '')}"


def missing_document_questions(documents: list[dict] | None) -> list[dict]:
    """The documents a tender document lists (its document register: "Annex I-03 KronoHP Quotation and Equipment List")
    that were not published with the pack: one question asking the buyer to issue each (Manwood P4). A list counts only
    when most of what it names was received, so a passing mention of another project's annex raises nothing."""
    docs = [d for d in documents or [] if not str(d.get("name") or "").startswith(NOTICE) and d.get("kind") != "qa_log"]
    received = set()
    for d in docs:
        for m in _ANNEX.finditer(str(d.get("name") or "")):
            received.add(_annex_code(*m.groups()))
    if not received:
        return []

    def got(code: str) -> bool:  # "Annex I01" is received as "Annex I01A" and "Annex I01B"
        return any(r == code or r.startswith(code) or code.startswith(r) and len(code) - len(r) == 1 for r in received)

    out: list[dict] = []
    seen: set[str] = set()
    for d in docs:
        cited: dict[str, tuple[str, Any, str]] = {}
        register_section = ""
        chunks = _chunks(d)
        for n, (page, section, text) in enumerate(chunks):
            reg = re.search(r"(?:^|\n)\s*(\d{1,2})\.?\s*\n?\s*Document Register", text, re.I)
            if reg:
                register_section = reg.group(1)
            whole = f"{section or ''}\n{text}"
            following = chunks[n + 1][2] if n + 1 < len(chunks) else ""
            for m in _ANNEX.finditer(whole):
                code = _annex_code(*m.groups())
                if code in cited:
                    continue
                # the title is the first line after the code that is not the code again (the register repeats it)
                after = (whole[m.end():] + "\n" + following)[:300]
                title = ""
                for ln in after.split("\n"):
                    ln = ln.strip(" –-:\t")
                    if not ln or _ANNEX.fullmatch(ln) or ln.lower() == m.group(2).lower():
                        continue
                    title = "" if _ANNEX.match(ln) or re.match(r"(Annex|Appendix)\b", ln) else ln[:80]
                    break
                cited[code] = (f"{m.group(1)} {m.group(2)}", page, title)
        listed = [c for c in cited if any(ch.isdigit() for ch in c)]
        if len(listed) < 3 or sum(1 for c in listed if got(c)) * 2 < len(listed):
            continue
        for code in listed:
            if got(code) or code in seen:
                continue
            seen.add(code)
            label, page, title = cited[code]
            where = {"doc": d["name"], "section": register_section or "", "page": page}
            name = f"{label}{f' ({title})' if title else ''}"
            out.append({
                "heading": "Process and deadlines", "priority": "High", "origin": "missing_document",
                "source": [where], "quote": f"{label} {title}".strip(),
                "issue": f"{label} is listed but was not published",
                "question": f"{name} is listed in the tender documents but has not been published with them. "
                            f"Please could it be issued?",
                "why_it_matters": "The tender cannot be priced or checked against a document that has not been issued.",
                "assumption_if_unanswered": f"Our tender does not take account of {label}, which was not issued.",
            })
    return out


def role_only(found, named: list[dict]) -> bool:
    """True when the addressee the AI reading found is only the role ("ReEnergise Project Manager") of the person the
    documents name for it ("Clare Slightam, Project Manager"), so the named person should be used instead."""
    if not named:
        return False
    person, _, role = str(named[0].get("value") or "").partition(", ")
    items = found if isinstance(found, list) else [found]
    texts = [str((x.get("value") if isinstance(x, dict) else x) or "").lower() for x in items]
    texts = [t for t in texts if t]
    return bool(role and texts) and all(role.lower() in t and person.lower() not in t for t in texts)


def known_facts_block(sheet: dict[str, Any]) -> str:
    """The fact sheet for the question writers: what is already known, so it is not asked again."""
    lines = []
    for key, f in sheet.items():
        vals = " | ".join(f"{v.get('shown') or v['value']} ({v['source']})" for v in f["values"])
        lines.append(f"- {f['label']}: {vals}" + ("  <-- SOURCES DISAGREE: ask which applies" if f["conflict"] else ""))
    if not lines:
        return ""
    return ("KNOWN FACTS (already stated in the notice or the documents). Do NOT ask about any of these, unless the line "
            "says the sources disagree; then ask ONE question quoting both values and sources:\n" + "\n".join(lines))


# ---------------------------------------------------------------------------
# The clarification window
# ---------------------------------------------------------------------------

def _from_documents(entry: dict) -> bool:
    return NOTICE.lower() not in entry["source"].lower() and entry["source"] != "Notice"


def clarification_window(sheet: dict[str, Any], now: datetime | None = None) -> dict[str, Any]:
    """The deadline, countdown, channel and addressee. The documents (the ITT) come before the notice for the channel;
    when the deadlines disagree the earliest one counts, and both are shown."""
    now = (now or datetime.now(timezone.utc)).astimezone(UK)
    dl = (sheet.get("clarification_deadline") or {}).get("values") or []
    dated = sorted(((parse_when(v["value"]), v) for v in dl if parse_when(v["value"])), key=lambda x: x[0])
    out: dict[str, Any] = {
        "deadlines": [{"when": v.get("shown") or show_when(d), "iso": d.isoformat(), "source": v["source"]} for d, v in dated],
        "deadline_conflict": len(dated) > 1,
        "status": "unknown",
        "deadline": "", "deadline_iso": "", "hours_left": None,
    }
    if dated:
        first = dated[0][0]
        out.update(deadline=dated[0][1].get("shown") or show_when(first), deadline_iso=first.isoformat(),
                   hours_left=round((first - now).total_seconds() / 3600, 1))
        out["status"] = "closed" if first <= now else ("closing" if first - now <= _hours(48) else "open")
    # The tender deadline too: a custom tender often states only that one (spec N3: "No deadline stated" was shown)
    # the documents' date before the form's (Colchester review 2.1): the form said 15 Dec, the ITT 18 Dec 12:00
    _tvals = (sheet.get("tender_deadline") or {}).get("values") or []
    _tvals = [v for v in _tvals if FORM not in str(v.get("source"))] or _tvals
    _tdated = sorted(((parse_when(v["value"]), v) for v in _tvals if parse_when(v["value"])), key=lambda x: x[0])
    td = [d for d, _ in _tdated]
    out["tender_deadline"] = (_tdated[0][1].get("shown") or show_when(td[0])) if td else ""
    out["tender_deadline_passed"] = bool(td and td[0] <= now)

    channels = (sheet.get("clarification_channel") or {}).get("values") or []
    # The ITT's communications section decides; the notice only when the documents say nothing.
    chosen = [v for v in channels if _from_documents(v)] or channels
    emails = list(dict.fromkeys(e for v in chosen for e in _EMAIL.findall(v["value"]) if not _TECH_EMAIL.search(e)))
    if not emails and chosen and all(_EMAIL.search(v["value"]) for v in chosen):
        chosen = [v for v in channels if not _EMAIL.search(v["value"])] or [
            {"value": "portal: the buyer's e-tendering portal messaging facility", "source": chosen[0]["source"]}]
    if emails:
        out["channel"] = {"kind": "email", "addresses": emails, "source": chosen[0]["source"]}
    elif chosen:
        out["channel"] = {"kind": "portal", "text": chosen[0]["value"], "source": chosen[0]["source"]}
    else:
        out["channel"] = None
    out["channel_conflict"] = bool((sheet.get("clarification_channel") or {}).get("conflict"))
    names = (sheet.get("clarification_addressee") or {}).get("values") or []
    names = sorted(names, key=lambda v: not _from_documents(v))
    out["addressee"] = names[0]["value"] if names else ""
    return out


def _hours(n: int):
    from datetime import timedelta
    return timedelta(hours=n)


# ---------------------------------------------------------------------------
# Finding the passages a question is about
# ---------------------------------------------------------------------------

_STOP = set("""the and for are with that this from will any all our your their there which what when where who how
please confirm clarify whether would could should shall can may must been being have has had into onto about also
than then them they these those such each other more most some only very just under over upon within without
tender tenderer tenderers bidder bidders buyer authority contractor contract documents document section provide""".split())


def _words(text: str) -> list[str]:
    return [w for w in re.findall(r"[a-z0-9£%]+", text.lower()) if len(w) > 2 and w not in _STOP]


def passages(documents: list[dict], width: int = 1400) -> list[dict]:
    """Every chunk of the pack as a searchable passage, with where it is."""
    out = []
    for doc in documents or []:
        for page, section, text in doc.get("chunks") or []:
            for start in range(0, max(1, len(text)), width):
                piece = text[start:start + width].strip()
                if len(piece) > 40:
                    where = ("Published clarification log " if doc.get("kind") == "qa_log" else "") + doc["name"] + (f", section {section}" if section else "") + (
                        f", {'sheet' if doc.get('unit') == 'sheets' else 'page'} {page}" if page is not None else "")
                    out.append({"where": where, "text": piece, "words": set(_words(piece))})
    return out


def top_passages(index: list[dict], query: str, k: int = 5) -> list[dict]:
    """The k passages sharing the most (and rarest) words with the query."""
    terms = set(_words(query))
    if not terms or not index:
        return []
    n = len(index)
    df = {t: sum(1 for p in index if t in p["words"]) for t in terms}
    scored = []
    for p in index:
        score = sum(math.log(1 + n / df[t]) for t in terms if t in p["words"] and df[t])
        if score:
            scored.append((score, p))
    scored.sort(key=lambda x: -x[0])
    return [p for _, p in scored[:k]]


# ---------------------------------------------------------------------------
# The "already answered?" check
# ---------------------------------------------------------------------------

# Questions about these are answered by the fact sheet itself, unless its sources disagree (then the question is wanted).
_FACT_TOPICS = (
    (re.compile(r"weighting|evaluation (criteria|methodology|method)|price[ /-]*(and|/)?[ /-]*quality (split|ratio|weighting)|"
                r"how (will|are) (bids|tenders|submissions) (be )?(evaluated|scored)", re.I), ("award_criteria",)),
    (re.compile(r"\bvat\b", re.I), ("value_ex_vat", "value_inc_vat")),
    (re.compile(r"(estimated|contract|total|overall) value|\bbudget\b|value of the contract", re.I), ("value_ex_vat", "value_inc_vat")),
    (re.compile(r"(tender|submission|bid|return) (deadline|date)|closing date|deadline for (tenders|submissions|bids)", re.I),
     ("tender_deadline",)),
    (re.compile(r"form of contract|contract form|which (standard )?contract|terms and conditions (will|to) (apply|be used)|"
                r"\b(jct|nec ?\d?|mf/1)\b.{0,25}\bor\b.{0,12}\b(jct|nec|mf/1)\b", re.I), ("contract_form",)),
    (re.compile(r"insurance (level|limit|cover(age)? (level|limit|required|amount))|levels? of insurance|"
                r"(what|which) insurance", re.I), ("insurance_levels",)),
    (re.compile(r"payment terms|(how|when) (will )?(we|the contractor|suppliers?) be paid|payment (period|within)", re.I),
     ("payment_terms",)),
    # 9 Dec (A1): Manwood still asked what the pack answers: retention, contract term and the pricing schedule
    (re.compile(r"\bretention\b(?![^.?]{0,30}\b(data|records?|documents?|polic))", re.I), ("retention",)),
    (re.compile(r"contract (term|duration|length|period)|(length|duration|term) of the contract|extension (option|period|year)s?|"
                r"option to extend|initial term", re.I), ("contract_term",)),
    (re.compile(r"pricing (schedule|document|format|template|sheet)|price schedule|schedule of rates|"
                r"(format|template) (for|of) (the )?(price|pricing)|bill of quantities", re.I), ("pricing_format",)),
    (re.compile(r"working hours|hours of work|site (working )?hours|permitted hours|working times|"
                r"(times|hours) (when|that) (work|works) (can|may)", re.I), ("working_hours",)),
    (re.compile(r"clarification (process|deadline|period|route)|deadline for (questions|clarifications)|"
                r"(how|where) (should|do|can) (we|bidders|tenderers) (submit|send|raise) (questions|clarifications)", re.I),
     ("clarification_deadline", "clarification_channel")),
)
_ASKS_ABOUT_CONFLICT = re.compile(r"differ|conflict|inconsisten|discrepanc|\bvs\.?\b|whereas|while the|but the|two (dates|addresses)", re.I)
# Asks how a stated figure works, not what it is: "how do the 0-5 item scores convert to the 20/15/15/10% weightings"
# is the gold-standard E3 question, and the notice's "Quality 60, Price 40" does not answer it.
_ASKS_HOW_IT_WORKS = re.compile(r"\bconvert|\bscal(e|ed|ing)\b|formula|0\s*[-–]\s*5|sub-?weight|sub-?criteri|minimum (quality )?threshold", re.I)


def answered_by_facts(question: dict, sheet: dict[str, Any]) -> dict | None:
    """When the fact sheet already states what the question asks (and its sources agree), where it says so."""
    text = f"{question.get('question') or ''} {question.get('issue') or ''}"
    if _ASKS_ABOUT_CONFLICT.search(text):
        return None
    for pattern, keys in _FACT_TOPICS:
        if not pattern.search(question.get("question") or ""):
            continue
        if keys == ("award_criteria",) and _ASKS_HOW_IT_WORKS.search(question.get("question") or ""):
            continue
        found = [sheet[k] for k in keys if k in sheet]
        if found and not any(f["conflict"] for f in found):
            f = found[0]
            v = f["values"][0]
            return {"answered_in": v["source"], "answer": f"{f['label']}: {v.get('shown') or v['value']}"}
    return None


VERIFY_PROMPT = """You check clarification questions before a bidder sends them to a UK public buyer. For each question you
are given the passages of the tender pack most like it. Decide, from those passages only:
- ANSWERED: the passages state the answer. Quote the words (max 30) and say where (document, section/page). This
  includes a question that only asks the buyer to confirm what the passages already say plainly (site hours, the rules
  on subcontracting, retention, payment, insurance levels, weightings, VAT, the form of contract): the bidder needs no
  reply to that, so it is not sent. A question with several parts is ANSWERED only when the passages answer EVERY
  part ("payment terms, valuation and retention" is not answered by a passage on payment alone).
- PARTLY: when one part is answered and another is not, the rewrite asks only the part left open. Otherwise ONLY
  when the passages are genuinely ambiguous or leave out a detail the bidder needs to price or comply (two readings
  are possible, or a figure, date or party is missing). Rewrite the question so that it asks directly for the missing
  detail only, and quote the words. Never write "please confirm our understanding".
- NOT_ANSWERED: the passages do not answer it.
A question that points out two passages that disagree, or a formula or test that cannot work as written, is
NOT_ANSWERED when the passages show that disagreement or that wording: the buyer must say which applies.
A passage from the buyer's published clarification log (its answer to another bidder's question) is part of the tender:
when it answers the question, the verdict is ANSWERED and "where" names the log and the question number.
For EVERY question also write "assumption": the assumption the bidder will state in its tender if the buyer never
answers, in the first person plural, one sentence (e.g. "Our price assumes the network upgrade is complete by 1 March
2027; any delay is treated as a relevant event.").
Return ONLY JSON: {"results": [{"id": <id>, "verdict": "ANSWERED|PARTLY|NOT_ANSWERED", "quote": "...", "where": "...",
"rewritten": "... (only for PARTLY)", "assumption": "..."}]}

QUESTIONS AND PASSAGES:
"""


def _verify_batch(batch: list[tuple[int, dict, list[dict]]], ask: Callable[[str], str]) -> dict[int, dict]:
    blocks = []
    for qid, q, found in batch:
        lines = [f"### Question id {qid}: {q.get('question', '')}"]
        if q.get("reference"):
            lines.append(f"(raised from: {q['reference']})")
        for i, p in enumerate(found, 1):
            lines.append(f"Passage {i} [{p['where']}]: {p['text'][:1200]}")
        if not found:
            lines.append("(no passage of the pack mentions this)")
        blocks.append("\n".join(lines))
    raw = ask(VERIFY_PROMPT + "\n\n".join(blocks))
    try:
        data = json.loads(re.sub(r"^```(?:json)?|```$", "", (raw or "").strip(), flags=re.M))
    except Exception:
        m = re.search(r"\{.*\}", raw or "", re.S)
        data = json.loads(m.group(0)) if m else {}
    out = {}
    for r in (data.get("results") if isinstance(data, dict) else None) or []:
        try:
            out[int(r.get("id"))] = r
        except (TypeError, ValueError):
            continue
    return out


def part_left_open(q: dict, quote: str) -> bool:
    """Whether a question asking about several things ("payment terms, valuation process and retention release")
    has a part the quoted answer does not touch. The AI marks such a question ANSWERED from a passage on payment
    alone (Manwood, 8 Dec), and the retention point is then never asked. A question on one thing is left to the AI."""
    from tender_app.clarify_packs import _point_terms
    text = re.sub(r"\([^)]*\)", " ", str(q.get("question") or "")).split("?")[0]
    parts = [p for p in re.split(r",|;|\band\b|\bor\b", text, flags=re.I) if _point_terms(p)[0]]
    if len(parts) < 2 or not quote.strip():
        return False
    said, _ = _point_terms(quote)
    hits = [bool(_point_terms(p)[0] & said) for p in parts]
    return any(hits) and not all(hits)  # a quote matching no part is in other words: the AI's verdict stands


def _fact_misses(q: dict, answer: str) -> bool:
    """Whether a fact-sheet line cannot be the whole answer: the question asks about a figure the line does not state,
    or has a part the line does not touch."""
    from tender_app.clarify_packs import _point_terms
    asked = {n.replace(",", "") for n in _point_terms(q.get("question"))[1]}
    stated = {n.replace(",", "") for n in _point_terms(answer)[1]}
    return bool(asked - stated) or part_left_open(q, answer)


def check_answered(questions: list[dict], documents: list[dict] | None, sheet: dict[str, Any],
                   ask: Callable[[str], str] | None, batch_size: int = 8) -> dict[str, Any]:
    """Drop what the pack answers, reword what it partly answers, and give each kept question its assumption.
    Returns {"kept": [...], "answered": [{question, answered_in, answer}], "checked": n, "by_model": bool}."""
    kept, answered = [], []
    pending = []
    for q in questions:
        if q.get("origin") == "missing_document":
            kept.append(q)  # the register that lists it is not an answer: the document itself was never issued
            continue
        hit = answered_by_facts(q, sheet)
        if hit and _fact_misses(q, hit["answer"]):
            hit = None  # the passages and the AI decide instead (Manwood: a liability cap "answered" by insurance levels)
        if hit:
            answered.append({"question": q.get("question", ""), **hit})
        else:
            pending.append(q)
    index = passages(documents or [])
    results: dict[int, dict] = {}
    by_model = bool(ask and index)
    if by_model:
        items = [(i, q, top_passages(index, f"{q.get('question', '')} {q.get('issue', '')} {q.get('reference', '')}"))
                 for i, q in enumerate(pending)]
        batches = [items[i:i + batch_size] for i in range(0, len(items), batch_size)]

        def run(b):
            try:
                return _verify_batch(b, ask)
            except Exception as exc:  # noqa: BLE001 - a failed check keeps the questions rather than losing them
                print(f"[clarify] answered-check batch failed: {exc}")
                return {}
        with ThreadPoolExecutor(max_workers=min(4, max(1, len(batches)))) as pool:
            for part in pool.map(run, batches):
                results.update(part)
    for i, q in enumerate(pending):
        r = results.get(i) or {}
        verdict = str(r.get("verdict") or "").upper().replace(" ", "_")
        if r.get("assumption"):
            q["assumption_if_unanswered"] = str(r["assumption"]).strip()
        if verdict == "ANSWERED" and (r.get("quote") or r.get("where")) and not part_left_open(q, str(r.get("quote") or "")):
            answered.append({"question": q.get("question", ""), "answered_in": str(r.get("where") or "the tender pack"),
                             "answer": str(r.get("quote") or "")})
            continue
        # A contradiction quotes both sources and asks which applies: "confirm our understanding" of one side would
        # take the buyer's side for them (8 Dec run: the turnover test was "confirmed" as written, the wrong way round)
        # A rewrite that keeps one part of a several-part question and drops the rest is not used (Manwood: "payment
        # terms, valuation, retention and the defects period" became "confirm the defects period is 12 months")
        if (verdict == "PARTLY" and str(r.get("rewritten") or "").strip() and q.get("origin") != "contradiction"
                and not part_left_open(q, str(r["rewritten"]))):
            q["original_question"] = q.get("question", "")
            q["question"] = str(r["rewritten"]).strip()
            q["check"] = "partly answered"
        kept.append(q)
    return {"kept": kept, "answered": answered, "checked": len(questions), "by_model": by_model}


# ---------------------------------------------------------------------------
# Questions other bidders already asked (the buyer's published clarification log)
# ---------------------------------------------------------------------------

def published_qa(documents: list[dict] | None, ask: Callable[[str], str] | None = None) -> dict[str, Any]:
    """Every question and answer in the published clarification logs of the pack (a Find a Tender "clarifications"
    attachment, or a log the user downloaded from the portal and uploaded or pasted). Each pair keeps its document and
    number. Returns {"documents": [names], "pairs": [{"n", "question", "answer", "doc"}]}."""
    from tender_app.clarify_outputs import log_pairs
    logs = [d for d in documents or [] if d.get("kind") == "qa_log"]
    pairs: list[dict] = []
    for doc in logs:
        rows = doc.get("qa_pairs")  # read from the source itself (Find a Tender's published enquiries)
        found = list(rows) if rows else log_pairs("\n".join(str(c[2] or "") for c in _chunks(doc)), ask)
        for p in found:
            pairs.append({"n": len(pairs) + 1, "doc": doc["name"], **p})
    return {"documents": [d["name"] for d in logs], "pairs": pairs}


def published_qa_block(qa: dict[str, Any], limit: int = 25_000) -> str:
    """For the question writers: what other bidders asked and the buyer answered. Never asked again."""
    if not qa.get("pairs"):
        return ""
    lines = ["ALREADY ASKED BY OTHER BIDDERS (the buyer's published clarification log). These answers are part of the "
             "tender: do NOT ask any of these again. Ask a follow-up only where an answer itself is unclear or contradicts "
             "the documents, and then cite the log entry:"]
    size = 0
    for p in qa["pairs"]:
        line = f"- [{p['doc']} Q{p['n']}] Q: {p['question'][:500]} | A: {p['answer'][:700]}"
        size += len(line)
        if size > limit:
            lines.append(f"- ... and {len(qa['pairs']) - p['n'] + 1} more in {p['doc']}")
            break
        lines.append(line)
    return "\n".join(lines)


def drop_already_asked(questions: list[dict], qa: dict[str, Any], threshold: float = 0.75) -> tuple[list[dict], list[dict]]:
    """Questions another bidder has already asked, taken out with the buyer's published answer. (kept, answered)
    Only a clear match is taken out here (most of the words of the shorter question, at least four); the "already
    answered?" check that follows reads the log's passages too and judges the rest."""
    from tender_app.clarify_packs import _key_words
    pairs = [(p, _key_words({"question": p["question"]})) for p in qa.get("pairs") or []]
    if not pairs:
        return questions, []
    kept, answered = [], []
    for q in questions:
        if _ASKS_ABOUT_CONFLICT.search(f"{q.get('question') or ''}") and "log" in str(q.get("reference") or "").lower():
            kept.append(q)  # a follow-up on a published answer, written as such
            continue
        words = _key_words({"question": q.get("question", "")})
        best, hit = 0.0, None
        for p, w in pairs:
            # most of the other bidder's question is in ours (a short one, "Will there be a schedule of condition?",
            # counts when all its key words are there)
            if words and len(w) >= 2 and len(words & w) >= min(4, len(w)):
                score = len(words & w) / len(w)
                if score > best:
                    best, hit = score, p
        if hit and best >= threshold:
            answered.append({"question": q.get("question", ""), "answered_in": f"{hit['doc']}, Q{hit['n']} (asked by another bidder)",
                             "answer": hit["answer"][:600], "published_question": hit["question"][:400]})
        else:
            kept.append(q)
    return kept, answered


# ---------------------------------------------------------------------------
# What is sent: the email header, or the assumptions when the window has closed
# ---------------------------------------------------------------------------

def email_lines(window: dict[str, Any], buyer: str) -> tuple[list[str], str]:
    """The "To:" lines and the greeting, from the ITT's channel and named contact."""
    ch = window.get("channel") or {}
    head = []
    if ch.get("kind") == "email":
        head.append("To: " + ", ".join(ch["addresses"]))
    elif ch.get("kind") == "portal":
        head.append(f"Send through: {ch['text']} (the buyer's portal message area; not by email)")
    if window.get("deadline"):
        head.append(f"Clarification deadline: {window['deadline']}")
    name = re.split(r"\s*[,(]", (window.get("addressee") or "").strip())[0].strip()  # "Clare Slightam, Project Manager"
    greeting = f"Dear {name}," if name and not _EMAIL.search(name) else "Dear Procurement Team,"
    return head, greeting


def assumptions_text(questions: list[dict], title: str, reference: str, closed_on: str) -> str:
    lines = [f"Tender assumptions ({title}{f', Ref {reference}' if reference else ''})",
             f"The clarification window closed on {closed_on}. These are written for the tender itself, "
             "not sent to the buyer.", ""]
    n = 0
    for q in questions:
        a = (q.get("assumption_if_unanswered") or "").strip()
        if not a:
            continue
        n += 1
        lines.append(f"A{n} (ref {q.get('ref') or q.get('no', '')}). {a}")
    return "\n".join(lines) if n else ""


def strip_private(view: dict | None) -> dict | None:
    """The pack view without the documents and facts kept for this run only."""
    if not isinstance(view, dict):
        return view
    return {k: v for k, v in view.items() if not k.startswith("_")}


# 8 Dec round 2: A1 was still a CRITICAL "contradiction" for "Delta for quality and commercial, the Social Value Portal for
# social value", which every source says. The fact sheet already found no clash; the AI's contradiction scan said there
# was one. A contradiction about the submission route that names no portal or address beyond the ones the documents
# agree on is not asked: the route is in "How and where to send".
_ROUTE_TOPIC = re.compile(r"submi(?:t|ssion)|portal|upload|e-?sourcing|route", re.I)


def drop_false_route_contradictions(questions: list[dict], fact_sheet: dict | None) -> tuple[list[dict], list[dict]]:
    """(kept, dropped). A dropped question carries the reason, for the "Already answered" list."""
    entry = (fact_sheet or {}).get("submission_method") or {}
    if not isinstance(entry, dict) or entry.get("conflict"):
        return questions, []
    known: set[str] = set()
    for v in entry.get("values") or []:
        known |= _route_ids(v.get("shown") or v.get("value") if isinstance(v, dict) else v)
    if not known:
        return questions, []
    kept, dropped = [], []
    for q in questions:
        text = " ".join(str(q.get(k) or "") for k in ("question", "issue", "quote"))
        if q.get("origin") == "contradiction" and _ROUTE_TOPIC.search(text) and not re.search(r"deadline|date|time", str(q.get("question") or ""), re.I):
            ids = _route_ids(text)
            if ids and ids <= known:
                srcs = "; ".join(str(v.get("source") or "") for v in entry.get("values") or [] if isinstance(v, dict) and v.get("source"))
                dropped.append({**q, "answered_in": srcs or "the tender documents",
                                "answer": "Not a contradiction: the documents agree on the submission route ("
                                          + ", ".join(sorted(known)) + "). It is set out under How and where to send."})
                continue
        kept.append(q)
    return kept, dropped
