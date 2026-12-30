"""Live test 30 Dec 2026 (8a85ce6): the login redirect that Cloudflare stored in place of the site's files, Stripe's numbers
in the credit history, and the credits that run out first.
Run: python tests/test_live_fixes_dec30_evening.py (needs the database)."""
import os
import sys
import time
from pathlib import Path

os.environ.setdefault("ENABLE_SCHEDULERS", "0")
os.environ.setdefault("ENABLE_EMAIL_SCHEDULER", "0")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import server  # noqa: E402
from tender_app.blueprints import billing_bp  # noqa: E402
from tender_app.credits import grant_credits  # noqa: E402
from tender_app.db import get_db_connection  # noqa: E402

U = "zz_dec30_evening@example.test"
FILES = ["/pages.css?v=abc123", "/app.js?v=abc123", "/funding.js", "/flags/gb.svg", "/no-such-picture.png", "/no-such-file.js?v=1"]


def clean():
    conn = get_db_connection()
    cur = conn.cursor()
    for t in ("credit_lots", "credit_ledger", "credit_wallet", "subscriptions"):
        cur.execute(f"DELETE FROM {t} WHERE username = %s", (U,))
    conn.commit()
    cur.close()
    conn.close()


def signed_in(app):
    c = app.test_client()
    with c.session_transaction() as s:
        s["logged_in"], s["username"], s["email"], s["last_activity"] = True, U, U, time.time()
    return c


def test_the_login_redirect_is_never_stored(app):
    out = app.test_client()
    for path in FILES:
        r = out.get(path)
        assert r.status_code == 302 and r.headers["Location"].endswith("/login.html"), (path, r.status_code)
        assert r.headers["Cache-Control"] == "no-store", (path, r.headers["Cache-Control"])
    # signed out for being idle: the same redirect
    idle = app.test_client()
    with idle.session_transaction() as s:
        s["logged_in"], s["username"], s["last_activity"] = True, U, time.time() - 400 * 86400
    r = idle.get("/pages.css?v=abc123")
    assert r.status_code == 302 and r.headers["Cache-Control"] == "no-store", (r.status_code, r.headers["Cache-Control"])


def test_the_files_themselves_are_still_kept(app):
    c = signed_in(app)
    for path in ("/pages.css?v=abc123", "/funding.js", "/favicon.svg"):
        r = c.get(path)
        kept = r.headers["Cache-Control"]
        assert r.status_code == 200 and "max-age=" in kept and "public" in kept and "no-store" not in kept, (path, r.status_code, kept)
    if server.STATIC_BUILT:
        assert "immutable" in c.get("/pages.css?v=abc123").headers["Cache-Control"]
    r = c.get("/no-such-file.js?v=1")
    assert r.status_code == 404 and r.headers["Cache-Control"] == "no-store", (r.status_code, r.headers["Cache-Control"])


def test_stripe_numbers_are_not_shown(app):
    rows = [("subscription", "sub_1U6abcDEF234567"), ("subscription_renewal", "in_1U6abcDEF234567"), ("topup", "cs_test_a0k7qDabc"),
            ("proposal", "Retail Data Managed Service"), ("summary", "find_tender:ocds-h6vhtk-07c1c8"), ("summary", "in_house catering")]
    real = billing_bp.get_ledger
    billing_bp.get_ledger = lambda *a, **k: [{"id": i, "delta": 5, "balance_after": 5, "reason": r, "ref_id": ref, "created_at": "2026-12-30"}
                                             for i, (r, ref) in enumerate(rows)]
    try:
        got = [h["tender"] for h in signed_in(app).get("/api/billing/history").get_json()["history"]]
    finally:
        billing_bp.get_ledger = real
    assert got == ["", "", "", "Retail Data Managed Service", "find_tender:ocds-h6vhtk-07c1c8", "in_house catering"], got


def test_the_account_says_which_credits_run_out_first(app):
    conn = get_db_connection()
    grant_credits(conn, U, 40, "topup", "cs_test_zz")
    conn.close()
    nxt = signed_in(app).get("/api/me").get_json()["next_expiry"]
    assert nxt["amount"] == 40 and nxt["expires_at"][:2] == "20", nxt


if __name__ == "__main__":
    clean()
    application = server.create_app()
    try:
        for name, fn in list(globals().items()):
            if name.startswith("test_"):
                fn(application)
                print("ok:", name)
    finally:
        clean()
    print("ALL PASSED")
