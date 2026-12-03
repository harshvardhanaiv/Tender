"""Town and county suggestions for the "Measure from" boxes.

Plain script: python tests/test_place_suggest.py   (no network: the postcodes.io lookup is passed in)"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tender_app import place_suggest as ps  # noqa: E402


def nothing(_q):
    return []


def labels(q, remote=nothing):
    return [p["label"] for p in ps.suggest(q, remote)]


def test_typing_a_county_offers_it_then_its_towns():
    got = labels("esse")
    assert got[:5] == ["Essex", "Chelmsford, Essex", "Colchester, Essex", "Southend, Essex", "Basildon, Essex"], got
    assert len(got) == ps.LIMIT, got


def test_typing_a_town():
    assert labels("chelm")[0] == "Chelmsford, Essex"
    assert labels("Maldon")[0] == "Maldon, Essex"
    assert labels("newcastle u")[0] == "Newcastle upon Tyne, Tyne and Wear"
    assert "Stoke-on-Trent, Staffordshire" in labels("stoke")
    assert labels("wexf")[0] == "Wexford, Ireland"


def test_nothing_for_a_postcode_or_one_letter():
    assert labels("e") == [] and labels("CM9") == [] and labels("") == []


def test_a_small_place_comes_from_the_lookup():
    village = {"label": "Essendine, Rutland", "lat": 52.70, "lon": -0.45}
    assert labels("essend", lambda q: [village]) == ["Essendine, Rutland"]


def test_a_saved_label_is_read_back():
    hit = ps.find("CHELMSFORD, ESSEX", nothing)
    assert hit and abs(hit["lat"] - 51.74) < 0.05, hit
    village = {"label": "Essendine, Rutland", "lat": 52.70, "lon": -0.45}
    assert ps.find("essendine, rutland", lambda q: [village]) == village
    assert ps.find("Nowhere, Atall", nothing) is None


def test_the_endpoints():
    import time

    import server
    app = server.create_app()
    c = app.test_client()
    assert c.get("/api/place-suggest?q=esse").status_code in (401, 403, 302)
    with c.session_transaction() as s:
        s["logged_in"], s["username"], s["last_activity"], s["csrf_token"] = True, "qa_route_test", time.time(), "t"
    r = c.get("/api/place-suggest?q=esse")
    assert r.status_code == 200 and r.get_json()["places"][0]["label"] == "Essex", r.get_data(as_text=True)[:200]
    got = c.get("/api/geocode?q=Chelmsford%2C%20Essex").get_json()
    assert got["found"] and got["name"] == "Chelmsford, Essex", got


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
