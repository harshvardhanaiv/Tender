"""8 Dec round 2 of the Colchester re-test: what still failed after the first two fix commits.

A1 was still a CRITICAL contradiction for one submission route; D1-D7 asked what the missing documents say; the site
visit, contract value, contract form across the extensions, nil social value return, make-safe and asbestos were not
raised on either run; the Things to confirm still asked for the job titles the company text gives; the "Already
answered" list kept a long file name and "(2) (2)"; TUPE was dropped as "outside this tender's sector" although the
ITT raises it.
"""
from __future__ import annotations

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tender_app import bid_writer, clarify_facts, clarify_packs as cp  # noqa: E402

ITT = "0509-PA - Replacement Windows & Doors of Housing Stock - ITT & Bidder Guidance - SVP - PA23 v2 - Issued Nov 2026.docx"
MISSING = [{"name": n} for n in ("Windows and Doors Pricing Document 2026", "NWAD2026-External Replacements (Windows Doors) V2-2026-11-06",
                                 "CBH - Windows and Doors - Pre-Construction Information", "Compliance Matrix", "Preliminaries",
                                 "Design Risk Assessment", "Contractor Code of Conduct")]
ITT_TEXT = ("FORM OF TENDER. Having examined the drawings and other documents therein and having visited the site, do hereby "
            "offer to complete the works. Terms and Conditions of Contract will be the JCT Minow Works Contract, 2024 "
            "edition. The contract is for 1 year with the option to extend by a further 1 + 1 years. Performance Bond, "
            "Parent Company Guarantee and Collateral Warranties: Pass/Fail. Bidders are reminded that a nil return will "
            "score 0 for this section. Replacement windows and doors to occupied homes. The Council has considered the "
            "Transfer of Undertakings (Protection of Employment) Regulations 2006.")


def test_one_route_is_not_a_contradiction():
    sheet = clarify_facts.build_fact_sheet(None, {"submission_method": [
        {"value": "Delta eSourcing portal for quality and commercial; Social Value Portal for social value", "source": "ITT 5.1"},
        {"value": "Delta e-sourcing (www.delta-esourcing.com) and the Social Value Portal", "source": "Bidder Response"}]},
        {"source": "custom"})
    a1 = {"heading": "Tender process and documents", "origin": "contradiction", "priority": "Critical",
          "question": "The ITT says quality and commercial responses go through Delta eSourcing and social value through "
                      "the Social Value Portal. Please confirm which portal to submit through."}
    other = {"heading": "Tender process and documents", "origin": "contradiction",
             "question": "The ITT says submit through Delta, the PSQ says by email to tenders@colchester.gov.uk. Which applies?"}
    kept, dropped = clarify_facts.drop_false_route_contradictions([a1, other], sheet)
    assert kept == [other] and dropped[0]["answer"].startswith("Not a contradiction"), (kept, dropped)
    print("ok: one submission route named in two documents is not a CRITICAL contradiction")


def test_questions_about_missing_documents_wait():
    qs = [{"heading": "Scope and specification", "question": t} for t in (
        "What does the Compliance Matrix require bidders to complete?", "Does the specification require PAS 24 doors?",
        "Do the prelims allow site storage?", "What hazards does the Pre-Construction Information identify?",
        "Does the Design Risk Assessment place design liability on the contractor?",
        "What rates does the Pricing Document use?", "What does the Code of Conduct require of operatives?",
        "How many properties are in each block?")]
    kept, held = cp.hold_for_missing(qs, MISSING)
    assert [q["question"] for q in kept] == ["How many properties are in each block?"], kept
    assert len(held) == 7 and {h["document"] for h in held} == {m["name"] for m in MISSING}
    print("ok: D1-D7 wait for the documents they ask about")


def test_must_ask_points_are_raised_every_run():
    out = cp.must_ask([], ["works", "housing", "windows"], ITT_TEXT)
    qs = " | ".join(q["question"] for q in out)
    for words in ("visited the site", "estimated contract value", "extension years", "nil social value return",
                  "make it safe", "asbestos"):
        assert words in qs, (words, qs)
    jct = next(q for q in out if "extension years" in q["question"])
    assert jct["quote"].startswith("Terms and Conditions") or "JCT Minow Works" in jct["quote"], jct["quote"]
    # a point a question already covers is not added twice
    asked = [{"question": "Will a site visit be arranged?"}, {"question": "Is asbestos present in the surrounds?"}]
    again = " | ".join(q["question"] for q in cp.must_ask(asked, ["works", "housing", "windows"], ITT_TEXT))
    assert "visited the site" not in again and "asbestos" not in again
    # a value the documents state is not asked
    priced = ITT_TEXT + " The estimated contract value is £1,200,000 over the term."
    assert not any("contract value" in q["question"] for q in cp.must_ask([], ["works"], priced))
    # through finalise: numbered and cited
    fin = cp.finalise([], ["works", "housing", "windows"], ITT_TEXT, [ITT], MISSING,
                      documents=[{"name": ITT, "chunks": [(None, "1.1", ITT_TEXT)]}], uploads_only=True)
    refs = {q["ref"]: cp.short_cite(q) for q in fin["questions"]}
    assert len(refs) == 6 and all(c for c in refs.values()), refs
    print("ok: the six review points are raised on every run when the documents give the trigger")


def test_job_title_from_company_text():
    r = {"cover_letter": {"content": "Signed: Tom Price, [NEEDS INPUT: job title of Tom Price]"},
         "itt_question_responses": [{"question_number": "2.2", "response": "Led by Caroline Corrigan "
                                                                         "([NEEDS INPUT: Caroline Corrigan's job title])."}]}
    n = bid_writer.fill_known_roles(r, '{"key_staff": "Tom Price, Managing Director"}',
                                    "ANSWER BANK: Our Bid Manager, Caroline Corrigan, leads every bid.")
    assert n == 2 and "Managing Director" in r["cover_letter"]["content"], r
    assert "(Bid Manager)" in r["itt_question_responses"][0]["response"], r
    print("ok: a job title the company text gives is not asked for")


def test_already_answered_list_is_tidy():
    items = cp.tidy_answered([{"question": "Where are the documents?", "answered_in": f"{ITT} | section 5.5",
                               "answer": "Use the Message Centre for CBH - Windows and Doors - Pre-Construction Information (2) (2)"},
                              {"question": "x", "answered_in": "Clarification log.txt, Q3 (asked by another bidder)"}], [ITT])
    assert items[0]["answered_in"] == "ITT 5.5" and "(2)" not in items[0]["answer"], items
    assert items[1]["answered_in"] == "Clarification log, Q3 (asked by another bidder)", items
    print("ok: the Already answered list uses short names")


def test_tupe_kept_when_the_itt_raises_it():
    q = {"heading": "Contract and risk", "question": "Where should bidders indicate whether TUPE applies?", "source": [{"doc": "ITT"}]}
    assert not cp.off_topic(q, ["works", "housing", "windows"], ITT_TEXT)
    assert cp.off_topic(q, ["works"], "Replacement windows.")
    assert "TUPE" in cp.off_topic_reason(q)
    print("ok: TUPE is asked when the ITT raises it, and the drop reason says why otherwise")


INSURANCE_TEXT = """Employer's (Compulsory) Liability Insurance* = £10m
*There is a legal requirement for certain employers to hold Employer's (Compulsory) Liability Insurance of £5 million as a minimum.
Public Liability Insurance = £10m
Professional Indemnity Insurance = £5m
"""


def test_legal_minimum_footnote_is_not_a_question():
    qs = [{"question": "Is Employer's Liability insurance required at £10m or £5m?"},
          {"question": "Is Professional Indemnity £5m per claim or in aggregate?"}]
    kept, answered = cp.drop_legal_minimum_misreads(qs, INSURANCE_TEXT)
    assert [q["question"] for q in kept] == ["Is Professional Indemnity £5m per claim or in aggregate?"]
    assert "£10m" in answered[0]["answer"] and "legal minimum" in answered[0]["answer"]
    print("ok: the £5m legal-minimum footnote does not make an EL question")


TIMETABLE_TEXT = """Milestones | Date
Issue of PSQ/ ITT | 19th December 26
Deadline for receipt of Bidder Clarification questions | 11th December 26
Deadline for receipt of PSQ/ ITT from Bidders | 12:00 (noon) 18th December 26
Earliest issue of Formal Acceptance of Offer | 15th February 27
"""


def test_timetable_clash_says_why():
    vague = [{"heading": "Tender process and documents", "question": "Please confirm the correct issue date of the PSQ/ITT"}]
    assert cp.ask_timetable_clash(vague, TIMETABLE_TEXT) == []
    assert "19 December 2026" in vague[0]["question"] and "18 December 2026 deadline for returns" in vague[0]["question"]
    added = cp.ask_timetable_clash([], TIMETABLE_TEXT)
    assert len(added) == 1 and added[0]["quote"].startswith("Issue of PSQ/ ITT")
    ok = TIMETABLE_TEXT.replace("19th December 26", "1st December 26")
    assert cp.ask_timetable_clash([], ok) == []
    fin = cp.finalise([], ["works"], TIMETABLE_TEXT)
    assert any("deadline for returns" in q["question"] for q in fin["questions"])
    print("ok: the timetable clash is asked and says why")


if __name__ == "__main__":
    for fn in (test_one_route_is_not_a_contradiction, test_questions_about_missing_documents_wait,
               test_must_ask_points_are_raised_every_run, test_job_title_from_company_text,
               test_already_answered_list_is_tidy, test_tupe_kept_when_the_itt_raises_it,
               test_legal_minimum_footnote_is_not_a_question, test_timetable_clash_says_why):
        fn()
    print("ALL PASSED")
