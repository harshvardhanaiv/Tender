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


# ---------------------------------------------------------------------------
# The same notice on two portals (S4, 9 Dec 2026)
# ---------------------------------------------------------------------------
_BUYER_NOISE = {"the", "of", "and", "ltd", "limited", "plc", "llp", "uk"}
_TITLE_NOISE = {"the", "of", "and", "for", "to", "a", "an", "in", "at", "on", "with", "tender", "contract", "notice",
                "invitation", "itt", "rfq", "rft", "opportunity", "procurement", "provision"}
_TITLE_REF = re.compile(r"^\s*(?:[A-Z]{1,6}[-_/ ]?\d[\w/-]*|\d{2,}[\w/-]*)\s*[-:–]\s*", re.I)


def buyer_key(row: dict) -> str:
    """S4 (9 Dec evening): "Harrow Council" (ProContract) and "London Borough of Harrow" (Find a Tender) are one buyer:
    the council words are left out ("London Borough of", "Council", "City", "County" ...)."""
    from tender_app.county_match import buyer_key as _council_key
    words = _council_key(row.get("contracting_authority") or row.get("authority_name")).split()
    return " ".join(w for w in words if w not in _BUYER_NOISE)


def title_words(row: dict) -> set[str]:
    """The title's words without a leading reference ("DN712345 - ") and filler, so "Boiler Replacement at Green Park"
    and "GPS/24/01 - Green Park: boiler replacement" are the same title."""
    title = _TITLE_REF.sub("", str(row.get("title") or ""))
    return {w for w in _norm(title).split() if w not in _TITLE_NOISE and (len(w) > 1 or w.isdigit())}


def _similar(a: set[str], b: set[str]) -> float:
    """Share of words in common; 0 when the numbers differ ("Lot 1" / "Lot 2", "2026" / "2027" are other notices)."""
    if not a or not b or {w for w in a if w.isdigit()} != {w for w in b if w.isdigit()}:
        return 0.0
    return len(a & b) / len(a | b)


def deadline_day(row: dict) -> str:
    from etenders_scraper.sources.notice_links import parse_deadline
    d = parse_deadline(row.get("submission_deadline"))
    return d.strftime("%Y-%m-%d") if d else ""


def fold_into(first: dict, r: dict) -> None:
    """`r` is another portal's copy of `first`: remember the portal, its link and a later deadline (Matthewsgreen: Find a
    Tender said 1 Nov, ProContract 8 Nov after an extension, A1), and take the fields `first` lacks."""
    from etenders_scraper.sources.notice_links import parse_deadline
    src = (r.get("source") or "").strip()
    if src and src != (first.get("source") or "").strip():
        also = first.setdefault("also_on", [])
        if src not in also:
            also.append(src)
        other, own = parse_deadline(r.get("submission_deadline")), parse_deadline(first.get("submission_deadline"))
        linked = first.setdefault("linked_notices", [])
        if not any(l.get("source") == src for l in linked):
            linked.append({"source": src, "source_label": r.get("source_label") or src, "title": r.get("title"),
                           "submission_deadline": r.get("submission_deadline"), "url": r.get("detail_url") or r.get("url"),
                           # so a tender tracked under this copy still shows as tracked on the merged row
                           "tender_key": (f"{src}:{r.get('resource_id') or r.get('ocid') or r.get('title') or ''}".strip()
                                          if (r.get("resource_id") or r.get("ocid") or r.get("title")) else "")})
        if other and (own is None or other > own) and (
                not first.get("newer_deadline_elsewhere") or other > parse_deadline(first["newer_deadline_elsewhere"]["date"])):
            first["newer_deadline_elsewhere"] = {"date": other.strftime("%d/%m/%Y"), "source_label": r.get("source_label") or src}
    for fld in ("submission_deadline", "value", "estimated_value", "description"):
        if not first.get(fld) and r.get(fld):
            first[fld] = r[fld]


def merge_across_portals(rows: list[dict]) -> tuple[list[dict], list[dict]]:
    """One row per notice across portals, and the rows that only partly match one (S4).

    Same notice (merged into the first copy): the same buyer, and the same title -- or nearly the same title (most words
    shared) with the same deadline day. Partly the same (taken out of the list and the count, shown in a collapsed group):
    a copy from another portal with the same buyer and a similar title but a different or missing deadline, or the same
    title and deadline from a buyer named differently. The rule reads only the rows themselves, so the count does not
    change when the live check replaces a saved copy with the live one."""
    kept: list[dict] = []
    partial: list[dict] = []
    exact: dict[tuple[str, str], dict] = {}
    by_buyer: dict[str, list[dict]] = {}
    by_title_day: dict[tuple[str, str], dict] = {}
    for r in rows:
        t_key = _norm(r.get("title"))
        a_key = buyer_key(r)
        src = (r.get("source") or "").strip()
        words = title_words(r)
        day = deadline_day(r)
        if len(t_key) < 15 or not a_key:
            kept.append(r)
            continue
        first = exact.get((t_key, a_key))
        if first is None and words:
            for cand in by_buyer.get(a_key, ()):
                if (cand.get("source") or "") == src:
                    continue  # one portal's two notices: merge_copies has already decided
                sim = _similar(words, title_words(cand))
                if sim >= 0.8 and day and day == deadline_day(cand):
                    first = cand
                    break
                if sim >= 0.75:
                    partial.append({**r, "maybe_same_as": {"title": cand.get("title"), "source": cand.get("source"),
                                                           "source_label": cand.get("source_label"),
                                                           "why": "same buyer, similar title, " + (
                                                               "different deadline" if day and deadline_day(cand) else "no deadline to compare")}})
                    first = False
                    break
        if first is None and day and len(t_key) >= 30:  # a short, common title ("Cleaning services") is no evidence
            cand = by_title_day.get((t_key, day))
            if cand is not None and (cand.get("source") or "") != src:
                partial.append({**r, "maybe_same_as": {"title": cand.get("title"), "source": cand.get("source"),
                                                       "source_label": cand.get("source_label"),
                                                       "why": "same title and deadline, buyer named differently"}})
                first = False
        if first is False:
            continue
        if first is None:
            exact[(t_key, a_key)] = r
            by_buyer.setdefault(a_key, []).append(r)
            if day:
                by_title_day.setdefault((t_key, day), r)
            kept.append(r)
            continue
        fold_into(first, r)
    return kept, partial
