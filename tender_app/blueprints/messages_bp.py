"""Message center routes.

GET  /api/messages                -> {messages, unread}
POST /api/messages/read           {keys: [...]} or {all: true}
POST /api/messages/dismiss        {keys: [...]}
"""
from __future__ import annotations

from datetime import datetime, timezone

from flask import Blueprint, jsonify, request, session

from tender_app import messages as mc
from tender_app import team_rfq
from tender_app import team_supplier_docs
from tender_app import team_supplier_extras
from tender_app.security import rate_limit

messages_bp = Blueprint("messages", __name__)

_get_db = None
_deep_alerts = None
_parse_date = None
_ready = False


def init_messages_blueprint(get_db_connection, deep_alerts_for_user=None, parse_deadline_date=None):
    global _get_db, _deep_alerts, _parse_date
    _get_db = get_db_connection
    _deep_alerts = deep_alerts_for_user
    _parse_date = parse_deadline_date
    return messages_bp


def _db():
    global _ready
    conn = _get_db()
    if not _ready:
        cur = conn.cursor()
        mc.ensure_schema(cur)
        conn.commit()
        cur.close()
        _ready = True
    return conn


def _user():
    return session.get("username", "") if session.get("logged_in") else ""


def _safe(conn, fn, default):
    """One source failing (a table not there yet on an old database) never empties the whole list."""
    cur = conn.cursor()
    try:
        return fn(cur)
    except Exception as e:  # noqa: BLE001
        print("message center source failed:", e)
        conn.rollback()
        return default
    finally:
        cur.close()


def collect(conn, username: str) -> list[dict]:
    today = datetime.now(timezone.utc).date()
    msgs: list[dict] = []

    def q(sql, args):
        def run(cur):
            cur.execute(sql, args)
            return cur.fetchall()
        return run

    msgs += _safe(conn, lambda cur: mc.stored(cur, username), [])
    tracked = _safe(conn, q("SELECT tender_key, title, submission_deadline, stage FROM pipeline WHERE username = %s "
                            "AND stage IN ('watching','bidding')", (username,)), [])
    if _parse_date:
        msgs += mc.deadline_messages(tracked, _parse_date, today)
    bal = _safe(conn, q("SELECT balance FROM credit_wallet WHERE username = %s", (username,)), [])
    lots = _safe(conn, q("SELECT amount_left, expires_at FROM credit_lots WHERE username = %s AND amount_left > 0",
                         (username,)), [])
    msgs += mc.credit_messages(int(bal[0][0]) if bal else None, lots, today)
    msgs += mc.match_messages(_safe(conn, q(
        "SELECT tender_key, title, alerted_at FROM alerted_tenders WHERE username = %s "
        f"AND alerted_at >= (NOW() AT TIME ZONE 'utc') - INTERVAL '{int(mc.MATCH_DAYS)} days' "
        "ORDER BY alerted_at DESC LIMIT 50", (username,)), []), today)
    msgs += mc.clarification_messages(_safe(conn, q(
        "SELECT id, tender_key, question, COALESCE(answered_at, asked_at), changes_requirement FROM deep_clarifications "
        "WHERE username = %s AND changes_requirement = TRUE AND acknowledged = FALSE ORDER BY id DESC LIMIT 20",
        (username,)), []))
    msgs += mc.task_messages(_safe(conn, q(
        "SELECT t.id, t.title, t.due, t.created_by, t.tender_key FROM team_tasks t "
        "WHERE t.assignee = %s AND t.done = FALSE AND t.created_by <> %s ORDER BY t.due NULLS LAST LIMIT 20",
        (username, username)), []), today)
    msgs += mc.rfq_messages(_safe(conn, lambda cur: team_rfq.due_rows(cur, username, today), []), today)
    msgs += team_supplier_docs.notices(_safe(conn, lambda cur: team_supplier_docs.notice_rows(cur, username, today), []), today)
    msgs += team_supplier_extras.reply_notices(_safe(conn, lambda cur: team_supplier_extras.reply_notice_rows(cur, username, today), []))
    if _deep_alerts:
        try:
            alerts, _ = _deep_alerts(username)
        except Exception as e:  # noqa: BLE001
            print("message center: tender alerts failed:", e)
            alerts = []
        titles = {r[0]: r[1] for r in tracked}
        msgs += mc.tender_change_messages(alerts, titles)
    state = {r[0]: (r[1], r[2]) for r in _safe(conn, q(
        "SELECT msg_key, read_at, dismissed_at FROM message_state WHERE username = %s", (username,)), [])}
    return mc.order(mc.apply_state(msgs, state))


@messages_bp.get("/api/messages")
@rate_limit(120, 60)
def messages_list():
    username = _user()
    if not username:
        return jsonify({"ok": False, "error": "Sign in first."}), 401
    conn = _db()
    try:
        msgs = collect(conn, username)
    finally:
        conn.close()
    for m in msgs:
        m.pop("sort", None)
        m.pop("deep_id", None)
    return jsonify({"ok": True, "messages": msgs, "unread": sum(1 for m in msgs if not m.get("read"))})


def _keys(body):
    keys = body.get("keys")
    if not isinstance(keys, list):
        return []
    return [str(k) for k in keys[:300] if mc.valid_key(k)]


def _mark(column: str):
    username = _user()
    if not username:
        return jsonify({"ok": False, "error": "Sign in first."}), 401
    body = request.get_json(silent=True) or {}
    conn = _db()
    cur = conn.cursor()
    try:
        keys = _keys(body)
        if body.get("all") and column == "read_at":
            keys = [m["key"] for m in collect(conn, username) if not m.get("read")]
        for k in keys:
            if k.startswith("m:"):
                try:
                    mid = int(k[2:])
                except ValueError:
                    continue
                cur.execute(f"UPDATE user_messages SET {column} = COALESCE({column}, NOW() AT TIME ZONE 'utc') "
                            "WHERE id = %s AND username = %s", (mid, username))
                continue
            cur.execute(f"""INSERT INTO message_state (username, msg_key, {column}) VALUES (%s, %s, NOW() AT TIME ZONE 'utc')
                            ON CONFLICT (username, msg_key) DO UPDATE SET {column} = COALESCE(message_state.{column},
                            NOW() AT TIME ZONE 'utc')""", (username, k))
            if column == "dismissed_at" and k.startswith("deep:"):
                # the same alert on the pipeline board goes too
                try:
                    cur.execute("UPDATE deep_alerts SET dismissed = TRUE WHERE id = %s AND username = %s",
                                (int(k[5:]), username))
                except ValueError:
                    pass
        conn.commit()
    finally:
        cur.close()
        conn.close()
    return jsonify({"ok": True, "count": len(keys)})


@messages_bp.post("/api/messages/read")
@rate_limit(120, 60)
def messages_read():
    return _mark("read_at")


@messages_bp.post("/api/messages/dismiss")
@rate_limit(120, 60)
def messages_dismiss():
    return _mark("dismissed_at")


def post_message(conn, username, kind, title, body="", **kw) -> None:
    """For other modules: add a stored message. Never raises (a message is never worth failing the action for)."""
    cur = conn.cursor()
    try:
        cur.execute("SAVEPOINT msg_post")
        mc.ensure_schema(cur)
        mc.post(cur, username, kind, title, body, **kw)
        cur.execute("RELEASE SAVEPOINT msg_post")
    except Exception as e:  # noqa: BLE001
        print("message not posted:", e)
        try:
            cur.execute("ROLLBACK TO SAVEPOINT msg_post")
        except Exception:  # noqa: BLE001
            pass
    finally:
        cur.close()
