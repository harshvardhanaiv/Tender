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
        # a blank of a draft form ("£XXXX (placeholder)") is not a second value: one real value left means no conflict
        from .clarify_facts import is_placeholder
        if len(parts) >= 2 and sum(1 for p in parts if not is_placeholder(p)) < 2:
            dropped.append({**q, "answered_in": "; ".join(_sources(q)) or "the tender documents",
                            "answer": "Not a contradiction: one source is a blank placeholder, not a value."})
            continue
        same = same_values(parts) or ("the same weightings" if same_percentages(parts) else "")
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
        # "Q2/A2" (a question and its answer in a clarification log) cites clause Q2 and A2: each is read on its own, so a
        # question citing "Q2" and one citing "Q2/A2" are one clause (v1 re-test A8: two questions on the 16% shared costs)
        for sec in [p for s2 in secs for p in re.split(r"\s*[/&]\s*", str(s2)) if p.strip()]:
            m = _CLAUSE.match(sec.strip())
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


# ---------------------------------------------------------------------------
# 9 Dec evening re-test: A1 (questions on what the documents state), A3 (false contradictions, drafting slips),
# A5 (cost responsibilities that differ between documents) and citations that are not in the documents (E1)
# ---------------------------------------------------------------------------

def _norm_text(text: Any) -> str:
    return " ".join(re.findall(r"[a-z0-9£%]+", str(text or "").lower()))


def document_texts(documents: list[dict] | None) -> list[tuple[str, str]]:
    """(name, normalised text) of every document read."""
    out = []
    for d in documents or []:
        if not isinstance(d, dict) or d.get("status") == "not_read":
            continue
        text = " ".join(str(c[2]) for c in d.get("chunks") or [] if isinstance(c, (list, tuple)) and len(c) > 2)
        if text.strip():
            out.append((str(d.get("name") or ""), _norm_text(text)))
    return out


def quote_found(quote: str, texts: list[tuple[str, str]]) -> bool:
    """The quoted passage is in one of the documents: word for word, or most of it (a PDF breaks lines and hyphens)."""
    q = _norm_text(quote)
    if len(q) < 12 or not texts:
        return True
    if any(q in t for _, t in texts):
        return True
    words = q.split()
    if len(words) < 6:
        return False
    shingles = [" ".join(words[i:i + 5]) for i in range(len(words) - 4)]
    best = max(sum(1 for s in shingles if s in t) / len(shingles) for _, t in texts)
    return best >= 0.5


_UNCLEAR = re.compile(r"unclear|ambigu|conflict|contradict|inconsisten|differ|whereas|\bbut\b|however|not (?:stated|clear|specified|"
                      r"defined|given|provided)|does not (?:state|say|specify|define)|silent|missing|either|whether .{3,80}\bor\b|"
                      r"two (?:different|dates|figures)|both", re.I)
_CONFIRM_ONLY = re.compile(r"please confirm (?:our understanding|that)|confirm our understanding|we (?:understand|assume|note) that|"
                           r"can you confirm (?:that|our understanding)|is it correct that", re.I)


def check_citations(questions: list[dict], documents: list[dict] | None) -> tuple[list[dict], list[dict]]:
    """(kept, dropped). A question whose quotation is in none of the documents read is not asked: its premise is not in
    the pack (Colchester E1: "the tendered price is fixed (Schedule of Works)", which the pack does not say). A
    contradiction needs each side to be in the documents. Without documents (a notice-only run) nothing is checked; when
    most quotations fail to match, the documents were not read well enough to judge, so only contradictions are checked."""
    texts = document_texts(documents)
    if not texts:
        return questions, []
    misses = []
    for q in questions:
        parts = [p for p in _parts(q) if len(_norm_text(p)) >= 12 and len(_norm_text(p).split()) >= 3]
        if q.get("origin") in ("pack_check", "missing_document") or q.get("from_facts") or q.get("from_code") or not parts:
            continue
        bad = [p for p in parts if not quote_found(p, texts)]
        if bad:
            misses.append((id(q), bad))
    checkable = [q for q in questions if _parts(q)]
    loose = len(misses) > max(3, len(checkable) // 2)
    miss = dict(misses)
    kept, dropped = [], []
    for q in questions:
        bad = miss.get(id(q))
        if not bad or (loose and q.get("origin") != "contradiction"):
            kept.append(q)
            continue
        what = bad[0][:160]
        dropped.append({**q, "answered_in": "the tender documents",
                        "answer": (f"Not asked: one side of this contradiction is not in the documents (\"{what}\")."
                                   if q.get("origin") == "contradiction" else
                                   f"Not asked: the passage it relies on is not in the documents (\"{what}\").")})
    return kept, dropped


_DUPLICATE_SLIP = re.compile(r"duplicat|repeat(?:s|ed)?\b|same (?:wording|text) as|identical (?:to|wording)|appears twice|"
                             r"numbering|misnumber|cross-?reference", re.I)
_PERCENT = re.compile(r"(\d{1,3}(?:\.\d+)?)\s?%")


# A form line left blank in a draft ("Schedule 3 is marked INSERT PRICING SCHEDULE", "the date is to be inserted"): the
# draft is unfinished, not in disagreement with anything.
_BLANK_LINE = re.compile(r"\b(?:marked|headed|reads|states|says|shows|left)\s+(?:as\s+)?['\"“‘\[]?\s*(?:INSERT\b|TBC\b|TBD\b|"
                         r"\[)|\bplaceholder\b|\bto be (?:inserted|completed|confirmed|filled)\b|\bleft blank\b", re.I)


def tidy_contradictions(questions: list[dict]) -> list[dict]:
    """A3: a drafting slip (a clause repeated, a numbering error) is not a contradiction and is rated Medium; weightings
    that add up to the same split are not a contradiction (handled by same_percentages); neither is a line of a draft
    form that is still blank (A4, live 18 Dec: Manwood "Schedule 3 is marked INSERT PRICING SCHEDULE")."""
    for q in questions:
        if q.get("origin") != "contradiction":
            continue
        text = f"{q.get('question') or ''} {q.get('issue') or ''}"
        if _DUPLICATE_SLIP.search(text):
            q["origin"] = "pack_prompt"
            q["contradiction_untagged"] = "a drafting slip, not two values"
            q["priority"] = "Medium"
        elif _BLANK_LINE.search(text) and not _days(text) and not _money(text):
            q["origin"] = "pack_prompt"
            q["contradiction_untagged"] = "a blank line of a draft form, not two values"
            q["priority"] = "Medium"
    return questions


_SUB_OF = re.compile(r"(?:of|out of)\s+(?:the\s+)?(\d{1,3}(?:\.\d+)?)\s?%[^.?]{0,80}\bor\b[^.?]{0,60}\b(?:total|overall|whole)\b", re.I)


def drop_arithmetic_weightings(questions: list[dict]) -> tuple[list[dict], list[dict]]:
    """A1 (live 18 Dec): "are the sub-criteria 20%, 15%, 15%, 10% of the 60% technical score or of the total?" is answered
    by the numbers: when they add up to the parent weight they are shares of the total."""
    kept, dropped = [], []
    for q in questions:
        text = str(q.get("question") or "")
        m = _SUB_OF.search(text)
        parent = float(m.group(1)) if m else 0.0
        if parent and q.get("origin") not in ("contradiction", "pack_check"):
            subs = [n for n in (float(x) for x in _PERCENT.findall(text)) if n != parent]
            if len(subs) >= 2 and abs(sum(subs) - parent) < 0.01:
                dropped.append({**q, "answered_in": "; ".join(_sources(q)) or "the tender documents",
                                "answer": f"The sub-criteria ({', '.join(f'{s:g}%' for s in subs)}) add up to {parent:g}%, "
                                          "so they are shares of the total score."})
                continue
        kept.append(q)
    return kept, dropped


def same_percentages(parts: list[str]) -> bool:
    """Each side gives the same weightings ("Quality 50% / Social Value 10% / Commercial 40%" twice, written differently)."""
    sets = [sorted(float(x) for x in _PERCENT.findall(p)) for p in parts]
    return len(sets) >= 2 and all(sets) and all(s == sets[0] for s in sets)


# (what the question is about, what in the documents answers it)
_STATED_TOPICS = (
    # a table of ratios with the figure for each (Annex A of Tessa's Colchester ITT, a picture until 29 Dec 2026)
    ("financial tests", re.compile(r"^(?!.*\b(?:evidence|guarantor|risk category|cannot|not (?:met|achieved?))\b).*?\b(?:minimum|which|what)\b"
                                   r"[^?]{0,60}\b(?:financial (?:threshold|standing|test)s?|financial ratios?)", re.I | re.S),
     re.compile(r"\b(current ratio|liquid(?:ity)? ratio|quick ratio|acid test|gearing|interest cover)\b[^\n\d<>≥≤]{0,40}?"
                r"((?:[<>≥≤]=?|at least|greater than|more than|less than|above|below|minimum(?: of)?)\s?\d+(?:\.\d+)?%?)", re.I)),
    # only a refusal: "if so, how are they evaluated" then falls away (Tessa's Colchester tender, 28 Dec)
    ("rule on variant bids", re.compile(r"\b(?:variant|alternative) (?:or (?:variant|alternative) )?(?:bids?|tenders?|offers?)", re.I),
     re.compile(r"[^.\n]{0,80}(?:not (?:accept|consider|permit|allow)\w*[^.\n]{0,30}(?:variant|alternative) (?:bids?|tenders?|offers?)|"
                r"(?:variant|alternative) (?:bids?|tenders?|offers?)[^.\n]{0,40}not (?:be )?(?:accepted|considered|permitted|allowed))[^.\n]{0,60}", re.I)),
    ("form of contract", re.compile(r"form of contract|which (?:form of )?(?:contract|jct|nec)\b|contract (?:form|type)|"
                                    r"conditions of contract|standard form", re.I),
     re.compile(r"\b(?:JCT\s+(?:Minor Works|Intermediate|Design and Build|Standard Building|Measured Term|Repair and "
                r"Maintenance)[^.\n]{0,60}|NEC\s?[34]\s+(?:Engineering|Term Service|Professional Service|Supply)[^.\n]{0,40}|"
                r"FAC-?1[^.\n]{0,40}|TAC-?1[^.\n]{0,40}|PPC\s?2000[^.\n]{0,40})", re.I)),
    ("payment terms", re.compile(r"payment (?:terms|period|schedule|cycle)|when (?:will|are|is) (?:we|the contractor|payments?|"
                                 r"invoices?) (?:be )?paid|(?:monthly|interim) (?:payment|valuation)s?|frequency of payment", re.I),
     re.compile(r"[^.\n]{0,80}(?:monthly in arrears|paid within \d+ days|within \d+ days of (?:receipt|the date) of (?:a |an )?"
                r"(?:valid |undisputed )?invoice)[^.\n]{0,80}", re.I)),
    ("business continuity plan", re.compile(r"business continuity", re.I),
     re.compile(r"[^.\n]{0,80}business continuity plan[^.\n]{0,120}(?:within|no later than)\s+\w+\s+(?:\(\d+\)\s+)?(?:working |business )?"
                r"days[^.\n]{0,40}", re.I)),
    ("bond and guarantee", re.compile(r"\bbond\b|parent company guarantee|\bpcg\b", re.I),
     re.compile(r"[^.\n]{0,80}(?:performance bond|parent company guarantee)[^.\n]{0,120}(?:\d+\s?%|£\s?\d|required|will be "
                r"required|shall (?:provide|procure))[^.\n]{0,60}", re.I)),
)


_SETTLED = ("rule on variant bids", "financial tests")


def drop_stated_facts(questions: list[dict], documents: list[dict] | None, doc_text: str = "") -> tuple[list[dict], list[dict]]:
    """(kept, dropped). A1: a question on what the documents already state is moved to "Already answered" with the
    passage: a "please confirm our understanding that ..." whose quotation is in the documents and that names nothing
    unclear, and questions on the form of contract, payment terms, the business continuity plan or a bond that the
    documents state outright."""
    texts = document_texts(documents)
    raw = doc_text or " ".join(" ".join(str(c[2]) for c in (d.get("chunks") or []) if len(c) > 2)
                               for d in documents or [] if isinstance(d, dict))
    kept, dropped = [], []
    for q in questions:
        if q.get("origin") in ("contradiction", "pack_check"):
            kept.append(q)
            continue
        ask = f"{q.get('question') or ''} {q.get('issue') or ''}"
        unclear = bool(_UNCLEAR.search(ask))
        quote = str(q.get("quote") or "")
        if _CONFIRM_ONLY.search(ask) and not unclear and texts and quote and quote_found(quote, texts):
            dropped.append({**q, "answered_in": "; ".join(_sources(q)) or "the tender documents",
                            "answer": f"The documents state it: \"{' '.join(quote.split())[:240]}\". Ask only if the wording is unclear, and say what is unclear."})
            continue
        hit = None
        if raw:
            for topic, asks, says in _STATED_TOPICS:
                # these settle it, whatever the note beside the question says is unclear
                if (not unclear or topic in _SETTLED) and asks.search(str(q.get("question") or "") if topic == "financial tests" else ask):
                    m = says.search(raw)
                    if topic == "financial tests":
                        tests = list(dict.fromkeys(f"{t.group(1)} {t.group(2)}" for t in says.finditer(raw)))
                        if len(tests) > 1:
                            hit = (topic, "; ".join(tests))
                    elif m:
                        hit = (topic, " ".join(m.group(0).split()).strip(" ,;:"))
                    break
        if hit:
            dropped.append({**q, "answered_in": "; ".join(_sources(q)) or "the tender documents",
                            "answer": f"The documents state the {hit[0]}: \"{hit[1][:240]}\"."})
            continue
        kept.append(q)
    return kept, dropped


_COST_ITEMS = (("utilities", re.compile(r"\butilit(?:y|ies)\b|\belectricity\b|\bgas (?:and|&) (?:electricity|water)\b|\bwater rates\b", re.I)),
               ("cleaning", re.compile(r"\bcleaning\b", re.I)),
               ("repairs", re.compile(r"\brepairs?\b|\brepairing\b", re.I)),
               ("insurance", re.compile(r"\binsur(?:e|ance)\b", re.I)))
_LANDLORD = re.compile(r"\b(?:landlord|lessor|the council|the school|the trust|the academy|the authority|the owner)\b", re.I)
_TENANT = re.compile(r"\b(?:tenant|lessee|operator|occupier|the provider|the bidder|the successful (?:bidder|operator))\b", re.I)
_DUTY = re.compile(r"\b(?:pay|pays|paid|payable|responsib\w*|bear|borne|meet|cover|liable|recharg\w*|at the cost of|at the expense of)\b", re.I)


def _assignments(name: str, raw: str) -> dict[str, tuple[str, str]]:
    out: dict[str, tuple[str, str]] = {}
    for sentence in re.split(r"(?<=[.;])\s+|\n+", raw or ""):
        if len(sentence) > 400 or not _DUTY.search(sentence):
            continue
        land, ten = bool(_LANDLORD.search(sentence)), bool(_TENANT.search(sentence))
        if land == ten:
            continue  # both or neither named: not a clear assignment
        for item, rx in _COST_ITEMS:
            if rx.search(sentence) and item not in out:
                out[item] = ("landlord" if land else "tenant", " ".join(sentence.split())[:240])
    return out


def cost_conflicts(questions: list[dict], packs: list[str], documents: list[dict] | None) -> list[dict]:
    """A5: on a lease pack, two documents that give the same running cost (utilities, cleaning, repairs, insurance) to
    different parties (Mathewsgreen: Document 2 against Heads of Terms cl. 13) are a contradiction, raised every run."""
    if not lease_only(packs) and "lease" not in (packs or []):
        return []
    by_doc = []
    for d in documents or []:
        if not isinstance(d, dict) or d.get("status") == "not_read":
            continue
        raw = " ".join(str(c[2]) for c in d.get("chunks") or [] if isinstance(c, (list, tuple)) and len(c) > 2)
        if raw.strip():
            by_doc.append((short_doc(str(d.get("name") or "")) or str(d.get("name") or ""), _assignments(d.get("name", ""), raw)))
    asked = " ".join(f"{q.get('question') or ''} {q.get('issue') or ''}" for q in questions).lower()
    out = []
    for item, _rx in _COST_ITEMS:
        seen = [(doc, a[item]) for doc, a in by_doc if item in a]
        pair = next(((x, y) for i, x in enumerate(seen) for y in seen[i + 1:] if x[1][0] != y[1][0] and x[0] != y[0]), None)
        if not pair:
            continue
        if item in asked and re.search(r"conflict|contradict|differ|agree|whereas|inconsisten", asked):
            continue
        (d1, (p1, s1)), (d2, (p2, s2)) = pair
        same = next((o for o in out if o["_pair"] == (d1, d2, s1, s2)), None)
        if same:  # the same two passages on several costs: one question ("utilities and cleaning")
            same["_items"].append(item)
            items = " and ".join([", ".join(same["_items"][:-1]), same["_items"][-1]] if len(same["_items"]) > 1 else same["_items"])
            same["question"] = (f"{d1} says the {p1} pays for {items}, but {d2} says the {p2} does. Which applies, and "
                                f"will the documents be corrected?")
            same["why_it_matters"] = f"Who pays for {items} is a running cost the rent offer must allow for."
            continue
        out.append({"_pair": (d1, d2, s1, s2), "_items": [item], "from_code": True, "heading": "Quantities and pricing", "priority": "High", "origin": "contradiction",
                    "question": f"{d1} says the {p1} pays for {item}, but {d2} says the {p2} does. Which applies, and "
                                f"will the documents be corrected?",
                    "why_it_matters": f"Who pays for {item} is a running cost the rent offer must allow for.",
                    "quote": f"{s1} | {s2}", "source": [{"doc": d1}, {"doc": d2}]})
    for o in out:
        o.pop("_pair", None)
        o.pop("_items", None)
    return out


# 10 Dec live test: a question read "an permitted channel". "an" before a word that starts with a consonant sound is "a".
# Words with a silent h ("an hour") and capitals read letter by letter ("an NHS trust", "an SME") keep "an".
_AN_BEFORE = re.compile(r"\b([Aa])n\s+([A-Za-z][\w-]*)")
_SILENT_H = ("hour", "honest", "honour", "honor", "heir")


def _a_or_an(m: "re.Match") -> str:
    a, word = m.group(1), m.group(2)
    low = word.lower()
    if low[0] in "aeiou" or low.startswith(_SILENT_H) or (word.isupper() and len(word) > 1) or len(word) == 1:
        return m.group(0)
    return f"{a} {word}"


def fix_articles(questions: list[dict]) -> list[dict]:
    """'an permitted channel' reads 'a permitted channel' in the question and its reason."""
    for q in questions:
        for k in ("question", "reason", "why"):
            if isinstance(q.get(k), str):
                q[k] = _AN_BEFORE.sub(_a_or_an, q[k])
    return questions
