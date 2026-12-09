"""TF-R2 (Client Feedback Fix Plan, release plan 7 Dec 2026): every portal finishes or stops within 30 s, and the time
shown for a portal is the time it spent, not the wait for the others.

On 7 Dec NEPO and ProContract showed 67-68 s on a long phrase. They had answered in seconds; then, once the other portals
were done, the search asked them again for a respelling ("boilers replacement ...") and timed them from their first
answer to the end of that retry, with a fresh limit for the retry.
Run: python tests/test_tf_r2_search_times.py"""
import os
import sys
import threading
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from etenders_scraper.sources import progressive_search as ps  # noqa: E402


def test_every_capped_portal_gets_30_seconds():
    assert ps.QUICK_PORTAL_SEC == 30.0 and ps.FIND_TENDER_LIMIT_SEC == 30.0
    for sid in ("find_tender", "contracts_finder", "procontract", "nepo_open", "sell2wales"):
        assert ps.first_page_budget(sid, 1) == 30.0 and ps.full_list_budget(sid, 3) == 30.0, sid
    print("ok: every capped portal stops within 30 s, however many phrases")


def test_a_plural_is_not_a_spelling_retry():
    rows = [{"title": "Boilers replacement programme"}, {"title": "Replacement boilers - Essex"}]
    assert ps.spelling_variants("boiler replacement and heating upgrades for social housing in Essex", rows) == []
    assert ps.spelling_variants("boiler", []) == [], "boiler / boilers (a known word) is the same word"
    assert ps.spelling_variants("lumbing", []) == ["plumbing"], "a real typo is still respelled"
    rows = [{"title": "Mathewsgreen Community Centre"}]
    assert ps.spelling_variants("Matthewsgreen", rows) == ["mathewsgreen"]
    print("ok: a plural costs no second request; a typo still gets one")


SOURCES = {"nepo_open": {"label": "NEPO Open", "type": "nepo_open"},
           "procontract": {"label": "ProContract", "type": "procontract"},
           "find_tender": {"label": "Find a Tender", "type": "find_tender"}}


def _job(asked_ago):
    """NEPO and ProContract answered with nothing, `asked_ago` seconds after they were first asked; Find a Tender has rows."""
    now = time.monotonic()
    job = ps.SearchJob(job_id="tfr2", query="lumbing", scope="all", status="loading")
    job.rows = [{"source": "find_tender", "resource_id": "1", "title": "Plumbing works", "submission_deadline": "01/12/2027"}]
    job.meta["source_progress"] = {"nepo_open": "complete", "procontract": "complete", "find_tender": "complete"}
    job.meta["_first_asked"] = {sid: now - asked_ago for sid in SOURCES}
    job.meta["_portal_times"] = {sid: {"start": now - asked_ago, "end": now - asked_ago + 1.2} for sid in SOURCES}
    return job


def test_the_retry_stays_inside_the_30_seconds_and_the_wait_is_not_counted():
    asked = []
    gate = threading.Event()

    def fake_fetch(source_id, cfg, keyword, notes=None):
        asked.append(source_id)
        gate.wait(5)
        time.sleep(0.3)  # the retry itself
        return source_id, [], None, None

    real = ps._fetch_source_first_page_one
    ps._fetch_source_first_page_one = fake_fetch
    try:
        # first answers 1.2 s after being asked; the retry starts 20 s after the first ask (waiting for Find a Tender)
        job = _job(asked_ago=20.0)
        with job.lock:
            ps._complete_if_settled(job, SOURCES)
            times = job.meta["_portal_times"]["nepo_open"]
            assert job.status == "loading" and abs(times["limit_from"] - job.meta["_first_asked"]["nepo_open"]) < 1e-6, \
                "the retry is timed inside the portal's first 30 s, not given 30 s of its own"
        gate.set()
        for _ in range(100):
            if job.status == "complete":
                break
            time.sleep(0.05)
        assert job.status == "complete" and sorted(asked) == ["nepo_open", "procontract"], (job.status, asked)
        took = ps.build_portal_results(job.meta, job.rows, SOURCES)["nepo_open"]["durationMs"]
        assert 1400 <= took < 3000, f"1.2 s answer + the retry, not the 20 s wait in between: {took} ms"

        # asked 27 s ago: 3 s of its 30 left, too little for another request
        asked.clear()
        job = _job(asked_ago=27.0)
        with job.lock:
            ps._complete_if_settled(job, SOURCES)
        assert asked == [] and job.status == "complete", (asked, job.status)
        assert abs(ps.build_portal_results(job.meta, job.rows, SOURCES)["nepo_open"]["durationMs"] - 1200) <= 2
    finally:
        ps._fetch_source_first_page_one = real
    print("ok: the respelling retry fits in the portal's 30 s, and its time shown is what it spent")


def test_the_watchdog_times_the_retry_from_the_first_ask():
    job = _job(asked_ago=31.0)
    job.meta["source_progress"]["nepo_open"] = "loading"
    now = time.monotonic()
    job.meta["_portal_times"]["nepo_open"] = {"start": now - 1.0, "limit_from": now - 31.0}
    with job.lock:
        ps._check_time_limits(job, SOURCES, now)
    assert job.meta["source_progress"]["nepo_open"] == "timeout", job.meta["source_progress"]
    print("ok: a retry still running at 30 s from the first ask is stopped")


def test_a_capped_portal_with_no_timer_is_still_stopped_at_30_s():
    # S1 (9 Dec 2026): Find a Tender showed "checking" with no time after 100 s; a capped portal waiting for its turn or
    # for its second try has no timer of its own, and is now timed from when it was first asked
    job = _job(asked_ago=31.0)
    job.meta["source_progress"]["nepo_open"] = "loading"
    job.meta["_portal_times"].pop("nepo_open", None)
    with job.lock:
        ps._check_time_limits(job, SOURCES, time.monotonic())
    assert job.meta["source_progress"]["nepo_open"] == "timeout", job.meta["source_progress"]
    print("ok: a capped portal with no timer of its own is stopped 30 s after it was first asked")


if __name__ == "__main__":
    test_a_capped_portal_with_no_timer_is_still_stopped_at_30_s()
    test_every_capped_portal_gets_30_seconds()
    test_a_plural_is_not_a_spelling_retry()
    test_the_retry_stays_inside_the_30_seconds_and_the_wait_is_not_counted()
    test_the_watchdog_times_the_retry_from_the_first_ask()
    print("ALL PASSED")
