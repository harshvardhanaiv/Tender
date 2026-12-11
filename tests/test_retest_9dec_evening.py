"""9 Dec evening re-test (TenderFlow fixes needed): N1, N2, N6, N9, S2, S4, A1, A3, A5, A7, B3, B8.
Every check here reads text or rows only (no AI, no database). Run: python tests/test_retest_9dec_evening.py"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from tender_app.joined_files import joined_text  # noqa: E402  (app.js is kept as parts in web/js/app/)

from tender_app import company_guard as g  # noqa: E402
from tender_app import clarify_accuracy as acc  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent


# --- N1: one company per output --------------------------------------------------------------------------------------

def test_n1_laws_and_public_bodies_are_not_people():
    for text in ("Data Protection Act", "Companies House", "Health Safety Executive", "Modern Slavery", "Freedom Information Act",
                 "Building Safety Regulator", "Crown Commercial Service", "Essex County"):
        assert not g.is_name(text), text
    for name in ("Caroline Corrigan", "Peter Lane", "Jane Smith", "Mary-Ann O'Neil"):
        assert g.is_name(name), name


def test_n1_a_law_in_another_profile_is_never_replaced():
    profiles = [
        (1, "AIVHUB LTD", "{}", ""),
        (2, "Priority Plumbing Services Limited", '{"contact_name": "John Brown"}',
         "Policies: our Data Protection Lead follows the Data Protection Act; Key Personnel: Companies House filings by John Brown"),
    ]
    f = g.others(profiles, 1)
    assert "Data Protection Act" not in f["people"] and "Companies House" not in f["people"], f["people"]
    text = "We comply with the Data Protection Act 2018 and file accounts at Companies House."
    out, found = g.scrub(text, f, "AIVHUB LTD")
    assert out == text and not found


def test_n1_old_placeholders_are_repaired_on_download():
    old = ("Under the [NEEDS INPUT: name of the AIVHUB LTD person (this said Data Protection Act, who is listed under "
           "Priority Plumbing Services Limited)] 2018, [NEEDS INPUT: name of the AIVHUB LTD person (this said John Brown, who "
           "is listed under YOUR SPEC LTD)] signs. [NEEDS INPUT: [NEEDS INPUT: job title] of the signatory]")
    out = g.repair_tags(old)
    assert "Data Protection Act 2018" in out
    assert "listed under" not in out and "Priority Plumbing" not in out and "YOUR SPEC" not in out
    assert "[NEEDS INPUT: name of the AIVHUB LTD person]" in out
    assert "[NEEDS INPUT: [NEEDS INPUT" not in out
    # a saved draft with no other company to look for is still tidied
    fixed, _ = g.scrub({"bid_response": {"s": old}}, {}, "AIVHUB LTD")
    assert "listed under" not in fixed["bid_response"]["s"]


def test_n1_another_companys_name_is_replaced_not_printed():
    profiles = [(1, "AIVHUB LTD", "{}", ""), (2, "YOUR SPEC LTD", "{}", ""), (3, "Solitaire Group Limited", "{}", "")]
    out, found = g.scrub("Our partner Solitaire delivered this with YOUR SPEC LTD.", g.others(profiles, 1), "AIVHUB LTD")
    assert "Solitaire" not in out and "YOUR SPEC" not in out, out
    assert "[NEEDS INPUT: check this part for AIVHUB LTD]" in out
    assert {f["term"] for f in found} >= {"Solitaire", "YOUR SPEC LTD"}


def test_n1_downloads_are_checked_and_m5_wording():
    server = (ROOT / "server.py").read_text(encoding="utf-8")
    for route in ("/api/download-proposal\"", "/api/download-proposal-pdf\"", "/api/download-submission-pack\"",
                  "/api/download-covering-letter\""):
        i = server.index(route)
        assert "_clean_export_body(request.get_json" in server[i:i + 1500], route
    html = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
    assert "Picks the closest bids from your library" not in html and "data-bid-co" in html
    app = joined_text("app.js")
    i = app.index("function abPopulateProfileSelect(")
    body = app[i:app.index("\n}\n", i)]
    assert body.index("profiles.map") < body.index("Shared by all companies"), "a company is listed first, Shared last"


# --- N2: a long run goes in the background -------------------------------------------------------------------------

def test_n2_run_is_a_background_job():
    server = (ROOT / "server.py").read_text(encoding="utf-8")
    assert '@app.post("/api/analyse-job")' in server and '@app.get("/api/run-jobs/<job_id>")' in server
    app = joined_text("app.js")
    assert app.count("await runAnalyseJob(") == 2 and "fetch(`/api/analyse${langParam}`" not in app
    assert "function showAnalyseFailure(" in app and "Your last result is kept below." in app


# --- N6: one missing-documents list --------------------------------------------------------------------------------

def test_n6_same_document_named_two_ways():
    from tender_app.doc_check import same_document as same
    assert same("Appendix C Pricing Schedule", "Pricing Schedule (Appendix C)")
    assert same("Form of Tender", "Form of Tender.docx")
    assert not same("Annex I-01a", "Annex I-01b") and not same("Annex D", "Annex G-01")
    assert not same("Health and Safety Policy", "Pricing Schedule")


# --- N9: credit history --------------------------------------------------------------------------------------------

def test_n9_ledger_items():
    from tender_app.blueprints.billing_bp import ledger_item
    assert ledger_item("summary", -3) == "Summary"
    assert ledger_item("analyse", -6) == "Clarifications"
    assert ledger_item("refund_analyse_notice_only", 3) == "Refund: Clarifications"
    assert ledger_item("download_proposal", -3) == "Download"
    assert ledger_item("pack_purchase", 1000) == "Top-up"
    assert ledger_item("proposal", -10) == "Bid response"


# --- S2 / S4: search ---------------------------------------------------------------------------------------------

def test_s4_council_name_variants_merge():
    from tender_app.notice_merge import merge_across_portals
    rows = [{"source": "procontract", "title": "Domestic Heating Service", "contracting_authority": "Harrow Council",
             "submission_deadline": "2026-12-20", "resource_id": "1"},
            {"source": "find_tender", "title": "Domestic Heating Service", "contracting_authority": "London Borough of Harrow",
             "submission_deadline": "2026-12-20", "resource_id": "2"}]
    kept, partial = merge_across_portals(rows)
    assert len(kept) == 1 and not partial and kept[0]["also_on"] == ["find_tender"]


def test_s2_location_from_postcode_and_same_buyer():
    from tender_app.county_match import postcode_counties, fill_from_same_buyer, buyer_key
    assert buyer_key("London Borough of Harrow") == buyer_key("Harrow Council") == "harrow"
    row = {"description": "Works at the school, Hamilton Road, Colchester CO3 3GB. Boiler replacement."}
    assert postcode_counties(row) == ["Essex"], postcode_counties(row)

    class Places:  # place_of as the server gives it, enough for this check
        def place_of(self, r):
            loc = str(r.get("location") or "")
            return {"at": [loc] if loc else [], "wide": not loc, "buyer": [], "own": [], "public": False, "nhs": False}

    rows = [{"contracting_authority": "Clarion Housing Group", "location": "Kent"},
            {"contracting_authority": "Clarion Housing Group", "location": ""}]
    assert fill_from_same_buyer(rows, Places()) == 1
    assert rows[1]["location"] == "Kent" and rows[1]["location_source"] == "the buyer's other notices"


# --- A1 / A3 / A5 / A7: clarification questions ---------------------------------------------------------------------

DOCS = [{"name": "ITT.pdf", "status": "read", "chunks": [(1, "", (
    "The Contract will be the JCT Minor Works Building Contract 2024. Payment will be made monthly in arrears within 30 "
    "days of receipt of a valid invoice. The Contractor shall provide a Business Continuity Plan within 5 working days of "
    "award. A performance bond of 10% of the contract sum will be required. Weightings: Quality 50%, Social Value 10%, "
    "Commercial 40%."))]}]


def test_a1_questions_on_stated_facts_move_to_already_answered():
    qs = [{"question": "Which form of contract will be used?"},
          {"question": "Please confirm our understanding that payment is monthly in arrears.",
           "quote": "Payment will be made monthly in arrears within 30 days of receipt of a valid invoice"},
          {"question": "When must the Business Continuity Plan be provided?"},
          {"question": "Is a performance bond required?"},
          {"question": "The bond figure is unclear: is it 10% of the contract sum or of the first year's value?"}]
    kept, dropped = acc.drop_stated_facts(qs, DOCS)
    assert len(dropped) == 4, [d["question"] for d in dropped]
    assert kept[0]["question"].startswith("The bond figure is unclear"), "a question that says what is unclear stays"
    assert all(d["answer"] for d in dropped)


def test_a1_e1_question_resting_on_text_not_in_the_documents_is_dropped():
    qs = [{"question": "Please confirm the tendered price is fixed.",
           "quote": "the tendered price is fixed for the duration of the Schedule of Works contract period"},
          {"question": "Which payment terms apply?", "quote": "Payment will be made monthly in arrears within 30 days"}]
    kept, dropped = acc.check_citations(qs, DOCS)
    assert [d["question"] for d in dropped] == ["Please confirm the tendered price is fixed."]
    assert "not in the documents" in dropped[0]["answer"]
    assert acc.check_citations(qs, []) == (qs, []), "a notice-only run is not judged"


def test_a3_weightings_and_drafting_slips():
    false_c = {"origin": "contradiction", "question": "Weightings differ",
               "quote": "Quality 50%, Social Value 10%, Commercial 40% | Quality/Technical 60% / Price 40% of the marks"}
    kept, dropped = acc.check_citations([false_c], DOCS)
    assert dropped and "one side of this contradiction" in dropped[0]["answer"]
    same = {"origin": "contradiction", "question": "x", "quote": "Quality 50% Social Value 10% Commercial 40% | Commercial 40%, Quality 50%, Social Value 10%",
            "source": [{"doc": "ITT"}, {"doc": "Bidder Response"}]}
    kept, dropped = acc.check_contradictions([same])
    assert dropped and "same" in dropped[0]["answer"]
    slip = acc.tidy_contradictions([{"origin": "contradiction", "priority": "Critical",
                                     "question": "Clause 5.5.8 duplicates clause 5.5.7."}])[0]
    assert slip["priority"] == "Medium" and slip["origin"] != "contradiction"


def test_a5_lease_cost_duties_that_differ():
    docs = [{"name": "Document 2.pdf", "status": "read", "chunks": [(1, "", "The Tenant shall pay for all utilities and cleaning of the premises.")]},
            {"name": "Heads of Terms.pdf", "status": "read", "chunks": [(1, "", "13. The Landlord will be responsible for utilities costs and cleaning.")]}]
    out = acc.cost_conflicts([], ["lease"], docs)
    assert len(out) == 1 and out[0]["origin"] == "contradiction"
    assert "utilities and cleaning" in out[0]["question"] and "Heads of Terms" in out[0]["question"]
    assert acc.cost_conflicts([], ["works"], docs) == [], "lease packs only"


def test_a7_option_to_tax_and_rent_review_are_asked():
    from tender_app.clarify_packs import must_ask
    text = "Heads of Terms. The lease will run for 10 years. The tenant may break on six months' notice. Rent: £10,000 a year."
    asked = [{"question": "Can the tenant exercise the break clause early?"},
             {"question": "Is VAT payable on hire charges to community groups?"}]
    qs = [q["question"] for q in must_ask(asked, ["lease"], text)]
    assert any("opted to tax" in q for q in qs), qs
    assert any("rent reviewed" in q and "1954" in q for q in qs), qs


# --- B3 / B8 ---------------------------------------------------------------------------------------------------------

def test_b3_attachments_typed_like_the_notice_are_read():
    src = (ROOT / "tender_app" / "tender_pack.py").read_text(encoding="utf-8")
    assert "not re.search(r\"/Attachment/\", url, re.I)" in src
    from tender_app.tender_pack import _is_fat_url
    assert _is_fat_url("https://find-tender.service.gov.uk/Notice/Attachment/123")


def test_b8_log_first_ten_columns_filled():
    from tender_app.clarify_outputs import log_rows, LOG_COLUMNS
    assert len(LOG_COLUMNS) == 13
    row = log_rows([{"ref": "A1", "question": "Is the site occupied?", "status": "draft"}])[0]
    assert len(row) == 13 and all(row[:10]), row[:10]


def test_live_10dec_send_first_count_and_articles():
    """10 Dec live test: 'The ten marked Send first' with 8 questions; 'an permitted channel'."""
    from tender_app import clarify_packs as cp
    from tender_app.clarify_accuracy import fix_articles
    qs = [{"question": f"Q{i}?", "priority": "High", "group": "A", "send_first": True} for i in range(8)]
    text = cp.summary_text(qs, [], ["works"], False)
    assert 'The eight marked "Send first" matter most.' in text and "ten" not in text
    one = cp.summary_text(qs[:1], [], ["works"], False)
    assert 'The one marked "Send first" matters most.' in one
    none = cp.summary_text([dict(q, send_first=False) for q in qs], [], ["works"], False)
    assert "Send first" not in none
    out = fix_articles([{"question": "Is an permitted channel or an hour, an NHS portal, an email allowed?"}])
    assert out[0]["question"] == "Is a permitted channel or an hour, an NHS portal, an email allowed?"


def test_live_10dec_old_tag_raises_no_company_warning():
    """10 Dec live: a QA test 3 draft for AIVHUB showed 'mentioned YOUR SPEC, YOUR SPEC LTD' although the only mention
    was an older release's tag, which is tidied away. A real mention is named once and leaves no stray 'LTD'."""
    foreign = g.others([(1, "AIVHUB LTD", "{}", ""), (2, "YOUR SPEC LTD", "{}", "")], 1)
    old = "Signed by [NEEDS INPUT: name of the AIVHUB LTD person (this said Jane Roe, who is listed under YOUR SPEC LTD)]."
    out, found = g.scrub(old, foreign, "AIVHUB LTD")
    assert found == [] and "YOUR SPEC" not in out, (out, found)
    out, found = g.scrub("We worked with YOUR SPEC LTD.", foreign, "AIVHUB LTD")
    assert out == "We worked with [NEEDS INPUT: check this part for AIVHUB LTD].", out
    msg = g.warning(found, "AIVHUB LTD")
    assert "mentioned YOUR SPEC LTD (" in msg and "YOUR SPEC, " not in msg, msg


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            print("ok", name)
