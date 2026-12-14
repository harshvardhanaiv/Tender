"""Run: python tests/test_details_speed.py   (no network, no database)

Live test 14 Dec: a Find a Tender details panel took 24 s. Every Find a Tender request waits its turn in one queue spaced
a second or more apart, so the notice someone was looking at waited behind a search's page crawl. A request made while
someone waits now skips that queue, gives up sooner on a busy portal, and the panel's answer is kept for 15 minutes."""
import os
import sys
import time
from pathlib import Path

os.environ.setdefault("ENABLE_SCHEDULERS", "0")
os.environ.setdefault("ENABLE_EMAIL_SCHEDULER", "0")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from etenders_scraper.sources import find_tender as ft  # noqa: E402


class Resp:
    def __init__(self, code, headers=None):
        self.status_code, self.headers = code, headers or {}


class Session:
    def __init__(self, codes):
        self.codes, self.calls = list(codes), []

    def request(self, method, url, timeout=None, **kw):
        self.calls.append(timeout)
        return Resp(self.codes.pop(0), {"Retry-After": "30"})


def with_sleep(fn):
    slept = []
    real = ft._sleep
    ft._sleep = slept.append
    try:
        fn()
    finally:
        ft._sleep = real
    return slept


def test_a_request_someone_waits_on_skips_the_queue():
    ft._next_slot = time.monotonic() + 25   # a search queued 25 requests ahead
    ft._priority_next = 0.0
    ft._last_429 = 0.0
    with ft.interactive():
        slept = with_sleep(ft._throttle)
    assert sum(slept) <= 1.0, slept
    slept = with_sleep(ft._throttle)   # a background request still waits its turn
    assert sum(slept) > 20, slept
    print("ok: the details panel does not wait behind a search's queue; background requests still do")


def test_a_busy_portal_is_given_up_on_sooner_when_someone_waits():
    ft._next_slot = 0.0
    ft._priority_next = 0.0
    s = Session([429, 429, 429, 429, 200])
    with ft.interactive():
        slept = with_sleep(lambda: ft._request(s, "GET", "https://x", retries=3, timeout=20))
    assert len(s.calls) == 2 and max(s.calls) <= 10, s.calls     # one retry, 10 s timeout
    assert max(slept) <= 4.0, slept                              # not the portal's 30 s Retry-After
    s = Session([429, 200])
    slept = with_sleep(lambda: ft._request(s, "GET", "https://x", retries=3, timeout=20))
    assert 30.0 in slept and s.calls == [20, 20], (slept, s.calls)
    assert not ft._is_interactive()
    print("ok: one retry, a 10 s timeout and at most a 4 s pause while someone waits; background requests unchanged")


def test_the_panel_answer_is_kept_but_never_a_stand_in():
    import server
    calls = []
    real = server._get_tender_details_dict
    try:
        answers = {"a": {"title": "Roof repairs"}, "b": {"title": "Find a Tender Notice #b", "_stub": True},
                   "c": {"title": "From the list row", "_from_stored_row": True}}
        server._get_tender_details_dict = lambda s, r, bypass_cache=False: calls.append((r, ft._is_interactive())) or dict(answers[r])
        server._DETAIL_CACHE.clear()
        for rid in ("a", "a", "b", "b", "c", "c"):
            server._interactive_details("find_tender", rid)
        assert calls == [("a", True), ("b", True), ("b", True), ("c", True), ("c", True)], calls
        server._interactive_details("find_tender", "a", bypass_cache=True)
        assert calls[-1] == ("a", True), "Refresh asks the portal again"
        got = server._interactive_details("find_tender", "a")
        got["title"] = "changed"
        assert server._interactive_details("find_tender", "a")["title"] == "Roof repairs", "the kept copy is not shared"
    finally:
        server._get_tender_details_dict = real
        server._DETAIL_CACHE.clear()
    print("ok: a real answer is kept, a stand-in or the list row's copy is not, and Refresh asks again")


if __name__ == "__main__":
    test_a_request_someone_waits_on_skips_the_queue()
    test_a_busy_portal_is_given_up_on_sooner_when_someone_waits()
    test_the_panel_answer_is_kept_but_never_a_stand_in()
    print("ALL PASSED")
