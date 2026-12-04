"""A saved search whose alerts are switched off is left out of the alert emails, even when the same words are among the
recent searches (client feedback R2.5). No database. Run: python tests/test_saved_search_alerts.py"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tender_app.email_notifier import muted_saved_queries  # noqa: E402


class Cursor:
    def __init__(self, rows):
        self.rows = rows

    def execute(self, sql, params=()):
        assert "alerts_enabled" in sql and params == ("zz",)

    def fetchall(self):
        return self.rows


def test_only_searches_switched_off_everywhere_are_muted():
    rows = [("boiler", False), ("roofing", True), ("heating", False), ("heating", True)]
    assert muted_saved_queries(Cursor(rows), "zz") == {"boiler"}


def test_nothing_is_muted_without_saved_searches():
    assert muted_saved_queries(Cursor([]), "zz") == set()


if __name__ == "__main__":
    test_only_searches_switched_off_everywhere_are_muted()
    test_nothing_is_muted_without_saved_searches()
    print("2 of 2 passed")
