"""USA (SAM.gov): the Opportunities API. It needs a free key from SAM.gov in SAM_GOV_API_KEY.
https://open.gsa.gov/api/get-opportunities-public-api/"""
from __future__ import annotations

import os
from datetime import datetime, timedelta
from typing import Any

import requests

from .world_portals import HEADERS, Answer, PortalFailed, checked, day, row, says_why

LABEL = "USA (SAM.gov)"
URL = "https://api.sam.gov/opportunities/v2/search"


@says_why(LABEL)
def search_sam_gov_api(keyword: str, timeout: int = 20, notes: dict[str, Any] | None = None) -> Answer:
    key = (os.getenv("SAM_GOV_API_KEY") or "").strip()
    if not key:
        raise PortalFailed("is not set up on this site yet: it needs an access key from SAM.gov")
    today = datetime.now()
    data = checked(requests.get(URL, headers=HEADERS, timeout=timeout, params={
        "api_key": key, "title": keyword.replace('"', ""), "limit": 200, "offset": 0,
        "postedFrom": (today - timedelta(days=90)).strftime("%m/%d/%Y"), "postedTo": today.strftime("%m/%d/%Y"),
    })).json()
    found = data["opportunitiesData"] or []
    if notes is not None:
        notes["available"] = int(data.get("totalRecords") or len(found))
    return [r for r in map(_row, found) if r], None


def _iso(value: Any) -> datetime | None:
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None


def _row(n: dict[str, Any]) -> dict[str, Any] | None:
    rid, title = n.get("noticeId"), " ".join(str(n.get("title") or "").split())
    if not rid or not title:
        return None
    award = n.get("award") if isinstance(n.get("award"), dict) else {}
    number, deadline = n.get("solicitationNumber") or "", _iso(n.get("responseDeadLine"))
    return row(
        "sam_gov", LABEL,
        resource_id=str(rid),
        title=title,
        reference=number,
        description=f"Solicitation number {number}" if number else "",  # the API gives the text as a second address to ask
        contracting_authority=str(n.get("fullParentPathName") or "US Federal Government").replace(".", " > "),
        location="United States",
        estimated_value_eur=str(award.get("amount") or ""),
        procedure=n.get("type") or "",
        notice_type=n.get("type") or "",
        submission_deadline=day(deadline, with_time=True),
        date_published=day(_iso(n.get("postedDate"))),
        detail_url=n.get("uiLink") or f"https://sam.gov/opp/{rid}/view",
    )
