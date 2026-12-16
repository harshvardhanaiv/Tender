"""16 Dec local re-test.

1. Saving a tender's files twice at the same moment (the page's debounced sync and its load-from-server sync) gave
   PUT /api/bid-uploads a 500: both saves deleted, then both inserted, and the second hit bid_uploads_pkey.
2. Clarifications said "The sources give different deadlines" for two entries with the same date: the AI's
   '2027-01-16T00:00' (a date with no time) and the documents' '16 January 2027' were keyed apart.
Run: python tests/test_dec16_local_retest.py
"""
from __future__ import annotations

import os
import sys
import threading
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tender_app import clarify_facts as cf  # noqa: E402


def _window(form_value: str, doc_value: str) -> dict:
    sheet = cf.build_fact_sheet(None, {"clarification_deadline": [{"value": doc_value, "source": "ITT p3"}]},
                                {"source": "custom", "end_of_clarification_period": form_value})
    return cf.clarification_window(sheet)


def test_same_date_written_two_ways_is_one_deadline():
    for form, doc in (("2027-01-16T00:00", "16 January 2027"), ("2027-01-16T00:00:00", "16/01/2027"),
                      ("2027-01-16", "16th January 2027")):
        w = _window(form, doc)
        assert not w["deadline_conflict"], (form, doc, w["deadlines"])
        assert [d["when"] for d in w["deadlines"]] == ["16 Jan 2027 (no time stated)"], w["deadlines"]
    print("ok: one date written two ways is one deadline")


def test_real_differences_are_still_shown():
    w = _window("2027-01-16T00:00", "18 January 2027")
    assert w["deadline_conflict"] and len(w["deadlines"]) == 2, w["deadlines"]
    w = _window("16 January 2027 12:00", "16 January 2027 17:00")
    assert w["deadline_conflict"] and len(w["deadlines"]) == 2, w["deadlines"]
    # a date alone and a timed deadline on that day stay one deadline (the timed one)
    w = _window("2027-01-16T00:00", "16 January 2027 12:00")
    assert not w["deadline_conflict"] and [d["when"] for d in w["deadlines"]] == ["16 Jan 2027, 12:00"], w["deadlines"]
    print("ok: different dates or times still disagree")


class _SlowCommit:
    """A connection whose commit waits until told to go, so a second save runs while this one is still open."""

    def __init__(self, conn, go: threading.Event, holding: threading.Event):
        self._conn, self._go, self._holding = conn, go, holding

    def cursor(self):
        return self._conn.cursor()

    def commit(self):
        self._holding.set()
        self._go.wait(10)
        self._conn.commit()

    def close(self):
        self._conn.close()


def test_two_saves_at_once_do_not_fail():
    import server  # noqa: F401  (creates the tables)
    from tender_app import tender_files
    from tender_app.db import get_db_connection
    user, key = "zz_dec16_uploads", "custom:custom-1765900000001"
    files = [{"filename": "ITT.pdf", "content": "QUJD"}, {"filename": "Spec.pdf", "content": "REVG"}]
    go, holding = threading.Event(), threading.Event()
    errors: list[BaseException] = []

    def first():
        try:
            tender_files.keep_files(lambda: _SlowCommit(get_db_connection(), go, holding), user, key, files, replace=True)
        except BaseException as e:  # noqa: BLE001
            errors.append(e)

    def second():
        try:
            tender_files.keep_files(get_db_connection, user, key, files, replace=True)
        except BaseException as e:  # noqa: BLE001
            errors.append(e)

    try:
        a = threading.Thread(target=first)
        a.start()
        assert holding.wait(10), "first save never reached its commit"
        b = threading.Thread(target=second)
        b.start()
        time.sleep(0.5)  # the second save is now waiting on the first one's rows
        go.set()
        a.join(15)
        b.join(15)
        assert not errors, errors
        kept = tender_files.load_files(get_db_connection, user, key)
        assert sorted(f["filename"] for f in kept) == ["ITT.pdf", "Spec.pdf"], kept
    finally:
        go.set()
        conn = get_db_connection()
        cur = conn.cursor()
        cur.execute("DELETE FROM bid_uploads WHERE username = %s", (user,))
        conn.commit()
        cur.close()
        conn.close()
    print("ok: two saves at once keep the files and raise nothing")


if __name__ == "__main__":
    test_same_date_written_two_ways_is_one_deadline()
    test_real_differences_are_still_shown()
    test_two_saves_at_once_do_not_fail()
    print("ALL PASSED")
