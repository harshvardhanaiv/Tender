"""Run: python tests/test_search_stops_when_unwatched.py   (plain asserts; no network, no database).

Opening 18 searches within a few minutes left every one of them running, and the site stopped answering (31 Dec 2026).
A tab that starts a new search now lets go of its last one, a search nobody asks about is paused, coming back carries on,
and one portal is asked by a limited number of searches at once."""
import sys
import threading
import time
import traceback
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from etenders_scraper.sources import progressive_search as ps  # noqa: E402
from etenders_scraper.sources.registry import SOURCES  # noqa: E402

ps._log = lambda *a, **k: None
ps.AUTO_RETRY = False
ps.WATCHDOG_TICK_SEC = 0.05
ps.UNWATCHED_TICK_SEC = 0.05
A, B = "gca_agreements", "find_tender"


def rows(sid, n):
    return [{"title": f"Construction works lot {i}", "resource_id": f"{sid}-{i}", "source": sid, "source_label": SOURCES[sid]["label"],
             "contracting_authority": "Example Council", "description": "", "submission_deadline": ""} for i in range(n)]


class Portals:
    """First pages answer at once; full lists wait for `gate`, or for should_stop where the portal has it."""

    def __init__(self):
        self.gate, self.lock = threading.Event(), threading.Lock()
        self.first, self.running, self.most, self.stopped, self.full_rows = [], 0, 0, [], 4
        ps._PORTAL_RESULTS_CACHE.clear()
        ps._JOBS.clear()
        ps._TABS.clear()
        ps._PORTAL_QUEUE = ps._PortalQueue()
        ps.PORTAL_SLOTS, ps.UNWATCHED_PAUSE_SEC = 6, 60.0
        ps._fetch_source_first_page, ps._fetch_source_batch = self._first, self._full

    def _first(self, sid, cfg, kw, notes=None, **_kw):
        with self.lock:
            self.first.append((kw, sid))
        return sid, rows(sid, 2), None, None

    def _full(self, sid, cfg, kw, notes=None, on_progress=None, should_stop=None):
        with self.lock:
            self.running += 1
            self.most = max(self.most, self.running)
        try:
            while not self.gate.wait(0.02):
                if should_stop and should_stop():
                    self.stopped.append((kw, sid))
                    return sid, rows(sid, 3), None  # what had been read by then
        finally:
            with self.lock:
                self.running -= 1
        return sid, rows(sid, self.full_rows), None


def wait_for(check, what, timeout=6.0):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if check():
            return
        time.sleep(0.02)
    raise AssertionError(f"timed out waiting for {what}")


def state(job, sid):
    return job.meta["source_progress"][sid]


def begin(p, word, tab="t1", user="ann", scope=B):
    job = ps.start_progressive_search(word, scope)
    ps.follow_search(job, user, tab)
    wait_for(lambda: all(state(job, s) == "fetching_all" for s in scope.split(",")), f"{word} to be reading")
    return job


def test_a_new_search_stops_the_tabs_last_one():
    p = Portals()
    one = begin(p, "one")
    two = begin(p, "two")
    wait_for(lambda: ("one", B) in p.stopped, "the first search's portal request to stop")
    assert one.paused == [B] and one.cancelled and not two.cancelled
    assert ("one", B) not in ps._PORTAL_RESULTS_CACHE, "a half-read list is not kept as the answer"
    assert len(one.rows) == 2, "what it had found stays"
    p.gate.set()
    wait_for(lambda: two.status == "complete", "the new search to finish")
    assert len(two.rows) == 4


def test_a_half_read_contracts_finder_list_is_not_kept():
    p = Portals()
    begin(p, "cf", scope="contracts_finder")
    begin(p, "next")
    wait_for(lambda: ("cf", "contracts_finder") in p.stopped, "Contracts Finder to stop")
    time.sleep(0.1)
    assert ("cf", "contracts_finder") not in ps._PORTAL_RESULTS_CACHE


def test_other_tabs_and_people_are_left_alone():
    p = Portals()
    shared = begin(p, "shared")
    ps.follow_search(shared, "bob", "t9")           # Bob has the same search open
    mine = begin(p, "mine", tab="t2")               # Ann's second tab
    begin(p, "new")                                 # Ann's first tab moves on
    time.sleep(0.15)
    assert not shared.cancelled and not mine.cancelled
    begin(p, "bobs", tab="t9", user="bob")          # now nobody follows it
    wait_for(lambda: shared.cancelled, "the shared search to stop once both have left")
    old_page = begin(p, "old page", tab="", user="ann")  # a page without a tab name never stops anything
    begin(p, "old page 2", tab="", user="ann")
    assert not old_page.cancelled
    p.gate.set()


def test_an_unwatched_search_pauses_and_carries_on():
    p = Portals()
    job = begin(p, "closed tab", scope=f"{A},{B}")
    ps.UNWATCHED_PAUSE_SEC = 0.3
    wait_for(lambda: job.paused is not None, "the pause")
    assert job.status == "complete" and state(job, B) == "stopped"
    ps.UNWATCHED_PAUSE_SEC = 60.0
    p.gate.set()
    ps.follow_search(job, "ann", "t1")
    assert job.paused is None and not job.cancelled and job.status == "loading"
    assert len(job.rows) >= 2, "coming back does not empty the list"
    wait_for(lambda: job.status == "complete", "the search to finish after coming back")
    assert {state(job, A), state(job, B)} == {"complete"} and len(job.rows) == 8


def test_a_watched_search_is_not_paused():
    p = Portals()
    job = begin(p, "watched")
    ps.UNWATCHED_PAUSE_SEC = 0.4
    for _ in range(12):
        ps.job_snapshot(job)
        time.sleep(0.08)
    assert job.paused is None and not job.cancelled
    p.gate.set()


def test_requests_arriving_out_of_order_do_not_stop_the_newest_search():
    p = Portals()
    def ask(word, tab):  # what the search route does
        wait = ps.settle_time("ann", tab)
        job = ps.start_progressive_search(word, B, settle_sec=wait)
        ps.follow_search(job, "ann", tab)
        return job
    settle, ps.SETTLE_SEC = ps.SETTLE_SEC, 0.2
    try:
        one = ask("one", "t1.1")
        three = ask("three", "t1.3")
        two = ask("two", "t1.2")           # started before "three", answered after it
        assert one.cancelled and two.cancelled and not three.cancelled
        ps.follow_search(one, "ann", "t1.1")  # a poll of "one" that was still on its way
        assert one.cancelled and not three.cancelled
        ps.follow_search(three, "ann", "t1.3")
        p.gate.set()
        wait_for(lambda: three.status == "complete", "the newest search to finish")
        assert len(three.rows) == 4
        time.sleep(0.3)
        assert "two" not in [w for w, _ in p.first], "the late start asked nobody"
        ps.follow_search(one, "ann", "t1.4")
        assert not one.cancelled, "asking for it as the newest brings it back"
    finally:
        ps.SETTLE_SEC = settle


def test_stop_by_the_reader_stays_stopped():
    p = Portals()
    job = begin(p, "stopped")
    ps.stop_all_search(job.job_id)
    ps.follow_search(job, "ann", "t1")
    assert job.cancelled and state(job, B) == "stopped"
    ps.resume_all_search(job.job_id)
    p.gate.set()
    wait_for(lambda: state(job, B) == "complete", "Resume to work")


def test_retry_works_on_a_paused_search():
    p = Portals()
    job = begin(p, "retry me")
    ps._pause_search(job, "test")
    p.gate.set()
    assert ps.retry_source_search(job.job_id, B)
    wait_for(lambda: state(job, B) == "complete", "the retry to finish")
    assert not job.cancelled


def test_one_portal_is_asked_by_a_limited_number_at_once():
    p = Portals()
    ps.PORTAL_SLOTS = 2
    jobs = [ps.start_progressive_search(f"w{i}", A) for i in range(6)]
    wait_for(lambda: p.running == 2, "two to be running")
    time.sleep(0.3)
    assert len(p.first) == 2 and [state(j, A) for j in jobs].count("pending") == 4
    p.gate.set()
    wait_for(lambda: all(j.status == "complete" for j in jobs), "all six to finish")
    assert p.most == 2 and all(state(j, A) == "complete" for j in jobs)
    assert [w for w, _ in p.first[2:]] == ["w2", "w3", "w4", "w5"], "first come, first served"
    assert not ps._PORTAL_QUEUE._busy[A], "every place is given back"


def test_requests_nobody_waits_for_do_not_hold_up_a_live_search():
    p = Portals()
    ps.PORTAL_SLOTS = 1
    begin(p, "left", scope=A)       # this portal's request cannot be cut off
    live = begin(p, "live", scope=A)
    assert p.running == 2, "the live one did not wait for the abandoned one"
    third = ps.start_progressive_search("third", A)
    time.sleep(0.7)
    assert state(third, A) == "pending" and p.running == 2, "but both kinds together are limited too"
    p.gate.set()
    wait_for(lambda: live.status == third.status == "complete", "both to finish")


def test_flicking_through_searches_asks_only_for_the_one_stayed_on():
    p = Portals()
    settle, ps.SETTLE_SEC = ps.SETTLE_SEC, 0.4
    try:
        assert ps.settle_time("ann", "t1.1") == 0.0, "the first search starts at once"
        begin(p, "first", tab="t1.1")
        for n, word in enumerate(("second", "third", "fourth"), 2):
            wait = ps.settle_time("ann", f"t1.{n}")
            assert wait == 0.4 and ps.settle_time(f"bob{n}", "t1.1") == 0.0
            job = ps.start_progressive_search(word, B, settle_sec=wait)
            ps.follow_search(job, "ann", f"t1.{n}")
            time.sleep(0.1)
        p.gate.set()
        wait_for(lambda: job.status == "complete", "the last search to finish")
        assert [w for w, _ in p.first] == ["first", "fourth"]
    finally:
        ps.SETTLE_SEC = settle


def test_waiting_for_a_turn_is_not_the_portals_time_and_ends_with_a_reason():
    p = Portals()
    ps.PORTAL_SLOTS = 1
    quick, ps.QUICK_PORTAL_SEC = ps.QUICK_PORTAL_SEC, 1.0
    try:
        ps._PORTAL_QUEUE._busy[A] = {"other": lambda: True}  # another search has the only place
        busy = ps.start_progressive_search("busy", A)
        turn = ps.start_progressive_search("later", A)
        wait_for(lambda: state(busy, A) == "timeout", "the wait to end")
        said = busy.meta["errors"][A]
        assert "many searches are running" in said and "Retry" in said, said
        assert not ps.job_snapshot(busy)[1]["late_pending"], "nothing more is coming, so the page must not keep asking"
        wait_for(lambda: state(turn, A) == "timeout", "the second wait to end")
        third = ps.start_progressive_search("third", A)
        time.sleep(0.7)
        p.gate.set()
        ps._PORTAL_QUEUE.leave(A, "other")
        wait_for(lambda: state(third, A) == "complete", "the third to have its turn")
        assert ps.job_snapshot(third)[1]["portal_results"][A]["durationMs"] < 600, "0.7 s of waiting is not counted"
    finally:
        ps.QUICK_PORTAL_SEC = quick
        p.gate.set()


def main():
    tests = sorted(((n, f) for n, f in globals().items() if n.startswith("test_") and callable(f)), key=lambda x: x[1].__code__.co_firstlineno)
    failed = 0
    for name, fn in tests:
        t = time.time()
        try:
            fn()
            print(f"ok    {name} ({time.time() - t:.1f}s)")
        except Exception:  # noqa: BLE001
            failed += 1
            print(f"FAIL  {name}")
            traceback.print_exc()
    print(f"\n{len(tests) - failed} of {len(tests)} passed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
