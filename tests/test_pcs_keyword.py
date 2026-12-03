"""Public Contracts Scotland: the search word must be submitted, and its matches kept (3 Dec 2026).

Run: python tests/test_pcs_keyword.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from etenders_scraper.sources import bravo_search as bs
from etenders_scraper.sources import progressive_search as ps

BOX = '<input name="ctl00$maincontent$txtKeywords" value="{}"/>'


class Reply:
    def __init__(self, text):
        self.text = text

    def raise_for_status(self):
        pass


class Session:
    def __init__(self, applies=True):
        self.applies, self.calls = applies, []

    def get(self, url, **kw):
        self.calls.append(("GET", kw.get("params")))
        return Reply('<input id="__VIEWSTATE" name="__VIEWSTATE" value="v"/>' + BOX.format(""))

    def post(self, url, data=None, **kw):
        self.calls.append(("POST", data))
        return Reply(BOX.format(data["ctl00$maincontent$txtKeywords"] if self.applies else ""))


def test_word_is_submitted_in_the_form():
    s = Session()
    bs._pcs_initial_search(s, "u", "title: analytics", 30)
    assert [c[0] for c in s.calls] == ["GET", "POST"]
    assert s.calls[0][1] is None
    assert s.calls[1][1]["ctl00$maincontent$txtKeywords"] == "analytics"
    assert s.calls[1][1]["__VIEWSTATE"] == "v"


def test_no_word_is_the_plain_list():
    for word in ("", "all"):
        s = Session()
        bs._pcs_initial_search(s, "u", word, 30)
        assert [c[0] for c in s.calls] == ["GET"]


def test_a_search_that_did_not_apply_is_an_error():
    try:
        bs._pcs_initial_search(Session(applies=False), "u", "analytics", 30)
    except RuntimeError:
        return
    raise AssertionError("the newest notices were accepted as results")


def test_matches_on_hidden_text_are_kept():
    assert "pcs" not in ps.LOOSE_MATCH_SOURCES  # the rows carry only a title and buyer
    assert "pcs" in ps.NO_SPELLING_RETRY


if __name__ == "__main__":
    tests = [v for k, v in list(globals().items()) if k.startswith("test_")]
    for t in tests:
        t()
    print(f"{len(tests)} passed")
