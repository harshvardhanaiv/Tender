"""Bid / no-bid advice and passed-stage warnings (Civenta fix plan M16, R9, G6, R10).

Before drafting, a professional bid writer tells the client whether to bid at all. This module:
- finds procurement stages whose date has passed (clarification deadline, expression-of-interest window, sample
  deadline, site visit) so the bid neither asks late questions nor ignores a closed gate (G6, R10);
- asks the model for a candid verdict (Bid / Bid with partner / No-bid) judged only from the company's own data,
  scores fit from the per-criterion ratings, and keeps the verdict consistent with the evidence (M16);
- turns the capability gaps into writer instructions, so a gap is stated plainly instead of being filled with an
  unrelated product (R9).
"""
from __future__ import annotations

import datetime as _dt
import json
import re
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable

from tender_app.bid_writer import _as_pct
from tender_app.llm_json import parse_llm_json_checked

# ---------------------------------------------------------------------------
# Dates
# ---------------------------------------------------------------------------

_MONTHS = {m: i + 1 for i, m in enumerate(("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"))}
_DATE_NUM = re.compile(r"\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b")
_DATE_TXT = re.compile(r"\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})\b")
_DATE_ISO = re.compile(r"\b(\d{4})-(\d{2})-(\d{2})\b")


def _trim_sentences(text: str, limit: int) -> str:
    """Shorten to at most `limit` characters at a sentence end, never mid-sentence (and drop a dangling "(e.g.")."""
    t = (text or "").strip()
    if len(t) <= limit:
        return t
    cut = t[:limit]
    ends = [m.end() for m in re.finditer(r"[.!?](?=\s|$)", cut)]
    if ends and ends[-1] > limit * 0.4:
        return cut[:ends[-1]].strip()
    return cut.rsplit(" ", 1)[0].rstrip(" ,;:(") + "..."


def last_date(text: Any) -> _dt.date | None:
    """The latest date written in a string ("01/11/26 - 04/11/26" -> 4 Nov 2026), or None. UK day-first."""
    s = str(text or "")
    found = []
    for d, m, y in _DATE_NUM.findall(s):
        found.append((int(y) + (2000 if len(y) == 2 else 0), int(m), int(d)))
    for d, mon, y in _DATE_TXT.findall(s):
        if mon[:3].lower() in _MONTHS:
            found.append((int(y), _MONTHS[mon[:3].lower()], int(d)))
    for y, m, d in _DATE_ISO.findall(s):
        found.append((int(y), int(m), int(d)))
    dates = []
    for y, m, d in found:
        try:
            dates.append(_dt.date(y, m, d))
        except ValueError:
            continue
    return max(dates) if dates else None


# ---------------------------------------------------------------------------
# G6 / R10: stages that have already passed
# ---------------------------------------------------------------------------

_STAGE_KINDS = (
    ("clarification", r"clarif|question(?:s)? (?:deadline|cut)|q\s*&\s*a"),
    ("eoi", r"expression(?:s)? of interest|\beoi\b|register(?:ing|ed)? interest|opt[- ]in"),
    ("sample", r"\bsamples?\b"),
    ("site_visit", r"site visit|viewing|walk[- ]?round|open day|inspection"),
    ("briefing", r"briefing|bidder(?:s)? (?:day|event)|engagement event|webinar|supplier day"),
    ("selection", r"selection questionnaire|\bsq\b|\bpqq\b|pre-qualification"),
)
_SUBMISSION = re.compile(r"submission|tender deadline|return date|closing date|tender return", re.I)
# Dates that no longer apply, or that record something the buyer did.
_NOT_A_STAGE = re.compile(r"supersed|original|previous|replaced|extended|amended|\bissued\b|\bpublished\b|released|"
                          r"\bupdated?\b|\blog\b|notice", re.I)


def _detail(kind: str, event: str, day: str) -> str:
    if kind == "clarification":
        return f"The clarification deadline ({day}) has passed: new questions to the buyer will not be answered."
    if kind == "eoi":
        return (f"The expression-of-interest window closed on {day}. If you did not express interest by then, "
                f"check with the buyer that you can still bid.")
    if kind == "sample":
        return f"The sample deadline ({day}) has passed. Check whether samples were required from you."
    if kind in ("site_visit", "briefing"):
        return f"{event} took place on {day}. If attendance was mandatory and you did not attend, check you can still bid."
    if kind == "selection":
        return f"{event} closed on {day}. Check you passed this stage before writing the tender response."
    return f"{event} ({day}) has passed."


def stage_warnings(stage1: dict | None, today: _dt.date | None = None) -> list[dict]:
    """Bidder actions whose date has passed, each {"kind", "event", "date" (DD/MM/YYYY), "detail"}.
    The submission deadline itself is handled separately (tender_closed); award and contract dates are ignored
    unless the dissection marks them as something the bidder had to do."""
    today = today or _dt.date.today()
    s1 = stage1 or {}
    out: list[dict] = []
    seen: set = set()

    def add(kind: str, event: str, when: _dt.date | None) -> None:
        if when is None or when >= today or (kind, when) in seen:
            return
        seen.add((kind, when))
        day = when.strftime("%d/%m/%Y")
        out.append({"kind": kind, "event": event, "date": day, "detail": _detail(kind, event, day)})

    cd = s1.get("clarification_deadline")
    add("clarification", "Clarification deadline", last_date(cd.get("date") if isinstance(cd, dict) else cd))

    # When the notice is itself the expression-of-interest stage, its EOI date is the submission deadline.
    eoi_notice = bool(re.search(r"expression of interest|market engagement", str(s1.get("notice_type") or ""), re.I))
    for item in s1.get("key_dates") or []:
        if not isinstance(item, dict):
            continue
        event = str(item.get("event") or "").strip()
        if not event or _SUBMISSION.search(event) or _NOT_A_STAGE.search(event):
            continue
        action = item.get("bidder_action")
        if action is False or str(action).strip().lower() == "false":
            continue  # "Clarification log issued", "Notice published": the buyer's step, not the bidder's
        kind = next((k for k, pat in _STAGE_KINDS if re.search(pat, event, re.I)), "other")
        if (kind == "other" and not action) or (kind == "eoi" and eoi_notice):
            continue
        add(kind, event, last_date(item.get("date")))
    return out


def clarification_window_closed(warnings: list[dict]) -> bool:
    return any(w["kind"] == "clarification" for w in warnings)


def stage_note(warnings: list[dict]) -> str:
    """For the writers: do not ask the buyer late questions, do not claim a passed stage was done."""
    if not warnings:
        return ""
    lines = ["STAGES ALREADY PASSED (do not ask the buyer questions, and do not say the bidder took part in any of "
             "these unless the company data says so):"]
    lines += [f"- {w['event']}: {w['date']}" for w in warnings]
    return "\n".join(lines) + "\n"


# ---------------------------------------------------------------------------
# M16: bid / no-bid
# ---------------------------------------------------------------------------

VERDICTS = ("Bid", "Bid with partner", "No-bid")
_RATING = {"strong": 1.0, "partial": 0.5, "none": 0.0}
_BRIEF_KEYS = ("tender_title", "contracting_authority", "notice_type", "contract_value", "scope_of_work",
               "evaluation_criteria", "mandatory_requirements", "certificates_required", "insurance_requirements",
               "financial_requirements", "references_required", "special_conditions")


def decision_prompt(stage1: dict | None, *, company: str, company_data: str, company_context: str,
                    answer_bank: str, warnings: list[dict], closed: bool) -> str:
    s1 = stage1 or {}
    brief = {k: s1.get(k) for k in _BRIEF_KEYS if s1.get(k)}
    passed = "\n".join(f"- {w['detail']}" for w in warnings) or "- none"
    return f"""Decide whether {company} should bid for this tender, as an experienced bid manager would advise a
client before any writing starts. Be candid: telling a company not to bid for work it cannot deliver is the most
valuable advice you can give.

TENDER (from the buyer's documents):
{json.dumps(brief, indent=1, default=str)[:14000]}

STAGES ALREADY PASSED:
{passed}
{"THE SUBMISSION DEADLINE HAS PASSED." if closed else ""}

COMPANY DATA (structured profile):
{(company_data or 'None')[:6000]}

COMPANY DOCUMENTS (extracts):
{(company_context or 'None')[:6000]}

ANSWER BANK (relevant entries):
{(answer_bank or 'None')[:5000]}

Rules:
- Judge capability only from the company data, documents and answer bank above. Products or services from a
  different line of work are not evidence (a data or software platform is not print equipment, care staff,
  building maintenance or catering).
- criteria: each scored criterion or question once, at the most detailed level the buyer gives, with its weight.
  Do not also list totals or parent groups (if Q1-Q6 carry the quality marks, do not add "Quality 70%").
  When the buyer names no real criteria (none, only a heading such as "Award criteria", "Quality" or "Price", or "see the
  procurement documents"), list instead the 4 to 6 main pieces of work or abilities the tender asks for, in the order the
  tender gives them, each a few words long, with weight null. Small parts of a job (edge protection, making good, a
  guarantee, dates) belong to the main piece they are part of: do not list them on their own.
- mandatory: pass/fail requirements about the bidder (eligibility, registrations, accreditations, insurance,
  financial thresholds). Documents the bidder has to complete are not requirements here.
- rating, decided for each criterion on its own from the data, the same way every time: "strong" = the data states that the
  company does this work or sells this product or service; "partial" = the data states something close to it (the same skill
  with another system, material, setting or kind of client; a part of it; or a policy only), so connecting to finance systems
  is "partial" for connecting to till systems; "none" = the data states no such skill. "Works in many sectors" is not evidence
  of anything. Say in
  "evidence" what supports it, in a few words without quotation marks.
- mandatory status: "met" only with evidence in the data; "not evidenced" when the data is silent; "not met" when
  the data shows the company cannot meet it (wrong line of work, below a threshold).
- Distance: where the company's base and the buyer's sites are both stated and the distance is over about 30 miles or
  an hour, add a capability gap naming both places, the approximate distance and what it does to response times,
  call-out cover and travel costs. Do not stay silent about it.
- capability_gaps: the specific things the tender needs that the company does not evidence, in plain words
  (e.g. "owns no print production equipment"). They will be written into the bid as gaps, never invented.

Return ONLY valid JSON with no markdown fences:
{{"criteria": [{{"criterion": "the buyer's criterion name", "weight": "number or null", "rating": "strong | partial | none", "evidence": "what in the company data supports it, or 'none found'"}}],
  "mandatory": [{{"requirement": "short wording", "status": "met | not evidenced | not met", "note": "short"}}],
  "capability_gaps": ["each gap in plain words"],
  "partner_for": ["work a partner or subcontractor would have to cover, if bidding with a partner is the way in"],
  "summary": "2-3 plain sentences: what the company can show for this work and what it cannot. Do not say whether to bid: that is worked out from the ratings"}}"""


def _weight(v: Any) -> float | None:
    p = _as_pct(v)
    return p if p is not None and p > 0 else None


# A heading, not something a company can be rated on: "Award criteria" alone scored 0 or 50 by chance (28 Dec)
_HEADING = re.compile(r"\W*(?:the )?(?:(?:award|evaluation|selection|scoring|quality|technical|tender) )*(?:criteri(?:a|on)|quality|technical)\W*", re.I)


def verdict_for(fit: int | None, unmet: int, has_partner_route: bool, core_gap: bool = False, proven: bool = False) -> str:
    """The advice, always the same for the same evidence (the scoring view explains these limits to the user):
    65 or more = bid, 35 to 64 = bid with a partner, under 35 = do not bid. From 45 it is a bid when the company proves a main
    part of the work and no main part is without evidence: a partner would have nothing to do (a school roofer on a school
    roof). A pass/fail requirement not met, or a main part with no evidence, is never a plain bid."""
    if fit is None:
        return "No-bid" if unmet else "Bid with partner"
    if fit < 35 or (unmet and not has_partner_route):
        return "No-bid"
    return "Bid" if (fit >= 65 or (fit >= 45 and proven)) and not unmet and not core_gap else "Bid with partner"


_PRICE_WORDS = {"price", "prices", "pricing", "cost", "costs", "commercial", "fee", "fees"}
_PRICE_FILLER = {"the", "and", "of", "or", "total", "tender", "tendered", "overall", "lowest", "score", "evaluation", "submission",
                 "offer", "schedule", "criteria", "criterion", "proposal", "envelope", "whole", "life"}


def is_price(name: str) -> bool:
    """"Price", "Commercial submission", "Total cost": marked on the figure, not on what the company can show."""
    words = set(re.findall(r"[a-z]+", str(name or "").lower()))
    return bool(words & _PRICE_WORDS) and words <= _PRICE_WORDS | _PRICE_FILLER


def core_gaps(crit: list[dict]) -> list[str]:
    """The criteria worth a fifth of the marks or more (price aside) that nothing in the company data supports."""
    total = sum(c["weight"] or 0 for c in crit)
    return [c["criterion"] for c in crit if c["rating"] == "none" and not is_price(c["criterion"])
            and ((c["weight"] or 0) / total if total else 1 / len(crit)) >= 0.2]


def normalise_decision(raw: Any, warnings: list[dict], closed: bool) -> dict | None:
    """Clean the model's answer, score fit from the criteria ratings (weighted when weights are given) and work the
    verdict out from that score and the pass/fail requirements. A verdict the model gives itself is not used: the same
    score came back as "No-bid" and as "Bid with partner" (28 Dec)."""
    if not isinstance(raw, dict):
        return None
    crit = []
    for c in raw.get("criteria") or []:
        if not isinstance(c, dict) or not str(c.get("criterion") or "").strip():
            continue
        rating = str(c.get("rating") or "").strip().lower()
        crit.append({"criterion": str(c["criterion"]).strip()[:160], "weight": _weight(c.get("weight")),
                     "rating": rating if rating in _RATING else "none",
                     "evidence": str(c.get("evidence") or "").strip()[:300]})
    for c in crit:
        if is_price(c["criterion"]):   # neither for nor against: read as "strong" one time and "none" the next
            c["rating"], c["evidence"] = "partial", "Marked on the price you give, not on your company's evidence"
    named = [c for c in crit if not _HEADING.fullmatch(c["criterion"])]
    crit = named or crit
    mand = []
    for m in raw.get("mandatory") or []:
        if not isinstance(m, dict) or not str(m.get("requirement") or "").strip():
            continue
        st = str(m.get("status") or "").strip().lower()
        mand.append({"requirement": str(m["requirement"]).strip()[:200],
                     "status": st if st in ("met", "not evidenced", "not met") else "not evidenced",
                     "note": str(m.get("note") or "").strip()[:200]})
    gaps = [str(g).strip()[:200] for g in (raw.get("capability_gaps") or []) if str(g).strip()][:12]
    partner = [str(g).strip()[:200] for g in (raw.get("partner_for") or []) if str(g).strip()][:8]

    fit = None
    if crit:
        total = sum(c["weight"] or 0 for c in crit)
        if total > 0:
            fit = round(100 * sum(_RATING[c["rating"]] * (c["weight"] or 0) for c in crit) / total)
        else:
            fit = round(100 * sum(_RATING[c["rating"]] for c in crit) / len(crit))

    if fit is None and not mand and not gaps:
        return None   # nothing was judged: no advice rather than a guess
    unmet = [m for m in mand if m["status"] == "not met"]
    total = sum(c["weight"] or 0 for c in crit)
    core = core_gaps(crit)
    strong_share = sum(((c["weight"] or 0) / total if total else 1 / len(crit)) for c in crit if c["rating"] == "strong")
    args = {"has_partner_route": bool(partner), "proven": strong_share >= 0.25}
    verdict = verdict_for(fit, len(unmet), core_gap=bool(core), **args)
    reasons = []   # said only where the score alone would have given better advice
    if verdict != verdict_for(fit, 0, core_gap=bool(core), **args):
        reasons.append(f"{len(unmet)} mandatory requirement(s) not met")
    if core and verdict != "No-bid" and verdict != verdict_for(fit, len(unmet), **args):
        reasons.append("nothing in your company data shows " + "; ".join(core))
    return {
        "verdict": verdict,
        "fit_score": fit,
        "summary": _trim_sentences(str(raw.get("summary") or ""), 1100),
        "adjusted_because": reasons,
        "criteria": crit[:20],
        "mandatory": mand[:20],
        "capability_gaps": gaps,
        "partner_for": partner,
        "stage_blockers": [w["detail"] for w in warnings if w["kind"] in ("eoi", "selection", "site_visit", "briefing")],
        "tender_closed": bool(closed),
    }


READINGS = 3


def assess_bid(call: Callable[[str, str, int], str], prompt: str, warnings: list[dict], closed: bool) -> dict | None:
    """The normalised decision, or None if every reading fails (drafting carries on without it).

    Asked three times at once, and the reading with the middle score is used: one borderline rating read differently
    must not change the advice (28 Dec: the same tender and company gave 0, 50, 0 and 50)."""
    def read(_: int) -> dict | None:
        try:
            value, cut = parse_llm_json_checked(
                call("You are a candid UK public-sector bid manager. Return ONLY valid JSON.", prompt, 3500))
        except Exception:  # noqa: BLE001 - advice is optional; never block the draft on it
            return None
        # A reply that broke off after its first line ("Price: strong") is not advice: it scored 100
        return None if cut else normalise_decision(value, warnings, closed)

    with ThreadPoolExecutor(READINGS) as pool:
        got = [d for d in pool.map(read, range(READINGS)) if d]
    if not got:
        return None
    # the lower middle of two; readings without a score only when there is nothing else
    scored = sorted((d for d in got if d["fit_score"] is not None), key=lambda d: (d["fit_score"], -VERDICTS.index(d["verdict"])))
    return scored[(len(scored) - 1) // 2] if scored else got[0]


def same_notice(judged: str, now: str) -> bool:
    """Whether a notice still says what was judged. A search row holds a shortened copy of the text the details page has, so
    the start of the other counts as the same; text added after a finished sentence is the buyer's change."""
    def words(s: str) -> str:
        s = re.sub(r"<[^>]+>|&[a-z#0-9]+;", " ", str(s or ""))
        return " ".join(re.findall(r"\w+", s.lower()))
    a, b = words(judged), words(now)
    if a == b or a.startswith(b):
        return True
    cut_short = not re.search(r"[.!?:;)]\s*$", re.sub(r"<[^>]+>", " ", str(judged or ""))) or str(judged).rstrip().endswith("...")
    return cut_short and b.startswith(a)


def kept_reading(readings: list[dict], now: str) -> dict | None:
    """The newest kept advice that was given on this wording of the notice."""
    return next((r for r in reversed(readings) if same_notice(r.get("text", ""), now)), None)


def capability_note(decision: dict | None) -> str:
    """Writer instructions from the decision: what the company cannot evidence is never claimed and never confessed to the
    buyer; it becomes a marker for the bidder to fill in (R9, and UX test 28 Dec: five answers told the buyer what the
    company lacks). The gaps themselves are listed in the internal writer's note."""
    if not decision:
        return ""
    lines = []
    shown = [c for c in decision.get("criteria") or [] if isinstance(c, dict) and c.get("rating") in ("strong", "partial")
             and str(c.get("evidence") or "").strip() and not re.match(r"none\b", str(c["evidence"]).strip(), re.I)]
    if shown:
        # Live AI run, 28 Dec: an analytics bid never named the company's own analytics product, only "we will build"
        lines.append("WHAT THE COMPANY CAN SHOW (internal ratings; do not quote them):")
        lines += [f"- {c.get('criterion')}: {c['evidence']}" for c in shown[:8]]
        lines.append("Build the answers on this evidence, with the bidder's own product or service by name (rule 20).")
    if decision.get("capability_gaps"):
        lines.append("CAPABILITY GAPS (the company data does not evidence these):")
        lines += [f"- {g}" for g in decision["capability_gaps"]]
        lines.append("This list is for you, not for the buyer. Where a question asks about one of these, never claim the "
                     "bidder has it, and never write that the bidder lacks it, does not currently hold it or cannot "
                     "evidence it. Write what is true and relevant, then either how it will be covered (a partner or "
                     "subcontractor, written as [CONFIRM: partner or subcontractor name and role]) or "
                     "[NEEDS INPUT: <the exact evidence the bidder must add>]. If the buyer asks a direct yes/no question "
                     "about it, answer only with [CONFIRM: <the statement the bidder must check>]. Never offer an "
                     "unrelated product or service of the bidder as if it met the requirement, and do not mention unrelated "
                     "products at all: the buyer reads this, so no sentences like 'we will not present our software'. "
                     "Mark each gap once, in the answer it belongs to, not in every answer.")
    if decision.get("partner_for"):
        lines.append("WORK A PARTNER WOULD COVER: " + "; ".join(decision["partner_for"]))
    return "\n".join(lines) + ("\n" if lines else "")


def decision_issues(decision: dict | None, warnings: list[dict]) -> list[dict]:
    """Export-check items: a No-bid verdict, and each stage that has passed (R10)."""
    issues = []
    if decision and decision.get("verdict") == "No-bid":
        issues.append({"check": "bid_decision", "severity": "P1", "section": "Whole bid",
                       "detail": "The advice is not to bid. " + (decision.get("summary") or
                                 "The company data does not evidence the capability this tender needs.")})
    for w in warnings:
        issues.append({"check": "stage_passed", "severity": "P2" if w["kind"] == "clarification" else "P1",
                       "section": "Whole bid", "detail": w["detail"]})
    return issues
