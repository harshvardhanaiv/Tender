"""9 Dec re-test, clarification accuracy items A1-A9 (synthetic text only)."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tender_app import clarify_accuracy as acc, clarify_facts as cf, clarify_packs as cp  # noqa: E402


def q(text, origin="pack_prompt", quote="", source=None, heading="Contract and risk"):
    return {"question": text, "origin": origin, "quote": quote, "heading": heading, "priority": "High",
            "source": source or [{"doc": "ITT", "section": "1.1"}]}


def test_a3_same_deadline_written_two_ways_is_not_a_contradiction():
    c = q("The ITT and the notice give different deadlines. Which applies?", "contradiction",
          "Tenders must be returned by 2 Dec 2026, 23:59 | Deadline: 02-12-2026",
          [{"doc": "ITT", "section": "1.4"}, {"doc": "Find a Tender notice"}])
    kept, dropped = acc.check_contradictions([c])
    assert not kept and dropped and "same value" in dropped[0]["answer"]
    # different days, or a different time, are real
    real = q("x", "contradiction", "by 2 Dec 2026 12:00 | by 8 Dec 2026", [{"doc": "ITT"}, {"doc": "Notice"}])
    assert acc.check_contradictions([real])[0]
    real_t = q("x", "contradiction", "by 2 Dec 2026 12:00 | by 02/12/2026 17:00", [{"doc": "ITT"}, {"doc": "Notice"}])
    assert acc.check_contradictions([real_t])[0]
    mails = q("x", "contradiction", "send to a@buyer.gov.uk | send to b@buyer.gov.uk", [{"doc": "ITT"}, {"doc": "Notice"}])
    assert acc.check_contradictions([mails])[0]


def test_a3_fact_sheet_reads_dash_dates():
    sheet = cf.build_fact_sheet(None, {"tender_deadline": [{"value": "2 Dec 2026, 23:59", "source": "ITT 1.4"},
                                                           {"value": "02-12-2026", "source": "PSQ cover"}]}, {})
    assert not sheet["tender_deadline"]["conflict"]


def test_a4_one_source_is_not_tagged_a_contradiction():
    one = q("The safeguarding wording is unclear.", "contradiction", "staff must be DBS checked", [{"doc": "Doc 2", "section": "4"}])
    kept, _ = acc.check_contradictions([one])
    assert kept[0]["origin"] != "contradiction"
    two = q("Doc 2 says the tenant pays utilities; the Heads of Terms say the landlord does. Which applies?", "contradiction",
            "the Tenant shall pay for all utilities | the Landlord will meet utility costs",
            [{"doc": "Doc 2", "section": "5"}, {"doc": "Heads of Terms", "section": "13"}])
    kept, _ = acc.check_contradictions([two])
    assert kept[0]["origin"] == "contradiction"


def test_a2_notice_only_never_asks_value_vat_or_weightings():
    sheet = cf.build_fact_sheet({"value": 2035396, "award_criteria": "Quality 60%, Price 40%"}, {}, {})
    qs = [q("Does the £2,035,396 excl. VAT value include fees?"), q("Please confirm the price/quality weighting."),
          q("Is there a site visit?")]
    kept, dropped = acc.drop_notice_stated(qs, sheet, True)
    assert [x["question"] for x in kept] == ["Is there a site visit?"] and len(dropped) == 2
    assert acc.drop_notice_stated(qs, sheet, False)[0] == qs


def test_a1_fact_sheet_answers_retention_term_and_pricing():
    sheet = cf.build_fact_sheet(None, {"retention": [{"value": "5% until practical completion", "source": "ITT 3.15"}],
                                       "contract_term": [{"value": "2 years + 1 + 1", "source": "ITT 1.4.3"}],
                                       "pricing_format": [{"value": "Excel pricing schedule, Annex E", "source": "ITT 6.1.3"}]}, {})
    for text in ("What retention percentage applies?", "What is the contract term, including any extension options?",
                 "Is there a pricing schedule template to complete?"):
        assert cf.answered_by_facts({"question": text}, sheet), text
    assert not cf.answered_by_facts({"question": "What is the data retention policy for records?"}, sheet)


def test_a6_lease_drops_generic_procurement_questions():
    qs = [q("How long must tenders remain valid (tender validity period)?"), q("Is CHAS or ISO 9001 required?"),
          q("How are abnormally low tenders handled?"), q("Who pays the business rates?")]
    kept, dropped = acc.drop_generic_for_lease(qs, ["lease"], "heads of terms, rent, landlord")
    assert [x["question"] for x in kept] == ["Who pays the business rates?"] and len(dropped) == 3
    assert len(acc.drop_generic_for_lease(qs, ["lease", "works"], "")[0]) == 4
    prompts = " ".join(sum(cp.pack_prompts(["lease"]).values(), []))
    assert "validity" not in prompts.lower() and "chas" not in prompts.lower()


def test_a7_lease_core_topics_are_asked_when_missing():
    added = cp.must_ask([q("Is the demise defined?")], ["lease"], "Heads of Terms. The landlord grants a lease. Cleaning and waste contracts.")
    text = " ".join(x["question"] for x in added).lower()
    for topic in ("fire", "business rates", "opted to tax", "service and maintenance contracts", "break rights"):
        assert topic in text, topic
    answered = cp.must_ask([], ["lease"], "Heads of Terms. The landlord has opted to tax the building.")
    assert not any("opted to tax" in x["question"] for x in answered)


def test_a5_principal_contractor_with_another_project():
    text = "The Contractor shall act as Principal Contractor. The Grange project, a separate contract, runs on the site until 2027."
    added = cp.must_ask([], ["works"], text)
    assert any("Principal Contractor" in x["question"] for x in added)


def test_a8_one_question_per_clause_and_topic():
    src = [{"doc": "Doc 3", "section": "20"}]
    qs = [q("How is the sinking fund contribution calculated?", source=src),
          q("What may the sinking fund be spent on?", source=src),
          q("Who covers a shortfall in the sinking fund?", source=src),
          q("Who insures the building?", source=[{"doc": "Doc 3", "section": "21"}])]
    out = acc.merge_same_clause(qs)
    assert len(out) == 2


def test_a9_only_named_documents_are_missing():
    assert not acc.is_document_name("good tenantable repair")
    for name in ("Annex D", "Schedule of Condition", "NWAD2026 Master Compliance Matrix_Final", "Heads of Terms",
                 "CBH - Windows and Doors - Pre-Construction Information"):
        assert acc.is_document_name(name), name
    assert acc.named_documents_only([{"name": "good tenantable repair"}, {"name": "Annex G-01"}]) == [{"name": "Annex G-01"}]


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
    print("ok")
