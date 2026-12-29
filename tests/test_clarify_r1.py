"""Clarification release CQ-R1 (7 Dec re-test): the whole pack is read, the notice history and the published
clarification log included; a custom tender keeps its pasted text, deadline and files across runs.
The AI is a stub; the database is real (a zz_ probe user, removed afterwards).
Run: python tests/test_clarify_r1.py"""
import json
import os
import re
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("ENABLE_SCHEDULERS", "0")
os.environ.setdefault("ENABLE_EMAIL_SCHEDULER", "0")

from tender_app import tender_pack as tp, clarify_facts as cf  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
LOG = open(os.path.join(HERE, "fixtures", "matthewsgreen_reconstructed", "Clarification_log_6_Nov.txt"), encoding="utf-8").read()

# Manwood's record as Find a Tender publishes it (trimmed): three notice versions, the last one moved the deadline
MANWOOD = {
    "compiledRelease": {"id": "ocds-h6vhtk-07bbf2-2026-12-07T14:42:51Z", "ocid": "ocds-h6vhtk-07bbf2", "tender": {
        "title": "Sir Roger Manwood's School - Sixth Form Heat Pump Project", "specialRegime": ["concession"],
        "submissionTerms": {"electronicSubmissionPolicy": "notAllowed"}, "procurementMethod": "open",
        "procurementMethodDetails": "Open procedure", "mainProcurementCategory": "works",
        "lots": [{"contractPeriod": {"startDate": "2026-12-21T00:00:00Z", "endDate": "2027-03-31T23:59:59+01:00"}}],
        "amendments": [{"id": "115680-2026", "description": "Change in submission deadline to Friday 11 December 2026"}]}},
    "releases": [
        {"id": "108125-2026", "tag": ["tender"], "date": "2026-11-13T15:24:38Z",
         "tender": {"tenderPeriod": {"endDate": "2026-12-13T23:59:59Z"}, "enquiryPeriod": {"endDate": "2026-12-02T23:59:59Z"},
                    "submissionMethodDetails": "Bid submissions to be emailed to:\nD.Bowles@SRMS.kent.sch.uk"}},
        {"id": "108691-2026", "tag": ["tenderUpdate"], "date": "2026-11-16T17:26:58Z",
         "tender": {"tenderPeriod": {"endDate": "2026-12-13T23:59:00Z"}}},
        {"id": "115680-2026", "tag": ["tenderUpdate"], "date": "2026-12-07T14:42:51Z",
         "tender": {"tenderPeriod": {"endDate": "2026-12-11T17:00:00Z"},
                    "amendments": [{"description": "Change in submission deadline to Friday 11 December 2026"}]}},
    ]}


def test_notice_record():
    facts = tp.record_facts(MANWOOD["compiledRelease"], MANWOOD["releases"])
    assert facts["notice_id"] == "115680-2026", facts["notice_id"]  # was blank: the compiled id is a date
    assert facts["special_regime"] == "concession" and facts["electronic_submission"] == "Not allowed", facts
    assert facts["contract_start"] == "21 Dec 2026" and facts["procurement_method"] == "open", facts
    block = tp.facts_block(facts)
    assert "Special regime: concession" in block and "Tenders may be submitted electronically: Not allowed" in block
    hist = tp.notice_history(MANWOOD)
    assert "Notice 108125-2026 (original notice" in hist and "Tender deadline: 13 Dec 2026 23:59" in hist, hist
    assert "Notice 115680-2026 (change notice" in hist and "Tender deadline: 11 Dec 2026 17:00" in hist, hist
    assert "Change stated by the buyer: Change in submission deadline to Friday 11 December 2026" in hist
    assert tp.notice_history({"compiledRelease": {"tender": {}}, "releases": [{"id": "1"}]}) == ""
    print("ok: notice number, special regime, electronic submission, contract dates and every notice version are read")


def test_qa_log_detection():
    doc = tp.read_file("Clarification_log_6_Nov.txt", LOG.encode())[0]
    assert tp.is_qa_log(doc), "named and numbered Q/A"
    anon = tp.read_file("upload.txt", LOG.encode())[0]
    assert tp.is_qa_log(anon), "numbered Q1./A1. pairs, whatever the file is called"
    assert tp.is_qa_log({"name": "x.pdf", "doc_type": "clarifications", "chunks": []}), "Find a Tender document type"
    itt = tp.read_file("ITT.txt", b"1. Introduction\nThe Authority invites tenders.\n2. Clarifications\nQuestions by email.")[0]
    assert not tp.is_qa_log(itt)
    assert not tp.is_qa_log({"name": "ITT - Clarification process.pdf", "chunks": []}), "an ITT is not a log"
    marked = tp.mark_qa([anon, itt])
    assert marked[0]["kind"] == "qa_log" and marked[1]["kind"] == "document"
    text = tp.render(marked)
    assert "=== Published clarification log: upload.txt" in text and "=== Document: ITT.txt ===" in text
    print("ok: a published clarification log is recognised by type, name or its Q/A numbering, and labelled for the model")


def test_pasted_documents():
    text = ("Document 1 - Expression of Interest\nThe Council invites expressions of interest by 1 November 2026.\n"
            "Document 2 - Running costs\nThe Council will cover utilities and cleaning.\n"
            "Document 3 - Heads of Terms\n13. The tenant pays all utilities and cleaning.\n"
            "Document 4 - Clarification log\n" + LOG)
    docs = tp.pasted_documents(text)
    assert [d["name"] for d in docs] == ["Document 1 - Expression of Interest", "Document 2 - Running costs",
                                          "Document 3 - Heads of Terms", "Document 4 - Clarification log"], [d["name"] for d in docs]
    assert docs[3]["kind"] == "qa_log" and all(d["status"] == "read" for d in docs)
    one = tp.pasted_documents("The Council seeks an operator for the community centre.")
    assert [d["name"] for d in one] == ["Your pasted text"]
    assert tp.pasted_documents("  ") == []
    view = tp.own_view(docs)
    assert view["status"] == "documents" and view["message"] == "Using your pasted text / uploads (4 documents)", view
    assert not view["notice_url"] and "portal" not in view["message"].lower()
    print("ok: pasted text is read as documents (one per 'Document n' heading) and labelled as the user's own")


def test_published_qa():
    docs = tp.mark_qa(tp.read_file("Clarification_log_6_Nov.txt", LOG.encode()))
    qa = cf.published_qa(docs)
    assert qa["documents"] == ["Clarification_log_6_Nov.txt"] and len(qa["pairs"]) >= 4, qa
    p4 = next(p for p in qa["pairs"] if "sinking fund" in p["question"].lower())
    assert "2,500" in p4["answer"], p4
    block = cf.published_qa_block(qa)
    assert block.startswith("ALREADY ASKED BY OTHER BIDDERS") and "Q: Is the sinking fund contribution fixed?" in block
    qs = [{"question": "Please confirm whether the sinking fund contribution is fixed each year.", "reference": "HoT"},
          {"question": "Please confirm who is the fire-safety responsible person for the building.", "reference": "HoT"},
          {"question": "Please confirm whether there will be a schedule of condition agreed before the lease starts.", "reference": "Doc 1"}]
    kept, asked = cf.drop_already_asked(qs, qa)
    assert [q["question"][:30] for q in kept] == ["Please confirm who is the fire"], kept
    assert len(asked) == 2 and asked[0]["answered_in"].startswith("Clarification_log_6_Nov.txt, Q") and asked[0]["published_question"]
    # the verify step sees the log as the buyer's log
    idx = cf.passages(docs)
    assert idx and idx[0]["where"].startswith("Published clarification log Clarification_log_6_Nov.txt")
    # an unnumbered log goes to the AI
    loose = tp.mark_qa([{"name": "Tender queries.pdf", "status": "read", "kind": "document", "unit": "pages",
                         "chunks": [(1, "", "Does the price include VAT?  The price excludes VAT.")]}])
    qa2 = cf.published_qa(loose, lambda prompt: json.dumps({"pairs": [{"question": "Does the price include VAT?",
                                                                         "answer": "The price excludes VAT."}]}))
    assert qa2["pairs"] == [{"n": 1, "doc": "Tender queries.pdf", "question": "Does the price include VAT?",
                             "answer": "The price excludes VAT."}], qa2
    assert cf.published_qa([]) == {"documents": [], "pairs": []}
    print("ok: other bidders' questions are read from the log, given to the writers, and not asked again")


def test_window_tender_deadline():
    sheet = cf.build_fact_sheet(None, {}, {"submission_deadline": "2026-12-31", "contracting_authority": "Wokingham"})
    from datetime import datetime, timezone
    w = cf.clarification_window(sheet, now=datetime(2026, 12, 8, tzinfo=timezone.utc))
    assert w["deadline"] == "" and w["tender_deadline"] == "31 Dec 2026 (no time stated)" and not w["tender_deadline_passed"], w
    print("ok: a custom tender's typed deadline reaches the clarification header (N3)")


# ---------------------------------------------------------------------------
# A custom tender through /api/analyse: the pasted text comes back on a re-run from History (N1)
# ---------------------------------------------------------------------------

U = "zz_clarify_r1_probe"
RID = "custom-1765000000000"
SEEN: list[dict] = []


def test_custom_tender_endpoint():
    import server
    from tender_app.credits import grant_credits
    from tender_app.db import get_db_connection

    def sql(q, a=()):
        conn = get_db_connection()
        cur = conn.cursor()
        cur.execute(q, a)
        conn.commit()
        cur.close()
        conn.close()

    def cleanup():
        for t in ("analyses", "credit_lots", "credit_ledger", "credit_wallet", "custom_tenders", "bid_uploads", "users"):
            try:
                sql(f"DELETE FROM {t} WHERE username = %s", (U,))
            except Exception:
                pass

    real_fetch = server.fetch_tender_documents_and_extract

    def spy_fetch(source, resource_id, detail_url, max_chars=120000, uploads=None, report=None, pasted_text=""):
        SEEN.append({"source": source, "pasted": pasted_text, "uploads": [n for n, _ in uploads or []]})
        return real_fetch(source, resource_id, detail_url, max_chars=max_chars, uploads=uploads, report=report,
                          pasted_text=pasted_text)

    def fake_ai(system="", user="", **kw):
        if "Extract and return this JSON" in user:
            return json.dumps({"verified_authority": "Wokingham Borough Council", "fact_sheet": {}})
        if "QUESTIONS AND PASSAGES" in user:
            ids = [int(x) for x in re.findall(r"### Question id (\d+)", user)]
            return json.dumps({"results": [{"id": i, "verdict": "NOT_ANSWERED", "assumption": "We assume so."} for i in ids]})
        if "ALREADY ASKED BY OTHER BIDDERS" in user and user.startswith("Find, in the documents below"):
            return json.dumps({"questions": [
                {"heading": "Commercial and pricing", "priority": "High", "source": [{"doc": "Document 3 - Heads of Terms", "section": "13"}],
                 "question": "Is the sinking fund contribution fixed?"},
                {"heading": "Commercial and pricing", "priority": "Critical", "source": [{"doc": "Document 2 - Running costs"}],
                 "question": "Document 2 says the Council covers utilities and cleaning, whereas Heads of Terms clause 13 says the tenant pays them. Please confirm which applies."}]})
        return json.dumps({"questions": [], "nothing_to_ask": ["Payment and social value"]})  # settled, not silent

    text = ("Document 1 - Expression of Interest\nWokingham Borough Council invites expressions of interest to operate "
            "the Matthewsgreen Community Centre under a lease.\nDocument 2 - Running costs\nThe Council will cover "
            "utilities and cleaning.\nDocument 3 - Heads of Terms\n13. The tenant pays all utilities and cleaning.\n"
            "Document 4 - Clarification log\n" + LOG)
    cleanup()
    sql("INSERT INTO users (username, email, role) VALUES (%s, %s, 'member')", (U, U + "@example.test"))
    conn = get_db_connection()
    grant_credits(conn, U, 80, "test", "r1")
    conn.close()
    server.fetch_tender_documents_and_extract = spy_fetch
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
        # the custom tender page saves the details and text the moment the tender is created
        r = c.put(f"/api/custom-tender/{RID}", headers={"X-CSRF-Token": token}, json={
            "row": {"title": "Matthewsgreen Community Centre", "contracting_authority": "Wokingham Borough Council",
                    "submission_deadline": "2026-12-31"}, "text": text})
        assert r.status_code == 200 and r.get_json()["ok"], r.get_json()
        got = c.get(f"/api/custom-tender/{RID}").get_json()
        assert got["row"]["submission_deadline"] == "2026-12-31" and len(got["pasted"]) == 4, got

        # 1st run: from the bid assistant, with the whole row
        first = c.post("/api/analyse", headers={"X-CSRF-Token": token}, json={
            "tender": {"title": "Matthewsgreen Community Centre", "source": "custom", "resource_id": RID,
                       "description": text, "submission_deadline": "2026-12-31"}, "company": "AIVHUB LTD", "refresh": True})
        # 2nd run: reopened from History, which sends only the title and id
        second = c.post("/api/analyse", headers={"X-CSRF-Token": token}, json={
            "tender": {"title": "Matthewsgreen Community Centre", "source": "custom", "resource_id": RID},
            "company": "AIVHUB LTD", "refresh": True})
        for r in (first, second):
            body = r.get_json()
            assert r.status_code == 200 and body.get("ok"), (r.status_code, body)
            a = body["analysis"]
            assert a["pack"]["message"] == "Using your pasted text / uploads (4 documents)", a["pack"]
            assert [d["name"] for d in a["pack"]["documents"]][3] == "Document 4 - Clarification log"
            assert a["clarification_window"]["tender_deadline"] == "31 Dec 2026 (no time stated)", a["clarification_window"]
            assert not a["notice_only"], "pasted text is a full read"
            assert len(a["published_qa"]["pairs"]) >= 4
            avoid = [x for x in a["questions_to_avoid"] if x.get("published_question")]
            assert avoid and "sinking fund" in avoid[0]["question"].lower(), a["questions_to_avoid"]
            # (the lease checks of 9 Dec, A7, add the core lease topics the pasted text does not cover)
            assert [q["question"][:20] for q in a["questions_table"] if q.get("origin") != "pack_check"] == ["Document 2 says the "], a["questions_table"]
            assert next(q for q in a["questions_table"] if q["question"].startswith("Document 2"))["origin"] == "contradiction"
        assert SEEN[0]["pasted"] == text.strip() and SEEN[1]["pasted"] == text.strip(), "the re-run reads the saved text"
        print("ok: a custom tender's pasted text, deadline and documents are kept and reused on a re-run from History (N1, N3, N4)")
    finally:
        cleanup()


def test_slices_read_everything():
    # a pack bigger than the AI service accepts in one request: every passage is in exactly one slice
    docs = []
    for d in range(6):
        chunks = [(p, f"{d}.{p}", f"DOC{d}-PAGE{p} " + "text " * 2500) for p in range(1, 9)]  # ~100k chars a document
        docs.append({"name": f"Annex {d}", "unit": "pages", "kind": "document", "status": "read", "chunks": chunks})
    parts = tp.slices(docs, 60_000)
    assert all(len(s) <= 60_000 for s in parts) and len(parts) >= 10, [len(s) for s in parts]
    joined = "\n".join(parts)
    for d in range(6):
        for p in range(1, 9):
            assert joined.count(f"DOC{d}-PAGE{p} ") == 1, (d, p)
    assert "=== Document: Annex 0 (continued, part 2) ===" in joined and "[Annex 5 | page 8 | section 5.8]" in joined
    core = tp.core_text(docs + [{"name": "ITT", "unit": "pages", "kind": "document", "status": "read",
                                 "chunks": [(1, "2.2", "Tenders by 17:00 on 11 December 2026.")]}], 60_000)
    assert "Tenders by 17:00 on 11 December 2026." in core and len(core) <= 60_000
    assert not any(d.get("read_percent") for d in docs), "the core text does not mark documents as cut"
    print("ok: a large pack is read in slices the AI accepts, every page in one of them (Manwood's calls were failing)")


def test_generate_over_slices_and_notice_only():
    from tender_app import clarify_packs as cpk
    prompts = []

    def ask(p):
        prompts.append(p)
        return json.dumps({"questions": [], "nothing_to_ask": ["Social value"]})
    run = cpk.generate(ask, tender_context="CORE", known_facts="", packs=["works"], documents_received=["ITT"], sheet={},
                       slice_contexts=["PART-A", "PART-B", "PART-C"])
    packs = [p for p in prompts if p.startswith(cpk.GENERATOR)]
    assert run["calls"] == 1 + 3 * 2 and len(packs) == 6, run["calls"]
    assert sum(p.endswith("PART-B") for p in packs) == 2 and "PART 2 OF 3" in next(p for p in packs if p.endswith("PART-B"))
    assert next(p for p in prompts if p.startswith("Find, in the documents")).endswith("CORE"), "contradictions: the core"
    assert run["nothing_to_ask"] == ["Social value"]
    prompts.clear()
    run = cpk.generate(ask, tender_context="NOTICE", known_facts="", packs=["works"], documents_received=[], sheet={},
                       notice_only_portal=True)
    assert all("THE TENDER PACK HAS NOT BEEN READ" in p for p in prompts if p.startswith(cpk.GENERATOR))
    cov = cpk.coverage([], [], cpk.pack_prompts(["works"]), pack_unread=True)
    assert {c["status"] for c in cov} == {"upload the pack to check"}
    print("ok: every slice is worked through every heading; a notice-only portal run asks only about the notice")


def test_answer_must_cover_every_part():
    """Manwood 8 Dec: "payment terms, valuation process and retention release" was marked answered by a quote on payment
    alone; the retention part must still be asked. A one-point question, or a quote in other words, is the AI's call."""
    q = {"question": "What are the payment terms, valuation process and retention release conditions?"}
    assert cf.part_left_open(q, "Payment terms: Payment will be made on a monthly progress basis")
    assert not cf.part_left_open(q, "Monthly valuations; payment within 30 days; retention 5%, half released at completion")
    assert not cf.part_left_open({"question": "What are the site working hours?"}, "08:00 to 18:00 Monday to Friday")
    assert not cf.part_left_open({"question": "Who insures the building and contents?"}, "JCT 6.7 Option C applies")
    # The fact-sheet shortcut: a figure the line does not state, or a part it does not touch, goes to the AI instead
    cap = {"question": "Is the Contractor's liability for all other claims capped at £1,000,000?"}
    assert cf._fact_misses(cap, "Insurance levels: Public and Products Liability Insurance: £5 million")
    assert cf._fact_misses(q, "Payment terms: Payment will be made on a monthly progress basis")
    assert not cf._fact_misses({"question": "What is the tender deadline?"}, "Tender deadline: 11 Dec 2026, 17:00")
    # ...and a "partly answered" rewrite that keeps only one part is not used
    full = {"question": "What are the full payment terms, valuation process and retention release provisions, including the length of the defects liability period?"}
    assert cf.part_left_open(full, "Please confirm our understanding that the defects liability period is 12 months from practical completion.")
    print("ok: a quote answering one part of a several-part question does not drop the question")


def test_answered_check_fixes():
    sheet = cf.build_fact_sheet({"award_criteria": "Quality 60; Price 40"}, {}, {})
    convert = {"question": "Please confirm how the 0-5 item scores convert to the section totals and are scaled to the 20/15/15/10% weightings."}
    what = {"question": "Please confirm the evaluation weighting between price and quality."}
    assert cf.answered_by_facts(convert, sheet) is None, "how scores convert is not answered by 60/40 (gold E3)"
    assert cf.answered_by_facts(what, sheet), "what the weighting is, is answered"
    contra = {"question": "ITT 6.1.1 defines the ratio as Tender Price / Turnover >= 2. Please confirm the intended test.",
              "origin": "contradiction"}
    plain = {"question": "Is there a defects period?"}
    docs = [{"name": "ITT", "unit": "pages", "kind": "document", "chunks": [(16, "6.1.1", "Tender Price / Company Annual Turnover >= 2 defects period 12 months")]}]

    def ask(prompt):
        ids = [int(x) for x in re.findall(r"### Question id (\d+)", prompt)]
        return json.dumps({"results": [{"id": i, "verdict": "PARTLY", "quote": "x", "where": "ITT 6.1.1",
                                        "rewritten": "Please confirm our understanding that it is as written."} for i in ids]})
    out = cf.check_answered([contra, plain], docs, {}, ask)
    kept = {q["question"][:12]: q for q in out["kept"]}
    assert kept["ITT 6.1.1 de"]["question"] == contra["question"], "a contradiction keeps its wording"
    assert kept["Please confi"]["check"] == "partly answered"
    print("ok: 'how do the scores convert' is kept; a contradiction is never reworded to take one side")


def test_contact_from_itt_text():
    from tender_app import clarify_facts as cf
    docs = [
        {"name": "Find a Tender notice", "chunks": [(1, "Contact", "Email: d.bowles@srms.kent.sch.uk questions")]},
        {"name": "ITT - Manwood.pdf", "kind": "document", "chunks": [
            (1, "13", "Author  Clare Slightam (Project Manager)  Email: clare@reenergisegroup.com  Version 1.0"),
            (4, "2.1", "Confirmation that the Tenderer will attend a site visit must be received by email to "
                       "contracts@reenergisegroup.com by the date. Any requests for clarification or additional information "
                       "should be submitted by email to contracts@reenergisegroup.com by the date indicated in Section 2.2."),
            (5, "2.5", "2.5. Communications All communications during this tender shall be directed through the ReEnergise "
                       "Project Manager. We ask that the Tenderer does not communicate directly with the Client. Written "
                       "communications shall be made via email to contracts@reenergisegroup.com."),
        ]},
    ]
    got = cf.contact_facts(docs)
    assert got["clarification_channel"][0]["value"] == "email: contracts@reenergisegroup.com", got
    assert got["clarification_addressee"][0]["value"] == "Clare Slightam, Project Manager", got
    api = {"contact_email": "d.bowles@srms.kent.sch.uk"}
    w = cf.clarification_window(cf.build_fact_sheet(api, got))
    assert w["channel"]["addresses"] == ["contracts@reenergisegroup.com"], w["channel"]
    w["addressee"] = cf.clarification_window(cf.build_fact_sheet(api, got))["addressee"]
    assert cf.email_lines(w, "Sir Roger Manwood's School")[1] == "Dear Clare Slightam,", w
    assert cf.contact_facts([docs[0]]) == {}, "the notice's buyer contact is not read as the ITT's"
    named = got["clarification_addressee"]
    assert cf.role_only([{"value": "ReEnergise Project Manager"}], named), "a role alone gives way to the named person"
    assert not cf.role_only([{"value": "Clare Slightam (Project Manager)"}], named)
    assert not cf.role_only([{"value": "Procurement Team"}], named), "a different addressee is kept"
    print("ok: the ITT's clarification address and named contact are read from its text; the notice contact is the fallback")


def test_consolidate_paraphrases():
    from tender_app import clarify_packs as cp
    qs = [{"question": "Which address takes tenders: D.Bowles or Gareth?", "heading": "Process and deadlines", "priority": "Critical",
           "source": [{"doc": "Notice"}]},
          {"question": "Must tenders be sent to both email addresses?", "heading": "Process and deadlines", "priority": "High",
           "source": [{"doc": "ITT", "section": "2.4"}]},
          {"question": "What is the completion date?", "heading": "Programme", "priority": "High", "source": [{"doc": "Contract"}]},
          {"question": "Please confirm the completion date and any sections.", "heading": "Programme", "priority": "Medium",
           "source": [{"doc": "PCI"}]},
          {"question": "Will an equivalent heat pump be accepted?", "heading": "Technical", "source": [{"doc": "Scope"}]},
          {"question": "Please provide the planning conditions.", "heading": "Technical", "source": [{"doc": "ITT"}]}]
    seen = []

    def ask(prompt):
        seen.append(prompt)
        lines = re.findall(r"^(\d+)\. \[[^\]]*\] (.*)$", prompt, re.M)
        addr = [int(i) for i, t in lines if "address" in t]
        comp = [int(i) for i, t in lines if "completion" in t]
        return json.dumps({"groups": [addr, comp, [99, 4]]})
    out = cp.consolidate([dict(q) for q in qs], ask)
    assert len(seen) == 1 and len(out) == 4, [q["question"] for q in out]
    first = out[0]
    assert first["priority"] == "Critical" and len(first["source"]) == 2 and first["merged"], first
    assert len(cp.consolidate([dict(q) for q in qs], lambda p: (_ for _ in ()).throw(RuntimeError("down")))) == 5
    # A long list: every question of one heading is in the same call, wherever it sits in the list
    filler = [{"question": f"Topic{n} clause{n} item{n}?","heading": f"H{n % 7}",
               "source": [{"doc": "ITT"}]} for n in range(300)]
    long_qs = filler[:150] + [dict(qs[0])] + filler[150:] + [dict(qs[1])]
    seen.clear()
    out = cp.consolidate(long_qs, ask)
    hits = [sum("address" in t for _, t in re.findall(r"^(\d+)\. \[[^\]]*\] (.*)$", p, re.M)) for p in seen]
    assert [h for h in hits if h] == [2], hits
    assert len(out) == len(long_qs) - 1, len(out)
    # The same deadline under two headings (Mathewsgreen P1 / C1): merged by the last pass across the headings
    two = ([{"question": f"Process point{n} alpha{n}?", "heading": "Process and deadlines", "source": [{"doc": "ITT"}]} for n in range(4)]
           + [{"question": f"Commercial point{n} beta{n}?", "heading": "Commercial and pricing", "source": [{"doc": "ITT"}]} for n in range(4)])
    two[0]["question"] = "Which tender deadline applies, 1 Nov or 8 Nov?"
    two[4]["question"] = "Please confirm the tender deadline: 8 Nov or 31 Dec?"
    seen.clear()

    def ask_deadline(prompt):
        seen.append(prompt)
        lines = re.findall(r"^(\d+)\. \[[^\]]*\] (.*)$", prompt, re.M)
        return json.dumps({"groups": [[int(i) for i, t in lines if "deadline" in t]]})
    out = cp.consolidate([dict(q) for q in two], ask_deadline)
    assert len(seen) == 3 and len(out) == 7, (len(seen), [q["question"] for q in out])
    print("ok: questions asking the buyer the same thing in other words are merged, keeping the clearest and all sources")


def test_consolidate_keeps_other_points():
    """Mathewsgreen: the AI put fire safety with staffing and business rates with insurance; those stay questions of
    their own, while the deadline paraphrases and the planning-condition questions still merge."""
    from tender_app import clarify_packs as cp
    qs =[{"question": t, "heading": h, "source": "Doc | 2.1", "quote": "x"} for t, h in [
        ("Is the operator required to staff the centre during all opening hours, and what minimum staffing levels apply?", "Scope and specification"),
        ("Who is the fire-safety responsible person for the building, and what are the evacuation arrangements?", "Site, access and safety"),
        ("Please confirm who insures the building and contents, the policy excess, and the cover levels required.", "Commercial and pricing"),
        ("Please confirm who is liable for business rates, whether any relief applies, and how it is apportioned.", "Commercial and pricing"),
        ("Which deadline applies for submission of expressions of interest: 8 November 2026 at 23:00 or 31 December 2026 at 23:59?", "Process and deadlines"),
        ("Which date and time is the definitive deadline for submission of expressions of interest?", "Process and deadlines"),
        ("Please provide the full text of planning conditions 12, 13, 52 and 55.", "Site, access and safety"),
        ("What opening hours and noise limits do planning conditions 12, 13, 52 and 55 impose?", "Site, access and safety"),
    ]]
    def ask(prompt):
        lines = {t: int(i) for i, t in re.findall(r"^(\d+)\. \[[^\]]*\] (.*)$", prompt, re.M)}

        def pick(*words):
            return [i for t, i in lines.items() if any(w in t for w in words)]
        return json.dumps({"groups": [pick("Is the operator required", "Who is the fire-safety"),
                                      pick("Please confirm who insures", "Please confirm who is liable"),
                                      pick("Which deadline", "Which date and time"),
                                      pick("Please provide the full text", "What opening hours")]})
    out = cp.consolidate([dict(q) for q in qs], ask)
    texts = [q["question"] for q in out]
    assert len(out) == 6, texts
    assert any("fire-safety" in t for t in texts) and any("staff" in t for t in texts), texts
    assert any("business rates" in t for t in texts) and any("insures" in t for t in texts), texts
    assert sum("expressions of interest" in t for t in texts) == 1, texts
    assert sum("12, 13, 52 and 55" in t for t in texts) == 1, texts
    print("ok: an AI group that puts different points together does not lose the odd one out")


if __name__ == "__main__":
    for fn in (test_notice_record, test_qa_log_detection, test_pasted_documents, test_published_qa,
               test_window_tender_deadline, test_slices_read_everything, test_generate_over_slices_and_notice_only,
               test_answer_must_cover_every_part, test_answered_check_fixes,
               test_contact_from_itt_text, test_consolidate_paraphrases,
               test_consolidate_keeps_other_points,
               test_custom_tender_endpoint):
        fn()
    print("ALL PASSED")
