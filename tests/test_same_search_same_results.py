"""Re-test 4 Dec, batch A: the same search gives the same tenders on every run, a finished live Find a Tender check only adds or
updates them, one portal has one name, and the live check stops at 30 s showing the real time it took.

Run: python tests/test_same_search_same_results.py"""
import os
import sys
import time
import unittest

os.environ.setdefault("ENABLE_SCHEDULERS", "0")
os.environ.setdefault("ENABLE_EMAIL_SCHEDULER", "0")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tender_app.notice_merge import merge_copies  # noqa: E402


def _row(**kw):
    return {"source": "find_tender", "source_label": "Find a Tender (UK)", "resource_id": "", "detail_url": "", "title": "Boiler Replacement",
            "contracting_authority": "North East London NHS", "description": "", "location": "", "submission_deadline": "", **kw}


def test_live_and_saved_copy_become_one_row_with_the_saved_place():
    live = _row(resource_id="071856-2026", detail_url="https://www.find-tender.service.gov.uk/Notice/071856-2026", description="live text")
    saved = _row(resource_id="ocds-h6vhtk-0001", detail_url="https://www.find-tender.service.gov.uk/Notice/071856-2026",
                 title="Boiler replacement (updated)", location="Kent, UKJ4", submission_deadline="04/12/2026 12:00:00",
                 description="saved text")
    out = merge_copies([live, saved])
    assert len(out) == 1, out
    assert out[0]["resource_id"] == "071856-2026" and out[0]["description"] == "live text", "the live copy wins"
    assert out[0]["location"] == "Kent, UKJ4" and out[0]["submission_deadline"].startswith("04/12/2026"), "and takes what it lacks"
    assert live["location"] == "", "the rows given are not changed: they are shared between polls"


def test_same_title_from_two_buyers_is_two_notices():
    a = _row(resource_id="1", contracting_authority="North East London NHS")
    b = _row(resource_id="2", contracting_authority="Kent County Council")
    assert len(merge_copies([a, b])) == 2
    # a copy that names no buyer is the same notice
    assert len(merge_copies([a, _row(resource_id="3", contracting_authority="")])) == 1


def test_one_name_per_portal_and_saved_address_keeps_the_year():
    from tender_app import tender_index as ti
    assert ti.fat_notice_url("115369-2026", "ocds-h6vhtk-0510f8").endswith("/Notice/115369-2026")
    assert ti.fat_notice_url("abc-1", "ocds-h6vhtk-0510f8").endswith("/procurement/ocds-h6vhtk-0510f8")


def test_find_a_tender_stops_at_30_seconds_and_shows_the_whole_wait():
    from etenders_scraper.sources import progressive_search as ps
    assert "find_tender" in ps.QUICK_PORTALS and ps.quick_limit("find_tender") == 30
    assert ps.full_list_budget("find_tender") == 30 and ps.full_list_budget("find_tender", 3) == 30
    now = time.monotonic()
    sources = {"find_tender": {"label": "Find a Tender (UK)", "type": "find_tender"}}
    job = ps.SearchJob(job_id="zz-30s", query="zz", scope="find_tender", status="loading", rows=[], meta={
        "errors": {"find_tender": "Find a Tender is limiting requests (HTTP 429)"}, "source_progress": {"find_tender": "complete"},
        "source_counts": {}, "_first_asked": {"find_tender": now - 25}, "_portal_times": {"find_tender": {"start": now - 25}}})
    with job.lock:
        ps._schedule_auto_retries(job, sources)  # a 60 s pause cannot fit inside the 30 s: no automatic try
    assert job.meta["source_progress"]["find_tender"] == "complete"
    shown = ps.build_portal_results({**job.meta, "_first_asked": {"find_tender": now - 111},
                               "_portal_times": {"find_tender": {"start": now - 4.3, "end": now}}}, [], sources, now=now)
    assert 110_000 <= shown["find_tender"]["durationMs"] <= 112_000, shown["find_tender"]["durationMs"]


def test_saved_notice_stays_after_the_live_check_finishes():
    import server
    from server import create_app
    from etenders_scraper.sources import progressive_search as ps
    from tender_app import tender_index
    saved = [{"source": "find_tender", "source_label": "Find a Tender", "resource_id": "ocds-zz-green-park",
              "title": "Zzgreenpark Primary School Boiler Replacement", "description": "", "contracting_authority": "Kent County Council",
              "status": "Active", "location": "Kent", "detail_url": "https://www.find-tender.service.gov.uk/Notice/000001-2026",
              "from_saved": True}]
    live = [{"source": "find_tender", "source_label": "Find a Tender (UK)", "resource_id": "000002-2026", "title": "Zzgreenpark other boiler works",
             "description": "", "contracting_authority": "Essex County Council", "status": "Active", "location": "Essex",
             "detail_url": "https://www.find-tender.service.gov.uk/Notice/000002-2026"}]
    real = (tender_index.stored_rows, server.upsert_tenders, server.search_tenders_db)
    tender_index.stored_rows = lambda cur, terms, sources, limit=300: [dict(r) for r in saved if r["source"] in sources]
    server.upsert_tenders = lambda rows: None
    server.search_tenders_db = lambda q, limit=500: []
    try:
        app = create_app()
        app.config["TESTING"] = True
        job = ps.SearchJob(job_id="zz-same-results", query="zzgreenpark", scope="find_tender", status="complete", rows=live,
                           meta={"errors": {}, "source_counts": {"find_tender": 1}, "source_progress": {"find_tender": "complete"},
                                 "source_timings_sec": {}, "source_totals_hint": {}, "loading_sources": [], "pending_sources": [],
                                 "total_sources_count": 1, "total": 1, "totalExact": True})
        ps._JOBS[job.job_id] = job
        server._JOB_BY_CACHE_KEY["zzgreenpark:find_tender"] = job.job_id
        c = app.test_client()
        with c.session_transaction() as s:
            s.update(logged_in=True, username="zz_same", email="zz_same@test.invalid", last_activity=time.time(), csrf_token="x")
        seen = []
        for _ in range(3):
            r = c.get("/api/search?q=zzgreenpark&scope=find_tender&progressive=1&jobId=zz-same-results")
            assert r.status_code == 200, r.status_code
            rows = r.get_json()["rows"]
            seen.append(sorted(x["resource_id"] for x in rows))
            assert {x["source_label"] for x in rows} == {"Find a Tender (UK)"}, rows
        assert seen == [["000002-2026", "ocds-zz-green-park"]] * 3, seen
    finally:
        tender_index.stored_rows, server.upsert_tenders, server.search_tenders_db = real
        ps._JOBS.pop("zz-same-results", None)


if __name__ == "__main__":
    suite = unittest.TestSuite(unittest.FunctionTestCase(f) for n, f in list(globals().items()) if n.startswith("test_") and callable(f))
    sys.exit(not unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful())
