"""Credit metering decorator for Flask routes."""
from __future__ import annotations

from functools import wraps

from flask import g, jsonify, session, request

from tender_app.config import LOW_CREDIT_THRESHOLD
from tender_app.credits import InsufficientCredits, consume_credits, refund_credits
from tender_app.email_svc import send_low_credit


def response_status(result) -> int:
    """The HTTP status of what a Flask handler returned: a Response, a (body, status) tuple, or a bare body (200)."""
    try:
        if isinstance(result, tuple):
            for part in result[1:]:
                if isinstance(part, int):
                    return part
            result = result[0]
        return int(getattr(result, "status_code", 200) or 200)
    except Exception:
        return 200


def _ref() -> str:
    """The tender a charge is for, so Billing & credits can list it (N9, 9 Dec evening)."""
    try:
        body = request.get_json(silent=True) or {}
        t = body.get("tender") if isinstance(body.get("tender"), dict) else {}
        title = str(t.get("title") or body.get("title") or body.get("tender_title") or "").strip()
        return title[:250]
    except Exception:
        return ""


def waive_charge() -> None:
    """Called inside a handler wrapped with require_credits(..., charge_on_success=True): what was made is not charged."""
    g.credits_waived = True


def require_credits(cost: int, reason: str, get_db_connection, skip_if=None, charge_on_success: bool = False):
    """Deduct credits before handler; refund on 5xx failure.

    With `charge_on_success` the balance is only checked before the handler, and the credits are taken after it has
    returned a result that is charged: not on a 5xx, and not when the handler called waive_charge() (a Summary with
    empty sections, v5 T2). The balance and Credit history then never show a charge and its refund.

    `skip_if` is an optional zero-arg callable evaluated per request; when it returns
    True the handler runs without charging (auth and role checks still apply). Used by
    Planning Leads so paging through one query's results is not charged per page.
    """

    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            username = session.get("username", "")
            if not username:
                return jsonify({"error": "Unauthorized"}), 401
            
            conn = get_db_connection()
            try:
                cursor = conn.cursor()
                ph = "%s"
                cursor.execute(f"SELECT role FROM users WHERE username = {ph}", (username,))
                row = cursor.fetchone()
                role = row[0] if (row and row[0]) else "member"
                cursor.close()
            except Exception:
                role = "member"

            if role == "viewer":
                conn.close()
                return jsonify({"error": "Forbidden: viewers cannot perform actions that consume credits", "code": "ROLE_FORBIDDEN"}), 403

            # Skip credit consumption if this is a progressive search status poll (already paid for)
            is_search_poll = (reason == "search" and bool(request.args.get("jobId")))
            skip_charge = is_search_poll or cost <= 0 or bool(skip_if and skip_if())

            deducted = False
            try:
                if not skip_charge and charge_on_success:
                    from tender_app.credits import get_balance as _balance
                    have = _balance(conn, username)
                    if have < cost:
                        raise InsufficientCredits(have, cost)
                    conn.close()
                    g.credits_waived = False
                    result = fn(*args, **kwargs)
                    if response_status(result) < 400 and not g.get("credits_waived"):
                        cconn = get_db_connection()
                        try:
                            consume_credits(cconn, username, cost, reason, _ref())
                        except InsufficientCredits:
                            # spent elsewhere meanwhile: the result is delivered all the same, and the shortfall logged
                            print(f"[credits] {reason} for {username}: balance ran out while it was made; not charged")
                        finally:
                            cconn.close()
                    return result
                if not skip_charge:
                    ref = _ref()
                    consume_credits(conn, username, cost, reason, ref)
                    deducted = True
                conn.close()
                result = fn(*args, **kwargs)
                # A handler that catches its own error and returns a 5xx did not deliver what was charged for: refund it, the same
                # as when it raises (below). A 4xx (bad input) is not refunded here.
                if deducted and response_status(result) >= 500:
                    try:
                        rconn = get_db_connection()
                        refund_credits(rconn, username, cost, f"refund_{reason}", _ref())
                        rconn.close()
                    except Exception:
                        pass
                    deducted = False
                # Check low balance after success
                if deducted:
                    conn2 = get_db_connection()
                    try:
                        from tender_app.credits import get_balance
                        bal = get_balance(conn2, username)
                        if bal <= LOW_CREDIT_THRESHOLD:
                            send_low_credit(session.get("email", username), bal)
                    finally:
                        conn2.close()
                return result
            except InsufficientCredits as ex:
                conn.close()
                return jsonify({
                    "error": "Insufficient credits",
                    "code": "INSUFFICIENT_CREDITS",
                    "balance": ex.balance,
                    "required": ex.required,
                }), 402
            except Exception:
                if deducted:
                    try:
                        rconn = get_db_connection()
                        refund_credits(rconn, username, cost, f"refund_{reason}", _ref())
                        rconn.close()
                    except Exception:
                        pass
                conn.close()
                raise

        return wrapper

    return decorator
