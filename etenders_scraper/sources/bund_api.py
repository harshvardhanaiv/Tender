"""Germany (Bund.de): the federal e-Vergabe platform's public search. https://www.evergabe-online.de/search.html"""
from __future__ import annotations

import re
from typing import Any
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup

from .world_portals import HEADERS, Answer, changed_page, checked, day, row, says_why, when

LABEL = "Germany (Bund.de)"
SITE = "https://www.evergabe-online.de/"
# ten to a page, newest first, about 1.5 s each
MAX_PAGES = 5


@says_why(LABEL)
def search_bund_api(keyword: str, timeout: int = 15, notes: dict[str, Any] | None = None) -> Answer:
    rows: dict[str, dict[str, Any]] = {}
    more = False
    with requests.Session() as session:  # the page numbers belong to the visit that made the search
        session.headers.update({**HEADERS, "Accept-Language": "de-DE,de;q=0.9,en;q=0.7"})
        resp = checked(session.get(SITE + "search.html", params={"searchString": keyword.replace('"', "")}, timeout=timeout))
        for number in range(1, MAX_PAGES + 1):
            page = BeautifulSoup(resp.content, "html.parser")
            if page.find(id="ausschreibungssuche") is None:
                raise changed_page()
            rows.update(_rows(page))
            if number == 1 and not rows and page.select('a[href*="tenderdetails"]'):
                raise changed_page()
            following = next((a for a in page.select('a[href*="topToolbars"][href*="pageLink"]')
                              if a.get_text(strip=True) == str(number + 1)), None)
            more = following is not None
            if not more or number == MAX_PAGES:
                break
            resp = checked(session.get(urljoin(resp.url, following["href"]), headers={"Referer": resp.url}, timeout=timeout))
    return list(rows.values()), f"{LABEL} has more than these {len(rows)} newest notices: narrow the keyword to see the others" if more else None


def _rows(page: BeautifulSoup) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for link in page.select('a[data-evid="search_list_result"]'):
        found, line = re.search(r"[?&]id=(\d+)", link["href"]), link.find_parent("tr")
        # title, reference, buyer, place, procedure, next deadline, published
        cells = [" ".join(td.get_text(" ").split()) for td in line.find_all("td")] if line else []
        if not found or len(cells) < 7:
            continue
        out[found.group(1)] = row(
            "bund", LABEL,
            resource_id=found.group(1),
            title=cells[0],
            reference=cells[1],
            description=f"Reference {cells[1]}. Place of performance: {cells[3]}",
            contracting_authority=cells[2],
            location=f"{cells[3]}, Germany" if cells[3] else "Germany",
            procedure=cells[4],
            submission_deadline=day(when(cells[5], "%d.%m.%y, %H:%M", "%d.%m.%y"), with_time=True),
            date_published=day(when(cells[6], "%d.%m.%y")),
            detail_url=f"{SITE}tenderdetails.html?id={found.group(1)}",
        )
    return out
