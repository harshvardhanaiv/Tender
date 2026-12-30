"""Live test 30 Dec 2026: TED, SAM.gov, CanadaBuys, AusTender, GeBIZ, GETS and Bund.de found nothing for any word, and the page said
"no results" instead of a failure. Offline: small copies of what each portal sends. Run: python tests/test_world_portals.py"""
import os
import sys
import time
from datetime import date, datetime, timedelta
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from etenders_scraper.deadline import parse_deadline  # noqa: E402
from etenders_scraper.sources import austender_api, bund_api, canadabuys_api, gebiz_api, gets_api, registry, sam_gov_api, ted_api  # noqa: E402
from etenders_scraper.sources import progressive_search as ps  # noqa: E402
from etenders_scraper.sources.registry import SOURCES  # noqa: E402
from etenders_scraper.sources.world_portals import WORLD_PORTALS, search_world_portal  # noqa: E402

SOON = date.today() + timedelta(days=20)


class Resp:
    def __init__(self, body="", status=200, url="https://portal.example/x", data=None):
        self.text, self.status_code, self.url, self._data = body, status, url, data
        self.content = body.encode("utf-8")

    def json(self):
        if self._data is None:
            raise ValueError("not JSON")
        return self._data


def net(answer):
    """Every request goes to `answer(method, url, **options)`. Returns what puts the real ones back."""
    real = requests.get, requests.post, requests.Session.get, requests.Session.post
    requests.get = lambda url, **k: answer("get", url, **k)
    requests.post = lambda url, **k: answer("post", url, **k)
    requests.Session.get = lambda self, url, **k: answer("get", url, **k)
    requests.Session.post = lambda self, url, **k: answer("post", url, **k)
    canadabuys_api._held, gets_api._held = (0.0, []), (0.0, {})

    def back():
        requests.get, requests.post, requests.Session.get, requests.Session.post = real
        canadabuys_api._held, gets_api._held = (0.0, []), (0.0, {})
    return back


def ask(source_id, keyword, answer):
    back, notes = net(answer), {}
    try:
        rows, err = search_world_portal(source_id, keyword, notes)
    finally:
        back()
    for r in rows:  # what the result list needs of every row
        assert r["source"] == source_id and r["source_label"] == SOURCES[source_id]["label"], r
        assert r["resource_id"] and r["title"] and r["detail_url"].startswith("https://") and r["contracting_authority"], r
    return rows, err, notes


def raises(exc):
    def answer(*_a, **_k):
        raise exc
    return answer


def test_a_failure_is_never_an_empty_answer():
    os.environ["SAM_GOV_API_KEY"] = "secret-key"
    try:
        for sid in WORLD_PORTALS:
            label = SOURCES[sid]["label"]
            for answer, why in ((raises(requests.ConnectionError("https://x?api_key=secret-key")), "could not be reached"),
                                (raises(requests.Timeout()), "did not answer in time"),
                                (lambda *a, **k: Resp("no", 404), "HTTP 404"), (lambda *a, **k: Resp("no", 403), "refused the request"),
                                (lambda *a, **k: Resp("<html><body>A new page</body></html>"), "could not be read")):
                rows, err, _ = ask(sid, "cleaning", answer)
                assert rows == [] and err and err.startswith(label) and why in err, (sid, why, err)
                assert "secret-key" not in err, err
    finally:
        del os.environ["SAM_GOV_API_KEY"]


def test_a_search_asks_the_portal_itself():
    real, asked = {}, []
    for sid, (module, name) in WORLD_PORTALS.items():
        mod = sys.modules[f"etenders_scraper.sources.{module}"]
        real[sid] = mod, name, getattr(mod, name)
        setattr(mod, name, lambda kw, notes=None, s=sid: (asked.append((s, kw)), ([], f"{s} is down"))[1])
    try:
        for sid in WORLD_PORTALS:
            assert ps._fetch_source_first_page_one(sid, SOURCES[sid], "roofing")[2] == f"{sid} is down"
            assert registry._fetch_source_batch(sid, SOURCES[sid], "roofing")[2] == f"{sid} is down"
    finally:
        for mod, name, fn in real.values():
            setattr(mod, name, fn)
    assert asked == [(s, "roofing") for s in WORLD_PORTALS for _ in range(2)], asked


def run_job(sid, result):
    calls, real = [], ps.search_world_portal
    ps.search_world_portal = lambda s, kw, notes=None: (calls.append(kw), result)[1]
    try:
        job = ps.start_progressive_search(f"word {time.time()}", sid)
        for _ in range(100):
            _rows, meta, status = ps.job_snapshot(job)
            if status == "complete":
                break
            time.sleep(0.05)
        assert status == "complete", status
        return meta["portal_results"][sid], calls
    finally:
        ps.search_world_portal = real


def test_the_page_is_told_and_one_request_is_enough():
    r, calls = run_job("austender", ([], "Australia AusTender is switched off by its owner until 5pm Sunday 3 January 2027"))
    assert r["status"] == "error" and "3 January 2027" in r["message"] and len(calls) == 1, (r, calls)
    r, calls = run_job("sam_gov", ([], "USA (SAM.gov) is not set up on this site yet: it needs an access key from SAM.gov"))
    assert r["status"] == "error" and len(calls) == 1, (r, calls)
    r, calls = run_job("gebiz", ([], None))
    assert r["status"] == "empty" and r["message"] is None and len(calls) == 1, (r, calls)
    row = {"resource_id": "859214", "title": "Unterhaltsreinigung der Liegenschaft Mainz", "source": "bund", "source_label": "Germany (Bund.de)",
           "contracting_authority": "Bundesamt", "detail_url": "https://www.evergabe-online.de/tenderdetails.html?id=859214",
           "submission_deadline": SOON.strftime("%d/%m/%Y")}
    r, calls = run_job("bund", ([row], None))
    assert r["status"] == "ok" and r["count"] == 1 and len(calls) == 1, (r, calls)


def test_a_planned_shutdown_is_said_with_its_end():
    page = ("<title>Planned Shutdown</title><p>some Finance systems, including AusTender, will be offline from 5pm Thursday 24 December 2026 "
            "until 5pm Sunday 3 January 2027 AEDT</p>")
    _, err, _ = ask("austender", "cleaning", lambda *a, **k: Resp(page, 403))
    assert err == "Australia AusTender is switched off by its owner until 5pm Sunday 3 January 2027", err
    feed = ("<rss><channel><item><title>ATM1: Office cleaning</title><link>https://www.tenders.gov.au/Atm/Show/1</link><description>Cleaning &lt;b&gt;daily&lt;/b&gt;"
            "</description><pubDate>Mon, 04 Jan 2027 09:00:00 +1100</pubDate></item><item><title>ATM2: Aircraft</title><link>https://www.tenders.gov.au/Atm/Show/2</link></item></channel></rss>")
    rows, err, _ = ask("austender", "cleaning", lambda *a, **k: Resp(feed))
    assert err is None and [r["title"] for r in rows] == ["ATM1: Office cleaning"] and rows[0]["date_published"] == "04/01/2027", rows


def test_sam_gov_needs_a_key_and_says_so():
    os.environ.pop("SAM_GOV_API_KEY", None)
    _, err, _ = ask("sam_gov", "cleaning", raises(AssertionError("asked without a key")))
    assert "not set up on this site yet" in err, err
    os.environ["SAM_GOV_API_KEY"] = "k"
    data = {"totalRecords": 900, "opportunitiesData": [{"noticeId": "n1", "title": "Custodial  services", "solicitationNumber": "W9", "type": "Solicitation",
            "responseDeadLine": f"{SOON.isoformat()}T17:00:00-05:00", "postedDate": "2026-12-01", "uiLink": "https://sam.gov/opp/n1/view", "award": None}]}
    try:
        rows, err, notes = ask("sam_gov", "custodial", lambda *a, **k: Resp(data=data))
    finally:
        del os.environ["SAM_GOV_API_KEY"]
    assert err is None and notes["available"] == 900 and parse_deadline(rows[0]["submission_deadline"]) == SOON, rows


def test_ted():
    def notice(n, title, **k):
        return {"publication-number": n, "notice-title": {"deu": "x", "eng": title}, "buyer-name": {"deu": ["Stadt Landau"]}, "publication-date": "2026-12-24+01:00", **k}
    queries = []

    def answer(method, url, json=None, **_k):
        assert (method, url) == ("post", "https://api.ted.europa.eu/v3/notices/search")
        queries.append(json["query"])
        if json["query"].startswith("notice-title"):
            return Resp(data={"totalNoticeCount": 1, "notices": [notice(
                "1-2026", "Germany – School cleaning services – Reinigung", **{
                    "deadline-receipt-tender-date-lot": ["2020-01-01+01:00", f"{SOON.isoformat()}+01:00", "2099-01-01+01:00"], "classification-cpv": ["90919300", "90919300"],
                    "estimated-value-proc": "277000.00", "estimated-value-cur-proc": "EUR", "buyer-city": {"mul": ["Landau"]}, "procedure-type": "open"})]})
        return Resp(data={"totalNoticeCount": 2, "notices": [notice("1-2026", "again"), notice("2-2026", "Poland – Cleaning – Sprzątanie", **{
            "estimated-value-proc": "5", "estimated-value-cur-proc": "PLN"})]})
    rows, err, notes = ask("eu_ted", 'school "cleaning"', answer)
    assert err is None and [r["resource_id"] for r in rows] == ["1-2026", "2-2026"] and notes["available"] == 2, rows
    a = rows[0]
    assert a["title"].startswith("Germany – School cleaning") and a["submission_deadline"] == SOON.strftime("%d/%m/%Y"), a
    assert (a["location"], a["cpv_codes"], a["estimated_value_eur"], a["procedure"]) == ("Landau, Germany", "90919300", "277000.00", "Open"), a
    assert rows[1]["estimated_value_eur"] == "5 PLN" and rows[1]["submission_deadline"] == "See official notice"
    assert queries[0].startswith('notice-title ~ "school cleaning" AND') and 'FT ~ "school" AND FT ~ "cleaning"' in queries[1], queries


def test_ted_repeats_are_counted_once_and_the_gap_is_filled():
    pages = []

    def answer(_method, _url, json=None, **_k):
        pages.append(json["page"])
        first = 1 if json["page"] == 1 else 183
        numbers = [first + i for i in range(182)] + [1] * 68 if json["page"] == 1 else [first + i for i in range(250)]
        return Resp(data={"totalNoticeCount": 1506, "notices": [{"publication-number": f"{n}-2026", "notice-title": {"eng": f"France – Cleaning – {n}"},
                                                                "buyer-name": {"fra": ["Mairie"]}} for n in numbers]})
    rows, err, notes = ask("eu_ted", "cleaning", answer)
    assert err is None and len(rows) == len({r["resource_id"] for r in rows}) == 250 and pages == [1, 2] and notes["available"] == 1506, (len(rows), pages, notes)


def test_canadabuys():
    head = ("title-titre-eng,referenceNumber-numeroReference,tenderClosingDate-appelOffresDateCloture,unspscDescription-eng,noticeURL-URLavis-eng,"
            "contractingEntityName-nomEntitContractante-eng,procurementCategory-categorieApprovisionnement,tenderDescription-descriptionAppelOffres-eng")
    body = (f"\ufeff{head}\nWindow washing,SSC-26-00035853:T,{SOON.isoformat()}T14:00:00,*Building cleaning,,Shared Services Canada,*SRV,<p>Ottawa&rsquo;s offices</p>\n"
            f"Road salt,MX-1,{SOON.isoformat()}T14:00:00,*Salt,https://www.merx.com/1,Transport,*GD,Salt\n")
    asked = []
    back = net(lambda *a, **k: (asked.append(a), Resp(body))[1])
    try:
        rows, err = search_world_portal("canadabuys", "cleaning")
        assert err is None and [r["title"] for r in rows] == ["Window washing"], rows
        assert rows[0]["detail_url"] == "https://canadabuys.canada.ca/en/tender-opportunities/tender-notice/ssc-26-00035853t", rows[0]
        assert rows[0]["procurement_type"] == "Services" and "Ottawa’s offices" in rows[0]["description"] and parse_deadline(rows[0]["submission_deadline"]) == SOON
        assert search_world_portal("canadabuys", "salt")[0][0]["detail_url"] == "https://www.merx.com/1" and len(asked) == 1, "the 7 MB file is read once an hour"
    finally:
        back()


def gets_line(path, title, when, kind="RFT"):
    return (f'<tr class="tender"><td><a href="{path}">1</a></td><td>REF</td><td>{title}</td><td><abbr title="Request for Tenders">{kind}</abbr></td>'
            f"<td>{when} (Pacific/Auckland UTC+13:00)</td><td>Te Kura</td></tr>")


def test_gets():
    closing = f"5:00 PM {SOON.day} {SOON:%b} {SOON.year}"
    asked = []

    def answer(method, url, params=None, data=None, **_k):
        asked.append((method, url, data))
        if "Advanced" in url:
            assert data["srchStatus"] == "Published", data
            return Resp('<table id="treetbl">' + (gets_line("TAOTKP/ExternalTenderDetails.htm?id=35054390", "Accounts software", "9:00 AM 7 Oct 2026")
                        + gets_line("A/ExternalTenderDetails.htm?id=9", "Software panel", "9:00 AM 8 Oct 2026", "FPO") if "srchTenderNameKeywords" in data else "") + "</table>")
        if params.get("page") == 2:
            return Resp(gets_line("B/ExternalTenderDetails.htm?id=7", "Licences for new software", closing))
        return Resp('<a href="ExternalIndex.htm?page=2&orderBy=date">2</a>' + gets_line("TAOTKP/ExternalTenderDetails.htm?id=35054390", "Accounts software", closing))
    rows, err, _ = ask("gets_nz", "software", answer)
    by = {r["title"]: r for r in rows}
    assert err is None and set(by) == {"Accounts software", "Software panel", "Licences for new software"}, rows
    assert by["Accounts software"]["resource_id"] == "EC94FEAD0FD4", "a notice saved from the old feed keeps its number"
    assert parse_deadline(by["Accounts software"]["submission_deadline"]) == SOON and by["Software panel"]["submission_deadline"] == "See official notice"
    # the list of closing dates fails, the search does not: the rows stay and the reader is told
    rows, err, _ = ask("gets_nz", "software", lambda m, u, **k: Resp("", 500) if "Index" in u else answer(m, u, **k))
    assert len(rows) == 2 and "closing dates" in err, (rows, err)


def gebiz_page(codes, total, more=False, form=True):
    items = "".join(f'<div class="formSectionHeader6_TEXT">Tender - {c}</div><div class="formColumns_MAIN"><a href="/ptn/opportunity/directlink.xhtml?docCode={c}">Ship <span>CLEANING</span> {c}</a>'
                    '<div class="formOutputText_MAIN"><label><span>Agency</span></label><div class="formOutputText_VALUE-DIV">Ministry of Defence</div></div>'
                    f'<div class="formOutputText_HIDDEN-LABEL">Closing on</div><div class="formOutputText_HIDDEN-LABEL outputText_DATE-GREEN">{SOON.day:02d} {SOON:%b} {SOON.year}<br/>04:00PM</div></div>' for c in codes)
    nxt = '<input type="submit" name="contentForm:j_1:j_2_Next_2" value="Next"/>' if more else ""
    state = '<input type="hidden" name="javax.faces.ViewState" value="first"/>' if form else ""
    return (f'<form id="contentForm">{state}<input type="text" name="contentForm:j_9_searchBar_INPUT-SEARCH" value=""/>'
            f'<input type="submit" value="Open ({total})"/>{items}{nxt}</form>')


def test_gebiz():
    seen = {}

    def answer(method, url, params=None, data=None, **_k):
        if method == "get":
            return Resp(gebiz_page(["OLD"], 400) if params else gebiz_page(["A1", "A2"], 3, more=True))
        d = dict(data)
        if d["javax.faces.source"].endswith("BUTTON-GO"):
            seen["word"] = d["contentForm:j_9_searchBar_INPUT-SEARCH"]
            return Resp('<partial-response><redirect url="/ptn/opportunity/BOListing.xhtml"></redirect></partial-response>')
        return Resp(f'<partial-response><changes><update id="contentForm"><![CDATA[{gebiz_page(["A3"], 3, form=False)}]]></update>'
                    '<update id="j_id1:javax.faces.ViewState:0"><![CDATA[second]]></update></changes></partial-response>')
    rows, err, notes = ask("gebiz", "cleaning", answer)
    assert err is None and [r["resource_id"] for r in rows] == ["A1", "A2", "A3"] and notes["available"] == 3 and seen["word"] == "cleaning", (rows, err)
    assert rows[0]["title"] == "Ship CLEANING A1" and rows[0]["contracting_authority"] == "Ministry of Defence" and parse_deadline(rows[0]["submission_deadline"]) == SOON, rows[0]

    def none(method, url, params=None, **_k):
        if method == "get":
            return Resp(gebiz_page(["OLD"], 400) if params else "<p>No opportunity found for your search 'zz'.</p>")
        return answer(method, url, **_k)
    assert ask("gebiz", "zz", none)[:2] == ([], None)


def bund_page(ids, number):
    lines = "".join(f'<tr><td><a href="./tenderdetails.html?id={i}" data-evid="search_list_result">Reinigung {i}</a></td><td>Z-{i}</td><td>Bundesamt</td><td>55122 Mainz</td>'
                    f"<td>EU Offenes Verfahren</td><td>{SOON:%d.%m.%y}, 10:00</td><td>29.12.26</td></tr>" for i in ids)
    link = f'<a href="./search.html?0-1.-results-topToolbars-pageLink">{number + 1}</a>' if number < 9 else ""
    return f'<form id="ausschreibungssuche"></form><table>{lines}</table>{link}'


def test_bund():
    pages = []

    def answer(method, url, **_k):
        pages.append(url)
        return Resp(bund_page([len(pages) * 10, len(pages) * 10 + 1], len(pages)), url="https://www.evergabe-online.de/search.html?0")
    rows, err, _ = ask("bund", "Reinigung", answer)
    assert len(pages) == bund_api.MAX_PAGES and len(rows) == 10 and "more than these 10 newest" in err, (len(pages), len(rows), err)
    assert rows[0]["title"] == "Reinigung 10" and parse_deadline(rows[0]["submission_deadline"]) == SOON and rows[0]["date_published"] == "29/12/2026", rows[0]
    assert ask("bund", "zz", lambda *a, **k: Resp('<form id="ausschreibungssuche"></form>'))[:2] == ([], None)


def test_old_saved_copies_with_no_date_are_left_out():
    from etenders_scraper.sources.world_portals import old_undated_copy
    ago = lambda days: (datetime.now() - timedelta(days=days)).isoformat()  # noqa: E731
    copy = {"source": "gets_nz", "submission_deadline": "See official notice", "stored_at": ago(90)}
    assert old_undated_copy(copy) and old_undated_copy({**copy, "submission_deadline": None}) and old_undated_copy({**copy, "stored_at": ago(31) + "+00:00"})
    assert not old_undated_copy({**copy, "stored_at": ago(3)}), "seen lately: a future opportunity has no date yet"
    assert not old_undated_copy({**copy, "submission_deadline": "14/01/2027 14:00"}) and not old_undated_copy({**copy, "source": "pcs"})
    assert not old_undated_copy({**copy, "stored_at": None})


def test_e_mails_with_no_portals_chosen_leave_them_out():
    text = (Path(__file__).resolve().parent.parent / "tender_app" / "email_notifier.py").read_text(encoding="utf-8")
    assert "and s not in WORLD_PORTALS]" in text


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok:", name)
