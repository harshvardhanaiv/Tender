"""Run: python tests/test_team_rfq.py   (the API part needs the dev database and skips itself without one)

Team suppliers, phase 3: requests for quote. Pure: money, price lines, file names, quotes, the comparison, when a link
works and when a price may be sent, the permissions. API (through the real routes, with a fake mail server so nothing is
sent): a request with requirement documents, who may write, upload, download and send it, one email and one private link
per supplier (Blocked and no-email suppliers left out), the supplier's page without sign-in (sees only its own request and
answers, never another supplier or the team's emails), prices with versions and files, declining, notices, reminders,
a quote entered by hand, choosing and taking back, closing, withdrawing a link, the reply-by date and link expiry, and
deleting."""
import io
import json
import os
import re
import sys
import time
import uuid
from datetime import date, datetime, timedelta
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.environ.update(ENABLE_EMAIL_SCHEDULER="0", ENABLE_SCHEDULERS="0", EMAIL_DRY_RUN="1", TEAM_ROLES="1")

from tender_app import team_perms as tp  # noqa: E402
from tender_app import team_rfq as rq  # noqa: E402

RUN = uuid.uuid4().hex[:8]
OWNER = f"zz_rq_{RUN}_owner@test.invalid"
MEMBER = f"zz_rq_{RUN}_member@test.invalid"
VIEWER = f"zz_rq_{RUN}_viewer@test.invalid"
OUTSIDER = f"zz_rq_{RUN}_out@test.invalid"
CSRF = "test-csrf-token"
H = {"X-CSRF-Token": CSRF}


def test_pure():
    pm = rq.parse_money
    assert pm("£12,345.6") == Decimal("12345.60") and pm(" 1 000 ") == Decimal("1000.00") and pm(".5") == Decimal("0.50")
    assert pm("") is None and pm("abc") is None and pm("-5") is None and pm("1.234") is None and pm(True) is None
    assert pm("99999999999") is None, "too big"
    assert rq.money_text("1234.5") == "£1,234.50" and rq.money_text("10", "EUR") == "€10.00"
    lines, p = rq.clean_lines([{"text": " Scaffold  tower ", "qty": "3", "unit": "weeks"}, {"text": "", "qty": ""}, {"text": "", "qty": "2"},
                               {"text": "Bad qty", "qty": "lots"}, "junk"])
    assert lines[0] == {"text": "Scaffold tower", "qty": "3", "unit": "weeks"} and len(lines) == 2, lines
    assert p == ["Line 3 needs a description.", "The quantity on line 4 is not a number."], p
    r, p = rq.clean_rfq({"title": "", "deadline": "2027-02-30", "profile_id": "x"})
    assert len(p) == 3 and "title" in p[0], p
    r, p = rq.clean_rfq({"title": "Roof", "deadline": "2027-01-08", "profile_id": "7", "lines": []})
    assert not p and r["deadline"] == date(2027, 1, 8) and r["profile_id"] == 7 and r["scope"] == "" and r["tender_key"] is None
    r, p = rq.clean_rfq({"scope": "Only this"}, partial=True)
    assert r == {"scope": "Only this"} and not p
    assert rq.long_date(date(2027, 1, 8)) == "Friday 8 January 2027"

    assert rq.clean_filename("../../etc/passwd.pdf")[:2] == ("passwd.pdf", "application/pdf")
    assert rq.clean_filename("C:\\Users\\x\\Spec <v2>.DOCX")[0] == "Spec _v2.docx"
    assert rq.clean_filename("run.exe")[2] and rq.clean_filename("noext")[2] and rq.clean_filename("<>.pdf")[0] == "document.pdf"
    assert rq.size_text(500) == "500 bytes" and rq.size_text(2048) == "2 KB" and rq.size_text(3 * 1024 * 1024) == "3.0 MB"

    lines = [{"text": "Tower", "qty": "3", "unit": "weeks"}, {"text": "Delivery", "qty": "", "unit": ""}]
    q, p = rq.clean_quote({"line_prices": json.dumps(["10", "5.5"]), "vat": "incl", "validity_days": "30", "lead_time": "2 weeks"}, lines)
    assert not p and q["total"] == "35.50" and q["line_prices"] == ["10.00", "5.50"] and q["vat"] == "incl" and q["validity_days"] == 30, (q, p)
    q, p = rq.clean_quote({"total": "1,000", "line_prices": ["10", ""]}, lines)
    assert not p and q["total"] == "1000.00" and q["line_prices"] == ["10.00", None], "a total given is kept as given"
    assert rq.clean_quote({}, lines)[1] == ["Enter your total price, or a price for each line."]
    assert rq.clean_quote({"total": "abc"}, [])[1] == ["The total is not an amount. Write it like 12500 or 12,500.00."]
    assert rq.clean_quote({"total": "0"}, [])[1] == ["The total can't be zero."]
    assert "VAT" in rq.clean_quote({"total": "5", "vat": "maybe"}, [])[1][0]
    assert "valid" in rq.clean_quote({"total": "5", "validity_days": "0"}, [])[1][0]
    assert rq.clean_quote({"total": "5", "currency": "usd"}, [])[0]["currency"] == "GBP"
    assert "Tower" in rq.clean_quote({"line_prices": ["x"]}, lines)[1][0]

    rows = rq.compare([
        {"id": 1, "supplier_name": "B", "team_supplier_id": 11, "quotes": [{"id": 5, "total": "1200.00", "currency": "GBP"}, {"id": 4, "total": "900", "currency": "GBP"}]},
        {"id": 2, "supplier_name": "A", "team_supplier_id": 12, "quotes": [{"id": 6, "total": "1000.00", "currency": "GBP"}]},
        {"id": 3, "supplier_name": "C", "team_supplier_id": 13, "quotes": []},
        {"id": 7, "supplier_name": "E", "team_supplier_id": 14, "quotes": [{"id": 8, "total": "50", "currency": "EUR"}]}])
    assert [(x["supplier"], x["lowest"], x["above_pct"]) for x in rows] == [("A", True, None), ("B", False, 20.0), ("E", True, None)], rows

    today = date(2027, 1, 10)
    rfq = {"status": "sent", "deadline": date(2027, 1, 9)}
    assert rq.submit_problem(rfq, {}, today).startswith("The reply-by date")
    assert rq.submit_problem(dict(rfq, deadline=date(2027, 1, 10)), {}, today) == "", "the reply-by day itself still counts"
    assert "chosen" in rq.submit_problem(dict(rfq, status="awarded"), {}, today) and "closed" in rq.submit_problem(dict(rfq, status="closed"), {}, today)
    assert "not open" in rq.submit_problem(dict(rfq, status="draft", deadline=None), {}, today)
    assert rq.link_problem(rfq, {"revoked": True}, today).startswith("This link was withdrawn")
    assert rq.link_problem(rfq, {"revoked": False}, date(2027, 2, 8)) == "" and "expired" in rq.link_problem(rfq, {}, date(2027, 2, 9))
    assert rq.link_problem({"deadline": None}, {"sent_at": datetime(2027, 1, 1)}, date(2027, 3, 1)) == ""
    assert rq.put_link("A {link} B", "L") == "A L B" and rq.put_link("Hi", "L").endswith("\nL")
    s, p = rq.clean_send({"recipients": [{"supplier_id": 1}, {"supplier_id": 1}, {"supplier_id": "x"}], "account_id": "3"}, 25)
    assert not p and s["recipients"] == [{"supplier_id": 1, "contact_id": None}] and s["subject"] == rq.DEFAULT_SUBJECT and "{link}" in s["message"]
    assert rq.clean_send({"recipients": [{"supplier_id": i} for i in range(1, 30)]}, 25)[1] == ["Ask up to 25 suppliers at a time."]

    # permissions: Members and Bid Writers ask for quotes; choosing is for owners, admins and Bid Managers
    sysr = {k: p for k, _n, _d, p in tp.SYSTEM_ROLES}
    assert "rfq.send" in sysr["member"] and "rfq.award" not in sysr["member"] and not ({"rfq.send", "rfq.award"} & sysr["viewer"])
    assert {"rfq.send", "rfq.award"} <= sysr["admin"]
    starters = {n: p for n, _d, p in tp.STARTER_ROLES}
    assert "rfq.send" in starters["Bid Writer"] and "rfq.award" not in starters["Bid Writer"] and "rfq.award" in starters["Bid Manager"]
    assert tp.ADDED_LATER[-2:] == (("rfq.send", "pipeline.share"), ("rfq.award", "team.members"))
    assert set(tp.MSG) == set(tp.KEYS) and not ({"rfq.send", "rfq.award"} & tp.OWN_WORK)
    print("test_team_rfq pure: ok")


def _client(app, user):
    c = app.test_client()
    with c.session_transaction() as s:
        s.update(logged_in=True, username=user, email=user, last_activity=time.time(), csrf_token=CSRF)
    return c


class FakeSmtp:
    """Records the messages it is given. Nothing is ever sent."""

    def __init__(self):
        self.sent = []

    def factory(self, host, port, security):
        owner = self

        class Conn:
            def ehlo(self):
                pass

            def starttls(self, context=None):
                pass

            def login(self, user, password):
                pass

            def send_message(self, msg):
                owner.sent.append(msg)

            def quit(self):
                pass

            def close(self):
                pass

        return Conn()


def _token(msg):
    m = re.search(r"/quote\.html\?t=([A-Za-z0-9_\-]+)", msg.get_content())
    assert m, msg.get_content()
    return m.group(1)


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
    with conn.cursor() as cur:
        for u in (OWNER, MEMBER, VIEWER, OUTSIDER):
            cur.execute("INSERT INTO users (username, password_hash) VALUES (%s, 'x') ON CONFLICT DO NOTHING", (u,))
        cur.execute("INSERT INTO company_profiles (username, name, profile_text) VALUES (%s, %s, '') RETURNING id", (OWNER, f"QA Builders {RUN}"))
        profile = cur.fetchone()[0]
    conn.commit()
    o, m, v, x = (_client(app, u) for u in (OWNER, MEMBER, VIEWER, OUTSIDER))
    anon = app.test_client()
    team_id = other_team = None
    try:
        assert o.post("/api/team", json={"name": f"QA rfq {RUN}"}, headers=H).status_code == 200
        assert x.post("/api/team", json={"name": f"QA rfq other {RUN}"}, headers=H).status_code == 200
        with conn.cursor() as cur:
            cur.execute("SELECT team_id FROM team_members WHERE username = %s", (OWNER,))
            team_id = cur.fetchone()[0]
            cur.execute("SELECT team_id FROM team_members WHERE username = %s", (OUTSIDER,))
            other_team = cur.fetchone()[0]
            for u, r in ((MEMBER, "member"), (VIEWER, "viewer")):
                cur.execute("INSERT INTO team_members (username, team_id, role) VALUES (%s, %s, %s)", (u, team_id, r))
        conn.commit()
        add = lambda body: m.post("/api/team/suppliers", json=body, headers=H).get_json()  # noqa: E731
        a = add({"name": f"QA Alpha Scaffolds {RUN}", "contacts": [{"name": "Sam Lee", "email": "sam@alpha.invalid"}]})["id"]
        b = add({"name": f"QA Beta Access {RUN}", "contacts": [{"name": "Pat Cole", "email": "pat@beta.invalid"}]})["id"]
        blocked = add({"name": f"QA Blocked {RUN}", "status": "blocked", "contacts": [{"email": "no@blocked.invalid"}]})["id"]
        phone = add({"name": f"QA Phone only {RUN}", "contacts": [{"name": "Phone", "phone": "01234 567890"}]})["id"]
        e = add({"name": f"QA Echo Hire {RUN}", "contacts": [{"name": "Eve", "email": "eve@echo.invalid"}]})["id"]

        lst = v.get("/api/team/rfqs").get_json()
        assert lst["ok"] and lst["rfqs"] == [] and lst["can"]["rfq"] is False and lst["limits"]["max_files"] == rq.MAX_FILES, lst
        assert m.get("/api/team/rfqs").get_json()["can"]["rfq"] is True and m.get("/api/team/rfqs").get_json()["can"]["award"] is False
        due = (date.today() + timedelta(days=14)).isoformat()
        body = {"title": f"Scaffolding for school roof {RUN}", "profile_id": profile, "deadline": due, "site": "Colchester",
                "scope": "Full scaffold to the north elevation.", "lines": [{"text": "Scaffold hire", "qty": "4", "unit": "weeks"}, {"text": "Erect and strike"}]}
        assert v.post("/api/team/rfqs", json=body, headers=H).status_code == 403, "a viewer cannot write a request"
        assert m.post("/api/team/rfqs", json=dict(body, title=""), headers=H).status_code == 400
        r = m.post("/api/team/rfqs", json=body, headers=H)
        d = r.get_json()
        assert r.status_code == 200 and d["rfq"]["status"] == "draft" and d["rfq"]["company"] == f"QA Builders {RUN}" and len(d["rfq"]["lines"]) == 2, d
        rid = d["id"]
        assert x.get(f"/api/team/rfqs/{rid}").status_code == 404 and x.get("/api/team/rfqs").get_json()["rfqs"] == [], "another team sees nothing"
        assert x.patch(f"/api/team/rfqs/{rid}", json={"title": "Hijack"}, headers=H).status_code == 404

        # requirement documents: kinds allowed, size limit, who may add and read them
        pdf = b"%PDF-1.4 spec for " + RUN.encode()
        r = m.post(f"/api/team/rfqs/{rid}/files", headers=H, content_type="multipart/form-data",
                   data={"file": [(io.BytesIO(pdf), "Spec v2.pdf"), (io.BytesIO(b"MZ"), "tool.exe")]})
        d = r.get_json()
        assert r.status_code == 200 and d["added"] == ["Spec v2.pdf"] and "tool.exe" in d["problems"][0] and len(d["documents"]) == 1, d
        doc_id = d["documents"][0]["id"]
        r = m.post(f"/api/team/rfqs/{rid}/files", headers=H, content_type="multipart/form-data",
                   data={"file": [(io.BytesIO(b"x" * (rq.MAX_FILE_BYTES + 1)), "huge.pdf")]})
        assert r.status_code == 400 and "over 10 MB" in r.get_json()["error"], r.get_json()
        assert v.post(f"/api/team/rfqs/{rid}/files", headers=H, content_type="multipart/form-data",
                      data={"file": [(io.BytesIO(b"x"), "a.pdf")]}).status_code == 403
        r = v.get(f"/api/team/rfqs/{rid}/files/{doc_id}")
        assert r.status_code == 200 and r.data == pdf and "attachment" in r.headers["Content-Disposition"] and r.headers["X-Content-Type-Options"] == "nosniff"
        assert x.get(f"/api/team/rfqs/{rid}/files/{doc_id}").status_code == 404

        # sending: no mailbox yet, then one email and one link per supplier
        send = {"recipients": [{"supplier_id": s} for s in (a, b, blocked, phone)], "account_id": None}
        assert v.post(f"/api/team/rfqs/{rid}/send", json=send, headers=H).status_code == 403
        r = m.post(f"/api/team/rfqs/{rid}/send", json=send, headers=H)
        assert r.status_code == 409 and "Connections" in r.get_json()["error"]
        ma.save(conn, MEMBER, {"provider": "other", "host": "smtp.qa.invalid", "port": 465, "security": "ssl", "login": "me@qa.invalid",
                               "from_email": "me@qa.invalid", "from_name": "Quinn QA", "reply_to": "", "daily_cap": 20}, "not-a-real-password", key)
        conn.commit()
        acc = m.get("/api/team/suppliers/mail-setup").get_json()["accounts"][0]["id"]
        send["account_id"] = acc
        r = m.post(f"/api/team/rfqs/{rid}/send", json=send, headers=H)
        d = r.get_json()
        assert r.status_code == 200 and d["ok"] and sorted(s["to"] for s in d["sent"]) == ["pat@beta.invalid", "sam@alpha.invalid"], d
        assert {s["supplier_id"]: s["reason"] for s in d["skipped"]} == {blocked: "the supplier is marked Blocked", phone: "no contact has an email address"}
        assert d["rfq"]["status"] == "sent" and len(smtp.sent) == 2
        by_to = {msg["To"]: msg for msg in smtp.sent}
        text = by_to["sam@alpha.invalid"].get_content()
        assert by_to["sam@alpha.invalid"]["Subject"] == f"Request for quote: Scaffolding for school roof {RUN}"
        assert text.startswith("Hello Sam,") and "Quinn QA" in text and f"QA Builders {RUN}" in text and "unsubscribe" in text, text
        assert rq.long_date(date.fromisoformat(due)) in text
        tok_a, tok_b = _token(by_to["sam@alpha.invalid"]), _token(by_to["pat@beta.invalid"])
        assert tok_a != tok_b and len(tok_a) >= 30
        assert "token" not in json.dumps(d["recipients"]), "the team's screen does not carry the links"
        r = m.post(f"/api/team/rfqs/{rid}/send", json=dict(send, recipients=[{"supplier_id": a}]), headers=H)
        assert r.status_code == 400 and "already asked" in r.get_json()["error"] and len(smtp.sent) == 2
        tl = v.get(f"/api/team/suppliers/{a}/activity").get_json()["activity"]
        assert tl[0]["kind"] == "email" and tl[0]["status"] == "sent", "the email is on the supplier's history"
        assert m.get("/api/team/suppliers/mail-setup").get_json()["sent_today"] == 2, "counts against the daily limit"

        # the supplier's page: no sign-in, only its own request
        assert anon.get("/api/quote/not-a-token").status_code == 404 and anon.get("/api/quote/a b").status_code == 404
        r = anon.get(f"/api/quote/{tok_a}")
        page = r.get_json()
        raw = r.get_data(as_text=True)
        assert r.status_code == 200 and page["title"] == body["title"] and page["company"] == f"QA Builders {RUN}" and page["can_submit"], page
        assert page["supplier"] == f"QA Alpha Scaffolds {RUN}" and [f["name"] for f in page["documents"]] == ["Spec v2.pdf"] and page["quotes"] == []
        for secret in ("@", "Beta", MEMBER, OWNER, tok_b):
            assert secret not in raw, f"{secret!r} must not reach the supplier's page"
        assert anon.get(f"/api/quote/{tok_a}/files/{doc_id}").data == pdf
        with conn.cursor() as cur:
            cur.execute("SELECT title FROM user_messages WHERE username = %s ORDER BY id", (MEMBER,))
            assert [t for (t,) in cur.fetchall()] == [f"QA Alpha Scaffolds {RUN} opened your request for quote"]
        conn.commit()
        anon.get(f"/api/quote/{tok_a}")
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) FROM user_messages WHERE username = %s", (MEMBER,))
            assert cur.fetchone()[0] == 1, "opened is told once"
        conn.commit()

        # prices: per line with a file, then a new version; problems refused
        r = anon.post(f"/api/quote/{tok_a}", content_type="multipart/form-data", data={"vat": "excl"})
        assert r.status_code == 400 and "total" in r.get_json()["error"]
        r = anon.post(f"/api/quote/{tok_a}", content_type="multipart/form-data",
                      data={"total": "100", "file": [(io.BytesIO(b"x"), "virus.exe")]})
        assert r.status_code == 400 and "virus.exe" in r.get_json()["error"]
        r = anon.post(f"/api/quote/{tok_a}", content_type="multipart/form-data",
                      data={"line_prices": json.dumps(["250", "400"]), "vat": "excl", "lead_time": "1 week", "validity_days": "30",
                            "name": "Sam", "notes": "Includes inspection", "file": [(io.BytesIO(b"%PDF quote"), "Alpha quote.pdf")]})
        d = r.get_json()
        assert r.status_code == 200 and d["saved"] and d["quotes"][0]["total"] == "1400.00" and d["quotes"][0]["version"] == 1, d
        assert [f["name"] for f in d["your_files"]] == ["Alpha quote.pdf"]
        alpha_file = d["your_files"][0]["id"]
        r = anon.post(f"/api/quote/{tok_a}", json={"total": "1,300", "vat": "excl", "lead_time": "1 week"})
        assert r.status_code == 200 and [q["version"] for q in r.get_json()["quotes"]] == [2, 1]
        assert anon.get(f"/api/quote/{tok_b}/files/{alpha_file}").status_code == 404, "one supplier never gets another's file"
        assert "Alpha" not in anon.get(f"/api/quote/{tok_b}").get_data(as_text=True)
        r = anon.post(f"/api/quote/{tok_b}/decline", json={"reason": "Fully booked in January"})
        assert r.status_code == 200 and r.get_json()["declined"] and r.get_json()["decline_reason"] == "Fully booked in January"
        with conn.cursor() as cur:
            cur.execute("SELECT title FROM user_messages WHERE username = %s ORDER BY id", (MEMBER,))
            titles = [t for (t,) in cur.fetchall()]
        conn.commit()
        assert f"Quote received from QA Alpha Scaffolds {RUN}: £1,300.00" in titles and f"QA Beta Access {RUN} can't quote this time" in titles, titles

        # the team's view: statuses, files, the comparison, the history
        d = v.get(f"/api/team/rfqs/{rid}").get_json()
        st = {r_["supplier_name"]: r_["status"] for r_ in d["recipients"]}
        assert st == {f"QA Alpha Scaffolds {RUN}": "quoted", f"QA Beta Access {RUN}": "declined"}, st
        assert [(c["supplier"], c["quote"]["total"], c["lowest"]) for c in d["comparison"]] == [(f"QA Alpha Scaffolds {RUN}", "1300.00", True)]
        ra = [r_ for r_ in d["recipients"] if r_["team_supplier_id"] == a][0]
        assert [f["name"] for f in ra["files"]] == ["Alpha quote.pdf"] and len(ra["quotes"]) == 2
        assert v.get(f"/api/team/rfqs/{rid}/files/{alpha_file}").data == b"%PDF quote"
        assert [x_["kind"] for x_ in v.get(f"/api/team/suppliers/{a}/activity").get_json()["activity"]][:2] == ["quote", "quote"]

        # a quote entered by hand, from a supplier that was not asked
        assert v.post(f"/api/team/rfqs/{rid}/quotes", json={"supplier_id": phone, "total": "900"}, headers=H).status_code == 403
        r = m.post(f"/api/team/rfqs/{rid}/quotes", json={"supplier_id": phone, "total": "1,150", "notes": "By phone"}, headers=H)
        d = r.get_json()
        assert r.status_code == 200 and [(c["supplier"], c["lowest"], c["above_pct"]) for c in d["comparison"]] == \
            [(f"QA Phone only {RUN}", True, None), (f"QA Alpha Scaffolds {RUN}", False, 13.0)], d["comparison"]
        lst = v.get("/api/team/rfqs").get_json()["rfqs"][0]
        assert lst["asked"] == 3 and lst["quoted"] == 2 and lst["declined"] == 1 and lst["lowest"] == {"total": "1150.00", "currency": "GBP"}, lst

        # reminders go to those who have not answered
        r = m.post(f"/api/team/rfqs/{rid}/remind", json={"account_id": acc}, headers=H)
        assert r.status_code == 400 and "nobody to remind" in r.get_json()["error"]
        assert m.post(f"/api/team/rfqs/{rid}/send", json=dict(send, recipients=[{"supplier_id": e}]), headers=H).get_json()["ok"]
        tok_e = _token(smtp.sent[-1])
        r = m.post(f"/api/team/rfqs/{rid}/remind", json={"account_id": acc}, headers=H)
        d = r.get_json()
        assert r.status_code == 200 and [s["name"] for s in d["sent"]] == [f"QA Echo Hire {RUN}"] and len(smtp.sent) == 4, d
        assert smtp.sent[-1]["Subject"].startswith("Reminder:") and _token(smtp.sent[-1]) == tok_e, "the same link again"
        assert [r_["reminded_at"] for r_ in d["recipients"] if r_["team_supplier_id"] == e][0]
        # withdrawing a link
        rec_e = [r_["id"] for r_ in d["recipients"] if r_["team_supplier_id"] == e][0]
        assert v.post(f"/api/team/rfqs/{rid}/recipients/{rec_e}/revoke", json={}, headers=H).status_code == 403
        assert m.post(f"/api/team/rfqs/{rid}/recipients/{rec_e}/revoke", json={}, headers=H).status_code == 200
        r = anon.get(f"/api/quote/{tok_e}")
        assert r.status_code == 404 and "withdrawn" in r.get_json()["error"]

        # choosing: owners and admins only; then it is finished for prices and edits
        q_alpha = [c["quote"]["id"] for c in v.get(f"/api/team/rfqs/{rid}").get_json()["comparison"] if c["team_supplier_id"] == a][0]
        assert m.post(f"/api/team/rfqs/{rid}/choose", json={"quote_id": q_alpha}, headers=H).status_code == 403
        assert o.post(f"/api/team/rfqs/{rid}/choose", json={"quote_id": 999999999}, headers=H).status_code == 404
        d = o.post(f"/api/team/rfqs/{rid}/choose", json={"quote_id": q_alpha}, headers=H).get_json()
        assert d["ok"] and d["rfq"]["status"] == "awarded" and d["rfq"]["chosen_quote_id"] == q_alpha
        r = anon.post(f"/api/quote/{tok_a}", json={"total": "1"})
        assert r.status_code == 409 and "chosen" in r.get_json()["error"]
        assert anon.get(f"/api/quote/{tok_a}").get_json()["chosen"] is True
        assert m.patch(f"/api/team/rfqs/{rid}", json={"title": "Changed"}, headers=H).status_code == 409
        assert m.post(f"/api/team/rfqs/{rid}/status", json={"status": "open"}, headers=H).status_code == 409
        assert o.post(f"/api/team/rfqs/{rid}/choose", json={"quote_id": None}, headers=H).get_json()["rfq"]["status"] == "closed"
        assert anon.post(f"/api/quote/{tok_a}", json={"total": "1"}).status_code == 409, "closed"
        assert m.post(f"/api/team/rfqs/{rid}/status", json={"status": "open"}, headers=H).get_json()["rfq"]["status"] == "sent"

        # the reply-by date: the day itself counts, after it no prices; the link lasts 30 days more
        with conn.cursor() as cur:
            cur.execute("UPDATE team_rfqs SET deadline = %s WHERE id = %s", (date.today() - timedelta(days=1), rid))
        conn.commit()
        r = anon.post(f"/api/quote/{tok_a}", json={"total": "1"})
        assert r.status_code == 409 and "has passed" in r.get_json()["error"]
        assert anon.get(f"/api/quote/{tok_a}").get_json()["can_submit"] is False
        assert m.post(f"/api/team/rfqs/{rid}/send", json=dict(send, recipients=[{"supplier_id": e}]), headers=H).status_code == 400
        with conn.cursor() as cur:
            cur.execute("UPDATE team_rfqs SET deadline = %s WHERE id = %s", (date.today() - timedelta(days=rq.TOKEN_DAYS_AFTER_DEADLINE + 1), rid))
        conn.commit()
        r = anon.get(f"/api/quote/{tok_a}")
        assert r.status_code == 404 and "expired" in r.get_json()["error"]

        # deleting: a draft by its sender, a sent request only with suppliers.manage; everything goes with it
        draft = m.post("/api/team/rfqs", json={"title": "Draft only"}, headers=H).get_json()["id"]
        assert m.delete(f"/api/team/rfqs/{draft}", headers=H).status_code == 200
        assert m.delete(f"/api/team/rfqs/{rid}", headers=H).status_code == 403
        assert o.delete(f"/api/team/rfqs/{rid}", headers=H).status_code == 200
        with conn.cursor() as cur:
            cur.execute("SELECT (SELECT COUNT(*) FROM team_rfq_files WHERE rfq_id = %s), (SELECT COUNT(*) FROM team_rfq_recipients WHERE rfq_id = %s)", (rid, rid))
            assert cur.fetchone() == (0, 0)
        conn.commit()
        assert anon.get(f"/api/quote/{tok_b}").status_code == 404
        print("test_team_rfq API: ok")
    finally:
        team_bp.MAIL_CRED_KEY, team_bp._SMTP_FACTORY, team_bp._SMTP_PAUSE = saved
        conn.rollback()
        with conn.cursor() as cur:
            for t in (team_id, other_team):
                if t:
                    cur.execute("DELETE FROM teams WHERE id = %s", (t,))
            cur.execute("DELETE FROM company_profiles WHERE username LIKE %s", (f"zz_rq_{RUN}_%",))
            cur.execute("DELETE FROM user_mail_accounts WHERE username LIKE %s", (f"zz_rq_{RUN}_%",))
            cur.execute("DELETE FROM user_messages WHERE username LIKE %s", (f"zz_rq_{RUN}_%",))
            cur.execute("DELETE FROM users WHERE username LIKE %s", (f"zz_rq_{RUN}_%",))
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
