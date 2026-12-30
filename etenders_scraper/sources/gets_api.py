"""New Zealand (GETS): the site's advanced search, and its list of current tenders for the closing dates.

The advanced search finds published notices by words in the title or the overview, but gives only the date each was opened.
The list of current tenders has the closing dates. (The feed this used to read refuses requests, and the search box at the top
of the site lists its newest hundred notices, nearly all of them closed.)
"""
from __future__ import annotations

import hashlib
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from typing import Any

import requests
from bs4 import BeautifulSoup

from .nepo_open import _matches, _terms
from .world_portals import HEADERS, Answer, PortalFailed, changed_page, checked, day, row, says_why, when

LABEL = "New Zealand (GETS)"
SITE = "https://www.gets.govt.nz"
KEEP_SEC = 1800
_MAX_PAGES = 30
_held: tuple[float, dict[str, dict[str, Any]]] = (0.0, {})
_lock = threading.Lock()


@says_why(LABEL)
def search_gets_api(keyword: str, timeout: int = 15, notes: dict[str, Any] | None = None) -> Answer:
    if not keyword:
        return list(_current(timeout).values()), None
    words = keyword.replace('"', "")
    with ThreadPoolExecutor(max_workers=3) as pool:
        current_later = pool.submit(_current, timeout)
        searches = [pool.submit(_search, field, words, timeout) for field in ("srchTenderNameKeywords", "srchOverviewKeywords")]
        found = {**searches[1].result(), **searches[0].result()}
        try:
            current, warning = current_later.result(), None
        except (PortalFailed, requests.RequestException):
            current, warning = {}, f"{LABEL} did not give its closing dates this time: check them on the notice"
    # a notice missing from the list of current tenders is a future opportunity, which has no closing date yet
    out = {rid: current.get(rid) or r for rid, r in found.items()}
    # the search looks for the words together: a title that has them apart is found here
    terms = _terms(keyword)
    out.update({rid: r for rid, r in current.items() if rid not in out and _matches(r, terms)})
    return [dict(r) for r in out.values()], warning


def _get(path: str, params: dict[str, Any], timeout: int) -> BeautifulSoup:
    return BeautifulSoup(checked(requests.get(SITE + path, params=params, headers=HEADERS, timeout=timeout)).content, "html.parser")


def _search(field: str, words: str, timeout: int) -> dict[str, dict[str, Any]]:
    form = {"searchSubmitted": "true", "browserTimeZone": "Pacific/Auckland", "srchClientOrgId": "0", "srchStatus": "Published", field: words}
    page = BeautifulSoup(checked(requests.post(f"{SITE}/ExternalAdvancedSearching.htm", data=form, headers=HEADERS, timeout=timeout)).content, "html.parser")
    if page.find("table", id="treetbl") is None:
        raise changed_page()
    return _rows(page, closing=False)


def _current(timeout: int) -> dict[str, dict[str, Any]]:
    """Every tender open now, by its GETS number (about 270, 25 to a page), read at most twice an hour."""
    global _held
    with _lock:
        if _held[1] and time.time() - _held[0] < KEEP_SEC:
            return _held[1]
        first = _get("/ExternalIndex.htm", {"orderBy": "date"}, timeout)
        rows = _rows(first, closing=True)
        if not rows:
            raise changed_page()
        last = max([int(n) for a in first.select('a[href*="page="]') for n in re.findall(r"page=(\d+)", a["href"])] or [1])
        with ThreadPoolExecutor(max_workers=4) as pool:
            for page in pool.map(lambda n: _get("/ExternalIndex.htm", {"page": n, "orderBy": "date"}, timeout), range(2, min(last, _MAX_PAGES) + 1)):
                rows.update(_rows(page, closing=True))
        _held = (time.time(), rows)
        return rows


def _moment(text: str) -> datetime | None:
    m = re.search(r"\d{1,2}:\d{2} [AP]M \d{1,2} [A-Z][a-z]{2} \d{4}", " ".join(text.split()))  # "5:00 PM 31 Dec 2026 (Pacific/Auckland ...)"
    return when(m.group(0), "%I:%M %p %d %b %Y") if m else None


def _rows(page: BeautifulSoup, *, closing: bool) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for tr in page.select("tr.tender"):
        cells = tr.find_all("td")
        link = tr.find("a", href=re.compile(r"ExternalTenderDetails\.htm\?id=\d+"))
        if len(cells) < 6 or not link:
            continue
        path = link["href"].lstrip("/")
        rid, title = path.rsplit("=", 1)[1], cells[2].get_text(" ", strip=True)
        if not title:
            continue
        kind = cells[3].find("abbr")
        # the address as the old feed wrote it, so a notice saved from that feed keeps its number
        old = f"{SITE}//{path}"
        r = row(
            "gets_nz", LABEL,
            resource_id=hashlib.md5(f"gets_{old}".encode("utf-8")).hexdigest()[:12].upper(),
            title=title,
            reference=cells[1].get_text(" ", strip=True),
            description=f"GETS number {rid}",
            contracting_authority=cells[5].get_text(" ", strip=True) or "New Zealand Government",
            location="New Zealand",
            procedure=(kind.get("title") if kind else "") or cells[3].get_text(" ", strip=True),
            detail_url=f"{SITE}/{path}",
        )
        at = _moment(cells[4].get_text(" ", strip=True))
        if closing:
            r["submission_deadline"] = day(at, with_time=True) or r["submission_deadline"]
        else:
            r["date_published"] = day(at)
        out[rid] = r
    return out
