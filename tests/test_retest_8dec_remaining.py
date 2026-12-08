"""8 Dec re-test, the items left after the first fix: G3-G8 cited the safeguarding clause ITT 12.2 for no-access visits,
liaison and working hours; the Windows Etc draft listed 268 "Things to confirm"; the Solitaire fit check said the
documents gave no quality/price weighting."""
from __future__ import annotations

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tender_app import bid_release5, bid_writer, clarify_packs as cp  # noqa: E402

ITT = "0509-PA - Replacement Windows & Doors of Housing Stock - ITT & Bidder Guidance - SVP - PA23 v2 - Issued Nov 2026.docx"
SAFEGUARDING = ("12.2\tThe Contractor shall:\n"
                "12.2.1\tact in a manner that safeguards the welfare of children and adults with needs for care and support.\n"
                "12.2.7\tensure that unsuitable people are prevented from working with children and vulnerable adults through "
                "safe recruitment. This will involve DBS checks, where appropriate.\n"
                "12.2.10\tensure that DBS checks are sought where employees have substantial or regular or unsupervised contact "
                "with children or vulnerable adults.\n"
                "12.2.12\tAny knowledge of criminal activity shall also be reported to the Police. Protection of Freedoms Act 2012.")
DOCS = [{"name": ITT, "chunks": [(None, "12.2", SAFEGUARDING),
                                 (None, "2.5.2", "2.5.2 Fees for year 2 onwards will be charged a minimum of 0.15% (£500.00), "
                                                 "up to a maximum of £5,000.00 per contract value band.")]}]


def cite(text, section):
    q = {"question": text, "source": [{"doc": ITT, "section": section}]}
    cp.tidy_citations([q], [ITT], DOCS)
    return cp.short_cite(q)


def test_cited_section_must_be_about_the_question():
    assert cite("What is the no-access procedure, how many attempts are required, and who pays for aborted visits?", "12.2") \
        == "Not stated in: ITT"
    assert cite("What working hours, deliveries, storage and welfare arrangements apply?", "12.2") == "Not stated in: ITT"
    assert cite("Are working hours in occupied homes, protection of furniture and daily clean-up stated?", "12.2") \
        == "Not stated in: ITT"
    assert cite("Are leaseholders included, and has any Section 20 consultation been done?", "12.2") == "Not stated in: ITT"
    # the right clauses stay
    assert cite("Does the enhanced DBS check apply to all operatives, or only those with substantial or regular "
                "unsupervised contact?", "12.2.10 and 12.3") == "ITT 12.2.10 and 12.3"
    assert cite("How are vulnerable residents identified and supported?", "12.2.7") == "ITT 12.2.7"
    assert cite("Is the minimum fee 0.15% of contract value or £500?", "2.5.2") == "ITT 2.5.2"
    print("ok: G3-G8 no longer cite the safeguarding clause; G1, G2 and F5 keep theirs")


def test_similar_tags_become_one():
    r = {"executive_summary": {"content": "We employ [NEEDS INPUT: number of operatives] and [NEEDS INPUT: Number of "
                                          "operatives.] and [NEEDS INPUT: the number of our operatives]. "
                                          "[CONFIRM: number of operatives]. [NEEDS INPUT: contract value]"},
         "itt_question_responses": [{"question_number": "2.2", "response": "[NEEDS INPUT: number of operatives] fit."}]}
    assert bid_writer.merge_similar_placeholders(r) == 2
    tags = {t["tag"] for t in bid_writer.find_placeholders(r)}
    assert tags == {"[NEEDS INPUT: number of operatives]", "[CONFIRM: number of operatives]", "[NEEDS INPUT: contract value]"}, tags
    past = {"executive_summary": {"content": "[CONFIRM: 12 vans - from a past bid] [CONFIRM: 12 vans]"}}
    assert bid_writer.merge_similar_placeholders(past) == 0  # a value carried from a past bid keeps its own row
    print("ok: one row per fact asked, not per wording")


def test_weighting_in_the_documents_is_used():
    # Word tables come out of the file as one long line, with spaces inside the numbers
    text = ("The Evaluation criterion is split and will be scored as detailed below. Criterion weighting Quality   50 .00   % "
            "1 .1 Proposed Contract Terms Pass/Fail 2.1 Approach to Service Delivery 20.00% Social Value  10.00 % 3 .1 Social "
            "Value - Quantitative Proposal 4.00  % Commercial  40 .00 % 4 .0 Total Bid Price 40.00 % Evaluation Total 100.00 %")
    assert bid_release5.stated_weighting(text) == "Quality 50%, Social Value 10%, Commercial 40%"
    assert "Quality   50.00%" in bid_release5.weighting_lines(text)
    d = {"summary": "Strong installer fit. There is no quality/price weighting in the documents provided, so scoring is unclear.",
         "capability_gaps": ["Evaluation weighting not stated in the documents"], "fit_score": 72}
    assert bid_release5.fix_weighting_claims(d, text) == 2
    assert "no quality/price" not in d["summary"] and "Quality 50%" in d["summary"], d
    assert d["capability_gaps"] == [] and d["fit_score"] == 72
    assert bid_release5.stated_weighting("We combine quality, deliverability and price. 95% right first time.") == ""
    print("ok: the fit check never says the documents give no weighting when they do")


if __name__ == "__main__":
    for fn in (test_cited_section_must_be_about_the_question, test_similar_tags_become_one, test_weighting_in_the_documents_is_used):
        fn()
    print("ALL PASSED")
