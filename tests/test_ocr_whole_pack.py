"""Live retest 16 Dec, 5.2: in a 10-file pack with one scanned page per file, files 1-5 were recognised and files 6-10
were noted "scanned page not read": the files were read one after another against one 60-second limit. Now the
scanned pages of all the files are recognised together, 4 at a time, the first page of every file first, and each
page is remembered so the next run (Summary, Clarifications, Deep analysis) does not recognise it again.
Run: python tests/test_ocr_whole_pack.py (no database needed)."""
import sys
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from tender_app import tender_pack as tp  # noqa: E402

TEXT = "The contractor shall provide the services described in this specification and the buyer will pay for them."
CALLS = []
_lock = threading.Lock()


def slow_ocr(png, timeout=0):
    with _lock:
        CALLS.append(1)
    time.sleep(0.5)  # a slow server: one page takes a while
    return TEXT


def picture_pdf(seed: int) -> bytes:
    """One page that is only a picture (a scan), different in each file."""
    import fitz
    doc = fitz.open()
    page = doc.new_page()
    pix = fitz.Pixmap(fitz.csRGB, fitz.IRect(0, 0, 60, 80), False)
    pix.set_rect(pix.irect, ((seed * 37) % 255, (seed * 91) % 255, 120))
    page.insert_image(page.rect, pixmap=pix)
    data = doc.tobytes()
    doc.close()
    return data


def setup():
    tp._ocr_image = slow_ocr
    tp._ocr_available = lambda: True
    tp._OCR_CACHE.clear()
    CALLS.clear()


def notes(docs):
    return [str(d.get("note") or "") for d in docs]


def test_every_file_of_a_pack_is_recognised_within_one_limit():
    setup()
    files = [(f"DEMO_{i:02d}.pdf", picture_pdf(i)) for i in range(1, 11)]
    started = time.monotonic()
    with tp.ocr_budget(2.0):  # one file after another this allowed only 4 of the 10 pages
        docs = tp.read_files(files)
    took = time.monotonic() - started
    assert len(docs) == 10
    unread = [d["name"] for d in docs if d["status"] != "read" or "not" in str(d.get("note") or "")]
    assert unread == [], f"not read: {unread} {notes(docs)}"
    assert all(d["status"] == "read" for d in docs), notes(docs)
    assert len(CALLS) == 10
    assert took < 4.0, took
    print(f"ok: 10 of 10 files recognised in {took:.1f} s")


def test_a_second_run_does_not_recognise_the_pages_again():
    setup()
    files = [(f"DEMO_{i:02d}.pdf", picture_pdf(i)) for i in range(1, 6)]
    tp.read_files(files)
    first = len(CALLS)
    with tp.ocr_budget(0):  # even with no time for recognition, the remembered text is used
        docs = tp.read_files(files)
    assert len(CALLS) == first == 5
    assert all(d["status"] == "read" for d in docs), notes(docs)
    print("ok: the second run recognised nothing again")


def test_first_page_of_every_file_comes_first():
    setup()
    import fitz
    def two_pages(seed):
        a, b = fitz.open(stream=picture_pdf(seed), filetype="pdf"), fitz.open(stream=picture_pdf(seed + 50), filetype="pdf")
        a.insert_pdf(b)
        data = a.tobytes()
        a.close(); b.close()
        return data
    files = [(f"T{i}.pdf", two_pages(i)) for i in range(1, 9)]
    with tp.ocr_budget(0.9):  # time for about 8 pages: one of each file, not both pages of four files
        tp.recognise_files(files)
    import hashlib
    firsts = [tp._cached((hashlib.sha1(d).hexdigest(), 1)) is not None for _, d in files]
    assert all(firsts), firsts
    print("ok: page 1 of every file before page 2 of any")


if __name__ == "__main__":
    failures = 0
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            try:
                fn()
            except Exception as exc:  # noqa: BLE001
                failures += 1
                print("FAIL", name, repr(exc)[:500])
    sys.exit(1 if failures else 0)
