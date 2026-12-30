"""Live test 30 Dec 2026: the free check before a clarifications run did not see a list of enclosed documents whose lines start
with "Appendix Q" or "Annex B", because the pack is cut into a new part at each such line.
Run: python tests/test_doc_check_appendix_lists.py"""
import io
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import docx  # noqa: E402

from tender_app import doc_check, tender_pack  # noqa: E402

CUE = "Enclosed within this Invitation are the following documents:"
BODY = "Bidders shall read this part together with the rest of the Invitation. " * 5


def missing(lines, files=(), headings=(), name="ITT.docx"):
    d = docx.Document()
    for x in lines:
        d.add_heading(x, 1) if x in headings else d.add_paragraph(x)
    b = io.BytesIO()
    d.save(b)
    return [m["name"] for m in doc_check.referenced_missing(tender_pack.read_file(name, b.getvalue()), [name, *files])]


def test_a_list_of_appendices_is_read():
    got = missing(["Tender documents", CUE, "Appendix Q - Asbestos Register", "Appendix R - Pricing Schedule",
                   "Annex B - Fire Risk Assessment", "The closing date is 14 January 2027."], headings=("Tender documents",))
    assert got == ["Appendix Q - Asbestos Register", "Appendix R - Pricing Schedule", "Annex B - Fire Risk Assessment"], got


def test_plain_names_among_them_and_names_that_only_look_like_parts():
    got = missing([CUE, "Appendix Q - Asbestos Register", "Form of Tender", "Schedule of Condition", "Appendix R - Pricing Schedule"])
    assert got == ["Appendix Q - Asbestos Register", "Form of Tender", "Schedule of Condition", "Appendix R - Pricing Schedule"], got


def test_uploaded_ones_are_not_reported():
    lines = [CUE, "Appendix Q - Asbestos Register", "Appendix R - Pricing Schedule", "Annex B - Fire Risk Assessment"]
    assert missing(lines, ["Appendix_Q.pdf", "Pricing Schedule 2026.xlsx"]) == ["Annex B - Fire Risk Assessment"]
    # the word "Appendix" in another file's name is not a match
    assert missing([CUE, "Appendix Q - Drawings", "Appendix R - Specification"], ["Appendix B - Pricing.docx"]) == [
        "Appendix Q - Drawings", "Appendix R - Specification"]


def test_an_appendix_inside_the_same_document_is_not_missing():
    got = missing([CUE, "Appendix A - Specification", "Appendix B - Pricing Schedule", "Appendix A - Specification", BODY])
    assert got == ["Appendix B - Pricing Schedule"], got
    # named twice in lists, and nowhere else: still missing
    got = missing([CUE, "Appendix A - Specification", "Appendix B - Pricing Schedule", "1. Returning your bid",
                   "Return the following documents:", "Appendix A - Specification", "Appendix B - Pricing Schedule"])
    assert got == ["Appendix A - Specification", "Appendix B - Pricing Schedule"], got


def test_parts_that_follow_something_else_are_not_a_list():
    assert missing(["The Council will evaluate bids fairly.", "Appendix A - Specification", BODY, "Appendix B - Pricing Schedule", BODY]) == []
    assert missing([CUE, "ITT", "2. Evaluation", BODY, "Appendix A - Specification", BODY]) == []


# ---- live test 30 Dec (8a85ce6): "Form of Tender" counted as uploaded because of "Invitation to Tender"; lists headed
# "Appendices" or "List of Appendices" were not read ----
LISTED = ["Appendix A - Pricing Schedule", "Appendix B - Specification", "Appendix C - Form of Tender"]
A = ["Appendix A - Pricing Schedule.docx"]
B_AND_C = ["Appendix B - Specification", "Appendix C - Form of Tender"]


def test_form_of_tender_is_not_the_invitation_to_tender():
    assert missing([CUE, *LISTED], A, name="Invitation to Tender.docx") == B_AND_C

    def got(name, *files):
        return doc_check._received(name, list(files), doc_check._title_words(list(files)))
    assert not got("Form of Tender", "Invitation to Tender.docx") and not got("Schedule of Condition", "Pricing Schedule.xlsx")
    assert got("Form of Tender", "Tender Form.docx") and got("Form of Tender", "Form of Tender.docx", "Invitation to Tender.docx")
    assert got("Pricing Schedule", "Windows Pricing Document.xlsx") and got("Appendix C - Form of Tender", "Appendix C.docx")
    # the invitation goes by several names
    assert got("Invitation to Tender", "ITT v2.docx") and got("Invitation to Tender", "Tender Document.docx") and got("ITT", "Invitation to Tender.docx")
    assert not got("Invitation to Tender", "Form of Tender.docx")


def test_lists_headed_appendices_are_read():
    for cue in ("Appendices", "Appendices:", "List of Appendices", "7. List of Appendices", "Annexes", "Appendices and Annexes",
                "List of Documents", "Tender Documents", "The following appendices:", "This ITT contains the following appendices:"):
        for headings in ((), (cue,)):
            got = missing([cue, *LISTED, "The closing date is 14 January 2027."], A, headings, "Invitation to Tender.docx")
            assert got == B_AND_C, (cue, headings, got)


def test_headings_that_do_not_introduce_a_list_of_enclosures():
    # a contents page: these parts are inside the document
    assert missing(["Contents", "Appendices", "Appendix A - Specification 21", "Appendix B - Site Plans 25", "1. Introduction", BODY]) == []
    # the title page before Appendix A itself
    assert missing(["2. Evaluation", BODY, "Appendices", "Appendix A - Pricing Schedule", "Price per window", BODY, "Appendix B - Lease", BODY]) == []
    # what the bidder has to send
    for cue in ("Please upload the following attachments:", "Supporting documents", "Supporting documents:"):
        assert missing([cue, "Insurance Certificate", "Health and Safety Policy"]) == [], cue


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok:", name)
