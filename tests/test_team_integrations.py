"""Run: python tests/test_team_integrations.py   (plain asserts; the API part needs the dev database, skips itself without one)

Team workspace, calendar feed, CSV export and webhook rules, through the real Flask app as throwaway users (zz_team_*)."""
import os
import sys
import time
import uuid
from datetime import date, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.environ["ENABLE_EMAIL_SCHEDULER"] = "0"
os.environ["ENABLE_SCHEDULERS"] = "0"

RUN = uuid.uuid4().hex[:8]
OWNER, MEMBER, VIEWER, OUTSIDER = (f"zz_team_{RUN}_{n}" for n in ("owner", "member", "viewer", "outsider"))
CSRF = "test-csrf-token"
H = {"X-CSRF-Token": CSRF}


def client(app, user):
    c = app.test_client()
    with c.session_transaction() as s:
        s.update(logged_in=True, username=user, email=f"{user}@test.invalid", last_activity=time.time(), csrf_token=CSRF)
    return c


def test_pure():
    from tender_app import integrations as ig
    from tender_app import teams as tm
    assert ig.parse_deadline("2026-12-01T12:00:00") == date(2026, 12, 1)
    assert ig.parse_deadline("01/12/2026 noon") == date(2026, 12, 1)            # UK day first
    assert ig.parse_deadline("Tue, 01 Dec 2026 12:00") == date(2026, 12, 1)
    assert ig.parse_deadline("1st December 2026") == date(2026, 12, 1)
    for bad in (None, "", "soon", "2026-13-45", "31/02/2026"):
        assert ig.parse_deadline(bad) is None, bad
    ics = ig.build_ics([
        {"tender_key": "a", "title": "Cleaning, grounds; \"x\"", "submission_deadline": "2026-12-01", "stage": "bidding"},
        {"tender_key": "b", "title": "No date", "submission_deadline": "TBC"},
    ], now=datetime(2026, 1, 1))
    assert ics.count("BEGIN:VEVENT") == 1 and "DTSTART;VALUE=DATE:20261201" in ics and "DTEND;VALUE=DATE:20261202" in ics, ics
    assert "Cleaning\\, grounds\\; " in ics and ics.endswith("\r\n") and all(len(l.encode()) <= 75 for l in ics.split("\r\n"))
    long = ig.build_ics([{"tender_key": "c", "title": "é" * 200, "submission_deadline": "2026-12-01"}])
    assert all(len(l.encode()) <= 75 for l in long.split("\r\n"))
    csv_text = ig.build_csv([{"title": "=HYPERLINK(\"http://x\")", "estimated_value": "£1.2m", "submission_deadline": "2026-12-01",
                              "stage": "won", "contracting_authority": "Leeds"}], "salesforce")
    assert "'=HYPERLINK" in csv_text and "Closed Won" in csv_text and ",1200000," in csv_text and "2026-12-01" in csv_text, csv_text
    assert ig.build_csv([], "nonsense").lstrip("﻿").startswith("Title,Buyer")
    pub = lambda *a, **k: [(0, 0, 0, "", ("93.184.216.34", 443))]
    assert ig.check_webhook_url("https://hooks.example.com/x", resolve=pub) is None
    for bad in ("http://hooks.example.com/x", "https://user:pw@hooks.example.com/", "https://hooks.example.com:8443/", "ftp://x", "", "https:///x"):
        assert ig.check_webhook_url(bad, resolve=pub), bad
    for ip in ("127.0.0.1", "10.0.0.5", "192.168.1.1", "169.254.169.254", "::1", "0.0.0.0"):
        priv = lambda *a, _ip=ip, **k: [(0, 0, 0, "", (_ip, 443))]
        assert ig.check_webhook_url("https://evil.example.com/", resolve=priv), ip
    mixed = lambda *a, **k: [(0, 0, 0, "", ("93.184.216.34", 443)), (0, 0, 0, "", ("10.0.0.1", 443))]
    assert ig.check_webhook_url("https://evil.example.com/", resolve=mixed)    # one private answer is enough to refuse
    assert tm.clean_role("OWNER") is None and tm.clean_role(" Viewer ") == "viewer"
    assert tm.can_write("member") and not tm.can_write("viewer") and tm.is_admin("admin") and not tm.is_admin("member")
    assert tm.clean_due("2026-02-30") is None and tm.clean_due("2026-02-03") == date(2026, 2, 3)


def run_api():
    from server import create_app
    from tender_app.db import get_db_connection
    app = create_app()
    conn = get_db_connection()
    with conn.cursor() as cur:
        for u in (OWNER, MEMBER, VIEWER, OUTSIDER):
            cur.execute("INSERT INTO users (username, password_hash) VALUES (%s, 'x') ON CONFLICT DO NOTHING", (u,))
    conn.commit()
    conn.close()
    o, m, v, x = client(app, OWNER), client(app, MEMBER), client(app, VIEWER), client(app, OUTSIDER)
    try:
        anon = app.test_client()
        for url in ("/api/team", "/api/integrations", "/api/export/pipeline.csv", "/api/calendar/deadlines.ics"):
            assert anon.get(url).status_code == 401, url
        assert o.get("/api/team").get_json()["team"] is None
        assert o.post("/api/team", json={"name": "  "}, headers=H).status_code == 400
        assert o.post("/api/team", json={"name": "Bid team"}, headers=H).get_json()["ok"]
        assert o.post("/api/team", json={"name": "Second"}, headers=H).status_code == 409                # one team each
        assert o.post("/api/team", json={"name": "x"}).status_code in (400, 403)                         # CSRF needed
        # members
        assert o.post("/api/team/members", json={"username": "nobody@nowhere.invalid", "role": "member"}, headers=H).status_code == 404
        assert o.post("/api/team/members", json={"username": MEMBER.upper(), "role": "member"}, headers=H).get_json()["ok"]   # case-insensitive
        assert o.post("/api/team/members", json={"username": VIEWER, "role": "viewer"}, headers=H).get_json()["ok"]
        assert o.post("/api/team/members", json={"username": VIEWER, "role": "owner"}, headers=H).status_code == 400   # owner is not assignable
        assert o.post("/api/team/members", json={"username": VIEWER, "role": "viewer"}, headers=H).status_code == 409  # already in a team
        assert m.post("/api/team/members", json={"username": OUTSIDER, "role": "member"}, headers=H).status_code == 403
        assert x.get("/api/team/comments?tender_key=k").status_code == 404                               # not in a team
        t = o.get("/api/team").get_json()
        assert [mm["role"] for mm in t["members"]] == ["owner", "member", "viewer"], t["members"]
        # share from my pipeline
        key = f"zz-team-{RUN}"
        m.post("/api/pipeline", json={"tender_key": key, "title": "Grounds maintenance", "source": "FTS", "stage": "bidding",
                                       "contracting_authority": "Leeds CC", "submission_deadline": "2026-12-01"}, headers=H)
        assert m.post("/api/team/items", json={"tender_key": "not-mine"}, headers=H).status_code == 404
        assert v.post("/api/team/items", json={"tender_key": key}, headers=H).status_code == 403
        assert m.post("/api/team/items", json={"tender_key": key}, headers=H).get_json()["ok"]
        assert m.post("/api/team/items", json={"tender_key": key}, headers=H).get_json()["ok"]            # again: no duplicate
        items = v.get("/api/team").get_json()["items"]
        assert len(items) == 1 and items[0]["stage"] == "bidding" and items[0]["added_by"] == MEMBER, items
        assert x.get("/api/team").get_json()["team"] is None                                              # outsiders see nothing
        # update, assign, comment, tasks
        assert v.patch(f"/api/team/items/{key}", json={"stage": "won"}, headers=H).status_code == 403
        assert m.patch(f"/api/team/items/{key}", json={"stage": "nope"}, headers=H).status_code == 400
        assert m.patch(f"/api/team/items/{key}", json={"stage": "submitted", "assignee": OWNER}, headers=H).get_json()["ok"]
        assert m.patch(f"/api/team/items/{key}", json={"assignee": OUTSIDER}, headers=H).status_code == 400
        it = o.get("/api/team").get_json()["items"][0]
        assert it["stage"] == "submitted" and it["assignee"] == OWNER, it
        own = [i for i in m.get("/api/pipeline").get_json()["items"] if i["tender_key"] == key][0]
        assert own["stage"] == "bidding", "the team copy must not change the member's own pipeline"
        assert m.post("/api/team/comments", json={"tender_key": key, "body": "Price check needed"}, headers=H).get_json()["ok"]
        assert v.post("/api/team/comments", json={"tender_key": key, "body": "hi"}, headers=H).status_code == 403
        assert m.post("/api/team/comments", json={"tender_key": "other", "body": "hi"}, headers=H).status_code == 404
        cm = v.get(f"/api/team/comments?tender_key={key}").get_json()["comments"]
        assert len(cm) == 1 and cm[0]["username"] == MEMBER, cm
        assert o.get("/api/team").get_json()["items"][0]["comment_count"] == 1
        r = m.post("/api/team/tasks", json={"title": "Draft method statement", "assignee": VIEWER, "due": "2026-11-20", "tender_key": key}, headers=H)
        tid = r.get_json()["id"]
        assert m.post("/api/team/tasks", json={"title": "x", "assignee": OUTSIDER}, headers=H).status_code == 400
        assert v.patch(f"/api/team/tasks/{tid}", json={"done": True}, headers=H).status_code == 403
        assert m.patch(f"/api/team/tasks/{tid}", json={"done": True}, headers=H).get_json()["ok"]
        task = o.get("/api/team").get_json()["tasks"][0]
        assert task["done"] and task["due"] == "2026-11-20" and task["assignee"] == VIEWER, task
        # roles and removal
        assert m.patch(f"/api/team/members/{VIEWER}", json={"role": "admin"}, headers=H).status_code == 403
        assert o.patch(f"/api/team/members/{VIEWER}", json={"role": "member"}, headers=H).get_json()["ok"]
        assert o.patch(f"/api/team/members/{OWNER}", json={"role": "viewer"}, headers=H).status_code == 403
        assert m.delete(f"/api/team/items/{key}", headers=H).get_json()["ok"] and o.get("/api/team").get_json()["items"] == []
        assert o.get("/api/team").get_json()["tasks"][0]["tender_key"] == ""                              # task kept, link cleared
        assert v.delete(f"/api/team/members/{MEMBER}", headers=H).status_code == 403
        assert o.delete(f"/api/team/members/{OWNER}", headers=H).status_code == 403                       # owner cannot leave
        assert v.delete(f"/api/team/members/{VIEWER}", headers=H).get_json()["ok"]                        # anyone may leave
        assert v.get("/api/team").get_json()["team"] is None
        # export and calendar
        csvr = m.get("/api/export/pipeline.csv?crm=hubspot")
        assert csvr.status_code == 200 and csvr.mimetype == "text/csv" and b"Deal Name" in csvr.data and b"Grounds maintenance" in csvr.data
        assert b"Tender key" in o.get("/api/export/team.csv").data and x.get("/api/export/team.csv").status_code == 404
        assert m.get("/api/integrations").get_json()["calendar_url"] is None
        assert m.post("/api/integrations/calendar/rotate", json={}, headers=H).get_json()["ok"]
        url = m.get("/api/integrations").get_json()["calendar_url"]
        assert url.startswith("/api/calendar/feed/") and url.endswith(".ics")
        feed = anon.get(url)                                                                             # no sign-in, token only
        assert feed.status_code == 200 and feed.mimetype == "text/calendar" and b"DTSTART;VALUE=DATE:20261201" in feed.data, feed.status_code
        assert anon.get("/api/calendar/feed/" + "a" * 32 + ".ics").status_code == 404
        assert anon.get("/api/calendar/feed/short.ics").status_code == 404
        assert b"BEGIN:VCALENDAR" in m.get("/api/calendar/deadlines.ics").data
        m.post("/api/integrations/calendar/rotate", json={}, headers=H)
        assert anon.get(url).status_code == 404                                                          # old link stops working
        # webhook address rules (no outbound request is made)
        for bad in ("http://example.com/x", "https://127.0.0.1/x", "https://localhost/x"):
            assert m.post("/api/integrations/webhook", json={"url": bad}, headers=H).status_code == 400, bad
        assert m.post("/api/integrations/webhook/send", json={"test": True}, headers=H).status_code == 400   # nothing saved yet
        assert m.post("/api/integrations/webhook", json={"url": ""}, headers=H).get_json()["ok"]
        # team deletion
        assert m.delete("/api/team", headers=H).status_code == 403
        assert o.delete("/api/team", headers=H).get_json()["ok"] and o.get("/api/team").get_json()["team"] is None
        assert m.get("/api/team").get_json()["team"] is None
    finally:
        conn = get_db_connection()
        with conn.cursor() as cur:
            like = f"zz_team_{RUN}%"
            cur.execute("DELETE FROM teams WHERE owner LIKE %s", (like,))
            cur.execute("DELETE FROM team_members WHERE username LIKE %s", (like,))
            cur.execute("DELETE FROM pipeline WHERE username LIKE %s", (like,))
            cur.execute("DELETE FROM integration_settings WHERE username LIKE %s", (like,))
            cur.execute("DELETE FROM users WHERE username LIKE %s", (like,))
        conn.commit()
        conn.close()


if __name__ == "__main__":
    test_pure()
    print("PASS test_pure")
    try:
        run_api()
        print("PASS api")
    except Exception as exc:  # noqa: BLE001
        if exc.__class__.__name__ in ("OperationalError", "RuntimeError") and "connect" in str(exc).lower():
            print("SKIP api (no database)")
        else:
            raise
    print("failures: 0")
