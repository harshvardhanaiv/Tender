"""Clarification spec, batch C4: the email, portal text and Excel log from the ticked questions, statuses, the buyer's
answers (pasted or imported) and their use in the Bid response. Unit tests and the endpoints on a real database.
Run: python tests/test_clarify_c4.py"""
import base64
import io
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("ENABLE_SCHEDULERS", "0")
os.environ.setdefault("ENABLE_EMAIL_SCHEDULER", "0")

from tender_app import clarify_outputs as co  # noqa: E402
from tender_app import clarify_packs as cp  # noqa: E402

TITLE = "SIR ROGER MANWOOD'S SCHOOL PSDS4 ASHP PROJECT"


def q(ref, heading, text, priority="High", src=None, send_first=True, quote=""):
    return {"ref": ref, "heading": heading, "question": text, "priority": priority, "quote": quote,
            "source": src or [{"doc": "ITT", "section": "2.4"}], "send_first": send_first,
            "why_it_matters": "It matters.", "assumption_if_unanswered": f"We assume {ref}."}


def manwood():
    qs = [
        q("P1", "Process and deadlines", "Please confirm the deadline and the address(es) tenders should be sent to.",
          "Critical", [{"doc": "Find a Tender notice"}, {"doc": "ITT", "section": "2.2"}, {"doc": "ITT", "section": "2.4"}],
          quote="13 Dec 2026, 23:59 | 11 Dec 2026, 17:00"),
        q("P4", "Process and deadlines", "Annex I-03 is listed in the ITT but its scope is unclear. Please confirm what it covers.",
          src=[{"doc": "ITT", "section": "7"}]),
        q("E1", "Eligibility and evaluation", "Please confirm that the intended test is Annual Turnover ÷ Tender Price ≥ 2.",
          "Critical", [{"doc": "ITT", "section": "6.1.1"}]),
        q("T1", "Technical and design", "Please confirm whether an alternative manufacturer may be offered.",
          src=[{"doc": "Annex A", "section": "5"}, {"doc": "ITT", "section": "5.2.1"}]),
        q("T2", "Programme and third-party dependencies", "Please confirm UKPN's programmed date for the supply upgrade.",
          src=[{"doc": "ITT", "section": "1.4.2", "page": 3}, {"doc": "Annex A", "section": "10"}]),
        q("L2", "Contract, liability and insurance", "Please confirm the rate and cap for liquidated damages.",
          src=[{"doc": "ITT", "section": "3.9"}], send_first=False),
    ]
    want = {x["question"]: x["ref"] for x in qs}
    fin = cp.finalise(qs, ["works"])["questions"]
    for x in fin:  # the spec's own refs (finalise numbers 1, 2 ... within each group)
        x["ref"] = want[x["question"]]
    a = {"questions_table": fin,
         "fact_sheet": {"buyer_reference": {"label": "Buyer's reference", "values": [{"value": "25/1250", "source": "ITT"}]}},
         "clarification_window": {"status": "open", "deadline": "2 Dec 2026, 17:00", "addressee": "CLARE SLIGHTAM",
                                  "channel": {"kind": "email", "addresses": ["contracts@reenergisegroup.com"], "source": "ITT 2.5"}},
         "notice": {"notice_id": "108691-2026"}}
    co.ensure_fields(fin)
    return a


SENDER = {"name": "JANE SMITH", "role": "Bid Manager", "phone": "01234 567890", "email": "jane@acmeheat.co.uk"}


def test_email_c41():
    a = manwood()
    out = co.email(a, title=TITLE, company="ACME HEAT LTD", sender=SENDER)
    assert out["to"] == "contracts@reenergisegroup.com"
    assert out["subject"] == "Clarification request – Sir Roger Manwood's School PSDS4 ASHP Project (Ref 25/1250) – Batch 1", out["subject"]
    body = out["body"]
    assert body.startswith("Dear Clare Slightam,\n"), body[:40]
    assert "Sir Roger Manwood's School PSDS4 ASHP Project – ITT ref 25/1250 – Find a Tender notice 108691-2026" in body
    assert "before the clarification deadline of 2 Dec 2026, 17:00" in body and "shared with all tenderers" in body
    assert "A. Tender process and documents\nP1. (Find a Tender notice; ITT 2.2 and 2.4) Please confirm the deadline" in body, body
    assert "\nE1. (ITT 6.1.1)" in body and "\nT2. (ITT 1.4.2; Annex A 10)" in body
    assert "confirm receipt of this request" in body
    assert body.rstrip().endswith("Kind regards,\nJane Smith\nBid Manager, Acme Heat Ltd\n01234 567890 · jane@acmeheat.co.uk"), body[-120:]
    assert "[" not in body.replace("[NEEDS", ""), "no category tags"
    assert "MANWOOD" not in body and "ACME" not in body, "no capitals for names"
    print("ok: C4.1 the email has the subject, references, headings, refs, citations and a named sign-off")


def test_untick_and_edit_c42():
    a = manwood()
    qs = a["questions_table"]
    co.apply_updates(qs, [{"ref": r, "include": False} for r in ("P4", "T1", "L2")]
                     + [{"ref": "E1", "question": "Could the Authority clarify the turnover test in ITT 6.1.1?"}])
    body = co.email(a, title=TITLE, company="Acme")["body"]
    assert "P4." not in body and "T1." not in body and "L2." not in body
    assert "Could the Authority clarify the turnover test" in body
    e1 = next(x for x in qs if x["ref"] == "E1")
    assert e1["original_question"].startswith("Please confirm that the intended test")
    rows = co.log_rows(qs)
    assert [r[0] for r in rows] == ["P1", "E1", "T2"], "the log holds the ticked questions"
    assert rows[1][6].startswith("Could the Authority clarify")
    assert [x["ref"] for x in qs] == ["P1", "P4", "E1", "T1", "L2", "T2"], "refs stay stable through edits"
    print("ok: C4.2 unticked and edited questions change the email and the log; refs do not move")


def test_log_c43():
    from openpyxl import load_workbook
    a = manwood()
    data = co.log_xlsx(a["questions_table"], TITLE)
    ws = load_workbook(io.BytesIO(data)).active
    rows = list(ws.iter_rows(values_only=True))
    assert list(rows[0]) == co.LOG_COLUMNS and len(co.LOG_COLUMNS) == 13
    for r in rows[1:]:
        assert all(str(v or "").strip() for v in r[:10]), r
        assert not any(r[10:]), "the bid team fills the last three"
    t2 = next(r for r in rows if r[0] == "T2")
    assert t2[3] == "ITT; Annex A" and t2[4] == "ITT: 1.4.2, p 3; Annex A: 10" and t2[9] == "Not yet sent"
    print("ok: C4.3 13 columns, the first 10 filled")


def test_statuses_and_answers_c44():
    a = manwood()
    qs = a["questions_table"]
    co.apply_updates(qs, [{"ref": "L2", "include": False}])
    sent = co.mark_sent(qs, "2026-11-28")
    assert sent["batch"] == 1 and "L2" not in sent["refs"] and len(sent["refs"]) == 5
    assert co.email(a, title=TITLE, company="x")["count"] == 0, "sent questions are not sent twice"
    co.apply_updates(qs, [{"ref": "L2", "include": True}])
    assert co.email(a, title=TITLE, company="x")["subject"].endswith("Batch 2")
    co.apply_updates(qs, [{"ref": "T2", "answer": "UKPN will complete by 15 Jan 2027; delay is a compensation event."}])
    t2 = next(x for x in qs if x["ref"] == "T2")
    assert t2["status"] == "answered" and t2["answered_on"] and t2["sent_on"] == "2026-11-28"
    bid = co.answered_for_bid(qs)
    assert bid == [{"question": t2["question"], "answer": t2["answer"], "source": f"Our clarification T2, answered {t2['answered_on']}"}]
    # B6 (9 Dec): an answer pasted to a question never marked sent is Answered with no invented Sent date
    co.apply_updates(qs, [{"ref": "L2", "answer": "Yes, the portal accepts PDF only."}])
    l2 = next(x for x in qs if x["ref"] == "L2")
    assert l2["status"] == "answered" and "sent_on" not in l2
    co.apply_updates(qs, [{"ref": "T2", "status": "draft"}])
    assert "sent_on" not in t2 and t2["status"] == "draft"
    print("ok: C4.4 Draft -> Sent (date) -> Answered; the answer is ready for the Bid response")


def test_portal_text():
    a = manwood()
    msgs = co.portal_messages(a, title=TITLE, limit=400)
    assert len(msgs) > 1 and all(len(m) <= 400 for m in msgs), [len(m) for m in msgs]
    assert msgs[0].startswith("Clarification request – Sir Roger Manwood's School PSDS4 ASHP Project (Ref 25/1250) – part 1 of")
    joined = "\n".join(msgs)
    assert "A. Tender process" not in joined and all(f"{r}. (" in joined for r in ("P1", "E1", "T2"))
    one = co.portal_messages(a, title=TITLE)
    assert len(one) == 1 and "part" not in one[0].split("\n")[0]
    print("ok: portal text is plain, keeps the refs, and splits at the limit")


def test_48_hours_preselects_send_first():
    a = manwood()
    for x in a["questions_table"]:
        x.pop("include")
        x["send_first"] = x["ref"] != "L2"  # finalise marks the top ten; here only five are
    co.ensure_fields(a["questions_table"], "closing")
    assert {x["ref"] for x in a["questions_table"] if x["include"]} == {"P1", "P4", "E1", "T1", "T2"}


def test_buyer_log_import():
    from openpyxl import Workbook
    a = manwood()
    wb = Workbook()
    ws = wb.active
    ws.append(["Clarification log – PSDS4 ASHP"])
    ws.append(["No.", "Question", "Response"])
    ws.append([1, "Please confirm UKPN's programmed date for the supply upgrade and whether delay is a relevant event.",
               "UKPN will complete by 15 January 2027."])
    ws.append([2, "What is the liquidated damages rate and cap?", "£500 per week, capped at 10%."])
    ws.append([3, "Is there parking on site?", "Yes, two spaces."])
    buf = io.BytesIO()
    wb.save(buf)
    pairs = co.buyer_pairs("log.xlsx", buf.getvalue())
    assert len(pairs) == 3
    matches = {m["ref"]: m["answer"] for m in co.match_answers(a["questions_table"], pairs)}
    assert matches == {"T2": "UKPN will complete by 15 January 2027.", "L2": "£500 per week, capped at 10%."}, matches
    text = b"Q1. E1. Is the turnover test inverted?\nA1. Yes: Annual Turnover / Tender Price >= 2.\nQ2. Other?\nA2. No."
    m = co.match_answers(a["questions_table"], co.buyer_pairs("log.txt", text))
    assert m[0]["ref"] == "E1", m
    asked = []
    pairs = co.buyer_pairs("log.txt", b"Some prose with no labels.", lambda p: asked.append(p) or json.dumps(
        {"pairs": [{"question": "Annex I-03?", "answer": "Issued as Addendum 1."}]}))
    assert asked and pairs == [{"question": "Annex I-03?", "answer": "Issued as Addendum 1."}]
    print("ok: the buyer's log is read and its answers matched to our refs")


def test_endpoints():
    import server
    from tender_app.db import get_db_connection
    u = "zz_clarify_c4_probe"

    def sql(query, args=(), fetch=False):
        conn = get_db_connection()
        cur = conn.cursor()
        cur.execute(query, args)
        out = cur.fetchall() if fetch else None
        conn.commit()
        cur.close()
        conn.close()
        return out

    def clean():
        for t in ("analyses", "company_profiles", "users"):
            try:
                sql(f"DELETE FROM {t} WHERE username = %s", (u,))
            except Exception:
                pass
    clean()
    sql("INSERT INTO users (username, email, role) VALUES (%s, %s, 'member')", (u, u + "@example.test"))
    sql("INSERT INTO company_profiles (username, name, profile_text, meta_json) VALUES (%s, 'Acme Heat', 'x', %s)",
        (u, json.dumps({"org_name": "ACME HEAT LTD", "contact_name": "Jane Smith", "job_title": "Bid Manager",
                        "email": "jane@acmeheat.co.uk", "phone": "01234 567890"})))
    a = manwood()
    aid = sql("INSERT INTO analyses (username, source, resource_id, tender_title, company, files_json, type, analysis_json) "
              "VALUES (%s, 'find_tender', 'ocds-h6vhtk-07bbf2', %s, 'Acme Heat', '[]', 'analysis', %s) RETURNING id",
              (u, TITLE, json.dumps(a)), fetch=True)[0][0]
    app = server.create_app()
    c = app.test_client()
    with c.session_transaction() as s:
        s["logged_in"] = True
        s["username"] = u
        s["last_activity"] = time.time()
    h = {"X-CSRF-Token": c.get("/api/me").get_json()["csrf_token"]}
    try:
        r = c.get(f"/api/analyses/{aid}/clarification-outputs").get_json()
        assert r["ok"] and r["email"]["to"] == "contracts@reenergisegroup.com"
        assert "Jane Smith\nBid Manager, Acme Heat" in r["email"]["body"], r["email"]["body"][-150:]
        assert r["email_text"].startswith("To: contracts@reenergisegroup.com\nSubject: Clarification request")
        r = c.post(f"/api/analyses/{aid}/clarifications", headers=h, json={"updates": [
            {"ref": "P4", "include": False}, {"ref": "T1", "include": False}, {"ref": "L2", "include": False},
            {"ref": "E1", "question": "Could the Authority clarify the turnover test?"}]}).get_json()
        assert r["ok"] and r["counts"]["ticked"] == 3 and "Could the Authority clarify" in r["email"]["body"]
        log = c.get(f"/api/analyses/{aid}/clarification-log.xlsx")
        assert log.status_code == 200 and "clarification-log-Sir-Roger-Manwood-s-School" in log.headers["Content-Disposition"]
        from openpyxl import load_workbook
        rows = list(load_workbook(io.BytesIO(log.data)).active.iter_rows(values_only=True))
        assert [x[0] for x in rows[1:]] == ["P1", "E1", "T2"]
        r = c.post(f"/api/analyses/{aid}/clarifications", headers=h, json={"action": "mark_sent"}).get_json()
        assert r["sent"]["batch"] == 1 and r["counts"]["sent"] == 3 and r["email"]["count"] == 0
        r = c.post(f"/api/analyses/{aid}/clarifications", headers=h, json={"updates": [
            {"ref": "T2", "answer": "UKPN will complete by 15 January 2027."}]}).get_json()
        t2 = next(x for x in r["questions_table"] if x["ref"] == "T2")
        assert t2["status"] == "answered" and r["counts"]["answered"] == 1
        doc = "Q1. Annex I-03 is listed but not published; please issue it.\nA1. Annex I-03 is issued as Addendum 1."
        r = c.post(f"/api/analyses/{aid}/clarifications/import", headers=h, json={"file": {
            "filename": "buyer-log.txt", "content": base64.b64encode(doc.encode()).decode()}}).get_json()
        assert r["ok"] and r["found"] == 1 and r["matched"][0]["ref"] == "P4", r
        stored = json.loads(sql("SELECT analysis_json FROM analyses WHERE id = %s", (aid,), fetch=True)[0][0])
        p4 = next(x for x in stored["questions_table"] if x["ref"] == "P4")
        assert p4["status"] == "answered" and p4["answer"] == "Annex I-03 is issued as Addendum 1."
        assert c.get("/api/analyses/999999999/clarification-outputs").status_code == 404
        ours = server._our_clarification_answers(u, "find_tender", "ocds-h6vhtk-07bbf2")
        assert {x["question"][:20] for x in ours} == {"Please confirm UKPN'", "Annex I-03 is listed"}, ours
        assert all(x["source"].startswith("Our clarification ") for x in ours)
        print("ok: the endpoints save edits and statuses, build the outputs and import the buyer's log")
    finally:
        clean()


def test_bid_response_reads_answers():
    """The bid writer's published clarifications include our answered questions (C4.4)."""
    import server
    src = open(server.__file__, encoding="utf-8").read()
    i = src.index("published_clar = clarifications_block(stage1_result)")
    assert "_our_clarification_answers(username, source, resource_id)" in src[i - 900:i], "used just before the block"
    assert co.answered_for_bid([{"ref": "T2", "question": "q", "status": "sent", "answer": ""}]) == []


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
    print("ALL PASSED")
