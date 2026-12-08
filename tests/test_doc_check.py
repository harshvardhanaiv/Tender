"""Colchester review 6.2: before a paid clarification run, the documents the uploaded pack refers to but that were not
uploaded are listed (no AI). Run: python tests/test_doc_check.py"""
import io
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import docx  # noqa: E402

from tender_app import doc_check, tender_pack  # noqa: E402

FILES = ["0509-PA Colchester ITT & Bidder Guidance – SVP – PA23 v2.docx",
         "0509-PA Colchester Bidder Response – SVP – PA23 v2.docx", "0509-PA Colchester PSQ – PA23 – Issued 2026 v1.docx"]


def itt() -> bytes:
    d = docx.Document()
    d.add_heading("4. Tender Documents", 1)
    d.add_paragraph("The tender documents comprise:")
    for x in ["ITT & Bidder Guidance", "Bidder Response", "PSQ", "Pricing Document 2026",
              "NWAD2026 External Replacements Specification", "Preliminaries", "Master Compliance Matrix",
              "Pre-Construction Information", "Design Risk Assessment"]:
        d.add_paragraph(x, style="List Bullet")
    d.add_heading("6. Contract", 1)
    d.add_paragraph("JCT Minor Works 2024, 1 year + 1 + 1. Complete the Form of Tender in the Bidder Response.")
    b = io.BytesIO()
    d.save(b)
    return b.getvalue()


def test_colchester_six_missing():
    docs = tender_pack.read_file(FILES[0], itt())
    names = [m["name"] for m in doc_check.referenced_missing(docs, FILES)]
    assert names == ["Pricing Document 2026", "NWAD2026 External Replacements Specification", "Preliminaries",
                     "Master Compliance Matrix", "Pre-Construction Information", "Design Risk Assessment"], names
    print("ok: the six documents the Colchester ITT lists but were not uploaded are found (test 1.1 / 6.2)")


def test_uploaded_ones_are_not_listed():
    docs = tender_pack.read_file(FILES[0], itt())
    more = FILES + ["Pricing Document 2026.xlsx", "Prelims.pdf", "NWAD2026 External Replacements Spec.pdf"]
    names = [m["name"] for m in doc_check.referenced_missing(docs, more)]
    assert "Pricing Document 2026" not in names and "Master Compliance Matrix" in names, names
    print("ok: a document that was uploaded is not reported missing")


if __name__ == "__main__":
    test_colchester_six_missing()
    test_uploaded_ones_are_not_listed()
    print("ALL PASSED")
