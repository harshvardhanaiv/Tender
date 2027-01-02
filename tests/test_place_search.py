"""Run: python tests/test_place_search.py  (needs the local database; its rows are rolled back)

31 Dec 2026: "cleaner in berkshire" in Team > Suppliers listed laundry and catering firms from anywhere."""
import os
import sys

os.environ.setdefault("ENABLE_SCHEDULERS", "0")
os.environ.setdefault("ENABLE_EMAIL_SCHEDULER", "0")
os.environ.setdefault("EMAIL_DRY_RUN", "1")
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

from tender_app.db import get_db_connection  # noqa: E402
from tender_app.place_query import find_place, split_trade_place, suppliers_in_place, work_word  # noqa: E402

WORD = "zzplaceqa"


def test_split():
    for q, trade, label in (("cleaner in berkshire", "cleaner", "Berkshire"), ("cleaning berkshire", "cleaning", "Berkshire"),
                            ("roofing near Reading", "roofing", "Reading"), ("roofing in West Berkshire", "roofing", "Berkshire"),
                            ("roofing in kent and essex", "roofing", "Kent and Essex"), ("flooring in cork", "flooring", "Cork"),
                            ("security in the north west", "security", "the North West"), ("catering in Scotland", "catering", "Scotland"),
                            ("painting in london", "painting", "London")):
        got, place = split_trade_place(q)
        assert (got, place and place.label) == (trade, label), (q, got, place)
    for q in ("software in education", "work in progress", "meter reading", "flooring cork", "print in house", "berkshire", "", None):
        assert split_trade_place(q) == (str(q or ""), None), q
    assert find_place("kent and nowhereshire") is None, "every part has to be a place"
    assert work_word("Cleaner") == "cleaning" and work_word("roofing") == "roofing"


def test_order_and_groups():
    conn = get_db_connection()
    try:
        cur = conn.cursor()

        def add(name, address="", lat=None, lon=None, acc=None, buyer="Leeds City Council", title="", n=1, region="UK"):
            cur.execute("INSERT INTO suppliers (company_number, name, address, latitude, longitude, geo_accuracy, region) VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING id",
                        ("ZZP" + name[:12], name, address, lat, lon, acc, region))
            sid = cur.fetchone()[0]
            for _ in range(n):
                cur.execute("INSERT INTO contract_awards (supplier_id, tender_title, authority_name, date_signed) VALUES (%s,%s,%s,'2026-01-05')",
                            (sid, f"{WORD} services {title}", buyer))
            return sid
        based = add("based", "1 High Street, Reading, RG1 1AA", 51.455, -0.97, "postcode")
        by_code = add("by postcode", "1 High Street, RG1 1AA")
        there = add("contracts there", "Leeds LS1 1AA", 53.8, -1.55, "postcode", buyer="Slough Borough Council", n=3)
        away = add("elsewhere", "Leeds LS1 1AA", 53.8, -1.55, "postcode", n=30)
        road = add("reading road", "5 Reading Road, Leeds LS1 1AA", 53.8, -1.55, "postcode")
        centroid = add("centroid", "Hull HU1 1AA", 51.45, -0.97, "region_centroid")
        unknown = add("no address", n=30)
        rows = suppliers_in_place(cur, [WORD], find_place("berkshire"))
        ids = [r["supplier_id"] for r in rows]
        assert set(ids) == {based, by_code, there, unknown}, (ids, dict(away=away, road=road, centroid=centroid))
        assert ids[-1] == unknown and not rows[-1]["located"], "location not on record: last, whatever it won"
        row = {r["supplier_id"]: r for r in rows}
        assert row[based]["based"] and row[by_code]["based"] and not row[there]["based"] and row[there]["here"] == 3
        assert suppliers_in_place(cur, [WORD], find_place("berkshire"), since="2026-02-01") == []
        assert len(suppliers_in_place(cur, [WORD], find_place("berkshire"), until="2026-01-05")) == 4
        assert suppliers_in_place(cur, [], find_place("berkshire")) == []
    finally:
        conn.rollback()
        conn.close()


def test_pages():
    import time
    from server import create_app
    c = create_app().test_client()
    with c.session_transaction() as s:
        s.update(logged_in=True, username="zz_place@example.test", email="zz_place@example.test", last_activity=time.time(), csrf_token="t")
    # the page's place search needs the supplier totals; a new, empty database (GitHub's test run) has none yet
    from tender_app import stats
    conn = get_db_connection()
    try:
        ready = stats.is_ready(conn.cursor(), "supplier_stats")
    finally:
        conn.rollback()
        conn.close()
    d = c.get("/api/suppliers/search?q=cleaner+in+berkshire&per_page=20").get_json()
    if not ready:
        assert d["ok"] and d["suppliers"] == [], d
        print("  (no supplier totals in this database: the pages are only checked for an answer)")
        return
    assert d["ok"] and d["place"]["name"] == "Berkshire" and d["place"]["trade"] == "cleaner", d
    assert d["total_count"] >= len(d["suppliers"]) == d["total"]
    if d["total_count"] > 20:
        two = c.get("/api/suppliers/search?q=cleaner+in+berkshire&per_page=20&page=2").get_json()
        assert not {x["id"] for x in d["suppliers"]} & {x["id"] for x in two["suppliers"]}, "no company on both pages"
    assert not c.get("/api/suppliers/search?q=cleaner+in+berkshire&names=1&fast=1").get_json().get("place"), "names only: by name"
    assert not c.get("/api/suppliers/search?q=software+in+education&fast=1").get_json().get("place")
    m = c.get("/api/suppliers/map?q=cleaner+in+berkshire").get_json()
    assert m["ok"] and m["total_with_location"] <= max(d["total_count"] * 5, 1), m.get("total_with_location")


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            print("ok -", name)
