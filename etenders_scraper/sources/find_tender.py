"""Scraper for Find a Tender (find-tender.service.gov.uk).

Strategy
--------
The OCDS API at /api/1.0/ocdsReleasePackages only supports filtering by
date-range and stage — it does NOT support free-text keyword search.  The
website's search form DOES perform full-text keyword search (titles,
descriptions, identifiers, organisation names).  We therefore:

  1.  POST to https://www.find-tender.service.gov.uk/Search/Results with the
      `keywords` field and parse the HTML result rows with BeautifulSoup.
  2.  Keep the OCDS API only for fetching a single notice's full detail.

How the search form behaves (checked against the live site, October 2026)
-------------------------------------------------------------------------
  * GET /Search/Results returns the form with a `form_token`. The token is SINGLE USE: a second POST
    with the same token is answered with HTTP 200 and a "Something went wrong" page that holds no
    notices. An earlier version cached one token for 30 minutes and reused it for every search and
    every results page, so every search after the first came back as a clean, silent zero (and a
    search's own page 2 failed the same way). Each search now gets its own session and its own token.
  * The server keeps the search in the session, so further pages are plain GETs of
    /Search/Results?page=N, the links the site itself uses, not repeat POSTs.
  * A genuine zero is the title "Search results" with "We've found 0 notices". The error page is
    titled "Something went wrong". Only the first is an empty result: the second, and any page this
    module cannot read, raises FindTenderError so a search can say the portal failed instead of
    presenting nothing as if it were an answer.
  * The site answers a burst of requests with HTTP 429, so every request goes through one
    process-wide throttle and honours Retry-After.
"""
from __future__ import annotations

import math
import re
import threading
import time
from datetime import datetime
from typing import Any, Callable

import requests
from bs4 import BeautifulSoup
from dateutil import parser as date_parser
from ..client import SSLAdapter

_BASE = "https://www.find-tender.service.gov.uk"
_SEARCH_URL = f"{_BASE}/Search/Results"
_OCDS_BASE = f"{_BASE}/api/1.0/ocdsReleasePackages"
_PAGE_SIZE = 20  # notices on one results page

_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/124.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-GB,en;q=0.9",
    "Referer": _BASE,
}


class FindTenderError(RuntimeError):
    """Find a Tender could not be searched (rate limit, error page, unreadable page, no answer).

    Raised instead of returning an empty list, so a failed search is never mistaken for "no results"."""


# ---------------------------------------------------------------------------
# Politeness: one request at a time slot, process-wide
# ---------------------------------------------------------------------------

_MIN_GAP_SEC = 1.0
# Every HTTP 429 widens the gap (x2, x3 ... up to x5 of _MIN_GAP_SEC) and each good response narrows it again,
# so a busy day slows the crawl down instead of hammering a site that has already said "too fast".
_MAX_BOOST = 4.0
_boost = 0.0
_sleep = time.sleep  # tests replace this so they do not wait
_throttle_lock = threading.Lock()
_next_slot = 0.0
_last_429 = float("-inf")  # when the site last said "too many requests" (time.monotonic)


def recently_rate_limited(window: float = 120.0) -> bool:
    """True when Find a Tender answered HTTP 429 to this server within the last `window` seconds, so a search
    that ran out of time can say why instead of only "did not respond"."""
    return time.monotonic() - _last_429 <= window


# Live test 14 Dec: a details panel took 24 s. Every request from this server waits its turn in one queue spaced a second
# or more apart, so a notice someone is looking at waited behind a search's page crawl and background title lookups. A
# request made while someone waits (interactive()) skips that queue, keeping only its own 1 s spacing and a short pause
# after a recent 429, and gives up sooner (one retry, 10 s timeout) so the page falls back to the row it already has.
_interactive = threading.local()
_priority_next = 0.0
_PRIORITY_GAP_SEC = 1.0
_INTERACTIVE_TIMEOUT = 10
_INTERACTIVE_RETRIES = 1
_INTERACTIVE_429_WAIT = 4.0


class interactive:
    """with interactive(): ... -- Find a Tender requests in this thread are for someone waiting on a page."""

    def __enter__(self):
        self._before = getattr(_interactive, "on", False)
        _interactive.on = True
        return self

    def __exit__(self, *exc):
        _interactive.on = self._before
        return False


def _is_interactive() -> bool:
    return bool(getattr(_interactive, "on", False))


def _priority_wait() -> float:
    """The wait for a request someone is waiting on: its own 1 s spacing, plus up to 2 s just after a 429."""
    global _priority_next
    with _throttle_lock:
        now = time.monotonic()
        wait = max(0.0, _priority_next - now)
        if now - _last_429 < 5.0:
            wait = max(wait, 2.0)
        _priority_next = now + wait + _PRIORITY_GAP_SEC
    return wait


def _throttle() -> None:
    """Space requests at least _MIN_GAP_SEC apart across every thread (without sleeping under the lock)."""
    global _next_slot
    if _is_interactive():
        wait = _priority_wait()
        if wait > 0:
            _sleep(wait)
        return
    with _throttle_lock:
        now = time.monotonic()
        wait = max(0.0, _next_slot - now)
        _next_slot = max(now, _next_slot) + _MIN_GAP_SEC * (1.0 + _boost)
    if wait > 0:
        _sleep(wait)


def _retry_after(resp: requests.Response) -> float:
    raw = resp.headers.get("Retry-After") or resp.headers.get("retry-after")
    try:
        return max(0.0, float(raw))
    except (TypeError, ValueError):
        return 0.0


def _make_session() -> requests.Session:
    s = requests.Session()
    s.mount("https://", SSLAdapter())
    s.headers.update(_HEADERS)
    return s


def _note_response(status: int) -> None:
    global _boost, _last_429
    with _throttle_lock:
        if status == 429:
            _last_429 = time.monotonic()
        _boost = min(_MAX_BOOST, _boost + 1.0) if status == 429 else max(0.0, _boost - 0.25)


def _request(session: requests.Session, method: str, url: str, *, retries: int = 4, timeout: int = 20, **kwargs: Any) -> requests.Response:
    """One throttled request; 429/503 and network errors are retried a few times, waiting out Retry-After."""
    last: requests.Response | None = None
    quick = _is_interactive()
    if quick:
        retries, timeout = min(retries, _INTERACTIVE_RETRIES), min(timeout, _INTERACTIVE_TIMEOUT)
    for attempt in range(retries + 1):
        _throttle()
        try:
            resp = session.request(method, url, timeout=timeout, **kwargs)
        except requests.RequestException as exc:
            if attempt < retries:
                _sleep(1.5 * (attempt + 1))
                continue
            raise FindTenderError(f"Find a Tender did not answer ({type(exc).__name__})") from exc
        _note_response(resp.status_code)
        if resp.status_code in (429, 503) and attempt < retries:
            last = resp
            _sleep(min(_INTERACTIVE_429_WAIT if quick else 30.0, _retry_after(resp) or 3.0 * (attempt + 1)))
            continue
        return resp
    assert last is not None
    return last


def _check_status(resp: requests.Response, what: str) -> None:
    if resp.status_code == 429:
        raise FindTenderError("Find a Tender is rate-limiting requests (HTTP 429). Try again in a minute.")
    if resp.status_code >= 400:
        raise FindTenderError(f"Find a Tender returned HTTP {resp.status_code} for {what}")


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _fmt(iso_str: str) -> str:
    """Convert ISO-8601 to dd/mm/yyyy HH:MM:SS."""
    if not iso_str:
        return ""
    try:
        dt = date_parser.isoparse(iso_str)
        return dt.strftime("%d/%m/%Y %H:%M:%S")
    except Exception:
        return iso_str


def _clean(text: str | None) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


_FAT_DATE_FORMATS = ("%d %B %Y, %I:%M%p", "%d %B %Y %I:%M%p", "%d %B %Y")


def _fat_datetime(text: str) -> str:
    """"3 January 2023, 3:29pm" -> "03/01/2023 15:29:00" (the format the other portals use); unreadable text is kept."""
    text = _clean(text)
    for fmt in _FAT_DATE_FORMATS:
        try:
            return datetime.strptime(text, fmt).strftime("%d/%m/%Y %H:%M:%S")
        except ValueError:
            continue
    return text


_MONEY = re.compile(r"£\s*([\d,]+(?:\.\d+)?)")
_VALUE_LABELS = (
    "Total value excluding VAT",
    "Total value including VAT",
    "Contract value excluding VAT",
    "Contract values excluding VAT",
    "Lot values including VAT",
)


def _best_value(entries: dict[str, str]) -> str:
    """One figure for the value column: the largest amount (a framework's range reads as its ceiling)."""
    return _best_value_vat(entries)[0]


def _best_value_vat(entries: dict[str, str]) -> tuple[str, str]:
    """The figure and whether it includes VAT ("excl" / "incl"). An amount without VAT is preferred: it is the one the
    notice page and the detail panel show (client re-test E1: £213,600 in the list, £178,000 once opened)."""
    for label in _VALUE_LABELS:
        amounts = [float(m.replace(",", "")) for m in _MONEY.findall(entries.get(label, ""))]
        if amounts:
            return f"£{max(amounts):,.0f}", ("incl" if "including VAT" in label else "excl")
    return "", ""


def _status_for(notice_type: str) -> str:
    low = notice_type.lower()
    # A corrigendum / change notice amends an earlier notice; it is not a new opportunity.
    if "corrigend" in low or "change notice" in low or "contract change" in low or "modification" in low:
        return "Corrigendum"
    if "award" in low or "contract details" in low or "termination" in low:
        return "Awarded"
    return "Active"


def _row(notice_id: str, title: str, source_id: str, source_label: str, **fields: str) -> dict[str, Any]:
    return {
        "title": title,
        "resource_id": notice_id,
        "ocid": "",
        "contracting_authority": fields.get("authority", ""),
        "supplier_name": fields.get("suppliers", ""),
        "awarded_supplier": fields.get("suppliers", ""),
        "description": fields.get("description", ""),
        "estimated_value_eur": fields.get("value", ""),
        "submission_deadline": fields.get("deadline", ""),
        "procedure": "",
        "procurement_type": "",
        "date_published": fields.get("published", ""),
        "detail_url": f"{_BASE}/Notice/{notice_id}",
        "status": fields.get("status") or "Active",
        "source": source_id,
        "source_label": source_label,
        "cpv_codes": "",
        "location": fields.get("location", ""),
        "notice_type": fields.get("notice_type", ""),
        "contract_duration_in_months_or_years_including_any_options_and_renewals": "",
        "contract_awarded_in_lots": "",
        "value_vat": fields.get("value_vat", ""),
    }


def _rows_from_blocks(soup: BeautifulSoup, source_id: str, source_label: str) -> list[dict[str, Any]]:
    """The current results markup: one div.search-result per notice."""
    rows: list[dict[str, Any]] = []
    for block in soup.select("div.search-result"):
        link = block.select_one(".search-result-header a[href]") or block.find("a", href=re.compile(r"/Notice/"))
        m = re.search(r"/Notice/(\d{6}-\d{4})", link.get("href", "")) if link else None
        if not link or not m:
            continue
        sub = block.select_one(".search-result-sub-header")
        desc = block.select_one("div[id$='-description']") or block.select_one("div.wrap-text:not(.search-result-sub-header)")
        entries: dict[str, str] = {}
        for entry in block.select("dl .search-result-entry"):
            dt, dd = entry.find("dt"), entry.find("dd")
            if dt and dd:
                entries[_clean(dt.get_text(" "))] = _clean(dd.get_text(" "))
        notice_type = entries.get("Notice type", "")
        location = entries.get("Contract location") or entries.get("Contract locations") or ""
        deadline = entries.get("Submission deadline") or entries.get("Engagement deadline") or ""
        rows.append(
            _row(
                m.group(1),
                _clean(link.get_text()),
                source_id,
                source_label,
                authority=_clean(sub.get_text(" ")) if sub else "",
                description=_clean(desc.get_text(" ")) if desc else "",
                value=_best_value(entries),
                value_vat=_best_value_vat(entries)[1],
                deadline=_fat_datetime(deadline) if deadline else "",
                published=_fat_datetime(entries["Publication date"]) if entries.get("Publication date") else "",
                suppliers=entries.get("Suppliers", "")[:300],
                location=location[:600],
                notice_type=notice_type,
                status=_status_for(notice_type),
            )
        )
    return rows


def _rows_from_anchors(soup: BeautifulSoup, source_id: str, source_label: str) -> list[dict[str, Any]]:
    """Fallback for an unfamiliar layout: take what can be read around each notice link."""
    rows: list[dict[str, Any]] = []
    for a in soup.find_all("a", href=re.compile(r"/Notice/\d{6}-\d{4}")):
        m = re.search(r"/Notice/(\d{6}-\d{4})", a.get("href", ""))
        if not m:
            continue
        container = a
        for _ in range(8):
            container = container.parent
            if container is None:
                break
            cls = " ".join(container.get("class", []))
            if any(k in cls for k in ("search-result", "notice-item", "govuk-summary", "result")):
                break
        authority = ""
        if container is not None:
            sub = container.select_one(".search-result-sub-header")
            if sub:
                authority = _clean(sub.get_text(" "))
        rows.append(_row(m.group(1), _clean(a.get_text(" ")), source_id, source_label, authority=authority))
    return rows


def _parse_page(html: str, source_id: str, source_label: str) -> tuple[str, int | None, str, list[dict[str, Any]]]:
    """(kind, notices found, page title, rows) where kind is results | empty | error | unknown."""
    soup = BeautifulSoup(html, "html.parser")
    title = _clean(soup.title.get_text(" ")) if soup.title else ""
    if "something went wrong" in title.lower():
        return "error", None, title, []
    found = re.search(r"We.ve found ([\d,]+) notices?", soup.get_text(" ", strip=True))
    total = int(found.group(1).replace(",", "")) if found else None
    rows = _rows_from_blocks(soup, source_id, source_label) or _rows_from_anchors(soup, source_id, source_label)
    seen: set[str] = set()
    rows = [r for r in rows if r["resource_id"] not in seen and not seen.add(r["resource_id"])]
    if rows:
        return "results", total, title, rows
    if total == 0:
        return "empty", 0, title, []
    return "unknown", total, title, []


def _parse_results_page(html: str, source_id: str, source_label: str) -> list[dict[str, Any]]:
    """Rows of one results page (kept for callers that only want the rows)."""
    return _parse_page(html, source_id, source_label)[3]


# ---------------------------------------------------------------------------
# Public search functions
# ---------------------------------------------------------------------------

def _fetch_form_token(session: requests.Session) -> str:
    resp = _request(session, "GET", _SEARCH_URL, retries=2, timeout=15)
    _check_status(resp, "its search page")
    soup = BeautifulSoup(resp.text, "html.parser")
    el = soup.find("input", attrs={"name": "form_token"})
    token = (el.get("value") or "") if el else ""
    if not token:
        title = _clean(soup.title.get_text(" ")) if soup.title else "no title"
        raise FindTenderError(f"Find a Tender's search page did not include its search token (page title: {title!r})")
    return token


def _search_form(token: str, keyword: str) -> dict[str, Any]:
    form: dict[str, Any] = {
        "form_token": token,
        "keywords": keyword,
        "adv_search": "Update results",
        # include all stages so we don't miss anything
        "stage[1]": "1",  # Planning
        "stage[2]": "1",  # Tender
        "stage[4]": "1",  # Pipeline
        "stage[5]": "1",  # Award
        "stage[3]": "1",  # Contract
        "stage[6]": "1",  # Termination
        "payments_compliance": "1",
    }
    for i in range(1, 45):
        form[f"form_type[{i}]"] = "1"
    return form


# Find a Tender reads "heat pump" as either word (8,153 notices, so the Kent school's heat pump project was far past the
# pages read) and the quoted phrase as written (402, and it is among them). The either-word search is used when the
# phrase finds too little to be the whole answer.
_PHRASE_MIN_TOTAL = 20


def _phrase_forms(keyword: str) -> list[str]:
    words = keyword.strip()
    if '"' in words or not 2 <= len(words.split()) <= 4:
        return [keyword]
    return [f'"{words}"', keyword]


def _open_search(keyword: str, source_id: str, source_label: str) -> tuple[requests.Session, str, int | None, str, list[dict[str, Any]]]:
    """Start a search in a fresh session. An error page means that session's search did not start, so
    one more attempt is made from scratch; a second error page is raised, never returned as no results."""
    forms = _phrase_forms(keyword)
    for index, form in enumerate(forms):
        for _attempt in range(2):
            session = _make_session()
            token = _fetch_form_token(session)
            resp = _request(session, "POST", _SEARCH_URL, retries=3, timeout=25, data=_search_form(token, form))
            _check_status(resp, "the search")
            kind, total, title, rows = _parse_page(resp.text, source_id, source_label)
            if kind != "error":
                break
        else:
            raise FindTenderError('Find a Tender answered the search with its "Something went wrong" page twice in a row')
        too_few = kind == "empty" or (total is not None and total < _PHRASE_MIN_TOTAL)
        if index + 1 == len(forms) or not too_few:
            return session, kind, total, title, rows


# ---------------------------------------------------------------------------
# Carrying a preview on into the full list
# ---------------------------------------------------------------------------
# A search shows page 1 first and then reads the whole list. Starting the full read from scratch asked the site for the
# token, the search and page 1 a second time, per phrase; every request waits its turn in the throttle above, so those
# repeats were a large part of why a five-phrase search ran out of time. The preview leaves its session here instead.
_RESUME_TTL_SEC = 120.0
_RESUME_MAX = 200
_resume: dict[tuple[str, str], tuple[float, requests.Session, int | None, list[dict[str, Any]]]] = {}
_resume_lock = threading.Lock()


def _keep_for_full_list(keyword: str, source_id: str, session: requests.Session, total: int | None,
                        rows: list[dict[str, Any]]) -> None:
    now = time.monotonic()
    with _resume_lock:
        for key in [k for k, v in _resume.items() if now - v[0] > _RESUME_TTL_SEC]:
            _resume.pop(key, None)
        if len(_resume) >= _RESUME_MAX:
            _resume.clear()
        _resume[(keyword.strip().lower(), source_id)] = (now, session, total, [dict(r) for r in rows])


def _take_preview(keyword: str, source_id: str) -> tuple[requests.Session, int | None, list[dict[str, Any]]] | None:
    """The preview of this search made moments ago, handed to one caller only (a session is not shared between threads)."""
    with _resume_lock:
        hit = _resume.pop((keyword.strip().lower(), source_id), None)
    if not hit or time.monotonic() - hit[0] > _RESUME_TTL_SEC:
        return None
    return hit[1], hit[2], hit[3]


def search_find_tender(
    *,
    keyword: str,
    source_id: str,
    source_label: str,
    max_results: int | None = None,
    max_pages: int = 6,
    info: dict[str, Any] | None = None,
    should_stop: Callable[[], bool] | None = None,
) -> list[dict[str, Any]]:
    """Search Find a Tender by keyword via the website's full-text search.

    `should_stop` is asked before each further page: a search nobody is waiting for any more (stopped, or replaced
    by a retry) must not keep taking request slots from the ones that are.

    Returns [] only when the portal answered "0 notices". Anything else that goes wrong before the first
    page is in hand raises FindTenderError. If a later page fails the rows already read are returned and
    `info["note"]` says what was missed. `info` also receives `total` (notices the portal reports)."""
    info = info if info is not None else {}
    resumed = _take_preview(keyword, source_id) if max_results is None else None
    if resumed:
        session, total, rows = resumed
        info["total"] = total
        if not rows:
            return []
    else:
        session, kind, total, title, rows = _open_search(keyword, source_id, source_label)
        info["total"] = total
        if kind == "empty":
            if max_results:
                _keep_for_full_list(keyword, source_id, session, 0, [])
            return []
        if kind != "results":
            raise FindTenderError(f"Find a Tender returned a page this app could not read (page title: {title!r})")

    all_rows = list(rows)
    page = 1
    pages_available = math.ceil(total / _PAGE_SIZE) if total else None
    while page < max_pages and not (max_results and len(all_rows) >= max_results):
        if pages_available is not None and page >= pages_available:
            break
        if should_stop and should_stop():
            info["note"] = "the search was stopped"
            info["stopped"] = True  # by the caller (the time limit, or nobody waiting): registry words it for the reader
            break
        page += 1
        try:
            resp = _request(session, "GET", _SEARCH_URL, retries=4, timeout=20, params={"page": page})
            _check_status(resp, f"results page {page}")
        except FindTenderError as exc:
            info["note"] = f"results page {page} failed: {exc}"
            break
        page_kind, _total, _title, page_rows = _parse_page(resp.text, source_id, source_label)
        if page_kind != "results":
            if resumed:  # the site has forgotten the preview's search: start again from the beginning, once
                resumed = None
                session, kind, total, title, rows = _open_search(keyword, source_id, source_label)
                if kind == "results":
                    all_rows, page = list(rows), 1
                    continue
            info["note"] = f"results page {page} could not be read"
            break
        known = {r["resource_id"] for r in all_rows}
        all_rows.extend(r for r in page_rows if r["resource_id"] not in known)

    if max_results:
        # only a preview that stopped at the end of page 1 can be carried on from page 2
        if page == 1 and len(all_rows) <= max_results:
            _keep_for_full_list(keyword, source_id, session, total, all_rows)
        all_rows = all_rows[:max_results]
    return all_rows


def search_find_tender_first_page(
    *,
    keyword: str,
    source_id: str,
    source_label: str,
    info: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Fetch first page results for fast initial dashboard preview."""
    return search_find_tender(
        keyword=keyword,
        source_id=source_id,
        source_label=source_label,
        max_results=20,
        max_pages=2,
        info=info,
    )


# ---------------------------------------------------------------------------
# Buyer addresses of notices that say the work can be anywhere
# ---------------------------------------------------------------------------
_BUYER_PLACES: dict[str, dict[str, str]] = {}
_BUYER_PLACES_MAX = 5000
_BUYER_FIELDS = (("buyer_locality", "locality"), ("buyer_postcode", "postalCode"), ("buyer_region_code", "region"))


def _still_open(row: dict[str, Any]) -> bool:
    try:
        return datetime.strptime(str(row.get("submission_deadline") or "")[:10], "%d/%m/%Y").date() >= datetime.now().date()
    except ValueError:
        return False


def _read_buyer_address(session: requests.Session, rid: str) -> dict[str, str] | None:
    try:
        _throttle()
        resp = session.get(f"{_OCDS_BASE}/{rid}", timeout=5, headers={"Accept": "application/json"})
        resp.raise_for_status()
        for party in resp.json()["releases"][0].get("parties", []):
            if "buyer" in (party.get("roles") or []):
                address = party.get("address") or {}
                return {field: str(address.get(key) or "") for field, key in _BUYER_FIELDS}
        return {}
    except Exception:  # noqa: BLE001 - placing the notice is a refinement; asked again next time
        return None


def attach_buyer_places(rows: list[dict[str, Any]], *, max_lookups: int = 20, budget_sec: float = 6.0) -> int:
    """Set buyer_locality / buyer_postcode / buyer_region_code on open notices whose location covers the whole country
    (Sir Roger Manwood's School lists every UK region; only its address says Kent), or that state no location at all
    ("Location not specified": Green Park school's address is County Hall, Maidstone; TF-R1). Returns how many pages were read."""
    from tender_app.county_match import is_nationwide, place_unstated

    started = time.monotonic()
    session = None
    read = 0
    for row in rows:
        rid = str(row.get("resource_id") or "")
        loc = row.get("location")
        if not re.fullmatch(r"\d{6}-\d{4}", rid) or not (is_nationwide(loc) or place_unstated(loc)) or not _still_open(row):
            continue
        found = _BUYER_PLACES.get(rid)
        if found is None:
            if read >= max_lookups or time.monotonic() - started >= budget_sec or recently_rate_limited():
                continue
            session = session or _make_session()
            read += 1
            found = _read_buyer_address(session, rid)
            if found is None:
                continue
            if len(_BUYER_PLACES) >= _BUYER_PLACES_MAX:
                _BUYER_PLACES.clear()
            _BUYER_PLACES[rid] = found
        row.update({k: v for k, v in found.items() if v})
    return read


# ---------------------------------------------------------------------------
# Detail fetch (still uses OCDS API — it works well for single notices)
# ---------------------------------------------------------------------------

def fetch_find_tender_details(resource_id: str) -> dict[str, Any] | None:
    """Fetch full notice detail via the OCDS API: by notice number, or the whole procurement's record for an OCID."""
    from tender_app import tender_pack

    session = _make_session()
    session.headers["Accept"] = "application/json, */*"

    url = f"{_OCDS_BASE}/{resource_id}"
    try:
        if tender_pack.is_ocid(resource_id):
            release = tender_pack.fetch_record(resource_id, session)
        else:
            # retried when Find a Tender is busy: one 429 used to replace the real title with "Find a Tender Notice #..."
            resp = _request(session, "GET", url, retries=3, timeout=20)
            resp.raise_for_status()
            releases = resp.json().get("releases", [])
            release = releases[0] if releases else None
        if not release:
            return None
        tender = release.get("tender", {})

        parties = release.get("parties", [])
        contact_name = ""
        contact_email = ""
        contact_phone = ""
        buyer_party = None
        for party in parties:
            roles = party.get("roles", [])
            if "buyer" in roles or "procuringEntity" in roles:
                buyer_party = party
                break
        if not buyer_party and parties:
            for party in parties:
                if party.get("contactPoint"):
                    buyer_party = party
                    break
        if buyer_party:
            cp = buyer_party.get("contactPoint", {})
            contact_name = cp.get("name") or buyer_party.get("name") or ""
            contact_email = cp.get("email", "")
            contact_phone = cp.get("telephone", "")

        cpv_list: list[str] = []
        for item in tender.get("items", []):
            classification = item.get("classification", {})
            cpv_id = classification.get("id")
            cpv_desc = classification.get("description")
            if cpv_id:
                cpv_list.append(f"{cpv_id} - {cpv_desc}" if cpv_desc else cpv_id)

        val_amount = tender.get("value", {}).get("amount")
        val_curr = tender.get("value", {}).get("currency", "GBP")
        val_str = f"{val_amount} {val_curr}" if val_amount is not None else ""
        # OCDS: "amount" is without VAT, "amountGross" with it (E1: say which one is shown)
        val_gross = tender.get("value", {}).get("amountGross")

        duration_val = tender.get("contractPeriod", {}).get("durationInDays")
        duration_str = f"{duration_val} days" if duration_val is not None else ""

        def _fmt_iso(s: str) -> str:
            if not s:
                return ""
            try:
                return date_parser.isoparse(s).strftime("%d/%m/%Y %H:%M:%S")
            except Exception:
                return s

        return {
            "resource_id": resource_id,
            "title": tender.get("title", ""),
            "description": tender.get("description", ""),
            "estimated_value_eur": val_str,
            "value_vat": "excl" if val_amount is not None else "",
            "value_incl_vat": f"{val_gross} {val_curr}" if val_gross is not None else "",
            "cpv_codes": ", ".join(cpv_list),
            "procedure": tender.get("procurementMethodDetails", tender.get("procurementMethod", "")),
            "procurement_type": tender.get("mainProcurementCategory", ""),
            "submission_deadline": _fmt_iso(tender.get("tenderPeriod", {}).get("endDate", "")),
            "contract_duration_in_months_or_years_including_any_options_and_renewals": duration_str,
            "end_of_clarification_period": _fmt_iso((tender.get("enquiryPeriod") or {}).get("endDate", "")),
            "allow_suppliers_to_make_an_online_expression_of_interest": "",
            # Find a Tender's OCDS carries one lot even for a tender that is not divided into lots, so a
            # single entry is not evidence of lots (fix plan B3).
            "contract_awarded_in_lots": "Yes" if len(tender.get("lots") or []) > 1 else "No",
            "eu_funding": "",
            "date_of_publication_invitation": _fmt_iso(release.get("date", "")),
            "ted_links_for_published_notices": "",
            "detail_url": tender_pack.notice_url(resource_id),
            "contact_name": contact_name,
            "contact_email": contact_email,
            "contact_phone": contact_phone,
        }
    except Exception:
        return None


# ---------------------------------------------------------------------------
# Corrigenda: which earlier notice does this one correct?
# ---------------------------------------------------------------------------
# A corrigendum (F14) is filed as its own notice. Its page names the notice it changes under
# "VI.6) Original notice reference", as a link to /Notice/<id>. The search results page does not carry that,
# so the notice page is read once per corrigendum and the answer is remembered for the life of the process.

_NOTICE_ID = re.compile(r"/Notice/(\d{6}-\d{4})(?!\d)")
_CORRECTS_CACHE: dict[str, tuple[str, bool, float]] = {}  # notice id -> (original id or "", page was read, looked up at)
_CORRECTS_LOCK = threading.Lock()
_CORRECTS_MISS_TTL = 15 * 60.0  # a page that could not be read is tried again after this long
_CORRECTS_MAX = 5000


def _is_corrigendum_row(row: dict[str, Any]) -> bool:
    if row.get("source") != "find_tender":
        return False
    text = f"{row.get('notice_type') or ''} {row.get('status') or ''}".lower()
    return "corrigend" in text or "change notice" in text


def parse_original_notice_id(html: str, own_id: str = "") -> str:
    """The id (``016346-2026``) of the notice a corrigendum page says it corrects, or "" when it names none."""
    soup = BeautifulSoup(html or "", "html.parser")
    own = (own_id or "").strip()

    def _first_notice_link(scope: Any) -> str:
        for a in scope.find_all("a", href=True):
            m = _NOTICE_ID.search(a["href"])
            if m and m.group(1) != own:
                return m.group(1)
        return ""

    # The labelled section first: the heading text is the same on every corrigendum page.
    for node in soup.find_all(string=re.compile(r"original notice reference", re.I)):
        holder = node.parent
        for _ in range(4):  # the link sits in the same block as the heading or in a sibling just after it
            if holder is None:
                break
            found = _first_notice_link(holder)
            if found:
                return found
            holder = holder.parent
    return ""


def lookup_corrected_notice(resource_id: str, *, session: requests.Session | None = None) -> str:
    """Original notice id for corrigendum ``resource_id`` ("" when none is named or the page cannot be read).

    Each corrigendum's page is fetched once; a failed read is remembered for _CORRECTS_MISS_TTL seconds."""
    rid = (resource_id or "").strip()
    if not re.fullmatch(r"\d{6}-\d{4}", rid):
        return ""
    now = time.monotonic()
    with _CORRECTS_LOCK:
        hit = _CORRECTS_CACHE.get(rid)
    # an answer from a page that was read is final; a page that could not be read is retried after the TTL
    if hit and (hit[1] or now - hit[2] < _CORRECTS_MISS_TTL):
        return hit[0]
    found = ""
    ok = False
    try:
        resp = _request(session or _make_session(), "GET", f"{_BASE}/Notice/{rid}", retries=1, timeout=15)
        if resp.status_code == 200:
            ok = True
            found = parse_original_notice_id(resp.text, rid)
    except Exception:
        pass
    with _CORRECTS_LOCK:
        if len(_CORRECTS_CACHE) >= _CORRECTS_MAX:
            _CORRECTS_CACHE.clear()
        _CORRECTS_CACHE[rid] = (found, ok, now)
    return found


_CORRECTS_PENDING: dict[str, None] = {}  # notice ids waiting to be read in the background, oldest first
_CORRECTS_PENDING_MAX = 200
_corrects_reading = False  # True while the background reader thread is alive (guarded by _CORRECTS_LOCK)


def _read_pending_corrections() -> None:
    global _corrects_reading
    session = None
    try:
        while True:
            with _CORRECTS_LOCK:
                rid = next(iter(_CORRECTS_PENDING), None)
                if rid is None:
                    _corrects_reading = False
                    return
            try:
                session = session or _make_session()
                lookup_corrected_notice(rid, session=session)
            finally:
                with _CORRECTS_LOCK:
                    _CORRECTS_PENDING.pop(rid, None)
    except BaseException:
        with _CORRECTS_LOCK:
            _corrects_reading = False  # the next search starts a new reader
        raise


def _queue_correction_lookups(ids: list[str]) -> None:
    global _corrects_reading
    with _CORRECTS_LOCK:
        for rid in ids:
            if len(_CORRECTS_PENDING) >= _CORRECTS_PENDING_MAX:
                break
            _CORRECTS_PENDING.setdefault(rid, None)
        if _corrects_reading or not _CORRECTS_PENDING:
            return
        _corrects_reading = True
    threading.Thread(target=_read_pending_corrections, daemon=True, name="fat-corrections").start()


def attach_corrigendum_links(rows: list[dict[str, Any]], *, max_lookups: int = 6, wait: bool = True) -> int:
    """Set ``corrects_notice_id`` / ``corrects_url`` on Find a Tender corrigendum rows. Returns how many were set.

    At most ``max_lookups`` pages not seen before are read per call, so a list full of corrigenda fills in over
    a few searches instead of making one search wait.

    ``wait=False`` never reads a page itself: it sets what is already known and leaves the rest to one background
    thread, for a later call to pick up. Each page waits its turn behind the running search's own Find a Tender
    requests, so reading six of them inside a search poll held it for 8 s on a quiet server and 47 s during a
    search (3 Dec 2026)."""
    todo = [r for r in rows if isinstance(r, dict) and _is_corrigendum_row(r)]
    if not todo:
        return 0
    fetched = 0
    attached = 0
    session = None
    unread: list[str] = []
    for row in todo:
        rid = str(row.get("resource_id") or "").strip()
        with _CORRECTS_LOCK:
            hit = _CORRECTS_CACHE.get(rid)
        if not wait:
            original = hit[0] if hit else ""
            stale = hit is None or (not hit[1] and time.monotonic() - hit[2] >= _CORRECTS_MISS_TTL)
            if stale and re.fullmatch(r"\d{6}-\d{4}", rid):
                unread.append(rid)
        else:
            if hit is None:
                if fetched >= max_lookups:
                    continue
                fetched += 1
                session = session or _make_session()
            original = lookup_corrected_notice(rid, session=session)
        if original:
            row["corrects_notice_id"] = original
            row["corrects_url"] = f"{_BASE}/Notice/{original}"
            attached += 1
    if unread:
        _queue_correction_lookups(unread)
    return attached
