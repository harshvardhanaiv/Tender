"""Placing search results for the "within N miles" filter.

Plain script: python tests/test_notice_distance.py"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tender_app import notice_distance as nd  # noqa: E402


def nobody(_name):
    return None


def where(row, stored=nobody, placed=nobody):
    return nd.locate(row, stored, placed)


def test_a_postcode_wins():
    nd._postcode_cache.clear()
    nd._postcode_cache["DE6 1DA"] = (53.01, -1.73)
    got = where({"title": "Heat pumps, Compton Street, Ashbourne, DE6 1DA", "location": "UKH3 - Essex",
                 "contracting_authority": "Derbyshire County Council"})
    assert got == {"points": [[53.01, -1.73, 0]], "basis": "postcode DE6 1DA", "approx": False}, got


def test_a_county_named_in_the_location():
    got = where({"location": "UKH3 - Essex"})
    assert got["points"] == [list(nd.AREAS["essex"])] and got["basis"] == "area named in the notice", got
    assert len(where({"location": "UKK1 - Gloucestershire, Wiltshire and Bristol/Bath area"})["points"]) == 4
    assert len(where({"location": "UKH3 - Essex; UKI - London"})["points"]) == 2


def test_wide_or_missing_places_stay_unknown():
    assert where({"location": "UKH3 - Essex; UK - United Kingdom", "contracting_authority": "Essex County Council"}) is None
    assert where({"location": "UK - United Kingdom"}) is None
    assert where({"location": "Location not specified", "contracting_authority": "Ministry of Defence"},
                 stored=lambda n: (51.5, -0.12, False)) is None
    assert where({"source": "gca_agreements", "contracting_authority": "Kent County Council"}) is None


def test_a_region_named_in_the_notice_places_it():
    assert where({"location": "UKM - Scotland", "contracting_authority": "A London Trust"})["points"] == [list(nd.REGION_CODES["UKM"])]
    got = where({"location": "UKC - North East (England); UKH3 - Essex"})
    assert got["points"] == [list(nd.REGION_CODES["UKC"]), list(nd.AREAS["essex"])], got


def test_a_borough_does_not_reach_as_far_as_the_city_in_its_name():
    got = where({"contracting_authority": "London Borough of Merton"}, stored=lambda n: (51.40, -0.19, True))
    assert got["points"][0][2] == 8, got


def test_the_buyer_places_a_notice_that_says_nothing():
    got = where({"contracting_authority": "Suffolk County Council"})
    assert got["basis"] == "buyer's area" and got["points"][0][2] == nd.AREAS["suffolk"][2], got
    got = where({"location": "Location not specified", "contracting_authority": "Essex County Council"},
                stored=lambda n: (51.74, 0.47, True))
    assert got["basis"] == "buyer's address" and got["points"][0][2] == nd.AREAS["essex"][2], got
    assert where({"contracting_authority": "Acme Trust"}, stored=lambda n: (51.0, 0.0, False))["points"] == [[51.0, 0.0, 0]]
    assert where({"contracting_authority": "Acme Trust"}, placed=lambda n: (51.0, 0.0, True))["basis"] == "buyer's area"
    assert where({"contracting_authority": "Acme Trust"}) is None


def test_area_names_match_whole_words_only():
    assert nd.areas_in("Solihull Council") == [list(nd.AREAS["solihull"])]
    assert nd.areas_in("North Yorkshire") == [list(nd.AREAS["north yorkshire"])]
    assert nd.areas_in("Yorkshire Water") == [] and nd.areas_in("Kentwood Academy") == []


def test_a_public_body_is_placed_by_the_town_in_its_name():
    for buyer, town in (("Newcastle City Council", "newcastle"), ("Nuneaton and Bedworth Borough Council", "nuneaton"),
                        ("Breckland District Council", "breckland"), ("Merthyr Tydfil Housing Association", "merthyr tydfil"),
                        ("Frome Town Council", "frome"), ("Newcastle-under-Lyme Borough Council", "newcastle-under-lyme")):
        got = where({"source": "find_tender", "contracting_authority": buyer})
        assert got and got["points"] == [list(nd.TOWNS[town])] and got["basis"] == "buyer's area", (buyer, got)


def test_a_company_is_not_placed_by_a_town_in_its_name():
    for buyer in ("Preston & Sons Ltd", "Halifax Scaffolding Limited", "PROSPER"):
        assert where({"source": "contracts_finder", "contracting_authority": buyer}) is None, buyer


def test_a_town_in_the_notice_location_places_it():
    got = where({"source": "sell2wales", "location": "Central Valleys (Merthyr Tydfil, Rhondda Cynon Taf)"})
    assert got["basis"] == "area named in the notice" and len(got["points"]) == 2, got


def test_a_one_country_portal_is_the_last_resort():
    for source, buyer in (("etenders_ie", "Bord na Mona PLC"), ("etenders_ie", "Department of Education"),
                          ("etenders_ni", "Choice Housing"), ("pcs", "Acme Trust"), ("sell2wales", "Barcud Shared Services")):
        got = where({"source": source, "contracting_authority": buyer})
        assert got and got["basis"].endswith("going by the portal"), (source, buyer, got)
    # central government on the Scottish and Welsh portals, and the UK-wide portals, stay unknown
    assert where({"source": "sell2wales", "contracting_authority": "Welsh Government"}) is None
    assert where({"source": "find_tender", "contracting_authority": "Sellafield Ltd"}) is None
    # anything better still wins, and a mix with a place that cannot be read stays unknown
    assert where({"source": "pcs", "contracting_authority": "Fife Council"})["basis"] == "buyer's area"
    assert where({"source": "sell2wales", "location": "East Wales; UK - All", "contracting_authority": "Acme Trust"}) is None


def test_an_irish_buyer_is_not_placed_in_a_british_town():
    got = where({"source": "etenders_ie", "contracting_authority": "Newcastle West Community School"})
    assert got["basis"] == "Ireland, going by the portal", got


def test_irish_notices_leave_a_search_around_essex_but_not_around_dublin():
    from math import asin, cos, radians, sin, sqrt
    lat, lon, slack = nd.PORTAL_COUNTRY["etenders_ie"][1]

    def km(a, b):
        h = sin(radians(lat - a) / 2) ** 2 + cos(radians(a)) * cos(radians(lat)) * sin(radians(lon - b) / 2) ** 2
        return 12742 * asin(sqrt(h))

    assert km(51.73, 0.68) - slack > 150 * 1.609, "Maldon, 150 miles"
    assert km(53.35, -6.26) - slack <= 10 * 1.609, "Dublin, 10 miles"


def test_a_failed_postcode_lookup_is_tried_again():
    real = nd.urllib.request.urlopen
    nd._postcode_cache.clear()
    nd.urllib.request.urlopen = lambda *a, **k: (_ for _ in ()).throw(OSError("down"))
    try:
        out = nd.locate_all([{"key": "a", "title": "Works at CM9 5ED", "contracting_authority": "Essex County Council"}], nobody)
        assert out["a"]["basis"] == "buyer's area" and "CM9 5ED" not in nd._postcode_cache
    finally:
        nd.urllib.request.urlopen = real


def test_the_endpoint():
    import time

    import server
    app = server.create_app()
    c = app.test_client()
    headers = {"X-Requested-With": "XMLHttpRequest"}
    assert c.post("/api/tender-locations", json={"rows": []}, headers=headers).status_code in (401, 403)
    with c.session_transaction() as s:
        s["logged_in"], s["username"], s["last_activity"], s["csrf_token"] = True, "qa_route_test", time.time(), "t"
    headers["X-CSRF-Token"] = "t"
    r = c.post("/api/tender-locations", json={"rows": [{"key": "k1", "location": "UKH3 - Essex"}, {"key": "k2"}]}, headers=headers)
    assert r.status_code == 200, (r.status_code, r.get_data(as_text=True)[:200])
    got = r.get_json()["locations"]
    assert got["k1"]["points"] and got["k2"] is None, got
    assert c.post("/api/tender-locations", json={"rows": "x"}, headers=headers).status_code == 400


def test_smaller_region_codes_have_their_own_centre_and_a_whole_region_is_marked():
    """Client re-test 4 Dec, C1: Thanet (UKJ44, East Kent) and Rother (UKJ22, East Sussex) were both "about 35 mi" from
    N3 2JX, the centre of the whole South East."""
    kent = nd.locate({"location": "UKJ44"}, lambda n: None)
    assert kent["points"] == [[51.22, 1.2, 22.0]] and kent["basis"] == "region in the notice: East Kent" and not kent.get("region"), kent
    sussex = nd.locate({"location": "UKJ22"}, lambda n: None)
    assert sussex["basis"] == "region in the notice: East Sussex", sussex
    whole = nd.locate({"location": "UKJ"}, lambda n: None)
    assert whole["region"] is True and whole["basis"] == "the notice names only South East England", whole
    assert len(whole["points"][0]) == 4, "a whole region keeps its box"
    assert nd.locate({"location": "UKJ4 - Kent"}, lambda n: None)["points"] == [list(nd.AREAS["kent"])], "a named county still wins"


if __name__ == "__main__":
    failed = 0
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            try:
                fn()
                print("ok  ", name)
            except Exception as exc:  # noqa: BLE001
                failed += 1
                print("FAIL", name, type(exc).__name__, exc)
    sys.exit(1 if failed else 0)
