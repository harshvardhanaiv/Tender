"""The tender pack: collect a tender's documents and read them page by page (Clarification spec, batch C1).

Every piece of text keeps its document name, page (or sheet) and section number, so later stages can cite it.
A document that cannot be read is listed with the reason; it is never silently dropped.
"""
from __future__ import annotations

import contextlib
import hashlib
import contextvars
import io
import os
import re
import threading
import time
import urllib.parse
import zipfile
import xml.etree.ElementTree as ET
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from typing import Any

BASE = "https://www.find-tender.service.gov.uk"
_API = f"{BASE}/api/1.0"
_OCID = re.compile(r"^ocds-[a-z0-9]+-[0-9a-f]+$", re.I)
_NOTICE_ID = re.compile(r"^\d{6}-\d{4}$")

MAX_FILE_BYTES = 40 * 1024 * 1024
DOWNLOAD_MAX_SECONDS = 180  # all the downloads of one pack (B3: 12 attachments ran out of time at 90)
MAX_ZIP_MEMBERS = 100
MAX_ZIP_BYTES = 150 * 1024 * 1024
OCR_MAX_PAGES = 40          # scanned pages read per document
_OCR_MIN_CHARS = 20         # a page with less text than this is treated as a picture of text
_OCR_TYPED_CHARS = 300      # with less than this, a page that is mostly picture is read as a picture too
OCR_MAX_SECONDS = 60        # all the text recognition of one request
_OCR_WORKERS = 4
# seconds of text recognition left for this request; only recognition time is counted, not downloads or reading
_OCR_DEADLINE: contextvars.ContextVar[dict | None] = contextvars.ContextVar("ocr_deadline", default=None)
_IMAGE_EXTS = (".png", ".jpg", ".jpeg", ".tif", ".tiff")
_OLD_FORMATS = {".doc": "Word", ".xls": "Excel", ".ppt": "PowerPoint"}
_SECTION = re.compile(r"^\s*(\d{1,2}(?:\.\d{1,2}){0,3})\.?\s+[A-Z(“\"]")
_PART = re.compile(r"^\s*((?:Annex|Appendix|Section|Schedule|Part)\s+[A-Z0-9][\w-]{0,5})\b", re.I)

_PORTALS = (
    ("kentbusinessportal", "Kent Business Portal"),
    ("procontract", "ProContract"),
    ("proactis", "Proactis"),
    ("delta-esourcing", "Delta eSourcing"),
    ("in-tend", "In-Tend"),
    ("intendhost", "In-Tend"),
    ("atamis", "Atamis"),
    ("jaggaer", "Jaggaer"),
    ("bravosolution", "Jaggaer (Bravo)"),
    ("supplierlive", "SupplierLive"),
    ("mytenders", "myTenders"),
    ("eu-supply", "EU-Supply"),
    ("ariba", "SAP Ariba"),
)


# ---------------------------------------------------------------------------
# Reading files
# ---------------------------------------------------------------------------

def _doc(name: str, status: str = "read", *, pages: int | None = None, unit: str = "pages",
         chunks: list | None = None, note: str = "", kind: str = "document") -> dict[str, Any]:
    return {"name": name, "status": status, "pages": pages, "unit": unit, "chunks": chunks or [], "note": note,
            "kind": kind}


def notice_doc(name: str, text: str) -> dict[str, Any]:
    """The published notice itself: always listed, but not counted as part of the tender pack."""
    text = (text or "").strip()
    return _doc(name, "read" if text else "not_read", chunks=[(None, "", text)] if text else [], kind="notice")


def not_read(name: str, note: str) -> dict[str, Any]:
    return _doc(name, "not_read", note=note)


def _split_sections(page: int | None, text: str, section: str) -> tuple[list[tuple], str]:
    """Cut a page's text where a numbered section starts, so each chunk carries its own section number."""
    chunks: list[tuple] = []
    buf: list[str] = []
    for line in text.split("\n"):
        m = _SECTION.match(line) or _PART.match(line)
        if m and len(line.strip()) <= 120:
            if "".join(buf).strip():
                chunks.append((page, section, "\n".join(buf).strip()))
            section, buf = m.group(1), []
        buf.append(line)
    if "".join(buf).strip():
        chunks.append((page, section, "\n".join(buf).strip()))
    return chunks, section


def _ocr_available() -> bool:
    try:
        import pytesseract
        pytesseract.get_tesseract_version()
        return True
    except Exception:
        return False


def _ocr_image(png: bytes, timeout: float = OCR_MAX_SECONDS) -> str:
    import pytesseract
    from PIL import Image
    # Tesseract starts a thread per core; several pages at once then fight over the cores and each takes many
    # times longer. One thread a page.
    os.environ.setdefault("OMP_THREAD_LIMIT", "1")
    with Image.open(io.BytesIO(png)) as im:
        return pytesseract.image_to_string(im, lang="eng", timeout=timeout)


@contextlib.contextmanager
def ocr_budget(seconds: float = OCR_MAX_SECONDS):
    """One time limit for all the text recognition of a request (a web request must not run for many minutes).
    An outer limit stays in force. Only the time spent recognising counts: a slow download does not use it up."""
    if _OCR_DEADLINE.get() is not None:
        yield
        return
    token = _OCR_DEADLINE.set({"left": float(seconds)})
    try:
        yield
    finally:
        _OCR_DEADLINE.reset(token)


def _is_picture_page(page, typed: str) -> bool:
    """A scanned page: pictures and next to no typed text, or one big picture with only a header or footer typed."""
    if len(typed) >= _OCR_TYPED_CHARS:
        return False
    images = page.get_image_info()
    if not images:
        return False
    if len(typed) < _OCR_MIN_CHARS:
        return True
    area = abs(page.rect.width * page.rect.height) or 1
    covered = 0.0
    for image in images:
        x0, y0, x1, y1 = image["bbox"]
        covered += max(0.0, min(x1, page.rect.x1) - max(x0, page.rect.x0)) * max(0.0, min(y1, page.rect.y1) - max(y0, page.rect.y0))
    return covered / area >= 0.6


_WORD = re.compile(r"[A-Za-z]{3,}")


# Common words of real English prose. Text recognition of noise invents short look-alike words ("acer", "cape", "sine",
# even "accretive"; 16 Dec: about 1 page in 15 got through a vowel-count check), but almost never two of these.
_COMMON = frozenset("the and for are was not all any can may will with this that from have has shall must each which been "
                    "its per our you your their such other than into under upon should would could also only where when "
                    "what there these those within".split())


def _reads_as_text(text: str, typed: str = "") -> bool:
    """Text recognition found words, not symbol soup: prose (two or more common English words, with words a third of
    what it found) or a heading or table (two or more words of five letters or more, half of what it found; numbers
    and marks are not counted). Words the page already has as typed text (a header over a picture) do not count:
    recognition reads them again."""
    known = {w.lower() for w in _WORD.findall(typed or "")}
    tokens = [t.strip(".,;:()'\"‘’") for t in str(text or "").split()]
    tokens = [t for t in tokens if re.search(r"[A-Za-z]", t) and not (_WORD.fullmatch(t) and t.lower() in known)]
    if not tokens:
        return False
    words = [t for t in tokens if _WORD.fullmatch(t) and re.search(r"[aeiouy]", t, re.I)]
    common = sum(1 for t in tokens if t.lower() in _COMMON)
    long_words = [t for t in words if len(t) >= 5]
    return (common >= 2 and len(words) * 3 >= len(tokens)) or (len(long_words) >= 2 and len(long_words) * 2 >= len(tokens))


# What text recognition found on a page, by (the PDF's SHA-1, page number): a page is recognised once, not again on
# every Summary, Clarifications or Deep analysis run of the same files (live retest 16 Dec: 201 s for a 10-file pack).
_OCR_CACHE: "OrderedDict[tuple[str, int], str]" = OrderedDict()
_OCR_CACHE_MAX = 4000
_OCR_CACHE_LOCK = threading.Lock()


def _cached(key: tuple[str, int]) -> str | None:
    with _OCR_CACHE_LOCK:
        text = _OCR_CACHE.get(key)
        if text is not None:
            _OCR_CACHE.move_to_end(key)
        return text


def _remember(key: tuple[str, int], text: str) -> None:
    with _OCR_CACHE_LOCK:
        _OCR_CACHE[key] = text
        _OCR_CACHE.move_to_end(key)
        while len(_OCR_CACHE) > _OCR_CACHE_MAX:
            _OCR_CACHE.popitem(last=False)


def _recognise(jobs: list[tuple[tuple[str, int], Any]]) -> None:
    """Recognise pages, a few at a time, until the time limit, and remember what each says. A job is (key, page), or
    (key, the bytes of a picture): pages are drawn here, on this thread, because PyMuPDF is not thread-safe; each
    recognition is its own process."""
    jobs = [(key, page) for key, page in jobs if _cached(key) is None]
    if not jobs:
        return
    with ocr_budget(), ThreadPoolExecutor(max_workers=_OCR_WORKERS) as pool:
        for start in range(0, len(jobs), _OCR_WORKERS):
            budget = _OCR_DEADLINE.get()
            left = budget["left"]
            if left <= 0:
                break
            started = time.monotonic()
            # a page already started may run a little past the limit rather than be thrown away
            batch = {key: pool.submit(_ocr_image, page if isinstance(page, bytes) else page.get_pixmap(dpi=200).tobytes("png"),
                                      left + 15)
                     for key, page in jobs[start:start + _OCR_WORKERS]}
            for key, future in batch.items():
                try:
                    _remember(key, future.result())
                except Exception:  # noqa: BLE001 - the page is counted as not read
                    continue
            budget["left"] -= time.monotonic() - started


def _ocr_pages(pdf, numbers: list[int], digest: str = "") -> dict[int, str]:
    """Text of the scanned pages: remembered ones at once, the rest recognised until the time limit."""
    digest = digest or hashlib.sha1(pdf.tobytes()).hexdigest()
    _recognise([((digest, n), pdf[n - 1]) for n in numbers])
    out: dict[int, str] = {}
    for n in numbers:
        text = _cached((digest, n))
        if text is not None:
            out[n] = text
    return out


def _is_pdf(name: str, data: bytes) -> bool:
    return name.lower().endswith(".pdf") or data[:5] == b"%PDF-"


def recognise_files(files: list[tuple[str, bytes]]) -> None:
    """Recognise the scanned pages of all these PDFs together, before they are read one by one: 4 pages at a time
    across the whole pack, and the first page of every file before the second page of any. One file after another,
    the 60-second limit ran out part-way and the later files were noted "scanned page not read" (live retest 16 Dec,
    files 6-10 of a 10-file pack). The reading that follows takes the results from memory."""
    if not files or not _ocr_available():
        return
    import fitz  # PyMuPDF
    with contextlib.ExitStack() as stack:
        per_file: list[list[tuple[tuple[str, int], Any]]] = []
        for name, data in files:
            if not data or not _is_pdf(name, data):
                continue
            try:
                pdf = stack.enter_context(fitz.open(stream=data, filetype="pdf"))
                if pdf.needs_pass:
                    continue
                digest = hashlib.sha1(data).hexdigest()
                scanned = [n for n, page in enumerate(pdf, 1) if _is_picture_page(page, page.get_text("text").strip())]
                per_file.append([((digest, n), pdf[n - 1]) for n in scanned[:OCR_MAX_PAGES]])
            except Exception:  # noqa: BLE001 - the file is read (and noted) on its own later
                continue
        # round robin: page 1 of every file, then page 2 of every file, ...
        jobs = [jobs[i] for i in range(max((len(j) for j in per_file), default=0)) for jobs in per_file if i < len(jobs)]
        _recognise(jobs)


def read_files(files: list[tuple[str, bytes]]) -> list[dict[str, Any]]:
    """read_file for each of several files, with the scanned pages of all of them recognised together first."""
    out: list[dict[str, Any]] = []
    with ocr_budget():
        recognise_files(files)
        for name, data in files:
            out.extend(read_file(name, data))
    return out


def _read_pdf(name: str, data: bytes) -> dict[str, Any]:
    import fitz  # PyMuPDF
    chunks: list[tuple] = []
    section = ""
    with fitz.open(stream=data, filetype="pdf") as pdf:
        if pdf.needs_pass:
            return _doc(name, "not_read", note="The PDF is password protected")
        total = pdf.page_count
        texts = {number: page.get_text("text") for number, page in enumerate(pdf, 1)}
        scanned = [n for n, text in texts.items() if _is_picture_page(pdf[n - 1], text.strip())]
        recognised = (_ocr_pages(pdf, scanned[:OCR_MAX_PAGES], hashlib.sha1(data).hexdigest())
                      if scanned and _ocr_available() else {})
    for number, text in texts.items():
        found = recognised.get(number, "")
        if found and not _reads_as_text(found, text):
            # a photo, drawing or noise gives symbol soup ("2s os c ® Q or © ne}"): kept out of the text the model reads,
            # and the page is noted as a picture with no readable text (developer test pack, 15 Dec)
            recognised[number] = found = ""
        new, section = _split_sections(number, found if len(found.strip()) > len(text.strip()) else text, section)
        chunks.extend(new)
    unread = len(scanned) - len(recognised)
    if not chunks:
        return _doc(name, "not_read", pages=total,
                    note="Scanned pages that could not be read by text recognition" if unread else "No text found")
    note = ""
    status = "read"
    if unread:
        status, note = "partly_read", f"{unread} scanned page{'s' if unread != 1 else ''} not read"
    elif scanned:
        read = sum(1 for t in recognised.values() if t)
        blank = len(recognised) - read
        parts = ([f"{read} scanned page{'s' if read != 1 else ''} read by text recognition"] if read else []) + (
            [f"{blank} picture page{'s' if blank != 1 else ''} with no readable text"] if blank else [])
        note = "; ".join(parts)
    return _doc(name, status, pages=total, chunks=chunks, note=note)


def _read_pictures(found: list[tuple[bytes, str]]) -> tuple[dict[str, str], int, int]:
    """({picture key: its text}, how many have no readable text, how many could not be read) for the pictures of one
    Word document."""
    from tender_app import doc_pictures
    texts: dict[str, str] = {}
    unread = wordless = 0
    scans: list[tuple[tuple[str, int], bytes]] = []
    for blob, key in found[:doc_pictures.MAX_PICTURES]:
        if doc_pictures.is_metafile(blob):
            text = doc_pictures.metafile_text(blob)
            if len(_WORD.findall(text)) >= 3:
                texts[key] = text
            else:
                unread += 1  # a drawing, or a scan inside a metafile: there is nothing here that can draw it
        elif doc_pictures.is_wmf(blob):
            unread += 1
        else:
            scans.append(((key, 0), blob))
    unread += max(0, len(found) - doc_pictures.MAX_PICTURES)
    if scans and _ocr_available():
        _recognise(scans)
    for (key, _), _blob in scans:
        text = _cached((key, 0))
        if text is None:
            unread += 1
        elif text.strip() and _reads_as_text(text):
            texts[key] = text.strip()
        else:
            wordless += 1  # a photo or a drawing
    return texts, wordless, unread


def _read_docx(name: str, data: bytes) -> dict[str, Any]:
    from tender_app import doc_pictures
    from docx import Document
    from docx.table import Table
    from docx.text.paragraph import Paragraph
    document = Document(io.BytesIO(data))
    chunks: list[tuple] = []
    section, buf = "", []
    body = list(document.element.body.iterchildren())
    seen: set[str] = set()
    held: dict[int, list[str]] = {}  # the pictures of each paragraph or table
    found: list[tuple[bytes, str]] = []
    for i, child in enumerate(body):
        for blob, large in doc_pictures.pictures(child, document.part, seen):
            if large:
                key = hashlib.sha1(blob).hexdigest()
                held.setdefault(i, []).append(key)
                found.append((blob, key))
    said, wordless, unread = _read_pictures(found) if found else ({}, 0, 0)

    def flush() -> None:
        if "".join(buf).strip():
            chunks.append((None, section, "\n".join(buf).strip()))
        buf.clear()

    def add_pictures(i: int) -> None:
        for key in held.get(i, []):
            if said.get(key):
                buf.append(f"(Text in a picture:)\n{said[key]}")

    for i, child in enumerate(body):
        tag = child.tag.rsplit("}", 1)[-1]
        if tag == "p":
            para = Paragraph(child, document)
            text = para.text.strip()
            if not text:
                add_pictures(i)
                continue
            style = (para.style.name if para.style is not None else "") or ""
            m = _SECTION.match(text) or _PART.match(text)
            if style.startswith("Heading") or (m and len(text) <= 120):
                flush()
                section = m.group(1) if m else text[:60]
            buf.append(text)
            add_pictures(i)
        elif tag == "tbl":
            for row in Table(child, document).rows:
                cells: list[str] = []
                for cell in row.cells:
                    value = cell.text.strip()
                    if not cells or value != cells[-1]:  # a merged cell repeats
                        cells.append(value)
                if any(cells):
                    buf.append(" | ".join(cells))
            add_pictures(i)
    flush()
    pages = None
    try:  # Word records the page count it last laid out; absent in files made by some tools
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            node = ET.fromstring(z.read("docProps/app.xml")).find("{*}Pages")
            pages = int(node.text) if node is not None and node.text else None
    except Exception:
        pass
    if not chunks:
        return _doc(name, "not_read", pages=pages, note="Only pictures that could not be read" if unread else "No text found")
    note = "; ".join(x for x in (
        f"text read from {len(said)} picture{'s' if len(said) != 1 else ''}" if said else "",
        f"{wordless} picture{'s' if wordless != 1 else ''} with no readable text" if wordless else "",
        f"{unread} picture{'s' if unread != 1 else ''} could not be read, so check {'them' if unread != 1 else 'it'} yourself"
        if unread else "") if x)
    return _doc(name, "partly_read" if unread else "read", pages=pages, chunks=chunks, note=note)


def _read_xlsx(name: str, data: bytes) -> dict[str, Any]:
    from etenders_scraper.xlsx_text import read_workbook
    sheets = read_workbook(data)
    chunks = []
    for number, sheet in enumerate(sheets, 1):
        body = "\n".join(" | ".join(r).rstrip(" |") for r in sheet["rows"]).strip()
        if body:
            chunks.append((number, f"Sheet {sheet['name']}", body))
    return _doc(name, "read" if chunks else "not_read", pages=len(sheets), unit="sheets", chunks=chunks,
                note="" if chunks else "No filled cells found")


def _read_zip(name: str, data: bytes, depth: int) -> list[dict[str, Any]]:
    if depth >= 2:
        return [_doc(name, "not_read", note="A ZIP inside a ZIP inside a ZIP is not opened")]
    out: list[dict[str, Any]] = []
    used = 0
    with zipfile.ZipFile(io.BytesIO(data)) as zf:
        members = [i for i in zf.infolist() if not i.is_dir() and not i.filename.startswith("__MACOSX/")]
        for index, info in enumerate(members):
            inner = f"{name} / {info.filename}"
            if index >= MAX_ZIP_MEMBERS or used + info.file_size > MAX_ZIP_BYTES:
                out.append(_doc(name, "not_read", note=f"{len(members) - index} files beyond the ZIP size limit were not opened"))
                break
            if info.file_size > MAX_FILE_BYTES:
                out.append(_doc(inner, "not_read", note="File is too large"))
                continue
            used += info.file_size
            try:
                out.extend(read_file(inner, zf.read(info), depth=depth + 1))
            except Exception:
                out.append(_doc(inner, "not_read", note="Could not be opened (damaged or password protected)"))
    return out or [_doc(name, "not_read", note="The ZIP is empty")]


def read_file(name: str, data: bytes, *, depth: int = 0) -> list[dict[str, Any]]:
    """One entry per document in the file (a ZIP gives one for each file inside it)."""
    ext = "." + name.rsplit(".", 1)[-1].lower() if "." in name else ""
    try:
        if ext == ".zip":
            return _read_zip(name, data, depth)
        if ext == ".pdf" or data[:5] == b"%PDF-":
            return [_read_pdf(name, data)]
        if ext in (".docx", ".docm"):
            return [_read_docx(name, data)]
        if ext in (".xlsx", ".xlsm"):
            return [_read_xlsx(name, data)]
        if ext in _OLD_FORMATS:
            return [_doc(name, "not_read", note=f"Old {_OLD_FORMATS[ext]} format: save it as {ext}x or PDF and upload it")]
        if ext in _IMAGE_EXTS:
            if not _ocr_available():
                return [_doc(name, "not_read", pages=1, note="A picture, and text recognition is not available")]
            text = _ocr_image(data).strip()
            return [_doc(name, "read" if text else "not_read", pages=1, chunks=[(1, "", text)] if text else [])]
        if ext in (".txt", ".csv", ".md", ".rtf", ".xml", ".htm", ".html"):
            text = data.decode("utf-8", errors="ignore")
            chunks, _ = _split_sections(None, text, "")
            return [_doc(name, "read" if chunks else "not_read", chunks=chunks)]
    except Exception as exc:  # noqa: BLE001 - one bad file must not lose the others
        return [_doc(name, "not_read", note=f"Could not be read ({type(exc).__name__})")]
    return [_doc(name, "not_read", note="This file type is not read")]


# ---------------------------------------------------------------------------
# Text for the model
# ---------------------------------------------------------------------------

def _tag(name: str, page: int | None, section: str, unit: str) -> str:
    parts = [name]
    if page is not None:
        parts.append(f"{'sheet' if unit == 'sheets' else 'page'} {page}")
    if section:
        parts.append(f"section {section}")
    return "[" + " | ".join(parts) + "]"


# Background material (site surveys, drawings): cut before the instructions, specification and contract are
_REFERENCE_NAME = re.compile(r"asbestos|survey|drawing|proposal plan|site plan|location plan|photograph", re.I)
_REFERENCE_FLOOR = 5_000


def _fair_shares(sizes: dict[int, int], budget: int) -> dict[int, int]:
    """Short documents in full, the rest an equal part of what is left."""
    share: dict[int, int] = {}
    left = max(0, budget)
    for position, (index, size) in enumerate(sorted(sizes.items(), key=lambda x: x[1])):
        share[index] = min(size, left // (len(sizes) - position))
        left -= share[index]
    return share


def render(documents: list[dict[str, Any]], budget: int = 170_000, mark: bool = True) -> str:
    """The documents as text, each chunk tagged with where it came from. When the pack is longer than the budget,
    surveys and drawings are cut first, then the longest documents; each keeps a part and is marked as cut, so none
    disappears from the analysis."""
    bodies = []
    for doc in documents:
        if doc["chunks"]:
            bodies.append((doc, "\n".join(f"{_tag(doc['name'], p, s, doc['unit'])}\n{t}" for p, s, t in doc["chunks"])))
    sizes = {i: len(b) for i, (_, b) in enumerate(bodies)}
    reference = {i: n for i, n in sizes.items() if _REFERENCE_NAME.search(bodies[i][0]["name"])}
    floor = _fair_shares({i: min(n, _REFERENCE_FLOOR) for i, n in reference.items()}, budget // 4)
    share = _fair_shares({i: n for i, n in sizes.items() if i not in reference}, budget - sum(floor.values()))
    share.update(_fair_shares(reference, budget - sum(share.values())))
    out = []
    for index, (doc, body) in enumerate(bodies):
        take = share[index]
        if take < len(body):
            if mark:
                doc["read_percent"] = max(1, round(100 * take / len(body)))
            body = body[:take] + f"\n[{doc['name']}: cut here; the rest was too long to include]"
        head = (f"=== Published clarification log: {doc['name']} (questions other bidders already asked, with the "
                f"buyer's answers; these answers are part of the tender and must not be asked again) ==="
                if doc.get("kind") == "qa_log" else f"=== Document: {doc['name']} ===")
        out.append(f"{head}\n{body}")
    return "\n\n".join(out)


# The AI service closes the connection on a request much over ~100,000 characters (measured 8 Dec 2026: 60,000 answered,
# 120,000 dropped every time), so a pack is read in slices of this size: every page is read, by one call or another.
SLICE_CHARS = 60_000
# The documents a cross-document check needs first (instructions, scope, specification, pricing, contract, heads of terms)
_CORE_NAME = re.compile(r"\bitt\b|invitation|instruction|tender notice|notice|scope|specification|statement of (work|requirement)|"
                        r"employer'?s requirements|pricing|price schedule|contract|heads of terms|lease|expression of interest|"
                        r"\beoi\b|questionnaire|clarification|addend|update|document register", re.I)


def _tagged_lines(doc: dict[str, Any]) -> list[str]:
    return [f"{_tag(doc['name'], p, s, doc['unit'])}\n{t}" for p, s, t in doc["chunks"] if str(t or "").strip()]


def _head(doc: dict[str, Any], part: int = 0) -> str:
    if doc.get("kind") == "qa_log":
        head = (f"=== Published clarification log: {doc['name']} (questions other bidders already asked, with the "
                "buyer's answers; these answers are part of the tender and must not be asked again) ===")
    else:
        head = f"=== Document: {doc['name']} ==="
    return head[:-4] + f" (continued, part {part + 1}) ===" if part else head


def slices(documents: list[dict[str, Any]], size: int = SLICE_CHARS) -> list[str]:
    """The whole pack as texts of at most ``size`` characters, in document order, each passage keeping its
    [document | page | section] tag. A long document runs over several slices (marked "continued"); a passage longer
    than a slice is cut. Nothing is left out."""
    out: list[str] = []
    cur: list[str] = []
    used = 0

    def flush():
        nonlocal cur, used
        if cur:
            out.append("\n".join(cur))
        cur, used = [], 0

    for doc in documents:
        lines = _tagged_lines(doc)
        if not lines:
            continue
        part = 0
        head = _head(doc)
        if used and used + len(head) + len(lines[0]) + 2 > size:
            flush()
        cur.append(head)
        used += len(head) + 1
        for line in lines:
            line = line[: size - 400]
            if used + len(line) + 1 > size:
                flush()
                part += 1
                head = _head(doc, part)
                cur.append(head)
                used = len(head) + 1
            cur.append(line)
            used += len(line) + 1
        cur.append("")
    flush()
    return out


def core_text(documents: list[dict[str, Any]], budget: int = SLICE_CHARS) -> str:
    """One text for a check that compares documents: the notice, instructions, scope, specification, pricing, contract
    and any published clarification log first (each a fair share), surveys and drawings only if room is left."""
    core = [d for d in documents if d.get("kind") in ("notice", "qa_log") or _CORE_NAME.search(d["name"])]
    core = [d for d in core if not _REFERENCE_NAME.search(d["name"])]
    rest = [d for d in documents if d not in core]
    text = render(core, budget=budget, mark=False) if core else ""
    left = budget - len(text)
    if rest and left > 5_000:
        text += "\n\n" + render(rest, budget=left - 200, mark=False)
    return text[:budget]


# Repeated text (16 Dec, test pack v3): ten files that repeat the same paragraphs filled the reading budget with copies,
# so Summary read about 8 % of each file and Deep analysis needed 33 calls. A passage already given earlier in the pack
# is left out (the first copy is kept, with its tag), and the document says so.
_REPEAT_MIN_CHARS = 40
_LEAD_NUMBER = re.compile(r"^\s*(?:\d{1,2}(?:\.\d{1,2}){0,3}\.?|[•\-*–]|\(?[a-z0-9]{1,3}\))\s+", re.I)


def _repeat_key(text: str) -> str:
    """A passage as compared for repeats: without its own section number or bullet, case and spacing."""
    lines = [_LEAD_NUMBER.sub("", line) for line in str(text or "").split("\n")]
    key = re.sub(r"\s+", " ", " ".join(lines)).strip().lower()
    return key if len(key) >= _REPEAT_MIN_CHARS and len(_WORD.findall(key)) >= 4 else ""


def drop_repeats(documents: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The documents with each passage that repeats one given earlier in the pack left out. Returns copies (a pack can
    be cached between runs). The notice, a published clarification log and spreadsheets are kept whole: in a price
    sheet two identical rows are two items."""
    seen: dict[str, str] = {}
    out: list[dict[str, Any]] = []
    for doc in documents:
        if doc.get("kind") in ("notice", "qa_log") or doc.get("unit") == "sheets" or not doc.get("chunks"):
            out.append(doc)
            continue
        kept, dropped, sources = [], 0, []
        for chunk in doc["chunks"]:
            key = _repeat_key(chunk[2])
            if key and key in seen:
                dropped += 1
                if seen[key] not in sources:
                    sources.append(seen[key])
                continue
            if key:
                seen[key] = doc["name"]
            kept.append(chunk)
        if not dropped:
            out.append(doc)
            continue
        where = ", ".join(("this document" if s == doc["name"] else s) for s in sources[:3]) + (" and others" if len(sources) > 3 else "")
        marker = (None, "", f"[{dropped} passage{'s' if dropped != 1 else ''} of this document repeat text given earlier "
                            f"({where}) and {'are' if dropped != 1 else 'is'} left out here]")
        copy = dict(doc, chunks=[marker] + kept, repeats_left_out=dropped)
        note = f"{dropped} repeated passage{'s' if dropped != 1 else ''} left out"
        copy["note"] = f"{doc['note']}; {note}" if doc.get("note") else note
        out.append(copy)
    return out


def summary(documents: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The "Documents read" list: names, page counts and anything that was not read."""
    return [{k: d.get(k) for k in ("name", "status", "pages", "unit", "note", "read_percent", "kind")} for d in documents]


# ---------------------------------------------------------------------------
# Find a Tender
# ---------------------------------------------------------------------------

def is_ocid(value: str) -> bool:
    return bool(_OCID.match(str(value or "").strip()))


def notice_url(resource_id: str, ocid: str = "") -> str:
    """The page that opens for this tender. /Notice/<OCID> is "Page not found"; a whole procurement lives under /procurement/."""
    rid = str(resource_id or "").strip()
    if is_ocid(ocid) or is_ocid(rid):
        return f"{BASE}/procurement/{ocid if is_ocid(ocid) else rid}"
    return f"{BASE}/Notice/{rid}"


def portal_from(details: str) -> dict[str, str] | None:
    """The buyer's e-tendering portal named in submissionMethodDetails, if it is a link to one."""
    for url in re.findall(r"https?://[^\s\"'<>)\]]+", str(details or "")):
        url = url.rstrip(".,;")
        host = (urllib.parse.urlparse(url).hostname or "").lower()
        if not host or host.endswith("find-tender.service.gov.uk"):
            continue
        name = next((label for key, label in _PORTALS if key in host), host.removeprefix("www."))
        return {"name": name, "url": url}
    return None


def _session():
    from etenders_scraper.sources.find_tender import _make_session
    return _make_session()


def _get(session, url: str, timeout: int = 60, **kwargs):
    from etenders_scraper.sources.find_tender import _request
    response = _request(session, "GET", url, retries=3, timeout=timeout, **kwargs)
    response.raise_for_status()
    return response


def fetch_full_record(resource_id: str, session=None) -> dict[str, Any] | None:
    """The whole record of the procurement: {"compiledRelease": ..., "releases": [every published notice version]}."""
    session = session or _session()
    rid = str(resource_id or "").strip()
    if not is_ocid(rid):
        if not _NOTICE_ID.match(rid):
            return None
        releases = _get(session, f"{_API}/ocdsReleasePackages/{rid}").json().get("releases") or []
        rid = str((releases[0] if releases else {}).get("ocid") or "")
        if not is_ocid(rid):
            return None
    records = _get(session, f"{_API}/ocdsRecordPackages/{rid}").json().get("records") or []
    record = records[0] if records else {}
    return record if record.get("compiledRelease") else None


def fetch_record(resource_id: str, session=None) -> dict[str, Any] | None:
    """The compiled release of the whole procurement, from a notice number or an OCID."""
    record = fetch_full_record(resource_id, session)
    return (record or {}).get("compiledRelease") or None


def _notice_id(release: dict, versions: list[dict] | None = None) -> str:
    """The Find a Tender notice number, e.g. 108691-2026: from the release id (ocds-...-108691-2026), else the latest
    published notice version (the compiled release's id is a date, so Manwood's number was blank)."""
    m = re.search(r"(\d{6}-\d{4})$", str(release.get("id") or ""))
    if m:
        return m.group(1)
    for v in reversed(versions or []):
        if _NOTICE_ID.match(str(v.get("id") or "")):
            return str(v["id"])
    return ""


def _day(value: Any) -> str:
    text = str(value or "")
    m = re.match(r"(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?", text)
    if not m:
        return text
    y, mo, d, hh, mm = m.groups()
    months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()
    return f"{int(d)} {months[int(mo) - 1]} {y}" + (f" {hh}:{mm}" if hh and f"{hh}:{mm}" != "00:00" else "")


_DOC_TYPES_SKIPPED = {"tenderNotice", "awardNotice", "contractNotice", "contractSigned", "conflictOfInterest"}
QA_DOC_TYPES = {"clarifications"}
_QA_NAME = re.compile(r"clarification|q\s*&\s*a\b|q and a|questions? and answers?|tender quer|bidder quer|"
                      r"supplier quer|faq|frequently asked|addend", re.I)
_QA_TEXT = re.compile(r"(?:^|\n)\s*(?:Q(?:uestion)?\s*\d+\s*[.:)\-]|Query\s*\d+\s*[.:)\-]|Clarification\s*(?:No\.?\s*)?\d+\s*[.:)\-])", re.I)


_Q_LINE = re.compile(r"(?:^|\n)\s*(?:Q(?:uestion)?|Query|Clarification(?:\s+(?:request|question))?)\s*(?:No\.?\s*)?\d*\s*[.:)\-]", re.I)
_A_LINE = re.compile(r"(?:^|\n)\s*(?:A(?:nswer)?\s*\d*\s*[.:)\-]|(?:Buyer'?s?\s+|Authority'?s?\s+)?(?:Response|Reply)\b)", re.I)
_QA_HEADER = re.compile(r"^[^\n]*\b(?:question|query|clarification)s?\b[^\n]*\b(?:answer|response|reply)s?\b[^\n]*$", re.I | re.M)


def _has_qa(text: str) -> bool:
    """The text reads as questions and answers: a "Q1." / "Question:" line and an "A1." / "Response" line, or a table
    whose header row names both (Question | Buyer response), or at least a question asked ("Does the price include VAT?
    The price excludes VAT.")."""
    return (bool(_Q_LINE.search(text) and _A_LINE.search(text)) or bool(_QA_HEADER.search(text))
            or bool(re.search(r"[A-Za-z)]\s*\?(?:\s|$)", text)))


def is_qa_log(doc: dict[str, Any]) -> bool:
    """A published clarification log: questions other bidders asked and the buyer's answers. By its Find a Tender
    document type, its name, or (for a text with no telling name) at least three numbered "Q1." / "Query 2:" items."""
    if doc.get("doc_type") in QA_DOC_TYPES or doc.get("kind") == "qa_log":
        return True
    name = str(doc.get("name") or "")
    text = "\n".join(t for _, _, t in (doc.get("chunks") or [])[:40])
    if _QA_NAME.search(name) and not re.search(r"\b(itt|instructions|specification|pricing|contract)\b", name, re.I):
        # The name alone is not enough: a file called "Clarification Log and QA" whose text has no question and answer
        # in it (the developer test pack, 15 Dec) was given to the model as the buyer's published answers, "not to be
        # asked again". A file with no text to check still goes by its name.
        return not text.strip() or _has_qa(text)
    return len(_QA_TEXT.findall(text)) >= 3 and bool(_A_LINE.search(text))


def enquiries_doc(release: dict[str, Any]) -> dict[str, Any] | None:
    """The questions bidders asked and the buyer answered, when the notice publishes them (OCDS tender.enquiries)."""
    pairs, chunks = [], []
    for e in (release.get("tender") or {}).get("enquiries") or []:
        if not isinstance(e, dict):
            continue
        q = " ".join(str(e.get("description") or e.get("title") or "").split())
        a = " ".join(str(e.get("answer") or "").split())
        if q and a:
            pairs.append({"question": q, "answer": a})
            chunks.append((None, "", f"Q{len(pairs)}. {q}\nA{len(pairs)}. {a}"))
    if not pairs:
        return None
    doc = _doc("Questions and answers published on Find a Tender", chunks=chunks, kind="qa_log",
               note="questions already asked by bidders, with the buyer's answers")
    doc["qa_pairs"] = pairs
    return doc


def notice_history(record: dict[str, Any]) -> str:
    """Every published version of the notice (the original and each change notice) with what it said about the
    deadlines and how to submit, and the buyer's stated reason for each change. The model sees both values when a
    change notice moved a date (Manwood: 13 Dec in the first notices, 11 Dec in change notice 115680-2026)."""
    versions = [r for r in record.get("releases") or [] if isinstance(r, dict)]
    if len(versions) < 2 and not ((record.get("compiledRelease") or {}).get("tender") or {}).get("amendments"):
        return ""
    lines = ["=== Find a Tender notice history (every published version, oldest first) ==="]
    for v in versions:
        t = v.get("tender") or {}
        tag = ", ".join(v.get("tag") or [])
        kind = "change notice" if "Update" in tag or "amendment" in tag.lower() else ("original notice" if tag == "tender" else tag)
        lines.append(f"Notice {v.get('id')} ({kind}, published {_day(v.get('date'))}):")
        for label, value in (("Tender deadline", (t.get("tenderPeriod") or {}).get("endDate")),
                             ("Clarification deadline", (t.get("enquiryPeriod") or {}).get("endDate")),
                             ("How to submit", " ".join(str(t.get("submissionMethodDetails") or "").split()))):
            if value:
                lines.append(f"  {label}: {_day(value) if 'deadline' in label else value}")
        for a in t.get("amendments") or []:
            if a.get("description") or a.get("rationale"):
                lines.append(f"  Change stated by the buyer: {a.get('description') or a.get('rationale')}")
    return "\n".join(lines)


def record_facts(release: dict[str, Any], versions: list[dict] | None = None) -> dict[str, Any]:
    """What the notice states about deadlines and how to submit, as published."""
    tender = release.get("tender") or {}
    buyer_id = (release.get("buyer") or {}).get("id")
    contact: dict[str, Any] = {}
    for party in release.get("parties") or []:
        if party.get("id") == buyer_id or "buyer" in (party.get("roles") or []):
            contact = party.get("contactPoint") or {}
            break
    criteria = []
    for lot in tender.get("lots") or []:
        for item in (lot.get("awardCriteria") or {}).get("criteria") or []:
            numbers = ", ".join(str(n.get("number")) for n in item.get("numbers") or [] if n.get("number") is not None)
            parts = [item.get("type"), item.get("name"), item.get("description"), f"weighting {numbers}" if numbers else ""]
            criteria.append(" - ".join(str(x) for x in parts if x))
    cpv = {}
    for item in tender.get("items") or []:
        for c in [item.get("classification")] + list(item.get("additionalClassifications") or []):
            if c and c.get("id"):
                cpv[c["id"]] = f"{c['id']} {c.get('description') or ''}".strip()
    periods = [(lot.get("contractPeriod") or {}) for lot in tender.get("lots") or []] + [tender.get("contractPeriod") or {}]
    period = next((p for p in periods if p.get("startDate") or p.get("endDate")), {})
    policy = str(((tender.get("submissionTerms") or {}).get("electronicSubmissionPolicy")) or "")
    return {
        "special_regime": ", ".join(str(x) for x in tender.get("specialRegime") or []),
        "electronic_submission": {"notAllowed": "Not allowed", "allowed": "Allowed", "required": "Required"}.get(policy, policy),
        "contract_start": _day(period.get("startDate")) if period.get("startDate") else "",
        "contract_end": _day(period.get("endDate")) if period.get("endDate") else "",
        "procurement_method": str(tender.get("procurementMethod") or ""),
        "category": str(tender.get("mainProcurementCategory") or ""),
        "award_criteria": "; ".join(dict.fromkeys(criteria)),
        "cpv_codes": ", ".join(cpv.values()),
        "ocid": release.get("ocid") or "",
        "notice_id": _notice_id(release, versions),
        "title": tender.get("title") or "",
        "description": tender.get("description") or "",
        "buyer": (release.get("buyer") or {}).get("name") or "",
        "contact_email": contact.get("email") or "",
        "clarification_deadline": (tender.get("enquiryPeriod") or {}).get("endDate") or "",
        "tender_deadline": (tender.get("tenderPeriod") or {}).get("endDate") or "",
        "submission_method_details": tender.get("submissionMethodDetails") or "",
        "procedure": tender.get("procurementMethodDetails") or "",
        "value": (tender.get("value") or {}).get("amount"),
        "value_gross": (tender.get("value") or {}).get("amountGross"),
    }


def _filename(response, fallback: str) -> str:
    header = response.headers.get("Content-Disposition") or ""
    m = re.search(r"filename\*=(?:UTF-8'')?([^;]+)", header, re.I) or re.search(r'filename="?([^";]+)"?', header, re.I)
    return urllib.parse.unquote(m.group(1).strip().strip('"')) if m else fallback


def _download(session, url: str, deadline: float):
    """(response, bytes). The request timeout only limits each wait for data, so a download that trickles is cut off
    at the deadline here. Bytes are None for a file over the size limit."""
    if time.monotonic() >= deadline:
        raise TimeoutError("download time limit")
    response = _get(session, url, timeout=30, stream=True)
    data = bytearray()
    try:
        for block in response.iter_content(16 * 1024):
            data += block
            if len(data) > MAX_FILE_BYTES:
                return response, None
            if time.monotonic() >= deadline:
                raise TimeoutError("download time limit")
    finally:
        response.close()
    return response, bytes(data)


def _is_fat_url(url: str) -> bool:
    p = urllib.parse.urlparse(url or "")
    return p.scheme == "https" and (p.hostname or "").lower() in ("www.find-tender.service.gov.uk", "find-tender.service.gov.uk")


_CACHE: dict[str, tuple[float, dict]] = {}
_CACHE_LOCK = threading.Lock()
_CACHE_TTL = 30 * 60


_KEY_LOCKS: dict[str, threading.Lock] = {}


def collect_find_tender(resource_id: str) -> dict[str, Any] | None:
    """Every bidding document published on Find a Tender for this procurement, read. None when the record cannot be had."""
    key = str(resource_id or "").strip().lower()
    with _CACHE_LOCK:
        lock = _KEY_LOCKS.setdefault(key, threading.Lock())
    with lock, ocr_budget():  # the screen lists the documents while the user may already press Run: download them once
        return _collect(resource_id, key)


def _collect(resource_id: str, key: str) -> dict[str, Any] | None:
    with _CACHE_LOCK:
        hit = _CACHE.get(key)
    if hit and time.time() - hit[0] < _CACHE_TTL:
        return hit[1]
    session = _session()
    try:
        record = fetch_full_record(resource_id, session)
    except Exception as exc:  # noqa: BLE001
        print(f"[tender_pack] record for {resource_id} not read: {exc}")
        return None
    if not record:
        return None
    release = record["compiledRelease"]
    facts = record_facts(release, record.get("releases"))
    # Every file the buyer attached (bidding documents, clarification answers, specifications, drafts ...), not only
    # "biddingDocuments": a clarification log published on Find a Tender holds the questions other bidders already asked.
    wanted, seen = [], set()
    # B3 (9 Dec): Manwood listed 10 of its 12 attachments. The merged release can leave out a file an earlier release
    # attached, so every release's tender documents are read too; and a download link may say Attachment or Document.
    all_docs = list((release.get("tender") or {}).get("documents") or [])
    for rel in record.get("releases") or []:
        if isinstance(rel, dict):
            all_docs += list((rel.get("tender") or {}).get("documents") or [])
    for d in all_docs:
        if not isinstance(d, dict):
            continue
        url = d.get("url") or ""
        # B3 (9 Dec evening): still 9 of 12 on Manwood. A file the buyer attached is read whatever type the buyer gave it
        # (Annex D, G-01, I-01a/b and I-02 can be typed like the notice itself); only a link to the notice page is skipped.
        is_file = bool(re.search(r"/Notice/(?:Attachment|Document|Download)", url, re.I))
        if (not _is_fat_url(url) or url in seen or not is_file
                or (d.get("documentType") in _DOC_TYPES_SKIPPED and not re.search(r"/Attachment/", url, re.I))):
            continue
        seen.add(url)
        wanted.append(d)
    documents: list[dict[str, Any]] = []
    failed = False
    spent = 0.0  # time spent downloading, not reading
    for item in wanted:
        fallback = item.get("title") or item["url"].rsplit("/", 1)[-1]
        started = time.monotonic()
        try:
            response, data = _download(session, item["url"], started + DOWNLOAD_MAX_SECONDS - spent)
            spent += time.monotonic() - started
            if data is None:
                documents.append(_doc(_filename(response, fallback), "not_read", note="File is too large"))
                continue
            got = read_file(_filename(response, fallback), data)
            for doc in got:
                doc["doc_type"] = item.get("documentType") or ""
                if is_qa_log(doc):
                    doc["kind"] = "qa_log"
                    doc["note"] = doc.get("note") or "questions already asked by bidders, with the buyer's answers"
            documents.extend(got)
        except Exception as exc:  # noqa: BLE001
            spent += time.monotonic() - started
            failed = True
            why = "Find a Tender was too slow; run again to retry" if isinstance(exc, TimeoutError) else f"Download failed ({type(exc).__name__})"
            documents.append(_doc(fallback, "not_read", note=why))
    enquiries = enquiries_doc(release)
    if enquiries:
        documents.append(enquiries)
    history = notice_history(record)
    pack = {"facts": facts, "documents": documents, "listed": len(wanted), "history": history,
            "portal": None if wanted else portal_from(facts["submission_method_details"]),
            "notice_url": notice_url(resource_id, facts["ocid"])}
    if not failed:  # a download that failed is tried again next time
        with _CACHE_LOCK:
            if len(_CACHE) > 100:
                _CACHE.clear()
            _CACHE[key] = (time.time(), pack)
    return pack


# ---------------------------------------------------------------------------
# What the screen shows
# ---------------------------------------------------------------------------

def view(documents: list[dict[str, Any]], pack: dict[str, Any] | None = None) -> dict[str, Any]:
    """The state of the pack for one run: which documents were read, and what the user should do about the rest."""
    # a clarification log alone is not the tender pack: the portal message still asks for the pack
    read = [d for d in documents if d["kind"] not in ("notice", "qa_log") and d["status"] in ("read", "partly_read")]
    portal = (pack or {}).get("portal")
    facts = (pack or {}).get("facts") or {}
    out: dict[str, Any] = {
        "status": "documents" if read else ("portal" if portal else "notice_only"),
        "label": "" if read else "Notice only — limited analysis",
        "documents": summary(documents),
        "portal": portal if not read else None,
        "message": "",
        "notice_url": (pack or {}).get("notice_url") or "",
        "clarification_deadline": facts.get("clarification_deadline") or "",
        "tender_deadline": facts.get("tender_deadline") or "",
    }
    if portal and not read:
        out["message"] = (f"The tender documents for this opportunity are on the {portal['name']}. "
                          "Register or sign in there, download the pack and drop it here for a full analysis. "
                          "Add the portal's clarification log or Q&A too (the questions other bidders have asked): "
                          "those questions are then not asked again, and their answers are used.")
    elif not read:
        out["message"] = "No tender documents could be read. Upload the pack (PDF, Word, Excel or ZIP) for a full analysis."
    return out


def mark_qa(documents: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Mark the published clarification logs among documents the user gave (an upload, or pasted text)."""
    for doc in documents:
        if doc.get("kind") != "notice" and doc.get("status") != "not_read" and is_qa_log(doc):
            doc["kind"] = "qa_log"
            doc["note"] = doc.get("note") or "questions already asked by bidders, with the buyer's answers"
    return documents


# A line that starts a new document in pasted text: "Document 2 - Heads of Terms", "Doc 3:", "=== Annex A ===",
# "----- Clarification log -----".
_PASTE_SPLIT = re.compile(r"^\s*(?:(?:document|doc)\s*\d+\b[^\n]{0,120}|={3,}\s*[^=\n]{3,120}?\s*={3,}|-{4,}\s*[^-\n]{3,120}?\s*-{4,})\s*$",
                          re.I | re.M)


def pasted_documents(text: str, name: str = "Your pasted text") -> list[dict[str, Any]]:
    """Text the user pasted, read like a document: split into one document per "Document 2 - ..." heading when the
    user pasted several, so "Documents read" lists each of them and citations name the right one."""
    text = (text or "").strip()
    if not text:
        return []
    marks = list(_PASTE_SPLIT.finditer(text))
    parts: list[tuple[str, str]] = []
    if len(marks) >= 2 or (marks and marks[0].start() == 0):
        if text[:marks[0].start()].strip():
            parts.append((name, text[:marks[0].start()]))
        for i, m in enumerate(marks):
            title = re.sub(r"^[=\-\s]+|[=\-\s]+$", "", m.group(0)).strip()[:120] or f"{name} {i + 1}"
            body = text[m.end(): marks[i + 1].start() if i + 1 < len(marks) else len(text)]
            if body.strip():
                parts.append((title, body))
    else:
        parts.append((name, text))
    out = []
    for title, body in parts:
        chunks, _ = _split_sections(None, body.strip(), "")
        out.append(_doc(title, "read" if chunks else "not_read", chunks=chunks, note="pasted by you"))
    return mark_qa(out)


def own_view(documents: list[dict[str, Any]]) -> dict[str, Any]:
    """The "Documents read" view of a custom tender: the user's own text and files, never "fetched from the portal"."""
    read = [d for d in documents if d["status"] in ("read", "partly_read")]
    return {
        "status": "documents" if read else "notice_only",
        "label": "" if read else "No tender text — limited analysis",
        "documents": summary(documents),
        "portal": None,
        "message": (f"Using your pasted text / uploads ({len(read)} document{'s' if len(read) != 1 else ''})" if read else
                    "Paste the tender text or upload the documents (PDF, Word, Excel or ZIP) for a full analysis."),
        "notice_url": "",
        "own": True,
        "clarification_deadline": "",
        "tender_deadline": "",
    }


def facts_block(facts: dict[str, Any]) -> str:
    """The notice's own structured data, so the model takes deadlines and the channel from the data."""
    lines = ["=== Find a Tender notice data (published fields) ==="]
    for label, key in (("Title", "title"), ("Notice number", "notice_id"), ("Buyer", "buyer"),
                       ("Buyer contact email", "contact_email"),
                       ("Clarification (enquiry) deadline", "clarification_deadline"), ("Tender deadline", "tender_deadline"),
                       ("Submission method", "submission_method_details"),
                       ("Tenders may be submitted electronically", "electronic_submission"),
                       ("Procedure", "procedure"), ("Procurement method", "procurement_method"),
                       ("Special regime", "special_regime"), ("Main category", "category"),
                       ("Contract start", "contract_start"), ("Contract end", "contract_end"),
                       ("Award criteria", "award_criteria"), ("CPV codes", "cpv_codes"),
                       ("Value excluding VAT", "value"), ("Value including VAT", "value_gross"), ("Description", "description")):
        if facts.get(key) not in (None, ""):
            lines.append(f"{label}: {facts[key]}")
    return "\n".join(lines)
