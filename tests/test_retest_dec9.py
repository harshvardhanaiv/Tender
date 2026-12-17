"""Fixes from the 9 Dec re-test: the page is told when the next portal reaches its limit, a portal stopped part way
says Retry reads further, Google Translate calls are paced, and the page-side fixes (company question on Summary and
Clarifications, Stop banner, tab titles, phone filters, French labels, first-save token)."""
import os
import sys
import threading
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from tender_app.joined_files import joined_text  # noqa: E402  (app.js is kept as parts in web/js/app/)
sys.path.insert(0, os.path.join(ROOT, "tests"))


def read(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
        return f.read()


def test_the_page_is_told_when_the_next_limit_is_reached():
    import test_progressive_search_status as base
    ps = base.ps
    gate = threading.Event()
    fk = base.Fakes().everyone_answers()
    fk.first["procontract"] = lambda kw, notes: (gate.wait(20) and base.rows("procontract", 2), None)
    job = base.start("next limit note")
    try:
        base.wait_for(lambda: "next_limit_in_sec" in base.snap(job)[1], what="the next limit to be known")
        left = base.snap(job)[1]["next_limit_in_sec"]
        assert 0 <= left <= ps.FULL_LIST_BUDGET_SEC + 0.1
        base.wait_for(lambda: base.finished(job), what="the stalled portal to be stopped")
        assert "next_limit_in_sec" not in base.snap(job)[1], "a finished search has no next limit"
    finally:
        gate.set()


def test_a_portal_stopped_part_way_says_retry_reads_further():
    import test_progressive_search_status as base
    gate = threading.Event()
    fk = base.Fakes().everyone_answers()
    fk.full["find_tender"] = lambda kw, notes: (gate.wait(20) and base.rows("find_tender", 9), None)
    job = base.start("retry hint on part read")
    try:
        base.wait_for(lambda: base.finished(job), what="the full-list budget to run out")
        msg = base.snap(job)[1]["errors"]["find_tender"]
        # Find a Tender reads on past the limit and adds what it finds as late results (v5 T5), so no Retry is asked for
        assert "first 2 results" in msg and "still reading" in msg, msg
    finally:
        gate.set()


def test_google_translate_calls_are_spaced_out():
    import server
    server._GT_LAST_CALL[0] = 0.0
    stamps = []

    def call():
        server._gt_pace()
        stamps.append(time.monotonic())
    threads = [threading.Thread(target=call) for _ in range(4)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    stamps.sort()
    gaps = [b - a for a, b in zip(stamps, stamps[1:])]
    assert min(gaps) >= server._GT_MIN_GAP_SEC - 0.02, gaps
    assert server._gt_rate_limited(Exception("Too Many Requests (5 requests per second)"))
    src = read("server.py")
    assert "translate_batch(" not in src, "translate_batch sends every text at once"


def test_page_fixes_from_the_retest():
    app = joined_text("app.js")
    # Summary / Clarifications: one question before the tender's company changes
    assert "function confirmedAnalyseCompanyChange(" in app
    assert "if (!confirmedAnalyseCompanyChange(e.target, val)) return;" in app
    # Stop: portals not settled when Stop was pressed count as stopped at once
    assert "...loadingSources])]" in app
    # tab titles: Team / Integrations overlays count as open; the search page title follows the language
    assert '".modal-overlay:not(.hidden), .tm-ov:not(.hidden)"' in app and "function searchPageTitle()" in app
    # the poll follows the server's next limit
    assert "state.meta?.next_limit_in_sec" in app
    # a reopened run does not keep "Checking for tender documents" for good
    assert "String(_analyseRow.resource_id || \"\") !== String(rid)" in app and "ctl.abort()" in app
    # first save: token read at start, a save on the way out without one waits for the next page
    assert "_UNSENT_PREFS" in app and 'e.type === "pagehide"' in app
    css = read("web/pages.css")
    assert "#buyerIntelligenceModal .buyer-tabs__filters { margin-left: 0; flex-wrap: wrap" in css
    tr = read("web/translations.js")
    for key in ("chip_portals_selected", "search_complete", "portals_finished", "find_tenders_for", "export_selected"):
        assert tr.count(f'"{key}"') == 3, key
    assert '"nav_supplier_intelligence": "Veille fournisseurs"' in tr
    filters = read("web/search-filters.js")
    assert 'L("chip_portals_selected"' in filters and 'window.addEventListener("tf:lang"' in filters


# ── Second batch: the items left after the re-test ──────────────────────────────────────────────────────────────

def test_sell2wales_hands_over_rows_page_by_page_and_stops_when_asked():
    from etenders_scraper.sources import bravo_search as bs

    def page_html(n):
        return f"<page {n}>"
    orig_parse, orig_total, orig_fields = bs._parse_results_html, bs._total_pages, bs._asp_form_fields
    calls = {"posts": 0}

    class FakeResp:
        def __init__(self, text):
            self.text = text

        def raise_for_status(self):
            pass

    class FakeSession:
        def __init__(self):
            self.headers, self.cookies = {}, type("C", (), {"update": lambda *_: None, "get_dict": lambda *_: {}})()

        def post(self, url, params=None, data=None, timeout=None):
            calls["posts"] += 1
            time.sleep(0.05)
            return FakeResp(page_html(data["__EVENTARGUMENT"]))
    bs._parse_results_html = lambda html, root: [{"title": f"Tender from {html} number one", "resource_id": html}]
    bs._total_pages = lambda html: 10
    bs._asp_form_fields = lambda html: {}
    orig_session = bs.requests.Session
    bs.requests.Session = FakeSession
    try:
        seen = []
        rows = bs._wales_collect_all_pages(FakeSession(), "u", page_html(1), {}, "https://x", 5, max_pages=10,
                                           on_page=lambda r: seen.append(len(r)))
        assert len(rows) == 10 and seen == list(range(2, 11)), seen
        stopped = bs._wales_collect_all_pages(FakeSession(), "u", page_html(1), {}, "https://x", 5, max_pages=10,
                                              on_page=lambda r: None, should_stop=lambda: True)
        assert len(stopped) == 2, "should_stop ends the wait after the page that arrived"
    finally:
        bs._parse_results_html, bs._total_pages, bs._asp_form_fields = orig_parse, orig_total, orig_fields
        bs.requests.Session = orig_session
    src = read("etenders_scraper/sources/registry.py")
    assert "on_progress=on_progress,\n        should_stop=should_stop,\n    )\n    return source_id, batch, None" in src
    ps_src = read("etenders_scraper/sources/progressive_search.py")
    assert 'elif source_id == "sell2wales":' in ps_src and "_push_wales" in ps_src


def test_etenders_documents_are_retried_and_kept_between_runs():
    from etenders_scraper import cft_documents as cd
    cd._DOC_CACHE.clear()
    tries = {"n": 0}

    class Resp:
        content = b"hello world text"

        def raise_for_status(self):
            pass

    class Sess:
        headers = {}

        def __init__(self):
            self.headers = {}

        def get(self, url, timeout=None):
            tries["n"] += 1
            if tries["n"] == 1:
                raise TimeoutError("slow portal")
            return Resp()
    orig, orig_sleep = cd.requests.Session, cd.time.sleep
    cd.requests.Session, cd.time.sleep = Sess, (lambda s: None)
    try:
        assert "hello world" in cd.fetch_and_extract_text("https://x/", "77", "1", "a.txt")
        assert tries["n"] == 2, "a failed download is tried a second time"
        assert "hello world" in cd.fetch_and_extract_text("https://x/", "77", "1", "a.txt")
        assert tries["n"] == 2, "the next run reads the kept copy"
    finally:
        cd.requests.Session, cd.time.sleep = orig, orig_sleep
        cd._DOC_CACHE.clear()


def test_history_counts_the_portal_documents_a_run_read():
    src = read("server.py")
    assert "_READ_LIST_SQL" in src and 'GREATEST({_UPLOADS_SQL}, {_READ_SQL})' in src
    import psycopg2
    conn = psycopg2.connect(host=os.environ.get("DB_HOST", "localhost"), port=os.environ.get("DB_PORT", "5432"),
                            dbname=os.environ.get("DB_NAME", "postgres"), user=os.environ.get("DB_USER", "postgres"),
                            password=os.environ.get("DB_PASSWORD", "x"))
    try:
        import server
        sql = server._READ_SQL if hasattr(server, "_READ_SQL") else None
        expr = sql or ("(LENGTH(COALESCE(SUBSTRING(analysis_json FROM '\"documents_read\": \\[([^\\]]*)\\]'), '')) - "
                       "LENGTH(REPLACE(COALESCE(SUBSTRING(analysis_json FROM '\"documents_read\": \\[([^\\]]*)\\]'), ''), '\"', ''))) / 2")
        cur = conn.cursor()
        cur.execute(f"SELECT {expr} FROM (SELECT %s::text AS analysis_json) t",
                    ('{"a": 1, "documents_read": ["RFT0526.docx", "TRD.zip", "c4t.xml"], "b": 2}',))
        assert cur.fetchone()[0] == 3
        cur.execute(f"SELECT {expr} FROM (SELECT %s::text AS analysis_json) t", ('{"a": 1}',))
        assert cur.fetchone()[0] == 0
    finally:
        conn.close()


def test_remaining_page_items():
    app = joined_text("app.js")
    # the county note sat in the hidden sidebar and is gone; the results header still counts what the county filter hides
    assert "function countyUnstatedSentence(cf)" not in app and 'id="countyFilterNote"' not in read("web/index.html")
    # No-bid: the page's own dialog with "Draft anyway"
    assert 'okText: "Draft anyway"' in app and "press Generate again and choose Draft anyway" in app
    # phone menu with labels
    assert "function initRailMenu()" in app and 'id="btnRailMenu"' in read("web/index.html")
    assert "body.tf-rail-open .tf-rail {" in read("web/theme.css")
    # section titles follow the language; team.js uses the same helper
    assert "window.localTitle = localTitle;" in app and "window.localTitle(" in read("web/team.js")
    html = read("web/index.html")
    for key in ("menu_history", "nav_answer_bank", "nav_billing", "bl_buy", "ph_search_pipeline", "pill_tenders"):
        assert f'data-i18n="{key}"' in html or f'data-i18n-placeholder="{key}"' in html, key
    tr = read("web/translations.js")
    for key in ("country_United Kingdom", "bl_buy", "ab_add", "pill_deep"):
        assert tr.count(f'"{key}"') == 3, key
    # sign-out at the address next to /api/auth/bypass
    assert '@auth_bp.post("/api/auth/logout")' in read("tender_app/blueprints/auth_bp.py")
    assert '"/api/auth/logout"' in read("server.py")



def test_a_comma_term_made_of_an_ignored_word_is_still_matched():
    # live 9 Dec: "construction, services, intelligence, analytics" showed "services 847 +2,193 hidden" with no filter
    # on: "services" is an ignored word, so the page dropped the rows it was the only match for
    app = joined_text("app.js")
    assert "if (!kept.length && all.some((w) => w.length >= 4)) return all.filter((w) => w.length >= 3).map(queryWordStem);" in app


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
