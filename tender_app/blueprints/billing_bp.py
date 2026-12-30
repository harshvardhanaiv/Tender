"""Billing blueprint — Stripe checkout, portal, webhooks."""
from __future__ import annotations

import re

from flask import Blueprint, jsonify, request, session

from tender_app.billing import (
    cancel_active_subscription,
    confirm_checkout_session,
    create_checkout_session,
    create_portal_session,
    get_billing_status,
    get_public_catalog,
    handle_webhook,
)
from tender_app.credits import get_ledger
from tender_app.security import csrf_required, rate_limit

billing_bp = Blueprint("billing", __name__)


def _plain(ex: Exception) -> str:
    """Stripe's own wording carries request ids and parameter names: it goes to the log, not to the reader."""
    if type(ex).__module__.split(".")[0] != "stripe":
        return str(ex)
    print("[billing] Stripe error:", ex)
    return "The payment service could not complete that. Please try again, or contact support if you were charged."

_get_db = None


def init_billing_blueprint(get_db_connection):
    global _get_db
    _get_db = get_db_connection
    return billing_bp


@billing_bp.get("/api/billing/catalog")
def api_billing_catalog():
    return jsonify({"ok": True, **get_public_catalog()})


@billing_bp.get("/api/billing/status")
def api_billing_status():
    if not session.get("logged_in"):
        return jsonify({"error": "Unauthorized"}), 401
    username = session.get("username", "")
    conn = _get_db()
    try:
        status = get_billing_status(conn, username)
        ledger = get_ledger(conn, username, limit=20)
    finally:
        conn.close()
    return jsonify({"ok": True, **status, "ledger": ledger})


_ITEM = [("refund", "Refund"),
         # 28 Dec (S18): these were all listed as "Other"
         ("rfq_scope", "Quote request draft"), ("bd_playbook", "BD playbook"), ("supplier_summary", "Supplier summary"),
         ("planning_search", "Planning search"), ("growth_draft", "Campaign draft"), ("policy", "Policy template"),
         ("funding_", "Funding assistant"), ("gantt", "Gantt chart"), ("methodology", "Methodology"), ("enrich", "Bid improvement"),
         ("form_answers", "Form answers"),
         ("download", "Download"), ("summary", "Summary"), ("analyse", "Clarifications"), ("clarif", "Clarifications"),
         ("proposal", "Bid response"), ("deep", "Deep analysis"), ("search", "Search"),
         ("fit", "Fit check"), ("checkout", "Top-up"), ("pack", "Top-up"), ("topup", "Top-up"), ("top_up", "Top-up"),
         ("purchase", "Top-up"), ("stripe", "Top-up"), ("subscription", "Monthly allowance"), ("plan", "Monthly allowance"),
         ("monthly", "Monthly allowance"), ("signup", "Welcome credits"), ("welcome", "Welcome credits"), ("trial", "Welcome credits"),
         ("expir", "Expired"), ("admin", "Adjustment"), ("grant", "Adjustment")]


# A top-up or the monthly credits are booked against Stripe's own number ("sub_1U6...", "in_1U6..."), which was shown in the
# "For" column of the credit history (live test 30 Dec)
_STRIPE_ID = re.compile(r"^(?:sub|in|cs|pi|ch|cus|evt|price|si|il|re)_[A-Za-z0-9_]{6,}$")


def ledger_item(reason: str, delta: int) -> str:
    r = str(reason or "").lower()
    for key, label in _ITEM:
        if key in r:
            if label == "Refund":
                rest = ledger_item(r.replace("refund", ""), -1)
                return f"Refund: {rest}" if rest not in ("Other", "Adjustment") else "Refund"
            return label
    return "Top-up" if delta > 0 and "stripe" in r else ("Other" if delta < 0 else "Adjustment")


@billing_bp.get("/api/billing/history")
def api_billing_history():
    """N9 (9 Dec evening): each charge, refund and top-up with date, item, tender, credits and balance after."""
    if not session.get("logged_in"):
        return jsonify({"error": "Unauthorized"}), 401
    username = session.get("username", "")
    try:
        limit = max(1, min(500, int(request.args.get("limit") or 200)))
    except ValueError:
        limit = 200
    conn = _get_db()
    try:
        rows = get_ledger(conn, username, limit=limit)
    finally:
        conn.close()
    for r in rows:
        r["item"] = ledger_item(r.get("reason"), int(r.get("delta") or 0))
        ref = str(r.get("ref_id") or "")
        r["tender"] = "" if _STRIPE_ID.match(ref) else ref
    return jsonify({"ok": True, "history": rows})


@billing_bp.post("/api/billing/checkout")
@csrf_required
@rate_limit(5, 60)
def api_billing_checkout():
    if not session.get("logged_in"):
        return jsonify({"error": "Unauthorized"}), 401
    body = request.get_json(silent=True) or {}
    catalog_key = (body.get("plan") or body.get("catalog_key") or "").strip()
    if not catalog_key:
        return jsonify({"ok": False, "error": "Missing plan"}), 400
    username = session.get("username", "")
    email = session.get("email", username)
    conn = _get_db()
    try:
        url = create_checkout_session(conn, username, email, catalog_key)
    except Exception as ex:
        return jsonify({"ok": False, "error": _plain(ex)}), 400
    finally:
        conn.close()
    return jsonify({"ok": True, "url": url})


@billing_bp.post("/api/billing/confirm")
@csrf_required
@rate_limit(10, 60)
def api_billing_confirm():
    if not session.get("logged_in"):
        return jsonify({"error": "Unauthorized"}), 401
    body = request.get_json(silent=True) or {}
    session_id = (body.get("session_id") or "").strip()
    if not session_id:
        return jsonify({"ok": False, "error": "Missing session_id"}), 400
    username = session.get("username", "")
    conn = _get_db()
    try:
        result = confirm_checkout_session(conn, username, session_id)
    except Exception as ex:
        return jsonify({"ok": False, "error": _plain(ex)}), 400
    finally:
        conn.close()
    status = 200 if result.get("ok") else 400
    return jsonify(result), status


@billing_bp.post("/api/billing/portal")
@csrf_required
@rate_limit(5, 60)
def api_billing_portal():
    if not session.get("logged_in"):
        return jsonify({"error": "Unauthorized"}), 401
    username = session.get("username", "")
    email = session.get("email", username)
    conn = _get_db()
    try:
        url = create_portal_session(conn, username, email)
    except Exception as ex:
        return jsonify({"ok": False, "error": _plain(ex)}), 400
    finally:
        conn.close()
    return jsonify({"ok": True, "url": url})


@billing_bp.post("/api/billing/cancel")
@csrf_required
@rate_limit(5, 60)
def api_billing_cancel():
    if not session.get("logged_in"):
        return jsonify({"error": "Unauthorized"}), 401
    username = session.get("username", "")
    conn = _get_db()
    try:
        result = cancel_active_subscription(conn, username)
    except Exception as ex:
        return jsonify({"ok": False, "error": _plain(ex)}), 400
    finally:
        conn.close()
    status = 200 if result.get("ok") else 400
    return jsonify(result), status


@billing_bp.post("/api/stripe/webhook")
def api_stripe_webhook():
    payload = request.get_data()
    sig = request.headers.get("Stripe-Signature", "")
    result = handle_webhook(payload, sig, _get_db)
    if not result.get("ok"):
        return jsonify(result), 400
    return jsonify(result)
