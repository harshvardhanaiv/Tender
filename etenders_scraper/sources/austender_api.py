"""AusTender: the feed of current approaches to market. It gives no closing dates; the notice has them.
https://www.data.gov.au/data/dataset/latest-approaches-to-markets-listed-on-austender"""
from __future__ import annotations

import hashlib
import re
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from typing import Any

import requests

from .nepo_open import _matches, _terms
from .world_portals import HEADERS, Answer, changed_page, checked, day, row, says_why

LABEL = "Australia AusTender"
URL = "https://www.tenders.gov.au/public_data/rss/rss.xml"


@says_why(LABEL)
def search_austender_api(keyword: str, timeout: int = 20, notes: dict[str, Any] | None = None) -> Answer:
    root = ET.fromstring(checked(requests.get(URL, headers=HEADERS, timeout=timeout)).content)
    if root.tag != "rss":
        raise changed_page()
    terms = _terms(keyword)
    return [r for r in map(_row, root.findall(".//item")) if r and _matches(r, terms)], None


def _row(item: ET.Element) -> dict[str, Any] | None:
    title = " ".join((item.findtext("title") or "").split())
    link = (item.findtext("link") or "").strip()
    if not title or not link:
        return None
    try:
        published = day(parsedate_to_datetime(item.findtext("pubDate") or ""))
    except (TypeError, ValueError):
        published = ""
    guid = (item.findtext("guid") or link).strip()
    return row(
        "austender", LABEL,
        resource_id=hashlib.md5(f"austender_{guid}".encode("utf-8")).hexdigest()[:12].upper(),
        title=title,
        description=" ".join(re.sub(r"<[^>]+>", " ", item.findtext("description") or "").split())[:2000],
        contracting_authority="Australian Government",
        location="Australia",
        procedure="Approach to market",
        date_published=published,
        detail_url=link,
    )
