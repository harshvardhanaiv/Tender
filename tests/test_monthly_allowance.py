"""Live test 31 Dec 2026: Billing said "1,500 of 1,500" of the monthly allowance was left four months after the last monthly
credits, because it was worked out from the whole balance. It now follows the plan's credits themselves.
Run: python tests/test_monthly_allowance.py (needs the database)."""
import os
import sys
import time
from datetime import date, timedelta
from pathlib import Path

os.environ.setdefault("ENABLE_SCHEDULERS", "0")
os.environ.setdefault("ENABLE_EMAIL_SCHEDULER", "0")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import server  # noqa: E402
from tender_app.credits import consume_credits, get_monthly_allowance, grant_credits  # noqa: E402
from tender_app.db import get_db_connection  # noqa: E402

U = "zz_monthly_allowance@example.test"


def sql(query, args=()):
    conn = get_db_connection()
    cur = conn.cursor()
    cur.execute(query, args)
    conn.commit()
    cur.close()
    conn.close()


def clean():
    for t in ("credit_lots", "credit_ledger", "credit_wallet", "subscriptions"):
        sql(f"DELETE FROM {t} WHERE username = %s", (U,))


def add(amount, reason, days_ago=0):
    """Credits added `days_ago` days back, in the ledger and as a lot"""
    conn = get_db_connection()
    grant_credits(conn, U, amount, reason, "zz")
    cur = conn.cursor()
    for table, col, order in (("credit_ledger", "created_at", "id"), ("credit_lots", "granted_at", "id")):
        cur.execute(f"UPDATE {table} SET {col} = {col} - (%s * INTERVAL '1 day') "
                    f"WHERE id = (SELECT max({order}) FROM {table} WHERE username = %s)", (days_ago, U))
    cur.execute("UPDATE credit_lots SET expires_at = granted_at + INTERVAL '90 days' "
                "WHERE id = (SELECT max(id) FROM credit_lots WHERE username = %s)", (U,))
    conn.commit()
    cur.close()
    conn.close()


def spend(amount):
    conn = get_db_connection()
    consume_credits(conn, U, amount, "summary", "zz")
    conn.close()


def now():
    conn = get_db_connection()
    try:
        return get_monthly_allowance(conn, U)
    finally:
        conn.close()


def test_only_the_plans_own_credits_count(_app):
    assert now() is None
    for reason in ("pack_purchase", "admin_grant", "refund_summary", "free_trial"):
        add(700, reason)
    assert now() is None, now()


def test_what_is_left_of_this_months_credits(_app):
    add(500, "subscription_renewal", 3)
    assert (now()["received"], now()["left"], now()["current"]) == (500, 500, True), now()
    spend(120)
    assert (now()["received"], now()["left"]) == (500, 380), now()
    add(5000, "pack_purchase")
    assert (now()["received"], now()["left"]) == (500, 380), "a top-up does not fill the allowance"


def test_older_credits_are_spent_first(_app):
    add(100, "pack_purchase", 60)
    add(500, "subscription_renewal", 3)
    spend(130)
    assert now()["left"] == 470, now()


def test_only_the_newest_month(_app):
    add(500, "subscription_start", 33)
    add(500, "subscription_renewal", 2)
    assert (now()["received"], now()["left"]) == (500, 500), now()


def test_an_upgrade_adds_to_its_month(_app):
    add(500, "subscription_start", 20)
    add(1000, "subscription_upgrade", 10)
    got = now()
    assert (got["received"], got["left"], got["current"]) == (1500, 1500, True), got
    clean()
    add(500, "subscription_start", 85)  # its renewals never came
    add(1000, "subscription_upgrade", 10)
    assert now()["received"] == 1000, now()


def test_an_old_plan_switch_counts_as_plan_credits(_app):
    add(500, "subscription_start", 140)
    add(1500, "plan_switch", 132)
    got = now()
    assert (got["received"], got["left"], got["current"]) == (1500, 0, False), got
    assert abs((date.fromisoformat(got["added_on"]) - (date.today() - timedelta(days=132))).days) <= 1, got


def test_a_missing_renewal_is_said(app):
    sql("INSERT INTO subscriptions (username, plan, status, monthly_credits) VALUES (%s, 'advance', 'active', 1500)", (U,))
    add(1500, "subscription_start", 132)
    add(5069, "admin_grant")
    c = app.test_client()
    with c.session_transaction() as s:
        s["logged_in"], s["username"], s["email"], s["last_activity"] = True, U, U, time.time()
    got = c.get("/api/me").get_json()
    assert got["plan"] == "advance" and got["balance"] == 5069, got
    m = got["monthly_allowance"]
    assert m["current"] is False and m["received"] == 1500 and m["left"] == 0, m
    assert abs((date.fromisoformat(m["added_on"]) - (date.today() - timedelta(days=132))).days) <= 1, m
    sql("DELETE FROM credit_ledger WHERE username = %s", (U,))
    assert c.get("/api/me").get_json()["monthly_allowance"] is None
    add(1500, "subscription_renewal")
    assert c.get("/api/me").get_json()["monthly_allowance"]["current"] is True
    sql("UPDATE subscriptions SET plan = 'free' WHERE username = %s", (U,))
    assert c.get("/api/me").get_json()["monthly_allowance"] is None, "nothing to say on the free plan"


if __name__ == "__main__":
    application = server.create_app()
    try:
        for name, fn in list(globals().items()):
            if name.startswith("test_"):
                clean()
                fn(application)
                print("ok:", name)
    finally:
        clean()
    print("ALL PASSED")
