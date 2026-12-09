"""Find a Tender timeouts on comma searches and retries (client report, 3 Dec 2026).

Plain script: python tests/test_search_comma_timeouts.py"""
import os
import sys
import threading
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from etenders_scraper.sources import find_tender as fat  # noqa: E402
from etenders_scraper.sources import progressive_search as ps  # noqa: E402

ps.AUTO_RETRY = False  # these checks are about how one attempt ends; the automatic second try has its own tests
from etenders_scraper.sources import registry  # noqa: E402

SOURCES = {"find_tender": {"label": "Find a Tender (UK)", "type": "find_tender"}}


def _row(term):
    return {"title": f"Boiler works notice for {term}", "resource_id": term, "source": "find_tender",
            "contracting_authority": "A Council", "description": term}


def _job(q):
    job = ps.SearchJob(job_id="t" + str(time.monotonic()), query=q, scope="find_tender", status="loading",
                       meta={"errors": {}, "source_progress": {"find_tender": "pending"}})
    ps._JOBS[job.job_id] = job
    return job


def _wait(check, seconds=5.0):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if check():
            return True
        time.sleep(0.02)
    return False


def test_answered_phrases_show_while_another_stalls():
    release = threading.Event()
    real_one, real_batch = ps._fetch_source_first_page_one, ps._fetch_source_batch

    def one(sid, cfg, term, notes=None):
        if term == "slow":
            release.wait(5)
        return sid, [_row(term)], None, None

    ps._fetch_source_first_page_one = one
    ps._fetch_source_batch = lambda *a, **k: ("find_tender", [_row("boiler"), _row("slow")], None)
    ps._PORTAL_RESULTS_CACHE.clear()
    try:
        job = _job("boiler, slow")
        t = threading.Thread(target=ps._portal_worker, args=(job, "find_tender", SOURCES["find_tender"], job.query, SOURCES))
        t.start()
        assert _wait(lambda: job.rows), "the answered phrase was not shown"
        assert [r["resource_id"] for r in job.rows] == ["boiler"]
        assert job.meta["source_progress"]["find_tender"] == "first_page"
        # past the first-page budget but inside the full-list one: not timed out, the portal is answering
        with job.lock:
            ps._check_time_limits(job, SOURCES, time.monotonic() + ps.full_list_budget("find_tender", 5) - 1)
            assert job.meta["source_progress"]["find_tender"] == "first_page"
        release.set()
        t.join(5)
        assert job.meta["source_progress"]["find_tender"] == "complete"
        assert len(job.rows) == 2
    finally:
        release.set()
        ps._fetch_source_first_page_one, ps._fetch_source_batch = real_one, real_batch


def test_replaced_attempt_cannot_settle_or_overwrite_the_retry():
    old_gate, new_gate = threading.Event(), threading.Event()
    calls = []
    real_first, real_batch = ps._fetch_source_first_page, ps._fetch_source_batch

    def first(sid, cfg, keyword, notes=None, **kw):
        calls.append(1)
        if len(calls) == 1:
            old_gate.wait(5)
            return sid, [_row("old answer")], None, None
        new_gate.wait(5)
        return sid, [_row("new answer")], None, None

    ps._fetch_source_first_page = first
    ps._fetch_source_batch = lambda *a, **k: ("find_tender", [_row("new answer")], None)
    ps._PORTAL_RESULTS_CACHE.clear()
    try:
        job = _job("boiler")
        args = (job, "find_tender", SOURCES["find_tender"], job.query, SOURCES)
        old = threading.Thread(target=ps._portal_worker, args=args)
        old.start()
        assert _wait(lambda: len(calls) == 1)
        new = threading.Thread(target=ps._portal_worker, args=args)
        new.start()
        assert _wait(lambda: len(calls) == 2)
        old_gate.set()
        old.join(5)
        assert job.meta["source_progress"]["find_tender"] == "loading", job.meta["source_progress"]
        assert not job.rows
        new_gate.set()
        new.join(5)
        assert job.meta["source_progress"]["find_tender"] == "complete"
        assert [r["resource_id"] for r in job.rows] == ["new answer"]
    finally:
        old_gate.set()
        new_gate.set()
        ps._fetch_source_first_page, ps._fetch_source_batch = real_first, real_batch


def test_stopped_search_asks_for_no_further_pages():
    class Resp:
        status_code = 200
        text = ""

    fetched = []
    real_open, real_req, real_parse = fat._open_search, fat._request, fat._parse_page
    fat._open_search = lambda *a: (None, "results", 100, "Search results", [_row("p1")])
    fat._request = lambda *a, **k: fetched.append(k.get("params")) or Resp()
    fat._parse_page = lambda *a: ("results", 100, "", [_row("p" + str(len(fetched) + 1))])
    try:
        info = {}
        rows = fat.search_find_tender(keyword="x", source_id="find_tender", source_label="f", info=info,
                                      should_stop=lambda: len(fetched) >= 1)
        assert len(fetched) == 1 and len(rows) == 2, (fetched, rows)
        assert info["note"] == "the search was stopped" and info["stopped"] is True
    finally:
        fat._open_search, fat._request, fat._parse_page = real_open, real_req, real_parse


def test_timeout_after_http_429_says_so():
    real = fat._last_429
    try:
        fat._note_response(429)
        job = _job("zz rate limited")
        job.meta["source_progress"]["find_tender"] = "loading"
        job.meta["_portal_times"] = {"find_tender": {"start": 0.0}}
        ps._PORTAL_RESULTS_CACHE.clear()
        with job.lock:
            ps._check_time_limits(job, SOURCES, 1000.0)
        assert "HTTP 429" in job.meta["errors"]["find_tender"], job.meta["errors"]
        fat._last_429 = float("-inf")
        assert not fat.recently_rate_limited()
    finally:
        fat._last_429 = real
        fat._boost = 0.0


def test_stopped_at_the_time_limit_says_so_plainly():
    """Seen on a live search: "Only part of the Find a Tender results could be read (the search was stopped)" read as if
    someone pressed Stop. It now names the time limit, how many results there were, and what Retry does."""
    real = fat.search_find_tender

    def fake(**kw):
        kw["info"].update(total=6358, note="the search was stopped", stopped=True)
        return [_row("p1")]

    fat.search_find_tender = fake
    capped = ps.QUICK_PORTALS
    ps.QUICK_PORTALS = ps._CappedPortals("")  # every portal under the 30-second rule
    try:
        _sid, rows, err = registry._fetch_source_batch_one("find_tender", registry.SOURCES["find_tender"], "analytics")
    finally:
        fat.search_find_tender = real
        ps.QUICK_PORTALS = capped
    assert len(rows) == 1
    assert err == (f"Stopped at the {int(ps.quick_limit('find_tender'))}-second limit before all 6,358 results could be read, so these results are incomplete. "
                   "Press Retry to read further (each Retry waits a minute longer), or narrow the keyword."), err
    capped = ps.QUICK_PORTALS
    ps.QUICK_PORTALS = ps._CappedPortals("find_tender")  # a portal taken out of the 30-second rule
    try:
        assert registry._stopped_early_message("find_tender", None).startswith("Stopped at its time limit before every result")
    finally:
        ps.QUICK_PORTALS = capped


def test_pasted_paragraph_is_not_searched_twice():
    assert ps.ampersand_variant("print and signage") == "print & signage"
    assert ps.ampersand_variant("residential refurbishment and retrofit domestic and commercial heating upgrades") is None


if __name__ == "__main__":
    failed = 0
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            try:
                fn()
                print("ok  ", name)
            except Exception as exc:  # noqa: BLE001
                failed += 1
                print("FAIL", name, type(exc).__name__, exc)
    sys.exit(1 if failed else 0)
