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


def test_v1_a8_q_and_a_citations_are_one_clause():
    # Mathewsgreen: two questions on the 16% shared costs, one citing "Q2" and one "Q2/A2" of the clarification log
    one = q("Does the Council's contribution to utility costs under Q2 include the operator's 16% share of drains, plant, gas "
            "and water, and the car park running costs?", source=[{"doc": "Document 2", "section": "Heads of Terms summary"},
                                                                     {"doc": "Document 3", "section": "Q2"}])
    two = q("For utility and shared costs, does the operator pay a fixed 16% of shared costs (Heads of Terms) or a share by "
            "floor area adjusted for hours of use (clarification log)? The two bases conflict.", origin="contradiction",
            source=[{"doc": "Document 2", "section": "Heads of Terms summary"}, {"doc": "Document 3", "section": "Q2/A2"}])
    assert acc._clause_keys(two) == {"document 3#q2", "document 3#a2"}
    out = acc.merge_same_clause([one, two])
    assert len(out) == 1 and out[0]["origin"] == "contradiction"
    # a different clause of the same document is not merged
    other = q("Is the rent payable to the Council, with no prescribed model?", source=[{"doc": "Document 3", "section": "Q1"}])
    assert len(acc.merge_same_clause([one, other])) == 2


def test_v1_a3_a_blank_form_placeholder_is_not_a_second_value():
    # Manwood: the notice says £178,000 and Annex C-01 has "£XXXX excluding VAT (placeholder)"
    from tender_app.clarify_facts import is_placeholder
    for blank in ("£XXXX excluding VAT (placeholder)", "[date to be inserted]", "TBC", "£XXXX excluding VAT (Amount in words)",
                  "The Time for Completion of the Works means [DATE]", "[add email]"):
        assert is_placeholder(blank), blank
    for real in ("£178,000", "2 Dec 2026", "5% retention", "TBC by 12 Dec 2026"):
        assert not is_placeholder(real), real
    c = q("The sources give different values for the estimated value: notice £178,000; Annex C-01 £XXXX (placeholder).",
          "contradiction", "£178,000 | £XXXX excluding VAT (placeholder)", [{"doc": "Find a Tender notice"}, {"doc": "Annex C-01"}])
    kept, dropped = acc.check_contradictions([c])
    assert not kept and "placeholder" in dropped[0]["answer"]
    two = q("x", "contradiction", "£178,000 | £213,600", [{"doc": "Find a Tender notice"}, {"doc": "Annex C-01"}])
    assert acc.check_contradictions([two])[0]
    # and in the fact sheet: a blank is not an entry, so it cannot conflict with the notice
    sheet = cf.build_fact_sheet({"value": 178000}, {"value_ex_vat": [{"value": "£XXXX excluding VAT", "source": "Annex C-01"}]})
    assert not sheet["value_ex_vat"]["conflict"] and len(sheet["value_ex_vat"]["values"]) == 1, sheet["value_ex_vat"]
    real = cf.build_fact_sheet({"value": 178000}, {"value_ex_vat": [{"value": "£213,600", "source": "Annex C-01"}]})
    assert real["value_ex_vat"]["conflict"]


def test_v1_a5_manwood_l1_is_raised_from_the_real_wording():
    # Manwood: the ITT appoints the Principal Contractor (section 2.12); Annex A-01, far away in the pack, says the project
    # "is to run concurrently with the wider Grange Refurbishment project". The old rule needed "another project" nearby.
    text = ("ITT 2.12. The Contractor will be appointed as the Principal Designer and Principal Contractor under CDM. "
            + "Filler. " * 3000 +
            "Annex A-01. This project is to run concurrently with the wider Grange Refurbishment project which involves "
            "significant internal alterations.")
    added = cp.must_ask([q("Is a site visit offered?")], ["works"], text)
    assert any("Principal Contractor" in a["question"] and a["priority"] == "Critical" for a in added), added
    # a question that merely names the Principal Contractor does not cover the clash
    segregation = q("Please confirm our understanding that the Principal Contractor must ensure complete segregation of all work areas.")
    assert any("Principal Contractor" in a["question"] for a in cp.must_ask([segregation], ["works"], text))
    # one that is about the clash does
    clash = q("Who is Principal Contractor for the shared areas while both projects run?")
    assert not any("Principal Contractor" in a["question"] for a in cp.must_ask([clash], ["works"], text))
    # no second project: nothing is added
    assert not cp.must_ask([], ["works"], "The Contractor will be appointed as Principal Contractor. Works run in term time.")


def test_v1_a7_service_contracts_are_asked_for_any_lease_pack():
    # Mathewsgreen's documents never name broadband, waste or cleaning, so the check used to stay silent
    text = "Heads of Terms. The landlord grants a ten year lease of the community centre to the operator."
    added = cp.must_ask([q("Is the demise defined?")], ["lease"], text)
    assert any("service and maintenance contracts" in a["question"] for a in added), [a["question"][:50] for a in added]
    # not for another pack, and not when a question already covers it
    assert not any("service and maintenance contracts" in a["question"] for a in cp.must_ask([], ["works"], text))
    covered = cp.must_ask([q("Which existing service contracts pass to the operator?")], ["lease"], text)
    assert not any("service and maintenance contracts" in a["question"] for a in covered)


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
    print("ok")


def test_v1_b1_stabiliser_merges_by_topic_and_caps_the_ordinary_questions():
    from tender_app import clarify_stable as st
    def mk(text, pri="Medium", origin="pack_prompt", quote="x"):
        return {"question": text, "priority": pri, "origin": origin, "quote": quote, "source": []}
    qs = [mk("What retention percentage applies?"), mk("Please confirm the retention rate and release date.", "High"),
          mk("Please confirm what insurance levels are required.")]
    qs += [mk(f"Unrelated point number {i} about something else entirely?", "Low", quote="") for i in range(40)]
    keep = [mk("Which deadline applies?", "Critical", "contradiction"), mk("Who is Principal Contractor?", "Medium", "pack_check")]
    kept, held = st.stabilise(qs + keep, budget=24)
    texts = [q["question"] for q in kept]
    assert sum("retention" in t for t in texts) == 1 and "Please confirm the retention rate and release date." in texts  # clearer (High) kept
    assert all(q in kept for q in keep), "contradictions and required checks are never cut"
    assert len(kept) == 24 and len(held) == len(qs) + len(keep) - 24
    # the same list in gives the same list out, in any order
    again, _ = st.stabilise(list(reversed([dict(q) for q in qs + keep])), budget=24)
    assert sorted(q["question"] for q in again) == sorted(texts)
    # protected questions beyond the budget still stay
    many = [mk(f"Contradiction {i}?", "High", "contradiction") for i in range(30)]
    kept2, _ = st.stabilise(many + qs, budget=24)
    assert sum(q["origin"] == "contradiction" for q in kept2) == 30


def test_v1_live18dec_blank_form_line_and_arithmetic_weightings():
    from tender_app import clarify_accuracy as acc
    blank = {"question": "Annex C Schedule 3 is marked 'INSERT PRICING SCHEDULE'. Please confirm that Annex B-01 will be inserted.",
             "origin": "contradiction", "priority": "High", "quote": "x | y", "source": []}
    real = {"question": "ITT 1.4.2 says the DSO works are by others, but Annex A section 10 lists Contractor works.",
            "origin": "contradiction", "priority": "High", "quote": "x | y", "source": []}
    out = acc.tidy_contradictions([blank, real])
    assert out[0]["origin"] == "pack_prompt" and out[0]["priority"] == "Medium"
    assert out[1]["origin"] == "contradiction"
    sub = {"question": "Are the technical sub-criteria weightings (20%, 15%, 15%, 10%) percentages of the 60% technical score or of the total score?",
           "origin": "pack_prompt", "priority": "High", "source": []}
    other = {"question": "Are the sub-criteria (20%, 15%) of the 60% technical score or of the total score?",
             "origin": "pack_prompt", "priority": "High", "source": []}
    kept, dropped = acc.drop_arithmetic_weightings([sub, other])
    assert kept == [other] and len(dropped) == 1 and "add up to 60%" in dropped[0]["answer"]
