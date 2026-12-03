"""Run: python tests/test_search_late_results.py   (plain asserts; no network).

Live, 3 Dec 2026, "software": the search finished showing 629 tenders while the server later held 1,179, and the count had
fallen from 900 on the way.

  * a portal given up on whose request is still out is reported in meta["late_pending"], so the page goes on asking;
  * it leaves that list once it answers, and its rows are there;
  * saved Find a Tender notices already shown stay when the live portal finishes with fewer."""
import os
import sys
import threading
import time
from pathlib import Path

os.environ.setdefault("ENABLE_SCHEDULERS", "0")
os.environ.setdefault("ENABLE_EMAIL_SCHEDULER", "0")
sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_progressive_search_status as base  # noqa: E402  (the fake portals and helpers; it also shortens the time limits)

ps = base.ps


def test_a_portal_still_out_is_reported_until_it_answers():
    ps.AUTO_RETRY = False
    fk = base.Fakes().everyone_answers()
    gate = threading.Event()
    fk.first["procontract"] = lambda kw, notes: (gate.wait(20) and None) or (base.rows("procontract", 3), None)
    job = base.start("late answer")
    try:
        base.wait_for(lambda: base.finished(job), what="the watchdog to give up")
        _, meta, status = base.snap(job)
        assert status == "complete" and meta["late_pending"] == ["procontract"], meta["late_pending"]
    finally:
        gate.set()
    base.wait_for(lambda: not base.snap(job)[1]["late_pending"], what="the late answer")
    ft = base.result(job, "procontract")
    assert (ft["status"], ft["count"], ft["late"]) == ("ok", 3, True), ft


def test_a_stopped_search_waits_for_nothing():
    ps.AUTO_RETRY = False
    fk = base.Fakes().everyone_answers()
    gate = threading.Event()
    fk.first["procontract"] = lambda kw, notes: (gate.wait(20) and None) or ([], None)
    job = base.start("late stopped")
    try:
        base.wait_for(lambda: base.finished(job), what="the watchdog to give up")
        ps.stop_all_search(job.job_id)
        assert base.snap(job)[1]["late_pending"] == []
    finally:
        gate.set()


def test_saved_notices_stay_when_the_live_portal_finishes():
    import server
    from tender_app import tender_index

    def row(n, **extra):
        return {"source": "find_tender", "source_label": "Find a Tender", "resource_id": f"zz-late-{n}",
                "title": f"Saved data analytics framework {n}", "description": "", "contracting_authority": f"Zz Council {n}",
                "status": "Active", "detail_url": f"https://example.test/zz-late-{n}", **extra}

    real = (tender_index.stored_rows, server.upsert_tenders, server.search_tenders_db)
    tender_index.stored_rows = lambda cur, terms, sources, limit=300: [row(n, from_saved=True) for n in (1, 2, 3)] if "find_tender" in sources else []
    server.upsert_tenders = lambda rows: None
    server.search_tenders_db = lambda q, limit=500: []
    key = "zz late saved:find_tender"
    job = ps.SearchJob(job_id="zz-late-saved", query="zz late saved", scope="find_tender", status="loading", rows=[],
                       meta={"errors": {}, "source_counts": {"find_tender": 0}, "source_progress": {"find_tender": "first_page"},
                             "source_timings_sec": {}, "source_totals_hint": {}, "loading_sources": ["find_tender"],
                             "pending_sources": ["find_tender"], "total_sources_count": 1, "total": 0, "totalExact": False})
    try:
        app = server.create_app()
        app.config["TESTING"] = True
        ps._JOBS[job.job_id] = job
        server._JOB_BY_CACHE_KEY[key] = job.job_id
        client = app.test_client()
        with client.session_transaction() as s:
            s.update(logged_in=True, username="zz_late_saved", email="zz_late_saved@test.invalid", last_activity=time.time(), csrf_token="x")
        url = "/api/search?q=zz+late+saved&scope=find_tender&progressive=1&jobId=zz-late-saved"
        before = client.get(url).get_json()
        assert len(before["rows"]) == 3, before["rows"]
        with job.lock:  # the live portal finishes with one of them
            job.rows = [row(1)]
            job.meta["source_progress"]["find_tender"] = "complete"
            job.status = "complete"
        after = client.get(url).get_json()
        ids = sorted(r["resource_id"] for r in after["rows"])
        assert ids == ["zz-late-1", "zz-late-2", "zz-late-3"], ids
        assert after["meta"]["portal_results"]["find_tender"]["stored"] == 2
    finally:
        tender_index.stored_rows, server.upsert_tenders, server.search_tenders_db = real
        ps._JOBS.pop(job.job_id, None)
        server._JOB_BY_CACHE_KEY.pop(key, None)


def main():
    # the saved-rows test builds the app, which reads the real portal list: it runs first, before the fakes replace it
    tests = [test_saved_notices_stay_when_the_live_portal_finishes, test_a_portal_still_out_is_reported_until_it_answers,
             test_a_stopped_search_waits_for_nothing]
    failed = 0
    for fn in tests:
        try:
            fn()
            print(f"ok    {fn.__name__}")
        except Exception:  # noqa: BLE001
            import traceback
            failed += 1
            print(f"FAIL  {fn.__name__}")
            traceback.print_exc()
    print(f"\n{len(tests) - failed} of {len(tests)} passed")
    if failed:
        sys.exit(1)


if __name__ == "__main__":
    main()
