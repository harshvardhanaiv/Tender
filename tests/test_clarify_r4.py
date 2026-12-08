"""CQ-R4 of the clarification release plan (7 Dec 2026): the email of section 6.

R4.1  Manwood -> Email: subject with Ref 25/1250, the ITT and notice references, headings, refs P1/E1/T1, short document
      citations, a named sign-off, no category tags, no capitals in names. Conflicts quote short sources and one-line
      values, and '£178,000' / '178000 GBP' are not a conflict.
Run: python tests/test_clarify_r4.py
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from tender_app import clarify_facts as cf  # noqa: E402
from tender_app import clarify_outputs as co  # noqa: E402
from tender_app import clarify_packs as cp  # noqa: E402

ITT = "ITT - Sir Roger Manwood's School PSDS4.pdf"


def test_short_names_and_citations():
    assert cp.short_doc(ITT) == "ITT"
    assert cp.short_doc("Annex C-01 Draft Contract.docx") == "Annex C-01"
    assert cp.short_doc("Annex A-01 Project Scope.pdf") == "Annex A-01"
    assert cp.short_doc("Find a Tender notice data (published fields)") == "Find a Tender notice"
    assert cp.short_doc("Document 2 - Update note 13 Oct and Heads of Terms") == "Document 2"
    assert cp.short_doc("Specification.pdf") == "Specification"
    q = {"source": [{"doc": "Find a Tender notice"}, {"doc": "Find a Tender notice data (published fields)", "section": "Special regime"},
                    {"doc": f"{ITT} | page 4 | section 2.2"}, {"doc": "ITT", "section": "2.4", "page": 4},
                    {"doc": "Annex C-01 Draft Contract.docx", "section": "Schedule 2"}]}
    assert cp.short_cite(q) == "Find a Tender notice; ITT 2.2 and 2.4; Annex C-01 Schedule 2", cp.short_cite(q)
    print("ok: citations are short: each document once, with its clause numbers, no pages or field names")


def test_conflicts_read_cleanly():
    sheet = cf.build_fact_sheet(
        {"clarification_deadline": "2026-12-02T23:59:00+00:00", "value_ex_vat": "£178,000"},
        {"clarification_deadline": [{"value": "2 December 2026 17:00", "source": f"{ITT}, page 4, section 2.2"}],
         "value_ex_vat": [{"value": "178000 GBP", "source": "Find a Tender notice data (published fields)"}],
         "submission_method": [{"value": "Tenders are to be submitted by e-mail to:\ncontracts@reenergisegroup.com",
                                "source": f"{ITT} | page 4 | section 2.4"},
                               {"value": "Bid submissions to be emailed to:\nD.Bowles@SRMS.kent.sch.uk", "source": "Find a Tender notice"}]})
    assert not (sheet.get("value_ex_vat") or {}).get("conflict"), "the same value written two ways is not a conflict"
    qs = {q["issue"]: q for q in cp.fact_conflict_questions(sheet)}
    dl = next(q for q in qs.values() if "clarification deadline" in q["question"])
    assert dl["question"].startswith("The sources give different values for the clarification deadline: "), dl["question"]
    assert "ITT 2.2 gives 2 Dec 2026, 17:00" in dl["question"] and ".pdf" not in dl["question"], dl["question"]
    sub = next(q for q in qs.values() if "submission method" in q["question"])
    assert "\n" not in sub["question"] and "ITT 2.4 gives Tenders are to be submitted" in sub["question"], sub["question"]
    print("ok: a conflict names the short sources, gives one-line values, and asks one thing")


def _analysis():
    q = lambda ref, group, text, src, **kw: dict({"ref": ref, "group": group, "question": text, "source": src,
                                                 "priority": "High", "status": "draft", "include": True}, **kw)
    return {
        "notice": {"notice_id": "115680-2026"},
        "fact_sheet": {"buyer_reference": {"values": [{"value": "25/1250 ITT-01", "source": ITT},
                                                      {"value": "SRMSGRANGEHEAT", "source": "Find a Tender notice"},
                                                      {"value": "RePP 25/1250", "source": "Annex A-01 Project Scope.pdf"},
                                                      {"value": "25/1250", "source": "Annex G-01"}]}},
        "clarification_window": {"channel": {"kind": "email", "addresses": ["contracts@reenergisegroup.com"], "source": ITT},
                                 "addressee": "Clare Slightam, Project Manager", "deadline": "2 Dec 2026, 17:00"},
        "questions_table": [
            q("P1", "P", f"({ITT} | page 4 | section 2.2; Find a Tender notice) The clarification deadline differs.",
              [{"doc": f"{ITT} | page 4 | section 2.2"}, {"doc": "Find a Tender notice"}], category="Process and deadlines"),
            q("E1", "E", "Please confirm the turnover test is Annual Turnover ÷ Tender Price ≥ 2.", [{"doc": "ITT", "section": "6.1.1"}]),
            q("T1", "T", "Please confirm whether an alternative manufacturer may be offered.",
              [{"doc": "Annex A-01 Project Scope.pdf", "section": "5"}, {"doc": ITT, "section": "5.2.1"}]),
            q("T2", "T", "Unticked question.", [{"doc": "ITT"}], include=False),
        ],
    }


def test_manwood_email():
    out = co.email(_analysis(), title="SIR ROGER MANWOOD'S SCHOOL PSDS4 ASHP PROJECT", company="PRIORITY PLUMBING LTD",
                   sender={"name": "Jo Smith", "role": "Bid Manager", "phone": "01234 567890", "email": "jo@pp.co.uk"})
    text = co.email_text(out)
    lines = text.split("\n")
    assert lines[0] == "To: contracts@reenergisegroup.com", lines[0]
    assert lines[1] == "Subject: Clarification request – Sir Roger Manwood's School PSDS4 ASHP Project (Ref 25/1250) – Batch 1", lines[1]
    assert "Dear Clare Slightam," in lines
    assert "Sir Roger Manwood's School PSDS4 ASHP Project – ITT ref 25/1250 ITT-01 – Find a Tender notice 115680-2026" in lines
    assert "before the clarification deadline of 2 Dec 2026, 17:00" in text and "anonymised and shared with all tenderers" in text
    assert "P1. (ITT 2.2; Find a Tender notice) The clarification deadline differs." in lines, [l for l in lines if l.startswith("P1")]
    assert "E1. (ITT 6.1.1) Please confirm" in text
    assert "T1. (Annex A-01 5; ITT 5.2.1) Please confirm whether" in text
    assert "Unticked" not in text and "T2." not in text
    assert lines[-4:] == ["Kind regards,", "Jo Smith", "Bid Manager, Priority Plumbing Ltd", "01234 567890 · jo@pp.co.uk"], lines[-4:]
    assert "[" not in text.replace("[NEEDS INPUT", ""), "no category tags"
    assert ".pdf" not in text and "page 4" not in text
    headings = [l for l in lines if l[:3] in ("1. ", "2. ", "3. ")]
    assert len(headings) == 3, headings
    print("ok: Manwood's email has the subject, references, headings, refs, short citations and a named sign-off")


def test_missing_documents_are_asked_for():
    register = [(20, "6.2.4", "Page 20 of 20\n7.\nDocument Register\nThe table below provides a document register"),
                (20, "Annex A-01", "Annex A-01\nProject Scope"), (20, "Annex C-01", "Annex C-01\nDraft Contract"),
                (20, "Annex I-01a", "Annex I-01a\nAsbestos Reinspection Survey"), (20, "Annex I-02", "Annex I-02\nUKPN plan"),
                (20, "Annex I-03", "Annex I-03"), (20, "", "KronoHP Quotation and Equipment List")]
    docs = [{"name": "Find a Tender notice", "chunks": [(1, "", "Annex Z-99 of another project")]},
            {"name": ITT, "kind": "document", "chunks": register},
            {"name": "Annex A-01 Project Scope.pdf", "chunks": []}, {"name": "Annex C-01 Draft Contract.docx", "chunks": []},
            {"name": "Annex I-01a Asbestos Reinspection Survey Report.pdf", "chunks": []},
            {"name": "Annex I-02 UKPN-8500379853-Proposal Plan.pdf", "chunks": []}]
    qs = cf.missing_document_questions(docs)
    assert [q["question"] for q in qs] == [
        "Annex I-03 (KronoHP Quotation and Equipment List) is listed in the tender documents but has not been published "
        "with them. Please could it be issued?"], qs
    assert cp.short_cite(qs[0]) == "ITT 7" and qs[0]["origin"] == "missing_document"
    # a list where most entries were not received is not this pack's register
    assert cf.missing_document_questions([docs[1], {"name": "Annex A-01 Project Scope.pdf", "chunks": []}]) == []
    # the register that lists it does not count as answering it
    out = cf.check_answered(qs, docs, {}, lambda p: '{"results": [{"id": 0, "verdict": "ANSWERED", "quote": "Annex I-03"}]}')
    assert len(out["kept"]) == 1 and not out["answered"], out
    assert "confirm what the passages already say plainly" in cf.VERIFY_PROMPT
    print("ok: a document the register lists but the buyer never issued is asked for (Manwood P4)")


if __name__ == "__main__":
    for fn in (test_short_names_and_citations, test_conflicts_read_cleanly, test_manwood_email,
               test_missing_documents_are_asked_for):
        fn()
    print("ALL PASSED")
