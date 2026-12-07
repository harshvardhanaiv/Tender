"""Reloading the Tender search page (or opening the same link again) joins the search already running or finished in the
last 15 minutes, instead of asking every portal again. Pressing Search still starts afresh.
Run: python tests/test_search_reload_resumes.py (no database: the stored-notice read is a stub)."""
import os
import sys
import threading
import time
import types

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("ENABLE_SCHEDULERS", "0")
os.environ.setdefault("ENABLE_EMAIL_SCHEDULER", "0")
os.environ["SEARCH_USE_INDEX"] = "0"

import server  # noqa: E402

STARTED = []
JOBS = {}


def _job(jid, status="loading", age=0.0, cancelled=False):
    job = types.SimpleNamespace(job_id=jid, status=status, started_at=time.monotonic() - age, cancelled=cancelled,
                                upserted_ids=set(), lock=threading.Lock(), meta={})
    JOBS[jid] = job
    return job


def _setup():
    STARTED.clear()
    JOBS.clear()

    def start(q_, scope):
        STARTED.append(q_)
        return _job(f"new-{len(STARTED)}")

    server.start_progressive_search = start
    server.get_job = lambda jid: JOBS.get(jid)
    server.job_snapshot = lambda j: ([], {"total": 0, "source_progress": {}}, "loading")
    server.upsert_tenders = lambda rows: None
    server.search_tenders_db = lambda q_, limit=500: []
    server._JOB_BY_CACHE_KEY.clear()
    server._SEARCH_DB_PART.clear()


def _client():
    c = server.create_app().test_client()
    with c.session_transaction() as s:
        s["logged_in"] = True
        s["username"] = "zz_reload_probe"
        s["last_activity"] = time.time()
    return c


def _search(c, extra):
    r = c.get(f"/api/search?q=zzroof&scope=all&progressive=1{extra}")
    assert r.status_code == 200, r.status_code
    return r.get_json()["jobId"]


def test_reload_joins_a_running_or_recent_search():
    _setup()
    c = _client()
    first = _search(c, "&refresh=1")
    assert len(STARTED) == 1
    assert _search(c, "&resume=1") == first and len(STARTED) == 1, "a reload while it runs joins it"
    JOBS[first].status = "complete"
    assert _search(c, "&resume=1") == first and len(STARTED) == 1, "and a reload just after it finished"


def test_reload_starts_again_when_old_stopped_or_unknown():
    _setup()
    c = _client()
    assert _search(c, "&resume=1") == "new-1", "nothing known: a search starts"
    old = _job("old", status="complete", age=server_fresh() + 5)
    server._JOB_BY_CACHE_KEY["zzroof:all"] = old.job_id
    assert _search(c, "&resume=1") == "new-2", "finished more than 15 minutes ago: asked again"
    server._JOB_BY_CACHE_KEY["zzroof:all"] = _job("stopped", cancelled=True).job_id
    assert _search(c, "&resume=1") == "new-3", "a search the reader stopped is not joined"
    assert _search(c, "&refresh=1") == "new-4", "pressing Search always starts afresh"


def server_fresh():
    from etenders_scraper.sources.progressive_search import RESULTS_FRESH_SEC
    return RESULTS_FRESH_SEC


if __name__ == "__main__":
    test_reload_joins_a_running_or_recent_search()
    test_reload_starts_again_when_old_stopped_or_unknown()
    print("ALL PASSED")
