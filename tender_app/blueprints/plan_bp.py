"""Bid plan tracker routes.

Owner (signed in): /api/bid-plan/tracker*      — save the plan, tick, note, edit sections, delegate, remind, remove.
Delegate (link):   /api/plan-share/<token>*    — open, tick, note and (role "edit") rewrite sections. No sign-in: the
                                                  token is the key, so these paths are allowed by check_auth in server.py.
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta

from flask import Blueprint, jsonify, request, session

from tender_app import bid_plan_share as bp
from tender_app.security import rate_limit

plan_bp = Blueprint("bid_plan_tracker", __name__)

_get_db = None
_ready = False
MAX_PLAN_BYTES = 400_000


def init_plan_blueprint(get_db_connection):
    global _get_db
    _get_db = get_db_connection
    return plan_bp


def _db():
    global _ready
    conn = _get_db()
    if not _ready:
        cur = conn.cursor()
        bp.ensure_schema(cur)
        conn.commit()
        cur.close()
        _ready = True
    return conn


def _user():
    return session.get("username", "") if session.get("logged_in") else ""


def _err(msg, code=400):
    return jsonify({"ok": False, "error": msg}), code


def _base_url():
    try:
        from tender_app.config import APP_BASE_URL
        return APP_BASE_URL.rstrip("/")
    except Exception:  # noqa: BLE001
        return request.host_url.rstrip("/")


def _post(conn, username, kind, title, body="", **kw):
    from tender_app.blueprints.messages_bp import post_message
    post_message(conn, username, kind, title, body, **kw)


def _link(token):
    return f"{_base_url()}/plan.html?t={token}"


def _send(to, subject, html, plain):
    try:
        from tender_app.email_svc import send_email
        return bool(send_email(to, subject, html, is_html=True, plain_body=plain))
    except Exception as ex:  # noqa: BLE001 - the link still works; the screen says the email was not sent
        print("[bid plan] email not sent:", ex)
        return False


def _row(cur, owner, key, lock=False):
    cur.execute("SELECT title, plan_json, state_json, updated_at FROM bid_plan_tracker WHERE owner = %s AND tender_key = %s"
                + (" FOR UPDATE" if lock else ""), (owner, key))
    return cur.fetchone()


def _delegates(cur, owner, key):
    cur.execute(
        """SELECT token, email, name, role, items_json, labels_json, notify_owner, created_at, last_seen
           FROM bid_plan_delegates WHERE owner = %s AND tender_key = %s AND NOT revoked ORDER BY created_at""",
        (owner, key),
    )
    out = []
    for r in cur.fetchall():
        if bp.expired(r[7]):
            continue
        out.append({"token": r[0], "email": r[1], "name": r[2] or "", "role": r[3], "items": json.loads(r[4] or "[]"),
                    "labels": json.loads(r[5] or "[]"), "notify_owner": bool(r[6]),
                    "created_at": r[7].isoformat() + "Z" if r[7] else "", "last_seen": r[8].isoformat() + "Z" if r[8] else "",
                    "link": _link(r[0])})
    return out


def _save_state(cur, owner, key, state):
    cur.execute("UPDATE bid_plan_tracker SET state_json = %s, updated_at = NOW() AT TIME ZONE 'utc' WHERE owner = %s AND tender_key = %s",
                (json.dumps(state), owner, key))


def _key():
    body = request.get_json(silent=True) or {}
    return str(body.get("tender_key") or request.args.get("tender_key") or "").strip()[:300], body


# ── Owner ───────────────────────────────────────────────────────────────────────────────────────────────────────
@plan_bp.get("/api/bid-plan/tracker")
def tracker_get():
    me = _user()
    if not me:
        return jsonify({"error": "Unauthorized"}), 401
    key, _ = _key()
    if not key:
        return _err("No tender given.")
    conn = _db()
    cur = conn.cursor()
    try:
        row = _row(cur, me, key)
        dels = _delegates(cur, me, key)
    finally:
        cur.close()
        conn.close()
    return jsonify({"ok": True, "exists": bool(row), "title": row[0] if row else "",
                    "plan": json.loads(row[1]) if row and row[1] else None,
                    "state": bp.load_state(row[2] if row else None), "delegates": dels, "me": me})


@plan_bp.put("/api/bid-plan/tracker")
@rate_limit(60, 60)
def tracker_save_plan():
    """Keep the plan just built, so a delegate's link shows it and it is there when the bid is reopened."""
    me = _user()
    if not me:
        return jsonify({"error": "Unauthorized"}), 401
    key, body = _key()
    plan = body.get("plan")
    if not key or not isinstance(plan, dict):
        return _err("Send the tender and its plan.")
    raw = json.dumps(plan)
    if len(raw) > MAX_PLAN_BYTES:
        return _err("The plan is too large to keep.", 413)
    title = str(body.get("title") or plan.get("title") or "")[:300]
    conn = _db()
    cur = conn.cursor()
    try:
        cur.execute(
            """INSERT INTO bid_plan_tracker (owner, tender_key, title, plan_json) VALUES (%s, %s, %s, %s)
               ON CONFLICT (owner, tender_key) DO UPDATE SET plan_json = EXCLUDED.plan_json, title = EXCLUDED.title,
               updated_at = NOW() AT TIME ZONE 'utc'""",
            (me, key, title, raw),
        )
        conn.commit()
        row = _row(cur, me, key)
        dels = _delegates(cur, me, key)
    finally:
        cur.close()
        conn.close()
    return jsonify({"ok": True, "state": bp.load_state(row[2] if row else None), "delegates": dels})


def _owner_change(apply):
    me = _user()
    if not me:
        return jsonify({"error": "Unauthorized"}), 401
    key, body = _key()
    conn = _db()
    cur = conn.cursor()
    try:
        row = _row(cur, me, key, lock=True)
        if not row:
            conn.rollback()
            return _err("Build the bid plan first.", 404)
        state = bp.load_state(row[2])
        problem = apply(state, body, me)
        if problem:
            conn.rollback()
            return _err(problem)
        _save_state(cur, me, key, state)
        conn.commit()
    finally:
        cur.close()
        conn.close()
    return jsonify({"ok": True, "state": state})


@plan_bp.post("/api/bid-plan/tracker/item")
@rate_limit(240, 60)
def tracker_item():
    return _owner_change(lambda st, b, me: bp.apply_item(st, str(b.get("id") or ""), b, me))


@plan_bp.post("/api/bid-plan/tracker/section")
@rate_limit(60, 60)
def tracker_section():
    return _owner_change(lambda st, b, me: bp.apply_section(st, str(b.get("key") or ""), b.get("lines")))


@plan_bp.post("/api/bid-plan/tracker/delegates")
@rate_limit(20, 60)
def tracker_delegate():
    me = _user()
    if not me:
        return jsonify({"error": "Unauthorized"}), 401
    key, body = _key()
    email = bp.clean_email(body.get("email"))
    if not email:
        return _err("Enter a valid email address.")
    if email.lower() == me.lower():
        return _err("That is your own email. Pick someone else.")
    items = bp.clean_items(body.get("items"))
    labels = [str(x or "")[:200] for x in (body.get("labels") or [])][:200] if isinstance(body.get("labels"), list) else []
    role = bp.clean_role(body.get("role"))
    name = bp.clean_name(body.get("name"))
    message = str(body.get("message") or "").strip()[:1500]
    notify = body.get("notify_owner") is not False
    conn = _db()
    cur = conn.cursor()
    try:
        row = _row(cur, me, key)
        if not row:
            return _err("Build the bid plan first.", 404)
        title = row[0] or ""
        # one link per person per bid: delegating more to the same person adds to their part
        cur.execute("""SELECT token, items_json, labels_json, created_at FROM bid_plan_delegates
                       WHERE owner = %s AND tender_key = %s AND LOWER(email) = LOWER(%s) AND NOT revoked""", (me, key, email))
        old = cur.fetchone()
        if old and not bp.expired(old[3]):
            token = old[0]
            have, have_labels = json.loads(old[1] or "[]"), json.loads(old[2] or "[]")
            for i, x in enumerate(items):
                if x not in have:
                    have.append(x)
                    have_labels.append(labels[i] if i < len(labels) else "")
            cur.execute("""UPDATE bid_plan_delegates SET items_json = %s, labels_json = %s, role = %s, name = COALESCE(NULLIF(%s, ''), name),
                           message = %s, notify_owner = %s WHERE token = %s""",
                        (json.dumps(have[:200]), json.dumps(have_labels[:200]), role, name, message, notify, token))
        else:
            token = bp.new_token()
            cur.execute(
                """INSERT INTO bid_plan_delegates (token, owner, tender_key, email, name, role, items_json, labels_json, message, notify_owner)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                (token, me, key, email, name, role, json.dumps(items), json.dumps(labels[:len(items)]), message, notify),
            )
        conn.commit()
        dels = _delegates(cur, me, key)
    finally:
        cur.close()
        conn.close()
    emailed = False
    if body.get("send_email") is not False:
        subject, html, plain = bp.delegate_email(me, name, title, _link(token), role,
                                                 [l for l in labels if l], message)
        emailed = _send(email, subject, html, plain)
    return jsonify({"ok": True, "token": token, "link": _link(token), "emailed": emailed, "delegates": dels})


@plan_bp.post("/api/bid-plan/tracker/delegates/<token>/remind")
@rate_limit(10, 60)
def tracker_remind(token):
    me = _user()
    if not me:
        return jsonify({"error": "Unauthorized"}), 401
    conn = _db()
    cur = conn.cursor()
    try:
        cur.execute("""SELECT d.email, d.name, d.role, d.labels_json, d.message, t.title FROM bid_plan_delegates d
                       LEFT JOIN bid_plan_tracker t ON t.owner = d.owner AND t.tender_key = d.tender_key
                       WHERE d.token = %s AND d.owner = %s AND NOT d.revoked""", (token, me))
        r = cur.fetchone()
    finally:
        cur.close()
        conn.close()
    if not r:
        return _err("That delegate was not found.", 404)
    subject, html, plain = bp.delegate_email(me, r[1] or "", r[5] or "", _link(token), r[2],
                                             [l for l in json.loads(r[3] or "[]") if l], r[4] or "", reminder=True)
    return jsonify({"ok": True, "emailed": _send(r[0], subject, html, plain)})


@plan_bp.patch("/api/bid-plan/tracker/delegates/<token>")
def tracker_delegate_update(token):
    me = _user()
    if not me:
        return jsonify({"error": "Unauthorized"}), 401
    body = request.get_json(silent=True) or {}
    conn = _db()
    cur = conn.cursor()
    try:
        if "notify_owner" in body:
            cur.execute("UPDATE bid_plan_delegates SET notify_owner = %s WHERE token = %s AND owner = %s",
                        (bool(body.get("notify_owner")), token, me))
        if "role" in body:
            cur.execute("UPDATE bid_plan_delegates SET role = %s WHERE token = %s AND owner = %s",
                        (bp.clean_role(body.get("role")), token, me))
        if "items" in body:
            items = bp.clean_items(body.get("items"))
            labels = [str(x or "")[:200] for x in (body.get("labels") or [])][:len(items)] if isinstance(body.get("labels"), list) else []
            cur.execute("UPDATE bid_plan_delegates SET items_json = %s, labels_json = %s WHERE token = %s AND owner = %s",
                        (json.dumps(items), json.dumps(labels), token, me))
        conn.commit()
    finally:
        cur.close()
        conn.close()
    return jsonify({"ok": True})


@plan_bp.delete("/api/bid-plan/tracker/delegates/<token>")
def tracker_delegate_remove(token):
    me = _user()
    if not me:
        return jsonify({"error": "Unauthorized"}), 401
    conn = _db()
    cur = conn.cursor()
    try:
        cur.execute("UPDATE bid_plan_delegates SET revoked = TRUE WHERE token = %s AND owner = %s", (token, me))
        conn.commit()
    finally:
        cur.close()
        conn.close()
    return jsonify({"ok": True})


# ── Delegate (private link) ─────────────────────────────────────────────────────────────────────────────────────
def _delegate(cur, token, lock=False):
    """The delegate row for a live link, or None."""
    if not token or len(token) > 64:
        return None
    cur.execute("""SELECT token, owner, tender_key, email, name, role, items_json, notify_owner, created_at, last_notified, pending_json
                   FROM bid_plan_delegates WHERE token = %s AND NOT revoked""" + (" FOR UPDATE" if lock else ""), (token,))
    r = cur.fetchone()
    if not r or bp.expired(r[8]):
        return None
    return {"token": r[0], "owner": r[1], "tender_key": r[2], "email": r[3], "name": r[4] or "", "role": r[5],
            "items": json.loads(r[6] or "[]"), "notify_owner": bool(r[7]), "last_notified": r[9],
            "pending": json.loads(r[10] or "[]")}


@plan_bp.get("/api/plan-share/<token>")
@rate_limit(120, 60)
def share_get(token):
    conn = _db()
    cur = conn.cursor()
    try:
        d = _delegate(cur, token)
        if not d:
            return _err("This link has expired or was removed. Ask the person who sent it for a new one.", 404)
        row = _row(cur, d["owner"], d["tender_key"])
        cur.execute("UPDATE bid_plan_delegates SET last_seen = NOW() AT TIME ZONE 'utc' WHERE token = %s AND last_seen IS NULL",
                    (token,))
        if cur.rowcount and row:
            _post(conn, d["owner"], "plan", f"{d['name'] or d['email']} opened the bid plan you shared",
                  row[0] or "", action={"type": "bidplan", "tender_key": d["tender_key"], "label": "Open bid plan"},
                  dedupe=f"planopen:{token[:40]}")
        cur.execute("UPDATE bid_plan_delegates SET last_seen = NOW() AT TIME ZONE 'utc' WHERE token = %s", (token,))
        conn.commit()
        others = [{"name": x["name"] or _mask_email(x["email"]), "email": "", "items": x["items"]}
                  for x in _delegates(cur, d["owner"], d["tender_key"])]
        owner_label = _owner_label(cur, d["owner"])
    finally:
        cur.close()
        conn.close()
    if not row or not row[1]:
        return _err("The bid plan is not available any more.", 404)
    # Live test 18 Dec, N2: the link (no sign-in) gave the owner's sign-in email, in "owner" and in the "by" of the items
    # they ticked, and the other delegates' emails. It now gives the owner's name and the others' names (or a masked
    # email); the delegate sees their own email only.
    return jsonify({"ok": True, "title": row[0] or "", "plan": json.loads(row[1]),
                    "state": _state_for_link(bp.load_state(row[2]), d["owner"], owner_label, d["email"]),
                    "owner": owner_label, "you": {"name": d["name"], "email": d["email"], "role": d["role"], "items": d["items"]},
                    "delegates": others, "signed_in": bool(session.get("logged_in"))})


def _mask_email(email):
    e = str(email or "")
    if "@" not in e:
        return e
    local, _, domain = e.partition("@")
    return (local[:1] or "?") + "***@" + domain


def _owner_label(cur, owner):
    """The owner as the people they share a plan with see them: their display name, else "the bid owner"."""
    try:
        cur.execute("SELECT display_name FROM users WHERE username = %s OR LOWER(email) = LOWER(%s) LIMIT 1", (owner, owner))
        r = cur.fetchone()
        name = str((r and r[0]) or "").strip()
        if name and "@" not in name:
            return name
    except Exception:  # noqa: BLE001 - a missing column or user: the plain label
        pass
    return "the bid owner"


def _state_for_link(state, owner, owner_label, viewer_email):
    """The plan's ticks and notes with no email in them but the viewer's own: the owner by name, others masked."""
    def who(v):
        v = str(v or "")
        if not v:
            return v
        if v.lower() == str(owner or "").lower():
            return owner_label
        if "@" in v and v.lower() != str(viewer_email or "").lower():
            return _mask_email(v)
        return v
    out = json.loads(json.dumps(state or {}))
    for it in (out.get("items") or {}).values():
        if isinstance(it, dict):
            for k in ("by", "note_by"):
                if k in it:
                    it[k] = who(it[k])
    for sec in (out.get("sections") or {}).values():
        if isinstance(sec, dict) and "by" in sec:
            sec["by"] = who(sec["by"])
    return out


def _share_change(token, apply, describe):
    conn = _db()
    cur = conn.cursor()
    notify = None
    try:
        d = _delegate(cur, token, lock=True)
        if not d:
            conn.rollback()
            return _err("This link has expired or was removed.", 404)
        body = request.get_json(silent=True) or {}
        row = _row(cur, d["owner"], d["tender_key"], lock=True)
        if not row:
            conn.rollback()
            return _err("The bid plan is not available any more.", 404)
        state = bp.load_state(row[2])
        who = d["name"] or d["email"]
        problem = apply(state, body, who, d)
        if problem:
            conn.rollback()
            return _err(problem, 403 if "not allowed" in problem else 400)
        _save_state(cur, d["owner"], d["tender_key"], state)
        # Message center: always, whatever the email setting; one message per delegate per day, newest line first
        _post(conn, d["owner"], "plan", f"{who} updated your bid plan: {row[0] or 'a tender'}", describe(body),
              action={"type": "bidplan", "tender_key": d["tender_key"], "label": "Open bid plan"},
              dedupe=f"plan:{token[:40]}:{datetime.utcnow().date().isoformat()}", append=True)
        if d["notify_owner"]:
            pending = (d["pending"] + [describe(body)])[-30:]
            last = d["last_notified"]
            due = not last or datetime.utcnow() - last.replace(tzinfo=None) > timedelta(minutes=bp.NOTIFY_GAP_MIN)
            if due:
                notify = (d["owner"], who, row[0] or "", pending)
                cur.execute("UPDATE bid_plan_delegates SET pending_json = '[]', last_notified = NOW() AT TIME ZONE 'utc', "
                            "last_seen = NOW() AT TIME ZONE 'utc' WHERE token = %s", (token,))
            else:
                cur.execute("UPDATE bid_plan_delegates SET pending_json = %s, last_seen = NOW() AT TIME ZONE 'utc' WHERE token = %s",
                            (json.dumps(pending), token))
        conn.commit()
        owner_label = _owner_label(cur, d["owner"])
    finally:
        cur.close()
        conn.close()
    if notify:
        subject, html, plain = bp.owner_update_email(notify[1], notify[2], notify[3], _base_url() + "/")
        _send(notify[0], subject, html, plain)
    return jsonify({"ok": True, "state": _state_for_link(state, d["owner"], owner_label, d["email"])})


def _describe_item(b):
    label = str(b.get("label") or "an item")[:160]
    if "done" in b:
        return ("Ticked: " if b.get("done") else "Unticked: ") + label
    note = str(b.get("note") or "").strip()
    return f"Note on {label}: {note[:200]}" if note else f"Removed the note on {label}"


@plan_bp.post("/api/plan-share/<token>/item")
@rate_limit(240, 60)
def share_item(token):
    return _share_change(token, lambda st, b, who, d: bp.apply_item(st, str(b.get("id") or ""), b, who), _describe_item)


@plan_bp.post("/api/plan-share/<token>/section")
@rate_limit(60, 60)
def share_section(token):
    def apply(st, b, who, d):
        if d["role"] != "edit":
            return "Your link is not allowed to change the plan's text. Ask for edit access."
        return bp.apply_section(st, str(b.get("key") or ""), b.get("lines"))
    return _share_change(token, apply, lambda b: f"Rewrote the section {str(b.get('title') or b.get('key') or '')[:80]}")
