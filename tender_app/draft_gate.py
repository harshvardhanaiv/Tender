"""Ask before drafting a bid that is almost certainly not worth the credits.

A full draft costs credits and four AI stages. When the tender's deadline has passed, or the free bid check the user already saw
says "No-bid", the draft route answers 409 with the reason and nothing is charged. The client asks the user and, on "Draft
anyway", sends the same request again with confirm_draft=true.

  closed_reason(tender, today)     -> text or ""    deadline passed (a later date published on the buyer's portal wins)
  no_bid_reason(fit_check)         -> text or ""    the user's own bid check said No-bid
  draft_gate                       -> decorator for the route, placed ABOVE the credit decorator
"""
from __future__ import annotations

import re
from datetime import date, datetime
from functools import wraps

_FORMATS = ("%d/%m/%Y", "%Y-%m-%d", "%d-%m-%Y", "%d %b %Y", "%d %B %Y", "%B %d, %Y")


def parse_day(text) -> date | None:
    s = str(text or "").strip()
    if not s:
        return None
    for fmt in _FORMATS:
        try:
            return datetime.strptime(s[:10] if "%d/" in fmt or "-" in fmt else s, fmt).date()
        except ValueError:
            continue
    m = re.match(r"(\d{1,2})/(\d{1,2})/(\d{4})", s)
    if m:
        try:
            return date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
        except ValueError:
            return None
    return None


def effective_deadline(tender: dict) -> date | None:
    stored = parse_day((tender or {}).get("submission_deadline"))
    nd = (tender or {}).get("newer_deadline_elsewhere")
    newer = parse_day(nd.get("date")) if isinstance(nd, dict) else None
    if newer and (not stored or newer > stored):
        return newer
    return stored


def closed_reason(tender: dict, today: date | None = None) -> str:
    d = effective_deadline(tender)
    today = today or date.today()
    if d and d < today:
        return (f"The submission deadline ({d.strftime('%d/%m/%Y')}) has passed. Check the buyer's notice in case it was "
                "extended before you spend credits on a draft.")
    return ""


def no_bid_reason(fit_check) -> str:
    if isinstance(fit_check, dict) and str(fit_check.get("verdict") or "").strip().lower() == "no-bid":
        fs = fit_check.get("fit_score")
        return "Your bid check says No-bid" + (f" (fit {fs}/100)." if fs is not None else ".")
    return ""


def gate_message(body: dict, today: date | None = None) -> str:
    if not isinstance(body, dict) or body.get("confirm_draft"):
        return ""
    reasons = [r for r in (closed_reason(body.get("tender") or {}, today), no_bid_reason(body.get("fit_check"))) if r]
    return " ".join(reasons)


def draft_gate(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        from flask import jsonify, request
        msg = gate_message(request.get_json(silent=True) or {})
        if msg:
            return jsonify({"ok": False, "gate": "confirm", "message": msg}), 409
        return fn(*args, **kwargs)
    return wrapper
