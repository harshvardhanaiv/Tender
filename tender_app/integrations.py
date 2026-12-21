"""Integrations: calendar (ICS) of pipeline deadlines, CSV export laid out for common CRMs, and a safe outbound webhook.

Pure helpers (no database): deadline parsing, ICS building, CSV building, webhook address checking and delivery.
"""
from __future__ import annotations

import csv
import hashlib
import io
import ipaddress
import json
import re
import secrets
import socket
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta
from typing import Any, Iterable, Optional

_MONTHS = {m: i for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], start=1)}


def parse_deadline(text: Any) -> Optional[date]:
    """The calendar day of a deadline as the portals write it: 2026-12-01, 2026-12-01T12:00:00, 01/12/2026,
    1 December 2026, Tue, 01 Dec 2026 12:00. UK day-first for slashes. None when no real date is found."""
    s = str(text or "").strip()
    if not s:
        return None
    m = re.search(r"(\d{4})-(\d{1,2})-(\d{1,2})", s)
    if m:
        return _mk(m.group(1), m.group(2), m.group(3))
    m = re.search(r"(\d{1,2})[/.](\d{1,2})[/.](\d{4})", s)
    if m:
        return _mk(m.group(3), m.group(2), m.group(1))
    m = re.search(r"(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})", s)
    if m and m.group(2)[:3].lower() in _MONTHS:
        return _mk(m.group(3), _MONTHS[m.group(2)[:3].lower()], m.group(1))
    return None


def _mk(y: Any, mo: Any, d: Any) -> Optional[date]:
    try:
        return date(int(y), int(mo), int(d))
    except ValueError:
        return None


def _ics_escape(text: Any) -> str:
    s = str(text or "").replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,")
    return re.sub(r"\r\n|\r|\n", "\\\\n", s)


def _fold(line: str) -> str:
    """RFC 5545 line folding at 75 octets, never splitting a multi-byte character."""
    raw = line.encode("utf-8")
    if len(raw) <= 75:
        return line
    out, cur, size = [], "", 0
    for ch in line:
        n = len(ch.encode("utf-8"))
        if size + n > (75 if not out else 74):
            out.append(cur)
            cur, size = ch, n
        else:
            cur += ch
            size += n
    out.append(cur)
    return "\r\n ".join(out)


def build_ics(rows: Iterable[dict], now: Optional[datetime] = None, name: str = "Tender deadlines") -> str:
    """All-day events for every row with a readable deadline, in a stable order. Rows are pipeline-style dicts; a row with
    "summary" and "description" (a request for quote's reply-by date) uses them as given."""
    now = now or datetime.utcnow()
    stamp = now.strftime("%Y%m%dT%H%M%SZ")
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Civenta//Tender deadlines//EN", "CALSCALE:GREGORIAN",
             "METHOD:PUBLISH", "X-WR-CALNAME:" + _ics_escape(name)]
    for r in rows:
        day = parse_deadline(r.get("submission_deadline"))
        if not day:
            continue
        key = str(r.get("tender_key") or r.get("title") or "")
        uid = hashlib.sha1(key.encode("utf-8")).hexdigest() + "@civenta"
        desc = " | ".join(x for x in (
            str(r.get("contracting_authority") or ""), "Stage: " + str(r.get("stage") or "watching"),
            ("Value: " + str(r["estimated_value"])) if r.get("estimated_value") else "",
            ("Portal: " + str(r["source"])) if r.get("source") else "") if x)
        if r.get("description"):
            desc = str(r["description"])
        summary = str(r["summary"])[:170] if r.get("summary") else "Tender deadline: " + str(r.get("title") or key)[:150]
        lines += ["BEGIN:VEVENT", "UID:" + uid, "DTSTAMP:" + stamp,
                  "DTSTART;VALUE=DATE:" + day.strftime("%Y%m%d"),
                  "DTEND;VALUE=DATE:" + (day + timedelta(days=1)).strftime("%Y%m%d"),
                  "SUMMARY:" + _ics_escape(summary),
                  "DESCRIPTION:" + _ics_escape(desc), "TRANSP:TRANSPARENT", "END:VEVENT"]
    lines.append("END:VCALENDAR")
    return "\r\n".join(_fold(l) for l in lines) + "\r\n"


# ── CSV ──────────────────────────────────────────────────────────────────────────────────────────────────────────
# column title -> pipeline field. HubSpot deals, Salesforce opportunities and Pipedrive deals each import by header name.
_FORMATS = {
    "generic": [("Title", "title"), ("Buyer", "contracting_authority"), ("Portal", "source"), ("Deadline", "submission_deadline"),
                ("Estimated value", "estimated_value"), ("Stage", "stage"), ("Fit score", "fit_score"), ("Notes", "notes"),
                ("Tender key", "tender_key"), ("Assigned to", "assignee"), ("Shared by", "added_by")],
    "hubspot": [("Deal Name", "title"), ("Deal Stage", "stage"), ("Amount", "_amount"), ("Close Date", "_close"),
                ("Description", "_description"), ("Pipeline", "_pipeline_name")],
    "salesforce": [("Name", "title"), ("StageName", "_sf_stage"), ("Amount", "_amount"), ("CloseDate", "_close"),
                   ("Description", "_description"), ("LeadSource", "_lead_source")],
    "pipedrive": [("Title", "title"), ("Organization", "contracting_authority"), ("Value", "_amount"), ("Stage", "stage"),
                  ("Expected close date", "_close"), ("Note", "_description")],
}
FORMAT_NAMES = tuple(_FORMATS)
_SF_STAGE = {"watching": "Prospecting", "bidding": "Proposal/Price Quote", "submitted": "Negotiation/Review",
             "won": "Closed Won", "lost": "Closed Lost"}


def _amount(text: Any) -> str:
    """The first number in a value like '£1,250,000' or '1.2m'; empty when there is none."""
    s = str(text or "").lower().replace(",", "")
    m = re.search(r"(\d+(?:\.\d+)?)\s*(k|m|bn)?", s)
    if not m:
        return ""
    n = float(m.group(1)) * {"k": 1e3, "m": 1e6, "bn": 1e9}.get(m.group(2) or "", 1)
    return str(int(round(n)))


def _safe_cell(value: Any) -> str:
    """Spreadsheet formula injection guard: a cell that would start a formula is prefixed with an apostrophe."""
    s = "" if value is None else str(value)
    return "'" + s if s[:1] in ("=", "+", "-", "@", "\t", "\r") else s


def build_csv(rows: Iterable[dict], fmt: str = "generic") -> str:
    cols = _FORMATS.get(fmt) or _FORMATS["generic"]
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\r\n")
    w.writerow([c[0] for c in cols])
    for r in rows:
        day = parse_deadline(r.get("submission_deadline"))
        extra = {
            "_amount": _amount(r.get("estimated_value")),
            "_close": day.isoformat() if day else "",
            "_description": " | ".join(x for x in (str(r.get("contracting_authority") or ""), str(r.get("source") or ""),
                                                   str(r.get("notes") or "")) if x),
            "_pipeline_name": "Tenders",
            "_sf_stage": _SF_STAGE.get(str(r.get("stage") or "watching"), "Prospecting"),
            "_lead_source": "Civenta tender search",
        }
        w.writerow([_safe_cell(extra[f] if f.startswith("_") else r.get(f)) for _, f in cols])
    return "﻿" + buf.getvalue()


# ── Webhook ──────────────────────────────────────────────────────────────────────────────────────────────────────
def new_token() -> str:
    return secrets.token_urlsafe(24)


def _public_ip(ip: str) -> bool:
    try:
        a = ipaddress.ip_address(ip)
    except ValueError:
        return False
    return not (a.is_private or a.is_loopback or a.is_link_local or a.is_multicast or a.is_reserved or a.is_unspecified)


def check_webhook_url(url: Any, resolve=socket.getaddrinfo) -> Optional[str]:
    """None when the address is safe to send to, else a plain-words reason. https on the default port only, no
    credentials in the address, and every address the name resolves to must be public (no localhost / LAN / metadata)."""
    s = str(url or "").strip()
    if len(s) > 500:
        return "That address is too long."
    p = urllib.parse.urlparse(s)
    if p.scheme != "https":
        return "Use an https:// address."
    if not p.hostname or p.username or p.password:
        return "That does not look like a valid address."
    try:
        port = p.port
    except ValueError:
        return "That does not look like a valid address."
    if port not in (None, 443):
        return "Only the standard https port is allowed."
    try:
        infos = resolve(p.hostname, 443, proto=socket.IPPROTO_TCP)
    except OSError:
        return "We could not find that address."
    ips = {i[4][0] for i in infos}
    if not ips or not all(_public_ip(ip) for ip in ips):
        return "That address points at a private network, which is not allowed."
    return None


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):  # a redirect could lead somewhere check_webhook_url never saw
        return None


def post_json(url: str, payload: dict, timeout: float = 8.0, opener=None) -> tuple[bool, str]:
    err = check_webhook_url(url)
    if err:
        return False, err
    data = json.dumps(payload, default=str).encode("utf-8")
    req = urllib.request.Request(url, data=data, method="POST",
                                 headers={"Content-Type": "application/json", "User-Agent": "Civenta-Webhook/1"})
    try:
        with (opener or urllib.request.build_opener(_NoRedirect)).open(req, timeout=timeout) as resp:
            return (200 <= resp.status < 300), f"HTTP {resp.status}"
    except urllib.error.HTTPError as e:
        return False, f"The receiving service answered HTTP {e.code}."
    except Exception:
        return False, "We could not reach that address."
