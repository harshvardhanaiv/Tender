"""EU Tenders (TED): the Search API v3, which needs no key. https://docs.ted.europa.eu/api/latest/search.html"""
from __future__ import annotations

import re
from datetime import date, datetime
from typing import Any

import requests

from .world_portals import HEADERS, Answer, checked, day, row, says_why

LABEL = "EU Tenders (TED)"
URL = "https://api.ted.europa.eu/v3/notices/search"
_FIELDS = [
    "publication-number", "publication-date", "notice-title", "description-proc", "buyer-name", "buyer-city",
    "deadline-receipt-tender-date-lot", "deadline-receipt-request-date-lot", "classification-cpv", "procedure-type",
    "contract-nature-main-proc", "estimated-value-proc", "estimated-value-cur-proc",
]
# the most one request may ask for; a broad word has thousands, and the page says how many there are
MAX_ROWS = 250
# fewer than this with the word in the title, and the full text of the notices is searched as well
_FEW = 25
# calls for competition that can still be answered
_OPEN = ('form-type = "competition" AND (deadline-receipt-tender-date-lot >= today() OR '
         'deadline-receipt-request-date-lot >= today())')


def _ask(match: str, timeout: int) -> tuple[list[dict[str, Any]], int]:
    query = f"{match} AND {_OPEN} SORT BY publication-date DESC"
    found: dict[str, dict[str, Any]] = {}
    # TED's newest-first list repeats its latest notices (30 Dec: 250 lines held 182 notices), so the second page fills it up
    for page in (1, 2):
        data = checked(requests.post(URL, json={"query": query, "fields": _FIELDS, "limit": MAX_ROWS, "page": page, "scope": "ACTIVE"},
                                     headers={**HEADERS, "Accept": "application/json"}, timeout=timeout)).json()
        for n in data["notices"]:
            found.setdefault(_one(n.get("publication-number")), n)
        if len(data["notices"]) < MAX_ROWS:
            return list(found.values()), len(found)  # that was all of them
        if len(found) >= MAX_ROWS:
            break
    return list(found.values())[:MAX_ROWS], int(data.get("totalNoticeCount") or len(found))


@says_why(LABEL)
def search_eu_ted_api(keyword: str, timeout: int = 20, notes: dict[str, Any] | None = None) -> Answer:
    # the characters TED's query language uses for itself
    words = re.sub(r'["\\()~=<>*?]+', " ", keyword).split()
    if not words:
        notices, total = _ask('notice-title ~ "services"', timeout)
    else:
        notices, total = _ask(f'notice-title ~ "{" ".join(words)}"', timeout)
        if total < _FEW:
            more, _ = _ask("(" + " AND ".join(f'FT ~ "{w}"' for w in words) + ")", timeout)
            have = {n.get("publication-number") for n in notices}
            notices = notices + [n for n in more if n.get("publication-number") not in have]
            total = len(notices)
    if notes is not None:
        notes["available"] = total
    return [r for r in map(_row, notices) if r], None


def _one(value: Any) -> str:
    """One text out of {"deu": ["..."]}, {"eng": "..."}, ["..."] or "...": English when there is one."""
    if isinstance(value, dict):
        value = value.get("eng") or next(iter(value.values()), "")
    if isinstance(value, list):
        value = value[0] if value else ""
    return " ".join(str(value or "").split())


def _date(value: Any) -> date | None:
    try:
        return datetime.strptime(str(value)[:10], "%Y-%m-%d").date()  # "2027-01-14+01:00"
    except ValueError:
        return None


def _row(n: dict[str, Any]) -> dict[str, Any] | None:
    number, title = _one(n.get("publication-number")), _one(n.get("notice-title"))
    if not number or not title:
        return None
    # each lot has its own deadline: the next one to come
    dates = sorted(d for d in map(_date, (n.get("deadline-receipt-tender-date-lot") or [])
                                  + (n.get("deadline-receipt-request-date-lot") or [])) if d)
    deadline = next((d for d in dates if d >= date.today()), dates[-1] if dates else None)
    value, currency = _one(n.get("estimated-value-proc")), _one(n.get("estimated-value-cur-proc")) or "EUR"
    country = title.split(" – ")[0] if " – " in title else ""  # TED writes "Germany – Cleaning services – ..."
    return row(
        "eu_ted", LABEL,
        resource_id=number,
        title=title,
        description=_one(n.get("description-proc"))[:2000],
        contracting_authority=_one(n.get("buyer-name")),
        location=", ".join(x for x in (_one(n.get("buyer-city")), country) if x),
        estimated_value_eur=(value if currency == "EUR" else f"{value} {currency}") if value else "",
        cpv_codes=", ".join(dict.fromkeys(n.get("classification-cpv") or [])),
        procedure=_one(n.get("procedure-type")).replace("-", " ").capitalize(),
        procurement_type=_one(n.get("contract-nature-main-proc")).capitalize(),
        submission_deadline=day(deadline),
        date_published=day(_date(n.get("publication-date"))),
        detail_url=f"https://ted.europa.eu/en/notice/-/detail/{number}",
    )
