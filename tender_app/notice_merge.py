"""One row per notice when a search holds both the live copy and saved copies of it.

Re-test 4 Dec (A1): the same search gave different tenders on each run, because a finished live check replaced the saved
results. The saved copies are now always merged with the live rows: a live check can add or update a tender, never remove one.
Rows come in order of trust (live first): the first copy is kept, and what it lacks is taken from the later ones."""
from __future__ import annotations

import re
from typing import Any

from tender_app.county_match import place_unstated

_FAT_NOTICE = re.compile(r"(?<![0-9])(\d{6}-\d{4})(?![0-9])")
_VAGUE_PLACES = {"", "uk", "united kingdom", "gb", "great britain", "not specified", "n/a", "-"}
_FILL = ("contracting_authority", "description", "location", "location_text", "region", "postcode", "submission_deadline",
         "date_published", "estimated_value_eur", "estimated_value", "value", "cpv_codes", "notice_type", "procedure",
         "procurement_type", "detail_url", "value_vat", "buyer_locality", "buyer_postcode", "buyer_region_code", "nuts",
         "nuts_code", "region_code")
_PLACE_FIELDS = ("location", "location_text", "region")


def _norm(text: Any) -> str:
    return re.sub(r"[^a-z0-9]+", " ", str(text or "").lower()).strip()


def _blank(field: str, value: Any) -> bool:
    if field in _PLACE_FIELDS:
        # "Location not specified" and "UK - United Kingdom" are no place: the saved copy's place is kept (TF-R1, F1)
        return str(value or "").strip().lower() in _VAGUE_PLACES or place_unstated(value)
    return value is None or str(value).strip() == ""


def _ids(row: dict) -> list[str]:
    """What identifies a notice within its portal: its id, and for Find a Tender the notice number in its id or address
    (the saved copy is stored under the OCDS id, the live row under the notice number)."""
    out = []
    rid = str(row.get("resource_id") or row.get("id") or "").strip()
    if rid:
        out.append(rid)
    url = str(row.get("detail_url") or row.get("url") or "").strip()
    if (row.get("source") or "") == "find_tender":
        for text in (rid, url):
            m = _FAT_NOTICE.search(text)
            if m and m.group(1) not in out:
                out.append(m.group(1))
    elif not rid and url:
        out.append(url)
    return out


def _fill_from(kept: dict, other: dict) -> dict:
    """`kept`, with the fields it lacks taken from `other`. Returns a copy when anything changes: rows are shared between polls."""
    changes = {f: other[f] for f in _FILL if f in other and _blank(f, kept.get(f)) and not _blank(f, other.get(f))}
    if "value_vat" in changes and not {"estimated_value_eur", "estimated_value", "value"} & set(changes):
        del changes["value_vat"]  # it describes the other copy's figure, not the one kept
    terms = list(kept.get("matched_terms") or [])
    more = [t for t in (other.get("matched_terms") or []) if t not in terms]
    if more:
        changes["matched_terms"] = terms + more
    return {**kept, **changes} if changes else kept


def merge_copies(rows: list[dict]) -> list[dict]:
    """The rows with the copies of one notice joined. Two rows of one portal are one notice when they share an id, or have the
    same title and the same buyer (or one of them names no buyer). The same title from two buyers is two notices."""
    out: list[dict] = []
    by_id: dict[tuple[str, str], int] = {}
    by_title: dict[tuple[str, str], list[int]] = {}
    for row in rows:
        source = str(row.get("source") or "").strip()
        title = _norm(row.get("title"))
        buyer = _norm(row.get("contracting_authority") or row.get("authority_name"))
        ids = _ids(row)
        at = next((by_id[(source, i)] for i in ids if (source, i) in by_id), None)
        if at is None and title:
            for i in by_title.get((source, title), []):
                have = _norm(out[i].get("contracting_authority") or out[i].get("authority_name"))
                if not buyer or not have or have == buyer:
                    at = i
                    break
        if at is None:
            at = len(out)
            out.append(row)
            if title:
                by_title.setdefault((source, title), []).append(at)
        else:
            out[at] = _fill_from(out[at], row)
        for i in ids:
            by_id.setdefault((source, i), at)
    return out
