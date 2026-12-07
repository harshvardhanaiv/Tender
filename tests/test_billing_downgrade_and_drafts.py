"""Downgrades wait for the period end and can be undone, webhooks handle real Stripe objects,
and bid drafts save. Stripe is faked; nothing leaves the machine.
Run: python tests/test_billing_downgrade_and_drafts.py (needs the db container)."""
import os
import sys
import time
from pathlib import Path
from types import SimpleNamespace

os.environ["ENABLE_SCHEDULERS"] = "0"
os.environ["ENABLE_EMAIL_SCHEDULER"] = "0"
os.environ["STRIPE_WEBHOOK_SECRET"] = "whsec_test"

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import stripe  # noqa: E402

from tender_app import billing  # noqa: E402
from tender_app.credits import get_balance  # noqa: E402
from tender_app.db import get_db_connection  # noqa: E402
from tender_app.db_ext import run_saas_migrations  # noqa: E402

U = "zz_billing_probe@example.test"
SOLO = billing._plan_catalog()["standard_monthly"]["price_id"]
TEAMS = billing._plan_catalog()["advance_monthly"]["price_id"]
PERIOD_END = int(time.time()) + 20 * 86400


def obj(data):
    return stripe.StripeObject.construct_from(data, "sk_test_fake")


class FakeSubscriptions:
    def __init__(self):
        self.sub = {
            "id": "sub_zz_1", "status": "active", "metadata": {"username": U, "plan": "advance"},
            "items": {"data": [{"id": "si_1", "current_period_end": PERIOD_END,
                                "price": {"id": TEAMS, "recurring": {"interval": "month"}}}]},
        }

    def retrieve(self, _id):
        return obj(self.sub)

    def list(self, **_):
        return SimpleNamespace(data=[obj(self.sub)])

    def modify(self, _id, items, proration_behavior, metadata):
        assert proration_behavior == "none"
        self.sub["items"]["data"][0]["price"]["id"] = items[0]["price"]
        self.sub["metadata"] = {k: v for k, v in metadata.items() if v != ""}


def no_checkout(**_):
    raise AssertionError("Checkout must not open: it would charge again")


subs = FakeSubscriptions()
fake = SimpleNamespace(
    Subscription=subs,
    Customer=SimpleNamespace(retrieve=lambda _id: SimpleNamespace(address={"country": "GB"})),
    Invoice=SimpleNamespace(list=lambda **_: SimpleNamespace(data=[])),
    checkout=SimpleNamespace(Session=SimpleNamespace(create=no_checkout)),
    Webhook=None,
)
billing._stripe_client = lambda: fake


def row(conn):
    cur = conn.cursor()
    cur.execute("SELECT plan, monthly_credits FROM subscriptions WHERE username = %s", (U,))
    found = cur.fetchone()
    cur.close()
    return tuple(found)


def clean(conn):
    cur = conn.cursor()
    for table in ("subscriptions", "credit_lots", "credit_ledger", "credit_wallet", "generated_proposals", "users"):
        cur.execute(f"DELETE FROM {table} WHERE username = %s", (U,))
    cur.execute("DELETE FROM stripe_events WHERE event_id LIKE 'zz_evt_%'")
    conn.commit()
    cur.close()


def send(event_id, etype, data):
    event = obj({"id": event_id, "type": etype, "data": {"object": data}})
    fake.Webhook = SimpleNamespace(construct_event=lambda *_: event)
    result = billing.handle_webhook(b"{}", "sig", get_db_connection)
    assert result["ok"], result


def main():
    conn = get_db_connection()
    run_saas_migrations(conn)
    clean(conn)
    try:
        cur = conn.cursor()
        cur.execute(
            "INSERT INTO subscriptions (username, stripe_customer_id, stripe_subscription_id, plan, status, monthly_credits) "
            "VALUES (%s, 'cus_zz', 'sub_zz_1', 'advance', 'active', 1500)", (U,))
        conn.commit()
        cur.close()

        # Downgrade: scheduled, the old plan stays.
        url = billing.create_checkout_session(conn, U, U, "standard_monthly")
        assert "billing_downgraded=1" in url, url
        status = billing.get_billing_status(conn, U)
        assert status["plan"] == "advance"
        assert status["pending_change"] == {"plan": "standard", "date": billing._day(PERIOD_END)}, status
        send("zz_evt_1", "customer.subscription.updated", subs.sub)
        assert row(conn) == ("advance", 1500), row(conn)
        print("ok: downgrade waits for the period end")

        # Undo, without opening Checkout.
        url = billing.create_checkout_session(conn, U, U, "advance_monthly")
        assert "billing_kept=1" in url, url
        assert billing.get_billing_status(conn, U)["pending_change"] is None
        print("ok: the scheduled change can be undone")

        # The date arrives.
        billing.create_checkout_session(conn, U, U, "standard_monthly")
        subs.sub["metadata"]["downgrade_at"] = str(int(time.time()) - 60)
        send("zz_evt_2", "customer.subscription.updated", subs.sub)
        assert row(conn) == ("standard", 500), row(conn)
        print("ok: downgrade takes effect at the period end")

        # Cancelling the subscription an upgrade replaced leaves the current one alone.
        send("zz_evt_3", "customer.subscription.deleted",
             {"id": "sub_zz_old", "status": "canceled", "metadata": {"username": U, "plan": "advance"}})
        assert row(conn) == ("standard", 500), row(conn)
        print("ok: an old subscription does not overwrite the new one")

        # Renewal credits only: the first invoice is already covered by Checkout.
        before = get_balance(conn, U)
        send("zz_evt_4", "invoice.paid", {"id": "in_1", "billing_reason": "subscription_create", "subscription": "sub_zz_1"})
        assert get_balance(conn, U) == before
        send("zz_evt_5", "invoice.paid", {"id": "in_2", "billing_reason": "subscription_cycle",
                                          "parent": {"subscription_details": {"subscription": "sub_zz_1"}}})
        assert get_balance(conn, U) == before + 500, get_balance(conn, U)
        print("ok: renewal adds credits once")

        # Bid drafts: save, save again, read back. A title can stand in for a missing notice id.
        import server

        client = server.create_app().test_client()
        with client.session_transaction() as s:
            s["logged_in"] = True
            s["username"] = U
            s["last_activity"] = time.time()
        headers = {"X-CSRF-Token": client.get("/api/me").get_json()["csrf_token"]}
        key = "find_tender:" + "x" * 400
        for text in ("first", "second"):
            saved = client.post("/api/proposals/save", json={"tender_key": key, "proposal": {"text": text}}, headers=headers)
            assert saved.status_code == 200, saved.get_json()
        latest = client.get("/api/proposals/latest", query_string={"tender_key": key}).get_json()
        assert latest["proposal"] == {"text": "second"}, latest
        print("ok: bid drafts save and update")
    finally:
        clean(conn)
        conn.close()
    print("ALL PASSED")


if __name__ == "__main__":
    main()
