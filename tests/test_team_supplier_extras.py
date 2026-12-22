"""Run: python tests/test_team_supplier_extras.py   (the API part needs the dev database and skips itself without one)

Team suppliers, phase 4 extras: job ratings, past public contracts, replies read from the person's mailbox, AI call.
Pure: a rating is cleaned and averaged; the award match (intel link, company number, exact name); the IMAP host for a
mail account; quoted text is cut from a reply; a raw email is read; replies are matched to the supplier they answer;
reply notices. API (real routes, a fake IMAP server and a fake call; no mailbox or Outreach is contacted): who can rate
and change what, one rating per job, the averages on the list and in the quote comparison, past awards by name and by
company number, replies found once and only from supplier addresses emailed from TenderFlow, the mailbox opened read
only, a failed sign-in reported without the password, the automatic check throttled, a Message centre notice for the
reply, and an AI call refused for a viewer, a blocked supplier, a do-not-contact contact or a mobile, and logged when made."""
import imaplib
import os
import sys
import uuid
from datetime import date, datetime, timedelta
from email.message import EmailMessage
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tests"))
os.environ.update(ENABLE_EMAIL_SCHEDULER="0", ENABLE_SCHEDULERS="0", EMAIL_DRY_RUN="1", TEAM_ROLES="1")

from tender_app import team_supplier_extras as sx  # noqa: E402
from test_team_rfq import CSRF, FakeSmtp, _client  # noqa: E402

RUN = uuid.uuid4().hex[:8]
OWNER = f"zz_sx_{RUN}_owner@test.invalid"
MEMBER = f"zz_sx_{RUN}_member@test.invalid"
VIEWER = f"zz_sx_{RUN}_viewer@test.invalid"
OUTSIDER = f"zz_sx_{RUN}_out@test.invalid"
H = {"X-CSRF-Token": CSRF}
SECRET = "not-a-real-password-" + RUN


def _raw(frm, subject, text, msg_id, answers="", when=None):
    m = EmailMessage()
    m["From"] = frm
    m["To"] = "me@qa.invalid"
    m["Subject"] = subject
    m["Message-ID"] = msg_id
    m["Date"] = (when or datetime.utcnow()).strftime("%a, %d %b %Y %H:%M:%S +0000")
    if answers:
        m["In-Reply-To"] = answers
        m["References"] = answers
    m.set_content(text)
    return m.as_bytes()


def test_pure():
    r, p = sx.clean_rating({"quality": "5", "price": 3, "timing": "", "comms": None, "would_use": "yes", "job": "  Roof  repair ",
                            "comment": " Good "})
    assert not p and (r["quality"], r["price"], r["timing"], r["comms"]) == (5, 3, None, None) and r["would_use"] is True
    assert r["job"] == "Roof repair" and r["comment"] == "Good" and r["rfq_id"] is None
    assert sx.clean_rating({"job": "x"})[1] == ["Give at least one score from 1 to 5."]
    assert "from 1 to 5" in sx.clean_rating({"job": "x", "quality": 6})[1][0]
    assert sx.clean_rating({"quality": 4})[1] == ["Say which job this was."]
    assert sx.clean_rating({"quality": 4, "rfq_id": "7"})[0]["rfq_id"] == 7
    assert sx.overall({"quality": 5, "price": 3}) == 4.0 and sx.overall({}) is None
    s = sx.rating_summary([{"quality": 5, "price": 3, "would_use": True}, {"quality": 2, "comms": 4, "would_use": False}, {"timing": 4}])
    assert (s["count"], s["quality"], s["price"], s["comms"], s["timing"], s["avg"], s["would_use"], s["would_not"]) == \
        (3, 3.5, 3.0, 4.0, 4.0, 3.7, 1, 1), s

    assert sx.award_match({"supplier_id": 9, "company_number": "123"}) == ("intel", 9)
    assert sx.award_match({"company_number": " 01234567 "}) == ("number", "01234567")
    assert sx.award_match({"company_number": "CF265401", "name": "Acme  Roofing Ltd"}) == ("name", "acme roofing ltd")
    assert sx.award_match({"name": "Acme"}) == ("", None)

    assert sx.imap_host({"provider": "gmail", "host": "smtp.gmail.com"}) == "imap.gmail.com"
    assert sx.imap_host({"provider": "outlook"}) == "outlook.office365.com"
    assert sx.imap_host({"provider": "custom", "host": "SMTP.example.co.uk"}) == "imap.example.co.uk"
    assert sx.imap_host({"provider": "custom", "host": "mail.example.com"}) == "mail.example.com"
    assert sx.imap_date(date(2027, 3, 5)) == "05-Mar-2027"

    txt = "Hi Quinn,\n\nYes we can do it for £4,200.\n\n\nThanks, Sam\n\nOn Mon, 21 Dec 2026, Quinn wrote:\n> Could you quote?\n> Thanks"
    assert sx.reply_text(txt) == "Hi Quinn,\n\nYes we can do it for £4,200.\n\nThanks, Sam"
    assert sx.reply_text("> only quoted") == ""

    m = sx.parse_message(_raw("Sam Lee <Sam@MailCo.invalid>", "Re: Quote", txt, "<r1@mailco.invalid>", "<ours@qa.invalid>",
                              datetime(2027, 1, 2, 9, 30)))
    assert m["from"] == "sam@mailco.invalid" and m["subject"] == "Re: Quote" and m["message_id"] == "<r1@mailco.invalid>"
    assert m["answers"] == ["<ours@qa.invalid>", "<ours@qa.invalid>"] and m["at"] == datetime(2027, 1, 2, 9, 30)
    assert m["text"].endswith("Thanks, Sam") and "Could you" not in m["text"]

    w = {"address": "sam@mailco.invalid", "sid": 5, "contact_id": 50, "refs": {"<ours@qa.invalid>": 4}, "since": date(2027, 1, 1)}
    found = [dict(m), dict(m), {**m, "message_id": "<r2@x>", "answers": [], "at": datetime(2027, 1, 3)},
             {**m, "message_id": "<old@x>", "answers": [], "at": datetime(2026, 12, 1)},
             {**m, "message_id": "<o@x>", "from": "sam@mailco.invalid.evil"}]
    got = sx.match(found, w)
    assert [(g["message_id"], g["sid"], g["answers_ours"]) for g in got] == [("<r1@mailco.invalid>", 4, True), ("<r2@x>", 5, False)], got

    n = sx.reply_notices([(11, "Acme Roofing", "Re: Quote", datetime(2027, 1, 2))])
    assert n[0]["key"] == "supreply:11" and n[0]["title"] == "Acme Roofing replied" and "Re: Quote" in n[0]["body"]
    print("test_team_supplier_extras pure: ok")


class FakeImap:
    """An inbox that answers SEARCH FROM like IMAP does (a substring match) and records how it was used."""

    def __init__(self, messages, fail_login=False):
        self.messages, self.fail_login, self.log = messages, fail_login, []

    def factory(self, host):
        owner = self
        owner.log.append(("host", host))

        class Conn:
            def login(self, user, password):
                owner.log.append(("login", user, password == SECRET))
                if owner.fail_login:
                    raise imaplib.IMAP4.error("[AUTHENTICATIONFAILED] Invalid credentials " + password)

            def select(self, box, readonly=False):
                owner.log.append(("select", box, readonly))
                return "OK", [b"3"]

            def search(self, charset, *crit):
                owner.log.append(("search",) + crit)
                frm = crit[crit.index("FROM") + 1].strip('"').lower()
                ids = [str(i + 1).encode() for i, raw in enumerate(owner.messages)
                       if frm in next(l for l in raw.decode().split("\n") if l.startswith("From:")).lower()]
                return "OK", [b" ".join(ids)]

            def fetch(self, num, spec):
                owner.log.append(("fetch", spec))
                raw = owner.messages[int(num) - 1]
                return "OK", [(num + b" (BODY[] {%d}" % len(raw), raw), b")"]

            def logout(self):
                owner.log.append(("logout",))

        return Conn()


def run_api():
    from cryptography.fernet import Fernet
    from server import create_app
    from tender_app import mail_account as ma
    from tender_app import security
    from tender_app.blueprints import growth_bp, messages_bp, team_bp
    from tender_app.db import get_db_connection
    app = create_app()
    conn = get_db_connection()
    key = Fernet.generate_key().decode()
    smtp = FakeSmtp()
    saved = (team_bp.MAIL_CRED_KEY, team_bp._SMTP_FACTORY, team_bp._SMTP_PAUSE, team_bp._IMAP_FACTORY, growth_bp.place_call)
    team_bp.MAIL_CRED_KEY, team_bp._SMTP_FACTORY, team_bp._SMTP_PAUSE = key, smtp.factory, 0
    security._buckets.clear()
    o, m, v, x = (_client(app, u) for u in (OWNER, MEMBER, VIEWER, OUTSIDER))
    with conn.cursor() as cur:
        for u in (OWNER, MEMBER, VIEWER, OUTSIDER):
            cur.execute("INSERT INTO users (username, password_hash) VALUES (%s, 'x') ON CONFLICT DO NOTHING", (u,))
    conn.commit()
    team_id = other_team = None
    award_name, award_num = f"QA Award Co {RUN}", "ZZ" + str(int(RUN, 16))[-6:].zfill(6)
    try:
        assert o.post("/api/team", json={"name": f"QA extras {RUN}"}, headers=H).status_code == 200
        assert x.post("/api/team", json={"name": f"QA extras other {RUN}"}, headers=H).status_code == 200
        with conn.cursor() as cur:
            cur.execute("SELECT team_id FROM team_members WHERE username = %s", (OWNER,))
            team_id = cur.fetchone()[0]
            cur.execute("SELECT team_id FROM team_members WHERE username = %s", (OUTSIDER,))
            other_team = cur.fetchone()[0]
            for u, r in ((MEMBER, "member"), (VIEWER, "viewer")):
                cur.execute("INSERT INTO team_members (username, team_id, role) VALUES (%s, %s, %s)", (u, team_id, r))
        conn.commit()
        add = lambda body: m.post("/api/team/suppliers", json=body, headers=H).get_json()  # noqa: E731
        sup = add({"name": award_name, "contacts": [
            {"name": "Sam Lee", "email": "sam@mailco.invalid", "phone": "020 7946 0000", "is_primary": True},
            {"name": "Mo Bile", "phone": "07700 900123"},
            {"name": "No Thanks", "email": "no@mailco.invalid", "phone": "020 7946 0001", "do_not_contact": True}]})
        sid = sup["id"]
        cons = {c["name"]: c["id"] for c in sup["supplier"]["contacts"]}
        other = add({"name": f"QA Other Co {RUN}", "company_number": award_num, "contacts": [{"email": "pat@other.invalid"}]})["id"]
        blocked = add({"name": f"QA Blocked {RUN}", "status": "blocked", "contacts": [{"phone": "020 7946 0002"}]})

        # ── ratings ──
        base = f"/api/team/suppliers/{sid}/ratings"
        g = v.get(base).get_json()
        assert g["ok"] and g["ratings"] == [] and g["summary"]["count"] == 0 and g["jobs"] == [] and len(g["limits"]["criteria"]) == 4
        assert x.get(base).status_code in (403, 404), "another team"
        assert v.post(base, json={"job": "x", "quality": 4}, headers=H).status_code == 403, "a viewer cannot rate"
        assert m.post(base, json={"job": "Scaffold"}, headers=H).status_code == 400
        with conn.cursor() as cur:
            cur.execute("INSERT INTO team_rfqs (team_id, title, created_by, status) VALUES (%s, %s, %s, 'awarded') RETURNING id",
                        (team_id, f"QA rating request {RUN}", MEMBER))
            rid = cur.fetchone()[0]
            cur.execute("INSERT INTO team_rfq_recipients (rfq_id, team_supplier_id, token, status, sent_by) "
                        "VALUES (%s, %s, %s, 'quoted', %s) RETURNING id", (rid, sid, uuid.uuid4().hex, MEMBER))
            rc = cur.fetchone()[0]
            cur.execute("INSERT INTO team_rfq_quotes (recipient_id, version, total, currency, vat) VALUES (%s, 1, 900, 'GBP', 'excl') RETURNING id", (rc,))
            cur.execute("UPDATE team_rfqs SET chosen_quote_id = %s WHERE id = %s", (cur.fetchone()[0], rid))
            cur.execute("INSERT INTO team_rfqs (team_id, title, created_by) VALUES (%s, 'Not theirs', %s) RETURNING id", (team_id, MEMBER))
            not_theirs = cur.fetchone()[0]
        conn.commit()
        assert v.get(base).get_json()["jobs"] == [{"id": rid, "title": f"QA rating request {RUN}", "status": "awarded", "chosen": True}]
        r = m.post(base, json={"rfq_id": not_theirs, "quality": 4}, headers=H)
        assert r.status_code == 409 and "did not go to this supplier" in r.get_json()["error"]
        r = m.post(base, json={"rfq_id": rid, "quality": 5, "price": 4, "timing": 3, "comms": 4, "would_use": True, "comment": "Tidy site"}, headers=H)
        j = r.get_json()
        assert r.status_code == 200 and j["ok"] and j["ratings"][0]["rfq_title"] == f"QA rating request {RUN}" and j["ratings"][0]["overall"] == 4.0, j
        mine = j["id"]
        assert m.post(base, json={"rfq_id": rid, "quality": 1}, headers=H).status_code == 409, "one rating per job per person"
        r = o.post(base, json={"job": "Earlier roof job", "quality": 2, "would_use": False}, headers=H)
        assert r.status_code == 200
        owners = r.get_json()["id"]
        assert r.get_json()["supplier"]["ratings"] == {"avg": 3.0, "count": 2, "would_use": 1, "would_not": 1}, r.get_json()["supplier"]["ratings"]
        assert o.patch(f"{base}/{mine}", json={"rfq_id": rid, "quality": 1}, headers=H).status_code == 403, "only your own"
        r = m.patch(f"{base}/{mine}", json={"rfq_id": rid, "quality": 4, "comment": "Tidy site, a day late"}, headers=H)
        assert r.status_code == 200 and [x_ for x_ in r.get_json()["ratings"] if x_["id"] == mine][0]["comment"] == "Tidy site, a day late"
        assert m.delete(f"{base}/{owners}", headers=H).status_code == 403, "a member cannot remove the owner's rating"
        lst = o.get("/api/team/suppliers").get_json()
        assert [s for s in lst["suppliers"] if s["id"] == sid][0]["ratings"]["avg"] == 3.0
        assert [s for s in lst["suppliers"] if s["id"] == other][0]["ratings"] is None
        det = m.get(f"/api/team/rfqs/{rid}").get_json()
        assert det["comparison"][0]["ratings"]["count"] == 2, det["comparison"]
        r = o.delete(f"{base}/{mine}", headers=H)
        assert r.status_code == 200 and [x_["id"] for x_ in r.get_json()["ratings"]] == [owners], "the owner (manage) can remove any"
        print("  ratings: ok")

        # ── past awards ──
        with conn.cursor() as cur:
            cur.execute("""INSERT INTO contract_awards (supplier_name, authority_name, tender_title, contract_value, currency, date_signed, notice_url)
                           VALUES (%s, 'QA Council', 'QA scaffolding framework', 125000, 'GBP', '2026-05-01', 'https://example.invalid/n/1'),
                                  (%s, 'QA Trust', 'QA roof works', 5000, 'GBP', '2026-09-30', 'javascript:alert(1)')""",
                        (award_name.upper(), award_name))
            cur.execute("""INSERT INTO contract_awards (supplier_name, company_number, authority_name, tender_title, contract_value, date_signed)
                           VALUES ('Some other spelling', %s, 'QA Council', 'QA cleaning', 1000, '2025-01-01')""", (award_num,))
        conn.commit()
        a = v.get(f"/api/team/suppliers/{sid}/awards").get_json()
        assert a["ok"] and a["matched_by"] == "name" and a["count"] == 2 and a["buyers"] == 2 and a["total_value"] == 130000.0, a
        assert a["latest"] == "2026-09-30" and [w["title"] for w in a["awards"]] == ["QA roof works", "QA scaffolding framework"]
        assert a["awards"][0]["url"] == "" and a["awards"][1]["url"] == "https://example.invalid/n/1", "only web links are kept"
        a = v.get(f"/api/team/suppliers/{other}/awards").get_json()
        assert a["matched_by"] == "number" and a["count"] == 1 and a["awards"][0]["title"] == "QA cleaning", a
        assert x.get(f"/api/team/suppliers/{sid}/awards").status_code in (403, 404)
        print("  past awards: ok")

        # ── replies ──
        assert v.post("/api/team/suppliers/replies/check", json={}, headers=H).status_code == 403, "a viewer cannot check"
        ma.save(conn, MEMBER, {"provider": "custom", "host": "smtp.qa.invalid", "port": 465, "security": "ssl", "login": "me@qa.invalid",
                               "from_email": "me@qa.invalid", "from_name": "Quinn QA", "reply_to": "", "daily_cap": 10}, SECRET, key)
        conn.commit()
        r = m.post("/api/team/suppliers/replies/check", json={}, headers=H).get_json()
        assert r["ok"] and r["checked"] == 0 and r["found"] == 0, "nothing sent yet, nothing to look for"
        r = m.post("/api/team/suppliers/email", json={"recipients": [{"supplier_id": sid}, {"supplier_id": other}],
                                                       "subject": "Quote please", "body": "Hello {first_name}"}, headers=H)
        assert r.status_code == 200 and len(r.get_json()["sent"]) == 2, r.get_json()
        ours = {mm["To"]: mm["Message-ID"] for mm in smtp.sent}
        inbox = FakeImap([
            _raw("Sam Lee <sam@mailco.invalid>", "Re: Quote please", "We can do £4,200.\n\nOn Mon, Quinn wrote:\n> Hello Sam",
                 "<reply1@mailco.invalid>", ours["sam@mailco.invalid"]),
            _raw("Stranger <someone@elsewhere.invalid>", "Private", "Not about suppliers", "<private@x.invalid>"),
            _raw("Fake <sam@mailco.invalid.evil>", "Spoof", "Spoof", "<spoof@x.invalid>"),
            _raw("Sam Lee <sam@mailco.invalid>", "Old", "Before we emailed", "<old@mailco.invalid>", when=datetime.utcnow() - timedelta(days=5)),
        ])
        team_bp._IMAP_FACTORY = inbox.factory
        r = m.post("/api/team/suppliers/replies/check", json={}, headers=H).get_json()
        assert r["ok"] and r["checked"] == 2 and r["found"] == 1 and r["suppliers"] == [sid] and r["errors"] == [], r
        assert ("host", "imap.qa.invalid") in inbox.log and ("login", "me@qa.invalid", True) in inbox.log
        assert ("select", "INBOX", True) in inbox.log, "opened read only"
        assert all(e[1] == "(BODY.PEEK[])" for e in inbox.log if e[0] == "fetch"), "nothing marked as read"
        searched = sorted(e[e.index("FROM") + 1] for e in inbox.log if e[0] == "search")
        assert searched == ['"pat@other.invalid"', '"sam@mailco.invalid"'], searched
        act = v.get(f"/api/team/suppliers/{sid}/activity").get_json()["activity"]
        rep = [a_ for a_ in act if a_["direction"] == "in"]
        assert len(rep) == 1 and rep[0]["kind"] == "email" and rep[0]["subject"] == "Re: Quote please" and rep[0]["body"] == "We can do £4,200."
        assert rep[0]["to_address"] == "sam@mailco.invalid" and rep[0]["contact_name"] == "Sam Lee" and rep[0]["status"] == "received"
        r = m.post("/api/team/suppliers/replies/check", json={}, headers=H).get_json()
        assert r["found"] == 0, "each reply is added once"
        r = m.post("/api/team/suppliers/replies/check", json={"auto": True}, headers=H).get_json()
        assert r.get("skipped") and r["last"]["found"] == 0, r
        assert o.post("/api/team/suppliers/replies/check", json={}, headers=H).get_json()["checked"] == 0, "only your own sent emails are watched"
        keys = [n["key"] for n in messages_bp.collect(get_db_connection(), MEMBER) if n["key"].startswith("supreply:")]
        assert keys == [f"supreply:{rep[0]['id']}"], keys
        assert not [n for n in messages_bp.collect(get_db_connection(), OWNER) if n["key"].startswith("supreply:")]
        team_bp._IMAP_FACTORY = FakeImap([], fail_login=True).factory
        security._buckets.clear()
        r = m.post("/api/team/suppliers/replies/check", json={}, headers=H).get_json()
        assert r["ok"] and r["found"] == 0 and len(r["errors"]) == 1 and "IMAP" in r["errors"][0] and SECRET not in str(r), r
        st = m.get("/api/team/suppliers/replies").get_json()
        assert st["available"] and "IMAP" in st["last"]["error"] and SECRET not in str(st)
        # a received reply can be removed by the person whose mailbox it came from; a sent email can't
        sent_row = [a_ for a_ in act if a_["direction"] == "out"][0]
        assert m.delete(f"/api/team/suppliers/{sid}/activity/{sent_row['id']}", headers=H).status_code == 409
        assert m.delete(f"/api/team/suppliers/{sid}/activity/{rep[0]['id']}", headers=H).status_code == 200
        print("  replies: ok")

        # ── AI call ──
        calls = []

        def fake_place(conn_, user, body):
            calls.append((user, dict(body)))
            if body.get("tps_checked") is not True:
                raise growth_bp._Http("Confirm that you have checked the number against the TPS / CTPS.", 400)
            return {"call": {"id": 1, "outreach_id": "call_qa", "number_masked": "+4420****0000", "status": "ringing"}, "mode": "test", "live_url": None}

        call = lambda who, sid_, body: who.post(f"/api/team/suppliers/{sid_}/ai-call", json=body, headers=H)  # noqa: E731
        ok_body = {"contact_id": cons["Sam Lee"], "goal": "Chase the quote", "business_line": True, "tps_checked": True,
                   "confirm": True, "attempt": "abcdefgh12345678"}
        security._buckets.clear()
        assert call(v, sid, ok_body).status_code == 403, "a viewer cannot call"
        r = call(m, blocked["id"], dict(ok_body, contact_id=blocked["supplier"]["contacts"][0]["id"]))
        assert r.status_code == 409 and "Blocked" in r.get_json()["error"]
        r = call(m, sid, dict(ok_body, contact_id=cons["No Thanks"]))
        assert r.status_code == 409 and "not to be contacted" in r.get_json()["error"]
        r = call(m, sid, dict(ok_body, contact_id=cons["Mo Bile"]))
        assert r.status_code == 400 and "mobile" in r.get_json()["error"].lower(), r.get_json()   # the real call checks
        assert x.post(f"/api/team/suppliers/{sid}/ai-call", json=ok_body, headers=H).status_code in (403, 404)
        growth_bp.place_call = fake_place
        r = call(m, sid, dict(ok_body, tps_checked=False))
        assert r.status_code == 400 and "TPS" in r.get_json()["error"]
        r = call(m, sid, ok_body)
        j = r.get_json()
        assert r.status_code == 200 and j["ok"] and j["call"]["outreach_id"] == "call_qa", j
        user, body = calls[-1]
        assert user == MEMBER and body["number"] == "020 7946 0000" and body["buyer"] == award_name and body["goal"] == "Chase the quote"
        logged = [a_ for a_ in j["activity"] if a_["kind"] == "call"][0]
        assert logged["subject"] == "AI call through Outreach" and logged["contact_name"] == "Sam Lee"
        with conn.cursor() as cur:
            cur.execute("SELECT action FROM team_audit_log WHERE team_id = %s AND action LIKE 'supplier.%%' AND action <> 'supplier.added' ORDER BY id", (team_id,))
            acts = [a_ for (a_,) in cur.fetchall()]
        conn.commit()
        assert acts == ["supplier.rated", "supplier.rated", "supplier.rating_removed", "supplier.ai_called"], acts
        print("  AI call: ok")
        print("test_team_supplier_extras API: ok")
    finally:
        team_bp.MAIL_CRED_KEY, team_bp._SMTP_FACTORY, team_bp._SMTP_PAUSE, team_bp._IMAP_FACTORY, growth_bp.place_call = saved
        conn.rollback()
        pat = f"zz_sx_{RUN}_%"
        with conn.cursor() as cur:
            for t in (team_id, other_team):
                if t:
                    cur.execute("DELETE FROM teams WHERE id = %s", (t,))
            cur.execute("DELETE FROM contract_awards WHERE lower(supplier_name) = lower(%s) OR company_number = %s", (award_name, award_num))
            for tbl in ("team_supplier_reply_checks", "user_mail_accounts", "user_messages", "message_state", "users"):
                cur.execute(f"DELETE FROM {tbl} WHERE username LIKE %s", (pat,))
        conn.commit()
        conn.close()


def main():
    test_pure()
    try:
        from tender_app.db import get_db_connection
        get_db_connection().close()
    except Exception as ex:
        print("SKIP API part (no database):", ex)
        return
    run_api()


if __name__ == "__main__":
    main()
