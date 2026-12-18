"""The county filter places a notice by the places it names (client feedback, 3 Dec 2026: R1.3, R1.4).
Run: python tests/test_county_match.py
"""
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from tender_app.county_match import CountyPlaces, decide, is_nationwide

ALIASES = {"Essex": ["southend", "thurrock", "essex"], "Norfolk": ["norwich", "norfolk"], "Suffolk": ["ipswich", "suffolk"],
           "Greater London": ["london"]}
PLACES = CountyPlaces(ALIASES, {}, ["Kent", "Essex", "Norfolk", "Suffolk"])
SOUTH_EAST = ["Essex", "Kent", "Suffolk"]
# Sir Roger Manwood's heat pump: any region of the UK, so only the buyer's address says Kent
EVERYWHERE = "; ".join(["UKC - North East (England)", "UKD - North West (England)", "UKE - Yorkshire and the Humber",
                        "UKF - East Midlands (England)", "UKG - West Midlands (England)", "UKH - East of England", "UKI - London",
                        "UKJ - South East (England)", "UKK - South West (England)"])


def verdict(row, selected, mentioned=False):
    return decide(PLACES.place_of(row), selected, mentioned)


def test_towns_and_medway_count_as_kent():
    for location in ("UKJ41 - Medway", "Sandwich", "UKJ44 - East Kent", "CT13 9JX", "Maidstone"):
        assert verdict({"location": location}, ["Kent"]) is True, location
    assert verdict({"location": "UK - United Kingdom", "contracting_authority": "Medway Council"}, ["Kent"]) is True
    print("ok    test_towns_and_medway_count_as_kent")


def test_a_norfolk_notice_stays_out_whatever_its_wording_says():
    for row in ({"location": "Norwich", "contracting_authority": "Norfolk County Council"},
                {"location": "UKH1 - East Anglia", "contracting_authority": "Norfolk County Council"},
                {"location": "", "contracting_authority": "Norfolk County Council"},
                {"location": "UKH16 - North and West Norfolk", "contracting_authority": "A Housing Trust"}):
        assert verdict(row, SOUTH_EAST, mentioned=True) is False, row
        assert verdict(row, ["Norfolk"]) is True, row
    print("ok    test_a_norfolk_notice_stays_out_whatever_its_wording_says")


def test_wording_counts_only_when_the_places_do_not_decide():
    wide = {"location": "UKH - East of England", "contracting_authority": "A Housing Trust"}
    assert verdict(wide, SOUTH_EAST, mentioned=True) is True
    assert verdict(wide, SOUTH_EAST) is None
    assert verdict({"location": "UKM75 - Edinburgh, City of"}, ["Essex"]) is None
    assert verdict({"location": "Norwich"}, SOUTH_EAST, mentioned=True) is False
    print("ok    test_wording_counts_only_when_the_places_do_not_decide")


def test_a_nationwide_notice_is_placed_by_the_buyers_address():
    row = {"location": EVERYWHERE, "contracting_authority": "SIR ROGER MANWOOD 'S SCHOOL"}
    assert is_nationwide(EVERYWHERE) and is_nationwide("UK - United Kingdom") and not is_nationwide("UKJ4 - Kent")
    assert verdict(row, ["Kent"]) is None
    row.update(buyer_locality="Sandwich", buyer_postcode="CT13 9JX", buyer_region_code="UKJ44")
    assert verdict(row, ["Kent"]) is True
    assert verdict(row, ["Norfolk"]) is None
    print("ok    test_a_nationwide_notice_is_placed_by_the_buyers_address")


def test_buyer_postcode_and_nhs_name_place_a_notice():
    # S2 (9 Dec 2026): notices with no place of their own were hidden as "no location stated"
    from tender_app.county_match import buyer_counties, place_from_buyer
    for postcode, county in (("CM1 1QH", "Essex"), ("IP1 2AA", "Suffolk"), ("CO4 5JL", "Essex"), ("TN23 1AA", "Kent"),
                             ("TN34 1AA", "East Sussex"), ("DA1 1AA", "Kent"), ("RM17 6AA", "Essex"), ("RM1 1AA", "Greater London")):
        assert PLACES.named_in(postcode) == [county], (postcode, PLACES.named_in(postcode))
    row = {"location": "Location not specified", "buyer_postcode": "CM1 1QH"}
    assert verdict(row, SOUTH_EAST) is True
    nhs = {"location": "", "contracting_authority": "East Suffolk and North Essex NHS Foundation Trust"}
    assert verdict(nhs, ["Suffolk"]) is True and verdict(nhs, ["Essex"]) is True
    assert buyer_counties(PLACES.place_of(nhs)) == [] and not place_from_buyer(nhs, PLACES)
    # a trust's name never rules a county out
    london = {"location": "", "contracting_authority": "North East London NHS Foundation Trust"}
    assert verdict(london, ["Essex"], mentioned=True) is True
    print("ok    test_buyer_postcode_and_nhs_name_place_a_notice")


def test_s2_district_councils_homes_and_national_frameworks():
    # S2 (v1 re-test, 18 Dec 2026): 35 notices were still hidden as "no location stated" in an Essex / Kent / Suffolk search
    from tender_app.county_match import mark_national_framework, place_from_buyer, row_place_unstated
    # a district council that names no county
    tendring = {"location": "", "contracting_authority": "Tendring District Council"}
    assert verdict(tendring, SOUTH_EAST) is True and verdict(tendring, ["Kent"]) is False
    # homes / colleges named for another county are elsewhere, not "no location"
    ealing = CountyPlaces({**ALIASES, "Greater Manchester": ["trafford", "manchester"]}, {}, ["Kent", "Essex", "Suffolk", "Greater Manchester"])
    trafford = {"location": "", "contracting_authority": "Trafford College"}
    assert decide(ealing.place_of(trafford), SOUTH_EAST, False) is False
    assert decide(ealing.place_of(trafford), ["Greater Manchester"], False) is True
    # ... and one named for a selected county stays in
    assert verdict({"location": "", "contracting_authority": "South Essex Homes Ltd"}, SOUTH_EAST) is True
    # a national framework is UK-wide: kept for every county, and not "no location"
    gca = {"source": "gca_agreements", "location": None, "contracting_authority": "Government Commercial Agency (GCA / CCS)",
           "title": "G-Cloud 15"}
    assert row_place_unstated(gca) and mark_national_framework(gca) and not row_place_unstated(gca)
    assert gca["location"] == "UK-wide framework" and gca["location_source"] == "national framework"
    for counties in (SOUTH_EAST, ["Norfolk"], ["Kent"]):
        assert decide(PLACES.place_of(gca), counties, False) is True
    assert not mark_national_framework({"source": "contracts_finder", "location": None})
    # the town in a Contracts Finder title places a notice that has no location
    southend = {"source": "contracts_finder", "location": None, "contracting_authority": "A Housing Company",
                "title": "GB-Southend: M1920-03 Supply & Installation of New Boilers"}
    assert place_from_buyer(southend, PLACES) and "Essex" in southend["location"]
    assert southend["location_source"] == "town in the title"
    plain = {"source": "contracts_finder", "location": None, "title": "Boiler replacement in Southend"}
    assert not place_from_buyer(plain, PLACES)  # only the "GB-Town:" prefix is read, not any word in the title
    print("ok    test_s2_district_councils_homes_and_national_frameworks")


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
