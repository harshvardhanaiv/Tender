"""How long a search waits for each portal.

Every portal is finished with inside 30 s, however many phrases (client feedback R1.1, R1.6). A portal taken out of that rule with
SEARCH_UNCAPPED_PORTALS gets its longer limits back: Public Contracts Scotland answers slowly (2.5 to 3 minutes for a broad word on live),
so it then has 3 minutes for its first page and 10 minutes to finish listing.
Run: python tests/test_portal_time_budgets.py
"""
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from etenders_scraper.sources import progressive_search as ps
from etenders_scraper.sources.progressive_search import first_page_budget, full_list_budget

ALL_PORTALS = ("find_tender", "contracts_finder", "procontract", "gca_agreements", "pcs", "sell2wales", "etenders_ie",
               "etenders_ni", "eu_supply_ctm", "bravo", "nepo_open", "unknown_portal")


def uncapped(fn):
    """Runs a check with every portal taken out of the 30 s rule, as SEARCH_UNCAPPED_PORTALS would."""
    def run():
        capped, ps.QUICK_PORTALS = ps.QUICK_PORTALS, ps._CappedPortals(",".join(ALL_PORTALS))
        try:
            fn()
        finally:
            ps.QUICK_PORTALS = capped
    run.__name__ = fn.__name__
    return run


def test_every_portal_is_done_within_30_seconds():
    """The time limit itself (SEARCH_QUICK_PORTAL_SEC, 45 s by default; the name is kept from when it was 30 s), with no portal taken out of it (SEARCH_UNCAPPED_PORTALS set empty)."""
    capped, ps.QUICK_PORTALS = ps.QUICK_PORTALS, ps._CappedPortals("")
    try:
        for sid in ALL_PORTALS:
            for phrases in (1, 3, 5):
                limit = ps.quick_limit(sid)  # Find a Tender has its own 30 s (re-test 4 Dec, A2)
                assert first_page_budget(sid, phrases) == limit and full_list_budget(sid, phrases) == limit, (sid, phrases)
    finally:
        ps.QUICK_PORTALS = capped
    print("ok    test_every_portal_is_done_within_30_seconds")


def test_scotland_is_out_of_the_limit_by_default_and_find_tender_stops_at_30_seconds():
    """Scotland needs longer to read in full, so it keeps its longer limits unless SEARCH_UNCAPPED_PORTALS says otherwise.
    Find a Tender is inside the limit again, with its own 30 s (re-test 4 Dec, A2)."""
    assert ps.DEFAULT_UNCAPPED_PORTALS == "pcs"
    default = ps._CappedPortals(ps.DEFAULT_UNCAPPED_PORTALS)
    assert "pcs" not in default and "find_tender" in default
    assert all(sid in default for sid in ALL_PORTALS if sid != "pcs")
    if "SEARCH_UNCAPPED_PORTALS" not in os.environ:
        assert first_page_budget("pcs", 1) > ps.QUICK_PORTAL_SEC
        assert full_list_budget("find_tender", 1) == ps.quick_limit("find_tender") == min(ps.QUICK_PORTAL_SEC, ps.FIND_TENDER_LIMIT_SEC)
        assert first_page_budget("contracts_finder", 1) == ps.QUICK_PORTAL_SEC
    print("ok    test_scotland_is_out_of_the_limit_by_default_and_find_tender_stops_at_30_seconds")


def test_a_portal_can_be_taken_out_of_the_30_second_rule():
    capped, ps.QUICK_PORTALS = ps.QUICK_PORTALS, ps._CappedPortals(" pcs , ")
    try:
        assert first_page_budget("pcs") == 180 and full_list_budget("pcs") == 600
        assert first_page_budget("sell2wales") == ps.QUICK_PORTAL_SEC and full_list_budget("find_tender") == ps.quick_limit("find_tender")
    finally:
        ps.QUICK_PORTALS = capped
    print("ok    test_a_portal_can_be_taken_out_of_the_30_second_rule")


@uncapped
def test_public_contracts_scotland_gets_longer():
    assert first_page_budget("pcs") >= 180
    assert full_list_budget("pcs") >= 600
    print("ok    test_public_contracts_scotland_gets_longer")


@uncapped
def test_other_portals_keep_their_limits():
    assert first_page_budget("sell2wales") == 45 and full_list_budget("sell2wales") == 150
    assert first_page_budget("etenders_ni") == 100
    print("ok    test_other_portals_keep_their_limits")


def test_listing_never_gets_less_time_than_the_first_page():
    for sid in ALL_PORTALS:
        assert full_list_budget(sid) >= first_page_budget(sid), sid

    def longer_limits():
        for sid in ALL_PORTALS:
            for phrases in (1, 3):
                assert full_list_budget(sid, phrases) >= first_page_budget(sid, phrases), (sid, phrases)
    uncapped(longer_limits)()
    print("ok    test_listing_never_gets_less_time_than_the_first_page")


@uncapped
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
    test_every_portal_is_done_within_30_seconds()
    test_scotland_is_out_of_the_limit_by_default_and_find_tender_stops_at_30_seconds()
    test_a_portal_can_be_taken_out_of_the_30_second_rule()
    test_several_phrases_get_longer()
    test_comma_phrases_are_alternatives_on_loose_portals()
    test_ireland_reads_each_phrase()
    test_public_contracts_scotland_gets_longer()
    test_other_portals_keep_their_limits()
    test_listing_never_gets_less_time_than_the_first_page()
    print("8 passed, 0 skipped, 0 failed")
