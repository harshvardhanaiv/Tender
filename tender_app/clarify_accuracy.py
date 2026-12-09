"""Clarification questions: the accuracy checks from the 9 Dec re-test (items A2, A3, A4, A6, A8, A9).

Each check works on the questions and the documents' text without AI, so it gives the same result on every run (B1).
They run after the "already answered?" check and before the questions are numbered. A dropped question carries
"answered_in" and "answer", so it is listed under "Questions to avoid" with the reason.
"""
from __future__ import annotations

import re
from typing import Any

from tender_app.clarify_facts import parse_when, _day
from tender_app.clarify_packs import _key_words, _better, _split_where, short_doc, _CLAUSE

# ---------------------------------------------------------------------------
# A3 / A4: a contradiction is two sources giving different values for the same thing
# ---------------------------------------------------------------------------

_MONTHS = r"jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?"
_DATE = re.compile(rf"\b\d{{4}}-\d{{2}}-\d{{2}}(?:[T ]\d{{1,2}}:\d{{2}})?|\b\d{{1,2}}[/.-]\d{{1,2}}[/.-]\d{{2,4}}\b|"
                   rf"\b\d{{1,2}}(?:st|nd|rd|th)?\s+(?:{_MONTHS})\.?,?\s+\d{{2,4}}\b", re.I)
_TIME = re.compile(r"\b(\d{1,2})[:.](\d{2})\b|\b(noon|midday|midnight)\b|\b(\d{1,2})\s*([ap])\.?m\b", re.I)
_MONEY = re.compile(r"£\s?(\d[\d,]*(?:\.\d+)?)\s*(m\b|million|k\b|thousand)?", re.I)
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")


def _days(text: str) -> set[str]:
    out = set()
    for m in _DATE.finditer(text or ""):
        raw = re.sub(r"(\d)(st|nd|rd|th)\b", r"\1", m.group(0)).replace(",", " ")
        raw = re.sub(r"\s+", " ", raw).strip()
        d = parse_when(raw)
        if d:
            out.add(d.strftime("%Y-%m-%d"))
        else:
            day = _day(raw)
            if day:
                out.add(day)
    return out


def _times(text: str) -> set[str]:
    out = set()
    for m in _TIME.finditer(text or ""):
        if m.group(1):
            out.add(f"{int(m.group(1)):02d}:{m.group(2)}")
        elif m.group(3):
            out.add("12:00" if m.group(3).lower() in ("noon", "midday") else "23:59")
        elif m.group(4):
            h = int(m.group(4)) % 12 + (12 if m.group(5).lower() == "p" else 0)
            out.add(f"{h:02d}:00")
    return out - {"00:00"}


def _money(text: str) -> set[int]:
    out = set()
    for m in _MONEY.finditer(text or ""):
        v = float(m.group(1).replace(",", ""))
        u = (m.group(2) or "").lower()
        v *= 1e6 if u.startswith("m") else 1e3 if u.startswith(("k", "t")) else 1
        out.add(round(v))
    return out


def _emails(text: str) -> set[str]:
    return {e.lower().rstrip(".") for e in _EMAIL.findall(text or "")}


def _parts(q: dict) -> list[str]:
    quote = str(q.get("quote") or "")
    parts = [p.strip() for p in re.split(r"\s+\|\s+|\s*\|\s*", quote) if p.strip()]
    return parts


def _sources(q: dict) -> list[str]:
    """The distinct documents a question cites (by their short names)."""
    docs = []
    for s in q.get("source") or []:
        doc = s.get("doc") if isinstance(s, dict) else s if isinstance(s, str) else ""
        for d in str(doc or "").split(";"):
            d = _split_where(d.strip())[0]
            if d.strip():
                short = short_doc(d).lower()
                if short and short not in docs:
                    docs.append(short)
    return docs


def same_values(parts: list[str]) -> str:
    """When every quoted passage gives the same date, time, amount or address (only written differently), that value;
    else "". '2 Dec 2026, 23:59' and '02-12-2026' are one deadline: a passage without a time does not disagree on it."""
    if len(parts) < 2:
        return ""
    kinds = []
    days = [_days(p) for p in parts]
    if all(days):
        if len(set().union(*days)) != 1:
            return ""
        times = [t for t in (_times(p) for p in parts) if t]
        if times and len(set().union(*times)) > 1:
            return ""
        kinds.append(next(iter(days[0])) + (f" {next(iter(times[0]))}" if times else ""))
    elif any(days):
        return ""
    money = [_money(p) for p in parts]
    if all(money):
        if len(set().union(*money)) != 1:
            return ""
        kinds.append(f"£{next(iter(money[0])):,}")
    elif any(money):
        return ""
    mails = [_emails(p) for p in parts]
    if all(mails):
        if len(set().union(*mails)) != 1:
            return ""
        kinds.append(next(iter(mails[0])))
    elif any(mails):
        return ""
    return ", ".join(kinds)


def check_contradictions(questions: list[dict]) -> tuple[list[dict], list[dict]]:
    """(kept, dropped). A "contradiction" whose quoted sources give the same value is not asked (A3). One that does not
    quote two places is kept as an ordinary question, without the Contradiction tag (A4)."""
    kept, dropped = [], []
    for q in questions:
        if q.get("origin") != "contradiction":
            kept.append(q)
            continue
        parts = _parts(q)
        same = same_values(parts)
        if same:
            dropped.append({**q, "answered_in": "; ".join(_sources(q)) or "the tender documents",
                            "answer": f"Not a contradiction: the sources give the same value ({same}), written differently."})
            continue
        if len(_places(q)) < 2 and not _two_places_in_one(q):
            q["origin"] = "pack_prompt"
            q["contradiction_untagged"] = "it quotes one place only"
        kept.append(q)
    return kept, dropped


_PLACE = re.compile(r"\b(?:(?:document|doc|annex|appendix|schedule|attachment|lot)\s*[A-Z]?[\w.-]*\d[\w.-]*|itt|psq|sq|"
                    r"heads of terms|(?:draft )?lease|specification|prelim(?:inarie)?s|form of tender|pricing (?:document|schedule)|"
                    r"(?:the )?notice|bidder response(?: document)?)(?:\s*,?\s*(?:clause|section|para(?:graph)?|cl\.?)\s*\d+(?:\.\d+)*)?", re.I)


def _places(q: dict) -> set[str]:
    """The distinct places a contradiction names: its citations, and the documents or clauses its question and quote
    name ("Document 2 says ..., whereas Heads of Terms clause 13 says ...")."""
    places = set(_sources(q))
    if len(_parts(q)) >= 2:
        places |= {f"quote{i}" for i in range(len(_parts(q)))} if len(places) >= 2 else set()
    text = f"{q.get('question') or ''} {q.get('issue') or ''}"
    places |= {" ".join(m.group(0).lower().split()) for m in _PLACE.finditer(text)}
    return places


def _two_places_in_one(q: dict) -> bool:
    """Two clauses of the same document can disagree too (ITT 1.4 against ITT 6.2): two different section numbers."""
    secs = set()
    for s in q.get("source") or []:
        if isinstance(s, dict) and s.get("section"):
            secs.add(str(s["section"]).strip().lower())
    return len(secs) >= 2 and len(_parts(q)) >= 2


# ---------------------------------------------------------------------------
# A2: with only the notice read, never ask what the notice states (value, VAT, weightings)
# ---------------------------------------------------------------------------

_VALUE_Q = re.compile(r"\b(estimated|contract|total|overall|stated|published)?\s*value\b|\bbudget\b|\bvat\b|£\s?\d", re.I)
_WEIGHT_Q = re.compile(r"weighting|price[ /-]*(?:and|/)?[ /-]*quality|quality[ /-]*(?:and|/)?[ /-]*price|evaluation criteria|"
                       r"award criteria|\b\d{1,3}\s*%\s*(?:price|quality|cost)", re.I)


def drop_notice_stated(questions: list[dict], sheet: dict[str, Any], notice_only: bool) -> tuple[list[dict], list[dict]]:
    if not notice_only:
        return questions, []
    has_value = bool((sheet or {}).get("value_ex_vat") or (sheet or {}).get("value_inc_vat"))
    has_weights = bool((sheet or {}).get("award_criteria"))
    kept, dropped = [], []
    for q in questions:
        text = str(q.get("question") or "")
        hit = None
        if has_value and _VALUE_Q.search(text) and not (sheet.get("value_ex_vat") or {}).get("conflict"):
            f = sheet.get("value_ex_vat") or sheet.get("value_inc_vat")
            hit = f
        elif has_weights and _WEIGHT_Q.search(text) and not re.search(r"sub-?criteri|sub-?weight|0\s*[-–]\s*5|threshold", text, re.I):
            hit = sheet["award_criteria"]
        if hit and q.get("origin") != "contradiction":
            v = hit["values"][0]
            dropped.append({**q, "answered_in": v.get("source") or "the notice",
                            "answer": f"{hit['label']}: {v.get('shown') or v['value']}. The notice states it; the tender "
                                      "pack, once read, gives any detail."})
            continue
        kept.append(q)
    return kept, dropped


# ---------------------------------------------------------------------------
# A6: a lease or concession is not a works or services procurement
# ---------------------------------------------------------------------------

_GENERIC_PROCUREMENT = re.compile(
    r"tender validity|validity period|\bchas\b|safecontractor|constructionline|\biso\s?(9001|14001|45001|27001)|"
    r"procurement act|exclusion (and debarment )?grounds|debarment|self-?cleaning|abnormally low|tie-?break|"
    r"\bties?\b.{0,20}\bbroken\b|equal (?:scores|ranking)", re.I)


def lease_only(packs: list[str]) -> bool:
    return "lease" in (packs or []) and not set(packs or []) & {"works", "fm", "it", "health", "housing", "windows"}


def drop_generic_for_lease(questions: list[dict], packs: list[str], doc_text: str = "") -> tuple[list[dict], list[dict]]:
    """For a lease or concession only: no generic procurement questions (validity, CHAS/ISO, exclusion grounds,
    abnormally low tenders, tie-breaks) unless the documents themselves raise that topic."""
    if not lease_only(packs):
        return questions, []
    kept, dropped = [], []
    for q in questions:
        m = _GENERIC_PROCUREMENT.search(f"{q.get('question') or ''} {q.get('issue') or ''}")
        if m and q.get("origin") != "contradiction" and not re.search(re.escape(m.group(0)), doc_text or "", re.I):
            dropped.append({"question": q.get("question", ""), "reason": "a general procurement question; this is a lease "
                                                                         "or concession and its documents do not raise it"})
            continue
        kept.append(q)
    return kept, dropped


# ---------------------------------------------------------------------------
# A8: one question per clause and topic
# ---------------------------------------------------------------------------

def _clause_keys(q: dict) -> set[str]:
    keys = set()
    for s in q.get("source") or []:
        if isinstance(s, dict) and s.get("doc"):
            doc, secs = _split_where(s["doc"])
            if s.get("section"):
                secs = secs + [str(s["section"])]
        elif isinstance(s, str):
            doc, secs = _split_where(s)
        else:
            continue
        for sec in secs:
            m = _CLAUSE.match(str(sec).strip())
            if m:
                keys.add(f"{short_doc(doc).lower()}#{m.group(1).lower()}")
    return keys


_TOPIC_STOP = set("""confirm clarify clause section document documents lease tenant landlord operator buyer council bidder
tender contract please provide whether which would should could under within stated state states also other""".split())


def _topic(q: dict) -> set[str]:
    return {w for w in _key_words(q) if w not in _TOPIC_STOP and not w.isdigit()}


def merge_same_clause(questions: list[dict]) -> list[dict]:
    """Questions citing the same clause of the same document on the same topic (three sinking-fund questions on Doc 3
    cl. 20) become one, keeping the clearest and all its sources."""
    out: list[dict] = []
    for q in questions:
        keys, topic = _clause_keys(q), _topic(q)
        for i, o in enumerate(out):
            if q.get("origin") == "missing_document" or o.get("origin") == "missing_document":
                continue
            if keys & _clause_keys(o) and topic and _topic(o):
                shared = topic & _topic(o)
                if len(shared) >= 2 or len(shared) / max(1, min(len(topic), len(_topic(o)))) >= 0.34:
                    out[i] = _better(o, q)
                    break
        else:
            out.append(q)
    return out


# ---------------------------------------------------------------------------
# A9: only named documents are "missing documents"
# ---------------------------------------------------------------------------

_DOC_WORD = re.compile(
    r"\b(annex|appendix|schedule|form|plan|plans|specification|spec|drawings?|register|report|survey|policy|agreement|"
    r"heads of terms|lease|licence|questionnaire|template|certificate|statement|matrix|programme|pricing|information|"
    r"guidance|instructions|itt|psq|sq|document|assessment|strategy|conditions|contract|terms|prelims|preliminaries|"
    r"brochure|plan|map|inventory|accounts|log|list)\b", re.I)
_CODE = re.compile(r"[A-Z]{1,6}[-_ ]?\d|\d{2,}|\.(pdf|docx?|xlsx?)\b|_|\bv\d", re.I)


def is_document_name(name: str) -> bool:
    n = " ".join(str(name or "").split())
    if len(n) < 3:
        return False
    if _CODE.search(n):
        return True
    if not _DOC_WORD.search(n):
        return False
    # "good tenantable repair" is a phrase; a document's name is written with capitals ("Schedule of Condition")
    return any(w[:1].isupper() for w in n.split()) or bool(re.search(r"\b(itt|psq|sq)\b", n, re.I))


def named_documents_only(missing: list[dict] | None) -> list[dict]:
    return [m for m in missing or [] if is_document_name(str((m or {}).get("name") or ""))]
