"""28 Dec 2026, the 19 suggestions of the UX test: the server's part (S3 key dates, S11 label, S18 what a charge was for)."""
import json
import os
import sys
from datetime import date

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from flask import Flask

from tender_app import metering
from tender_app.blueprints import pipeline_dates_bp as kd


def test_dates_are_read_only_when_whole():
    assert kd.read_date("2027-01-15T12:00:00Z") == date(2027, 1, 15)
    assert kd.read_date("noon on 15/01/2027") == date(2027, 1, 15)
    assert kd.read_date("Friday 15th January 2027, 12:00") == date(2027, 1, 15)
    for vague in ("", None, "15 January", "mid January 2027", "31/02/2027", "TBC"):
        assert kd.read_date(vague) is None, vague


def test_notice_and_document_dates():
    crawl = json.dumps({"deadlines": [{"date": "10/01/2027", "iso": "2027-01-10", "kind": "clarification", "context": "a\u0000b"},
                                      {"date": "20/01/2027", "iso": "2027-01-20", "kind": "submission"}]})
    assert kd.dates_from_crawl(crawl) == [("clarification", date(2027, 1, 10))]
    prop = {"dissection": {"clarification_deadline": {"date": "11/01/2027"},
                           "key_dates": [{"event": "Site visit", "date": "12/01/2027"}, {"event": "Open days", "date": "13 January 2027"},
                                         {"event": "Contract start", "date": "01/04/2027"}, {"event": "Clarification deadline", "date": "11/01/2027"}]}}
    assert kd.dates_from_proposal(json.dumps(prop)) == [("clarification", date(2027, 1, 11)), ("site_visit", date(2027, 1, 12)), ("site_visit", date(2027, 1, 13))]
    # with no date of its own, the last day for questions comes from the timetable, never the buyer's day for answering
    only = {"dissection": {"key_dates": [{"event": "Responses to clarification questions issued", "date": "14/01/2027"}, {"event": "Last date for queries", "date": "09/01/2027"}]}}
    assert kd.dates_from_proposal(only) == [("clarification", date(2027, 1, 9))]
    for bad in ("", "not json", "[]", None, "{}", '{"dissection": "x"}'):
        assert kd.dates_from_proposal(bad) == [] and kd.dates_from_crawl(bad) == []


class _Cur:
    def __init__(self, *results): self.results, self.sql = list(results), []
    def execute(self, sql, params=None): self.sql.append((sql, params)); self.now = self.results.pop(0)
    def fetchall(self): return self.now


def test_only_own_open_tenders_in_the_next_two_weeks():
    crawl = json.dumps({"deadlines": [{"iso": "2027-01-10", "kind": "clarification"}, {"iso": "2026-12-20", "kind": "clarification"}, {"iso": "2027-03-01", "kind": "clarification"}]})
    prop = json.dumps({"dissection": {"clarification_deadline": {"date": "10/01/2027"}, "key_dates": [{"event": "Site visit", "date": "08/01/2027"}]}})
    cur = _Cur([("12345",), ("find_tender:9",)], [("etenders_ie:12345", crawl)], [("etenders_ie:12345", prop)])
    rows = kd.key_dates(cur, "me", date(2027, 1, 1))
    assert rows == [{"tender_key": "12345", "kind": "site_visit", "iso": "2027-01-08"}, {"tender_key": "12345", "kind": "clarification", "iso": "2027-01-10"}], rows
    assert cur.sql[0][1] == ("me",) and cur.sql[2][1][0] == "me", "only the signed-in user's tenders and bids"
    assert kd.key_dates(_Cur([]), "me", date(2027, 1, 1)) == []


def test_what_a_charge_was_for():
    app = Flask(__name__)
    for body, want in (({"tender": {"title": "Roof works"}}, "Roof works"), ({"title": "A bid"}, "A bid"), ({"tender": {}, "tender_title": "B"}, "B"),
                       ({"proposal": {"title": "C"}}, "C"), ({}, ""), ([1], "")):
        with app.test_request_context("/x", method="POST", json=body):
            assert metering._ref() == want, body

    class Conn:
        rolled = 0
        def rollback(self): self.rolled += 1
    c = Conn()
    with app.test_request_context("/x"):
        assert metering._ref(lambda _c: "Acme Ltd", c) == "Acme Ltd"
        assert metering._ref(lambda _c: 1 / 0, c) == "" and c.rolled == 1, "a name that cannot be read never stops the action"


def test_supplier_charge_names_the_supplier():
    from tender_app.blueprints import suppliers_bp as sb
    src = open(sb.__file__, encoding="utf-8").read()
    assert src.count("ref=_supplier_name)") == 2


def test_a_trade_is_offered_for_words_only_and_an_empty_search_works():
    from tender_app.blueprints.suppliers_bp import _could_be_a_trade as could, _search_suppliers_uncached as search
    assert could("roofing") and could("M&E works") and not could("") and not could(None) and not could("14127456")
    # a name imported inside the search function would hide the module's own: an empty search then failed
    assert "re" not in search.__code__.co_varnames or "_could_be_a_trade" in search.__code__.co_names


def test_credit_history_names_every_kind_of_charge():
    from tender_app.blueprints.billing_bp import ledger_item as item
    want = {"rfq_scope_draft": "Quote request draft", "bd_playbook": "BD playbook", "supplier_summary": "Supplier summary", "planning_search": "Planning search",
            "extract_gantt": "Gantt chart", "generate_methodology": "Methodology", "enrich_proposal": "Bid improvement", "proposal": "Bid response",
            "download_proposal": "Download", "summary": "Summary", "deep_analysis": "Deep analysis", "monthly_plan": "Monthly allowance"}
    assert {k: item(k, -1) for k in want} == want
    assert item("refund_proposal", 10) == "Refund: Bid response"


def test_buyer_label_says_what_it_is():
    src = open(os.path.join("tender_app", "blueprints", "buyers_bp.py"), encoding="utf-8").read()
    assert "Similar to your wins" not in src and src.count('"Buys what you sell"') == 2


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            print("ok   ", name)
