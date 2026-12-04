"""How long a search waits for each portal.

Public Contracts Scotland answers slowly: 2.5 to 3 minutes for a broad word on live ("construction", "balfour beatty"), so the 45 s / 150 s every portal
gets marked it "timed out" or kept the search waiting. It now has 3 minutes for its first page and 10 minutes to finish listing; the other portals
keep their limits.
Run: python tests/test_portal_time_budgets.py
"""
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from etenders_scraper.sources.progressive_search import first_page_budget, full_list_budget


def test_public_contracts_scotland_gets_longer():
    assert first_page_budget("pcs") >= 180
    assert full_list_budget("pcs") >= 600
    print("ok    test_public_contracts_scotland_gets_longer")


def test_other_portals_keep_their_limits():
    assert first_page_budget("sell2wales") == 45 and full_list_budget("sell2wales") == 150
    assert first_page_budget("etenders_ni") == 100
    print("ok    test_other_portals_keep_their_limits")


def test_the_england_portals_are_done_within_30_seconds():
    for sid in ("find_tender", "contracts_finder", "procontract", "gca_agreements"):
        for phrases in (1, 5):
            assert first_page_budget(sid, phrases) == 30 and full_list_budget(sid, phrases) == 30, sid
    print("ok    test_the_england_portals_are_done_within_30_seconds")


def test_listing_never_gets_less_time_than_the_first_page():
    for sid in ("pcs", "find_tender", "sell2wales", "procontract", "etenders_ni", "contracts_finder", "etenders_ie", "gca_agreements", "unknown_portal"):
        assert full_list_budget(sid) >= first_page_budget(sid), sid
    print("ok    test_listing_never_gets_less_time_than_the_first_page")


def test_several_phrases_get_longer():
    assert first_page_budget("sell2wales", 3) >= 105 and full_list_budget("sell2wales", 3) == 300
    assert first_page_budget("pcs", 3) == 360 and full_list_budget("pcs", 3) == 600
    assert first_page_budget("sell2wales", 1) == 45
    print("ok    test_several_phrases_get_longer")


def test_comma_phrases_are_alternatives_on_loose_portals():
    from etenders_scraper.sources.progressive_search import matches_query
    q = "analytics, intelligence, platform"
    assert matches_query({"title": "Van Mounted Telescopic Platform"}, q, strict=True)
    assert not matches_query({"title": "Road gritting"}, q, strict=True)
    assert not matches_query({"title": "Activity centre"}, "Thetford Activity Interpretation", strict=True)
    print("ok    test_comma_phrases_are_alternatives_on_loose_portals")


def test_ireland_reads_each_phrase():
    from etenders_scraper.sources import registry
    asked, shown = [], []

    class Fake:
        def __init__(self, **_kw):
            pass

        def iter_advanced(self, filters):
            asked.append(filters.description)
            yield {"resource_id": filters.description, "title": filters.description}
            yield {"resource_id": "shared", "title": "shared"}

    real = registry.EtendersScraper
    registry.EtendersScraper = Fake
    try:
        rows, done = registry._fetch_ie_batch("etenders_ie", {"base_url": "x", "label": "IE"}, "analytics, platform",
                                              on_progress=lambda r: shown.append(len(r)))
    finally:
        registry.EtendersScraper = real
    assert done and asked == ["analytics", "platform"], asked
    assert sorted(r["resource_id"] for r in rows) == ["analytics", "platform", "shared"] and shown == [2, 3], (rows, shown)
    print("ok    test_ireland_reads_each_phrase")


if __name__ == "__main__":
    test_several_phrases_get_longer()
    test_comma_phrases_are_alternatives_on_loose_portals()
    test_ireland_reads_each_phrase()
    test_public_contracts_scotland_gets_longer()
    test_other_portals_keep_their_limits()
    test_listing_never_gets_less_time_than_the_first_page()
    print("6 passed, 0 skipped, 0 failed")
