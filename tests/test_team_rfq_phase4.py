"""Run: python tests/test_team_rfq_phase4.py   (the API part needs the dev database and skips itself without one)

Team suppliers, phase 4 (A + C). Pure: the words "Use in bid" puts in a draft (from the chosen quote only), the Message
center notices for a request's reply-by date, the calendar event. API (real routes, fake mail server, nothing sent): a
request linked to a tender in the pipeline (and refused for a tender that is not), the "Quotes due" task in Team Tasks
following the request (sent, reply-by date moved, chosen, taken back, deleted), the bid page's list of chosen quotes for a
tender (empty for another team and for someone in no team), recording that a price went into a bid, the reply-by date in
the calendar file, and the notice in the Message center."""
import os
import sys
import uuid
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tests"))
os.environ.update(ENABLE_EMAIL_SCHEDULER="0", ENABLE_SCHEDULERS="0", EMAIL_DRY_RUN="1", TEAM_ROLES="1")

from tender_app import integrations as ig  # noqa: E402
from tender_app import messages as mc  # noqa: E402
from tender_app import team_rfq as rq  # noqa: E402
from test_team_rfq import CSRF, FakeSmtp, _client  # noqa: E402

RUN = uuid.uuid4().hex[:8]
OWNER = f"zz_rq4_{RUN}_owner@test.invalid"
MEMBER = f"zz_rq4_{RUN}_member@test.invalid"
OUTSIDER = f"zz_rq4_{RUN}_out@test.invalid"
LONER = f"zz_rq4_{RUN}_alone@test.invalid"
H = {"X-CSRF-Token": CSRF}


def test_pure():
    rfq = {"title": "Scaffolding for St Mary's roof", "lines": [{"text": "Scaffold hire", "qty": "8", "unit": "weeks"},
                                                               {"text": "Loading bay", "qty": "", "unit": ""},
                                                               {"text": "Not priced", "qty": "1", "unit": "item"}]}
    q = {"total": "4870.00", "currency": "GBP", "vat": "excl", "line_prices": ["310.00", "420.00", None],
         "lead_time": "3 days to erect", "validity_days": 30, "submitted_at": "2026-12-21T10:00:00"}
    t = rq.bid_texts(rfq, q, "Alpha Scaffolding", 3)
    assert t["mark"] == "Alpha Scaffolding quoted £4,870.00"
    assert t["pricing"].startswith("Subcontract price, Scaffolding for St Mary's roof: Alpha Scaffolding quoted £4,870.00 excluding VAT "
                                   "(lead time 3 days to erect; valid for 30 days from 21 December 2026). Chosen from 3 quotes received."), t
    assert "- Scaffold hire: 8 weeks at £310.00 = £2,480.00" in t["pricing"] and "- Loading bay: £420.00" in t["pricing"]
    assert "Not priced" not in t["pricing"], "a line the supplier did not price is left out, never guessed"
    assert t["team"] == "Subcontractor: Alpha Scaffolding, for Scaffolding for St Mary's roof, at the price they quoted on 21 December 2026."
    t = rq.bid_texts({"title": "Roof", "lines": []}, {"total": "100", "currency": "EUR", "vat": "none", "submitted_at": ""}, "B", 1)
    assert t["pricing"] == "Subcontract price, Roof: B quoted €100.00 (no VAT: the supplier is not VAT registered).", t
    assert "Chosen from" not in t["pricing"] and t["team"].endswith("at the price they quoted.")

    today = date(2027, 1, 14)
    msgs = mc.rfq_messages([(1, "Roof", date(2027, 1, 15), 2, 1), (2, "Floor", date(2027, 1, 14), 0, 3),
                            (3, "Walls", date(2027, 1, 10), 0, 2), (4, "Doors", date(2027, 1, 12), 1, 0), (5, "None", None, 1, 0)], today)
    assert [(m["key"], m["severity"]) for m in msgs] == [("rfq:1:due:2027-01-15", "warn"), ("rfq:3:choose:2027-01-10", "info"),
                                                         ("rfq:4:none:2027-01-12", "warn")], msgs
    assert msgs[0]["title"] == "Quotes due tomorrow: Roof" and msgs[0]["body"].startswith("2 suppliers have not answered yet, 1 quoted.")
    assert msgs[1]["title"] == "Choose a quote: Walls" and msgs[2]["title"] == "No quotes came in: Doors"
    assert mc.rfq_messages([(9, "X", today, 1, 0)], today)[0]["severity"] == "red", "due today"
    assert all(mc.valid_key(m["key"]) for m in msgs), "the keys can be marked read and dismissed"

    ics = ig.build_ics([{"tender_key": "rfq:7", "title": "Roof", "submission_deadline": "2027-01-15",
                         "summary": "Quotes due: Roof", "description": "Request for quote | 1 of 3 suppliers have quoted"},
                        {"tender_key": "x:1", "title": "Tender A", "submission_deadline": "2027-02-01", "contracting_authority": "Council"}])
    assert "SUMMARY:Quotes due: Roof" in ics and "DESCRIPTION:Request for quote | 1 of 3 suppliers have quoted" in ics
    assert "SUMMARY:Tender deadline: Tender A" in ics and "DTSTART;VALUE=DATE:20270115" in ics
    print("test_team_rfq_phase4 pure: ok")


def run_api():
    from cryptography.fernet import Fernet
    from server import create_app
    from tender_app import mail_account as ma
    from tender_app import security
    from tender_app.blueprints import team_bp
    from tender_app.db import get_db_connection
    app = create_app()
    conn = get_db_connection()
    key = Fernet.generate_key().decode()
    smtp = FakeSmtp()
    saved = (team_bp.MAIL_CRED_KEY, team_bp._SMTP_FACTORY, team_bp._SMTP_PAUSE)
    team_bp.MAIL_CRED_KEY, team_bp._SMTP_FACTORY, team_bp._SMTP_PAUSE = key, smtp.factory, 0
    security._buckets.clear()
    tk = f"qa_src:rq4-{RUN}"
    with conn.cursor() as cur:
        for u in (OWNER, MEMBER, OUTSIDER, LONER):
            cur.execute("INSERT INTO users (username, password_hash) VALUES (%s, 'x') ON CONFLICT DO NOTHING", (u,))
        cur.execute("INSERT INTO company_profiles (username, name, profile_text) VALUES (%s, %s, '') RETURNING id", (OWNER, f"QA Builders {RUN}"))
        profile = cur.fetchone()[0]
        cur.execute("INSERT INTO pipeline (username, tender_key, title, source, contracting_authority, submission_deadline, estimated_value, stage, company) "
                    "VALUES (%s, %s, %s, 'qa_src', 'QA Council', '31-Dec-26', '—', 'bidding', 'QA Builders')", (MEMBER, tk, f"QA School roof {RUN}"))
    conn.commit()
    o, m, x, lone = (_client(app, u) for u in (OWNER, MEMBER, OUTSIDER, LONER))
    team_id = other_team = None
    try:
        assert o.post("/api/team", json={"name": f"QA rq4 {RUN}"}, headers=H).status_code == 200
        assert x.post("/api/team", json={"name": f"QA rq4 other {RUN}"}, headers=H).status_code == 200
        with conn.cursor() as cur:
            cur.execute("SELECT team_id FROM team_members WHERE username = %s", (OWNER,))
            team_id = cur.fetchone()[0]
            cur.execute("SELECT team_id FROM team_members WHERE username = %s", (OUTSIDER,))
            other_team = cur.fetchone()[0]
            cur.execute("INSERT INTO team_members (team_id, username, role) VALUES (%s, %s, 'member')", (team_id, MEMBER))
        conn.commit()
        a = m.post("/api/team/suppliers", json={"name": f"QA Alpha {RUN}", "contacts": [{"name": "Sam", "email": "sam@alpha.invalid"}]}, headers=H).get_json()["id"]
        b = m.post("/api/team/suppliers", json={"name": f"QA Beta {RUN}", "contacts": [{"name": "Pat", "email": "pat@beta.invalid"}]}, headers=H).get_json()["id"]

        # the tender a request is for: from the pipeline only
        lst = m.get("/api/team/rfqs").get_json()
        mine = [t for t in lst["tenders"] if t["key"] == tk]
        assert mine == [{"key": tk, "title": f"QA School roof {RUN}", "buyer": "QA Council", "deadline": "2026-12-31", "value": "",
                         "stage": "bidding", "company": "QA Builders"}], lst["tenders"]
        assert [rq.tender_day(x) for x in ("18/12/2026 16:00:00", "2027-02-05 23:59", "08-Jan-27", "1 March 2027", "", None, "soon")] == \
            ["2026-12-18", "2027-02-05", "2027-01-08", "2027-03-01", "", "", ""]
        due = date.today() + timedelta(days=1)
        body = {"title": f"Scaffold {RUN}", "profile_id": profile, "deadline": due.isoformat(), "scope": "Scaffold to the north side.",
                "lines": [{"text": "Hire", "qty": "4", "unit": "weeks"}]}
        r = m.post("/api/team/rfqs", json=dict(body, tender_key="made:up"), headers=H)
        assert r.status_code == 400 and "pipeline" in r.get_json()["error"]
        d = m.post("/api/team/rfqs", json=dict(body, tender_key=tk), headers=H).get_json()
        rid = d["id"]
        assert d["rfq"]["tender_key"] == tk and d["rfq"]["tender_ref"] == f"QA School roof {RUN}", "the tender's name is filled in"

        # a draft has no task; sending makes one, due on the reply-by date, for the sender
        tasks = lambda: [t for t in o.get("/api/team").get_json()["tasks"] if t.get("rfq_id") == rid]  # noqa: E731
        assert tasks() == []
        ma.save(conn, MEMBER, {"provider": "other", "host": "smtp.qa.invalid", "port": 465, "security": "ssl", "login": "me@qa.invalid",
                               "from_email": "me@qa.invalid", "from_name": "Quinn QA", "reply_to": "", "daily_cap": 20}, "not-a-real-password", key)
        conn.commit()
        acc = m.get("/api/team/suppliers/mail-setup").get_json()["accounts"][0]["id"]
        d = m.post(f"/api/team/rfqs/{rid}/send", json={"account_id": acc, "recipients": [{"supplier_id": a}, {"supplier_id": b}]}, headers=H).get_json()
        assert d["ok"] and len(smtp.sent) == 2, d
        t = tasks()
        assert len(t) == 1 and t[0]["title"] == f"Quotes due: Scaffold {RUN}" and t[0]["due"] == due.isoformat() and t[0]["assignee"] == MEMBER and not t[0]["done"], t
        later = date.today() + timedelta(days=5)
        assert m.patch(f"/api/team/rfqs/{rid}", json={"deadline": later.isoformat()}, headers=H).get_json()["ok"]
        assert tasks()[0]["due"] == later.isoformat(), "the task moves with the reply-by date"
        assert len(tasks()) == 1, "never a second task"

        # the reply-by date in the calendar file, and the notice in the Message center (due tomorrow, 2 waiting)
        ics = m.get("/api/calendar/deadlines.ics").get_data(as_text=True)
        assert f"SUMMARY:Quotes due: Scaffold {RUN}" in ics and later.strftime("%Y%m%d") in ics, ics
        assert "Quotes due" not in x.get("/api/calendar/deadlines.ics").get_data(as_text=True), "another team's requests are not in it"
        with conn.cursor() as cur:
            cur.execute("UPDATE team_rfqs SET deadline = %s WHERE id = %s", (due, rid))
        conn.commit()
        mm = [g for g in m.get("/api/messages").get_json()["messages"] if g["key"].startswith(f"rfq:{rid}:")]
        assert len(mm) == 1 and mm[0]["title"] == f"Quotes due tomorrow: Scaffold {RUN}" and mm[0]["body"].startswith("2 suppliers"), mm
        assert not [g for g in o.get("/api/messages").get_json()["messages"] if g["key"].startswith(f"rfq:{rid}:")], "only the sender is told"

        # quotes, then the bid page: nothing chosen yet, the request is listed as waiting
        m.post(f"/api/team/rfqs/{rid}/quotes", json={"supplier_id": a, "total": "1,200", "lead_time": "1 week"}, headers=H)
        m.post(f"/api/team/rfqs/{rid}/quotes", json={"supplier_id": b, "total": "1,500"}, headers=H)
        c = m.post("/api/team/suppliers", json={"name": f"QA Phone {RUN}", "contacts": [{"name": "Lee", "phone": "01632 960000"}]}, headers=H).get_json()["id"]
        assert m.post(f"/api/team/rfqs/{rid}/quotes", json={"supplier_id": c, "total": "1,800"}, headers=H).get_json()["ok"]
        ics = m.get("/api/calendar/deadlines.ics").get_data(as_text=True).replace("\r\n ", "")
        assert "3 of 3 suppliers have quoted" in ics, "a quote taken by phone counts as asked as well as quoted"
        q = m.get(f"/api/bid-supplier-quotes?tender_key={tk}").get_json()
        assert q["ok"] and q["chosen"] == [] and [w["rfq_id"] for w in q["open"]] == [rid], q
        cmp_ = m.get(f"/api/team/rfqs/{rid}").get_json()
        assert cmp_["bid"] is None
        qa = [c["quote"]["id"] for c in cmp_["comparison"] if c["team_supplier_id"] == a][0]

        # choosing ticks the task and offers the words for the bid
        d = o.post(f"/api/team/rfqs/{rid}/choose", json={"quote_id": qa}, headers=H).get_json()
        assert tasks()[0]["done"] is True
        assert d["bid"]["mark"] == f"QA Alpha {RUN} quoted £1,200.00" and "Chosen from 3 quotes received." in d["bid"]["pricing"], d["bid"]
        q = m.get(f"/api/bid-supplier-quotes?tender_key={tk}").get_json()
        assert len(q["chosen"]) == 1 and q["chosen"][0]["supplier"] == f"QA Alpha {RUN}" and q["chosen"][0]["texts"] == d["bid"] and q["open"] == [], q
        assert q["can_record"] is True and q["chosen"][0]["used_in_bid_at"] == ""
        other = x.get(f"/api/bid-supplier-quotes?tender_key={tk}").get_json()
        assert other["ok"] and other["chosen"] == [] and other["open"] == [], "another team sees nothing"
        assert lone.get(f"/api/bid-supplier-quotes?tender_key={tk}").get_json()["chosen"] == [], "someone in no team sees nothing"
        assert m.get("/api/bid-supplier-quotes").get_json()["chosen"] == []
        # a tender of one's own, opened from History, has a key made from its title on the bid page
        with conn.cursor() as cur:
            cur.execute("UPDATE team_rfqs SET tender_key = 'custom:custom-123' WHERE id = %s", (rid,))
        conn.commit()
        by_title = lambda k, t: m.get("/api/bid-supplier-quotes", query_string={"tender_key": k, "title": t}).get_json()["chosen"]  # noqa: E731
        assert len(by_title(f"custom:QA School roof {RUN}", f"qa school ROOF {RUN}")) == 1
        assert by_title(f"qa_src:QA School roof {RUN}", f"QA School roof {RUN}") == [], "only for custom tenders"
        assert by_title("custom:Other", "Other") == []
        with conn.cursor() as cur:
            cur.execute("UPDATE team_rfqs SET tender_key = %s WHERE id = %s", (tk, rid))
        conn.commit()
        assert not [g for g in m.get("/api/messages").get_json()["messages"] if g["key"].startswith(f"rfq:{rid}:")], "no notice once chosen"

        # the bid page records that the price went in: once on the supplier's history, the date on the request
        assert x.post(f"/api/team/rfqs/{rid}/used-in-bid", json={}, headers=H).status_code == 404
        assert m.post(f"/api/team/rfqs/{rid}/used-in-bid", json={}, headers=H).get_json()["ok"]
        assert m.post(f"/api/team/rfqs/{rid}/used-in-bid", json={}, headers=H).get_json()["ok"]
        notes = [y for y in m.get(f"/api/team/suppliers/{a}/activity").get_json()["activity"] if y["subject"].startswith("Price used in the bid")]
        assert len(notes) == 1, notes
        d = m.get(f"/api/team/rfqs/{rid}").get_json()
        assert d["rfq"]["used_in_bid_at"] and d["rfq"]["used_in_bid_by"] == MEMBER

        # a finished request can still be linked to another tender (or unlinked), but nothing else changes
        assert m.patch(f"/api/team/rfqs/{rid}", json={"title": "Changed"}, headers=H).status_code == 409
        assert m.patch(f"/api/team/rfqs/{rid}", json={"tender_key": "", "tender_ref": "Paper tender"}, headers=H).get_json()["rfq"]["tender_key"] is None
        assert m.get(f"/api/bid-supplier-quotes?tender_key={tk}").get_json()["chosen"] == []
        assert m.patch(f"/api/team/rfqs/{rid}", json={"tender_key": tk, "tender_ref": ""}, headers=H).get_json()["rfq"]["tender_key"] == tk

        # taking the choice back clears "used in the bid" and keeps the task ticked (the request is closed)
        d = o.post(f"/api/team/rfqs/{rid}/choose", json={"quote_id": None}, headers=H).get_json()
        assert d["rfq"]["status"] == "closed" and not d["rfq"]["used_in_bid_at"] and tasks()[0]["done"] is True
        assert m.post(f"/api/team/rfqs/{rid}/status", json={"status": "open"}, headers=H).get_json()["rfq"]["status"] == "sent"
        assert tasks()[0]["done"] is False, "reopened: the task is open again"

        # deleting the request takes its task with it
        assert o.delete(f"/api/team/rfqs/{rid}", headers=H).status_code == 200
        assert tasks() == [] and not [t for t in o.get("/api/team").get_json()["tasks"] if t["title"].startswith("Quotes due")]
        assert f"Scaffold {RUN}" not in m.get("/api/calendar/deadlines.ics").get_data(as_text=True)
        print("test_team_rfq_phase4 API: ok")
    finally:
        team_bp.MAIL_CRED_KEY, team_bp._SMTP_FACTORY, team_bp._SMTP_PAUSE = saved
        conn.rollback()
        with conn.cursor() as cur:
            for t in (team_id, other_team):
                if t:
                    cur.execute("DELETE FROM teams WHERE id = %s", (t,))
            cur.execute("DELETE FROM pipeline WHERE username LIKE %s", (f"zz_rq4_{RUN}_%",))
            cur.execute("DELETE FROM company_profiles WHERE username LIKE %s", (f"zz_rq4_{RUN}_%",))
            cur.execute("DELETE FROM user_mail_accounts WHERE username LIKE %s", (f"zz_rq4_{RUN}_%",))
            cur.execute("DELETE FROM user_messages WHERE username LIKE %s", (f"zz_rq4_{RUN}_%",))
            cur.execute("DELETE FROM message_state WHERE username LIKE %s", (f"zz_rq4_{RUN}_%",))
            cur.execute("DELETE FROM users WHERE username LIKE %s", (f"zz_rq4_{RUN}_%",))
        conn.commit()
        conn.close()


def main():
    test_pure()
    try:
        import psycopg2  # noqa: F401
        from tender_app.db import get_db_connection
        get_db_connection().close()
    except Exception as ex:
        print("SKIP API part (no database):", ex)
        return
    run_api()


if __name__ == "__main__":
    main()
