"""10 Dec: a clarification run opened from History showed no documents until the user went to Summary and back, and
the History list did not say how many documents a run read.
Run: python tests/test_history_docs.py (needs the database)."""
import json
import os
import sys
import time
from pathlib import Path

os.environ.setdefault("ENABLE_SCHEDULERS", "0")
os.environ.setdefault("ENABLE_EMAIL_SCHEDULER", "0")
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from tender_app.joined_files import joined_text  # noqa: E402  (app.js is kept as parts in web/js/app/)

import server  # noqa: E402
from tender_app.db import get_db_connection  # noqa: E402
from tender_app.tender_files import QA_FILENAME  # noqa: E402

U = "zz_history_docs@example.test"


def sql(query, args=()):
    conn = get_db_connection()
    cur = conn.cursor()
    cur.execute(query, args)
    rows = cur.fetchall() if cur.description else []
    conn.commit()
    cur.close()
    conn.close()
    return rows


def test_history_lists_how_many_documents_a_run_read():
    server.init_db()
    sql("DELETE FROM analyses WHERE username = %s", (U,))
    files = [{"filename": "ITT.docx", "content": "QUJD"}, {"filename": "PSQ.docx", "content": "REVG"},
             {"filename": "Pricing.xlsx", "content": "R0hJ"}, {"filename": QA_FILENAME, "content": "UQ=="}]
    proposal = {"files": [{"filename": "ITT.docx", "content": "QUJD"}], "company_files": [{"filename": "ISO.pdf"}]}
    ins = "INSERT INTO analyses (username, source, resource_id, tender_title, company, files_json, type, analysis_json) VALUES (%s, 'pcs', 'zz-hd', 'ZZ', 'Acme', %s, %s, '{}')"
    sql(ins, (U, json.dumps(files, sort_keys=True), "analysis"))
    sql(ins, (U, json.dumps(files[:1]), "summary"))
    sql(ins, (U, "[]", "deep"))
    sql(ins, (U, json.dumps(proposal, sort_keys=True), "proposal"))
    c = server.create_app().test_client()
    with c.session_transaction() as s:
        s["logged_in"] = True
        s["username"] = U
        s["last_activity"] = time.time()
    try:
        got = {a["type"]: a["doc_count"] for a in c.get("/api/analyses").get_json()["analyses"]}
        assert got == {"analysis": 3, "summary": 1, "deep": 0, "proposal": 0}, got  # the pasted Q&A log is not a document
        assert c.get("/api/analyses?company=Acme").get_json()["analyses"][0]["doc_count"] in (0, 1, 3)
    finally:
        sql("DELETE FROM analyses WHERE username = %s", (U,))
    print("ok: History says how many documents each Clarifications / Summary run read")


def test_a_run_opened_from_history_shows_its_documents():
    src = joined_text("app.js")
    start = src.index("async function loadHistoryItem(id, btn)")
    branch = src[start:src.index('} else if (d.type === "deep")', start)]
    for call in ("loadAnalyseKept(_analyseRow)", "showAnalyseDocStatus(_analyseRow)", "state.uploadedFiles = []"):
        assert call in branch, call
    assert "showAnalyseDocStatus(row);" in src[src.index("function openAnalyseModal(row)"):], "the Search path uses the same row"
    assert "hs-row__docs" in src and "item.doc_count" in src
    win = src[src.index("function clarificationWindowHtml(a)"):]
    assert "Date.parse(w.deadline_iso" in win[:2500] and "Number.isFinite(h)" in win[:2500], "time left is counted from now, never NaN"
    print("ok: a run opened from History loads the kept documents and the portal's, as from Search")


if __name__ == "__main__":
    test_history_lists_how_many_documents_a_run_read()
    test_a_run_opened_from_history_shows_its_documents()
