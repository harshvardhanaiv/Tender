"""GET /api/fit-scores: the AI fit scores this account already paid for, so every device shows the same number.

The page kept them in the browser only (28 Dec, S1), so a phone showed the rough keyword match for a tender that had an AI
score on the laptop. They were always stored in fit_scores; this reads them back. Nothing is scored or charged here.
"""
from __future__ import annotations

import json

from flask import Blueprint, jsonify, session

from tender_app import fit_sync

fit_scores_bp = Blueprint("fit_scores", __name__)
_get_connection = None
MAX_SCORES = 300   # the page keeps as many (AI_FIT_MAX in 14-fit-score.js)


def init_fit_scores_blueprint(get_connection_fn):
    global _get_connection
    _get_connection = get_connection_fn
    return fit_scores_bp


def saved_scores(cur, username: str) -> list[dict]:
    """The newest scores of the user's own companies. One made from an older profile text is only named ("stale"), so the
    page can drop its copy: the server would not serve that score either."""
    cur.execute("SELECT id, profile_text, meta_json FROM company_profiles WHERE username = %s", (username,))
    now = {str(i): fit_sync.profile_hash(text or "", meta or "{}") for i, text, meta in cur.fetchall()}
    if not now:
        return []
    cur.execute("SELECT tender_key, profile_id, score, reasons_json, EXTRACT(EPOCH FROM created_at) FROM fit_scores "
                "WHERE username = %s AND profile_id = ANY(%s) ORDER BY created_at DESC LIMIT %s", (username, list(now), MAX_SCORES))
    out = []
    for key, pid, score, reasons_json, at in cur.fetchall():
        try:
            obj = json.loads(reasons_json or "{}")
        except ValueError:
            obj = {}
        obj = obj if isinstance(obj, dict) else {}
        row = {"key": key, "profile_id": pid, "at": int(float(at or 0) * 1000)}
        if obj.get("profile_hash") not in (None, now[pid]):
            out.append({**row, "stale": True})
            continue
        out.append({**row, "score": score, "band": fit_sync.band_for(score), "summary": str(obj.get("summary") or ""),
                    **fit_sync.score_basis(obj),
                    **{k: [str(x) for x in obj.get(k) or []][:4] for k in ("reasons", "gaps", "suggestions")}})
    return out


@fit_scores_bp.get("/api/fit-scores")
def api_fit_scores():
    if not session.get("logged_in"):
        return jsonify({"error": "Unauthorized"}), 401
    conn = _get_connection()
    try:
        return jsonify({"ok": True, "scores": saved_scores(conn.cursor(), session.get("username", ""))})
    finally:
        conn.close()
