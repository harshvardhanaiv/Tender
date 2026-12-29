"""Pictures inside Word documents, for the tender reader.

29 Dec 2026 (Tessa's Colchester ITT): "Annex A Financial standing assessment model" is a picture of a spreadsheet (turnover,
ratios, marks, 50% to pass). The reader skipped pictures without a word, so the buyer was asked for the financial
threshold its own ITT sets out.

A spreadsheet or table pasted "as a picture" is usually a metafile (EMF), which keeps its text as text: that is read
exactly, with no recognition. Other pictures go through the same text recognition as scanned pages (tender_pack)."""
from __future__ import annotations

import gzip
import re
import struct
from typing import Any, Iterator

MAX_PICTURES = 20                       # read in one document
_EMU, _PT = 914_400, 72                 # units in an inch
_MIN_WIDTH, _MIN_HEIGHT = 2.2, 0.8      # inches: anything smaller is a logo, an icon or a signature
_REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
_TEXT_RECORDS = {83: "cp1252", 84: "utf-16le"}   # EMR_EXTTEXTOUTA, EMR_EXTTEXTOUTW
_GLYPHS = 0x10                          # the record holds glyph numbers of the font, not characters
_CELL_ERROR = re.compile(r"^#(?:DIV/0!|N/A|REF!|VALUE!|NAME\?|NUM!|NULL!)$")


def is_metafile(data: bytes) -> bool:
    return data[40:44] == b" EMF" and data[:4] == b"\x01\x00\x00\x00"


def is_wmf(data: bytes) -> bool:
    return data[:4] == b"\xd7\xcd\xc6\x9a" or data[:4] in (b"\x01\x00\x09\x00", b"\x02\x00\x09\x00")


def unpacked(data: bytes) -> bytes:
    """EMZ and WMZ files are gzipped metafiles."""
    if data[:2] == b"\x1f\x8b":
        try:
            return gzip.decompress(data)
        except (OSError, EOFError):
            return data
    return data


def metafile_text(data: bytes) -> str:
    """The text of an EMF picture, one line for each line of the picture, its pieces from left to right with " | "."""
    pieces: list[tuple[float, float, str]] = []
    a, b, c, d, dx, dy = 1.0, 0.0, 0.0, 1.0, 0.0, 0.0
    pos = 0
    while pos + 8 <= len(data):
        kind, size = struct.unpack_from("<II", data, pos)
        if size < 8 or pos + size > len(data):
            break
        try:
            if kind == 35 and size >= 32:  # EMR_SETWORLDTRANSFORM
                a, b, c, d, dx, dy = struct.unpack_from("<6f", data, pos + 8)
            elif kind in _TEXT_RECORDS and size >= 56:
                x, y, count, offset, options = struct.unpack_from("<iiIII", data, pos + 36)
                width = 2 if kind == 84 else 1
                if count and not options & _GLYPHS and offset + count * width <= size:
                    raw = data[pos + offset:pos + offset + count * width]
                    text = " ".join(raw.decode(_TEXT_RECORDS[kind], "ignore").split())
                    if text and text.isprintable() and not _CELL_ERROR.match(text):
                        pieces.append((b * x + d * y + dy, a * x + c * y + dx, text))
        except struct.error:
            pass
        pos += size
        if kind == 14:  # EMR_EOF
            break
    pieces.sort()
    lines: list[list[tuple[float, str]]] = []
    top = None
    for y, x, text in pieces:
        if top is None or abs(y - top) > 4:
            lines.append([])
            top = y
        lines[-1].append((x, text))
    return "\n".join(" | ".join(t for _, t in sorted(line)) for line in lines)


def _shown_size(node: Any) -> tuple[float, float] | None:
    """How large the picture is drawn, in inches."""
    for up in node.iterancestors():
        tag = up.tag.rsplit("}", 1)[-1] if isinstance(up.tag, str) else ""
        if tag in ("inline", "anchor"):
            for child in up:
                if isinstance(child.tag, str) and child.tag.endswith("}extent"):
                    return int(child.get("cx") or 0) / _EMU, int(child.get("cy") or 0) / _EMU
        if tag in ("shape", "rect") and up.get("style"):
            size = {k: float(v) for k, v in re.findall(r"(?<![\w-])(width|height)\s*:\s*([\d.]+)pt", up.get("style"))}
            if len(size) == 2:
                return size["width"] / _PT, size["height"] / _PT
        if tag == "p":
            break
    return None


def pictures(element: Any, part: Any, seen: set[str]) -> Iterator[tuple[bytes, bool]]:
    """(the picture, it is large enough to hold a table or a page of text), each file once per document."""
    for node in element.iter():
        if not isinstance(node.tag, str):
            continue
        tag = node.tag.rsplit("}", 1)[-1]
        rid = node.get(f"{_REL}embed") if tag == "blip" else node.get(f"{_REL}id") if tag == "imagedata" else None
        if not rid or rid in seen:
            continue
        seen.add(rid)
        try:
            data = unpacked(part.related_parts[rid].blob)
            size = _shown_size(node)
        except (KeyError, AttributeError, ValueError):
            continue
        yield data, size is None or (size[0] >= _MIN_WIDTH and size[1] >= _MIN_HEIGHT)
