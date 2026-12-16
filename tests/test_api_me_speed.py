"""16 Dec 2026, live: /api/me took 5 s and /api/recent-searches up to 5 s.
- /api/me no longer asks Stripe for the latest invoice, and reuses the subscription details for a few minutes; a
  webhook, a cancel or the Billing page (which still reads Stripe every time) refreshes them.
- A search's results are written to its cache in one batch, and an existing cached tender keeps its first-seen date.
- Every API answer carries a Server-Timing header with the time the app itself spent.
Stripe is faked; nothing leaves the machine.
Run: python tests/test_api_me_speed.py (needs the database)."""
import os
import sys
import time
from pathlib import Path
from types import SimpleNamespace

os.environ.setdefault("ENABLE_SCHEDULERS", "0")
os.environ.setdefault("ENABLE_EMAIL_SCHEDULER", "0")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import stripe  # noqa: E402

import server  # noqa: E402
from tender_app import billing  # noqa: E402
from tender_app.db import get_db_connection  # noqa: E402
from tender_app.saved_search_cache import sync_search_cache_from_rows  # noqa: E402

U = "zz_api_me_speed@example.test"
CALLS = {"subs": 0, "invoices": 0}


def _sub():
    return stripe.StripeObject.construct_from({
        "id": "sub_zz_speed", "status": "active", "metadata": {"username": U, "plan": "standard"},
        "items": {"data": [{"id": "si_1", "current_period_end": int(time.time()) + 86400,
                            "price": {"id": "price_zz", "recurring": {"interval": "year"}}}]},
    }, "sk_test_fake")


def _list_subs(**_):
    CALLS["subs"] += 1
    return SimpleNamespace(data=[_sub()])


def _list_invoices(**_):
    CALLS["invoices"] += 1
    return SimpleNamespace(data=[])


fake = SimpleNamespace(Subscription=SimpleNamespace(list=_list_subs), Invoice=SimpleNamespace(list=_list_invoices))


def sql(query, args=()):
    conn = get_db_connection()
    cur = conn.cursor()
    cur.execute(query, args)
    rows = cur.fetchall() if cur.description else []
    conn.commit()
    cur.close()
    conn.close()
    return rows


def client():
    c = server.create_app().test_client()
    with c.session_transaction() as s:
        s["logged_in"] = True
        s["username"] = U
        s["email"] = U
        s["last_activity"] = time.time()
    return c


def clean():
    sql("DELETE FROM recent_search_cache WHERE recent_search_id IN (SELECT id FROM recent_searches WHERE username = %s)", (U,))
    for table in ("recent_searches", "subscriptions", "credit_lots", "credit_ledger", "credit_wallet"):
        sql(f"DELETE FROM {table} WHERE username = %s", (U,))


def test_api_me_does_not_wait_on_stripe():
    real = billing._stripe_client
    billing._stripe_client = lambda: fake
    billing.forget_subscription_cache()
    try:
        clean()
        sql("INSERT INTO subscriptions (username, plan, status, monthly_credits, stripe_customer_id) "
            "VALUES (%s, 'standard', 'active', 500, 'cus_zz_speed')", (U,))
        c = client()
        CALLS.update(subs=0, invoices=0)
        for _ in range(3):
            me = c.get("/api/me")
            assert me.status_code == 200, me.get_json()
            assert me.get_json()["billing_interval"] == "year"
            assert me.headers.get("Server-Timing", "").startswith("app;dur="), dict(me.headers)
        assert CALLS == {"subs": 1, "invoices": 0}, CALLS
        print("ok: three /api/me calls ask Stripe once, and never for an invoice")

        status = c.get("/api/billing/status")
        assert status.status_code == 200, status.get_json()
        assert CALLS == {"subs": 2, "invoices": 1}, CALLS
        print("ok: the Billing page still reads Stripe every time")

        billing.forget_subscription_cache()  # what a webhook, a cancel and a confirmed checkout do
        c.get("/api/me")
        assert CALLS["subs"] == 3, CALLS
        print("ok: after a change /api/me reads Stripe again")
    finally:
        billing._stripe_client = real
        billing.forget_subscription_cache()
        clean()


def test_webhook_drops_kept_subscriptions():
    billing._sub_cache["cus_zz_other"] = (time.monotonic(), {"active": True})
    real = billing._stripe_client
    event = {"id": "zz_evt_speed_1", "type": "checkout.session.expired", "data": {"object": {"id": "cs_zz"}}}
    billing._stripe_client = lambda: SimpleNamespace(Webhook=SimpleNamespace(construct_event=lambda *a: event))
    os.environ["STRIPE_WEBHOOK_SECRET"] = os.environ.get("STRIPE_WEBHOOK_SECRET") or "whsec_test"
    try:
        out = billing.handle_webhook(b"{}", "sig", get_db_connection)
        assert out.get("ok"), out
        assert "cus_zz_other" not in billing._sub_cache
        print("ok: a Stripe webhook drops the kept subscription details")
    finally:
        billing._stripe_client = real
        sql("DELETE FROM stripe_events WHERE event_id = 'zz_evt_speed_1'")


def test_cache_sync_is_one_batch_and_keeps_first_seen():
    clean()
    try:
        sid = sql("INSERT INTO recent_searches (username, query, scope) VALUES (%s, 'cleaning', 'all') RETURNING id", (U,))[0][0]
        rows = [{"title": f"Tender {i}", "url": f"https://example.test/t/{i}", "source": "find_tender",
                 "notice_id": f"zz-{i}"} for i in range(450)]
        first = sync_search_cache_from_rows(get_db_connection, sid, rows[:300], search_type="recent", username=U)
        assert first["ok"] and first["new_count"] == 300 and first["updated_count"] == 0, first
        seen_before = dict(sql("SELECT tender_id, first_seen_at FROM recent_search_cache WHERE recent_search_id = %s", (sid,)))
        time.sleep(0.05)
        rows[0]["title"] = "Tender 0 (changed)"
        second = sync_search_cache_from_rows(get_db_connection, sid, rows, search_type="recent", username=U)
        assert second["new_count"] == 150 and second["updated_count"] == 300 and second["total_active"] == 450, second
        after = sql("SELECT tender_id, first_seen_at, last_confirmed_at, tender_data FROM recent_search_cache "
                    "WHERE recent_search_id = %s", (sid,))
        assert len(after) == 450
        for tid, first_seen, last_confirmed, data in after:
            if tid in seen_before:
                assert first_seen == seen_before[tid], (tid, first_seen, seen_before[tid])
                assert last_confirmed > first_seen
        assert any("Tender 0 (changed)" in d for *_x, d in after)
        assert sql("SELECT last_refreshed_at IS NOT NULL FROM recent_searches WHERE id = %s", (sid,))[0][0]
        print("ok: 450 rows written in batches; existing ones keep their first-seen date and get the new data")
    finally:
        clean()


if __name__ == "__main__":
    test_api_me_does_not_wait_on_stripe()
    test_webhook_drops_kept_subscriptions()
    test_cache_sync_is_one_batch_and_keeps_first_seen()
    print("ALL PASSED")
