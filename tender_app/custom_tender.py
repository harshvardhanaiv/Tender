"""A custom tender (pasted or uploaded, not from search), kept with the tender on the server.

Clarification spec, 7 Dec re-test: N1 (pasted text lost on a re-run from History: "scope entirely undefined"),
N3 (the deadline typed on the custom tender page was not used). The details and the pasted text are saved when the
tender is created and on every run; a run that arrives without them (a reopen from History sends only the title and
id) gets them back from here. The files are kept by the bid assistant in bid_uploads under "custom:<id>".
"""
from __future__ import annotations

import json
from typing import Any, Callable

# The details the custom tender page collects, as the row fields the rest of the app reads
ROW_FIELDS = ("title", "contracting_authority", "submission_deadline", "end_of_clarification_period",
              "estimated_value_eur", "estimated_value", "url", "detail_url", "cpv_codes", "procedure",
              # Colchester review 2.1: the deadline the documents give wins over the form's, which is kept for the clash note
              "form_deadline", "deadline_source")
_EMPTY = {"", "—", "-", "n/a", "unknown", "analyzing custom tender...", "analyzing pasted details...",
          "analyzing documents...", "custom tender", "custom tender opportunity", "custom uploaded/pasted tender opportunity"}
MAX_TEXT = 2_000_000


def blank(value: Any) -> bool:
    return str(value if value is not None else "").strip().lower() in _EMPTY


def pasted_from_row(row: dict[str, Any]) -> str:
    """The custom tender page puts the pasted text in the description; a placeholder is not text."""
    desc = str(row.get("description") or "").strip()
    return "" if blank(desc) else desc


def load(connect: Callable, username: str, resource_id: str) -> dict[str, Any]:
    """{"row": {...}, "text": "..."} as last saved, or empty."""
    if not username or not resource_id:
        return {"row": {}, "text": ""}
    conn = connect()
    try:
        cur = conn.cursor()
        cur.execute("SELECT row_json, pasted_text FROM custom_tenders WHERE username = %s AND resource_id = %s",
                    (username, str(resource_id)[:200]))
        got = cur.fetchone()
        cur.close()
    finally:
        conn.close()
    if not got:
        return {"row": {}, "text": ""}
    try:
        row = json.loads(got[0] or "{}")
    except ValueError:
        row = {}
    return {"row": row if isinstance(row, dict) else {}, "text": got[1] or ""}


def save(connect: Callable, username: str, resource_id: str, row: dict[str, Any], text: str, correction: bool = False) -> None:
    """Keep what is known now; a field or text that arrives empty never wipes a saved one. correction: the user changed
    the deadline on purpose ("Change deadline"), so their date is used even when it matches the one first typed."""
    if not username or not resource_id:
        return
    old = load(connect, username, resource_id)
    merged = dict(old["row"])
    row = dict(row or {})
    if correction and not blank(row.get("submission_deadline")):
        merged.pop("form_deadline", None)
        row["deadline_source"] = "user"  # kept, so no later reading of the documents puts their date back
        row.pop("form_deadline", None)
    elif merged.get("deadline_source") == "user":
        for k in ("submission_deadline", "deadline_source", "form_deadline"):
            row.pop(k, None)  # only another "Change deadline" replaces the user's date
    if merged.get("deadline_source") == "documents" and row.get("deadline_source") != "documents" and not blank(row.get("submission_deadline")):
        # the form's date sent again (every run sends what is on screen) leaves the documents' date in place;
        # a different date typed on the form is the user's correction and is used from now on
        from tender_app.tender_deadline import iso
        sent = iso(row["submission_deadline"]) or str(row["submission_deadline"]).strip()
        kept = {iso(merged.get(k)) or str(merged.get(k) or "").strip() for k in ("submission_deadline", "form_deadline")}
        if sent in kept:
            row.pop("submission_deadline")
        else:
            merged.pop("deadline_source", None)
            merged.pop("form_deadline", None)
    for k in ROW_FIELDS:
        if not blank(row.get(k)):
            merged[k] = row[k]
    text = (text or "").strip()[:MAX_TEXT] or old["text"]
    conn = connect()
    try:
        cur = conn.cursor()
        cur.execute(
            "INSERT INTO custom_tenders (username, resource_id, row_json, pasted_text, updated_at) "
            "VALUES (%s, %s, %s, %s, CURRENT_TIMESTAMP) ON CONFLICT (username, resource_id) DO UPDATE SET "
            "row_json = EXCLUDED.row_json, pasted_text = EXCLUDED.pasted_text, updated_at = CURRENT_TIMESTAMP",
            (username, str(resource_id)[:200], json.dumps(merged), text))
        conn.commit()
        cur.close()
    finally:
        conn.close()


def fill_row(row: dict[str, Any], stored_row: dict[str, Any]) -> dict[str, Any]:
    """The row as sent, with every blank detail taken from the saved custom tender."""
    out = dict(row)
    for k, v in (stored_row or {}).items():
        if k in ROW_FIELDS and blank(out.get(k)) and not blank(v):
            out[k] = v
    if (stored_row or {}).get("deadline_source") in ("documents", "user") and not blank(stored_row.get("submission_deadline")):
        out["submission_deadline"] = stored_row["submission_deadline"]  # the documents' or the user's date, not the form's
    return out

