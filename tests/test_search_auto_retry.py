"""Run: python tests/test_search_auto_retry.py   (plain asserts; no network, no database).

Before a portal is shown as failed the search tries once more by itself:

  * a portal that failed, or Find a Tender cut short by its rate limit, is asked again after a pause, once;
  * the rows it had stay on screen meanwhile, and the search stays "loading" with no error shown;
  * a portal that runs out of time is waited for a little longer, without being started again;
  * stopping the search during the pause means it is not started again.
"""
import sys
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_progressive_search_status as base  # noqa: E402  (the fake portals and helpers; it also shortens the time limits)

ps = base.ps
LIMITED = "results page 5 failed: Find a Tender is rate-limiting requests (HTTP 429)."


def setup(pause=0.3, grace=0.0):
    ps.AUTO_RETRY = True
    ps.AUTO_RETRY_PAUSE_SEC = ps.AUTO_RETRY_RATE_LIMIT_PAUSE_SEC = pause
    ps.AUTO_GRACE_CAP_SEC = grace
    return base.Fakes().everyone_answers()


def test_a_failed_portal_is_asked_again_by_itself():
    fk = setup()
    attempts = []

    def flaky(kw, notes):
        attempts.append(1)
        if len(attempts) == 1:
            raise RuntimeError("Find a Tender answered with its error page")
        return base.rows("find_tender", 3), None

    fk.first["find_tender"] = flaky
    fk.full["find_tender"] = lambda kw, notes: (base.rows("find_tender", 3), None)
    job = base.start("auto retry error")
    base.wait_for(lambda: len(attempts) == 1 and job.meta.get("_auto_retried"), what="the retry to be booked")
    _, meta, status = base.snap(job)
    assert status == "loading" and "find_tender" not in meta["errors"], "nothing is shown as failed during the pause"
    assert meta["portal_results"]["find_tender"]["status"] == "pending"
    base.wait_for(lambda: base.finished(job), what="the search to finish")
    ft = base.result(job, "find_tender")
    assert (ft["status"], ft["count"], ft["message"]) == ("ok", 3, None), ft


def test_it_is_only_tried_once():
    fk = setup(pause=0.1)
    attempts = []

    def broken(kw, notes):
        attempts.append(1)
        raise RuntimeError("still broken")

    fk.first["find_tender"] = broken
    job = base.start("auto retry once")
    base.wait_for(lambda: base.finished(job), what="the search to finish")
    time.sleep(0.4)
    assert len(attempts) == 2, attempts
    assert base.result(job, "find_tender")["status"] == "error"


def test_a_rate_limited_find_a_tender_keeps_its_rows_while_it_waits():
    fk = setup()
    fulls = []

    def full(kw, notes):
        fulls.append(1)
        return (base.rows("find_tender", 4), LIMITED) if len(fulls) == 1 else (base.rows("find_tender", 6), None)

    fk.first["find_tender"] = lambda kw, notes: (base.rows("find_tender", 2), None)
    fk.full["find_tender"] = full
    job = base.start("auto retry limited")
    base.wait_for(lambda: len(fulls) == 1 and job.meta.get("_auto_retried"), what="the retry to be booked")
    ft = base.result(job, "find_tender")
    assert (ft["status"], ft["count"], ft["message"]) == ("pending", 4, None), ft
    base.wait_for(lambda: base.finished(job), what="the search to finish")
    ft = base.result(job, "find_tender")
    assert (ft["count"], ft["partial"], len(fulls)) == (6, False, 2), ft


def with_the_extra_wait(fn):
    """ProContract itself now has a fixed 30 s limit with no extra wait: these two check the wait other portals get."""
    def run():
        quick, ps.QUICK_PORTALS = ps.QUICK_PORTALS, frozenset()
        try:
            fn()
        finally:
            ps.QUICK_PORTALS = quick
    run.__name__ = fn.__name__
    return run


@with_the_extra_wait
def test_a_slow_portal_is_waited_for_not_started_again():
    fk = setup(grace=5.0)
    gate = threading.Event()
    fk.first["procontract"] = lambda kw, notes: (gate.wait(10) and None) or (base.rows("procontract", 2), None)
    job = base.start("auto grace")
    time.sleep(ps.FIRST_PAGE_BUDGET_SEC + 0.3)  # past its time limit, inside the extra wait
    assert base.result(job, "procontract")["status"] == "running"
    gate.set()
    base.wait_for(lambda: base.finished(job), what="the search to finish")
    assert base.result(job, "procontract")["status"] == "ok" and fk.count("first", "procontract") == 1


@with_the_extra_wait
def test_the_extra_wait_ends():
    fk = setup(grace=0.4)
    stall = threading.Event()
    fk.first["procontract"] = lambda kw, notes: (stall.wait(20) and None) or ([], None)
    job = base.start("auto grace ends")
    try:
        base.wait_for(lambda: base.finished(job), what="the watchdog to give up")
        assert base.result(job, "procontract")["status"] == "timeout" and fk.count("first", "procontract") == 1
    finally:
        stall.set()


def test_stopping_during_the_pause_cancels_the_retry():
    fk = setup(pause=0.5)
    attempts = []

    def broken(kw, notes):
        attempts.append(1)
        raise RuntimeError("broken")

    fk.first["find_tender"] = broken
    job = base.start("auto retry stopped")
    base.wait_for(lambda: job.meta.get("_auto_retried"), what="the retry to be booked")
    assert ps.stop_all_search(job.job_id) is True
    time.sleep(0.9)
    assert len(attempts) == 1 and base.result(job, "find_tender")["status"] == "stopped"


def main():
    tests = [(n, f) for n, f in globals().items() if n.startswith("test_") and callable(f) and f.__module__ == __name__]
    failed = 0
    for name, fn in tests:
        try:
            fn()
            print(f"ok    {name}")
        except Exception:  # noqa: BLE001
            import traceback
            failed += 1
            print(f"FAIL  {name}")
            traceback.print_exc()
    print(f"\n{len(tests) - failed} of {len(tests)} passed")
    if failed:
        sys.exit(1)


if __name__ == "__main__":
    main()
