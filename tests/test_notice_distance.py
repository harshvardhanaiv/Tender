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
