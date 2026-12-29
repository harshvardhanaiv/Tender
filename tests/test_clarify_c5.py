"""Clarification spec, batch C5: credits and reliability through /api/analyse on a real database (the AI and the tender
pack download are stubs). The cost is published (C5.1); a failed run is refunded with a plain-English message (C5.2);
a notice-only run costs less; showing an earlier run again is free; the summary count equals the list (C5.5).
Run: python tests/test_clarify_c5.py"""
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("ENABLE_SCHEDULERS", "0")
os.environ.setdefault("ENABLE_EMAIL_SCHEDULER", "0")

import server  # noqa: E402
from tender_app.clarify_packs import align_count  # noqa: E402
from tender_app.config import CREDIT_COST_ANALYSE, CREDIT_COST_ANALYSE_NOTICE  # noqa: E402
from tender_app.credits import get_balance, grant_credits  # noqa: E402
from tender_app.db import get_db_connection  # noqa: E402
from tests import test_clarify_c2_endpoint as c2  # noqa: E402

U = "zz_clarify_c5_probe"


def sql(q, a=()):
    conn = get_db_connection()
    cur = conn.cursor()
    cur.execute(q, a)
    conn.commit()
    cur.close()
    conn.close()


def balance():
    conn = get_db_connection()
    try:
        return get_balance(conn, U)
    finally:
        conn.close()


def clean():
    for t in ("analyses", "credit_lots", "credit_ledger", "credit_wallet", "users"):
        try:
            sql(f"DELETE FROM {t} WHERE username = %s", (U,))
        except Exception:
            pass


def notice_only_fetch(source, resource_id, detail_url, max_chars=120000, uploads=None, report=None, pasted_text=""):
    if report is not None:
        report.update({"status": "portal", "label": "The pack is on the buyer's portal", "documents": [],
                       "_documents": [], "_facts": c2.FACTS})
    return "", [], []


def test_align_count():
    assert align_count("Multi-agent advisory analysis generated 20 clarification questions across 6 categories.", 14) \
        == "Multi-agent advisory analysis generated 14 clarification questions across 6 categories."
    assert align_count("We identified twenty-five key questions.", 3) == "We identified 3 key questions."
    assert align_count("The tender is unclear.", 2) == "2 questions listed. The tender is unclear."
    print("ok: C5.5 the summary's count is corrected to the list's")


def main():
    test_align_count()
    clean()
    sql("INSERT INTO users (username, email, role) VALUES (%s, %s, 'member')", (U, U + "@example.test"))
    conn = get_db_connection()
    grant_credits(conn, U, 100, "test", "c5")
    conn.close()
    server._get_tender_details_dict = lambda *a, **k: {}
    app = server.create_app()
    c = app.test_client()
    with c.session_transaction() as s:
        s["logged_in"] = True
        s["username"] = U
        s["last_activity"] = time.time()
    me = c.get("/api/me").get_json()
    h = {"X-CSRF-Token": me["csrf_token"]}
    tender = {"title": "SIR ROGER MANWOOD'S SCHOOL PSDS4 ASHP PROJECT", "source": "find_tender", "cpv_codes": "45331000",
              "resource_id": "ocds-h6vhtk-07bbf2", "contracting_authority": "Sir Roger Manwood's School"}
    try:
        # C5.1: the cost is published for the button
        assert me["costs"]["analyse"] == CREDIT_COST_ANALYSE and me["costs"]["analyse_notice"] == CREDIT_COST_ANALYSE_NOTICE, me["costs"]

        # C5.2: the AI provider refuses the key (a 401): plain English, refunded
        def broken_ai(**kw):
            raise server.AIServiceError("DeepSeek API error 401: Authentication Fails (auth header format)", status_code=401)
        server.fetch_tender_documents_and_extract = c2.fake_fetch
        server.call_chat_api = broken_ai
        before = balance()
        r = c.post("/api/analyse", headers=h, json={"tender": tender, "company": "Acme", "refresh": True})
        body = r.get_json()
        assert r.status_code >= 500 and not body["ok"], (r.status_code, body)
        assert body["error"] == "The analysis couldn't finish. No credits were used.", body
        assert "API key" in body["hint"] and "401" not in body["error"]
        assert balance() == before, (before, balance())
        # and any other crash
        server.call_chat_api = lambda **kw: (_ for _ in ()).throw(RuntimeError("boom"))
        r = c.post("/api/analyse", headers=h, json={"tender": tender, "company": "Acme", "refresh": True})
        assert r.status_code == 500 and r.get_json()["error"].endswith("No credits were used.") and balance() == before
        print("ok: C5.2 a failed run is refunded and explained in plain English")

        # a full run with the tender pack costs the full price
        server.call_chat_api = c2.fake_ai
        r = c.post("/api/analyse", headers=h, json={"tender": tender, "company": "Acme", "refresh": True})
        body = r.get_json()
        assert body["ok"] and body["credits_used"] == CREDIT_COST_ANALYSE, body.get("credits_used")
        assert balance() == before - CREDIT_COST_ANALYSE
        a = body["analysis"]
        n = len(a["questions_table"])
        assert a["executive_summary"].startswith(f"{n} question"), (n, a["executive_summary"])
        print("ok: C5.5 the executive summary's count equals the list")

        # shown again from the saved run: free
        before = balance()
        r = c.post("/api/analyse", headers=h, json={"tender": tender, "company": "Acme"})
        assert r.get_json().get("cached") and r.get_json()["credits_used"] == 0 and balance() == before
        print("ok: an earlier run shown again costs nothing")

        # notice only: the reduced price, and the summary says why there are fewer questions
        server.fetch_tender_documents_and_extract = notice_only_fetch
        # c2's stub expects the ITT in the contradiction scan and fails without it; a failed part is no longer passed over
        server.call_chat_api = lambda system="", user="", **kw: (
            json.dumps({"questions": [], "missing_documents": []}) if user.startswith("Find, in the documents below")
            else c2.fake_ai(system=system, user=user, **kw))
        r = c.post("/api/analyse", headers=h, json={"tender": dict(tender, resource_id="ocds-h6vhtk-07c632"),
                                                    "company": "Acme", "refresh": True})
        body = r.get_json()
        assert body["ok"] and body["credits_used"] == CREDIT_COST_ANALYSE_NOTICE, body.get("credits_used")
        assert balance() == before - CREDIT_COST_ANALYSE_NOTICE
        assert body["analysis"]["notice_only"] and "upload the pack" in body["analysis"]["executive_summary"]
        print("ok: a notice-only run costs less and says so")
    finally:
        clean()
    print("ALL PASSED")


if __name__ == "__main__":
    main()
