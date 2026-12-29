"""B1 (v1 re-test, 18 Dec): the same pack gave 14 to 41 questions run to run, because the model's raw output varies
(22 to 113 questions on Manwood at temperature 0) and nothing downstream fixed the size of the list.

This is the fixed part, applied after every other check and before numbering. It uses no AI call, so the same list in
gives the same list out:

1. One question per TOPIC. A topic is a point a buyer answers once (retention, insurance levels, the break clause,
   the tender deadline ...), found from the wording of the question. Two questions on one topic merge into the clearer.
   Under a broad topic they must also share their own words (29 Dec: "must DBS checks for all staff, including
   sub-contractors, be complete before the start date?" was lost inside "what share may be subcontracted?").
2. A BUDGET. Questions that must stay (contradictions between documents, the checks the pack requires, anything Critical,
   document requests) are never cut. The rest are ranked (priority, then those that cite the documents, then topic order)
   and only the best fill the budget; the others are listed as held back, with the reason, not lost.

The number of questions then moves with what the documents contain (contradictions found, gaps found), not with how
many paraphrases the model wrote that run.
"""
from __future__ import annotations

import re
from typing import Any

# (topic key, pattern on the question wording). First match wins, so the specific topics come before the broad ones.
TOPICS: list[tuple[str, str]] = [
    ("clarification_deadline", r"clarification (?:deadline|period)|deadline for (?:clarification|questions)|last date for (?:clarification|questions)"),
    ("tender_deadline", r"(?:tender|submission|bid|closing)\s+deadline|deadline for (?:tender|submission)|closing date"),
    ("submission_method", r"(?:how|where|which (?:address|email|portal))\b[^.?]{0,60}(?:submit|submission)|submission (?:method|route|address|format)|email address[^.?]{0,40}(?:tender|bid)"),
    ("evaluation", r"evaluation (?:criteria|weighting)|weightings?|scoring (?:method|matrix)|sub-?criteria|price[- ]quality"),
    ("value_vat", r"\bvat\b|estimated (?:contract )?value|contract value|budget"),
    ("pricing_format", r"pricing (?:schedule|document|format|structure)|bill of quantities|schedule of rates|price schedule"),
    ("payment", r"payment (?:terms|period|milestone|schedule)|valuation|invoice|interim payment"),
    ("retention", r"\bretention\b"),
    ("term", r"contract (?:term|period|duration|length)|lease (?:term|length)|extension option|option to extend"),
    ("break_clause", r"break (?:clause|option)|tenant break|landlord break"),
    ("insurance", r"insurance|indemnity|public liability|professional indemnity|employer'?s liability"),
    ("liability", r"liability cap|limit of liability|limitation of liability|liquidated damages|delay damages|\bldd?s?\b"),
    ("ip_data", r"intellectual property|\bip\b ownership|data protection|\bgdpr\b|data controller|data processor"),
    ("subcontract", r"sub-?contract|consortium|supply chain|named sub"),
    ("tupe", r"\btupe\b|transfer of undertakings|staff transfer"),
    ("working_hours", r"working hours|out[- ]of[- ]hours|site hours|term time|access to site|site access"),
    ("programme", r"programme|mobili[sz]ation|commencement|completion date|start date|practical completion|milestone"),
    ("site_visit", r"site visit|site inspection|walk[- ]?round"),
    ("health_safety", r"principal contractor|principal designer|\bcdm\b|health and safety|construction phase plan|asbestos|pre-construction"),
    ("planning_permits", r"planning (?:permission|consent|condition)|building (?:regulations|control)|permits?\b|licen[cs]es?\b"),
    ("utilities", r"utilit|electric|water supply|temporary power|service charge|rates\b|business rates"),
    ("fire_safety", r"fire (?:safety|risk|alarm|strategy)"),
    ("repairs", r"repair|maintenance|schedule of condition|dilapidation"),
    ("rent", r"\brent\b|rent review|rent[- ]free|premium"),
    ("quality_standards", r"iso ?\d{3,5}|cyber essentials|accreditation|certificat|standards?\b|quality assurance"),
    ("kpi_sla", r"\bkpis?\b|service level|\bsla\b|performance (?:measure|indicator)|reporting"),
    ("templates_limits", r"word limit|page limit|template|response document|format of (?:the )?response"),
    ("equipment_supply", r"free[- ]issue|client[- ]supplied|supplied by the (?:client|purchaser|employer)|who (?:procures|supplies|provides|pays)"),
]
_COMPILED = [(k, re.compile(p, re.I)) for k, p in TOPICS]
_ORDER = {k: i for i, (k, _) in enumerate(TOPICS)}
_RANK = {"critical": 0, "high": 1, "medium": 2, "low": 3}

# Never cut, never merged by topic: what the documents themselves force
KEEP_ORIGINS = {"contradiction", "pack_check", "missing_document"}
DEFAULT_BUDGET = 30  # the 25-30 the consolidation prompt always asked for; the C3 test keeps 25 uncut
FLOOR = 8  # room kept for ordinary questions even when many are protected


# one answer settles any two questions on these, however they are worded
_NARROW = {"clarification_deadline", "tender_deadline", "submission_method", "value_vat", "retention", "break_clause"}


def _one_point(key: str, a: dict, b: dict) -> bool:
    """Two questions of a broad topic ask the same: more than a third of the shorter one's distinctive words are shared."""
    if key in _NARROW:
        return True
    from tender_app.clarify_packs import _point_terms
    (wa, na), (wb, nb) = _point_terms(a.get("question")), _point_terms(b.get("question"))
    ta, tb = wa | na, wb | nb
    return bool(ta and tb) and len(ta & tb) > min(len(ta), len(tb)) / 3


def topic_of(q: dict) -> str:
    text = str(q.get("question") or "")[:420]
    for key, rx in _COMPILED:
        if rx.search(text):
            return key
    return ""


def _protected(q: dict) -> bool:
    return q.get("origin") in KEEP_ORIGINS or str(q.get("priority") or "").lower() == "critical"


def _cited(q: dict) -> bool:
    return bool(str(q.get("quote") or "").strip()) or bool(q.get("source"))


def _score(q: dict) -> tuple:
    topic = topic_of(q)
    return (_RANK.get(str(q.get("priority") or "").lower(), 2), not _cited(q),
            _ORDER.get(topic, len(_ORDER)), str(q.get("question") or "").lower())


def stabilise(questions: list[dict], budget: int = DEFAULT_BUDGET) -> tuple[list[dict], list[dict]]:
    """(kept, held_back). ``held_back`` items are {"question", "reason", ...} like the other dropped lists."""
    held: list[dict[str, Any]] = []
    # 1. one question per topic among the ordinary ones
    rest = [q for q in questions if _protected(q) or not topic_of(q)]
    best: dict[str, list[dict]] = {}
    # the clearest first, so that the order the questions came in changes nothing
    for other in sorted((q for q in questions if not _protected(q) and topic_of(q)), key=_score):
        key = topic_of(other)
        keep = next((k for k in best.get(key, []) if _one_point(key, k, other)), None)
        if keep is None:
            best.setdefault(key, []).append(other)
            continue
        srcs = list(keep.get("source") or [])
        for s in other.get("source") or []:
            if s not in srcs:
                srcs.append(s)
        keep["source"] = srcs
        keep.setdefault("merged", []).append(other.get("question", ""))
        held.append({"question": other.get("question", ""), "reason": f"Merged with another question on the same point ({key.replace('_', ' ')})."})
    pool = rest + [q for kept_ones in best.values() for q in kept_ones]
    # 2. the budget
    must = [q for q in pool if _protected(q)]
    ordinary = sorted((q for q in pool if not _protected(q)), key=_score)
    room = max(FLOOR, budget - len(must))
    for q in ordinary[room:]:
        held.append({"question": q.get("question", ""), "priority": q.get("priority"),
                     "reason": "Held back to keep the list to the questions that matter most: lower priority and not "
                               "required by a contradiction or a Critical gap. Ask it if it matters to your price."})
    keep_ids = {id(q) for q in must} | {id(q) for q in ordinary[:room]}
    kept = [q for q in pool if id(q) in keep_ids]
    return kept, held
