"""The scheduled index of open tender notices (design: docs/PORTAL_INDEX_DESIGN.md, steps 1 and 2).

Nothing here is called by Tender Search yet: it fills `tender_notices` from the two OCDS feeds (Contracts Finder, Find a Tender) so
a later step can answer a search from the table instead of calling the portals. Every notice is normalised once, here, so "open" no
longer depends on the client guessing from a portal's own wording (re-test T1) and dates and regions are real values (T7).

  normalise_release(release, source, label)  one OCDS release -> one notice dict, or None
  upsert_notices(cursor, notices)            insert or refresh by (source, resource_id)
  close_expired(cursor)                      open notices whose deadline has passed become closed
  ingest_contracts_finder(get_conn, ...)     scan the Contracts Finder feed into the table
  ingest_find_tender(get_conn, ...)          read the Find a Tender OCDS feed into the table
"""
from __future__ import annotations

import json
import re
import time
from datetime import date, datetime, timedelta, timezone
from typing import Any, Callable

from . import tender_pack
from .regions import itl1_region

TABLE_SQL = """
CREATE TABLE IF NOT EXISTS tender_notices (
    source                 TEXT NOT NULL,
    resource_id            TEXT NOT NULL,
    title                  TEXT NOT NULL DEFAULT '',
    description            TEXT NOT NULL DEFAULT '',
    contracting_authority  TEXT NOT NULL DEFAULT '',
    notice_type            TEXT NOT NULL DEFAULT '',
    status                 TEXT NOT NULL DEFAULT 'unknown',
    published_at           TIMESTAMPTZ,
    deadline_at            TIMESTAMPTZ,
    value                  DOUBLE PRECISION,
    currency               TEXT NOT NULL DEFAULT 'GBP',
    cpv_codes              TEXT NOT NULL DEFAULT '',
    location_text          TEXT NOT NULL DEFAULT '',
    region                 TEXT NOT NULL DEFAULT '',
    postcode               TEXT NOT NULL DEFAULT '',
    detail_url             TEXT NOT NULL DEFAULT '',
    raw                    JSONB,
    search_tsv             TSVECTOR,
    first_seen_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    closed_at              TIMESTAMPTZ,
    PRIMARY KEY (source, resource_id)
)
"""
INDEX_SQL = (
    "CREATE INDEX IF NOT EXISTS tender_notices_tsv ON tender_notices USING GIN (search_tsv)",
    "CREATE INDEX IF NOT EXISTS tender_notices_open ON tender_notices (status, deadline_at)",
    "CREATE INDEX IF NOT EXISTS tender_notices_seen ON tender_notices (source, last_seen_at)",
)
RUNS_SQL = """
CREATE TABLE IF NOT EXISTS index_runs (
    id          BIGSERIAL PRIMARY KEY,
    source      TEXT NOT NULL,
    started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at TIMESTAMPTZ,
    ok          BOOLEAN,
    complete    BOOLEAN,
    rows_seen   INTEGER NOT NULL DEFAULT 0,
    rows_new    INTEGER NOT NULL DEFAULT 0,
    error       TEXT NOT NULL DEFAULT ''
)
"""

# A notice that says it reports a result, not an invitation to bid.
_AWARD_TAGS = {"award", "awardupdate", "awardcancellation", "contract", "contractupdate", "contractamendment", "contracttermination", "implementation", "implementationupdate"}
_AWARD_TITLE = re.compile(r"^\s*(contract\s+)?award(ed)?\s+(of|notice)\b", re.I)
_POSTCODE = re.compile(r"\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b", re.I)


def ensure_tables(cursor) -> None:
    from tender_app.db import schema_cursor
    cursor = schema_cursor(cursor)
    cursor.execute(TABLE_SQL)
    for sql in INDEX_SQL:
        cursor.execute(sql)
    cursor.execute(RUNS_SQL)


def _parse_ts(value: Any) -> datetime | None:
    """An ISO 8601 string from a feed as an aware datetime (UTC when it carries no zone); None when it is not one."""
    if not value:
        return None
    text = str(value).strip().replace("Z", "+00:00")
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        try:
            dt = datetime.strptime(text[:10], "%Y-%m-%d")
        except ValueError:
            return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def classify(tags: list[str], tender_status: str, title: str, deadline_at: datetime | None, now: datetime | None = None) -> tuple[str, str]:
    """(notice_type, status): status is one of open, closed, awarded, cancelled.

    Open needs an invitation to bid (a tender notice, not an award) that is still active and has a deadline of today or later:
    a notice with no deadline is never counted as open (T1)."""
    now = now or datetime.now(timezone.utc)
    low_tags = {t.lower() for t in (tags or [])}
    status = (tender_status or "").lower()
    if low_tags & {"planning", "planningupdate"} and not (low_tags & {"tender", "tenderupdate"}):
        return "planning", "planned"   # a prior information notice: early signal, not an invitation to bid
    if low_tags & _AWARD_TAGS and not (low_tags & {"tender", "tenderupdate", "planning"}):
        return "award", "awarded"
    if _AWARD_TITLE.match(title or ""):
        return "award", "awarded"
    if status in ("cancelled", "withdrawn", "unsuccessful"):
        return "tender", "cancelled"
    if status == "complete":
        return "tender", "closed"
    if status in ("active", "planned", "") and deadline_at is not None and deadline_at.date() >= now.date():
        return "tender", "open"
    return "tender", "closed"


def _delivery_addresses(release: dict[str, Any]) -> list[dict[str, Any]]:
    """Every place the work is delivered, from the items and then the lots."""
    tender = release.get("tender") or {}
    out: list[dict[str, Any]] = []
    for item in tender.get("items") or []:
        out.extend(a for a in item.get("deliveryAddresses") or [] if a)
        if item.get("deliveryAddress"):
            out.append(item["deliveryAddress"])
    if not out:
        for lot in tender.get("lots") or []:
            out.extend(a for a in lot.get("deliveryAddresses") or [] if a)
    return out


def _buyer_address(release: dict[str, Any]) -> dict[str, Any]:
    for party in release.get("parties") or []:
        if "buyer" in (party.get("roles") or []) and party.get("address"):
            return party["address"]
    return (release.get("buyer") or {}).get("address") or {}


def _first_address(release: dict[str, Any]) -> dict[str, Any]:
    found = _delivery_addresses(release)
    return found[0] if found else _buyer_address(release)


def _address_text(addr: dict[str, Any]) -> str:
    return ", ".join(str(p) for p in (addr.get("streetAddress"), addr.get("locality"), addr.get("region"), addr.get("postalCode")) if p)


def notice_place(delivery: list[dict[str, Any]], buyer: dict[str, Any]) -> tuple[str, str]:
    """(location text, ITL1 region) from every delivery address, or the buyer's address when the notice gives none.

    Only the first delivery address was kept, so a notice for "all of England" (UKC, UKD ... UKK: Roade Parish Council's
    grass cutting, buyer in Northampton) was stored as "UKC" and shown as North East England (16 Dec, live). Several places
    are kept as "a; b; c", which the page and the county match already read as a list; the region is set only when every
    place is in the same one."""
    addrs = [a for a in delivery if isinstance(a, dict)] or ([buyer] if isinstance(buyer, dict) and buyer else [])
    texts: list[str] = []
    regions: set[str] = set()
    for a in addrs:
        text = _address_text(a)
        if not text or text in texts:
            continue
        texts.append(text)
        regions.add(itl1_region(a.get("region"), text))
    region = next(iter(regions)) if len(regions) == 1 else ""
    return "; ".join(texts), ("" if region == "UK" else region)


def buyer_place_fields(buyer: dict[str, Any] | None, location: str) -> dict[str, str]:
    """The buyer's town, postcode and region code, for a notice whose own place is the whole country or nothing, as the live
    Find a Tender rows carry them (find_tender.attach_buyer_places): the row then reads "UK-wide · buyer in Northampton NN7"."""
    from .county_match import is_nationwide, place_unstated

    if not isinstance(buyer, dict) or not (is_nationwide(location) or place_unstated(location)):
        return {}
    fields = {"buyer_locality": buyer.get("locality"), "buyer_postcode": buyer.get("postalCode"), "buyer_region_code": buyer.get("region")}
    return {k: str(v).strip() for k, v in fields.items() if v and str(v).strip()}


def normalise_release(release: dict[str, Any], source: str, label: str, detail_url: Callable[[dict[str, Any]], str] | None = None,
                      now: datetime | None = None) -> dict[str, Any] | None:
    """One OCDS release as an index row, or None when it has no id to store it under."""
    ocid = release.get("ocid") or ""
    if not ocid:
        return None
    tender = release.get("tender") or {}
    title = (tender.get("title") or "").strip()
    deadline = _parse_ts((tender.get("tenderPeriod") or {}).get("endDate"))
    published = _parse_ts(release.get("date"))
    notice_type, status = classify(release.get("tag") or [], tender.get("status") or "", title, deadline, now)

    cpvs: list[str] = []
    for item in tender.get("items") or []:
        cls = item.get("classification") or {}
        if cls.get("id"):
            cpvs.append(f"{cls['id']} - {cls['description']}" if cls.get("description") else str(cls["id"]))
    addr = _first_address(release)
    location_text, region = notice_place(_delivery_addresses(release), _buyer_address(release))
    postcode = (addr.get("postalCode") or "").strip().upper()
    if not postcode:
        m = _POSTCODE.search(location_text)
        postcode = f"{m.group(1)} {m.group(2)}".upper() if m else ""

    value = (tender.get("value") or {}).get("amount")
    rel_id = release.get("id") or ""
    notice_uuid = rel_id.rsplit("-", 1)[0] if "-" in rel_id else rel_id
    url = detail_url({"ocid": ocid, "id": rel_id, "uuid": notice_uuid}) if detail_url else ""
    return {
        "source": source,
        "resource_id": ocid,
        "title": title,
        "description": (tender.get("description") or "").strip(),
        "contracting_authority": ((release.get("buyer") or {}).get("name") or "").strip(),
        "notice_type": notice_type,
        "status": status,
        "published_at": published,
        "deadline_at": deadline,
        "value": float(value) if isinstance(value, (int, float)) else None,
        "currency": (tender.get("value") or {}).get("currency") or "GBP",
        "cpv_codes": ", ".join(cpvs),
        "location_text": location_text,
        "region": region,
        "postcode": postcode,
        "detail_url": url,
        "raw": release,
        "source_label": label,
    }


_UPSERT_SQL = """
INSERT INTO tender_notices
    (source, resource_id, title, description, contracting_authority, notice_type, status, published_at, deadline_at, value, currency,
     cpv_codes, location_text, region, postcode, detail_url, raw, search_tsv, last_seen_at)
VALUES (%(source)s, %(resource_id)s, %(title)s, %(description)s, %(contracting_authority)s, %(notice_type)s, %(status)s, %(published_at)s,
        %(deadline_at)s, %(value)s, %(currency)s, %(cpv_codes)s, %(location_text)s, %(region)s, %(postcode)s, %(detail_url)s, %(raw)s,
        to_tsvector('english', %(title)s || ' ' || %(description)s || ' ' || %(contracting_authority)s || ' ' || %(cpv_codes)s), now())
ON CONFLICT (source, resource_id) DO UPDATE SET
    title = EXCLUDED.title, description = EXCLUDED.description, contracting_authority = EXCLUDED.contracting_authority,
    notice_type = EXCLUDED.notice_type, status = EXCLUDED.status, published_at = EXCLUDED.published_at,
    deadline_at = EXCLUDED.deadline_at, value = EXCLUDED.value, currency = EXCLUDED.currency, cpv_codes = EXCLUDED.cpv_codes,
    location_text = EXCLUDED.location_text, region = EXCLUDED.region, postcode = EXCLUDED.postcode, detail_url = EXCLUDED.detail_url,
    raw = EXCLUDED.raw, search_tsv = EXCLUDED.search_tsv, last_seen_at = now(),
    closed_at = CASE WHEN EXCLUDED.status = 'open' THEN NULL ELSE COALESCE(tender_notices.closed_at, now()) END
WHERE tender_notices.published_at IS NULL OR EXCLUDED.published_at IS NULL OR EXCLUDED.published_at >= tender_notices.published_at
RETURNING (xmax = 0) AS inserted
"""


def _finite(obj: Any) -> Any:
    """The release with every Infinity and NaN replaced by null: a feed can carry them (Find a Tender sends an unbounded
    "maximumParticipants" as Infinity) and Postgres refuses them in JSON."""
    if isinstance(obj, float) and (obj != obj or obj in (float("inf"), float("-inf"))):
        return None
    if isinstance(obj, dict):
        return {k: _finite(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_finite(v) for v in obj]
    return obj


def upsert_notices(cursor, notices: list[dict[str, Any]]) -> tuple[int, int]:
    """(rows seen, rows new). A notice already stored is refreshed, never duplicated."""
    new = 0
    for n in notices:
        row = {**n, "raw": json.dumps(_finite(n["raw"]), ensure_ascii=False, default=str, allow_nan=False)}
        cursor.execute(_UPSERT_SQL, row)
        got = cursor.fetchone()   # no row: an older release of a notice already stored with a newer one, so it changed nothing
        if got and got[0]:
            new += 1
    return len(notices), new


def close_expired(cursor, now: datetime | None = None) -> int:
    """Open notices whose deadline has passed are closed (the portal's own status is not updated when the deadline passes)."""
    cursor.execute("UPDATE tender_notices SET status = 'closed', closed_at = COALESCE(closed_at, now()) "
                   "WHERE status = 'open' AND deadline_at < %s", (now or datetime.now(timezone.utc),))
    return cursor.rowcount


def close_unseen(cursor, source: str, before: datetime) -> int:
    """After a COMPLETE scan of a source: its open notices that the scan no longer listed have been withdrawn or amended away."""
    cursor.execute("UPDATE tender_notices SET status = 'closed', closed_at = COALESCE(closed_at, now()) "
                   "WHERE source = %s AND status = 'open' AND last_seen_at < %s", (source, before))
    return cursor.rowcount


def _start_run(conn, source: str) -> int:
    cur = conn.cursor()
    cur.execute("INSERT INTO index_runs (source) VALUES (%s) RETURNING id", (source,))
    run_id = cur.fetchone()[0]
    conn.commit()
    return run_id


def _finish_run(conn, run_id: int, ok: bool, complete: bool, seen: int, new: int, error: str = "") -> None:
    cur = conn.cursor()
    cur.execute("UPDATE index_runs SET finished_at = now(), ok = %s, complete = %s, rows_seen = %s, rows_new = %s, error = %s WHERE id = %s",
                (ok, complete, seen, new, error[:500], run_id))
    conn.commit()


def _ingest(get_conn: Callable[[], Any], source: str, batches, to_notice, *, scan_is_full: bool = False) -> dict[str, Any]:
    """Write every batch of releases the feed yields; one run row says what happened, even when the feed fails part way."""
    conn = get_conn()
    started = datetime.now(timezone.utc)
    seen = new = 0
    state: dict[str, Any] = {}
    try:
        ensure_tables(conn.cursor())
        conn.commit()
        run_id = _start_run(conn, source)
        error = ""
        try:
            for releases in batches(state):
                notices = [n for n in (to_notice(r) for r in releases) if n]
                s, n = upsert_notices(conn.cursor(), notices)
                conn.commit()
                seen, new = seen + s, new + n
        except Exception as exc:  # noqa: BLE001
            conn.rollback()
            error = f"{type(exc).__name__}: {exc}"
        complete = bool(state.get("complete")) and not error
        cur = conn.cursor()
        close_expired(cur)
        if scan_is_full and complete:
            close_unseen(cur, source, started)
        conn.commit()
        _finish_run(conn, run_id, ok=not error, complete=complete, seen=seen, new=new, error=error or state.get("reason", ""))
        return {"source": source, "ok": not error, "complete": complete, "seen": seen, "new": new, "error": error or state.get("reason", "")}
    finally:
        conn.close()


def ingest_contracts_finder(get_conn: Callable[[], Any], days: int = 2, max_pages: int | None = None, until_days: int = 0,
                            stages: str | None = None) -> dict[str, Any]:
    """Every notice (tenders, updates, awards, planning) published in the last `days` days, written to tender_notices. A short window keeps the 30-minute
    job light. A backfill walks back in windows: `days` ago up to `until_days` ago, with stages="tender" to keep the awards (which
    contract_awards already holds) out of it."""
    from etenders_scraper.sources import contracts_finder as cf

    def batches(state):
        session = cf._new_session()
        window = (datetime.utcnow() - timedelta(days=days), datetime.utcnow() - timedelta(days=until_days))
        for i, releases in enumerate(cf._iter_release_pages(session, state, window, stages=stages)):
            yield releases
            if max_pages and i + 1 >= max_pages:
                state["reason"] = f"stopped after {max_pages} pages as asked"
                return

    def to_notice(release):
        return normalise_release(release, "contracts_finder", "Contracts Finder",
                                 lambda r: f"https://www.contractsfinder.service.gov.uk/Notice/{r['uuid']}")

    return _ingest(get_conn, "contracts_finder", batches, to_notice, scan_is_full=False)


FAT_API = "https://www.find-tender.service.gov.uk/api/1.0/ocdsReleasePackages"


def fat_notice_url(release_id: str, ocid: str) -> str:
    """The public page of a Find a Tender release: its id is the notice number ("115369-2026"); without one, the procurement id."""
    nid = release_id if re.fullmatch(r"\d{6}-\d{4}", release_id or "") else ocid
    return tender_pack.notice_url(nid)  # /Notice/<procurement id> is "Page not found"


def ingest_find_tender(get_conn: Callable[[], Any], days: int = 2, max_pages: int | None = None) -> dict[str, Any]:
    """Find a Tender notices updated in the last `days` days, from its OCDS release-package API (no page scraping)."""
    from urllib.parse import parse_qs, urlparse
    from etenders_scraper.sources import find_tender as fat

    def batches(state):
        session = fat._make_session()
        # No "stages" filter: with stages=tender the feed returned 5 notices for a day in which it listed 66 tender and 23 tender-update
        # releases (and 342 awards), so the filter hid most of what the portal publishes.
        params: dict[str, Any] = {"limit": 100,
                                  "updatedFrom": (datetime.utcnow() - timedelta(days=days)).strftime("%Y-%m-%dT%H:%M:%S")}
        for page in range(500):
            resp = fat._request(session, "GET", FAT_API, params=params)
            if resp.status_code == 429:
                state["reason"] = f"rate-limited by Find a Tender after {page} pages"
                return
            fat._check_status(resp, "the OCDS feed")
            data = resp.json()
            releases = data.get("releases") or []
            if releases:
                yield releases
            elif page == 0:
                raise fat.FindTenderError("Find a Tender returned no notices: its API is not serving data right now")
            nxt = (data.get("links") or {}).get("next") or ""
            q = parse_qs(urlparse(nxt).query) if nxt else {}
            if not q.get("cursor"):
                state["complete"] = True
                return
            params = {k: v[0] for k, v in q.items()}
            if max_pages and page + 1 >= max_pages:
                state["reason"] = f"stopped after {max_pages} pages as asked"
                return
        state["reason"] = "hit the 500-page safety limit"

    def to_notice(release):
        return normalise_release(release, "find_tender", "Find a Tender (UK)", lambda r: fat_notice_url(r["id"], r["ocid"]))

    return _ingest(get_conn, "find_tender", batches, to_notice, scan_is_full=False)


_UK_DATE = re.compile(r"(\d{1,2})/(\d{1,2})/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?")


def _parse_uk_ts(value: Any) -> datetime | None:
    """A day-first date a scraped portal shows ("30/10/2026", "30/10/2026 12:00") as an aware datetime; ISO dates are accepted too."""
    text = str(value or "").strip()
    m = _UK_DATE.search(text)
    if m:
        d, mo, y, hh, mm = m.groups()
        try:
            return datetime(int(y), int(mo), int(d), int(hh or 0), int(mm or 0), tzinfo=timezone.utc)
        except ValueError:
            return None
    # Public Contracts Scotland shows its deadline as "24-Nov-26"; other portals use "24 Nov 2026" or "24-Nov-2026"
    m = re.match(r"(\d{1,2})[-\s]([A-Za-z]{3})[a-z]*[-\s,]+(\d{4}|\d{2})(?:\s+(\d{1,2}):(\d{2}))?", text)
    if m:
        d, mon, y, hh, mm = m.groups()
        try:
            return datetime(int(y) + (2000 if len(y) == 2 else 0), datetime.strptime(mon.title(), "%b").month, int(d), int(hh or 0), int(mm or 0), tzinfo=timezone.utc)
        except ValueError:
            return None
    return _parse_ts(text) if re.match(r"\d{4}-\d{2}-\d{2}", text) else None


def normalise_scraped_row(row: dict[str, Any], source: str, label: str, now: datetime | None = None) -> dict[str, Any] | None:
    """One row a scraped portal's result page gave, as an index row. The row itself is kept as `raw` in the shape a live search returns,
    so a search can hand it back unchanged."""
    rid = str(row.get("resource_id") or "").strip()
    title = str(row.get("title") or "").strip()
    if not rid or not title:
        return None
    now = now or datetime.now(timezone.utc)
    deadline = _parse_uk_ts(row.get("submission_deadline"))
    published = _parse_uk_ts(row.get("date_published"))
    kind = str(row.get("notice_type") or "").lower()
    if "award" in kind or "result" in kind or row.get("awarded_supplier") or _AWARD_TITLE.match(title):
        notice_type, status = "award", "awarded"
    elif "cancel" in kind or "withdrawn" in str(row.get("status") or "").lower():
        notice_type, status = "tender", "cancelled"
    elif "prior" in kind or "planning" in kind:
        notice_type, status = "planning", "planned"
    else:
        notice_type, status = classify(["tender"], "active", title, deadline, now)
    location = str(row.get("location") or "").strip()
    return {
        "source": source,
        "resource_id": rid,
        "title": title,
        "description": str(row.get("description") or "").strip(),
        "contracting_authority": str(row.get("contracting_authority") or "").strip(),
        "notice_type": notice_type,
        "status": status,
        "published_at": published,
        "deadline_at": deadline,
        "value": None,
        "currency": "GBP",
        "cpv_codes": str(row.get("cpv_codes") or ""),
        "location_text": location,
        "region": "",
        "postcode": "",
        "detail_url": str(row.get("detail_url") or ""),
        "raw": {**row, "source": source, "source_label": label},
        "source_label": label,
    }


def ingest_pcs(get_conn: Callable[[], Any], max_pages: int = 8, stop_at_known: bool = True, pause: float = 1.5) -> dict[str, Any]:
    """The newest Public Contracts Scotland notices, written to tender_notices. An ordinary run reads pages from the newest backwards and
    stops at the first page whose notices are all stored already, so it is a few requests; a backfill passes `stop_at_known=False` and a
    larger `max_pages`. Pages are read one at a time with a pause (see bravo_search.iter_newest_pcs_pages)."""
    from etenders_scraper.sources import bravo_search as bs
    from etenders_scraper.sources.registry import SOURCES

    cfg = SOURCES["pcs"]

    def batches(state):
        known_conn = get_conn()
        try:
            for rows in bs.iter_newest_pcs_pages(cfg["site_root"], "pcs", cfg["label"], max_pages=max_pages, pause=pause):
                ids = [str(r.get("resource_id")) for r in rows if r.get("resource_id")]
                if stop_at_known and ids:
                    cur = known_conn.cursor()
                    cur.execute("SELECT count(*) FROM tender_notices WHERE source = 'pcs' AND resource_id = ANY(%s)", (ids,))
                    if cur.fetchone()[0] >= len(ids):
                        state["reason"] = "reached notices already stored"
                        state["complete"] = True
                        return
                yield rows
            state["reason"] = f"read {max_pages} pages" if stop_at_known else "read every page asked for"
        finally:
            known_conn.close()

    return _ingest(get_conn, "pcs", batches, lambda row: normalise_scraped_row(row, "pcs", cfg["label"]), scan_is_full=False)


# The stored text search covers a notice's whole description, with word stems ("cleaning" finds "clean"). One passing
# mention deep in a long description is not what a notice is about (16 Dec, live: "cleaning" listed "Grass Cutting and
# Grounds Maintenance - Roade Village", whose 8,000-character description says once "ensure the area is clean").
# The opening of a description, where it says what the work is. Live retest 17 Dec, 7.2: at 1,200 characters a short
# description counted whole ("carrying out routine day to day cleaning" in a tennis court contract, "leaving the site
# clean" after a footpath). Deeper down one mention counts in a listed lot ("Lot 4: window cleaning").
_LEAD_CHARS = 200
_LOT_RX = re.compile(r"\blots?\s*\d+[a-z]?\b[^.\n]{0,60}$")
_SUFFIXES = ("ations", "ation", "ings", "ing", "ers", "er", "ies", "es", "ed", "s")


def _stem(word: str) -> str:
    for suffix in _SUFFIXES:
        if word.endswith(suffix) and len(word) - len(suffix) >= 4:
            return word[: -len(suffix)]
    return word


def is_about(row: dict[str, Any], terms: list[str]) -> bool:
    """True when a stored notice is about what was searched, not only mentioning it: for one of the comma terms, a word
    of it (or a form of it: "cleaners", "clean") is in the title, the buyer's name or the place, opens the description, appears in
    the description twice or more, or the notice is filed under that trade's CPV codes. A row that does not show the
    word at all is kept: the search matched text the row does not carry, so there is nothing to judge it by."""
    from etenders_scraper.sources.progressive_search import query_terms
    title = " ".join(str(row.get(k) or "") for k in ("title", "contracting_authority", "location", "location_text")).lower()
    desc = str(row.get("description") or "").lower()
    cpvs = str(row.get("cpv_codes") or row.get("cpv") or "")
    seen_any = False
    for term in terms or []:
        words = query_terms(term)
        if not words:
            return True
        prefixes = cpv_prefixes_for([term])
        if prefixes and re.search(r"(^|[^0-9])(" + "|".join(prefixes) + ")", cpvs):
            return True
        for word in words:
            stem = _stem(word)
            pattern = re.compile(r"\b" + re.escape(stem) + r"(?!ly\b)[a-z]*" + _not_other_sense(stem, words))
            in_desc = len(pattern.findall(desc))
            # a mention in another sense still shows the word is there, so the row is judged, not kept unseen
            seen_any = seen_any or bool(re.search(r"\b" + re.escape(stem), title + " " + desc))
            if pattern.search(title) or in_desc >= 2 or pattern.search(desc[:_LEAD_CHARS]):
                return True
            one = pattern.search(desc)
            if one and _LOT_RX.search(desc[max(0, one.start() - 80):one.start()]):
                return True
    return not seen_any


# A searched word used in another sense (live retest 16 Dec: a "cleaning" search listed an energy project in Cambodia for
# its "clean energy"). The word followed by one of these is not counted, unless that next word was searched too.
OTHER_SENSE = {
    "clean": ("energy", "air", "power", "growth", "heat", "heating", "hydrogen", "fuel", "fuels", "tech", "technology",
              "technologies", "transport", "vehicle", "vehicles", "electricity", "cooking", "water", "economy",
              "investment", "investments", "industry", "industries", "steel", "skies", "slate", "sheet", "break",
              "bill", "audit", "data"),
}


def _not_other_sense(stem: str, words: list[str]) -> str:
    """A regular expression tail ("cleanly" is already refused before it) that refuses the stem when it is followed by a word that gives it another sense."""
    nexts = [n for n in OTHER_SENSE.get(stem, ()) if n not in words]
    return r"(?!\s+(?:" + "|".join(nexts) + r")\b)" if nexts else ""


def _tsquery_for(terms: list[str]) -> tuple[str, list[str]]:
    """OR across the comma terms, AND across the words of one term."""
    return " OR ".join(["search_tsv @@ plainto_tsquery('english', %s)"] * len(terms)), list(terms)


def search_notices(cursor, terms: list[str], sources: list[str] | None = None, limit: int = 300) -> list[dict[str, Any]]:
    """Stored notices of the scraped portals that match the words searched, newest first, each as the row a live search returns plus
    `indexed_at`. OCDS-fed sources (Contracts Finder, Find a Tender) are not returned here: their live search is already fast."""
    terms = [t for t in (terms or []) if t and t.strip()]
    if not terms:
        return []
    where, params = _tsquery_for(terms)
    wanted = [s for s in (sources or SCRAPED_SOURCES) if s in SCRAPED_SOURCES]
    if not wanted:
        return []
    cursor.execute(
        f"SELECT raw, last_seen_at FROM tender_notices WHERE source = ANY(%s) AND ({where}) "
        f"ORDER BY published_at DESC NULLS LAST, last_seen_at DESC LIMIT %s",
        [wanted, *params, int(limit)])
    out = []
    for raw, seen_at in cursor.fetchall():
        row = raw if isinstance(raw, dict) else json.loads(raw)
        row["indexed_at"] = seen_at.isoformat() if seen_at else None
        row["from_saved"] = True  # read from the stored list, not live: the portal chip says from when (client feedback R1.2)
        if not is_about(row, terms):
            row["passing_mention"] = True  # listed with the weaker matches, not dropped (live retest of #152: Footpath, Tennis)
        out.append(row)
    return out


SCRAPED_SOURCES = ("pcs",)
OCDS_SOURCES = ("find_tender", "contracts_finder")


# Trade words and the CPV code groups notices for that work are filed under. A notice titled "Reactive repairs and
# maintenance" with CPV 45330000 is plumbing work even though the word is not in its title.
CPV_BY_TRADE = {
    "plumbing": ("4533", "4232", "5072"), "drainage": ("45232", "4524", "9040", "9041"), "heating": ("4533", "4224", "5072"),
    "electrical": ("4531", "5171", "3130"), "cleaning": ("9091", "9090"), "catering": ("5552", "5523", "1555"),
    "security": ("7971", "3571"), "roofing": ("4526", "4526"), "painting": ("4544",), "decorating": ("4544",),
    "landscaping": ("7731", "7731", "4511"), "flooring": ("4543",), "glazing": ("4544", "4542"), "joinery": ("4542",),
    "carpentry": ("4542",), "scaffolding": ("4526",), "demolition": ("4511",), "asbestos": ("4511", "9052"),
    "legionella": ("7931", "9051"), "lifts": ("4231", "5075"), "ventilation": ("4233", "4533"), "refurbishment": ("4545", "4521"),
    "construction": ("45",), "waste": ("90",), "recycling": ("9051", "9052"), "laundry": ("9831",), "printing": ("7981", "7982"),
    "signage": ("3412", "7981"), "fire": ("4531", "3511", "5111"),
}


def cpv_prefixes_for(terms: list[str]) -> list[str]:
    """CPV prefixes for the trade words in the search, allowing one wrong letter ("lumbing" -> plumbing)."""
    from etenders_scraper.sources.progressive_search import _one_edit_apart
    out: list[str] = []
    for term in terms or []:
        for w in re.findall(r"[a-z]+", term.lower()):
            for trade, prefixes in CPV_BY_TRADE.items():
                if w == trade or (len(w) >= 5 and _one_edit_apart(w, trade)):
                    out.extend(p for p in prefixes if p not in out)
    return out


# The places of a stored notice, read from its saved release: notices stored before 16 Dec kept only their first delivery
# address, so they are shown from the release itself rather than from location_text (no re-indexing needed).
_PLACE_COLS = ("jsonb_path_query_array(raw, '$.tender.items[*].deliveryAddresses[*]'), "
               "jsonb_path_query_array(raw, '$.tender.items[*].deliveryAddress'), "
               "jsonb_path_query_array(raw, '$.tender.lots[*].deliveryAddresses[*]'), "
               "COALESCE(jsonb_path_query_first(raw, '$.parties[*] ? (@.roles[*] == \"buyer\").address'), raw->'buyer'->'address')")


def _stored_place(location: str, items: Any = None, item_one: Any = None, lots: Any = None, buyer: Any = None) -> dict[str, str]:
    """{"location": ..., and the buyer's place when the notice covers the whole country} for a row read from the index.
    A row without the place columns (an older caller's query) keeps its stored location."""
    delivery = [a for a in (items or []) + (item_one or []) if isinstance(a, dict) and a] or [a for a in (lots or []) if isinstance(a, dict) and a]
    buyer = buyer if isinstance(buyer, dict) else None
    loc = location or ""
    if delivery or buyer:
        loc = notice_place(delivery, buyer or {})[0] or loc
    return {"location": loc, **buyer_place_fields(buyer, loc)}


def _stored_where(cursor, where: str, params: list, wanted: list[str], limit: int) -> list[dict[str, Any]]:
    cursor.execute(
        f"SELECT source, resource_id, title, description, contracting_authority, notice_type, status, published_at, deadline_at, value, currency, "
        f"cpv_codes, location_text, detail_url, last_seen_at, {_PLACE_COLS} FROM tender_notices WHERE source = ANY(%s) AND ({where}) "
        f"ORDER BY published_at DESC NULLS LAST, last_seen_at DESC LIMIT %s",
        [wanted, *params, int(limit)])
    labels = {"find_tender": "Find a Tender", "contracts_finder": "Contracts Finder", "pcs": "Public Contracts Scotland"}
    out = []
    for (src, rid, title, desc, authority, ntype, status, published, deadline, value, currency, cpvs, location, url, seen,
         *place) in cursor.fetchall():
        out.append({
            "source": src, "source_label": labels.get(src, src), "resource_id": rid, "title": title, "description": desc or "",
            "contracting_authority": authority or "", "notice_type": ntype or "", "cpv_codes": cpvs or "", **_stored_place(location, *place),
            "status": "Active" if status == "open" else ("Closed" if status in ("closed", "expired") else (status or "Active").title()),
            "date_published": published.strftime("%d/%m/%Y %H:%M:%S") if published else "",
            "submission_deadline": deadline.strftime("%d/%m/%Y %H:%M:%S") if deadline else "",
            "estimated_value_eur": f"{value:g} {currency or 'GBP'}" if value is not None else "",
            "value_vat": "excl" if value is not None else "",  # the OCDS "amount" is without VAT (re-test E1)
            "detail_url": url or "", "procedure": "", "procurement_type": "",
            "indexed_at": seen.isoformat() if seen else None, "from_saved": True,
        })
    return out


def cpv_notices(cursor, terms: list[str], sources: list[str] | None = None, limit: int = 150) -> list[dict[str, Any]]:
    """Open or recent stored notices filed under the CPV codes of the trade the search names, even when the trade word is not in
    their title or description. Each row says it was matched by CPV code."""
    prefixes = cpv_prefixes_for(terms)
    wanted = [s for s in (sources or OCDS_SOURCES + SCRAPED_SOURCES) if s in OCDS_SOURCES + SCRAPED_SOURCES]
    if not prefixes or not wanted:
        return []
    pattern = r"(^|[^0-9])(" + "|".join(prefixes) + ")"
    rows = _stored_where(cursor, "cpv_codes ~ %s", [pattern], wanted, limit)
    for r in rows:
        r["matched_by"] = "CPV code"
    return rows


def stored_rows(cursor, terms: list[str], sources: list[str], limit: int = 300) -> list[dict[str, Any]]:
    """Stored Find a Tender / Contracts Finder notices that match the words, as the rows their live search returns. Used only when the live
    portal could not answer (Find a Tender returns HTTP 429 under load), so a search shows saved notices instead of nothing."""
    terms = [t for t in (terms or []) if t and t.strip()]
    wanted = [src for src in (sources or []) if src in OCDS_SOURCES]
    if not terms or not wanted:
        return []
    where, params = _tsquery_for(terms)
    cursor.execute(
        f"SELECT source, resource_id, title, description, contracting_authority, notice_type, status, published_at, deadline_at, value, currency, "
        f"cpv_codes, location_text, detail_url, last_seen_at, raw->>'id', {_PLACE_COLS} FROM tender_notices WHERE source = ANY(%s) AND ({where}) "
        f"ORDER BY published_at DESC NULLS LAST, last_seen_at DESC LIMIT %s",
        [wanted, *params, int(limit)])
    labels = {"find_tender": "Find a Tender (UK)", "contracts_finder": "Contracts Finder (UK)"}
    out = []
    for (src, rid, title, desc, authority, ntype, status, published, deadline, value, currency, cpvs, location, url, seen,
         release_id, *place) in cursor.fetchall():
        if src == "find_tender" and re.fullmatch(r"\d{6}-\d{4}", release_id or ""):
            url = fat_notice_url(release_id, rid)  # saved addresses made before 5 Dec 2026 lost the year
        out.append({
            "source": src, "source_label": labels[src], "resource_id": rid, "title": title, "description": desc or "",
            "contracting_authority": authority or "", "notice_type": ntype or "", "cpv_codes": cpvs or "", **_stored_place(location, *place),
            "status": "Active" if status == "open" else ("Closed" if status in ("closed", "expired") else (status or "Active").title()),
            "date_published": published.strftime("%d/%m/%Y %H:%M:%S") if published else "",
            "submission_deadline": deadline.strftime("%d/%m/%Y %H:%M:%S") if deadline else "",
            "estimated_value_eur": f"{value:g} {currency or 'GBP'}" if value is not None else "",
            "value_vat": "excl" if value is not None else "",  # the OCDS "amount" is without VAT (re-test E1)
            "detail_url": url or "", "procedure": "", "procurement_type": "",
            "indexed_at": seen.isoformat() if seen else None, "from_saved": True,
        })
    for r in out:
        if not is_about(r, terms):
            r["passing_mention"] = True  # listed with the weaker matches, not dropped (live retest of #152)
    return out


def freshness(cursor) -> dict[str, dict[str, Any]]:
    """Per scraped source: when its index last finished a run, and whether that run succeeded (for the freshness line)."""
    cursor.execute("SELECT DISTINCT ON (source) source, finished_at, ok FROM index_runs WHERE source = ANY(%s) "
                   "ORDER BY source, started_at DESC", (list(SCRAPED_SOURCES),))
    return {s: {"finished_at": f.isoformat() if f else None, "ok": bool(ok)} for s, f, ok in cursor.fetchall()}


# What one scheduled refresh of each list does. Each runs in its own process (tender_app/index_job.py): inside the web process
# the reading of the portal's pages held up every request.
REFRESHES: dict[str, Callable[[Callable[[], Any]], Any]] = {
    "PCS": lambda get_conn: ingest_pcs(get_conn),
    "ContractsFinder": lambda get_conn: ingest_contracts_finder(get_conn, days=2, max_pages=10),
    "FindTender": lambda get_conn: ingest_find_tender(get_conn, days=2, max_pages=10),
}


def start_scheduler(get_conn: Callable[[], Any], every_s: float = 2 * 3600, first_delay_s: float = 300) -> None:
    """Keep the Public Contracts Scotland index fresh: an incremental run every `every_s` seconds. A failed run is logged and tried again
    next time; it never stops the loop. `INDEX_PCS_ENABLED=0` switches it off."""
    import os
    import threading

    from .index_job import run_in_child

    def refresh(label: str) -> Any:
        try:
            return run_in_child(label)
        except OSError as exc:  # no second process on this machine: the old way
            print(f"[Index] {label} runs inside the app: {exc}", flush=True)
            return REFRESHES[label](get_conn)

    def keep_fresh(label: str, delay_s: float, interval_s: float | None = None) -> None:
        def loop() -> None:
            time.sleep(delay_s)
            while True:
                try:
                    print(f"[Index] {label}:", refresh(label), flush=True)
                except Exception as exc:  # noqa: BLE001
                    print(f"[Index] {label} run failed: {type(exc).__name__}: {exc}", flush=True)
                time.sleep(interval_s or every_s)

        threading.Thread(target=loop, daemon=True, name=f"{label}Index").start()

    if os.environ.get("INDEX_PCS_ENABLED", "1") != "0":
        keep_fresh("PCS", first_delay_s)
    # Contracts Finder and Find a Tender notices are kept for their buyer contact points (Buyer intelligence). Search still reads those
    # two portals live. `INDEX_OCDS_ENABLED=0` switches these two off; they start a few minutes apart from PCS and each other.
    if os.environ.get("INDEX_OCDS_ENABLED", "1") != "0":
        keep_fresh("ContractsFinder", first_delay_s + 600)
        # Search answers from this copy first (Re-test 6 TN4/T3), so it is refreshed every 30 minutes; a failed run backs off to the next one.
        keep_fresh("FindTender", first_delay_s + 1200,
                   float(os.environ.get("INDEX_FIND_TENDER_EVERY_S", "1800")))


def index_status(cursor) -> list[dict[str, Any]]:
    """The latest run of each source, for an admin to see a portal that has stopped updating."""
    cursor.execute("""SELECT DISTINCT ON (source) source, started_at, finished_at, ok, complete, rows_seen, rows_new, error
                      FROM index_runs ORDER BY source, started_at DESC""")
    cols = [c[0] for c in cursor.description]
    return [dict(zip(cols, r)) for r in cursor.fetchall()]
