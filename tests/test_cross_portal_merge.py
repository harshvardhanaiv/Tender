"""S4 (9 Dec 2026): the same notice on two portals is one row; a partial match is kept out of the list and the count.
Run: python tests/test_cross_portal_merge.py
"""
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from tender_app.notice_merge import merge_across_portals

FAT = {"source": "find_tender", "title": "Boiler Replacement at Green Park School", "contracting_authority": "Kent County Council",
       "submission_deadline": "15/01/2027 12:00"}


def test_same_notice_is_merged():
    cf = {"source": "contracts_finder", "title": "GPS/24/01 - Green Park School: boiler replacement",
          "contracting_authority": "KENT COUNTY COUNCIL", "submission_deadline": "2027-01-15T12:00:00Z", "estimated_value": "152920"}
    kept, partial = merge_across_portals([dict(FAT), cf])
    assert len(kept) == 1 and not partial
    assert kept[0]["also_on"] == ["contracts_finder"] and kept[0]["estimated_value"] == "152920"
    print("ok    test_same_notice_is_merged")


def test_partial_match_goes_to_the_group():
    later = {"source": "contracts_finder", "title": "Green Park School boiler replacement works",
             "contracting_authority": "Kent County Council", "submission_deadline": "29/01/2027"}
    other_buyer = {"source": "proactis", "title": FAT["title"], "contracting_authority": "The Education People",
                   "submission_deadline": "15/01/2027"}
    kept, partial = merge_across_portals([dict(FAT), later, other_buyer])
    assert len(kept) == 1, kept
    assert len(partial) == 2 and all(p["maybe_same_as"]["source"] == "find_tender" for p in partial)
    print("ok    test_partial_match_goes_to_the_group")


def test_count_is_the_same_whichever_copy_comes_first():
    a = dict(FAT)
    b = {**FAT, "source": "contracts_finder", "title": "Green Park School - Boiler Replacement"}
    assert len(merge_across_portals([dict(a), dict(b)])[0]) == len(merge_across_portals([dict(b), dict(a)])[0]) == 1
    # two notices of one portal are never merged here
    c = {**FAT, "title": "Boiler Replacement at Green Park School (Lot 2)"}
    assert len(merge_across_portals([dict(a), c])[0]) == 2
    print("ok    test_count_is_the_same_whichever_copy_comes_first")


if __name__ == "__main__":
    test_same_notice_is_merged()
    test_partial_match_goes_to_the_group()
    test_count_is_the_same_whichever_copy_comes_first()
