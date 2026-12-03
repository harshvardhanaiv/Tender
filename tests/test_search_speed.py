"""Search speed (client report, 3 Dec 2026): the full Find a Tender read carries on from the preview, and the stored-notice
query reads one column unless the words need more.

Plain script: python tests/test_search_speed.py"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from etenders_scraper.sources import find_tender as fat  # noqa: E402


class Resp:
    status_code = 200

    def __init__(self, text=""):
        self.text = text


def _rows(page, n=20):
    return [{"resource_id": f"{page}-{i}", "title": "t"} for i in range(n)]


def _fake(total, pages_ok=lambda calls: True):
    calls = []

    def open_search(keyword, sid, label):
        calls.append("open")
        n = min(total, 20)
        return object(), ("results" if total else "empty"), total, "Search results", _rows(1, n)

    def request(session, method, url, **kw):
        calls.append(f"page{kw['params']['page']}")
        return Resp(str(kw["params"]["page"]))

    def parse(html, sid, label):
        if not pages_ok(calls):
            return "unknown", None, "", []
        page = int(html)
        return "results", total, "", _rows(page, min(20, total - 20 * (page - 1)))

    return calls, open_search, request, parse


def _run(total, pages_ok=lambda calls: True, full_keyword="boiler"):
    calls, o, r, p = _fake(total, pages_ok)
    real = fat._open_search, fat._request, fat._parse_page
    fat._open_search, fat._request, fat._parse_page = o, r, p
    fat._resume.clear()
    try:
        first = fat.search_find_tender_first_page(keyword="boiler", source_id="find_tender", source_label="f")
        preview = list(calls)
        info = {}
        full = fat.search_find_tender(keyword=full_keyword, source_id="find_tender", source_label="f", info=info)
        return first, preview, full, calls[len(preview):], info
    finally:
        fat._open_search, fat._request, fat._parse_page = real
        fat._resume.clear()


def test_full_list_carries_on_from_page_two():
    first, preview, full, later, info = _run(55)
    assert preview == ["open"] and len(first) == 20
    assert later == ["page2", "page3"], later
    assert len(full) == 55 and len({r["resource_id"] for r in full}) == 55 and info["total"] == 55


def test_a_short_answer_is_not_asked_twice():
    for total in (0, 7, 20):
        _first, _preview, full, later, _info = _run(total)
        assert later == [] and len(full) == total, (total, later)


def test_another_search_starts_afresh():
    _first, _preview, _full, later, _info = _run(25, full_keyword="heat pumps")
    assert later == ["open", "page2"], later


def test_forgotten_session_starts_again_once():
    _first, _preview, full, later, info = _run(40, pages_ok=lambda calls: calls.count("open") > 1)
    assert later == ["page2", "open", "page2"], later
    assert len(full) == 40 and "note" not in info


def test_stored_query_reads_one_column_unless_the_words_need_more():
    import server
    seen = []

    class Cur:
        def execute(self, sql, params=()):
            seen.append((sql, list(params)))

        def fetchall(self):
            return []

    class Conn:
        def cursor(self):
            return Cur()

        def close(self):
            pass

    real = server.get_db_connection
    server.get_db_connection = lambda *a, **k: Conn()
    try:
        server.search_tenders_db("boiler, heat pumps")
        sql, params = seen[0]
        assert "LOWER(raw_json) LIKE ANY(%s)" in sql and "LOWER(title)" not in sql
        assert params == [["%boiler%", "%heat pumps%"]]
        seen.clear()
        server.search_tenders_db("café")
        assert "LOWER(title) LIKE ANY(%s)" in seen[0][0] and len(seen[0][1]) == 5
    finally:
        server.get_db_connection = real


def test_phrases_show_as_each_is_read_and_a_failed_one_keeps_its_first_page():
    from etenders_scraper.sources import progressive_search as ps
    ps.AUTO_RETRY = False
    from etenders_scraper.sources import registry

    cfg = {"label": "Find a Tender (UK)", "type": "find_tender"}

    def row(i):
        return {"title": f"Boiler works notice {i}", "resource_id": i, "source": "find_tender",
                "contracting_authority": "A Council", "description": "boiler heat pumps"}

    def full_one(sid, c, term, notes=None, **kw):
        if term == "heat pumps":
            raise fat.FindTenderError("rate-limiting")
        return sid, [row("a1"), row("a2")], None

    pushed = []
    real_one, real_first = registry._fetch_source_batch_one, ps._fetch_source_first_page_one
    real_update = ps._update_job_portal

    def spy(job, sources, sid, batch, **kw):
        pushed.append((kw["progress"], sorted(r["resource_id"] for r in batch)))
        real_update(job, sources, sid, batch, **kw)

    registry._fetch_source_batch_one = full_one
    ps._fetch_source_first_page_one = lambda sid, c, term, notes=None: (sid, [row("a1" if term == "boiler" else "b1")], None, None)
    ps._update_job_portal = spy
    ps._PORTAL_RESULTS_CACHE.clear()
    try:
        sources = {"find_tender": cfg}
        job = ps.SearchJob(job_id="speed", query="boiler, heat pumps", scope="find_tender", status="loading",
                           meta={"errors": {}, "source_progress": {"find_tender": "pending"}})
        ps._portal_worker(job, "find_tender", cfg, job.query, sources)
        assert ("fetching_all", ["a1", "a2", "b1"]) in pushed, pushed
        assert sorted(r["resource_id"] for r in job.rows) == ["a1", "a2", "b1"]
        assert "rate-limiting" in job.meta["errors"]["find_tender"]
    finally:
        registry._fetch_source_batch_one, ps._fetch_source_first_page_one = real_one, real_first
        ps._update_job_portal = real_update
        ps._PORTAL_RESULTS_CACHE.clear()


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
