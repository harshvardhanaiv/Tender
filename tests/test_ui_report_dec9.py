"""Fixes from the UK/IE UI test of 9 Dec: the Excel log import column (bug 1), Stop keeps the list still (bug 4),
the supplier search on a database without supplier_stats (bug 11), page titles (bug 14) and .env.example defaults."""
import os
import sys
import threading

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from tender_app.joined_files import joined_text  # noqa: E402  (app.js is kept as parts in web/js/app/)
sys.path.insert(0, os.path.join(ROOT, "tests"))


def read(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
        return f.read()


def test_log_import_reads_the_buyers_answer_column():
    from tender_app.clarify_outputs import LOG_COLUMNS, _table_pairs
    blank = [""] * len(LOG_COLUMNS)

    def row(ref, q, assumption, answer=""):
        r = list(blank)
        r[0], r[6], r[8], r[10] = ref, q, assumption, answer
        return r
    rows = [LOG_COLUMNS, row("A1", "Is TUPE in scope?", "We assume not"), row("A2", "What is the budget?", "We assume 100k", "£80,000")]
    assert _table_pairs(rows) == [{"question": "What is the budget?", "answer": "£80,000"}]
    # an ordinary buyer log still reads
    assert _table_pairs([["No", "Question", "Response"], ["1", "q?", "a."]]) == [{"question": "q?", "answer": "a."}]


def test_stop_drops_answers_still_on_their_way():
    import test_progressive_search_status as base
    ps = base.ps
    ps.AUTO_RETRY = False
    fk = base.Fakes().everyone_answers()
    gate = threading.Event()
    fk.first["procontract"] = lambda kw, notes: (gate.wait(20) and None) or (base.rows("procontract", 4), None)
    job = base.start("stop holds")
    try:
        base.wait_for(lambda: base.snap(job)[1]["source_progress"].get("procontract") in ("loading", "first_page"),
                      what="procontract to start")
        ps.stop_all_search(job.job_id)
        before = len(job.rows)
    finally:
        gate.set()
    import time
    time.sleep(1.0)
    assert len(job.rows) == before
    assert job.meta["source_progress"]["procontract"] == "stopped"


def test_supplier_name_rule_sent_through_execute_has_no_question_mark():
    from tender_app.blueprints import suppliers_bp as m
    assert "?" not in m.SUPPLIER_NAME_NOT_PLACEHOLDER_SQL_Q
    src = read("tender_app/blueprints/suppliers_bp.py")
    assert 'where = ["st.listable" if use_listable else SUPPLIER_NAME_NOT_PLACEHOLDER_SQL_Q]' in src


def test_page_titles_and_resume():
    app = joined_text("app.js")
    assert '"Saved searches · TenderFlow", modal: "savedSearchesModal"' in app
    assert "const late = SECTION_ROUTES.filter" in app
    assert 'state.searchPhase === "stopped" ? resumeSearch() : resumeSearchUI()' in app
    team = read("web/team.js")
    assert 'var en = (title === "Team workspace" ? "Team" : title) + " · TenderFlow";' in team


def test_env_example_matches_code_defaults():
    env = read(".env.example")
    assert "SEARCH_UNCAPPED_PORTALS=pcs\n" in env and "SEARCH_QUICK_PORTAL_SEC=30\n" in env
    assert "SEARCH_FIND_TENDER_SEC=30\n" in env


def test_retry_on_a_capped_portal_waits_longer_each_time():
    import test_progressive_search_status as base
    ps = base.ps
    ps.AUTO_RETRY = False
    base.Fakes().everyone_answers()
    job = base.start("retry longer")
    base.wait_for(lambda: base.finished(job), what="the search to finish")
    sid = next(s for s in job.meta["source_progress"] if s in ps.QUICK_PORTALS)
    assert ps.retry_source_search(job.job_id, sid)
    step = ps.RETRY_EXTRA_FACTOR * ps.full_list_budget(sid)
    assert job.meta["_grace"][sid] == step
    base.wait_for(lambda: base.finished(job), what="the retry to finish")
    ps.retry_source_search(job.job_id, sid)
    assert job.meta["_grace"][sid] == min(2 * step, ps.RETRY_EXTRA_MAX_FACTOR * ps.full_list_budget(sid))
    assert "uncapped" in job.meta and "quick_limit_sec" in job.meta


def test_search_saves_and_translates_off_the_request():
    src = read("server.py")
    assert "save_tenders_later(new_rows)" in src
    assert "execute_values(cursor," in src
    assert "translate_texts(unique_texts, lang, wait=False)" in src
    assert 'threads=int(os.environ.get("WAITRESS_THREADS", "16"))' in src
    # an unknown jobId follows the search already running for the same words
    assert 'job = get_job(job_id) or get_job(_JOB_BY_CACHE_KEY.get(cache_key, ""))' in src


def test_page_fixes_for_credits_csrf_language_and_phone():
    app = joined_text("app.js")
    assert app.count("refreshCreditsSoon();") >= 3
    assert "if (!_csrfFresh) await _loadCsrf();" in app
    assert "loadingSources.every((id) => uncapped.has(id))" in app
    html = read("web/index.html")
    for key in ("nav_team", "nav_funding", "nav_growth_studio", "nav_connected_apps", "nav_integrations", "brand_bid_workspace"):
        assert f'data-i18n="{key}"' in html, key
    tr = read("web/translations.js")
    assert '"nav_team": "Équipe"' in tr
    css = read("web/pages.css")
    assert ".flag-icon svg { stroke: none; }" in css
    assert "#dashboardModal .modal__header--dashboard .tf-search { width: 100% !important" in css


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
