"""Clarification spec, batch C2: fact sheet, deadline and channel from the ITT, the "already answered?" check and
assumptions once the window has closed. Built on the spec's own Manwood and Thanet facts. Offline; the AI is a stub.
Run: python tests/test_clarify_c2.py"""
import json
import os
import re
import sys
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tender_app import clarify_facts as cf  # noqa: E402

TODAY = datetime(2026, 12, 7, 12, 0, tzinfo=timezone.utc)

MANWOOD_API = {
    "buyer": "Sir Roger Manwood's School", "contact_email": "D.Bowles@SRMS.kent.sch.uk",
    "clarification_deadline": "2026-12-02T23:59:00Z", "tender_deadline": "2026-12-13T23:59:00Z",
    "submission_method_details": "Email D.Bowles@SRMS.kent.sch.uk and Gareth@reenergisegroup.com",
    "award_criteria": "Price - weighting 40; Quality - weighting 60", "value": 178000, "value_gross": 213600,
    "procedure": "Open procedure", "ocid": "ocds-h6vhtk-07bbf2",
}
MANWOOD_DOCS = {  # what stage 1 reads from the ITT
    "clarification_deadline": [{"value": "2026-12-02T17:00", "source": "ITT 2.2"}],
    "clarification_channel": [{"value": "email: contracts@reenergisegroup.com", "source": "ITT 2.5"}],
    "clarification_addressee": [{"value": "Clare Slightam", "source": "ITT 2.5"}],
    "tender_deadline": [{"value": "2026-12-11T17:00", "source": "ITT 2.4"}],
    "contract_form": [{"value": "IET/IMechE MF/1 (rev 7) 2024 with special conditions", "source": "ITT 3.1"}],
    "insurance_levels": [{"value": "Public liability £5m; professional indemnity £1m; employer's liability £5m", "source": "ITT 3.2"}],
    "payment_terms": [{"value": "Monthly valuations, paid within 30 days", "source": "ITT 3.6"}],
    "buyer_reference": [{"value": "25/1250", "source": "ITT cover"}],
}
THANET_API = {
    "buyer": "Thanet District Council", "contact_email": "",
    "clarification_deadline": "2026-12-23T14:00:00Z", "tender_deadline": "2027-01-08T12:00:00Z",
    "submission_method_details": "https://www.kentbusinessportal.org.uk/respond/AZ54H36FG7",
    "award_criteria": "Quality 60; Price 40", "value": 1700000, "value_gross": 2040000, "procedure": "Below threshold - open competition",
}


def manwood_sheet():
    return cf.build_fact_sheet(MANWOOD_API, MANWOOD_DOCS)


def test_fact_sheet_keeps_both_values_when_sources_disagree():
    sheet = manwood_sheet()
    dl = sheet["clarification_deadline"]
    assert dl["conflict"] and len(dl["values"]) == 2, dl
    assert {v["source"] for v in dl["values"]} == {"Find a Tender notice", "ITT 2.2"}
    assert sheet["tender_deadline"]["conflict"], "11 Dec (ITT) vs 13 Dec (notice)"
    assert not sheet["award_criteria"]["conflict"]
    # the same value from two places is one line with both sources
    same = cf.build_fact_sheet({"clarification_deadline": "2026-12-23T14:00:00Z"},
                               {"clarification_deadline": [{"value": "2026-12-23T14:00", "source": "ITT 2.1"}]})
    assert len(same["clarification_deadline"]["values"]) == 1 and not same["clarification_deadline"]["conflict"]
    assert "ITT 2.1" in same["clarification_deadline"]["values"][0]["source"]
    print("ok: fact sheet keeps disagreeing values with their sources")


def test_c2_2_manwood_window_closed():
    w = cf.clarification_window(manwood_sheet(), TODAY)
    assert w["status"] == "closed", w
    assert w["deadline"] == "2 Dec 2026, 17:00", w["deadline"]
    assert w["deadline_conflict"] and len(w["deadlines"]) == 2
    print("ok: C2.2 Manwood shows the window closed on 2 Dec 2026")


def test_c2_4_manwood_email_goes_to_the_itt_address():
    w = cf.clarification_window(manwood_sheet(), TODAY)
    assert w["channel"]["kind"] == "email" and w["channel"]["addresses"] == ["contracts@reenergisegroup.com"], w["channel"]
    assert w["channel"]["source"] == "ITT 2.5"
    head, greeting = cf.email_lines(w, "Sir Roger Manwood's School")
    assert head[0] == "To: contracts@reenergisegroup.com", head
    assert "srms" not in " ".join(head).lower(), "not the school"
    assert greeting == "Dear Clare Slightam,"
    print("ok: C2.4 the email is addressed to contracts@reenergisegroup.com, not the school")


def test_c2_3_thanet_deadline_and_portal():
    sheet = cf.build_fact_sheet(THANET_API, {})
    w = cf.clarification_window(sheet, TODAY)
    assert w["deadline"] == "23 Dec 2026, 14:00" and w["status"] == "open", w
    assert w["channel"]["kind"] == "portal" and "Kent Business Portal message area" in w["channel"]["text"], w["channel"]
    head, greeting = cf.email_lines(w, "Thanet District Council")
    assert head[0].startswith("Send through:") and "not by email" in head[0] and greeting == "Dear Procurement Team,"
    print("ok: C2.3 Thanet: 23 Dec 2026 14:00 through the Kent Business Portal message area")


def test_closing_within_48_hours():
    sheet = cf.build_fact_sheet({"clarification_deadline": "2026-12-08T17:00:00Z"}, {})
    assert cf.clarification_window(sheet, TODAY)["status"] == "closing"
    print("ok: under 48 hours left is 'closing'")


ASKED = [  # C2.1: all of these are answered by the fact sheet
    "Please confirm the evaluation methodology, including the price/quality weighting.",
    "Please confirm whether the estimated value is inclusive or exclusive of VAT.",
    "Please confirm the estimated contract value or budget.",
    "Please confirm the tender submission deadline.",
    "Which form of contract will be used, JCT or NEC?",
    "Please confirm the insurance levels required.",
    "Please confirm the payment terms.",
    "Please confirm the clarification deadline and how bidders should submit questions.",
]
KEPT = [  # good questions: not answered by the fact sheet
    "The notice gives 23:59 on 13 December 2026 and the ITT gives 17:00 on 11 December 2026: please confirm the deadline and address to use.",
    "Must the Contractor insure the Works themselves under MF/1 and the special conditions, and to what value?",
    "Please confirm the liquidated damages rate, the cap and the date they run from.",
]


def test_c2_1_fact_sheet_answers_are_not_asked():
    # the same pack, with the ITT agreeing with the notice on the dates
    agreed = dict(MANWOOD_DOCS, clarification_deadline=[{"value": "2026-12-02T23:59", "source": "ITT 2.2"}],
                  tender_deadline=[{"value": "2026-12-13T23:59", "source": "ITT 2.4"}])
    sheet = cf.build_fact_sheet(MANWOOD_API, agreed)
    for q in ASKED:
        hit = cf.answered_by_facts({"question": q}, sheet)
        assert hit, f"should be answered by the fact sheet: {q}"
        assert hit["answered_in"] and hit["answer"]
    for q in KEPT:
        assert cf.answered_by_facts({"question": q}, sheet) is None, q
    # Manwood as published: the notice and the ITT disagree on the dates, so those questions are wanted (P1, P2)
    real = manwood_sheet()
    for q in ("Please confirm the tender submission deadline.",
              "Please confirm the clarification deadline and how bidders should submit questions."):
        assert cf.answered_by_facts({"question": q}, real) is None, q
    print("ok: C2.1 weightings, VAT, value, dates, contract form, insurance levels, payment terms and the clarification "
          "process are not asked when the pack states them; disagreeing dates are still asked about")


DOCS = [
    {"name": "ITT", "unit": "pages", "chunks": [
        (3, "1.4.2", "The network upgrade is to be installed (by others) prior to electrical installation."),
        (9, "3.9", "Liquidated damages may be levied for late completion."),
        (12, "5.2.1", "Alternative manufacturers may be offered provided performance is unaffected."),
    ]},
    {"name": "Annex A", "unit": "pages", "chunks": [
        (2, "5", "The Contractor is to use Kronoterm equipment as specified, one 70 kW unit."),
        (6, "13", "Asbestos is known in the loft and basement. The refurbishment survey will be issued after tender."),
    ]},
]


def test_passages_find_the_right_section():
    index = cf.passages(DOCS)
    top = cf.top_passages(index, "Is Kronoterm equipment required or may alternative manufacturers be offered?", k=2)
    assert {p["where"] for p in top} == {"Annex A, section 5, page 2", "ITT, section 5.2.1, page 12"}, [p["where"] for p in top]
    print("ok: the passages most like a question are found, with document, section and page")


def test_answered_check_drops_rewords_and_keeps():
    questions = [
        {"question": "Who installs the network upgrade?", "issue": "network upgrade by others"},
        {"question": "Will liquidated damages apply?", "issue": "liquidated damages"},
        {"question": "Is an asbestos provisional sum to be included?", "issue": "asbestos survey after tender"},
        {"question": "Please confirm the payment terms."},  # answered by the fact sheet: never sent to the model
    ]
    prompts = []

    def ask(prompt):
        prompts.append(prompt)
        ids = [int(x) for x in re.findall(r"### Question id (\d+)", prompt)]
        texts = dict(zip(ids, re.findall(r"### Question id \d+: (.*)", prompt)))
        out = []
        for i in ids:
            t = texts[i]
            if "network" in t:
                out.append({"id": i, "verdict": "ANSWERED", "quote": "installed (by others) prior to electrical installation",
                            "where": "ITT 1.4.2", "assumption": "x"})
            elif "liquidated" in t:
                out.append({"id": i, "verdict": "PARTLY", "quote": "may be levied", "where": "ITT 3.9",
                            "rewritten": "Please confirm our understanding that liquidated damages may be levied, and state the rate and cap (ITT 3.9).",
                            "assumption": "Our price assumes no liquidated damages beyond a rate to be confirmed."})
            else:
                out.append({"id": i, "verdict": "NOT_ANSWERED", "assumption": "Our price excludes asbestos not in the surveys."})
        return json.dumps({"results": out})

    r = cf.check_answered(questions, DOCS, manwood_sheet(), ask)
    assert r["by_model"] and r["checked"] == 4
    answered = {a["question"]: a for a in r["answered"]}
    assert "Who installs the network upgrade?" in answered and answered["Who installs the network upgrade?"]["answered_in"] == "ITT 1.4.2"
    assert "Please confirm the payment terms." in answered and not any("Please confirm the payment terms." in p for p in prompts)
    kept = r["kept"]
    assert [q.get("check") for q in kept] == ["partly answered", None], kept
    assert kept[0]["question"].startswith("Please confirm our understanding that") and kept[0]["original_question"]
    assert kept[1]["assumption_if_unanswered"] == "Our price excludes asbestos not in the surveys."
    assert "Passage 1 [" in prompts[0], "each question goes with its passages"
    print("ok: answered questions dropped with where, partly answered reworded, the rest kept with an assumption")


def test_a_failed_check_keeps_the_questions():
    def broken(_):
        raise RuntimeError("AI down")
    qs = [{"question": "Will liquidated damages apply?"}]
    r = cf.check_answered(qs, DOCS, {}, broken)
    assert [q["question"] for q in r["kept"]] == ["Will liquidated damages apply?"] and not r["answered"]
    print("ok: when the check fails, nothing is lost")


def test_assumptions_text():
    qs = [{"no": 1, "assumption_if_unanswered": "Our programme assumes UKPN completes by 1 March 2027."},
          {"no": 2}, {"no": 3, "assumption_if_unanswered": "Our price excludes further asbestos."}]
    text = cf.assumptions_text(qs, "Sir Roger Manwood's School PSDS4 ASHP Project", "25/1250", "2 Dec 2026, 17:00")
    assert text.splitlines()[0] == "Tender assumptions (Sir Roger Manwood's School PSDS4 ASHP Project, Ref 25/1250)"
    assert "A1 (ref 1). Our programme" in text and "A2 (ref 3). Our price" in text and "closed on 2 Dec 2026, 17:00" in text
    print("ok: assumptions are numbered A1, A2 with the question they come from")


def test_dates():
    assert cf.show_when(cf.parse_when("2026-12-02T23:59:00Z")) == "2 Dec 2026, 23:59"
    assert cf.show_when(cf.parse_when("2026-07-02T10:00:00Z")) == "2 Jul 2026, 11:00", "summer: UK time is UTC+1"
    assert cf.show_when(cf.parse_when("02/12/2026 17:00")) == "2 Dec 2026, 17:00"
    assert cf.parse_when("not a date") is None
    print("ok: dates are read and shown in UK time")


def test_private_parts_are_not_saved():
    assert cf.strip_private({"status": "documents", "_documents": [1], "_facts": {}}) == {"status": "documents"}


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
    print("ALL PASSED")
