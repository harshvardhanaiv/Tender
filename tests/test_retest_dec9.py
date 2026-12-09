"""Fixes from the 9 Dec re-test: the page is told when the next portal reaches its limit, a portal stopped part way
says Retry reads further, Google Translate calls are paced, and the page-side fixes (company question on Summary and
Clarifications, Stop banner, tab titles, phone filters, French labels, first-save token)."""
import os
import sys
import threading
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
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
        assert "first 2 results" in msg and "Press Retry to read further" in msg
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
    app = read("web/app.js")
    # Summary / Clarifications: one question before the tender's company changes
    assert "function confirmedAnalyseCompanyChange(" in app
    assert "if (!confirmedAnalyseCompanyChange(e.target, val)) return;" in app
    # Stop: portals not settled when Stop was pressed count as stopped at once
    assert "...loadingSources])]" in app
    # tab titles: Team / Integrations overlays count as open; the search page title follows the language
    assert '".modal-overlay:not(.hidden), .tm-ov"' in app and "function searchPageTitle()" in app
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
