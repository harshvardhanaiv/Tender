"""TF-R1 of the Client Feedback Fix Plan (release plan 7 Dec 2026): tenders stop disappearing.

"boiler replacement" in Essex, Kent and Suffolk listed 9 tenders, then 6 once Find a Tender's live check landed: its live rows
say "Location not specified" where the saved copy said "County Hall, Maidstone, UK-J4", so Green Park and Adington Primary
School (Kent County Council) were hidden as "no location stated".
Run: python tests/test_tf_r1.py
"""
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from tender_app.county_match import (CountyPlaces, buyer_counties, decide, place_from_buyer,  # noqa: E402
                                     place_unstated, row_place_unstated)
from tender_app.notice_merge import merge_copies  # noqa: E402

ALIASES = {"Essex": ["southend", "thurrock", "essex"], "Suffolk": ["ipswich", "suffolk"]}
PLACES = CountyPlaces(ALIASES, {}, ["Kent", "Essex", "Suffolk", "Norfolk"])
SELECTED = ["Essex", "Kent", "Suffolk"]
GREEN_PARK_LIVE = {"source": "find_tender", "resource_id": "115110-2026", "title": "Green Park Community Primary School Boiler Replacement",
                   "contracting_authority": "Kent County Council", "location": "Location not specified",
                   "detail_url": "https://www.find-tender.service.gov.uk/Notice/115110-2026"}
GREEN_PARK_SAVED = {"source": "find_tender", "resource_id": "ocds-h6vhtk-0612ab",
                    "title": "Green Park Community Primary School Boiler Replacement", "contracting_authority": "Kent County Council",
                    "location": "County Hall, Maidstone, UK-J4",
                    "detail_url": "https://www.find-tender.service.gov.uk/Notice/115110-2026"}


def test_no_place_wording():
    for text in ("", "Location not specified", "location not stated", "Not specified", "UK - United Kingdom", "United Kingdom",
                 "UK", "n/a", "Unknown", "Location not specified; UK - United Kingdom"):
        assert place_unstated(text), text
    for text in ("County Hall, Maidstone, UK-J4", "UKJ4 - Kent", "UKJ - South East (England)", "Medway",
                 "Location not specified; UKJ4 - Kent"):
        assert not place_unstated(text), text
    assert row_place_unstated({"location": "Location not specified", "region": ""})
    assert not row_place_unstated({"location": "Location not specified", "region": "UKJ4"})
    print("ok    'Location not specified' and 'UK - United Kingdom' name no place; any real entry does")


def test_live_copy_keeps_the_saved_place():
    for order in ((GREEN_PARK_LIVE, GREEN_PARK_SAVED), (GREEN_PARK_SAVED, GREEN_PARK_LIVE)):
        rows = merge_copies([dict(r) for r in order])
        assert len(rows) == 1, rows
        assert rows[0]["location"] == "County Hall, Maidstone, UK-J4", rows[0]
    other = dict(GREEN_PARK_SAVED, location="UKJ4 - Kent")
    live = dict(GREEN_PARK_LIVE, location="UKJ44 - East Kent")
    assert merge_copies([live, other])[0]["location"] == "UKJ44 - East Kent", "a stated live place still wins"
    print("ok    a live copy with no place never replaces the saved one, whichever comes first")


def test_buyer_places_the_notice():
    for row, county in ((GREEN_PARK_LIVE, ["Kent"]), (dict(GREEN_PARK_LIVE, contracting_authority="Medway Council"), ["Kent"]),
                        (dict(GREEN_PARK_LIVE, contracting_authority="Essex County Council"), ["Essex"])):
        assert buyer_counties(PLACES.place_of(row)) == county, row["contracting_authority"]
    # a company's name is no guide to where the work is; an NHS trust's name puts a notice in its counties (S2),
    # though it never rules a county out (NELFT also works in Essex)
    assert buyer_counties(PLACES.place_of(dict(GREEN_PARK_LIVE, contracting_authority="Kent Boilers Limited"))) == []
    assert buyer_counties(PLACES.place_of(dict(GREEN_PARK_LIVE, contracting_authority="Kent Community Health NHS Trust"))) == []

    row = dict(GREEN_PARK_LIVE)
    assert place_from_buyer(row, PLACES)
    assert row["location"] == "Kent" and row["location_source"] == "buyer", row
    assert not row_place_unstated(row) and decide(PLACES.place_of(row), SELECTED, False) is True
    row = dict(GREEN_PARK_LIVE, buyer_locality="MAIDSTONE", buyer_postcode="ME14 1XQ")
    assert place_from_buyer(row, PLACES)
    assert row["location"] == "Maidstone, Kent" and row["location_source"] == "buyer's address", row
    stated = dict(GREEN_PARK_LIVE, location="UKJ44 - East Kent")
    assert not place_from_buyer(stated, PLACES) and stated["location"] == "UKJ44 - East Kent"
    nowhere = dict(GREEN_PARK_LIVE, contracting_authority="A Housing Association")
    assert not place_from_buyer(nowhere, PLACES) and nowhere["location"] == "Location not specified"
    print("ok    Kent County Council -> Kent (with Maidstone when its address is known) before 'no location'")


def test_a_norfolk_buyer_stays_out():
    row = dict(GREEN_PARK_LIVE, contracting_authority="Norfolk County Council")
    place_from_buyer(row, PLACES)
    assert row["location"] == "Norfolk" and decide(PLACES.place_of(row), SELECTED, False) is False
    print("ok    a council elsewhere is placed there, so it stays out of an Essex/Kent/Suffolk search")


def test_somewhere_else_is_not_no_location():
    from tender_app.county_match import COUNTY_NATION, nation_elsewhere
    assert COUNTY_NATION.get("kent") == "England" and COUNTY_NATION.get("aberdeenshire") == "Scotland", "read from uk_counties.js"
    assert nation_elsewhere({"source": "pcs", "location": ""}, SELECTED)
    assert not nation_elsewhere({"source": "pcs", "location": ""}, ["Aberdeenshire", "Kent"])
    assert nation_elsewhere({"source": "find_tender", "contracting_authority": "National Museums Scotland"}, SELECTED)
    assert nation_elsewhere({"source": "contracts_finder", "contracting_authority": "Welsh Government"}, SELECTED)
    assert not nation_elsewhere({"source": "find_tender", "contracting_authority": "NHS Property Services Limited"}, SELECTED)
    aliases = {"Greater London": ["london", "merton", "barking", "dagenham"], "Glasgow City": ["glasgow"], **ALIASES}
    places = CountyPlaces(aliases, {}, ["Kent", "Essex", "Suffolk", "Norfolk", "Greater London", "Glasgow City"])
    for buyer, county in (("London Borough of Merton", "Greater London"), ("Diocese of Norwich Education and Academies Trust", "Norfolk")):
        row = {"source": "find_tender", "contracting_authority": buyer, "location": ""}
        assert buyer_counties(places.place_of(row)) == [county], buyer
        assert place_from_buyer(row, places) and decide(places.place_of(row), SELECTED, False) is False, buyer
    nelft = {"source": "find_tender", "contracting_authority": "North East London NHS Foundation Trust", "location": "UK - United Kingdom"}
    assert not place_from_buyer(nelft, places) and decide(places.place_of(nelft), ["Essex"], False) is None, "not ruled out of Essex"
    print("ok    a Scottish portal or buyer, a London borough or a diocese elsewhere is out; an NHS trust is not judged by its name")


if __name__ == "__main__":
    for fn in (test_no_place_wording, test_live_copy_keeps_the_saved_place, test_buyer_places_the_notice,
               test_a_norfolk_buyer_stays_out, test_somewhere_else_is_not_no_location):
        fn()
    print("ALL PASSED")
