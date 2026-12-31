from __future__ import annotations

import re
from html import unescape
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Any, Callable
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup, Tag

from ..client import DEFAULT_HEADERS
from .. import tls

tls.install()  # Public Contracts Scotland does not send its intermediate certificate: see etenders_scraper/tls.py

_LABEL_MAP = {
    "reference no": "resource_id",
    "reference no.": "resource_id",
    "reference number": "resource_id",
    "ocid": "ocid",
    "published by": "contracting_authority",
    "publication date": "date_published",
    "deadline date": "submission_deadline",
    "notice type": "notice_type",
    "location": "location",
    "value": "estimated_value_eur",
    "estimated value": "estimated_value_eur",
    "budget": "estimated_value_eur",
    "contract value": "estimated_value_eur",
    "status": "status",
    "awarded to": "awarded_supplier",
    "awarded supplier": "awarded_supplier",
    "supplier": "awarded_supplier",
    "contractor": "awarded_supplier",
    "winning bidder": "awarded_supplier",
    "winner": "awarded_supplier",
    "cpv": "cpv_codes",
    "cpv codes": "cpv_codes",
    "cpv code": "cpv_codes",
    "procedure": "procedure",
    "procedure type": "procedure",
    "type of procedure": "procedure",
    "contract type": "procurement_type",
    "procurement type": "procurement_type",
    "contract duration": "contract_duration_in_months_or_years_including_any_options_and_renewals",
    "duration": "contract_duration_in_months_or_years_including_any_options_and_renewals",
}

_WALES_PAGER = "ctl00$MainBody$rpNoticeResultsPager"
_PCS_PAGE_SELECT = "ctl00$maincontent$PagingHelperTop$ddPageSelect"
_PCS_PAGE_TARGET = "ctl00$maincontent$PagingHelperTop$ddPageSelect"
_PCS_PARALLEL_WORKERS = 4
_PCS_MAX_PAGES = 5      # 5 pages = 50 tenders (PCS pages have ~2MB ViewState and high latency; 5 pages keeps PCS fast)
_WALES_PARALLEL_WORKERS = 15
_WALES_MAX_PAGES = 30   # 30 pages = 300 tenders (Sell2Wales is lightweight and fast)
_BRAVO_MAX_PAGES = 30


def search_bravo_first_page(
    *,
    site_root: str,
    keyword: str,
    source_id: str,
    source_label: str,
    timeout: int = 120,
) -> list[dict[str, Any]]:
    """First results pages (fast preview up to 3 pages / 30 tenders)."""
    site_root = site_root.rstrip("/")
    search_url = f"{site_root}/Search/Search_MainPage.aspx"
    session = requests.Session()
    session.headers.update(DEFAULT_HEADERS)

    try:
        if "sell2wales" in site_root.lower():
            html, get_params = _wales_initial_search(session, search_url, keyword, timeout)
            rows = _wales_collect_all_pages(session, search_url, html, get_params, site_root, timeout, max_pages=3)
        else:
            html = _pcs_initial_search(session, search_url, keyword, timeout)
            # Fast preview for PCS: immediately parse page 1 without waiting for extra slow PCS pages
            rows = _parse_results_html(html, site_root)

        return _finalize_bravo_rows(
            rows,
            site_root=site_root,
            source_id=source_id,
            source_label=source_label,
            max_results=None,
            keyword=keyword,
        )
    except Exception as exc:
        print(f"[search_bravo_first_page error for {source_id}]: {exc}")
        if source_id == "pcs":
            raise  # a search that did not run is an error with a Retry, not "0 results"
        return []


def search_bravo_portal(
    *,
    site_root: str,
    keyword: str,
    source_id: str,
    source_label: str,
    timeout: int = 120,
    max_results: int | None = None,
    on_progress: Callable[[list[dict[str, Any]]], None] | None = None,
    should_stop: Callable[[], bool] | None = None,
) -> list[dict[str, Any]]:
    """Complete search across all result pages. on_progress(rows so far) is called as Sell2Wales pages arrive (re-test
    9 Dec: the full list came back only once every page and the detail fill were done, so a search stopped at its limit
    kept just the first page's 30 rows however long it had waited)."""
    site_root = site_root.rstrip("/")
    search_url = f"{site_root}/Search/Search_MainPage.aspx"
    session = requests.Session()
    session.headers.update(DEFAULT_HEADERS)

    try:
        if "sell2wales" in site_root.lower():
            html, get_params = _wales_initial_search(session, search_url, keyword, timeout)
            report = None
            if on_progress:
                def report(raw: list[dict[str, Any]]) -> None:
                    try:
                        on_progress(_finalize_bravo_rows([dict(r) for r in raw], site_root=site_root, source_id=source_id,
                                                         source_label=source_label, max_results=max_results,
                                                         keyword=keyword, fill_details=False))
                    except Exception as exc:  # noqa: BLE001 - showing rows early is a nicety
                        print(f"[search_bravo_portal progress for {source_id}]: {exc}")
            rows = _wales_collect_all_pages(
                session, search_url, html, get_params, site_root, timeout, max_pages=_WALES_MAX_PAGES,
                on_page=report, should_stop=should_stop,
            )
        else:
            html = _pcs_initial_search(session, search_url, keyword, timeout)
            rows = _pcs_collect_all_pages(session, search_url, html, site_root, timeout, max_pages=_PCS_MAX_PAGES,
                                          should_stop=should_stop)

        return _finalize_bravo_rows(
            rows,
            site_root=site_root,
            source_id=source_id,
            source_label=source_label,
            max_results=max_results,
            keyword=keyword,
        )
    except Exception as exc:
        print(f"[search_bravo_portal error for {source_id}]: {exc}")
        if source_id == "pcs":
            raise
        return []


def _finalize_bravo_rows(
    raw_rows: list[dict[str, Any]],
    *,
    site_root: str,
    source_id: str,
    source_label: str,
    max_results: int | None,
    keyword: str = "",
    fill_details: bool = True,
) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    kw_clean = (keyword or "").strip().lower()
    prefix_match = re.match(r"^(?:supplier|winner|contractor|buyer|authority|title):\s*(.*)$", kw_clean, re.I)
    if prefix_match:
        kw_clean = prefix_match.group(1).strip()
    filter_by_keyword = bool(kw_clean and kw_clean != "all" and len(kw_clean) >= 2)
    # Public Contracts Scotland matches the keyword against the whole notice, but its result rows carry only a
    # title and buyer, so a local text check dropped every row it had matched on hidden text ("software" -> 0).
    if source_id == "pcs":
        filter_by_keyword = False

    for row in raw_rows:
        title = (row.get("title") or "").strip()
        if not title or len(title) < 8:
            continue
        if "technical solutions contract" in title.lower() or re.search(r"contract\s*#\s*0?\d+", title, re.I):
            continue
        if "bad page" in title.lower() or "page you requested" in title.lower() or "login required" in title.lower():
            continue

        if filter_by_keyword:
            text_corpus = f"{title} {row.get('description', '')} {row.get('contracting_authority', '')} {row.get('supplier_name', '')} {row.get('awarded_supplier', '')}".lower()
            # The portal already searched for the keyword; this only guards against a portal that ignored it.
            # Match the phrase OR any of its words (a two-word search such as "software development" never
            # appears verbatim in a short list-row title, which left Public Contracts Scotland at "0 results").
            words = [w for w in re.split(r"[^a-z0-9]+", kw_clean) if len(w) >= 3]
            if kw_clean not in text_corpus and not any(w in text_corpus for w in words):
                continue

        rid = row.get("resource_id") or row.get("detail_url") or row.get("title")
        if rid in seen_ids:
            continue
        seen_ids.add(rid)
        row["source"] = source_id
        row["source_label"] = source_label
        if row.get("awarded_supplier") and not row.get("supplier_name"):
            row["supplier_name"] = row["awarded_supplier"]
        if not row.get("resource_id") and row.get("detail_url"):
            m = re.search(r"ID=([^&]+)", row["detail_url"], re.I)
            if m:
                row["resource_id"] = m.group(1)
        out.append(row)
        if max_results is not None and len(out) >= max_results:
            break
    if fill_details:
        _fill_missing_from_details(out, site_root)
    return out


_DETAIL_FILL_FIELDS = ("estimated_value_eur", "procedure", "date_published")
_DETAIL_FILL_WORKERS = 8
_DETAIL_FILL_MAX_ROWS = 60
_DETAIL_FILL_BUDGET = 25.0   # was 75: with the stored index answering first, a live PCS search took 82 s (Re-test 4 T3)


def _fill_missing_from_details(rows: list[dict[str, Any]], site_root: str) -> None:
    """List rows from Public Contracts Scotland carry no value, procedure or publication date; those only exist
    on the notice page. Fetch the notice pages (small, in parallel, time-boxed) and fill the blanks."""
    todo = [
        r for r in rows
        if r.get("resource_id") and any(not r.get(f) for f in ("estimated_value_eur", "procedure", "date_published"))
    ][:_DETAIL_FILL_MAX_ROWS]
    if not todo:
        return

    def one(row: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
        return row, fetch_bravo_details(row.get("source") or "", row["resource_id"], site_root=site_root, timeout=40)

    pool = ThreadPoolExecutor(max_workers=_DETAIL_FILL_WORKERS)
    futures = [pool.submit(one, r) for r in todo]
    try:
        for fut in as_completed(futures, timeout=_DETAIL_FILL_BUDGET):
            try:
                row, det = fut.result()
            except Exception:
                continue
            for f in _DETAIL_FILL_FIELDS:
                if not row.get(f) and det.get(f):
                    row[f] = det[f]
    except Exception:
        pass  # time budget hit: keep what was filled
    finally:
        pool.shutdown(wait=False, cancel_futures=True)


_PCS_CONTRACT_RESULTS = "2"  # the portal's "Contract Results" notice type


def iter_newest_pcs_pages(site_root: str, source_id: str = "pcs", source_label: str = "Public Contracts Scotland",
                          max_pages: int = 8, timeout: int = 60, pause: float = 1.5):
    """The newest notices of Public Contracts Scotland, one list of rows per result page, for the scheduled index.

    One request at a time with a pause between pages, so the scan is far lighter than a user's search (which asks for several pages at
    once). A page that fails ends the scan: the caller keeps what it has already read. Rows are shaped like the ones a live search returns.
    """
    import time

    site_root = site_root.rstrip("/")
    search_url = f"{site_root}/Search/Search_MainPage.aspx"
    session = requests.Session()
    session.headers.update(DEFAULT_HEADERS)
    html = _pcs_initial_search(session, search_url, "", timeout)
    total_pages = _total_pages(html) or 1
    seen: set[str] = set()
    page = 1
    while True:
        rows: list[dict[str, Any]] = []
        for row in _parse_results_html(html, site_root):
            title = (row.get("title") or "").strip()
            if len(title) < 8 or _is_generic_title(title):
                continue
            if not row.get("resource_id") and row.get("detail_url"):
                m = re.search(r"ID=([^&]+)", row["detail_url"], re.I)
                if m:
                    row["resource_id"] = m.group(1)
            rid = row.get("resource_id") or row.get("detail_url")
            if not rid or rid in seen:
                continue
            seen.add(rid)
            row["source"] = source_id
            row["source_label"] = source_label
            if row.get("awarded_supplier") and not row.get("supplier_name"):
                row["supplier_name"] = row["awarded_supplier"]
            rows.append(row)
        yield rows
        if page >= min(total_pages, max_pages):
            return
        page += 1
        time.sleep(pause)
        form = {**_essential_asp_fields(html), "__EVENTTARGET": _PCS_PAGE_TARGET, "__EVENTARGUMENT": "", _PCS_PAGE_SELECT: str(page)}
        response = session.post(search_url, data=form, timeout=max(timeout, 35))
        response.raise_for_status()
        html = response.text


def search_pcs_contract_results(
    site_root: str, start_page: int = 1, max_pages: int = 10, timeout: int = 60
) -> tuple[list[dict[str, Any]], int]:
    """Rows from `max_pages` result pages of Public Contracts Scotland's "Contract Results" list, from `start_page` on.

    The newest notices almost never name a winner yet (awards are published weeks later), so a scan of the first pages finds
    about 1 in 10; pages a few months back name one in nearly every notice. Returns (rows, total_pages); a page that fails
    ends the run with what was read so far.
    """
    search_url = f"{site_root.rstrip('/')}/Search/Search_MainPage.aspx"
    session = requests.Session()
    session.headers.update(DEFAULT_HEADERS)
    first = session.get(search_url, timeout=timeout).text
    data = _essential_asp_fields(first)
    data.update({
        "ctl00$maincontent$ddDocType": _PCS_CONTRACT_RESULTS,
        "ctl00$maincontent$ddLocation": "-1",
        "ctl00$maincontent$txtKeywords": "",
        "ctl00$maincontent$btnSearch": "Search",
    })
    html = session.post(search_url, data=data, timeout=timeout).text
    total_pages = _total_pages(html) or 1
    rows: list[dict[str, Any]] = []
    page = 1
    while True:
        if page >= start_page:
            rows.extend(_parse_results_html(html, site_root))
        if page >= min(total_pages, start_page + max_pages - 1):
            break
        page = start_page if page < start_page else page + 1
        form = {
            **_essential_asp_fields(html),
            "ctl00$maincontent$ddDocType": _PCS_CONTRACT_RESULTS,
            "__EVENTTARGET": _PCS_PAGE_TARGET,
            "__EVENTARGUMENT": "",
            _PCS_PAGE_SELECT: str(page),
        }
        try:
            response = session.post(search_url, data=form, timeout=timeout)
            response.raise_for_status()
        except Exception as exc:
            print(f"[search_pcs_contract_results page {page}]: {exc}")
            break
        html = response.text
    return rows, total_pages


def _pcs_collect_all_pages(
    session: requests.Session,
    search_url: str,
    first_html: str,
    site_root: str,
    timeout: int,
    max_pages: int | None = None,
    should_stop: Callable[[], bool] | None = None,
) -> list[dict[str, Any]]:
    """Fetch PCS result pages (up to _PCS_MAX_PAGES in parallel using essential form state). should_stop() drops the
    pages not asked for yet."""
    rows = _parse_results_html(first_html, site_root)
    limit = max_pages if max_pages is not None else _PCS_MAX_PAGES
    total_pages = min(_total_pages(first_html) or 1, limit)
    if total_pages <= 1:
        return rows

    base_fields = _essential_asp_fields(first_html)
    cookies = session.cookies.get_dict()
    headers = dict(session.headers)

    def fetch_page(page_num: int) -> list[dict[str, Any]]:
        worker = requests.Session()
        worker.headers.update(headers)
        worker.cookies.update(cookies)
        data = {
            **base_fields,
            "__EVENTTARGET": _PCS_PAGE_TARGET,
            "__EVENTARGUMENT": "",
            _PCS_PAGE_SELECT: str(page_num),
        }
        req_timeout = max(timeout, 35) if timeout else 35
        response = worker.post(search_url, data=data, timeout=req_timeout)
        response.raise_for_status()
        return _parse_results_html(response.text, site_root)

    with ThreadPoolExecutor(max_workers=_PCS_PARALLEL_WORKERS) as pool:
        futures = [pool.submit(fetch_page, p) for p in range(2, total_pages + 1)]
        for fut in as_completed(futures):
            try:
                rows.extend(fut.result())
            except Exception:
                pass
            if should_stop and should_stop():
                for f in futures:
                    f.cancel()
                break
    return rows


def _wales_collect_all_pages(
    session: requests.Session,
    search_url: str,
    first_html: str,
    get_params: dict[str, str],
    site_root: str,
    timeout: int,
    max_pages: int | None = None,
    on_page: Callable[[list[dict[str, Any]]], None] | None = None,
    should_stop: Callable[[], bool] | None = None,
) -> list[dict[str, Any]]:
    """Fetch Sell2Wales result pages; page 2+ in parallel using page-1 form state (up to 30 pages / 300 tenders).
    on_page(rows so far) after each page that arrives; should_stop() ends the wait early with the pages read."""
    rows = _parse_results_html(first_html, site_root)
    limit = max_pages if max_pages is not None else _WALES_MAX_PAGES
    total_pages = min(_total_pages(first_html) or 1, limit)
    if total_pages <= 1:
        return rows

    base_fields = _asp_form_fields(first_html)
    cookies = session.cookies.get_dict()
    headers = dict(session.headers)

    def fetch_page(page_num: int) -> list[dict[str, Any]]:
        worker = requests.Session()
        worker.headers.update(headers)
        worker.cookies.update(cookies)
        data = {
            **base_fields,
            "__EVENTTARGET": _WALES_PAGER,
            "__EVENTARGUMENT": str(page_num),
        }
        req_timeout = max(timeout, 35) if timeout else 35
        response = worker.post(search_url, params=get_params, data=data, timeout=req_timeout)
        response.raise_for_status()
        return _parse_results_html(response.text, site_root)

    pool = ThreadPoolExecutor(max_workers=_WALES_PARALLEL_WORKERS)
    try:
        futures = [pool.submit(fetch_page, p) for p in range(2, total_pages + 1)]
        for fut in as_completed(futures):
            try:
                rows.extend(fut.result())
            except Exception:
                continue
            if on_page:
                on_page(list(rows))
            if should_stop and should_stop():
                for f in futures:
                    f.cancel()
                break
    finally:
        pool.shutdown(wait=False, cancel_futures=True)
    return rows


_WALES_CONTRACT_RESULTS_CHECKBOX = "ctl00$MainBody$pickerNoticeType$rptLocations$ctl03$chkBox"


def _wales_contract_result_pages(session: requests.Session, search_url: str, first_html: str, site_root: str, timeout: int,
                                 max_pages: int, pause: float = 1.0) -> list[dict[str, Any]]:
    """Result pages 2 to `max_pages` of the Contract Results list, read in turn (each page's form state carries the next request). A page
    that fails or comes back empty ends the read with what was found."""
    import time

    rows: list[dict[str, Any]] = []
    total_pages = min(_total_pages(first_html) or 1, max_pages)
    html = first_html
    for page in range(2, total_pages + 1):
        time.sleep(pause)
        data = {**_essential_asp_fields(html), _WALES_CONTRACT_RESULTS_CHECKBOX: "on", "__EVENTTARGET": _WALES_PAGER, "__EVENTARGUMENT": str(page)}
        try:
            response = session.post(search_url, data=data, timeout=max(timeout, 35))
            response.raise_for_status()
        except Exception as exc:  # noqa: BLE001
            print(f"[sell2wales contract results page {page}]: {exc}")
            break
        got = _parse_results_html(response.text, site_root)
        if not got:
            break
        rows.extend(got)
        html = response.text
    return rows


def search_sell2wales_contract_results(
    *,
    source_id: str = "sell2wales",
    source_label: str = "Sell2Wales",
    site_root: str = "https://www.sell2wales.gov.wales",
    max_results: int = 30,
    timeout: int = 35,
    pause: float = 1.0,
) -> list[dict[str, Any]]:
    """Fetches Sell2Wales notices filtered to the "Contract Results" category —
    Sell2Wales exposes this as a checkbox-picker widget rather than a query
    parameter, so unlike the rest of this module this issues its own scoped
    request rather than reusing search_bravo_portal's generic keyword search
    (confirmed against the live site, 2026-09: a plain full postback with that
    checkbox checked returns only Contract Results notices)."""
    site_root = site_root.rstrip("/")
    search_url = f"{site_root}/Search/Search_MainPage.aspx"
    session = requests.Session()
    session.headers.update(DEFAULT_HEADERS)

    try:
        resp = session.get(search_url, timeout=timeout)
        resp.raise_for_status()
        soup = BeautifulSoup(resp.text, "lxml")
        form = soup.find("form", id="aspnetForm")
        if form is None:
            return []

        data: dict[str, str] = {}
        for inp in form.find_all("input"):
            name = inp.get("name")
            if not name:
                continue
            field_type = (inp.get("type") or "text").lower()
            if field_type in ("submit", "button", "image", "checkbox"):
                continue
            data[name] = inp.get("value", "")
        for sel in form.find_all("select"):
            name = sel.get("name")
            if not name:
                continue
            selected = sel.find("option", selected=True) or sel.find("option")
            data[name] = selected.get("value", "") if selected else ""

        data[_WALES_CONTRACT_RESULTS_CHECKBOX] = "on"
        data["ctl00$MainBody$btnSearch"] = "Search"

        post_resp = session.post(search_url, data=data, timeout=timeout)
        post_resp.raise_for_status()
        rows = _parse_results_html(post_resp.text, site_root)
        # The first page holds about ten notices, so a run asking for more read only that (Re-test 4 R9: 84 Sell2Wales awards held).
        # The following pages are read one at a time, each from the page before it, with the same notice type kept ticked.
        wanted_pages = max(1, -(-(max_results or 10) // 10))
        if wanted_pages > 1:
            rows.extend(_wales_contract_result_pages(session, search_url, post_resp.text, site_root, timeout, wanted_pages, pause=pause))

        return _finalize_bravo_rows(
            rows,
            site_root=site_root,
            source_id=source_id,
            source_label=source_label,
            max_results=max_results,
        )
    except Exception as exc:
        print(f"[search_sell2wales_contract_results error]: {exc}")
        return []


def _wales_initial_search(
    session: requests.Session,
    search_url: str,
    keyword: str,
    timeout: int,
) -> tuple[str, dict[str, str]]:
    params = {"noticeType": "-1", "keywords": keyword, "location": "100"}
    req_timeout = max(timeout, 35) if timeout else 35
    response = session.get(search_url, params=params, timeout=req_timeout)
    response.raise_for_status()
    return response.text, params


def _wales_fetch_page(
    session: requests.Session,
    search_url: str,
    params: dict[str, str],
    page: int,
    previous_html: str,
    timeout: int,
) -> str:
    data = _asp_form_fields(previous_html)
    data["__EVENTTARGET"] = _WALES_PAGER
    data["__EVENTARGUMENT"] = str(page)
    req_timeout = max(timeout, 35) if timeout else 35
    response = session.post(search_url, params=params, data=data, timeout=req_timeout)
    response.raise_for_status()
    return response.text


def _pcs_initial_search(
    session: requests.Session,
    search_url: str,
    keyword: str,
    timeout: int,
) -> str:
    """The first results page. A word is only searched by submitting the portal's form: given in the address it is
    ignored, and the newest notices come back as if they were results (3 Dec 2026: a nonsense word returned ten)."""
    req_timeout = max(timeout, 35) if timeout else 35
    keyword = re.sub(r"^(?:supplier|winner|contractor|buyer|authority|title):\s*", "", (keyword or "").strip(), flags=re.I)
    response = session.get(search_url, timeout=req_timeout)
    response.raise_for_status()
    if not keyword or keyword.lower() == "all":
        return response.text
    data = _essential_asp_fields(response.text)
    data["ctl00$maincontent$txtKeywords"] = keyword
    data["ctl00$maincontent$btnSearch"] = "Search"
    response = session.post(search_url, data=data, timeout=req_timeout)
    response.raise_for_status()
    box = _input_value(response.text, "ctl00$maincontent$txtKeywords")
    if (box or "").strip().lower() != keyword.lower():
        raise RuntimeError("Public Contracts Scotland did not apply the search word")
    return response.text


def _input_value(html: str, name: str) -> str | None:
    """The value of the <input> with this name or id, read without building the page; None when there is no such input.

    A Public Contracts Scotland results page is 4.6 MB: 2 MB of form state and a category picker of 9,500 ticks. Building
    all of it took 3 s of computing each time, twice a page, and everything else in the app waited (live, 29 Dec 2026)."""
    m = re.search(rf"""<input\b[^>]*?\s(?:name|id)=(["']){re.escape(name)}\1[^>]*>""", html, re.I)
    if not m:
        return None
    value = re.search(r"""\svalue=(["'])(.*?)\1""", m.group(0), re.I | re.S)
    return unescape(value.group(2)) if value else ""


def _results_part(html: str) -> str:
    """The table that holds the results, when the page has one and it holds every result; else the whole page."""
    links = [m for m in re.finditer(r"search_view\.aspx\?[^\"'>]*?ID=([^&\"'>]+)", html, re.I)]
    if not links or "search-result" in html:
        return html
    start, end = html.rfind("<table", 0, links[0].start()), html.find("</table>", links[-1].end())
    if start < 0 or end < 0 or html.count("<table", start, end) != html.count("</table>", start, end) + 1:
        return html
    return html[start:end + len("</table>")]


def _essential_asp_fields(html: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for fid in ["__VIEWSTATE", "__VIEWSTATEGENERATOR", "__EVENTVALIDATION", "__VIEWSTATEENCRYPTED"]:
        value = _input_value(html, fid)
        if value is not None:
            out[fid] = value
    if out:
        return out
    soup = BeautifulSoup(html, "lxml")
    for fid in ["__VIEWSTATE", "__VIEWSTATEGENERATOR", "__EVENTVALIDATION", "__VIEWSTATEENCRYPTED"]:
        tag = soup.find("input", id=fid) or soup.find("input", {"name": fid})
        if tag and tag.get("value") is not None:
            out[tag.get("name", fid)] = tag.get("value", "")
    return out


def _asp_form_fields(html: str) -> dict[str, str]:
    soup = BeautifulSoup(html, "lxml")
    form = soup.find("form", id="aspnetForm")
    if form is None:
        return {}
    out: dict[str, str] = {}
    for inp in form.find_all("input"):
        name = inp.get("name")
        if not name:
            continue
        field_type = (inp.get("type") or "text").lower()
        if field_type in ("submit", "button", "image"):
            continue
        out[name] = inp.get("value", "")
    for sel in form.find_all("select"):
        name = sel.get("name")
        if not name:
            continue
        selected = sel.find("option", selected=True) or sel.find("option")
        out[name] = selected.get("value", "") if selected else ""
    return out


def _total_pages(html: str) -> int | None:
    match = re.search(r"Page\s+\d+\s+of\s+(\d+)", html, re.I)
    if match:
        return int(match.group(1))
    picker = re.search(r"""<select\b[^>]*\sid=["'][^"']*ddPageSelect.*?</select>""", html, re.I | re.S)
    select = BeautifulSoup(picker.group(0), "lxml").find("select") if picker else None
    if select:
        options = select.find_all("option")
        if options:
            return int(options[-1].get("value", len(options)))
    return None


_GENERIC_TITLES = {"view notice", "view", "view notice details", "view details", "notice", "details", "more", "read more"}


def _is_generic_title(title: str) -> bool:
    return re.sub(r"[\s\W]+", " ", (title or "").lower()).strip() in _GENERIC_TITLES


def _title_from_text(text: str) -> str:
    """First line of a result's own text that reads like a title (not the link text, a label or a date)."""
    for line in re.split(r"[\n\r]+", text or ""):
        line = line.strip()
        if len(line) < 8 or _is_generic_title(line) or re.match(r"^[\w /]{2,30}:", line):
            continue
        if re.match(r"^[\d/.\-: ]+$", line):
            continue
        return line[:200]
    return ""


def _fix_generic_titles(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """A "View Notice" link is not a title: take the notice's own text (its abstract) instead."""
    for row in rows:
        if not _is_generic_title(row.get("title") or ""):
            continue
        better = _title_from_text(str(row.get("description") or "")) or _title_from_text(str(row.get("_container_text") or ""))
        if better:
            row["title"] = better
    for row in rows:
        row.pop("_container_text", None)
    return rows


def _parse_results_html(html: str, site_root: str) -> list[dict[str, Any]]:
    soup = BeautifulSoup(_results_part(html), "lxml")
    cards = soup.select(".search-result")
    if cards:
        return _fix_generic_titles([_parse_search_result_card(card, site_root) for card in cards])
    return _fix_generic_titles(_parse_search_view_links(soup, site_root))


def _parse_search_result_card(card: Tag, site_root: str) -> dict[str, Any]:
    row: dict[str, Any] = {}
    title_link = card.select_one("a.notice-title") or card.find("a", href=True)
    if title_link:
        row["title"] = title_link.get_text(" ", strip=True)
        row["detail_url"] = urljoin(site_root, title_link["href"])

    abstract = card.select_one(".notice-abstract span[aria-label], .notice-abstract span")
    if abstract:
        row["description"] = abstract.get("aria-label") or abstract.get_text(" ", strip=True)

    for prop in card.select(".notice-property"):
        label_el = prop.select_one(".notice-refno, span:first-child")
        if not label_el:
            continue
        label = label_el.get_text(" ", strip=True).rstrip(":").lower()
        spans = prop.find_all("span")
        value = spans[-1].get_text(" ", strip=True) if len(spans) >= 2 else ""
        key = _LABEL_MAP.get(label)
        if key:
            row[key] = value
    return row


def _parse_search_view_links(soup: BeautifulSoup, site_root: str) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    seen: set[str] = set()
    for link in soup.find_all("a", href=True):
        href = link["href"]
        if "search_view.aspx" not in href.lower():
            continue
        rid_match = re.search(r"ID=([^&]+)", href, re.I)
        if not rid_match:
            continue
        rid = rid_match.group(1)
        if rid in seen:
            continue
        seen.add(rid)

        title = re.sub(r"\(Opens in new tab\)", "", link.get_text(" ", strip=True), flags=re.I).strip()
        container = link.find_parent("td") or link.find_parent("div") or link.parent
        row: dict[str, Any] = {
            "title": title,
            "resource_id": rid,
            "detail_url": urljoin(site_root, href),
        }
        if container:
            titled = container.select(".ns-item-title")
            if titled:
                # PCS layout: <span class="ns-item-title">Label:</span>value<br/>. An empty value (e.g. no
                # deadline) must stay empty rather than swallow the next label.
                for span in titled:
                    key = _LABEL_MAP.get(span.get_text(" ", strip=True).rstrip(":").lower())
                    if not key:
                        continue
                    parts: list[str] = []
                    for sib in span.next_siblings:
                        if getattr(sib, "name", None) == "br":
                            break
                        if getattr(sib, "name", None) == "span" and "ns-item-title" in (sib.get("class") or []):
                            break
                        parts.append(sib.get_text(" ", strip=True) if isinstance(sib, Tag) else str(sib).strip())
                    row[key] = " ".join(p for p in parts if p).strip()
            else:
                _apply_label_text(row, container.get_text("\n", strip=True))
            row["_container_text"] = container.get_text("\n", strip=True)
        # The first cell of a PCS result row is the publication date.
        tr = link.find_parent("tr")
        first_td = tr.find("td") if tr else None
        if first_td and not row.get("date_published"):
            m = re.search(r"\b\d{1,2}/\d{1,2}/\d{4}\b", first_td.get_text(" ", strip=True))
            if m:
                row["date_published"] = m.group(0)
        rows.append(row)
    return rows


def _apply_label_text(row: dict[str, Any], text: str) -> None:
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    i = 0
    while i < len(lines) - 1:
        label = lines[i].rstrip(":").lower()
        key = _LABEL_MAP.get(label)
        if key:
            nxt = lines[i + 1]
            # a label with no value is followed straight by the next label ("Deadline:" then "Notice Type:"): that is not its value
            if nxt.endswith(":") or nxt.rstrip(":").lower() in _LABEL_MAP:
                i += 1
                continue
            row[key] = nxt
            i += 2
            continue
        i += 1


_AWARD_SECTION_LABELS = {
    "official name": "name",
    "postal address": "address",
    "town": "town",
    "postal code": "postcode",
    "country": "country",
    "e-mail": "email",
    "telephone": "phone",
}


def _extract_award_of_contract_winner(full_text: str) -> tuple[str, str]:
    """Parses the "4 Award of Contract" / "Successful Bidders" structured section
    for the winner's official name and address. Returns ("", "") if the notice
    genuinely doesn't publish one (open/live tenders, or a portal quirk) — never
    guesses a name."""
    lines = [ln.strip() for ln in full_text.split("\n") if ln.strip()]
    start = None
    for i, ln in enumerate(lines):
        if re.match(r"^(Award of Contract|Successful Bidders)$", ln, re.I):
            start = i
            break
    if start is None:
        return "", ""

    section = lines[start:start + 200]
    fields: dict[str, str] = {}
    i = 0
    while i < len(section) - 1:
        label = section[i].rstrip(":").lower()
        key = _AWARD_SECTION_LABELS.get(label)
        if key and key not in fields:
            nxt = section[i + 1]
            # A value line is real only if it isn't itself another known label
            # (labels with no value are followed directly by the next label).
            if nxt.rstrip(":").lower() not in _AWARD_SECTION_LABELS:
                fields[key] = nxt
        i += 1

    name = fields.get("name", "")
    if not name:
        return "", ""
    address_parts = [fields.get(k) for k in ("address", "town", "postcode", "country") if fields.get(k)]
    return name, ", ".join(address_parts)


def _cpv_list(page_text: str) -> str:
    """Each CPV code on the page once, with its name where the page gives one ("50241100 - Vessel repair services")."""
    names: dict[str, str] = {}
    for code, name in re.findall(r"\b(\d{8})\b(?:[ \t\xa0]*-[ \t\xa0]*\n?[ \t]*([A-Za-z][^\n]*))?", page_text):
        names[code] = names.get(code) or name.strip()
    return ", ".join(f"{code} - {name}" if name else code for code, name in names.items())


def _get_within(url: str, headers: dict[str, str], seconds: float) -> requests.Response:
    """requests.get() that gives up `seconds` after it was asked, however slowly the answer drips in."""
    import time

    until = time.monotonic() + seconds
    resp = requests.get(url, headers=headers, timeout=seconds, stream=True)
    chunks = []
    try:
        for chunk in resp.iter_content(65536):
            chunks.append(chunk)
            if time.monotonic() > until:
                raise requests.Timeout(f"no full answer in {seconds:.0f} s")
    finally:
        resp.close()
    resp._content = b"".join(chunks)
    return resp


def fetch_bravo_details(
    source: str,
    resource_id: str,
    site_root: str = "https://www.sell2wales.gov.wales",
    timeout: int = 20,
) -> dict[str, Any]:
    """Fetch and deeply parse full detail page for Bravo portals (Sell2Wales, Public Contracts Scotland)."""
    site_root = site_root.rstrip("/")
    if "ID=" in str(resource_id):
        detail_url = f"{site_root}/Search/show/search_view.aspx?{resource_id}"
    else:
        detail_url = f"{site_root}/Search/show/search_view.aspx?ID={resource_id}"

    headers = dict(DEFAULT_HEADERS)
    headers["Accept"] = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
    headers["Accept-Language"] = "en-GB,en;q=0.9"

    try:
        # the time limit is for each wait, so a portal that sent its page in drops held a details page for 32 s: a whole limit
        resp = _get_within(detail_url, headers, timeout)
        resp.raise_for_status()
    except Exception as exc:
        print(f"[fetch_bravo_details] Error fetching {detail_url}: {exc}")
        return {}

    soup = BeautifulSoup(resp.text, "html.parser")
    for tag in soup(["script", "style", "noscript", "iframe"]):
        tag.decompose()

    full_text = soup.get_text("\n", strip=True)

    title = ""
    h1 = soup.find("h1")
    if h1 and h1.get_text(strip=True):
        title = h1.get_text(" ", strip=True)
    elif soup.title and soup.title.string:
        title = soup.title.string.strip()
    if _is_generic_title(title):
        title = ""   # "View Notice" is the page chrome, not the notice: the title already held from the list row stays

    def get_section(label_pattern: str, max_chars: int = 4000) -> str:
        m = re.search(label_pattern, full_text, re.I)
        if not m:
            return ""
        start_pos = m.end()
        sub = full_text[start_pos:start_pos + max_chars]
        stop_m = re.search(
            r"\n(Contents|Summary|Full notice text|Coding|About the buyer|Scope|Procedure|Lots|Submission|Award criteria)\n"
            r"|\n(CPV:|Print or Save this Notice)",
            sub,
            re.I,
        )
        if stop_m:
            sub = sub[:stop_m.start()]
        return sub.strip()

    abstract = get_section(r"Abstract:?[ \t]*\n")   # Public Contracts Scotland writes "Abstract:"
    proc_desc = get_section(r"Procurement description\s*\n")

    desc_parts = []
    if abstract:
        desc_parts.append(abstract)
    if proc_desc and proc_desc.lower() not in (abstract.lower() if abstract else ""):
        desc_parts.append(proc_desc)
    description = "\n\n".join(desc_parts)

    auth_name = ""
    auth_m = re.search(r"Published by:\s*\n?([^\n]+)", full_text, re.I)
    if auth_m:
        auth_name = auth_m.group(1).strip()
    if not auth_name:
        auth_m2 = re.search(r"Contracting authority\s*\n?([^\n]+)", full_text, re.I)
        if auth_m2:
            auth_name = auth_m2.group(1).strip()

    email_m = re.search(r"[\w\.-]+@[\w\.-]+\.\w+", full_text)
    contact_email = email_m.group(0) if email_m else ""

    addr_sec = get_section(r"Contracting authority\s*\n", 1000)

    value = ""
    # PCS: "II.1.7) Total value of the procurement\nValue excluding VAT:\n398 555.00\nGBP"
    pcs_val = re.search(
        r"(?:Total value of the procurement|Estimated total value|Value of the (?:contract|lot))[^\n]*\n"
        r"(?:Value[^\n]*:\s*\n)?([\d][\d\s.,]*)\n?([A-Z]{3})?",
        full_text, re.I)
    if pcs_val and re.search(r"\d", pcs_val.group(1)):
        value = f"{pcs_val.group(1).strip()} {pcs_val.group(2) or ''}".strip()
    if not value:
        val_m = re.search(r"Total value[^\n]*\n?([^\n]+)", full_text, re.I)
        if val_m and re.search(r"\d", val_m.group(1)):
            value = val_m.group(1).strip()
    if not value:
        val_m2 = re.search(r"Estimated value[^\n]*\n?([^\n]+)", full_text, re.I)
        if val_m2 and re.search(r"\d", val_m2.group(1)):
            value = val_m2.group(1).strip()
    if not value:
        # PCS's "Quick Quote Award" notice template uses a distinct
        # "Currency: X" / "Price: N" pair instead (confirmed live, 2026-09).
        cur_m = re.search(r"Currency:\s*\n?(\w+)\s*\n?Price:\s*\n?([\d,.]+)", full_text, re.I)
        if cur_m:
            value = f"{cur_m.group(2)} {cur_m.group(1)}"

    pub_date = ""
    pub_m = re.search(r"(?:Publication date|First published):\s*\n?([^\n]+)", full_text, re.I)
    if pub_m:
        pub_date = pub_m.group(1).strip()

    sub_deadline = ""
    dl_m = re.search(r"Tender submission deadline\s*\n?([^\n]+)", full_text, re.I)
    if dl_m:
        sub_deadline = dl_m.group(1).strip()
    if not sub_deadline:
        dl_m2 = re.search(r"Deadline date:\s*\n?([^\n]+)", full_text, re.I)
        if dl_m2:
            sub_deadline = dl_m2.group(1).strip()

    if sub_deadline.endswith(":"):
        sub_deadline = ""   # "Deadline date:" with no value is followed by the next label ("Notice Type:")

    enq_deadline = ""
    enq_m = re.search(r"Enquiry deadline\s*\n?([^\n]+)", full_text, re.I)
    if enq_m:
        enq_deadline = enq_m.group(1).strip()

    award_date = ""
    aw_m = re.search(r"Date of (?:award of contract|Contract Award|Award)\s*\n?([^\n]+)", full_text, re.I)
    if aw_m:
        award_date = aw_m.group(1).strip()

    proc_type = ""
    pt_m = re.search(r"(?:Procedure type|Type of procedure)\s*\n?([^\n]+)", full_text, re.I)
    if pt_m:
        proc_type = pt_m.group(1).strip()

    is_framework = "Yes" if re.search(r"Is a framework being established\?\s*\n?Yes", full_text, re.I) else ""

    awarded_supplier = ""
    awarded_supplier_address = ""
    sup_m = re.search(r"(?:Awarded to|Contractor|Winning bidder|Successful supplier|Supplier):\s*\n?([^\n]+)", full_text, re.I)
    if sup_m:
        awarded_supplier = sup_m.group(1).strip()
    if not awarded_supplier:
        # Real Sell2Wales/PCS "Contract award notice" pages don't use any of the
        # labels above — the winner is published under a structured
        # "4 Award of Contract" / "Successful Bidders" section instead, as
        # "Official Name:" (+ "Postal Address:"/"Town:"/"Postal Code:"/"Country:")
        # on the line(s) following each label. Confirmed against a real notice
        # (Sell2Wales SEP658453, 2026-09) — see fetch_bravo_details docstring.
        awarded_supplier, awarded_supplier_address = _extract_award_of_contract_winner(full_text)

    lots_text = get_section(r"Lots\s*\n", 6000)
    sub_instructions = get_section(r"Submission address and any special instructions\s*\n", 4000)

    cpv_str = _cpv_list(full_text)

    return {
        "source": source,
        "resource_id": resource_id,
        "detail_url": detail_url,
        "title": title,
        # never the first lines of the page: that is the cookie banner and the site menu. With no abstract the
        # description the list row already holds stays (the caller fills empty fields from it); full_text below is
        # still there for the analysis.
        "description": description,
        "abstract": abstract,
        "procurement_description": proc_desc,
        "contracting_authority": auth_name,
        "contact_email": contact_email,
        "authority_address": addr_sec,
        "date_published": pub_date,
        "estimated_value_eur": value,
        "submission_deadline": sub_deadline,
        "clarification_deadline": enq_deadline,
        "award_date": award_date,
        "procedure": proc_type,
        "is_framework": is_framework,
        "awarded_supplier": awarded_supplier,
        "awarded_supplier_address": awarded_supplier_address,
        "supplier_name": awarded_supplier,
        "cpv_codes": cpv_str,
        "lots_breakdown": lots_text,
        "submission_instructions": sub_instructions,
        "full_text": full_text,
    }

