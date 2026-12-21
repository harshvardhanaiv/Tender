"""Run: python tests/test_team_rfq_phase4bd.py   (the API part needs the dev database and skips itself without one)

Team suppliers, phase 4 B + D. Pure: when the automatic reminder goes, its setting, what it reports; the AI scope prompt
and how its reply is cleaned (no invented quantities). API (real routes, a fake AI reply, a fake mail server, nothing
sent): the AI scope draft needs a title, a tender from the pipeline and that tender's saved Summary, is charged only when
a draft comes back (refused with no credits, refunded on failure); the automatic reminder is switched on and off, goes
once to suppliers who have not answered, never twice, comes back when the reply-by date moves, and stops (with a note)
when its sender has left the team."""
import os
import sys
import uuid
from datetime import date, datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tests"))
os.environ.update(ENABLE_EMAIL_SCHEDULER="0", ENABLE_SCHEDULERS="0", EMAIL_DRY_RUN="1", TEAM_ROLES="1")

from tender_app import team_rfq as rq  # noqa: E402
from test_team_rfq import CSRF, FakeSmtp, _client, _token  # noqa: E402

RUN = uuid.uuid4().hex[:8]
OWNER = f"zz_rq4b_{RUN}_owner@test.invalid"
MEMBER = f"zz_rq4b_{RUN}_member@test.invalid"
OUTSIDER = f"zz_rq4b_{RUN}_out@test.invalid"
H = {"X-CSRF-Token": CSRF}


def test_pure():
    d = date(2027, 1, 15)
    assert rq.auto_remind_when(d, 2) == date(2027, 1, 13) and rq.auto_remind_when(d, None) is None and rq.auto_remind_when(None, 2) is None
    assert [rq.auto_remind_due(d, 2, date(2027, 1, x)) for x in (12, 13, 14, 15, 16)] == [False, True, True, True, False]
    assert not rq.auto_remind_due(d, None, date(2027, 1, 14))
    assert rq.clean_auto_remind({"days": 0}) == (None, None, "")
    assert rq.clean_auto_remind({"days": "off"})[2] and rq.clean_auto_remind({"days": 4})[2], "only the offered days"
    assert "email account" in rq.clean_auto_remind({"days": 2})[2]
    assert rq.clean_auto_remind({"days": "3", "account_id": "7"}) == (3, 7, "")
    assert rq.auto_remind_text(2, 1, 0) == "Reminded 2 suppliers, 1 skipped."
    assert rq.auto_remind_text(1, 0, 1) == "Reminded 1 supplier, 1 failed."
    assert rq.auto_remind_text(0, 0, 0, "the mailbox is gone.") == "Not sent: the mailbox is gone."

    summary = {"title": "School roof", "authority": "Council", "overview": "Roof replacement at a school.",
               "scope_of_work": ["Strip and replace the roof covering", "Scaffold to all elevations"], "requirements": ["CHAS"],
               "estimated_value": None}
    system, user = rq.scope_prompt("Scaffolding for the roof", "Colchester", "School roof", summary, "Two week hire")
    assert "Never invent quantities" in system and '"scope"' in system and '"check"' in system
    assert user.startswith("Package to be priced: Scaffolding for the roof\nSite: Colchester\nNotes from the contractor: Two week hire")
    assert "- Scaffold to all elevations" in user and "Buyer: Council" in user and "Estimated value" not in user, user

    out = rq.clean_ai_scope({"scope": ["The work: scaffold to the north side.", "Include: loading bay."],
                             "lines": [{"text": "Scaffold hire", "qty": "8", "unit": "weeks"}, {"text": "Loading bay", "qty": "about 1"},
                                       "Inspections", {"item": "Alarm", "qty": None}, {"text": ""}],
                             "check": ["Start date", "", 5, "Height"] + ["x"] * 10})
    assert out["scope"] == "The work: scaffold to the north side.\nInclude: loading bay."
    assert out["lines"] == [{"text": "Scaffold hire", "qty": "8", "unit": "weeks"}, {"text": "Loading bay", "qty": "", "unit": ""},
                            {"text": "Inspections", "qty": "", "unit": ""}, {"text": "Alarm", "qty": "", "unit": ""}], out["lines"]
    assert out["check"][:2] == ["Start date", "Height"] and len(out["check"]) == 6
    for bad in (None, {"scope": "short"}, {"lines": []}):
        try:
            rq.clean_ai_scope(bad)
            raise AssertionError("a reply with no scope must not be charged")
        except ValueError:
            pass
    print("test_team_rfq_phase4bd pure: ok")


def run_api():
    from cryptography.fernet import Fernet
    import server
    from server import create_app
    from tender_app import credits as cr
    from tender_app import mail_account as ma
    from tender_app import security
    from tender_app.blueprints import team_bp
    from tender_app.db import get_db_connection
    app = create_app()
    conn = get_db_connection()
    key = Fernet.generate_key().decode()
    smtp = FakeSmtp()
    saved = (team_bp.MAIL_CRED_KEY, team_bp._SMTP_FACTORY, team_bp._SMTP_PAUSE, server.call_chat_json)
    team_bp.MAIL_CRED_KEY, team_bp._SMTP_FACTORY, team_bp._SMTP_PAUSE = key, smtp.factory, 0
    security._buckets.clear()
    tk = f"qa_src:rq4b-{RUN}"
    replies = []

    def fake_ai(system, user, **kw):
        replies.append(user)
        r = ai_reply[0]
        if isinstance(r, Exception):
            raise r
        return r
    ai_reply = [None]
    server.call_chat_json = fake_ai
    with conn.cursor() as cur:
        for u in (OWNER, MEMBER, OUTSIDER):
            cur.execute("INSERT INTO users (username, password_hash) VALUES (%s, 'x') ON CONFLICT DO NOTHING", (u,))
        cur.execute("INSERT INTO company_profiles (username, name, profile_text) VALUES (%s, %s, '') RETURNING id", (OWNER, f"QA Builders {RUN}"))
        profile = cur.fetchone()[0]
        cur.execute("INSERT INTO pipeline (username, tender_key, title, source) VALUES (%s, %s, %s, 'qa_src')", (MEMBER, tk, f"QA School roof {RUN}"))
    conn.commit()
    o, m, x = (_client(app, u) for u in (OWNER, MEMBER, OUTSIDER))
    team_id = other_team = None
    try:
        assert o.post("/api/team", json={"name": f"QA rq4b {RUN}"}, headers=H).status_code == 200
        assert x.post("/api/team", json={"name": f"QA rq4b other {RUN}"}, headers=H).status_code == 200
        with conn.cursor() as cur:
            cur.execute("SELECT team_id FROM team_members WHERE username = %s", (OWNER,))
            team_id = cur.fetchone()[0]
            cur.execute("SELECT team_id FROM team_members WHERE username = %s", (OUTSIDER,))
            other_team = cur.fetchone()[0]
            cur.execute("INSERT INTO team_members (team_id, username, role) VALUES (%s, %s, 'member')", (team_id, MEMBER))
        conn.commit()
        lst = m.get("/api/team/rfqs").get_json()
        assert lst["ai_scope_cost"] == 2 and lst["auto_remind_days"] == [1, 2, 3, 5, 7]

        # ---- B: the AI scope draft ----
        ai = lambda body: m.post("/api/team/rfqs/ai-scope", json=body, headers=H)  # noqa: E731
        r = ai({"tender_key": tk})
        assert r.status_code == 400 and "title" in r.get_json()["error"]
        r = ai({"tender_key": "made:up", "title": "Scaffolding"})
        assert r.status_code == 400 and "pipeline" in r.get_json()["error"]
        cr.grant_credits(conn, MEMBER, 5, "qa_test")
        bal = lambda: cr.get_balance(conn, MEMBER)  # noqa: E731
        start = bal()
        r = ai({"tender_key": tk, "title": "Scaffolding"})
        assert r.status_code == 409 and "no Summary" in r.get_json()["error"] and bal() == start and not replies
        with conn.cursor() as cur:   # a team member's saved Summary of the tender counts
            cur.execute("""INSERT INTO analyses (username, source, resource_id, tender_title, company, files_json, analysis_json, type)
                           VALUES (%s, 'qa_src', %s, %s, '', '[]', %s, 'summary')""",
                        (OWNER, f"rq4b-{RUN}", f"QA School roof {RUN}",
                         '{"title": "QA School roof", "overview": "Roof works.", "scope_of_work": ["Scaffold the north side"]}'))
        conn.commit()
        ai_reply[0] = {"scope": "The work: scaffold to the north side of the school.", "lines": [{"text": "Hire", "qty": "6", "unit": "weeks"}],
                       "check": ["Start date"]}
        d = ai({"tender_key": tk, "title": "Scaffolding", "site": "Colchester"}).get_json()
        assert d["ok"] and d["scope"].startswith("The work") and d["lines"] == [{"text": "Hire", "qty": "6", "unit": "weeks"}] and d["cost"] == 2, d
        assert "Scaffold the north side" in replies[-1] and "Package to be priced: Scaffolding" in replies[-1]
        assert bal() == start - 2, "charged once a draft came back"
        ai_reply[0] = ValueError("The AI reply had no scope in it.")
        r = ai({"tender_key": tk, "title": "Scaffolding"})
        assert r.status_code == 502 and "not been charged" in r.get_json()["error"] and bal() == start - 2
        with conn.cursor() as cur:
            cur.execute("UPDATE credit_wallet SET balance = 0 WHERE username = %s", (MEMBER,))
        conn.commit()
        r = ai({"tender_key": tk, "title": "Scaffolding"})
        assert r.status_code == 402 and r.get_json()["code"] == "INSUFFICIENT_CREDITS"
        assert x.post("/api/team/rfqs/ai-scope", json={"tender_key": tk, "title": "S"}, headers=H).status_code == 400, \
            "another team cannot draft from this team's tender"

        # ---- D: the automatic reminder ----
        a = m.post("/api/team/suppliers", json={"name": f"QA Alpha {RUN}", "contacts": [{"name": "Sam", "email": "sam@alpha.invalid"}]}, headers=H).get_json()["id"]
        b = m.post("/api/team/suppliers", json={"name": f"QA Beta {RUN}", "contacts": [{"name": "Pat", "email": "pat@beta.invalid"}]}, headers=H).get_json()["id"]
        today = date.today()
        rid = m.post("/api/team/rfqs", json={"title": f"Scaffold {RUN}", "profile_id": profile, "scope": "Scaffold the north side.",
                                             "deadline": (today + timedelta(days=2)).isoformat()}, headers=H).get_json()["id"]
        ma.save(conn, MEMBER, {"provider": "other", "host": "smtp.qa.invalid", "port": 465, "security": "ssl", "login": "me@qa.invalid",
                               "from_email": "me@qa.invalid", "from_name": "Quinn QA", "reply_to": "", "daily_cap": 20}, "not-a-real-password", key)
        conn.commit()
        acc = m.get("/api/team/suppliers/mail-setup").get_json()["accounts"][0]["id"]
        auto = lambda body, c=m: c.post(f"/api/team/rfqs/{rid}/auto-remind", json=body, headers=H)  # noqa: E731
        assert auto({"days": 4, "account_id": acc}).status_code == 400
        assert auto({"days": 2}).status_code == 400
        assert auto({"days": 2, "account_id": 999999}).status_code == 409, "only one's own mailbox"
        assert auto({"days": 2, "account_id": acc}, x).status_code == 404, "another team's request"
        d = auto({"days": 2, "account_id": acc}).get_json()
        assert d["ok"] and d["rfq"]["auto_remind_days"] == 2 and d["rfq"]["auto_remind_on"] == today.isoformat() and d["rfq"]["auto_remind_by"] == MEMBER
        assert team_bp.run_auto_reminders(today=today) == 0, "a draft is not reminded"
        assert m.post(f"/api/team/rfqs/{rid}/send", json={"account_id": acc, "recipients": [{"supplier_id": a}, {"supplier_id": b}]},
                      headers=H).get_json()["ok"]
        assert len(smtp.sent) == 2
        m.post(f"/api/team/rfqs/{rid}/quotes", json={"supplier_id": b, "total": "900"}, headers=H)   # Beta answered
        assert team_bp.run_auto_reminders(today=today - timedelta(days=1)) == 0, "not before its day"
        mine = lambda: [n for n in smtp.sent[2:]]  # noqa: E731
        assert team_bp.run_auto_reminders(today=today) >= 1
        assert len(mine()) == 1 and "sam@alpha.invalid" in mine()[0]["To"] and _token(mine()[0]), "Alpha only, with its own link"
        assert _token(mine()[0]) == _token(smtp.sent[0]) or _token(mine()[0]) == _token(smtp.sent[1]), "the same link as first sent"
        r = m.get(f"/api/team/rfqs/{rid}").get_json()["rfq"]
        assert r["auto_reminded_at"] and r["auto_remind_note"] == "Reminded 1 supplier.", r
        assert team_bp.run_auto_reminders(today=today) == 0 and len(mine()) == 1, "never twice"
        acts = [y for y in m.get(f"/api/team/suppliers/{a}/activity").get_json()["activity"] if y["kind"] == "email"]
        assert len(acts) == 2 and acts[0]["subject"].startswith("Reminder: request for quote"), "on Alpha's timeline"

        # a new reply-by date sets it again; a supplier reminded in the last day is not reminded again so soon
        later = today + timedelta(days=5)
        assert m.patch(f"/api/team/rfqs/{rid}", json={"deadline": later.isoformat()}, headers=H).get_json()["rfq"]["auto_reminded_at"] == ""
        assert team_bp.run_auto_reminders(today=today) == 0, "the new reminder day is later"
        n = team_bp.run_auto_reminders(today=later - timedelta(days=2), now=datetime.utcnow() + timedelta(hours=2))
        assert n >= 1 and len(mine()) == 1, "Alpha was reminded two hours ago: skipped"
        assert m.get(f"/api/team/rfqs/{rid}").get_json()["rfq"]["auto_remind_note"].startswith("Not needed")

        # switched off; then on again by someone who then leaves the team: nothing goes, the request says why
        d = auto({"days": 0}).get_json()
        assert d["rfq"]["auto_remind_days"] is None and d["rfq"]["auto_remind_note"] == ""
        assert auto({"days": 1, "account_id": acc}).get_json()["ok"]
        with conn.cursor() as cur:
            cur.execute("DELETE FROM team_members WHERE username = %s", (MEMBER,))
        conn.commit()
        team_bp.run_auto_reminders(today=later - timedelta(days=1), now=datetime.utcnow() + timedelta(days=3))
        with conn.cursor() as cur:
            cur.execute("SELECT auto_remind_note FROM team_rfqs WHERE id = %s", (rid,))
            note = cur.fetchone()[0]
        assert note == f"Not sent: {MEMBER} is no longer in the team." and len(mine()) == 1, note
        print("test_team_rfq_phase4bd API: ok")
    finally:
        team_bp.MAIL_CRED_KEY, team_bp._SMTP_FACTORY, team_bp._SMTP_PAUSE, server.call_chat_json = saved
        conn.rollback()
        pat = f"zz_rq4b_{RUN}_%"
        with conn.cursor() as cur:
            for t in (team_id, other_team):
                if t:
                    cur.execute("DELETE FROM teams WHERE id = %s", (t,))
            for tbl in ("analyses", "pipeline", "company_profiles", "user_mail_accounts", "user_messages", "message_state",
                        "credit_ledger", "credit_lots", "credit_wallet", "users"):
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
