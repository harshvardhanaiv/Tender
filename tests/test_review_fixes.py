"""Fixes from the pipeline-to-bid review (30 Nov 2026).  Run in the app container:  python tests/test_review_fixes.py

 - a stage move no longer erases a tender's notes; PATCH of a tender that is not tracked is a 404
 - the server only fetches public, on-portal addresses (url_safety, and the document list wrapper)
 - a summary keeps the AI's technical scope when the notice has no description
 - a summary where the AI failed is an error (503), is refunded, and is not saved
 - require_credits refunds a handler that returns a 5xx
Uses throwaway users zz_rv_*; their rows are removed at the end.
"""
import json
import sys
import time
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


# ---- url_safety (no network: the host check is injected)
from tender_app import url_safety as us  # noqa: E402
from tender_app.metering import response_status  # noqa: E402

PUBLIC = lambda host: host in ("www.sell2wales.gov.wales", "example.gov.uk", "docs.example.gov.uk")  # noqa: E731
check("public https url ok", us.is_public_http_url("https://example.gov.uk/a.pdf", PUBLIC))
check("unknown/private host refused", not us.is_public_http_url("http://169.254.169.254/latest/meta-data", PUBLIC))
check("internal name refused", not us.is_public_http_url("http://db:5432/", PUBLIC))
check("file scheme refused", not us.is_public_http_url("file:///etc/passwd", PUBLIC))
check("credentials in url refused", not us.is_public_http_url("https://user:pw@example.gov.uk/", PUBLIC))
check("empty refused", not us.is_public_http_url("", PUBLIC))
check("real ip literal loopback refused", not us.is_public_http_url("http://127.0.0.1:8092/api/health"))
check("host_matches same host", us.host_matches("https://www.sell2wales.gov.wales/x", "https://www.sell2wales.gov.wales"))
check("host_matches sub-domain", us.host_matches("https://docs.example.gov.uk/x", "https://example.gov.uk"))
check("host_matches rejects look-alike", not us.host_matches("https://evilexample.gov.uk/x", "https://example.gov.uk"))
roots = ["https://example.gov.uk"]
check("client url on the portal is used", us.trusted_detail_url("https://docs.example.gov.uk/n/1", "", roots, PUBLIC) == "https://docs.example.gov.uk/n/1")
check("client url off the portal falls back to the stored one",
      us.trusted_detail_url("http://169.254.169.254/x", "https://example.gov.uk/n/1", roots, PUBLIC) == "https://example.gov.uk/n/1")
check("nothing safe gives empty", us.trusted_detail_url("http://169.254.169.254/x", "http://db/x", roots, PUBLIC) == "")

# ---- response_status
from flask import Flask, jsonify  # noqa: E402
_app = Flask("t")
with _app.app_context():
    check("status of a response", response_status(jsonify({})) == 200)
    check("status of a (body, code) tuple", response_status((jsonify({}), 503)) == 503)
    check("status of a bare body", response_status("ok") == 200)

# ---- the server
import server  # noqa: E402
from tender_app.db import get_db_connection  # noqa: E402

app = server.create_app()
CSRF = "t"
H = {"X-CSRF-Token": CSRF}


def client(user):
    c = app.test_client()
    with c.session_transaction() as s:
        s.update(logged_in=True, username=user, email=f"{user}@test.invalid", last_activity=time.time(), csrf_token=CSRF)
    return c


def sql(q, args=()):
    conn = get_db_connection()
    cur = conn.cursor()
    cur.execute(q, args)
    rows = cur.fetchall() if cur.description else None
    conn.commit()
    conn.close()
    return rows


U1, U2 = "zz_rv_pipe", "zz_rv_sum"
try:
    # pipeline
    c = client(U1)
    check("add", c.post("/api/pipeline", json={"tender_key": "k1", "title": "T", "source": "pcs", "stage": "watching", "fit_score": 61, "fit_band": "good"}, headers=H).status_code == 200)
    check("notes saved", c.patch("/api/pipeline/k1", json={"notes": "my important notes"}, headers=H).status_code == 200)
    c.post("/api/pipeline", json={"tender_key": "k1", "title": "T", "source": "pcs", "stage": "bidding"}, headers=H)
    it = c.get("/api/pipeline").get_json()["items"][0]
    check("stage move keeps notes", it["notes"] == "my important notes" and it["stage"] == "bidding")
    check("stage move keeps the fit score when none is sent", it["fit_score"] == 61 and it["fit_band"] == "good")
    c.patch("/api/pipeline/k1", json={"notes": ""}, headers=H)
    check("notes can still be cleared with PATCH", c.get("/api/pipeline").get_json()["items"][0]["notes"] == "")
    check("PATCH of an untracked tender is 404", c.patch("/api/pipeline/nope", json={"stage": "won"}, headers=H).status_code == 404)

    # document list wrapper: private document links are dropped, public ones kept
    real = server._list_non_etenders_documents
    seen = {}

    def fake_list(source, resource_id, detail_url=""):
        seen["detail_url"] = detail_url
        return [{"doc_id": "http://169.254.169.254/latest", "title": "a", "filename": "a.pdf"},
                {"doc_id": "http://127.0.0.1:8092/x.pdf", "title": "b", "filename": "b.pdf"},
                {"doc_id": "some-id-not-a-url", "title": "c", "filename": "c.pdf"}]

    server._list_non_etenders_documents = fake_list
    real_details = server._get_tender_details_dict
    server._get_tender_details_dict = lambda *a, **k: {}
    try:
        out = server.list_non_etenders_documents("pcs", "123", "http://169.254.169.254/latest/meta-data")
    finally:
        server._list_non_etenders_documents = real
        server._get_tender_details_dict = real_details
    check("client internal detail_url is not passed on", seen.get("detail_url") == "")
    check("private document links are dropped, ids kept", [d["title"] for d in out] == ["c"])

    # summary
    sql("INSERT INTO credit_wallet (username, balance) VALUES (%s, 100) ON CONFLICT (username) DO UPDATE SET balance = 100", (U2,))
    c2 = client(U2)
    body = {"tender": {"title": "Roads", "description": "", "source": "pcs", "resource_id": "zz1", "contracting_authority": "Council"}, "refresh": True}
    real_chat, real_fetch = server.call_chat_api, server.fetch_tender_documents_and_extract
    server.fetch_tender_documents_and_extract = lambda *a, **k: ("The contractor shall resurface roads.", [], [])

    def balance():
        return sql("SELECT balance FROM credit_wallet WHERE username=%s", (U2,))[0][0]

    try:
        def fail(**k):
            raise RuntimeError("AI down")
        server.call_chat_api = fail
        r = c2.post("/api/summary", json=body, headers=H)
        check("summary with every agent failed is a 503", r.status_code == 503 and not r.get_json()["ok"])
        check("...and the credits are refunded", balance() == 100)
        check("...with no rows in Credit history (charged only once made)",
              sql("SELECT count(*) FROM credit_ledger WHERE username=%s AND reason LIKE '%%summary%%'", (U2,))[0][0] == 0)
        check("...and nothing is saved", sql("SELECT count(*) FROM analyses WHERE username=%s", (U2,))[0][0] == 0)

        server.call_chat_api = lambda **k: json.dumps({"overview": "o", "scope_of_work": ["resurface A", "resurface B"], "requirements": ["r"], "eligibility": ["e"], "key_deadlines": {}, "estimated_value": "1m"})
        r = c2.post("/api/summary", json=body, headers=H)
        check("a good summary is 200", r.status_code == 200 and r.get_json()["ok"])
        check("technical scope kept when the notice has no description", r.get_json()["summary"]["scope_of_work"] == ["resurface A", "resurface B"])
        check("a good summary is charged", balance() < 100)
        sql("UPDATE credit_wallet SET balance = 1 WHERE username=%s", (U2,))
        r = c2.post("/api/summary", json=body, headers=H)
        check("not enough credits is a 402 before anything is made", r.status_code == 402)
        sql("UPDATE credit_wallet SET balance = 97 WHERE username=%s", (U2,))

        # 8 Dec re-test: a Summary whose technical section came back empty is not charged, and its Re-run is free
        paid = balance()

        def no_scope(**k):
            if "technical" in str(k.get("system", "")).lower() or "scope" in str(k.get("system", "")).lower():
                return json.dumps({"scope_of_work": [], "requirements": []})
            return json.dumps({"overview": "o", "eligibility": ["e"], "key_deadlines": {"submission": "x"}, "estimated_value": "1m"})
        server.call_chat_api = no_scope
        rows_before = sql("SELECT count(*) FROM credit_ledger WHERE username=%s AND reason LIKE '%%summary%%'", (U2,))[0][0]
        r = c2.post("/api/summary", json=body, headers=H)
        j = r.get_json()
        check("an incomplete summary says so and is not charged",
              r.status_code == 200 and j.get("credits_used") == 0 and "scope of work" in j["summary"].get("incomplete", []) and balance() == paid)
        # v5 T2: not charged and refunded, simply not charged: Credit history gains no rows
        check("...and Credit history shows no charge and refund",
              sql("SELECT count(*) FROM credit_ledger WHERE username=%s AND reason LIKE '%%summary%%'", (U2,))[0][0] == rows_before)
        server.call_chat_api = lambda **k: json.dumps({"overview": "o", "scope_of_work": ["resurface A"], "requirements": ["r"], "eligibility": ["e"], "key_deadlines": {"submission": "x"}, "estimated_value": "1m"})
        r = c2.post("/api/summary", json=body, headers=H)
        check("...and the Re-run that replaces it is free", r.get_json().get("credits_used") == 0 and balance() == paid)
        r = c2.post("/api/summary", json=body, headers=H)
        check("...but re-running a complete summary is charged", r.get_json().get("credits_used") > 0 and balance() < paid)
    finally:
        server.call_chat_api, server.fetch_tender_documents_and_extract = real_chat, real_fetch
finally:
    for t in ("pipeline", "analyses", "credit_wallet", "credit_transactions", "credit_ledger", "credit_lots"):
        try:
            sql(f"DELETE FROM {t} WHERE username = ANY(%s)", ([U1, U2],))
        except Exception:
            pass

print("failures:", failures)
sys.exit(1 if failures else 0)
