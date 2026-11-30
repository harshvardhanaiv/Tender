"""Draft gate and one fit score per tender.  Run in the app container:  python tests/test_gate_and_scores.py

 - a closed tender or a No-bid check is refused with 409 before any credit is taken; confirm_draft lets it through
 - a bid-check / draft decision score becomes the tender's fit score, and a later quick-score refresh cannot change it
Uses throwaway user zz_gs; its rows are removed at the end.
"""
import sys
import time
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
failures = 0


def check(name, cond):
    global failures
    if cond:
        print("PASS", name)
    else:
        failures += 1
        print("FAIL", name)


from tender_app import draft_gate as dg  # noqa: E402
from tender_app import fit_sync as fs  # noqa: E402

today = date(2026, 11, 30)
fmt = lambda d: d.strftime("%d/%m/%Y")  # noqa: E731
check("past deadline is closed", "has passed" in dg.closed_reason({"submission_deadline": "31/08/2026 17:00:00"}, today))
check("future deadline is open", dg.closed_reason({"submission_deadline": fmt(today + timedelta(days=3))}, today) == "")
check("no deadline is open", dg.closed_reason({}, today) == "")
check("iso date parsed", dg.parse_day("2026-08-31") == date(2026, 8, 31))
check("a later deadline from the buyer's portal wins",
      dg.closed_reason({"submission_deadline": "31/08/2026", "newer_deadline_elsewhere": {"date": fmt(today + timedelta(days=5))}}, today) == "")
check("No-bid check is a reason", "No-bid" in dg.no_bid_reason({"verdict": "No-bid", "fit_score": 12}))
check("Bid is not a reason", dg.no_bid_reason({"verdict": "Bid", "fit_score": 80}) == "")
check("confirm_draft skips the gate", dg.gate_message({"tender": {"submission_deadline": "01/01/2020"}, "confirm_draft": True}, today) == "")
check("gate message joins both reasons", "passed" in dg.gate_message({"tender": {"submission_deadline": "01/01/2020"}, "fit_check": {"verdict": "No-bid"}}, today)
      and "No-bid" in dg.gate_message({"tender": {"submission_deadline": "01/01/2020"}, "fit_check": {"verdict": "No-bid"}}, today))

# the decorator, on a tiny app: refuses before the wrapped function (the credit decorator) runs
from flask import Flask, jsonify  # noqa: E402
mini = Flask("m")
ran = []


@mini.post("/x")
@dg.draft_gate
def x():
    ran.append(1)
    return jsonify({"ok": True})


mc = mini.test_client()
r = mc.post("/x", json={"tender": {"submission_deadline": "01/01/2020"}})
check("closed tender: 409 and the handler never ran", r.status_code == 409 and r.get_json()["gate"] == "confirm" and not ran)
r = mc.post("/x", json={"tender": {"submission_deadline": "01/01/2020"}, "confirm_draft": True})
check("confirmed: handler runs", r.status_code == 200 and ran)
r = mc.post("/x", json={"tender": {"submission_deadline": "01/01/2099"}})
check("open tender: handler runs", r.status_code == 200 and len(ran) == 2)

# the real route: refused before credits are taken
import server  # noqa: E402
from tender_app.db import get_db_connection  # noqa: E402

app = server.create_app()
U = "zz_gs"


def sql(q, a=()):
    c = get_db_connection(); cur = c.cursor(); cur.execute(q, a)
    r = cur.fetchall() if cur.description else None
    c.commit(); c.close(); return r


try:
    sql("DELETE FROM company_profiles WHERE username=%s", (U,))
    pid = sql("INSERT INTO company_profiles (username,name,profile_text,meta_json,is_default) VALUES (%s,%s,%s,%s,true) RETURNING id",
              (U, "Gs Ltd", "A small building firm in Leeds.", "{}"))[0][0]
    sql("INSERT INTO credit_wallet (username, balance) VALUES (%s, 50) ON CONFLICT (username) DO UPDATE SET balance = 50", (U,))
    c = app.test_client()
    with c.session_transaction() as s:
        s.update(logged_in=True, username=U, email=f"{U}@test.invalid", last_activity=time.time(), csrf_token="t")
    H = {"X-CSRF-Token": "t"}
    r = c.post("/api/proposal", json={"tender": {"title": "T", "submission_deadline": "01/01/2020", "source": "pcs", "resource_id": "gs1"},
                                      "profile_id": pid}, headers=H)
    check("route: closed tender is 409", r.status_code == 409 and r.get_json().get("gate") == "confirm")
    check("route: nothing charged", sql("SELECT balance FROM credit_wallet WHERE username=%s", (U,))[0][0] == 50)
    r = c.post("/api/proposal", json={"tender": {"title": "T", "submission_deadline": "01/01/2099", "source": "pcs", "resource_id": "gs1"},
                                      "fit_check": {"verdict": "No-bid", "fit_score": 5}, "profile_id": pid}, headers=H)
    check("route: No-bid check is 409", r.status_code == 409)

    # one score
    ok = fs.record_decision_score(get_db_connection, U, "pcs", "gs2", "Roads", pid, {"fit_score": 20, "verdict": "No-bid", "summary": "Not a fit.",
                                                                                      "capability_gaps": ["No M&E"], "criteria": []})
    check("decision score stored", ok)
    key = fs.tender_key("pcs", "gs2", "Roads")
    row = sql("SELECT score, band FROM fit_scores WHERE username=%s AND tender_key=%s", (U, key))[0]
    check("score and band stored", row[0] == 20 and row[1] == "weak")
    got = c.post("/api/fit-score", json={"source": "pcs", "resource_id": "gs2", "profile_id": str(pid), "tender": {"title": "Roads"}}, headers=H).get_json()
    check("quick score returns the decision's score", got["ok"] and got["score"] == 20 and got["cached"])
    real = server.call_chat_json
    server.call_chat_json = lambda **k: {"score": 90, "summary": "great", "reasons": [], "gaps": [], "suggestions": []}
    try:
        got = c.post("/api/fit-score", json={"source": "pcs", "resource_id": "gs2", "profile_id": str(pid), "tender": {"title": "Roads"}, "refresh": True}, headers=H).get_json()
    finally:
        server.call_chat_json = real
    check("a refreshed quick score keeps the decision's score", got["ok"] and got["score"] == 20 and got["band"] == "weak")
    # a changed profile makes the kept score stale: the quick score may then be recomputed
    sql("UPDATE company_profiles SET profile_text='A totally different company.' WHERE id=%s", (pid,))
    check("changed profile drops the kept score", fs.decision_score(get_db_connection, U, key, pid, fs.profile_hash("A totally different company.", "{}")) is None)
    check("missing decision gives None", fs.decision_score(get_db_connection, U, "pcs:none", pid, "x") is None)
finally:
    for t in ("fit_scores", "credit_wallet", "credit_transactions", "company_profiles", "analyses"):
        try:
            sql(f"DELETE FROM {t} WHERE username=%s", (U,))
        except Exception:
            pass

print("failures:", failures)
sys.exit(1 if failures else 0)
