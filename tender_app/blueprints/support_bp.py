"""Support: the AIV Support Portal in a panel on Tender's pages, and its webhook (see tender_app/support_portal.py).

GET  /api/support/context      what the page should show: the portal panel ("embed"), the older widget, or nothing
GET  /api/support/embed-token  a signed, short-lived address of the portal for the signed-in user (syncs them once)
POST /api/webhooks/ticketing   the portal's events, signed; shown to the user in Messages
"""
from __future__ import annotations

import logging

from flask import Blueprint, jsonify, request, session

from tender_app import messages as mc
from tender_app import support_portal as sp
from tender_app.security import rate_limit

support_bp = Blueprint("support", __name__)
_get_db = None
log = logging.getLogger("tender.support")


def init_support_blueprint(get_db_connection):
    global _get_db
    _get_db = get_db_connection
    return support_bp


def _user_info(username: str) -> dict:
    """email, name, company and the id the portal knows this user by. Never fails on an older table."""
    email = session.get("email") or username
    name = company = ""
    user_id = None
    conn = _get_db()
    try:
        cur = conn.cursor()
        try:
            cur.execute("SELECT id, display_name FROM users WHERE username = %s", (username,))
            row = cur.fetchone()
            if row:
                user_id, name = row[0], (row[1] or "").strip()
        except Exception:  # noqa: BLE001 - an older users table has no display_name
            conn.rollback()
            cur.execute("SELECT id FROM users WHERE username = %s", (username,))
            row = cur.fetchone()
            user_id = row[0] if row else None
        try:
            cur.execute("SELECT name FROM company_profiles WHERE username = %s "
                        "ORDER BY COALESCE(is_default, FALSE) DESC, id ASC LIMIT 1", (username,))
            row = cur.fetchone()
            company = (row[0] or "").strip() if row else ""
        except Exception:  # noqa: BLE001
            conn.rollback()
        cur.close()
    finally:
        conn.close()
    if not name:
        name = (email.split("@", 1)[0] if "@" in email else email).replace(".", " ").replace("_", " ").title()
    return {"username": username, "email": email, "name": name, "company": company,
            "external_id": sp.external_id_for(user_id if user_id is not None else username)}


@support_bp.get("/api/support/context")
def api_support_context():
    if not session.get("logged_in"):
        return jsonify({"error": "Unauthorized"}), 401
    if sp.enabled():
        # the panel asks for its own signed address when opened: nothing about the user is needed here
        return jsonify({"ok": True, "enabled": True, "mode": "embed", "host": sp.settings()["base"]})
    from tender_app.config import SUPPORT_WIDGET_HOST, SUPPORT_WIDGET_TENANT
    if not SUPPORT_WIDGET_HOST:
        return jsonify({"ok": True, "enabled": False})
    # Older setup, until SUPPORT_API_KEY is set: the portal's own widget, told who is signed in
    u = _user_info(session.get("username", ""))
    return jsonify({"ok": True, "enabled": True, "mode": "widget", "host": SUPPORT_WIDGET_HOST, "email": u["email"],
                    "name": u["name"], "company": u["company"], "tenant": SUPPORT_WIDGET_TENANT})


@support_bp.get("/api/support/embed-token")
@rate_limit(20, 60)
def api_support_embed_token():
    if not session.get("logged_in"):
        return jsonify({"error": "Unauthorized"}), 401
    if not sp.enabled():
        return jsonify({"ok": False, "error": "Support is not set up on this server."}), 503
    username = session.get("username", "")
    u = _user_info(username)
    if not u["email"] or "@" not in u["email"]:
        return jsonify({"ok": False, "error": "Your account has no email address for support to reply to."}), 400
    conn = _get_db()
    try:
        sp.sync_user_once(conn, u)
    except sp.SupportError as e:
        # the token call below can still work (the portal knows the user from the token); it is tried again next time
        log.warning("support sync failed for a user: %s", e)
        try:
            conn.rollback()
        except Exception:  # noqa: BLE001
            pass
    except Exception as e:  # noqa: BLE001
        log.warning("support sync error: %s", e)
        try:
            conn.rollback()
        except Exception:  # noqa: BLE001
            pass
    finally:
        conn.close()
    try:
        out = sp.embed_token(u)
    except sp.SupportError as e:
        log.warning("support embed token failed: %s", e)
        return jsonify({"ok": False, "error": "Support could not be opened just now. Please try again in a minute."}), 502
    resp = jsonify({"ok": True, **out})
    resp.headers["Cache-Control"] = "no-store"
    return resp


@support_bp.post("/api/webhooks/ticketing")
@rate_limit(300, 60)
def api_support_webhook():
    secret = sp.settings()["secret"]
    if not secret:
        return jsonify({"error": "Webhooks are not set up."}), 503
    raw = request.get_data(cache=True) or b""
    if not sp.verify_signature(secret, request.headers.get("X-Webhook-Timestamp", ""), raw,
                               request.headers.get("X-Webhook-Signature", "")):
        return jsonify({"error": "Invalid webhook signature"}), 401
    payload = sp.parse_payload(raw)
    if payload is None:
        return jsonify({"error": "The body must be a JSON object."}), 400
    event_id = str(request.headers.get("X-Webhook-Id") or payload.get("id") or "").strip()
    conn = _get_db()
    try:
        cur = conn.cursor()
        sp.ensure_schema(cur)
        new, username, msg = sp.record_event(cur, event_id, payload)
        if new and username and msg:
            mc.ensure_schema(cur)
            mc.post(cur, username, "system", msg["title"], msg["body"], severity=msg["severity"],
                    action={"type": "support", "label": "Open support"}, dedupe=msg["dedupe"])
        conn.commit()
        cur.close()
    except Exception as e:  # noqa: BLE001
        conn.rollback()
        log.warning("support webhook not stored: %s", e)
        return jsonify({"error": "Could not store the event."}), 500
    finally:
        conn.close()
    return jsonify({"received": True, "duplicate": not new})
