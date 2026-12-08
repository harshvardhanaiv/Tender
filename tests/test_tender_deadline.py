"""Colchester review 2.1: one tender deadline everywhere for a custom tender.

The form said 15 Dec, the bid draft 16 Dec, the Summary 18 Dec. The documents' date, once read, is kept with the tender
and on its Pipeline card; later runs and views use it; a form date sent again does not undo it; a new date typed on the
form is the user's correction.
"""
from __future__ import annotations

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tender_app import clarify_facts, custom_tender, tender_deadline as td  # noqa: E402

U = "zz_deadline_probe"
RID = "custom-1765111111111"


def test_reading_dates():
    assert td.from_text("12:00 noon on 18th December 2026") == "2026-12-18 12:00"
    assert td.from_text("18/12/2026 at 2pm") == "2026-12-18 14:00"
    assert td.from_text("Tuesday 16 Dec 2026, 14:00") == "2026-12-16 14:00"
    assert td.from_text("See tender notice") == ""
    assert td.from_stage1({"date": "18/12/2026", "time": "12:00 noon"}) == "2026-12-18 12:00"
    assert td.from_stage1({"date": "NOT STATED"}) == ""


def test_fact_sheet_uses_documents_not_form():
    row = {"source": "custom", "submission_deadline": "2026-12-15"}
    sheet = clarify_facts.build_fact_sheet(None, {"tender_deadline": [{"value": "18/12/2026 12:00", "source": "ITT 3.1"}]}, row)
    assert td.from_fact_sheet(sheet) == "2026-12-18 12:00"
    only_form = clarify_facts.build_fact_sheet(None, {}, row)
    assert td.from_fact_sheet(only_form) == ""
    assert clarify_facts.form_clashes(sheet)  # the clash is shown to the user


def _sql(q, a=()):
    from tender_app.db import get_db_connection
    conn = get_db_connection()
    cur = conn.cursor()
    cur.execute(q, a)
    rows = cur.fetchall() if cur.description else None
    conn.commit()
    cur.close()
    conn.close()
    return rows


def test_kept_with_tender_and_pipeline():
    from tender_app.db import get_db_connection
    row = {"source": "custom", "resource_id": RID, "title": "Colchester windows", "submission_deadline": "2026-12-15"}
    for t in ("custom_tenders", "pipeline"):
        _sql(f"DELETE FROM {t} WHERE username = %s", (U,))
    try:
        custom_tender.save(get_db_connection, U, RID, row, "")
        _sql("INSERT INTO pipeline (username, tender_key, title, source, submission_deadline) VALUES (%s, %s, %s, 'custom', %s)",
             (U, f"custom:{RID}", "Colchester windows", "2026-12-15"))

        got = td.record(get_db_connection, U, row, "18/12/2026 12:00")
        assert got == {"value": "2026-12-18 12:00", "source": "documents", "form": "2026-12-15 23:59"}
        assert _sql("SELECT submission_deadline FROM pipeline WHERE username = %s", (U,))[0][0] == "2026-12-18 12:00"

        # every run sends the form's date again: the documents' date stays
        custom_tender.save(get_db_connection, U, RID, row, "")
        stored = custom_tender.load(get_db_connection, U, RID)["row"]
        assert stored["submission_deadline"] == "2026-12-18 12:00" and stored["form_deadline"] == "2026-12-15"
        assert custom_tender.fill_row(row, stored)["submission_deadline"] == "2026-12-18 12:00"

        # a later run that reads another day does not move it; the other reading is reported
        kept = td.settle(get_db_connection, U, row, "16/12/2026 12:00")
        assert kept["value"] == "2026-12-18 12:00" and kept["other_reading"] == "2026-12-16 12:00"

        # a new date typed on the form is the user's correction
        custom_tender.save(get_db_connection, U, RID, {**row, "submission_deadline": "2026-12-20"}, "")
        stored = custom_tender.load(get_db_connection, U, RID)["row"]
        assert stored["submission_deadline"] == "2026-12-20" and "deadline_source" not in stored

        # not a custom tender: nothing kept
        assert td.record(get_db_connection, U, {"source": "find_tender", "resource_id": "x"}, "18/12/2026") is None
    finally:
        for t in ("custom_tenders", "pipeline"):
            _sql(f"DELETE FROM {t} WHERE username = %s", (U,))
