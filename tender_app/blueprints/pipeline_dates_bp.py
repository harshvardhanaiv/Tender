"""GET /api/pipeline/key-dates: the last day for questions and site visits of the tenders a user is watching or bidding for.

The Pipeline's "Needs attention" list (28 Dec, S3) already knows each submission deadline and team task. These two dates are
only known where TenderFlow has read them: from the notice page when the tender's details were opened (deep_saved, "crawl"),
or from the documents when a bid was generated (analyses, "proposal"). A tender that was only tracked has none, and none is
guessed.
"""
from __future__ import annotations

import json
import re
from datetime import date, timedelta

from flask import Blueprint, jsonify, session

pipeline_dates_bp = Blueprint("pipeline_dates", __name__)
_get_connection = None

_MONTHS = {m: i + 1 for i, m in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split())}
_VISIT = re.compile(r"\b(site|open)[\s-]*(visit|day)s?\b|\bsite inspection\b", re.I)
_QUESTIONS = re.compile(r"clarif|quer(y|ies)|question", re.I)
_ANSWERS = re.compile(r"\b(respon|answer|repl|publish|issue)", re.I)   # the buyer's own date for answering is not the bidder's


def init_pipeline_dates_blueprint(get_connection_fn):
    global _get_connection
    _get_connection = get_connection_fn
    return pipeline_dates_bp


def read_date(text) -> date | None:
    """The first full date in the text: 2027-01-15, 15/01/2027 or 15 January 2027. A date with no year is not guessed."""
    s = str(text or "")
    tries = (
        (r"\b(\d{4})-(\d{2})-(\d{2})", lambda m: (int(m[1]), int(m[2]), int(m[3]))),
        (r"\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b", lambda m: (int(m[3]), int(m[2]), int(m[1]))),
        (r"\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([A-Za-z]{3})[a-z]*\.?,?\s+(\d{4})\b",
         lambda m: (int(m[3]), _MONTHS.get(m[2].lower(), 0), int(m[1]))),
    )
    for pattern, parts in tries:
        m = re.search(pattern, s)
        if m:
            try:
                return date(*parts(m))
            except ValueError:
                continue
    return None


def _obj(text) -> dict:
    try:
        v = json.loads(text) if isinstance(text, str) else text
    except ValueError:
        return {}
    return v if isinstance(v, dict) else {}


def dates_from_crawl(payload) -> list[tuple[str, date]]:
    out = []
    for d in _obj(payload).get("deadlines") or []:
        if isinstance(d, dict) and d.get("kind") == "clarification":
            when = read_date(d.get("iso")) or read_date(d.get("date"))
            if when:
                out.append(("clarification", when))
    return out


def dates_from_proposal(analysis) -> list[tuple[str, date]]:
    p = _obj(analysis)
    dis = _obj(p.get("dissection"))
    out = []
    clar = dis.get("clarification_deadline")
    when = read_date(clar.get("date") if isinstance(clar, dict) else clar)
    if when:
        out.append(("clarification", when))
    for k in dis.get("key_dates") or []:
        if not isinstance(k, dict):
            continue
        event, when = str(k.get("event") or ""), read_date(k.get("date"))
        if not when:
            continue
        if _VISIT.search(event):
            out.append(("site_visit", when))
        elif not clar and _QUESTIONS.search(event) and not _ANSWERS.search(event):
            out.append(("clarification", when))
    return out


def key_dates(cur, username: str, today: date, days: int = 14) -> list[dict]:
    """[{tender_key, kind, iso}] for the next `days` days, nearest first; one row per tender, kind and day."""
    cur.execute("SELECT tender_key FROM pipeline WHERE username = %s AND COALESCE(stage, 'watching') IN ('watching', 'bidding')", (username,))
    by_full = {}   # a key saved without its portal is an eTenders one, as in the page
    for (k,) in cur.fetchall():
        by_full[k if ":" in k else f"etenders_ie:{k}"] = k
    if not by_full:
        return []
    keys = list(by_full)
    found = set()
    cur.execute("SELECT tender_key, payload FROM deep_saved WHERE username = '' AND kind = 'crawl' AND tender_key = ANY(%s)", (keys,))
    for k, payload in cur.fetchall():
        found.update((by_full[k], kind, d) for kind, d in dates_from_crawl(payload))
    cur.execute("SELECT DISTINCT ON (source, resource_id) source || ':' || resource_id, analysis_json FROM analyses "
                "WHERE username = %s AND type = 'proposal' AND source || ':' || resource_id = ANY(%s) "
                "ORDER BY source, resource_id, created_at DESC, id DESC", (username, keys))
    for k, analysis in cur.fetchall():
        found.update((by_full[k], kind, d) for kind, d in dates_from_proposal(analysis))
    last = today + timedelta(days=days)
    rows = sorted((d, kind, k) for k, kind, d in found if today <= d <= last)
    return [{"tender_key": k, "kind": kind, "iso": d.isoformat()} for d, kind, k in rows]


@pipeline_dates_bp.get("/api/pipeline/key-dates")
def api_pipeline_key_dates():
    if not session.get("logged_in"):
        return jsonify({"error": "Unauthorized"}), 401
    conn = _get_connection()
    try:
        cur = conn.cursor()
        return jsonify({"ok": True, "dates": key_dates(cur, session.get("username", ""), date.today())})
    finally:
        conn.close()
