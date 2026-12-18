"""AIV Support Portal: the panel's signed token, the one-time user sync and the signed webhook.

No call leaves this machine: the portal is replaced by a fake that records what Tender sends.
Run: python tests/test_support_portal.py (needs the database)."""
import json
import os
import sys
import time
from pathlib import Path

os.environ.setdefault("ENABLE_SCHEDULERS", "0")
os.environ.setdefault("ENABLE_EMAIL_SCHEDULER", "0")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import server  # noqa: E402
from tender_app import support_portal as sp  # noqa: E402
from tender_app import messages as mc  # noqa: E402
from tender_app.db import get_db_connection  # noqa: E402

REAL_POST = sp.requests.post

ROOT = Path(__file__).resolve().parent.parent
U = "zz_support_portal@example.test"
KEY = "test-key-not-real-0001"
SECRET = "test-secret-not-real-0001"
ADMIN = "zz_support_admin@example.test"


def sql(query, args=(), fetch=False):
    conn = get_db_connection()
    cur = conn.cursor()
    cur.execute(query, args)
    out = cur.fetchall() if fetch else None
    conn.commit()
    cur.close()
    conn.close()
    return out


class FakeResponse:
    def __init__(self, status, data):
        self.status_code = status
        self._data = data

    def json(self):
        return self._data


class FakePortal:
    """Stands in for requests.post: records each call, answers like the portal."""

    def __init__(self):
        self.calls = []
        self.fail_sync = False
        self.fail_token = False

    def __call__(self, url, json=None, timeout=None, headers=None):  # noqa: A002 - requests' own name
        self.calls.append({"url": url, "json": json, "headers": headers or {}})
        if url.endswith("/api/external/users/sync"):
            return FakeResponse(500, {"success": False, "error": "down"}) if self.fail_sync else FakeResponse(200, {"success": True})
        if url.endswith("/api/external/embed-token"):
            if self.fail_token:
                return FakeResponse(401, {"success": False, "error": "bad key"})
            return FakeResponse(200, {"success": True, "token": "jwt.part+two/three", "tenant_slug": "tender", "expires_in": 900})
        return FakeResponse(404, {})

    def paths(self):
        return [c["url"].rsplit("/api/external", 1)[1] for c in self.calls]


def setup(fake):
    os.environ.update({"SUPPORT_API_KEY": KEY, "SUPPORT_WEBHOOK_SECRET": SECRET, "SUPPORT_ADMIN_EMAIL": ADMIN,
                       "SUPPORT_BASE_URL": "https://support.example.test"})
    for k in ("SUPPORT_TENANT_SLUG", "SUPPORT_TENANT_NAME", "SUPPORT_TICKET_PREFIX", "SUPPORT_LINK_AIV_AGENTS"):
        os.environ.pop(k, None)
    sp.requests.post = fake
    conn = get_db_connection()
    cur = conn.cursor()
    sp.ensure_schema(cur)
    mc.ensure_schema(cur)
    conn.commit()
    cur.close()
    conn.close()
    sql("DELETE FROM support_portal_users WHERE username = %s", (U,))
    sql("DELETE FROM support_portal_state WHERE key = 'admin_synced'")
    sql("DELETE FROM support_tickets WHERE ticket_number LIKE 'TEND-T%%'")
    sql("DELETE FROM support_webhook_events WHERE event_id LIKE 'evt_test_%%'")
    sql("DELETE FROM user_messages WHERE username = %s", (U,))
    sql("DELETE FROM users WHERE username = %s", (U,))
    sql("INSERT INTO users (username, password_hash) VALUES (%s, 'x')", (U,))
    return sql("SELECT id FROM users WHERE username = %s", (U,), fetch=True)[0][0]


def teardown():
    sp.requests.post = REAL_POST   # sp.requests is the requests module itself: put it back for everything else
    for k in ("SUPPORT_API_KEY", "SUPPORT_WEBHOOK_SECRET", "SUPPORT_ADMIN_EMAIL", "SUPPORT_BASE_URL"):
        os.environ.pop(k, None)
    sql("DELETE FROM support_portal_users WHERE username = %s", (U,))
    sql("DELETE FROM support_portal_state WHERE key = 'admin_synced'")
    sql("DELETE FROM user_messages WHERE username = %s", (U,))
    sql("DELETE FROM users WHERE username = %s", (U,))


def client(logged_in=True):
    c = server.create_app().test_client()
    if logged_in:
        with c.session_transaction() as s:
            s["logged_in"] = True
            s["username"] = U
            s["email"] = U
            s["last_activity"] = time.time()
    return c


def post_event(c, payload, secret=SECRET, ts=None, event_id=None, sign=True):
    raw = json.dumps(payload).encode("utf-8")
    ts = int(time.time()) if ts is None else ts
    headers = {"Content-Type": "application/json", "X-Webhook-Timestamp": str(ts),
               "X-Webhook-Id": event_id or payload.get("id", "")}
    if sign:
        headers["X-Webhook-Signature"] = sp.sign(secret, ts, raw)
    return c.post("/api/webhooks/ticketing", data=raw, headers=headers)


# ── the panel ───────────────────────────────────────────────────────────────────────────────────────────────────────

def test_context_says_embed_and_names_no_one():
    fake = FakePortal()
    setup(fake)
    try:
        d = client().get("/api/support/context").get_json()
        assert d["enabled"] is True and d["mode"] == "embed", d
        assert d["host"] == "https://support.example.test"
        assert "email" not in d and "name" not in d and KEY not in json.dumps(d)
        assert client(False).get("/api/support/context").status_code == 401
    finally:
        teardown()


def test_token_route_syncs_once_and_never_returns_the_key():
    fake = FakePortal()
    uid = setup(fake)
    try:
        c = client()
        r = c.get("/api/support/embed-token")
        assert r.status_code == 200, r.data
        d = r.get_json()
        assert d["ok"] and d["expires_in"] == 900
        # the token is escaped in the address
        assert d["url"] == "https://support.example.test/embed?token=jwt.part%2Btwo%2Fthree", d["url"]
        assert KEY not in r.get_data(as_text=True)
        assert "no-store" in (r.headers.get("Cache-Control") or ""), r.headers.get("Cache-Control")
        assert fake.paths() == ["/users/sync", "/embed-token"], fake.paths()
        sync, tok = fake.calls[0]["json"], fake.calls[1]["json"]
        assert all(c_["headers"].get("X-API-Key") == KEY for c_ in fake.calls)
        assert sync["tenantSlug"] == "tender" and sync["tenantName"] == "Tender" and sync["ticketPrefix"] == "TEND"
        assert sync["adminEmail"] == ADMIN and "linkAivAgents" not in sync
        assert sync["users"] == [{"email": U, "firstName": sync["users"][0]["firstName"], "lastName": sync["users"][0]["lastName"],
                                  "user_type": "customer_user", "externalId": f"tender-u-{uid}"}]
        assert tok["tenantSlug"] == "tender" and tok["email"] == U and tok["externalId"] == f"tender-u-{uid}"
        assert tok["expiresInSeconds"] == 900
        # second open: no second sync, and the admin is never sent again
        fake.calls.clear()
        assert c.get("/api/support/embed-token").status_code == 200
        assert fake.paths() == ["/embed-token"]
        sql("DELETE FROM support_portal_users WHERE username = %s", (U,))
        fake.calls.clear()
        c.get("/api/support/embed-token")
        assert "adminEmail" not in fake.calls[0]["json"]
    finally:
        teardown()


def test_failed_sync_is_tried_again_and_token_still_comes():
    fake = FakePortal()
    fake.fail_sync = True
    setup(fake)
    try:
        c = client()
        assert c.get("/api/support/embed-token").status_code == 200
        assert not sql("SELECT 1 FROM support_portal_users WHERE username = %s", (U,), fetch=True)
        fake.fail_sync = False
        fake.calls.clear()
        c.get("/api/support/embed-token")
        assert fake.paths() == ["/users/sync", "/embed-token"]
        # the admin was not recorded as sent while the sync failed, so it went with this one
        assert fake.calls[0]["json"].get("adminEmail") == ADMIN
    finally:
        teardown()


def test_portal_refusal_is_a_plain_message():
    fake = FakePortal()
    fake.fail_token = True
    setup(fake)
    try:
        r = client().get("/api/support/embed-token")
        assert r.status_code == 502
        body = r.get_data(as_text=True)
        assert "try again" in body and KEY not in body and "bad key" not in body
        assert client(False).get("/api/support/embed-token").status_code == 401
    finally:
        teardown()


def test_not_set_up_keeps_the_older_widget():
    os.environ.pop("SUPPORT_API_KEY", None)
    d = client().get("/api/support/context").get_json()
    assert d.get("mode") in ("widget", None)
    assert client().get("/api/support/embed-token").status_code == 503


# ── the webhook ─────────────────────────────────────────────────────────────────────────────────────────────────────

def test_signature_rules():
    raw = b'{"event":"ticket.created"}'
    now = 1_800_000_000
    good = sp.sign(SECRET, now, raw)
    assert sp.verify_signature(SECRET, str(now), raw, good, now=now)
    assert sp.verify_signature(SECRET, str(now), raw, good[7:], now=now)        # without "sha256="
    assert not sp.verify_signature(SECRET, str(now), raw + b" ", good, now=now)  # body changed
    assert not sp.verify_signature("other", str(now), raw, good, now=now)        # wrong secret
    assert not sp.verify_signature(SECRET, str(now), raw, good, now=now + 301)   # too old: a replay
    assert not sp.verify_signature(SECRET, "", raw, good, now=now)              # no timestamp
    assert not sp.verify_signature("", str(now), raw, good, now=now)            # not set up


def test_webhook_checks_signature_without_session_or_csrf():
    fake = FakePortal()
    setup(fake)
    try:
        c = client(False)
        p = {"id": "evt_test_sig", "event": "ticket.created", "data": {"ticket_number": "TEND-T1", "subject": "x",
                                                                         "requester": {"email": U}}}
        assert post_event(c, p, sign=False).status_code == 401
        assert post_event(c, p, secret="wrong").status_code == 401
        assert post_event(c, p, ts=int(time.time()) - 3600).status_code == 401
        r = post_event(c, p)
        assert r.status_code == 200, r.data
        bad = c.post("/api/webhooks/ticketing", data=b"[1]", headers={
            "X-Webhook-Timestamp": str(int(time.time())), "X-Webhook-Signature": sp.sign(SECRET, int(time.time()), b"[1]")})
        assert bad.status_code == 400
    finally:
        teardown()


def test_events_reach_messages_once():
    fake = FakePortal()
    uid = setup(fake)
    try:
        c = client(False)
        req = {"email": "someone-else@example.test", "external_id": f"tender-u-{uid}"}
        created = {"id": "evt_test_1", "event": "ticket.created",
                   "data": {"ticket_number": "TEND-T2", "subject": "Cannot export", "status": "OPEN", "requester": req}}
        assert post_event(c, created).get_json() == {"received": True, "duplicate": False}
        # the portal's retry of the same event changes nothing
        assert post_event(c, created).get_json()["duplicate"] is True
        rows = sql("SELECT title, body, action_json FROM user_messages WHERE username = %s", (U,), fetch=True)
        assert len(rows) == 1 and rows[0][0] == "Support ticket TEND-T2 opened" and rows[0][1] == "Cannot export"
        assert json.loads(rows[0][2]) == {"type": "support", "label": "Open support"}
        # the user's own reply is not news to them
        mine = {"id": "evt_test_2", "event": "message.created",
                "data": {"ticket_number": "TEND-T2", "sender_type": "customer", "body": "hi", "requester": req}}
        post_event(c, mine)
        assert sql("SELECT title FROM user_messages WHERE username = %s", (U,), fetch=True)[0][0] == "Support ticket TEND-T2 opened"
        reply = {"id": "evt_test_3", "event": "message.created",
                 "data": {"ticket_number": "TEND-T2", "is_agent": True, "sender_type": "agent", "sender_name": "Parth",
                          "body": "Please try again.", "attachment_names": ["notes.pdf"], "requester": req}}
        post_event(c, reply)
        rows = sql("SELECT title, body, severity, read_at FROM user_messages WHERE username = %s", (U,), fetch=True)
        # one message per ticket, updated and unread again
        assert len(rows) == 1
        assert rows[0][0] == "Support replied on TEND-T2" and rows[0][2] == "warn" and rows[0][3] is None
        assert rows[0][1] == "Parth: Please try again. (Attached: notes.pdf)"
        done = {"id": "evt_test_4", "event": "ticket.status_changed",
                "data": {"ticket_number": "TEND-T2", "status": "RESOLVED", "requester": {"email": U}}}
        post_event(c, done)
        assert sql("SELECT title FROM user_messages WHERE username = %s", (U,), fetch=True)[0][0] == "TEND-T2 is now resolved"
        t = sql("SELECT username, subject, status FROM support_tickets WHERE ticket_number = 'TEND-T2'", fetch=True)[0]
        assert t == (U, "Cannot export", "RESOLVED")
        # an event that names no Tender user is stored, and nobody is told
        stranger = {"id": "evt_test_5", "event": "ticket.created",
                    "data": {"ticket_number": "TEND-T3", "requester": {"email": "nobody@example.test"}}}
        assert post_event(c, stranger).status_code == 200
    finally:
        sql("DELETE FROM support_tickets WHERE ticket_number LIKE 'TEND-T%%'")
        sql("DELETE FROM support_webhook_events WHERE event_id LIKE 'evt_test_%%'")
        teardown()


def test_event_wording():
    m = sp.event_message({"event": "ticket.assigned", "data": {"ticket_number": "TEND-9", "agent": {"name": "Parth Barot"}}})
    assert m["title"] == "TEND-9: Parth Barot is looking at your ticket"
    m = sp.event_message({"event": "analysis.completed", "data": {"ticket_number": "TEND-9", "root_cause": "Heap full",
                                                                  "suggested_fix": "Raise -Xmx"}})
    assert m["body"] == "Cause: Heap full. Suggested fix: Raise -Xmx."
    assert sp.event_message({"event": "something.new", "data": {}}) is None
    assert sp.user_id_from_external("tender-u-42") == 42 and sp.user_id_from_external("outreach-u-1") is None


def test_page_side():
    js = (ROOT / "web" / "support-widget.js").read_text(encoding="utf-8")
    assert "/api/support/embed-token" in js
    assert "X-API-Key" not in js and "SUPPORT_API_KEY=" not in js
    # the server lets the portal in without a session or a CSRF token
    src = (ROOT / "server.py").read_text(encoding="utf-8")
    assert '"/api/webhooks/ticketing"' in src
    assert '"/api/webhooks/ticketing"' in (ROOT / "tender_app" / "security.py").read_text(encoding="utf-8")


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            print("ok", name)
