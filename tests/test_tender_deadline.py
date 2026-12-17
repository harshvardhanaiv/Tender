"""Colchester review 2.1: one tender deadline everywhere for a custom tender.

The form said 15 Dec, the bid draft 16 Dec, the Summary 18 Dec. The documents' date, once read, is kept with the tender
and on its Pipeline card; later runs and views use it; a form date sent again does not undo it; a new date typed on the
form is the user's correction.
"""
from __future__ import annotations

import json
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


def test_change_deadline_survives_later_runs():
    """8 Dec round 2: after "Change deadline" to 20 Dec, the next Summary put the documents' 18 Dec back."""
    from tender_app.db import get_db_connection
    row = {"source": "custom", "resource_id": RID, "title": "Colchester windows", "submission_deadline": "2026-12-15"}
    for t in ("custom_tenders", "pipeline"):
        _sql(f"DELETE FROM {t} WHERE username = %s", (U,))
    try:
        custom_tender.save(get_db_connection, U, RID, row, "")
        _sql("INSERT INTO pipeline (username, tender_key, title, source, submission_deadline) VALUES (%s, %s, %s, 'custom', %s)",
             (U, f"custom:{RID}", "Colchester windows", "2026-12-15"))
        td.record(get_db_connection, U, row, "18/12/2026 12:00")
        custom_tender.save(get_db_connection, U, RID, {"submission_deadline": "2026-12-20 12:00"}, "", correction=True)
        stored = custom_tender.load(get_db_connection, U, RID)["row"]
        assert stored["submission_deadline"] == "2026-12-20 12:00" and stored["deadline_source"] == "user", stored
        _sql("UPDATE pipeline SET submission_deadline = %s WHERE username = %s", ("2026-12-20 12:00", U))

        # the next Clarifications / Summary / bid run reads 18 Dec from the documents: the user's date stays
        got = td.record(get_db_connection, U, row, "18/12/2026 12:00")
        assert got == {"value": "2026-12-20 12:00", "source": "user", "form": "", "other_reading": "2026-12-18 12:00"}, got
        kept = td.settle(get_db_connection, U, row, "18/12/2026 12:00")
        assert kept["value"] == "2026-12-20 12:00" and kept["source"] == "user"
        assert _sql("SELECT submission_deadline FROM pipeline WHERE username = %s", (U,))[0][0] == "2026-12-20 12:00"
        # a run sending the form's first date, or the documents' date, does not move it either
        custom_tender.save(get_db_connection, U, RID, row, "")
        custom_tender.save(get_db_connection, U, RID, {"submission_deadline": "2026-12-18 12:00", "deadline_source": "documents"}, "")
        stored = custom_tender.load(get_db_connection, U, RID)["row"]
        assert stored["submission_deadline"] == "2026-12-20 12:00" and stored["deadline_source"] == "user", stored
        assert custom_tender.fill_row(row, stored)["submission_deadline"] == "2026-12-20 12:00"
        # another "Change deadline" still works
        custom_tender.save(get_db_connection, U, RID, {"submission_deadline": "2026-12-22"}, "", correction=True)
        assert custom_tender.load(get_db_connection, U, RID)["row"]["submission_deadline"] == "2026-12-22"
    finally:
        for t in ("custom_tenders", "pipeline"):
            _sql(f"DELETE FROM {t} WHERE username = %s", (U,))



def test_saved_summary_shows_the_date_kept_now():
    """Local re-test of #153, 8.3: after "Use 30 Jan 2027" a reopened Summary put the documents' 16 Jan back."""
    from tender_app.db import get_db_connection
    row = {"source": "custom", "resource_id": RID, "title": "QA deadline", "submission_deadline": "2027-01-30"}
    _sql("DELETE FROM custom_tenders WHERE username = %s", (U,))
    try:
        custom_tender.save(get_db_connection, U, RID, row, "")
        td.record(get_db_connection, U, row, "16/01/2027 12:00")
        saved = {"key_deadlines": {"submission": "16 Jan 2027, 12:00"},
                 "tender_deadline": {"value": "2027-01-16 12:00", "source": "documents", "form": "2027-01-30"}}
        # while the documents' date is in use, the saved one stands
        same = td.current_for_saved(get_db_connection, U, "custom", RID, json.loads(json.dumps(saved)))
        assert same["tender_deadline"]["source"] == "documents", same
        custom_tender.save(get_db_connection, U, RID, {"submission_deadline": "2027-01-30"}, "", correction=True)
        got = td.current_for_saved(get_db_connection, U, "custom", RID, json.loads(json.dumps(saved)))
        assert got["tender_deadline"]["source"] == "user" and got["tender_deadline"]["value"] == "2027-01-30", got
        assert got["tender_deadline"]["other_reading"] == "2027-01-16 12:00", got
        assert got["key_deadlines"]["submission"].startswith("30 Jan 2027") and "the date you set" in got["key_deadlines"]["submission"], got
        # not a custom tender: untouched
        assert td.current_for_saved(get_db_connection, U, "find_tender", "x", {"a": 1}) == {"a": 1}
    finally:
        _sql("DELETE FROM custom_tenders WHERE username = %s", (U,))

if __name__ == "__main__":
    for _name, _fn in list(globals().items()):
        if _name.startswith("test_") and callable(_fn):
            _fn()
            print("ok:", _name)
    print("ALL PASSED")
