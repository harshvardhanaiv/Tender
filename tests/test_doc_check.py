"""Colchester review 6.2: before a paid clarification run, the documents the uploaded pack refers to but that were not
uploaded are listed (no AI). Run: python tests/test_doc_check.py"""
import io
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import docx  # noqa: E402

from tender_app import doc_check, tender_pack  # noqa: E402

FILES = ["PA_-_Replacement_Windows__Doors_of_Housing_Stock_-_ITT__Bidder_Guidance_-_SVP_-_PA23_v2_-_Issued_Nov_2026.docx",
         "PA_-_Replacement_Windows__Doors_of_Housing_Stock_-_Bidder_Response_-_SVP_-_PA23_v2_-_Issued_Nov_2026.docx",
         "PA_-_Replacement_Windows__Doors_of_Housing_Stock_-_PSQ_-_PA23_-_Issued_2026_v1.docx"]
ENCLOSED = ["*0509-PA - Replacement Windows & Doors of Housing Stock - PSQ - PA23 - Issued 2026 v1",
            "*0509-PA - Bidder Response Document, including Form of Tender and Non-Collusion Certificate",
            "CBH - Windows and Doors - Pre-Construction Information (2) (2)", "NWAD2026 Master Compliance Matrix_Final",
            "NWAD2026-External Replacements (Windows Doors) V2-2026-11-06", "NWAD2026-Prelims v3-2026-11-06",
            "RV.2 - CBH Windows & Doors - Design Risk Assessment", "*Windows and Doors Pricing Document 2026"]


def itt() -> bytes:
    """The layout of the real Colchester ITT section 4 and the Bidder Response's Form of Tender."""
    d = docx.Document()
    d.add_heading("The Tender Documents", 1)
    d.add_paragraph("Enclosed within this Invitation are the following documents:")
    for x in ENCLOSED:
        d.add_paragraph(x)
    d.add_paragraph("Documents marked * must be submitted by the Tender closing date.")
    d.add_paragraph("If any document is missing, please contact the Council through the Message Centre within the Delta e-Sourcing portal.")
    d.add_heading("Format", 1)
    d.add_paragraph("Embedded documents are not permitted.  Any additional documents must be submitted as separate files.")
    d.add_paragraph("The preferred font is Arial 12 with standard line spacing.")
    d.add_paragraph("Variant Bids")
    d.add_heading("FORM OF TENDER", 1)
    d.add_paragraph("Offer: means your offer to complete the Work in accordance with the Tender Documents for the price detailed in this Form of Tender")
    d.add_paragraph("Tender Documents: means the following documents: -")
    for x in ["ITT", "Bidder Response", "Form of Contract – JCT Minor Works, 2024 Edition"]:
        d.add_paragraph(x)
    d.add_paragraph("We, having read the Tender Documents and having examined the drawings and other documents therein, do hereby Offer to commence the Works.")
    b = io.BytesIO()
    d.save(b)
    return b.getvalue()


def test_colchester_missing_enclosures():
    docs = tender_pack.read_file(FILES[0], itt())
    names = [m["name"] for m in doc_check.referenced_missing(docs, FILES)]
    assert names == ["CBH - Windows and Doors - Pre-Construction Information", "NWAD2026 Master Compliance Matrix_Final",
                     "NWAD2026-External Replacements (Windows Doors) V2-2026-11-06", "NWAD2026-Prelims v3-2026-11-06",
                     "RV.2 - CBH Windows & Doors - Design Risk Assessment", "Windows and Doors Pricing Document 2026"], names
    # running text and documents inside an uploaded one are not "missing": Form of Tender, drawings, fonts, JCT
    print("ok: the six enclosures the Colchester ITT lists but were not uploaded are found (test 1.1 / 6.2)")


def test_uploaded_ones_are_not_listed():
    docs = tender_pack.read_file(FILES[0], itt())
    more = FILES + ["Windows and Doors Pricing Document 2026.xlsx", "NWAD2026-Prelims v3.pdf"]
    names = [m["name"] for m in doc_check.referenced_missing(docs, more)]
    assert "Windows and Doors Pricing Document 2026" not in names and "NWAD2026-Prelims v3-2026-11-06" not in names, names
    assert "NWAD2026 Master Compliance Matrix_Final" in names, names
    print("ok: a document that was uploaded is not reported missing")


def test_portal_helpdesk_is_not_the_clarification_route():
    from tender_app import clarify_facts
    d = docx.Document()
    d.add_paragraph("Should a Bidder have any questions or clarifications regarding the PSQ/ITT they must raise them via the "
                    "messaging facility within the Delta eSourcing portal by the stated deadline.")
    d.add_paragraph("Bidders are advised that uploading a tender can be time consuming. Technical queries can be raised as follows:")
    d.add_paragraph("Delta Helpdesk - 0800 923 9236 or helpdesk@delta-esourcing.com")
    b = io.BytesIO()
    d.save(b)
    got = clarify_facts.contact_facts(tender_pack.read_file(FILES[0], b.getvalue()))
    assert got["clarification_channel"][0]["value"].startswith("portal: Delta eSourcing"), got
    sheet = clarify_facts.build_fact_sheet(None, {"clarification_channel": ["email: helpdesk@delta-esourcing.com"]}, {})
    assert clarify_facts.clarification_window(sheet)["channel"]["kind"] == "portal"
    print("ok: questions go through the Delta portal, not to its technical helpdesk")


def test_two_digit_years():
    from tender_app import clarify_facts
    sheet = clarify_facts.build_fact_sheet(None, {"tender_deadline": ["12:00 (noon) 18th December 26"],
                                                  "clarification_deadline": ["11th December 26"]},
                                           {"source": "custom", "submission_deadline": "2026-12-15"})
    w = clarify_facts.clarification_window(sheet)
    assert w["tender_deadline"] == "18 Dec 2026, 12:00" and w["deadline"] == "11 Dec 2026 (no time stated)", w
    print("ok: the ITT timetable's '18th December 26' is read, and wins over the form's 15 Dec")


def test_no_false_deadline_clash():
    """8 Dec screenshot: 'ITT gives 18 Dec 12:00; Bidder Response gives 18 Dec 00:00; Notice and Tender details (notice data)
    gives 8 Dec' was asked of the buyer. A day with no time is the same deadline; a custom tender has no notice."""
    from tender_app import clarify_facts
    from tender_app.clarify_packs import fact_conflict_questions
    sheet = clarify_facts.build_fact_sheet(None, {"tender_deadline": [
        {"value": "2026-12-18T12:00", "source": FILES[0] + " 1 Next Steps for Bidders and section 5.2"},
        {"value": "2026-12-18T00:00", "source": "Bidder Response"},
        {"value": "2026-12-08T00:00", "source": "Notice and Tender details (notice data)"}]},
        {"source": "custom", "submission_deadline": "2026-12-08"})
    assert fact_conflict_questions(clarify_facts.without_form(sheet)) == []
    note = clarify_facts.form_clashes(sheet)[0]
    assert "ITT 1 Next Steps" in note and ".docx" not in note and "18 Dec 2026, 12:00" in note, note
    print("ok: no false deadline clash is asked of the buyer")


if __name__ == "__main__":
    test_colchester_missing_enclosures()
    test_uploaded_ones_are_not_listed()
    test_portal_helpdesk_is_not_the_clarification_route()
    test_two_digit_years()
    test_no_false_deadline_clash()
    print("ALL PASSED")
