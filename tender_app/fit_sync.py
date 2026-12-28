"""One fit score per tender and company.

The quick fit score (/api/fit-score, shown on results and the pipeline) and the bid check / draft decision (/api/bid-check, the
draft's own advice) were two separate AI judgements, so the same tender could read "38 weak" in one place and "fit 0, No-bid" in
another. The decision is the better-informed one (it rates each buyer criterion and mandatory item, and the draft re-runs it on
the real documents), so its score is the one kept:

  record_decision_score(...)  writes the decision's score into the fit_scores row the quick score reads
  decision_score(...)         the kept score for a tender, or None - a later quick-score refresh must not replace it
"""
from __future__ import annotations

import hashlib
import json
from typing import Any, Callable


def tender_key(source: str, resource_id: str, title: str = "") -> str:
    source, resource_id = str(source or ""), str(resource_id or "")
    return f"{source}:{resource_id}" if resource_id else f"{source}:{str(title or '')[:120]}"


def band_for(score: int) -> str:
    return "strong" if score >= 80 else "possible" if score >= 50 else "weak"


def profile_hash(profile_text: str, meta_json: str) -> str:
    return hashlib.sha1(f"{profile_text or ''}|{meta_json or '{}'}".encode("utf-8")).hexdigest()[:16]


def _profile(cur, username: str, profile_id) -> tuple[str, str, str] | None:
    """(profile id, profile_text, meta_json) of the profile the score belongs to: the one named, else the user's default."""
    row = None
    if str(profile_id or "").strip().isdigit():
        cur.execute("SELECT id, profile_text, meta_json FROM company_profiles WHERE id=%s AND username=%s", (int(profile_id), username))
        row = cur.fetchone()
    if not row:
        cur.execute("SELECT id, profile_text, meta_json FROM company_profiles WHERE username=%s ORDER BY is_default DESC, id DESC LIMIT 1", (username,))
        row = cur.fetchone()
    return (str(row[0]), row[1] or "", row[2] or "{}") if row else None


def record_decision_score(get_conn: Callable[[], Any], username: str, source: str, resource_id: str, title: str,
                          profile_id, decision: dict | None) -> bool:
    """Store the decision's fit score as the tender's score. Returns True when written. Never raises."""
    try:
        if not decision or decision.get("fit_score") is None or not username:
            return False
        score = max(0, min(100, int(round(float(decision["fit_score"])))))
        conn = get_conn()
        try:
            cur = conn.cursor()
            prof = _profile(cur, username, profile_id)
            if not prof:
                return False
            pid, ptext, pmeta = prof
            key = tender_key(source, resource_id, title)
            cur.execute("SELECT reasons_json, score FROM fit_scores WHERE username=%s AND tender_key=%s AND profile_id=%s", (username, key, pid))
            old = cur.fetchone()
            try:
                obj = json.loads(old[0] or "{}") if old else {}
            except Exception:
                obj = {}
            # what the fit check said before, so the page can say why the number changed (72 became 25 without a word, 28 Dec)
            if old and not obj.get("from_decision"):
                same = obj.get("profile_hash") in (None, profile_hash(ptext, pmeta))
                obj["was"] = int(old[1]) if same and old[1] is not None else None
            obj.update({
                "summary": str(decision.get("summary") or obj.get("summary") or ""),
                "gaps": [str(g) for g in (decision.get("capability_gaps") or obj.get("gaps") or [])][:4],
                "reasons": obj.get("reasons") or [str(c.get("criterion")) for c in (decision.get("criteria") or [])
                                                  if c.get("rating") in ("strong", "good", "full", "met")][:4],
                "suggestions": obj.get("suggestions") or [str(g) for g in (decision.get("partner_for") or [])][:4],
                "profile_hash": profile_hash(ptext, pmeta),
                "from_decision": True,
                "verdict": decision.get("verdict") or "",
            })
            cur.execute(
                """INSERT INTO fit_scores (username, tender_key, profile_id, score, band, reasons_json)
                   VALUES (%s,%s,%s,%s,%s,%s)
                   ON CONFLICT (username, tender_key, profile_id)
                   DO UPDATE SET score=EXCLUDED.score, band=EXCLUDED.band,
                                 reasons_json=EXCLUDED.reasons_json, created_at=CURRENT_TIMESTAMP""",
                (username, key, pid, score, band_for(score), json.dumps(obj)))
            conn.commit()
            return True
        finally:
            conn.close()
    except Exception as exc:  # noqa: BLE001 - a score that cannot be stored must never break the feature that produced it
        print(f"[fit_sync] could not store the decision score: {type(exc).__name__}: {exc}", flush=True)
        return False


def score_basis(obj: dict) -> dict:
    """For the page: whether the score is the bid check's, and what the fit check had said before."""
    return {"basis": "bid", "was": obj.get("was")} if obj.get("from_decision") else {}


def decision_score(get_conn: Callable[[], Any], username: str, key: str, profile_id, phash: str) -> int | None:
    """The kept decision score for this tender and profile text, or None."""
    try:
        conn = get_conn()
        try:
            cur = conn.cursor()
            cur.execute("SELECT score, reasons_json FROM fit_scores WHERE username=%s AND tender_key=%s AND profile_id=%s",
                        (username, key, str(profile_id)))
            row = cur.fetchone()
        finally:
            conn.close()
        if not row:
            return None
        obj = json.loads(row[1] or "{}")
        if obj.get("from_decision") and obj.get("profile_hash") in (None, phash):
            return int(row[0])
    except Exception:  # noqa: BLE001
        pass
    return None
