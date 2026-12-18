"""The company's own documents on file (policies, certificates, accreditations, insurance) as evidence for the fit check.

Before 11 Dec the pre-generation fit check read only the company profile, the Answer Bank and key people: a bidder who had
uploaded a Social Value policy and a Sustainability policy to the company was still told "No evidence for Social Value /
Sustainability", and the score stayed the same however many documents were added.

documents_block() lists every document on file for the company (name, expiry) and adds a short extract of each, so a
policy counts as at least partial evidence and a certificate's name (NSI Gold, BAFE, ISO 9001) counts for the pass/fail
requirements. fingerprint() changes whenever a document is added, replaced or removed, so a cached fit check is not reused
after the evidence has changed.
"""
from __future__ import annotations

import hashlib
import os
import re
import threading
from datetime import date
from typing import Callable, Iterable, Sequence

# (path, size, mtime) -> extract; a document's text is read once, not on every fit check
_EXTRACTS: dict[tuple, str] = {}
_LOCK = threading.Lock()
_MAX_CACHED = 400


def _expired(expiry: str | None, today: date) -> bool:
    m = re.match(r"(\d{4})-(\d{2})-(\d{2})", str(expiry or ""))
    if not m:
        return False
    try:
        return date(int(m.group(1)), int(m.group(2)), int(m.group(3))) < today
    except ValueError:
        return False


def _extract(path: str, read: Callable[[str, int], str], max_chars: int) -> str:
    try:
        st = os.stat(path)
    except OSError:
        return ""
    k = (path, st.st_size, int(st.st_mtime), max_chars)
    with _LOCK:
        if k in _EXTRACTS:
            return _EXTRACTS[k]
    try:
        text = read(path, max_chars * 4) or ""
    except Exception:
        text = ""
    text = re.sub(r"\s+", " ", text).strip()[:max_chars]
    with _LOCK:
        if len(_EXTRACTS) >= _MAX_CACHED:
            _EXTRACTS.clear()
        _EXTRACTS[k] = text
    return text


def _name(filename: str) -> str:
    return re.sub(r"\s+", " ", os.path.splitext(str(filename or ""))[0].replace("_", " ")).strip() or str(filename or "")


def documents_block(docs: Sequence[dict], read: Callable[[str, int], str] | None = None, *,
                    max_total: int = 5500, per_doc: int = 700, today: date | None = None) -> str:
    """Plain text for the fit check. docs: dicts with filename, file_path, issue_date, expiry_date.

    The list of names comes first (it is short and decisive for certificates), then an extract of each document while
    the space lasts. An expired document is named as expired, so it is not counted as current evidence."""
    today = today or date.today()
    rows = [d for d in docs if d and str(d.get("filename") or "").strip()]
    if not rows:
        return ""
    seen, uniq = set(), []
    for d in rows:
        k = (str(d.get("filename")).lower(), d.get("file_size"))
        if k not in seen:
            seen.add(k)
            uniq.append(d)
    lines = [f"The company has {len(uniq)} document{'s' if len(uniq) != 1 else ''} on file (policies, certificates, "
             "accreditations, insurance). A current document is evidence for the matching criterion or requirement. One marked "
             "\"no expiry date\" is current: a date in its text (an issue date) is not an expiry date unless it says so:"]
    for d in uniq:
        bits = []
        # Live test 18 Dec: a certificate issued on 1 Mar 2025 with no expiry on file was called "expired 1 March 2025"
        # by the fit check, which had only the date in its text. The issue date is named as such, and a document with
        # no expiry date is said to be current.
        if d.get("issue_date"):
            bits.append("issued " + str(d["issue_date"])[:10])
        if d.get("expiry_date"):
            bits.append(("EXPIRED " if _expired(d.get("expiry_date"), today) else "valid until ") + str(d["expiry_date"])[:10])
        else:
            bits.append("no expiry date")
        lines.append(f"- {_name(d['filename'])}{' (' + ', '.join(bits) + ')' if bits else ''}")
    out = "\n".join(lines)
    if read is None:
        return out[:max_total]
    for d in uniq:
        if len(out) >= max_total - 120:
            break
        if _expired(d.get("expiry_date"), today):
            continue
        room = min(per_doc, max_total - len(out) - 40)
        text = _extract(str(d.get("file_path") or ""), read, room) if d.get("file_path") else ""
        if text:
            out += f"\n\n[{_name(d['filename'])}] {text}"
    return out[:max_total]


def fingerprint(docs: Iterable[dict]) -> str:
    """Changes when a document is added, replaced, re-dated or removed."""
    parts = sorted(f"{d.get('id')}|{d.get('filename')}|{d.get('file_size')}|{d.get('uploaded_at')}|{d.get('expiry_date')}"
                   for d in docs if d)
    return hashlib.sha1("\n".join(parts).encode("utf-8", "ignore")).hexdigest()[:16] if parts else ""
