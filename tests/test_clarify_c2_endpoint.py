"""Batch C2 through /api/analyse: the fact sheet, the window, the answered check and assumptions reach the result.
The tender pack download and the AI are stubs; the database is real (credits are charged and the analysis is saved).
Run: python tests/test_clarify_c2_endpoint.py"""
import json
import os
import re
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("ENABLE_SCHEDULERS", "0")
os.environ.setdefault("ENABLE_EMAIL_SCHEDULER", "0")

import server  # noqa: E402
from tender_app.credits import grant_credits  # noqa: E402
from tender_app.db import get_db_connection  # noqa: E402

U = "zz_clarify_c2_probe"
DOCS = [{"name": "ITT", "unit": "pages", "kind": "document", "status": "read", "chunks": [
    (3, "1.4.2", "The network upgrade is to be installed (by others) prior to electrical installation."),
    (8, "2.5", "Clarification questions must be emailed to contracts@reenergisegroup.com by 17:00 on 2 December 2026."),
]}]
FACTS = {"buyer": "Sir Roger Manwood's School", "contact_email": "D.Bowles@SRMS.kent.sch.uk",
         "clarification_deadline": "2026-12-02T23:59:00Z", "tender_deadline": "2026-12-13T23:59:00Z",
         "award_criteria": "Price 40; Quality 60", "value": 178000}


def fake_fetch(source, resource_id, detail_url, max_chars=120000, uploads=None, report=None, pasted_text=""):
    if report is not None:
        report.update({"status": "documents", "label": "", "documents": [{"name": "ITT", "status": "read", "pages": 20}],
                       "_documents": DOCS, "_facts": FACTS})
    return "[ITT | page 8 | section 2.5]\nClarification questions must be emailed ...", ["ITT"], []


def fake_ai(system="", user="", **kw):
    if "Extract and return this JSON" in user:  # stage 1
        assert "fact_sheet" in user and "SOURCES" not in user
        return json.dumps({"verified_authority": "Sir Roger Manwood's School", "fact_sheet": {
            "clarification_deadline": [{"value": "2026-12-02T17:00", "source": "ITT 2.5"}],
            "clarification_channel": [{"value": "email: contracts@reenergisegroup.com", "source": "ITT 2.5"}],
            "clarification_addressee": [{"value": "Clare Slightam", "source": "ITT 2.5"}],
            "payment_terms": [{"value": "30 days", "source": "ITT 3.6"}],
            "buyer_reference": [{"value": "25/1250", "source": "ITT"}]}})
    if "QUESTIONS AND PASSAGES" in user:  # the answered check
        ids = [int(x) for x in re.findall(r"### Question id (\d+)", user)]
        texts = dict(zip(ids, re.findall(r"### Question id \d+: (.*)", user)))
        return json.dumps({"results": [
            {"id": i, "verdict": "ANSWERED", "quote": "installed (by others)", "where": "ITT 1.4.2"} if "network" in texts[i]
            else {"id": i, "verdict": "NOT_ANSWERED", "assumption": f"We assume item {i}."} for i in ids]})
    assert "KNOWN FACTS" in user, "the writers are told what is already known"
    if user.startswith("Find, in the documents below"):  # batch C3: the contradiction scan
        assert "DOCUMENTS RECEIVED:\n- ITT" in user
        return json.dumps({"questions": [
            {"heading": "Commercial and pricing", "question": "Please confirm the payment terms.", "priority": "High",
             "source": [{"doc": "ITT", "section": "3.6"}]},
            {"heading": "Technical and design", "question": "Who installs the network upgrade?", "priority": "High",
             "source": [{"doc": "ITT", "section": "1.4.2", "page": 3}]},
        ]})
    assert "You are a UK public-sector bid manager" in user, user[:80]  # a pack call
    if "## Contract, liability and insurance" in user:
        return json.dumps({"questions": [
            {"heading": "Contract, liability and insurance", "priority": "Critical",
             "question": "Please confirm the liquidated damages rate and cap.", "source": [{"doc": "ITT", "section": "3.4"}]},
            {"heading": "Contract, liability and insurance", "priority": "High",
             "question": "Will TUPE apply to the school's site staff?", "source": [{"doc": "ITT", "section": "3.9"}]},
            {"heading": "Contract, liability and insurance", "priority": "High",
             "question": "Please confirm the warranty bond amount.", "source": []},
        ], "nothing_to_ask": ["Funding or grant conditions"]})
    return json.dumps({"questions": [], "nothing_to_ask": []})


def sql(q, a=()):
    conn = get_db_connection()
    cur = conn.cursor()
    cur.execute(q, a)
    conn.commit()
    cur.close()
    conn.close()


def main():
    for t in ("analyses", "credit_lots", "credit_ledger", "credit_wallet", "users"):
        try:
            sql(f"DELETE FROM {t} WHERE username = %s", (U,))
        except Exception:
            pass
    sql("INSERT INTO users (username, email, role) VALUES (%s, %s, 'member')", (U, U + "@example.test"))
    conn = get_db_connection()
    grant_credits(conn, U, 50, "test", "c2")
    conn.close()

    server.fetch_tender_documents_and_extract = fake_fetch
    server.call_chat_api = fake_ai
    server._get_tender_details_dict = lambda *a, **k: {}
    app = server.create_app()
    c = app.test_client()
    with c.session_transaction() as s:
        s["logged_in"] = True
        s["username"] = U
        s["last_activity"] = time.time()
    token = c.get("/api/me").get_json()["csrf_token"]
    try:
        r = c.post("/api/analyse", headers={"X-CSRF-Token": token}, json={
            "tender": {"title": "Sir Roger Manwood's School PSDS4 ASHP Project", "source": "find_tender",
                       "resource_id": "ocds-h6vhtk-07bbf2", "cpv_codes": "45331000", "contracting_authority": "Sir Roger Manwood's School"},
            "company": "Acme Heat Ltd", "refresh": True})
        body = r.get_json()
        assert r.status_code == 200 and body.get("ok"), (r.status_code, body)
        a = body["analysis"]
        assert a["fact_sheet"]["clarification_deadline"]["conflict"], a["fact_sheet"]["clarification_deadline"]
        w = a["clarification_window"]
        assert w["status"] == "closed" and w["deadline"] == "2 Dec 2026, 17:00", w  # today is after 2 Dec 2026
        assert w["channel"]["addresses"] == ["contracts@reenergisegroup.com"]
        qs = [q["question"] for q in a["questions_table"]]
        assert len(qs) == 2 and "clarification deadline" in qs[0] and qs[1] == "Please confirm the liquidated damages rate and cap.", qs
        assert [(q["no"], q["ref"]) for q in a["questions_table"]] == [(1, "P1"), (2, "L1")]
        assert all(q["send_first"] for q in a["questions_table"])
        # C3: the packs, the coverage list, and what was dropped
        assert [x["id"] for x in a["packs"]] == ["works"], a["packs"]
        cov = {c["heading"]: c for c in a["coverage"]}
        assert cov["Funding or grant conditions"]["status"] == "nothing to ask" and "Staff transfer (TUPE)" not in cov
        assert cov["Contract, liability and insurance"]["count"] == 1
        reasons = sorted(d["reason"] for d in a["dropped"])
        assert reasons == ["no source in the documents", "outside this tender's sector"], a["dropped"]
        assert a["send_first"] == ["P1", "L1"] and "checklist" not in a
        assert "2 questions across 2 groups" in a["executive_summary"], a["executive_summary"]
        avoid = {x["question"]: x for x in a["questions_to_avoid"]}
        assert "Please confirm the payment terms." in avoid and "Who installs the network upgrade?" in avoid, avoid
        assert a["answered_check"] == {"checked": 4, "dropped": 2, "already_asked": 0, "against_documents": True}, a["answered_check"]
        assert a["priority_questions"]["critical"] == qs and not a["priority_questions"]["high"], "counts match the list"
        assert "1. Tender process and deadlines" in a["final_draft"] and "\nL1. (ITT 3.4) Please confirm the liquidated" in a["final_draft"]
        assert a["final_draft"].startswith("To: contracts@reenergisegroup.com"), a["final_draft"][:120]
        assert "Dear Clare Slightam," in a["final_draft"] and "[Legal]" not in a["final_draft"]
        assert a["mode"] == "assumptions" and "(ref P1). We assume item" in a["assumptions_draft"], a.get("assumptions_draft")
        assert "Ref 25/1250" in a["assumptions_draft"]
        assert "_documents" not in a["pack"] and "_facts" not in a["pack"], "the pack text is not saved"
        assert "contracts@reenergisegroup.com" in a["submission_instructions"]["where_to_submit"]
        print("ok: /api/analyse returns the fact sheet, the closed window, assumptions, the ITT address, "
              "and drops what the pack answers")
    finally:
        for t in ("analyses", "credit_lots", "credit_ledger", "credit_wallet", "users"):
            try:
                sql(f"DELETE FROM {t} WHERE username = %s", (U,))
            except Exception:
                pass
    print("ALL PASSED")


if __name__ == "__main__":
    main()
