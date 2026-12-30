"""Before a paid clarification run: which documents the uploaded pack lists that were not uploaded
(Colchester review, test 6.2: "n referenced documents missing - run anyway?" before any credit is spent).

No AI. The pack's own document lists are read line by line: the ITT's "Enclosed within this Invitation are the following
documents:" and the Form of Tender's "Tender Documents: means the following documents: -", each followed by one name
per line. Annex codes ("Annex I-03") use the same check the paid run uses (clarify_facts.missing_document_questions).
Names in running text ("the price detailed in this Form of Tender", "having examined the drawings") are not documents
to upload and are not reported. The run itself still asks the AI for the full list, so this is a warning only.

A listed name counts as uploaded when an uploaded file's name carries its distinctive words. The words every uploaded
file shares (the tender's own title: "0509-PA Replacement Windows & Doors of Housing Stock") are left out of that match,
so "Windows and Doors Pricing Document 2026" is not taken for an uploaded file just because it says "Doors".
"""
from __future__ import annotations

import math
import re
from typing import Any

# a line that introduces a list of the pack's documents
_LIST_CUE = re.compile(r"(?:following documents|documents (?:comprise|include|are(?: as follows)?)|tender documents\s*:|"
                       r"enclosed (?:within|with) this|this (?:itt|pack|invitation) (?:comprises|includes)|"
                       r"list of (?:tender )?documents|document register)", re.I)
_BULLET = re.compile(r"^\s*(?:[*•·▪◦\-–—]+\s*|\(?(?:\d{1,2}|[a-z])[.)]\s+)", re.I)
_SENTENCE = re.compile(r"\b(?:must|should|shall|will|please|may|can|is|are|be|been|not)\b", re.I)
# published standard forms and law: not something the buyer has to send
_STANDARD = re.compile(r"\b(?:JCT|NEC\d?|FIDIC|Procurement Act|Regulations \d{4}|Building Regulations|British Standard|BS EN)\b", re.I)
_STOP = {"the", "and", "of", "for", "a", "an", "to", "in", "this", "with", "our", "your", "document", "documents", "doc",
         "issued", "final", "v1", "v2", "v3", "draft", "docx", "pdf", "xlsx", "xls", "copy", "2", "including"}

# "Appendix Q", "Annex I-03", "Schedule 1": the kind and the letter or number. "Schedule of Rates" has none.
_CODE_ID = r"(?-i:[A-Z]{1,2}\d{0,3}|[IVX]{1,4}|\d{1,3}[A-Za-z]?)(?:[-.]\d{1,3})?"
_CODED = re.compile(rf"^\W*(appendix|annex|schedule|section|part)\s+({_CODE_ID})(?![\w])", re.I)
_CODE_IN_FILE = re.compile(rf"(?<![A-Za-z])(appendix|annex|schedule|section|part)[\s_-]*({_CODE_ID})(?![A-Za-z0-9])", re.I)
_KINDS = {"appendix", "annex", "schedule", "section", "part"}


def _code(line: str) -> tuple[str, str] | None:
    m = _CODED.match(str(line or ""))
    return (m.group(1).lower(), m.group(2).lower()) if m else None


def _words(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9]+", str(text).lower()) if w not in _STOP and len(w) > 1
            and not re.fullmatch(r"20\d\d|\d{1,2}", w)}


def _title_words(files: list[str]) -> set[str]:
    """Words at least two uploaded files share: the tender's title and reference, not a document's own name."""
    if len(files) < 2:
        return set()
    seen: dict[str, int] = {}
    for f in files:
        for w in _words(f):
            seen[w] = seen.get(w, 0) + 1
    return {w for w, n in seen.items() if n >= 2}


def _received(name: str, files: list[str], title: set[str]) -> bool:
    want = _words(name) - title
    code = _code(name)
    if code:
        if any(code == (k.lower(), n.lower()) for f in files for k, n in _CODE_IN_FILE.findall(f)):
            return True
        # "Appendix Q - Drawings" is not an uploaded "Appendix B - Pricing": the word they share says nothing
        want -= _KINDS
        if not want:
            return False
    if not want:
        return True  # the name is only the tender's title: it is one of the uploaded files
    for f in files:
        have = _words(f)
        hit = len(want & have)
        if hit >= 2 or hit >= max(1, math.ceil(len(want) / 2)):
            return True
    return False


def _tidy(name: str) -> str:
    name = _BULLET.sub("", " ".join(str(name).split()))
    name = re.sub(r"(?:\s*\(\d\))+\s*$", "", name)  # "Pre-Construction Information (2) (2)"
    return name.strip(" -–:,.;")


def _is_name(line: str) -> bool:
    """One list entry: short, not a sentence, not a heading that ends in a colon."""
    t = _tidy(line)
    if line.strip().endswith(".") and (len(t.split()) >= 5 or _SENTENCE.search(t)):
        return False
    if _SENTENCE.search(t) and len(t.split()) >= 4:
        return False
    if not (2 <= len(t) <= 130) or t.endswith(":") or len(t.split()) > 18:
        return False
    if re.search(r"[.!?]\s+[A-Z]", t) or re.match(r"^(?:we|you|bidders?|the council|please|this|it)\b", t, re.I):
        return False
    return bool(re.search(r"[A-Za-z]{2}", t))


def _carried_on(chunks: list, at: int) -> list[str]:
    """The lines after chunk `at` that may still belong to a list it introduces. The pack is cut where a line starts with
    "Appendix Q" or "Schedule of Rates", so a list of such names is cut away from the line that introduces it, one chunk
    to a name, and none of them was reported (live test 30 Dec)."""
    from tender_app.tender_pack import _PART
    lines: list[str] = []
    for _page, _section, text in chunks[at + 1: at + 41]:
        own = str(text or "").split("\n")
        if not _PART.match(own[0]) or not _is_name(own[0]):
            break
        lines += own
    return lines


def _bound_in(name: str, chunks: list, at: int) -> bool:
    """True when the document that lists "Appendix A" also holds it: a part of its own under that heading, with text in it.
    Its line in the list introduced by chunk `at` is not that part."""
    code, in_list = _code(name), False
    for i, (_page, _section, text) in enumerate(chunks):
        head, _, body = str(text or "").partition("\n")
        if not code or _code(head) != code:
            continue
        if not in_list and at < i <= at + 40 and _tidy(head) == name:
            in_list = True
        elif len(body.strip()) > 200:
            return True
    return False


def _lists(text: str, after: list[str] | None = None) -> list[tuple[str, list[str]]]:
    """(the line that introduced it, [names]) for each list of documents in a text. `after`: the lines that follow the text."""
    own = str(text or "").split("\n")
    lines = own + list(after or [])
    out = []
    for i, line in enumerate(own):
        # the line introduces a list ("... the following documents:", "... means the following documents: -")
        if not _LIST_CUE.search(line) or len(line) > 200 or not re.search(r"(?::\s*-?|[-–]|as follows)\s*$", line.strip()):
            continue
        names = []
        for nxt in lines[i + 1: i + 40]:
            if not nxt.strip():
                if names:
                    break
                continue
            if not _is_name(nxt):
                break
            code = _code(nxt)
            if code and any(code == _code(n) for n in names):
                break  # the list is over: this is the heading of Appendix A itself, further on in the same document
            names.append(_tidy(nxt))
        if len(names) >= 2:
            out.append((line.strip(), names))
    return out


def referenced_missing(documents: list[dict[str, Any]], file_names: list[str] | None = None) -> list[dict[str, str]]:
    """[{"name", "cited_in"}] for each document the pack lists that is not among the files."""
    files = list(dict.fromkeys(list(file_names or []) + [str(d.get("name") or "") for d in documents or []]))
    title = _title_words(files)
    found: dict[str, dict[str, str]] = {}
    inside: list[str] = []  # "Bidder Response Document, including Form of Tender and Non-Collusion Certificate"

    def add(name: str, where: str):
        name = _tidy(name)
        key = " ".join(sorted(_words(name)))
        if not key or key in found or _STANDARD.search(name):
            return
        from tender_app.clarify_accuracy import is_document_name
        if not is_document_name(name):  # 9 Dec (A9): "good tenantable repair" is a phrase, not a document
            return
        if _received(name, files, title) or any(_received(name, [x], set()) for x in inside):
            return
        found[key] = {"name": name, "cited_in": where}

    from tender_app.clarify_facts import missing_document_questions
    for q in missing_document_questions(documents):
        src = (q.get("source") or [{}])[0]
        add(q.get("quote") or q.get("issue", ""), f"{src.get('doc', '')} {src.get('section', '')}".strip())
    for d in documents or []:
        chunks = d.get("chunks") or []
        for at, (page, section, text) in enumerate(chunks):
            from tender_app.clarify_packs import short_doc
            where = f"{short_doc(d.get('name', ''))}{f' {section}' if section else ''}".strip()
            for _cue, names in _lists(f"{section or ''}\n{text or ''}", _carried_on(chunks, at)):
                names = [n for n in names if not _bound_in(n, chunks, at)]
                for n in names:
                    head, _, part = n.partition(", including ")
                    if part and _received(head, files, title):
                        inside += [x.strip() for x in re.split(r",|\band\b", part) if x.strip()]
                for n in names:
                    add(n.partition(", including ")[0], where)
    return list(found.values())


_DOC_STOP = {"the", "a", "an", "of", "and", "to", "for", "in", "on", "document", "documents", "doc", "file", "copy",
             "appendix", "annex", "schedule", "form", "pdf", "docx", "xlsx", "version", "v"}


def _doc_words(name: str) -> set[str]:
    import re as _re
    return {w for w in _re.findall(r"[a-z0-9]+", str(name or "").lower()) if w not in _DOC_STOP}


def same_document(a: str, b: str) -> bool:
    """Two names for one document ("Appendix C Pricing Schedule" / "Pricing Schedule (Appendix C)") (N6, 9 Dec)."""
    import re as _re
    la, lb = str(a or "").strip().lower(), str(b or "").strip().lower()
    if not la or not lb:
        return False
    if la == lb or (len(la) >= 6 and la in lb) or (len(lb) >= 6 and lb in la):
        return True
    # the same appendix / annex / schedule letter or number is the same document
    ref = _re.compile(r"\b(appendix|annex|schedule|form|part|section|attachment)\s+([a-z]?-?\d+[a-z]?(?:[-.]\d+[a-z]?)*|[a-z](?:[-.]\d+[a-z]?)*)(?![\w-])")
    ra, rb = set(ref.findall(la)), set(ref.findall(lb))
    if ra and rb and ra & rb:
        return True
    wa, wb = _doc_words(la), _doc_words(lb)
    if not wa or not wb:
        return False
    return len(wa & wb) / len(wa | wb) >= 0.6
