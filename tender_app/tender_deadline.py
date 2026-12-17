"""One tender deadline everywhere (Colchester review 2.1).

A custom tender showed four dates: the Pipeline "Closes 2026-12-15" (the form), the details panel "Ends 16 Dec 2026"
(the bid draft's reading of the documents), the Summary "18 December" (the Summary's own reading) and History "No
deadline stated". The rule now: the date the tender documents give wins over the one typed on the form, and once a run
has read it from the documents it is kept with the tender (custom_tenders) and copied to the Pipeline card, so every
view and every later run shows that one date. The form date is kept as form_deadline so the clash can be shown.
"""
from __future__ import annotations

import re
from typing import Any, Callable

from tender_app.clarify_facts import FORM, NOTICE, parse_when

DOCUMENTS = "documents"
# 8 Dec round 2: a date the user set with "Change deadline" wins over every later reading of the documents
USER = "user"


def iso(value: Any) -> str:
    """'18 December 2026 12:00', '18/12/2026 12:00', '2026-12-18T12:00' -> '2026-12-18 12:00' (UK time); '' when unreadable."""
    d = parse_when(value, False)
    return d.strftime("%Y-%m-%d %H:%M") if d else ""


def from_fact_sheet(sheet: dict | None) -> str:
    """The tender deadline the documents give (not the form, not the notice): the latest when they give several."""
    vals = ((sheet or {}).get("tender_deadline") or {}).get("values") or []
    days = sorted(d for d in (iso(v.get("value")) for v in vals
                              if FORM not in str(v.get("source")) and NOTICE not in str(v.get("source"))) if d)
    return days[-1] if days else ""


def from_stage1(sd: Any) -> str:
    """The Summary's / bid draft's {"date": "DD/MM/YYYY", "time": "12:00 noon"} as one date."""
    if not isinstance(sd, dict):
        return ""
    date = str(sd.get("date") or "").strip()
    if not date or re.search(r"not stated|null|n/a", date, re.I):
        return ""
    tm = str(sd.get("time") or "")
    m = re.search(r"(\d{1,2})[:.](\d{2})", tm)
    hh, mm = (int(m.group(1)), int(m.group(2))) if m else ((12, 0) if re.search(r"noon", tm, re.I) else (None, None))
    if hh is not None and re.search(r"p\.?m", tm, re.I) and hh < 12:
        hh += 12
    got = from_text(date + (f" {hh:02d}:{mm:02d}" if hh is not None else ""))
    return got


_DAY = re.compile(r"(\d{4}-\d{2}-\d{2}|\d{1,2}/\d{1,2}/(?:\d{4}|\d{2})(?!\d)|\d{1,2}(?:st|nd|rd|th)?\s+(?:January|February|March|April|May|June|"
                  r"July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\.?,?\s+(?:\d{4}|\d{2})(?!\d))", re.I)
_TIME = re.compile(r"\b(\d{1,2})[:.](\d{2})\s*(a\.?m|p\.?m)?|\b(\d{1,2})\s*(a\.?m|p\.?m)\b|\b(noon|midday)\b", re.I)


def from_text(text: Any) -> str:
    """A deadline written out ("12:00 noon on 18th December 2026", "18/12/2026 at 2pm") as one date; '' when none."""
    t = str(text or "")
    day = _DAY.search(t)
    if not day:
        return ""
    d = re.sub(r"(\d)(st|nd|rd|th)", r"\1", day.group(1), flags=re.I).replace(",", "").replace(".", "")
    d = re.sub(r"\bSept\b", "Sep", d, flags=re.I)
    m = _TIME.search(t[:day.start()] + " " + t[day.end():])
    hh = mm = None
    if m:
        if m.group(6):
            hh, mm = 12, 0
        else:
            hh, mm = int(m.group(1) or m.group(4)), int(m.group(2) or 0)
            ampm = (m.group(3) or m.group(5) or "").lower()
            if ampm.startswith("p") and hh < 12:
                hh += 12
            elif ampm.startswith("a") and hh == 12:
                hh = 0
    d = re.sub(r"^(\d{1,2}/\d{1,2}/)(\d{2})$", r"\g<1>20\2", d)  # "18/12/26"
    d = re.sub(r"(\s)(\d{2})$", r"\g<1>20\2", d)  # "18th December 26" (Colchester ITT timetable)
    if re.match(r"\d{4}-", d) or "/" in d:
        return iso(d + (f" {hh:02d}:{mm:02d}" if hh is not None else ""))
    parts = d.split()
    month = parts[1][:3].title()
    return iso(f"{parts[0]} {month} {parts[2]}" + (f" {hh:02d}:{mm:02d}" if hh is not None else ""))


def shown(value: str) -> str:
    from tender_app.clarify_facts import show_when
    return show_when(parse_when(value)) or value


def resolved(stored_row: dict | None) -> dict[str, str]:
    """{"value", "source", "form"} as kept with the tender: the documents' date when one was read, else the form's."""
    row = stored_row or {}
    if row.get("deadline_source") == USER and row.get("submission_deadline"):
        return {"value": row["submission_deadline"], "source": USER, "form": ""}
    if row.get("deadline_source") == DOCUMENTS and row.get("submission_deadline"):
        return {"value": row["submission_deadline"], "source": DOCUMENTS, "form": row.get("form_deadline") or ""}
    return {"value": row.get("submission_deadline") or "", "source": "form" if row.get("submission_deadline") else "",
            "form": row.get("submission_deadline") or ""}


def record(connect: Callable, username: str, row: dict | None, found: str) -> dict[str, str] | None:
    """Keep the documents' deadline with a custom tender and on its Pipeline card. Returns what every view should show
    ({"value", "source", "form"}), or None for a tender that is not custom or when the documents gave no date."""
    from tender_app import custom_tender
    row = row or {}
    rid = str(row.get("resource_id") or "")
    if row.get("source") != "custom" or not rid.startswith("custom-") or not username:
        return None
    value = iso(found)
    if not value:
        return None
    stored = custom_tender.load(connect, username, rid)["row"]
    if stored.get("deadline_source") == USER and stored.get("submission_deadline"):
        # the user's correction stays; this reading is only reported (round 2: a Summary run put 18 Dec back)
        _pipeline_date(connect, username, rid, stored["submission_deadline"])
        out = {"value": stored["submission_deadline"], "source": USER, "form": ""}
        if iso(stored["submission_deadline"]) != value:
            out["other_reading"] = value
        return out
    form = stored.get("form_deadline") if stored.get("deadline_source") == DOCUMENTS else stored.get("submission_deadline")
    form = form or row.get("submission_deadline") or ""
    custom_tender.save(connect, username, rid, {"submission_deadline": value, "form_deadline": form,
                                                 "deadline_source": DOCUMENTS}, "")
    _pipeline_date(connect, username, rid, value)
    return {"value": value, "source": DOCUMENTS, "form": iso(form) or str(form)}


def _pipeline_date(connect: Callable, username: str, rid: str, value: str) -> None:
    conn = connect()
    try:
        cur = conn.cursor()
        cur.execute("UPDATE pipeline SET submission_deadline = %s WHERE username = %s AND tender_key = %s",
                    (value, username, f"custom:{rid}"))
        conn.commit()
        cur.close()
    except Exception as e:  # the Pipeline card is a copy; the tender keeps the date either way
        print("tender_deadline: pipeline not updated:", e)
    finally:
        conn.close()


def current_for_saved(connect: Callable, username: str, source: str, resource_id: str, saved: dict | None) -> dict | None:
    """A saved Summary of a custom tender, with the deadline kept with the tender now, not the one kept when it was made
    (local re-test 8.3: after "Use 30 Jan 2027" a reopened Summary put the documents' 16 Jan back). Returns `saved`."""
    from tender_app import custom_tender
    if not isinstance(saved, dict) or source != "custom" or not str(resource_id).startswith("custom-") or not username:
        return saved
    kept = resolved(custom_tender.load(connect, username, str(resource_id))["row"])
    if kept["source"] not in (DOCUMENTS, USER):
        return saved
    old = saved.get("tender_deadline") if isinstance(saved.get("tender_deadline"), dict) else {}
    dl = dict(kept)
    if old.get("source") == DOCUMENTS and kept["source"] == USER and iso(old.get("value")) and iso(old.get("value")) != iso(kept["value"]):
        dl["other_reading"] = iso(old.get("value"))
    saved["tender_deadline"] = dl
    kd = saved.get("key_deadlines") if isinstance(saved.get("key_deadlines"), dict) else None
    if kd is not None and kept["source"] == USER:
        kd["submission"] = shown(kept["value"]) + (
            f" (the date you set; the documents say {shown(dl['other_reading'])})" if dl.get("other_reading") else "")
    return saved


def settle(connect: Callable, username: str, row: dict | None, own: str) -> dict[str, str] | None:
    """For a run that read the deadline itself (Summary, bid draft): the date already kept from the documents stays the
    one shown (own reading kept as other_reading when it differs), else this run's reading is kept."""
    from tender_app import custom_tender
    row = row or {}
    rid = str(row.get("resource_id") or "")
    if row.get("source") != "custom" or not rid.startswith("custom-") or not username:
        return None
    kept = resolved(custom_tender.load(connect, username, rid)["row"])
    if kept["source"] not in (DOCUMENTS, USER):
        return record(connect, username, row, own) if own else None
    if own and iso(own) and iso(own) != iso(kept["value"]):
        kept["other_reading"] = iso(own)
    return kept
