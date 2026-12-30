"""The portals outside the UK and Ireland that answer a search in one go, and what to say when one of them cannot.

Live test, 30 Dec 2026: seven portals found nothing for any word and the page said "no results". Their addresses had moved,
or their pages had changed, and each one hid the failure and returned an empty list. TED, SAM.gov, CanadaBuys and AusTender
were not even asked: a search sent them to a web search engine with a two-second limit. A portal here either answers, or
says in plain words why it could not; "no results" is only for a portal that answered and had none.
"""
from __future__ import annotations

import functools
import importlib
import re
from datetime import date, datetime, timedelta
from typing import Any, Callable

import requests

# portal -> (module, function). Each function returns every row it can for the keyword, so there is no second, fuller pass.
WORLD_PORTALS = {
    "sam_gov": ("sam_gov_api", "search_sam_gov_api"),
    "canadabuys": ("canadabuys_api", "search_canadabuys_api"),
    "eu_ted": ("ted_api", "search_eu_ted_api"),
    "austender": ("austender_api", "search_austender_api"),
    "gebiz": ("gebiz_api", "search_gebiz_api"),
    "gets_nz": ("gets_api", "search_gets_api"),
    "bund": ("bund_api", "search_bund_api"),
}

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Accept-Language": "en-US,en;q=0.9",
}

Answer = tuple[list[dict[str, Any]], "str | None"]


class PortalFailed(Exception):
    """The portal did not give a usable answer. The text is what the reader sees after the portal's name."""


def search_world_portal(source_id: str, keyword: str, notes: dict[str, Any] | None = None) -> Answer:
    module, name = WORLD_PORTALS[source_id]
    return getattr(importlib.import_module(f".{module}", __package__), name)(keyword, notes=notes)


def says_why(label: str) -> Callable:
    """For a portal's search function: a failure becomes ([], "<label> <reason>"), never an empty answer without one.
    The reason never carries the exception's own text: that can hold the address asked, with an access key in it."""
    def wrap(search: Callable[..., Answer]) -> Callable[..., Answer]:
        @functools.wraps(search)
        def run(keyword: str, *args: Any, **kwargs: Any) -> Answer:
            try:
                return search((keyword or "").strip(), *args, **kwargs)
            except PortalFailed as exc:
                why = str(exc)
            except requests.Timeout:
                why = "did not answer in time"
            except requests.RequestException:
                why = "could not be reached"
            except Exception as exc:  # noqa: BLE001 - whatever went wrong, the reader is told the portal was not read
                print(f"[{label}] answer could not be read: {type(exc).__name__}", flush=True)
                why = "sent an answer that could not be read"
            return [], f"{label} {why}"
        return run
    return wrap


def checked(resp: requests.Response) -> requests.Response:
    """The response, when the portal answered the request; otherwise the reason it did not."""
    if resp.status_code == 200:
        return resp
    text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", resp.text[:20000]))
    # AusTender, 24 Dec 2026 to 3 Jan 2027: "... will be offline from 5pm Thursday 24 December 2026 until 5pm Sunday 3 January 2027 AEDT"
    planned = re.search(r"\boffline\b.{0,80}?\buntil\s+(.{4,60}?\b20\d\d)\b", text, re.I)
    if planned:
        raise PortalFailed(f"is switched off by its owner until {planned.group(1).strip()}")
    if resp.status_code == 429:
        raise PortalFailed("is limiting requests from this server (HTTP 429)")
    if resp.status_code in (401, 403):
        raise PortalFailed(f"refused the request (HTTP {resp.status_code})")
    raise PortalFailed(f"answered with an error (HTTP {resp.status_code})")


def changed_page() -> PortalFailed:
    return PortalFailed("has changed its page, so its tenders could not be read")


def old_undated_copy(r: dict[str, Any]) -> bool:
    """True for a notice saved from one of these portals, with no closing date and not seen for 30 days. Those were listed as open
    beside the live answer (30 Dec: nine for "software" from GETS, the six opened had all closed). One still open is found live."""
    if r.get("source") not in WORLD_PORTALS or re.search(r"\d", str(r.get("submission_deadline") or "")):
        return False
    try:
        seen = datetime.fromisoformat(str(r.get("stored_at") or ""))
    except ValueError:
        return False
    return datetime.now(seen.tzinfo) - seen > timedelta(days=30)


def day(value: datetime | date | None, with_time: bool = False) -> str:
    """The date form the other portals use, which the days-left column reads."""
    return value.strftime("%d/%m/%Y %H:%M" if with_time else "%d/%m/%Y") if value else ""


def when(text: str, *formats: str) -> datetime | None:
    """The first of `formats` that fits, with runs of spaces read as one."""
    text = " ".join(str(text or "").split())
    for fmt in formats:
        try:
            return datetime.strptime(text, fmt)
        except ValueError:
            continue
    return None


def row(source_id: str, label: str, **fields: Any) -> dict[str, Any]:
    """A result row. A portal that gives no value or no deadline says so in the words the page knows."""
    out = {
        "description": "", "contracting_authority": "", "estimated_value_eur": "N/A", "cpv_codes": "N/A", "procedure": "",
        "procurement_type": "", "submission_deadline": "", "date_published": "", "location": "",
        "source": source_id, "source_label": label, "confidence": "high", "source_type_label": "Direct Portal API",
    }
    out.update({k: v for k, v in fields.items() if v not in (None, "")})
    out["submission_deadline"] = out["submission_deadline"] or "See official notice"
    return out
