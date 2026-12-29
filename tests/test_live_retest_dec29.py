"""Live retest of 29 Dec 2026, F1, F3 and F8. Run: python tests/test_live_retest_dec29.py   (no database, no network)"""
import io
import json
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import requests  # noqa: E402

from etenders_scraper import award_import_job, awards  # noqa: E402
from etenders_scraper.sources import bravo_search as bravo  # noqa: E402
from tender_app import index_job, tender_index  # noqa: E402

SITE = "https://www.publiccontractsscotland.gov.uk"
ROW = ('<tr><td><a href="/search/show/search_view.aspx?ID=DEC{0}">Roof repairs for school number {0}</a>'
       '<span>Published by: Council {0}</span></td></tr>')


def page(rows):
    ticks = "".join(f'<li><input type="checkbox" name="c{i}" /><span>Category {i}</span></li>' for i in range(300))
    return ('<html><body><form id="aspnetForm"><input type="hidden" name="__VIEWSTATE" id="__VIEWSTATE" value="ab&amp;+/=" />'
            "<input value='roof &quot;x&quot;' name='ctl00$maincontent$txtKeywords' type='text'>"
            f"<ul>{ticks}</ul><table><tr><td>menu</td></tr></table><table>{rows}</table>"
            '<select id="ctl00_ddPageSelect"><option value="1">1</option><option value="7" selected>7</option></select></form></body></html>')


def test_a_results_page_is_read_without_building_all_of_it():
    html = page("".join(ROW.format(i) for i in range(100, 103)))
    part = bravo._results_part(html)
    assert part.startswith("<table><tr><td><a") and part.endswith("</table>") and "Category" not in part
    found = bravo._parse_results_html(html, SITE)
    assert [r["resource_id"] for r in found] == ["DEC100", "DEC101", "DEC102"], found
    whole, bravo._results_part = bravo._results_part, lambda h: h
    try:
        assert bravo._parse_results_html(html, SITE) == found, "the same rows as from the whole page"
    finally:
        bravo._results_part = whole
    assert bravo._essential_asp_fields(html) == {"__VIEWSTATE": "ab&+/="}
    assert bravo._input_value(html, "ctl00$maincontent$txtKeywords") == 'roof "x"' and bravo._input_value(html, "txtNone") is None
    assert bravo._total_pages(html) == 7


def test_an_unknown_page_shape_is_read_whole():
    for html in ("<p>nothing</p>", '<div class="search-result"><a href="search_view.aspx?ID=1">x</a></div>',
                 '<a href="search_view.aspx?ID=1">no table</a>',
                 '<table><tr><td><table><tr><td><a href="search_view.aspx?ID=1">a</a></td></tr></table></td><td><a href="search_view.aspx?ID=2">b</a></td></tr></table>'):
        assert bravo._results_part(html) == html


def test_a_page_that_drips_in_is_given_up_in_time():
    class Slow:
        closed = False

        def iter_content(self, _n):
            for _ in range(100):
                time.sleep(0.05)
                yield b"x"

        def close(self):
            self.closed = True

    slow, real = Slow(), requests.get
    requests.get = lambda *a, **k: slow
    try:
        start = time.monotonic()
        try:
            bravo._get_within("https://x", {}, 0.2)
            raise AssertionError("it waited for the whole page")
        except requests.Timeout:
            pass
        assert time.monotonic() - start < 1 and slow.closed
    finally:
        requests.get = real


class Child:
    def __init__(self, out, code=0):
        self.stdout, self.code = io.StringIO(out), code

    def wait(self):
        return self.code

    poll = wait

    def kill(self):
        pass


def test_the_award_import_runs_in_its_own_process():
    asked = []
    good = "Syncing\n" + award_import_job.RESULT + json.dumps({"count": 5, "errors": ["Sell2Wales: x"], "jobs": 4}) + "\n"
    assert award_import_job.run_in_child(lambda cmd, **k: asked.append(cmd) or Child(good)) == {"count": 5, "errors": ["Sell2Wales: x"], "jobs": 4}
    assert asked[0][1:] == ["-u", "-m", "etenders_scraper.award_import_job"]
    stopped = award_import_job.run_in_child(lambda cmd, **k: Child("Syncing\n", 137))
    assert stopped["count"] == 0 and "137" in stopped["errors"][0]
    source = Path(awards.__file__).read_text(encoding="utf-8").split("def start_award_scheduler")[1]
    assert "run_in_child()" in source


def test_one_portal_failing_does_not_stop_the_others():
    names = ["scrape_live_contracts_finder_awards", "scrape_live_find_tender_awards", "scrape_live_bravo_awards"]
    real = {n: getattr(awards, n) for n in names}

    def broken(**_k):
        raise RuntimeError("no answer")

    awards.scrape_live_contracts_finder_awards, awards.scrape_live_find_tender_awards = broken, lambda **k: [1, 2]
    awards.scrape_live_bravo_awards = lambda *a, **k: [1]
    try:
        assert awards.run_award_jobs() == (4, ["Contracts Finder: no answer"], 4)
    finally:
        for n, f in real.items():
            setattr(awards, n, f)


def test_the_stored_lists_refresh_in_their_own_process():
    assert set(tender_index.REFRESHES) == {"PCS", "ContractsFinder", "FindTender"}
    assert "run_in_child(label)" in Path(tender_index.__file__).read_text(encoding="utf-8")
    real, index_job.subprocess.run = index_job.subprocess.run, lambda *a, **k: type("R", (), {"returncode": 1, "stdout": "a\nKeyError: 'x'\n"})()
    try:
        index_job.run_in_child("x")
        raise AssertionError("a failed refresh must say so")
    except RuntimeError as exc:
        assert "KeyError" in str(exc)
    finally:
        index_job.subprocess.run = real


def test_alerts_read_every_tender_in_one_query():
    server = (Path(__file__).resolve().parent.parent / "server.py").read_text(encoding="utf-8")
    alerts = server.split("def deep_alerts_for_user")[1].split("\ndef ")[0]
    assert "_deep_saved_many(cur" in alerts and "_deep_saved_get(" not in alerts
    assert '"contracting_authority": buyer' in server and "timeout=10 if cached_detail else 20" in server


if __name__ == "__main__":
    os.environ.setdefault("ENABLE_SCHEDULERS", "0")
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn(); print("ok", name)
