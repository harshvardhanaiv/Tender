"""History > Deep analysis on a custom tender said "Error: unknown tender" (8 Dec): there is no portal page to crawl, so
Deep analysis reads the files uploaded to the tender. Timetables with two-digit years ("18th December 26") are read,
and a table row's date takes that row's label, not the row above's."""
from __future__ import annotations

import base64
import io
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tender_app import deep_scrape as ds  # noqa: E402

TIMETABLE = """Procurement Timetable
Milestones | Date
Issue of PSQ/ ITT | 19th December 26
Deadline for receipt of Bidder Clarification questions | 11th December 26
Deadline for receipt of PSQ/ ITT from Bidders | 12:00 (noon) 18th December 26
Evaluation of Bids | 21st December 26 to 8th January 27
Bidder Response Document. Date of issue: 19th November 2026. Deadline for Submission: 18th December 2026.
"""


def test_timetable_dates_and_labels():
    assert ds._iso_date("18th December 26") == "2026-12-18"
    assert ds._iso_date("18 December 2026") == "2026-12-18"
    got = {(d["kind"], d["iso"]) for d in ds._deadlines(TIMETABLE)}
    assert ("submission", "2026-12-18") in got and ("clarification", "2026-12-11") in got
    assert ("submission", "2026-12-19") not in got and ("submission", "2026-12-21") not in got
    assert ("submission", "2026-11-19") not in got
    print("ok: timetable dates and labels")


def test_custom_tender_reads_its_files():
    import docx  # python-docx
    from tender_app import custom_tender, tender_files
    import server
    from tender_app.db import get_db_connection
    user, rid = "zz_deep_custom", "custom-1765000000001"
    d = docx.Document()
    for line in TIMETABLE.splitlines():
        d.add_paragraph(line)
    buf = io.BytesIO()
    d.save(buf)
    content = base64.b64encode(buf.getvalue()).decode()
    try:
        custom_tender.save(get_db_connection, user, rid, {"source": "custom", "resource_id": rid, "title": "Windows"}, "")
        tender_files.keep_files(get_db_connection, user, f"custom:{rid}", [{"filename": "ITT.docx", "content": content}])
        r = server._run_deep_scrape("custom", rid, False, username=user)
        assert r and r.get("ok"), r
        assert any(d["kind"] == "submission" and d["iso"] == "2026-12-18" for d in r["deadlines"]), r["deadlines"]
        assert server._run_deep_scrape("custom", "custom-none", False, username=user) is None
        # never another user's files
        assert server._run_deep_scrape("custom", rid, False, username="zz_someone_else") is None
    finally:
        conn = get_db_connection()
        cur = conn.cursor()
        cur.execute("DELETE FROM bid_uploads WHERE username = %s", (user,))
        cur.execute("DELETE FROM custom_tenders WHERE username = %s", (user,))
        conn.commit()
        cur.close()
        conn.close()
    print("ok: a custom tender's Deep analysis reads its uploaded files")


if __name__ == "__main__":
    test_timetable_dates_and_labels()
    test_custom_tender_reads_its_files()
    print("ALL PASSED")
