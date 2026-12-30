"""Bid plan tracker: ticks, notes and section edits on a bid's internal plan, and people the bidder delegates parts to.

One row per (owner, tender) holds the last plan built and the tracker state:
    {"items": {item_id: {"done": bool, "by": str, "at": iso, "note": str, "note_by": str}},
     "sections": {section_key: [line, ...]}}            # a section the user rewrote
Item ids are made in the browser (web/bid-plan-tracker.js): the section key and a hash of the item's text.

A delegate gets a private link (a random token). The link opens plan.html without signing in, so someone outside the
account (a colleague, a subcontractor) can help. "contribute" lets them tick and add notes; "edit" also lets them rewrite
sections. The owner can remove the link at any time, and it stops working after LINK_DAYS.
"""
from __future__ import annotations

import json
import re
import secrets
from datetime import datetime, timedelta
from typing import Any, Optional

ROLES = ("contribute", "edit")
LINK_DAYS = 60
MAX_NOTE = 2000
MAX_LINE = 600
MAX_LINES = 200
MAX_ITEMS_STATE = 2000
NOTIFY_GAP_MIN = 10          # the owner gets at most one "they updated the plan" email per delegate in this many minutes
_ID_RE = re.compile(r"^[a-z_]{2,20}:[a-z0-9]{1,14}(?:-\d{1,3})?$|^section:[a-z_]{2,20}$")
_KEY_RE = re.compile(r"^[a-z_]{2,20}$")
_EMAIL_RE = re.compile(r"^[^@\s<>\"']{1,64}@[^@\s<>\"']{1,190}\.[a-z]{2,24}$", re.I)


def now_iso() -> str:
    return datetime.utcnow().replace(microsecond=0).isoformat() + "Z"


def clean_role(raw: Any) -> str:
    r = str(raw or "").strip().lower()
    return r if r in ROLES else "contribute"


def clean_email(raw: Any) -> str:
    e = str(raw or "").strip()
    return e if _EMAIL_RE.match(e) else ""


def clean_name(raw: Any) -> str:
    return re.sub(r"\s+", " ", str(raw or "")).strip()[:80]


def valid_item_id(raw: Any) -> bool:
    return bool(_ID_RE.match(str(raw or "")))


def valid_section(raw: Any) -> bool:
    return bool(_KEY_RE.match(str(raw or "")))


def clean_items(raw: Any) -> list[str]:
    out = []
    for x in raw if isinstance(raw, list) else []:
        x = str(x or "")
        if valid_item_id(x) and x not in out:
            out.append(x)
    return out[:200]


def load_state(raw: Any) -> dict:
    try:
        st = json.loads(raw) if isinstance(raw, str) and raw else (raw if isinstance(raw, dict) else {})
    except ValueError:
        st = {}
    if not isinstance(st, dict):
        st = {}
    st.setdefault("items", {})
    st.setdefault("sections", {})
    if not isinstance(st["items"], dict):
        st["items"] = {}
    if not isinstance(st["sections"], dict):
        st["sections"] = {}
    return st


def apply_item(state: dict, item_id: str, patch: dict, by: str) -> Optional[str]:
    """Tick/untick and/or set the note of one item. Returns an error message, or None when applied."""
    if not valid_item_id(item_id) or item_id.startswith("section:"):
        return "Unknown item."
    items = state.setdefault("items", {})
    if item_id not in items and len(items) >= MAX_ITEMS_STATE:
        return "This plan has too many tracked items."
    it = dict(items.get(item_id) or {})
    changed = False
    if "done" in patch:
        it["done"] = bool(patch.get("done"))
        it["by"], it["at"] = (by, now_iso()) if it["done"] else ("", "")
        changed = True
    if "note" in patch:
        note = str(patch.get("note") or "").strip()[:MAX_NOTE]
        it["note"] = note
        it["note_by"] = by if note else ""
        changed = True
    if not changed:
        return "Nothing to change."
    if not it.get("done") and not it.get("note"):
        items.pop(item_id, None)
    else:
        items[item_id] = it
    return None


def apply_section(state: dict, key: str, lines: Any) -> Optional[str]:
    """Replace a section with the user's lines, or (lines None) go back to the plan's own text."""
    if not valid_section(key):
        return "Unknown section."
    secs = state.setdefault("sections", {})
    if lines is None:
        secs.pop(key, None)
        return None
    if not isinstance(lines, list):
        return "Send the section as a list of lines."
    clean = [re.sub(r"\s+", " ", str(l or "")).strip()[:MAX_LINE] for l in lines]
    secs[key] = [l for l in clean if l][:MAX_LINES]
    return None


def new_token() -> str:
    return secrets.token_urlsafe(24)


def expired(created_at: Any) -> bool:
    if not isinstance(created_at, datetime):
        return False
    return datetime.utcnow() - created_at.replace(tzinfo=None) > timedelta(days=LINK_DAYS)


def ensure_schema(cur: Any) -> None:
    from tender_app.db import schema_cursor
    cur = schema_cursor(cur)
    cur.execute(
        """CREATE TABLE IF NOT EXISTS bid_plan_tracker (
               owner TEXT NOT NULL,
               tender_key TEXT NOT NULL,
               title TEXT,
               plan_json TEXT,
               state_json TEXT NOT NULL DEFAULT '{}',
               updated_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'),
               PRIMARY KEY (owner, tender_key))"""
    )
    cur.execute(
        """CREATE TABLE IF NOT EXISTS bid_plan_delegates (
               token TEXT PRIMARY KEY,
               owner TEXT NOT NULL,
               tender_key TEXT NOT NULL,
               email TEXT NOT NULL,
               name TEXT,
               role TEXT NOT NULL DEFAULT 'contribute',
               items_json TEXT NOT NULL DEFAULT '[]',
               labels_json TEXT NOT NULL DEFAULT '[]',
               pending_json TEXT NOT NULL DEFAULT '[]',
               message TEXT,
               notify_owner BOOLEAN NOT NULL DEFAULT TRUE,
               created_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'),
               last_seen TIMESTAMP,
               last_notified TIMESTAMP,
               revoked BOOLEAN NOT NULL DEFAULT FALSE)"""
    )
    cur.execute("CREATE INDEX IF NOT EXISTS bid_plan_delegates_bid ON bid_plan_delegates (owner, tender_key)")


def delegate_email(owner: str, name: str, title: str, link: str, role: str, item_labels: list[str], message: str,
                   reminder: bool = False) -> tuple[str, str, str]:
    """(subject, html, plain) for the email that sends a delegate their link."""
    from html import escape
    who = escape(owner)
    can = "tick items, add notes and change the text of the plan" if role == "edit" else "tick items and add notes"
    subject = ("Reminder: " if reminder else "") + f"Your part of the bid plan: {title or 'a tender'}"[:180]
    items_html = "".join(f"<li>{escape(x)}</li>" for x in item_labels[:30])
    items_plain = "\n".join(f"- {x}" for x in item_labels[:30])
    greet = f"Hi {escape(name)}," if name else "Hi,"
    msg_html = f'<p style="margin:0 0 14px;padding:10px 12px;background:#f8fafc;border-radius:8px;white-space:pre-wrap">{escape(message)}</p>' if message else ""
    html = f"""<!DOCTYPE html><html><head><meta charset="utf-8"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f8fafc;padding:30px 20px;color:#1e293b">
<div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:26px">
<div style="font-size:18px;font-weight:800;color:#166534;margin-bottom:14px">TenderFlow</div>
<p style="margin:0 0 12px">{greet}</p>
<p style="margin:0 0 12px">{who} asked you to help with the bid plan for <strong>{escape(title or 'a tender')}</strong>. You can {can}.</p>
{msg_html}
{f'<p style="margin:0 0 6px;font-weight:600">Your part:</p><ul style="margin:0 0 14px 18px;padding:0">{items_html}</ul>' if items_html else ''}
<div style="text-align:center;margin:22px 0"><a href="{escape(link)}" style="background:#166534;color:#fff;padding:11px 24px;border-radius:8px;font-weight:600;text-decoration:none;display:inline-block">Open the bid plan</a></div>
<p style="margin:0 0 8px;font-size:12px;color:#64748b">No account is needed. Anyone with this link can open the plan, so do not forward it. It works for {LINK_DAYS} days unless {who} removes it.</p>
<p style="margin:0;font-size:11.5px;color:#2563eb;word-break:break-all"><a href="{escape(link)}" style="color:#2563eb">{escape(link)}</a></p>
</div></body></html>"""
    plain = (f"{'Hi ' + name + ',' if name else 'Hi,'}\n\n{owner} asked you to help with the bid plan for {title or 'a tender'}. "
             f"You can {can}.\n\n" + (f"{message}\n\n" if message else "") + (f"Your part:\n{items_plain}\n\n" if items_plain else "")
             + f"Open the bid plan: {link}\n\nNo account is needed. Anyone with this link can open the plan, so do not forward it. "
             f"It works for {LINK_DAYS} days unless {owner} removes it.\n")
    return subject, html, plain


def owner_update_email(delegate: str, title: str, changes: list[str], link: str) -> tuple[str, str, str]:
    """(subject, html, plain) telling the bid owner a delegate changed the plan."""
    from html import escape
    subject = f"{delegate} updated the bid plan: {title or 'a tender'}"[:180]
    lis = "".join(f"<li>{escape(c)}</li>" for c in changes[:20])
    html = f"""<!DOCTYPE html><html><head><meta charset="utf-8"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f8fafc;padding:30px 20px;color:#1e293b">
<div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:26px">
<div style="font-size:18px;font-weight:800;color:#166534;margin-bottom:14px">TenderFlow</div>
<p style="margin:0 0 10px"><strong>{escape(delegate)}</strong> updated the bid plan for <strong>{escape(title or 'a tender')}</strong>:</p>
<ul style="margin:0 0 14px 18px;padding:0">{lis}</ul>
<div style="text-align:center;margin:20px 0"><a href="{escape(link)}" style="background:#166534;color:#fff;padding:10px 22px;border-radius:8px;font-weight:600;text-decoration:none;display:inline-block">Open TenderFlow</a></div>
<p style="margin:0;font-size:11.5px;color:#94a3b8">You get these because you asked to be told when they update the plan. Switch it off on the bid plan's Delegates list.</p>
</div></body></html>"""
    plain = (f"{delegate} updated the bid plan for {title or 'a tender'}:\n" + "\n".join(f"- {c}" for c in changes[:20])
             + f"\n\nOpen TenderFlow: {link}\n")
    return subject, html, plain
