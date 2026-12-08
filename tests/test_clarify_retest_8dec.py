"""8 Dec local re-test of the Colchester custom tender: the question-list fails.

A3 asked where to download a listed document; about half the questions cited only "(ITT)"; A1 cited "Your custom
tender details"; pricing questions that the missing Pricing Document answers were asked; "Covered by the pack" was shown
for sections whose own document was missing; A2 called two wordings of one submission route a contradiction and was
cut off mid-sentence; "a score of 50% on the financial standing assessment model" was taken for a 50% financial question.
"""
from __future__ import annotations

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tender_app import bid_release5, clarify_facts, clarify_packs as cp  # noqa: E402

ITT = "0509-PA - Replacement Windows & Doors of Housing Stock - ITT & Bidder Guidance - SVP - PA23 v2 - Issued Nov 2026.docx"
BR = "0509-PA - Replacement Windows & Doors of Housing Stock - Bidder Response - SVP - PA23 v2 - Issued Nov 2026.docx"
PSQ = "0509-PA - Replacement Windows & Doors of Housing Stock - PSQ - PA23 - Issued 2026 v1.docx"
RECEIVED = [ITT, BR, PSQ]
MISSING = [{"name": "Windows and Doors Pricing Document 2026", "cited_in": "ITT 1.1"},
           {"name": "NWAD2026-External Replacements (Windows Doors) V2-2026-11-06", "cited_in": "ITT 1.1"},
           {"name": "CBH - Windows and Doors - Pre-Construction Information (2) (2)", "cited_in": "ITT 1.1"}]
DOCS = [{"name": ITT, "chunks": [(3, "12.2", "Contractors working in residents' homes must carry identification at all times."),
                                 (5, "5.5.7", "Bidders must name each file with the tender reference and question number.")]}]


def q(heading, text, **kw):
    return {"heading": heading, "priority": kw.pop("priority", "High"), "question": text, **kw}


def run(questions):
    return cp.finalise(questions, ["works", "windows", "housing"], "", RECEIVED, MISSING, documents=DOCS, uploads_only=True)


def test_document_requests_never_asked():
    out = run([q("Tender process and documents", "The ITT lists 'Windows and Doors Pricing Document 2026' as a tender "
                 "document, but it is not included in the pack. Please confirm where bidders can download it.",
                 origin="contradiction", source=[{"doc": "ITT"}])])
    assert out["questions"] == [], out["questions"]
    names = [d["name"] for d in out["missing_documents"]]
    assert "Windows and Doors Pricing Document 2026" in names
    assert "CBH - Windows and Doors - Pre-Construction Information" in names  # no "(2) (2)"
    print("ok: 'please confirm where bidders can download it' is an upload prompt, not a question (A3)")


def test_citations():
    out = run([
        q("Tender process and documents", "(ITT; Your custom tender details) Which dates apply?", origin="contradiction",
          source=[{"doc": f"{ITT} | section Procurement Timetable"}, {"doc": "Your custom tender details"}]),
        q("Eligibility (PSQ)", "For Q13.a and Q13.b, how many years of accounts are required (ITT & Bidder Guidance, Part 3)?",
          source=[{"doc": PSQ}]),
        q("Residents, users and access", "Must operatives carry identification?", source=[{"doc": "ITT"}],
          quote="Contractors working in residents' homes must carry identification"),
        q("Contract and risk", "Are liquidated damages stated?", source=[{"doc": "ITT"}]),
    ])
    by = {x["question"][:12]: x for x in out["questions"]}
    cites = {k: cp.short_cite(v) for k, v in by.items()}
    a1 = next(v for v in out["questions"] if v["group"] == "A")
    assert cp.short_cite(a1) == "ITT Procurement Timetable" and "custom tender" not in a1["question"], (cp.short_cite(a1), a1)
    b1 = next(v for v in out["questions"] if v["group"] == "B")
    assert cp.short_cite(b1) == "PSQ Q13.a" and "ITT & Bidder Guidance" not in b1["question"], (cp.short_cite(b1), b1)
    g1 = next(v for v in out["questions"] if v["group"] == "G")
    assert cp.short_cite(g1) == "ITT 12.2", cites  # found from the quoted words
    f1 = next(v for v in out["questions"] if v["group"] == "F")
    assert cp.short_cite(f1).startswith("Not stated in: ITT"), cites  # the documents are silent: said so, not "(ITT)"
    for v in out["questions"]:
        for s in v["source"]:
            assert ".docx" not in str(s), v["source"]  # the Excel log's Document column too
    print("ok: every question cites a short name and section, or says the documents do not state it")


def test_held_for_missing_pricing_document():
    out = run([q("Quantities and pricing", "Is the pricing basis a lump sum or a schedule of rates, and how should items "
                 "missing from the Pricing Matrix be priced?", source=[{"doc": "ITT"}]),
               q("Quantities and pricing", "Are prices fixed for the whole term, or is indexation applied?", source=[{"doc": "ITT"}])])
    assert [h["document"] for h in out["held_for_documents"]] == ["Windows and Doors Pricing Document 2026"]
    assert len(out["questions"]) == 1 and "indexation" in out["questions"][0]["question"]
    cov = {c["letter"]: c for c in cp.coverage(out["questions"], ["Scope and specification", "Health, safety and CDM"],
                                               cp.pack_prompts(["works"]), missing=out["missing_documents"])}
    assert cov["D"]["status"] == "upload the missing document to check" and cov["D"]["waiting_for"].startswith("NWAD2026")
    assert cov["H"].get("waiting_for") and cov["C"].get("waiting_for") is None
    print("ok: questions the missing Pricing Document answers wait for it; D and H are not 'covered by the pack'")


def test_one_route_in_two_wordings_is_not_a_contradiction():
    sheet = clarify_facts.build_fact_sheet(None, {"submission_method": [
        {"value": "Delta eSourcing portal (https://www.delta-esourcing.com) for quality and commercial responses; Social "
                  "Value Portal (https://app.socialvalueportal.com/) for social value", "source": "ITT 5.1"},
        {"value": "Delta e-sourcing portal (www.delta-esourcing.com, Access Code: QW7443CMU6) and Social Value Portal",
         "source": "ITT Submission of Tenders"}]}, {"source": "custom"})
    assert not sheet["submission_method"]["conflict"]
    sheet = clarify_facts.build_fact_sheet(None, {"submission_method": [
        {"value": "Delta eSourcing portal", "source": "ITT 5.1"}, {"value": "email to tenders@council.gov.uk", "source": "PSQ 2"}]},
        {"source": "custom"})
    assert sheet["submission_method"]["conflict"]
    long = {"value": "x" * 10, "shown": "Delta eSourcing portal for quality responses; " + "Social Value Portal for the social value return " * 6,
            "source": "ITT 5.1"}
    qs = cp.fact_conflict_questions({"submission_method": {"label": "Submission method", "conflict": True,
                                                           "values": [long, {"value": "email", "source": "PSQ"}]}})
    assert "…" not in qs[0]["question"] and "(and more)" in qs[0]["question"], qs[0]["question"]
    print("ok: one submission route worded twice is not asked; long values are never cut mid-sentence")


def test_financial_standing_is_not_a_scored_question():
    assert bid_release5.financial_question_weight(
        "The minimum level of economic and financial standing is a score of 50% on the financial standing assessment "
        "model. Quality 60%, Price 40%.") == 0
    assert bid_release5.financial_question_weight("Question 4. Financial sustainability and business plan. Weighting 40%.") == 40
    print("ok: the PSQ's financial standing pass mark is not 'a question worth 50% of the marks'")


if __name__ == "__main__":
    for fn in (test_document_requests_never_asked, test_citations, test_held_for_missing_pricing_document,
               test_one_route_in_two_wordings_is_not_a_contradiction, test_financial_standing_is_not_a_scored_question):
        fn()
    print("ALL PASSED")
