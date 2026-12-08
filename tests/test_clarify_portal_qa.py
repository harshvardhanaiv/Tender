"""Other bidders' questions and the kept pack (Clarification spec, release plan 7 Dec 2026: CQ-R1 N1, C2 stage 5).

- A clarification log is read whatever its labels ("Question 1 -", "Clarification 3:"), and a long log is read whole.
- Find a Tender's published enquiries are a clarification log; a log alone is not the tender pack.
- Through /api/analyse: the files and the portal Q&A the user gave are kept with the tender and read again on a re-run;
  a question another bidder already asked is not asked again, and shows with the buyer's answer.
The pack download and the AI are stubs; the database is real.
Run: python tests/test_clarify_portal_qa.py"""
import base64
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("ENABLE_SCHEDULERS", "0")
os.environ.setdefault("ENABLE_EMAIL_SCHEDULER", "0")

from tender_app import clarify_facts as cf  # noqa: E402
from tender_app import clarify_outputs as co  # noqa: E402
from tender_app import tender_files  # noqa: E402
from tender_app import tender_pack as tp  # noqa: E402


def test_log_labels():
    text = ("Question 1 - Is a site visit mandatory?\nAnswer - No, but recommended.\n"
            "Question 2 - Can we use subcontractors?\nAnswer - Yes, with consent.\n"
            "Clarification 3: Is the ITT deadline 11 or 13 Dec?\nResponse: 11 Dec at 12:00.\n")
    pairs = co.log_pairs(text)
    assert [p["answer"] for p in pairs] == ["No, but recommended.", "Yes, with consent.", "11 Dec at 12:00."], pairs
    print("ok: a log is split by its own labels")


def test_long_log_read_whole():
    # no labels the regex knows: the AI reads it, in slices, so question 300 is read as well as question 1
    rows = [f"Ref {i}) Bidder asked whether item {i} is included | Buyer said item {i} is included" for i in range(1, 301)]
    text = "\n".join(rows) * 3
    calls = []

    def ask(prompt):
        calls.append(len(prompt))
        piece = prompt[len(co.EXTRACT_QA):]
        found = sorted({int(x.split()[1].rstrip(")")) for x in piece.split("\n") if x.startswith("Ref ")})
        return json.dumps({"pairs": [{"question": f"Is item {i} included?", "answer": f"Item {i} is included."} for i in found]})

    pairs = co.log_pairs(text, ask)
    assert len(calls) >= 2 and max(calls) < 70_000, calls
    assert len(pairs) == 300 and pairs[-1]["question"] == "Is item 300 included?", len(pairs)
    print("ok: a long log is read in slices, every question once")


def test_enquiries_and_pack_status():
    release = {"tender": {"enquiries": [
        {"description": "Is the asbestos survey available?", "answer": "Yes, see Annex D."},
        {"title": "Unanswered", "answer": ""}]}}
    doc = tp.enquiries_doc(release)
    assert doc["kind"] == "qa_log" and doc["qa_pairs"] == [{"question": "Is the asbestos survey available?",
                                                             "answer": "Yes, see Annex D."}]
    assert tp.enquiries_doc({"tender": {}}) is None
    qa = cf.published_qa([doc])
    assert qa["pairs"][0]["n"] == 1 and qa["documents"] == [doc["name"]]
    pack = {"portal": {"name": "Kent Business Portal", "url": "https://www.kentbusinessportal.org.uk/"}}
    v = tp.view([tp.notice_doc("Find a Tender notice", "x"), doc], pack)
    assert v["status"] == "portal" and "Kent Business Portal" in v["message"], "a Q&A log alone is not the pack"
    pasted = tp.read_file(tender_files.QA_FILENAME, b"Q1. Is parking available?\nA1. Yes.")
    assert tp.mark_qa(pasted)[0]["kind"] == "qa_log", "the pasted portal log is read as a clarification log"
    print("ok: Find a Tender's published Q&A is read; a log alone still asks for the pack")


# ---------------------------------------------------------------------------
# Through /api/analyse
# ---------------------------------------------------------------------------

U = "zz_clarify_portal_qa"
SEEN = []


def endpoint():
    import server
    from tender_app.credits import grant_credits
    from tender_app.db import get_db_connection
    from tests import test_clarify_c2_endpoint as c2

    def sql(q, a=()):
        conn = get_db_connection()
        cur = conn.cursor()
        cur.execute(q, a)
        conn.commit()
        cur.close()
        conn.close()

    def clean():
        for t in ("analyses", "credit_lots", "credit_ledger", "credit_wallet", "users", "bid_uploads", "tender_qa_logs"):
            try:
                sql(f"DELETE FROM {t} WHERE username = %s", (U,))
            except Exception:
                pass

    def fake_fetch(source, resource_id, detail_url, max_chars=120000, uploads=None, report=None, pasted_text=""):
        SEEN.append([name for name, _ in uploads or []])
        docs = list(c2.DOCS)
        for name, data in uploads or []:
            docs += tp.mark_qa(tp.read_file(name, data))
        if report is not None:
            report.update({"status": "documents", "label": "", "documents": [{"name": "ITT", "status": "read"}],
                           "_documents": docs, "_facts": c2.FACTS})
        return "ITT text", ["ITT"], []

    clean()
    sql("INSERT INTO users (username, email, role) VALUES (%s, %s, 'member')", (U, U + "@example.test"))
    conn = get_db_connection()
    grant_credits(conn, U, 200, "test", "portal-qa")
    conn.close()
    server.init_db()
    server.fetch_tender_documents_and_extract = fake_fetch
    server.call_chat_api = c2.fake_ai
    server._get_tender_details_dict = lambda *a, **k: {}
    app = server.create_app()
    c = app.test_client()
    with c.session_transaction() as s:
        s["logged_in"] = True
        s["username"] = U
        s["last_activity"] = time.time()
    token = c.get("/api/me").get_json()["csrf_token"]
    tender = {"title": "Sir Roger Manwood's School PSDS4 ASHP Project", "source": "find_tender",
              "resource_id": "ocds-h6vhtk-07bbf2", "cpv_codes": "45331000"}
    spec = base64.b64encode(b"Annex A: the heat pump specification.").decode()
    log = "Q1. Please confirm the liquidated damages rate and cap.\nA1. GBP 500 per week, capped at 10% (Annex C-01 cl. 2.5)."

    def run(**extra):
        r = c.post("/api/analyse", headers={"X-CSRF-Token": token},
                   json={"tender": tender, "company": "Acme Heat Ltd", "refresh": True, **extra})
        body = r.get_json()
        assert r.status_code == 200 and body.get("ok"), (r.status_code, body)
        return body["analysis"]

    try:
        a = run(files=[{"filename": "Annex A.txt", "content": spec}], qa_text=log)
        assert SEEN[-1] == ["Annex A.txt", tender_files.QA_FILENAME], SEEN[-1]
        avoid = {x["question"]: x for x in a["questions_to_avoid"]}
        hit = avoid.get("Please confirm the liquidated damages rate and cap.")
        assert hit and "asked by another bidder" in hit["answered_in"] and "GBP 500" in hit["answer"], a["questions_to_avoid"]
        assert all("liquidated" not in q["question"] for q in a["questions_table"])
        assert a["published_qa"]["pairs"][0]["answer"].startswith("GBP 500") and a["answered_check"]["already_asked"] == 1

        # The re-run (a reopen from History sends no files): the same pack and the same portal log
        run()
        assert SEEN[-1] == ["Annex A.txt", tender_files.QA_FILENAME], SEEN[-1]
        r = c.get(f"/api/tender-qa-log?tender_key=find_tender:ocds-h6vhtk-07bbf2")
        assert r.get_json()["text"] == log

        # The window showed the kept set and the user removed everything
        run(files=[], files_shown=True, qa_text="")
        assert SEEN[-1] == [], SEEN[-1]
        run()
        assert SEEN[-1] == [], "nothing removed comes back"
        print("ok: /api/analyse keeps the files and the portal Q&A with the tender, re-reads them, and drops a question "
              "another bidder already asked")
    finally:
        clean()


if __name__ == "__main__":
    test_log_labels()
    test_long_log_read_whole()
    test_enquiries_and_pack_status()
    endpoint()
    print("ALL PASSED")
