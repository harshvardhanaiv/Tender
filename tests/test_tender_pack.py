"""Clarification spec batch C1: the tender pack is collected and read page by page. Offline; no network, no AI.

Run: docker compose run --rm --no-deps -T -e PYTHONPATH=/app -e ENABLE_SCHEDULERS=0 app python tests/test_tender_pack.py
"""
import io
import time
import zipfile

from tender_app import tender_pack as tp


def _pdf(pages):
    import fitz
    doc = fitz.open()
    for text in pages:
        doc.new_page().insert_text((72, 72), text)
    return doc.tobytes()


def _scanned_pdf(text):
    """A page that is only a picture of text."""
    import fitz
    src = fitz.open()
    src.new_page().insert_text((72, 100), text, fontsize=28)
    png = src[0].get_pixmap(dpi=200).tobytes("png")
    out = fitz.open()
    out.new_page().insert_image(out[0].rect, stream=png)
    return out.tobytes()


def _docx():
    from docx import Document
    d = Document()
    d.add_heading("3.2 Insurance", level=1)
    d.add_paragraph("Public liability of GBP 5,000,000 is required.")
    t = d.add_table(rows=1, cols=2)
    t.rows[0].cells[0].text, t.rows[0].cells[1].text = "Quality", "60%"
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def _xlsx():
    from openpyxl import Workbook
    wb = Workbook()
    wb.active.title = "Pricing"
    wb.active.append(["Item", "Qty", "Unit price"])
    wb.active.append(["Heat pump", 2, ""])
    wb.create_sheet("Rates").append(["Day rate", 450])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_pages_sections_and_sheets():
    pdf = tp.read_file("ITT.pdf", _pdf(["1. Introduction\nThe school invites tenders.", "2.1 Programme\nWorks start in July."]))[0]
    assert pdf["status"] == "read" and pdf["pages"] == 2, pdf
    assert [(p, s) for p, s, _ in pdf["chunks"]] == [(1, "1"), (2, "2.1")], pdf["chunks"]
    word = tp.read_file("Terms.docx", _docx())[0]
    assert word["chunks"][0][1] == "3.2" and "Quality | 60%" in word["chunks"][0][2], word["chunks"]
    xl = tp.read_file("Pricing.xlsx", _xlsx())[0]
    assert xl["pages"] == 2 and xl["unit"] == "sheets" and [s for _, s, _ in xl["chunks"]] == ["Sheet Pricing", "Sheet Rates"], xl
    text = tp.render([pdf, word, xl])
    assert "[ITT.pdf | page 2 | section 2.1]" in text and "[Pricing.xlsx | sheet 2 | section Sheet Rates]" in text, text
    print("ok: page, section and sheet are kept on every passage; every sheet is read")


def test_zip_and_unreadable_files():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("pack/ITT.pdf", _pdf(["1. Introduction to the tender"]))
        z.writestr("pack/Pricing.xlsx", _xlsx())
        z.writestr("pack/old.doc", b"x")
        z.writestr("pack/broken.pdf", b"not a pdf")
    docs = {d["name"].rsplit("/", 1)[-1]: d for d in tp.read_file("pack.zip", buf.getvalue())}
    assert docs["ITT.pdf"]["status"] == "read" and docs["Pricing.xlsx"]["status"] == "read", docs
    assert docs["old.doc"]["status"] == "not_read" and ".docx" in docs["old.doc"]["note"], docs["old.doc"]
    assert docs["broken.pdf"]["status"] == "not_read" and docs["broken.pdf"]["note"], docs["broken.pdf"]
    print("ok: ZIP files are opened, and a file that cannot be read is listed with the reason")


def test_scanned_page():
    doc = tp.read_file("scan.pdf", _scanned_pdf("CLARIFICATION DEADLINE 2 DECEMBER"))[0]
    if tp._ocr_available():
        assert doc["status"] == "read" and "DEADLINE" in doc["chunks"][0][2].upper(), doc
        print("ok: a scanned page is read by text recognition")
    else:
        assert doc["status"] == "not_read" and "text recognition" in doc["note"], doc
        print("ok: without text recognition a scanned file is reported, not dropped (OCR NOT TESTED in this image)")


def test_long_pack_keeps_every_document():
    short = tp.notice_doc("notice", "short notice")
    long_a = tp.read_file("a.txt", ("alpha " * 5000).encode())[0]
    long_b = tp.read_file("b.txt", ("beta " * 5000).encode())[0]
    docs = [long_a, short, long_b]
    text = tp.render(docs, budget=10_000)
    assert "short notice" in text and "alpha" in text and "beta" in text and len(text) < 11_000, len(text)
    assert long_a["read_percent"] < 100 and "read_percent" not in short
    print("ok: an over-long pack is cut per document, and says so")


def test_portal_and_notice_only():
    kent = "https://www.kentbusinessportal.org.uk/respond/AZ54H36FG7"
    assert tp.portal_from(f"Respond at {kent}.") == {"name": "Kent Business Portal", "url": kent}
    assert tp.portal_from("Email D.Bowles@SRMS.kent.sch.uk") is None
    pack = {"portal": tp.portal_from(kent), "facts": {}, "notice_url": tp.notice_url("ocds-h6vhtk-07c632")}
    view = tp.view([tp.notice_doc("Find a Tender notice", "x")], pack)
    assert view["status"] == "portal" and view["label"] == "Notice only — limited analysis", view
    assert view["message"].startswith("The tender documents for this opportunity are on the Kent Business Portal. "
                                      "Register or sign in there, download the pack and drop it here for a full analysis.")
    assert "clarification log or Q&A" in view["message"], view["message"]
    assert view["notice_url"] == "https://www.find-tender.service.gov.uk/procurement/ocds-h6vhtk-07c632"
    assert tp.notice_url("108691-2026").endswith("/Notice/108691-2026")
    uploaded = tp.view([tp.notice_doc("Find a Tender notice", "x")] + tp.read_file("ITT.pdf", _pdf(["1. Introduction here"])), pack)
    assert uploaded["status"] == "documents" and not uploaded["label"] and not uploaded["message"], uploaded
    print("ok: a pack on the buyer's portal is named and labelled; an upload clears the label")


def test_standin_titles():
    from tender_app.text_fix import clean_history_title
    for bad in ("Find a Tender Notice #ocds-h6vhtk-07bbf2", "Contracts Finder Notice #abc", "Tender #123", ""):
        assert clean_history_title(bad, "") == "", bad
    assert clean_history_title("Sixth Form Heat Pump Project") == "Sixth Form Heat Pump Project"
    print("ok: a stand-in title is not treated as a title")


def test_scan_with_typed_footer():
    import fitz
    doc = fitz.open(stream=_scanned_pdf("CLARIFICATION DEADLINE 2 DECEMBER"), filetype="pdf")
    doc[0].insert_text((60, doc[0].rect.height - 20), "Invitation to Tender - page 1")
    got = tp.read_file("footer.pdf", doc.tobytes())[0]
    if tp._ocr_available():
        assert got["status"] == "read" and "DEADLINE" in got["chunks"][0][2].upper(), got
    else:
        assert got["status"] == "partly_read" and "not read" in got["note"], got
    with tp.ocr_budget(0):  # time used up: the page must be reported, not passed off as read
        late = tp.read_file("late.pdf", _scanned_pdf("TOO LATE"))[0]
    assert late["status"] == "not_read" and late["note"], late
    with tp.ocr_budget(1):  # waiting for a download does not use up the recognition time
        time.sleep(1.2)
        again = tp.read_file("slow.pdf", _scanned_pdf("AFTER A SLOW DOWNLOAD"))[0]
    if tp._ocr_available():
        assert again["status"] == "read", again
    print("ok: a scan with a typed footer is not taken as read from the footer alone")


def test_other_portals_and_uploads():
    """The analysis call for portals without a pack (eTenders, unknown) still works, with uploads."""
    import server
    real = server.list_cft_documents, server.deep_crawl_context, server.scrape_tender_url_text
    server.list_cft_documents = lambda *a, **k: []
    server.deep_crawl_context = lambda *a, **k: ("", "")
    server.scrape_tender_url_text = lambda *a, **k: "notice page text"
    try:
        up = [("ITT.pdf", _pdf(["1. Introduction to the works"]))]
        for source in ("etenders_ie", "", "no_such_portal"):
            report = {}
            text, names, _ = server.fetch_tender_documents_and_extract(source, "1", "", uploads=up, report=report)
            assert "ITT.pdf" in names and "[ITT.pdf | page 1 | section 1]" in text, (source, names)
            # nothing for the "Documents read" screen; the uploads go to the "already answered?" check only (C2)
            assert set(report) == {"_documents"} and report["_documents"][0]["name"] == "ITT.pdf", report
    finally:
        server.list_cft_documents, server.deep_crawl_context, server.scrape_tender_url_text = real
    print("ok: other portals still read, with the uploads first")


def test_slow_download_is_cut_off():
    class Slow:
        headers = {}
        def iter_content(self, size):
            while True:
                time.sleep(0.05)
                yield b"x"
        def close(self):
            pass
    real = tp._get
    tp._get = lambda *a, **k: Slow()
    try:
        started = time.monotonic()
        try:
            tp._download(None, "https://www.find-tender.service.gov.uk/x", started + 0.3)
        except TimeoutError:
            pass
        else:
            raise AssertionError("not cut off")
        assert time.monotonic() - started < 2
    finally:
        tp._get = real
    print("ok: a download that trickles is cut off")


def _noise_pdf(header="Scanned appendix"):
    """A page that is one big picture of random pixels, with a one-line typed header: the developer test pack's
    "scanned appendix" (15 Dec 2026)."""
    import os as _os
    import fitz
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 40), header)
    pix = fitz.Pixmap(fitz.csRGB, fitz.IRect(0, 0, 300, 400), False)
    pix.set_rect(pix.irect, (128, 128, 128))
    raw = bytearray(_os.urandom(300 * 400 * 3))
    pix = fitz.Pixmap(fitz.csRGB, 300, 400, bytes(raw), False)
    page.insert_image(fitz.Rect(36, 60, 560, 800), pixmap=pix)
    return doc.tobytes()


def test_a_picture_with_no_words_adds_no_text():
    assert not tp._reads_as_text("2s\nos\nc\n®\nQ\nor\n©\nne}\n®\nc\nCc\n@\n(3)\nno"), "symbol soup is not text"
    assert tp._reads_as_text("CLARIFICATION DEADLINE 2 DECEMBER"), "a typed scan is text"
    assert tp._reads_as_text("Site plan for Block A showing scaffold access and the loading bay")
    if not tp._ocr_available():
        print("ok: symbol soup is told apart from text (OCR NOT TESTED in this image)")
        return
    doc = tp.read_file("appendix.pdf", _noise_pdf())[0]
    text = " ".join(t for _, _, t in doc["chunks"])
    assert text.strip() == "Scanned appendix", text
    assert doc["status"] == "read" and "picture page with no readable text" in doc["note"], doc
    print("ok: a noise picture adds no rubbish to the text, and is noted as a picture with no readable text")


def test_a_file_named_like_a_clarification_log_needs_questions_in_it():
    """Developer test pack, 15 Dec: "Clarification_Log_and_QA.pdf" held only tender terms and was given to the model as
    the buyer's published answers, not to be asked again."""
    def doc(name, text):
        d = tp.read_file("x.txt", text.encode())[0]
        d["name"] = name
        return d
    terms = "1.1.1 Clarification questions must be raised no later than 16 January 2027.\n1.1.2 Out-of-hours callout response: 2 hours."
    assert not tp.is_qa_log(doc("DEMO_T3_10_Clarification_Log_and_QA.pdf", terms))
    assert tp.is_qa_log(doc("Clarification log.pdf", "Q1. Is there a site visit?\nA1. Yes, on 5 January."))
    assert tp.is_qa_log(doc("Clarification responses.xlsx", "Ref | Question | Buyer response\n1 | Site visit | Yes"))
    assert tp.is_qa_log(doc("Tender queries.pdf", "Does the price include VAT?  The price excludes VAT."))
    assert tp.is_qa_log({"name": "Clarification log.pdf", "chunks": []}), "with no text to check, the name decides"
    print("ok: a file named like a clarification log counts as one only when it holds questions")


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
    print("ALL PASSED")
