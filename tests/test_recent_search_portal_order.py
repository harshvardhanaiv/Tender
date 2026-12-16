"""Live retest 16 Dec, 3.4: "cleaning" was kept twice in Recent searches (ids 1102 and 1131) because the page sent the
same portals in a different order, and the server compared the portal list as written.
Now the same portals in any order are one search: one row is kept (the one with alerts on, else the newest), written
with the portals in order, and copies made before this fix are folded into it the next time the search is run.
Run: python tests/test_recent_search_portal_order.py (needs the database)."""
import os
import sys
import time
from pathlib import Path

os.environ.setdefault("ENABLE_SCHEDULERS", "0")
os.environ.setdefault("ENABLE_EMAIL_SCHEDULER", "0")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import server  # noqa: E402
from tender_app.db import get_db_connection  # noqa: E402
from tender_app.saved_search_cache import canonical_scope  # noqa: E402

U = "zz_recent_portal_order@example.test"
A = "find_tender,contracts_finder,pcs"
B = "pcs,find_tender,contracts_finder"


def sql(query, args=()):
    conn = get_db_connection()
    cur = conn.cursor()
    cur.execute(query, args)
    rows = cur.fetchall() if cur.description else []
    conn.commit()
    cur.close()
    conn.close()
    return rows


def client():
    c = server.create_app().test_client()
    with c.session_transaction() as s:
        s["logged_in"] = True
        s["username"] = U
        s["email"] = U
        s["last_activity"] = time.time()
        s["csrf_token"] = "t"
    c.environ_base["HTTP_X_CSRF_TOKEN"] = "t"
    return c


def clean():
    sql("DELETE FROM recent_search_cache WHERE recent_search_id IN (SELECT id FROM recent_searches WHERE username = %s)", (U,))
    sql("DELETE FROM recent_searches WHERE username = %s", (U,))


def rows():
    return sql("SELECT id, query, scope, email_alerts_enabled FROM recent_searches WHERE username = %s ORDER BY id", (U,))


def test_canonical_scope():
    assert canonical_scope(A) == canonical_scope(B) == "contracts_finder,find_tender,pcs"
    assert canonical_scope("") == canonical_scope(None) == "all"
    assert canonical_scope("find_tender") == "find_tender"
    assert canonical_scope("PCS, find_tender,pcs") == "find_tender,pcs"
    print("ok: a portal list is written one way")


def test_same_portals_in_another_order_are_one_search():
    clean()
    try:
        c = client()
        for scope in (A, B, A):
            r = c.post("/api/recent-searches", json={"searches": [{"q": "cleaning", "scope": scope}]})
            assert r.status_code == 200, r.get_data(as_text=True)
        got = rows()
        assert len(got) == 1, got
        assert got[0][2] == "contracts_finder,find_tender,pcs", got
        listed = [s for s in r.get_json()["searches"] if s["q"] == "cleaning"]
        assert len(listed) == 1, listed
        # 17 Dec, live retest 6.2/6.4: another portal list is the same search too (the page shows one per word); the
        # row takes the portals searched now
        c.post("/api/recent-searches", json={"searches": [{"q": "cleaning", "scope": "find_tender"}]})
        got = rows()
        assert len(got) == 1 and got[0][2] == "find_tender", got
    finally:
        clean()
    print("ok: the same portals in another order are kept once")


def test_copies_made_before_the_fix_are_folded_into_one():
    clean()
    try:
        sql("INSERT INTO recent_searches (username, query, scope, searched_at, email_alerts_enabled) "
            "VALUES (%s, 'cleaning', %s, CURRENT_TIMESTAMP - INTERVAL '1 hour', TRUE)", (U, A))
        sql("INSERT INTO recent_searches (username, query, scope, searched_at, email_alerts_enabled) "
            "VALUES (%s, 'cleaning', %s, CURRENT_TIMESTAMP, FALSE)", (U, B))
        alerted = [r[0] for r in rows() if r[3]][0]
        c = client()
        r = c.post("/api/recent-searches", json={"searches": [{"q": "Cleaning", "scope": B}]})
        assert r.status_code == 200, r.get_data(as_text=True)
        got = rows()
        assert len(got) == 1, got
        assert got[0][0] == alerted and got[0][3] is True, "the copy with alerts on is the one kept"
        # deleting by either order removes it
        sql("INSERT INTO recent_searches (username, query, scope, searched_at) VALUES (%s, 'roofing', %s, CURRENT_TIMESTAMP)", (U, A))
        r = c.delete("/api/recent-searches?q=roofing&scope=" + B)
        assert r.status_code == 200 and not [x for x in rows() if x[1] == "roofing"], rows()
    finally:
        clean()
    print("ok: copies made before the fix are folded into one, keeping the alert")


def test_one_word_under_two_portal_lists_is_one_search():
    """17 Dec, live retest 6.2/6.4: "cleaning" stayed as 1131 (alerts off) and 1102 (alerts on), "doors" as 1133 and
    1113, each under a different portal list. Reading the list merges them, keeping the one with alerts on."""
    clean()
    try:
        sql("INSERT INTO recent_searches (username, query, scope, searched_at, email_alerts_enabled) "
            "VALUES (%s, 'cleaning', 'all', CURRENT_TIMESTAMP - INTERVAL '1 hour', TRUE)", (U,))
        sql("INSERT INTO recent_searches (username, query, scope, searched_at, email_alerts_enabled) "
            "VALUES (%s, 'cleaning', %s, CURRENT_TIMESTAMP, FALSE)", (U, A))
        sql("INSERT INTO recent_searches (username, query, scope, searched_at) VALUES (%s, 'doors', 'find_tender', CURRENT_TIMESTAMP - INTERVAL '2 hour')", (U,))
        sql("INSERT INTO recent_searches (username, query, scope, searched_at) VALUES (%s, 'Doors', 'all', CURRENT_TIMESTAMP - INTERVAL '1 minute')", (U,))
        alerted = [r[0] for r in rows() if r[1] == "cleaning" and r[3]][0]
        newest_doors = [r[0] for r in rows() if r[1] == "Doors"][0]
        c = client()
        r = c.get("/api/recent-searches")
        assert r.status_code == 200, r.get_data(as_text=True)
        got = rows()
        assert sorted(x[0] for x in got) == sorted([alerted, newest_doors]), got
        assert [s["q"].lower() for s in r.get_json()["searches"]].count("cleaning") == 1
        # searching "doors" again with yet another list keeps it once
        r = c.post("/api/recent-searches", json={"searches": [{"q": "doors", "scope": B}]})
        assert r.status_code == 200, r.get_data(as_text=True)
        doors = [x for x in rows() if x[1].lower() == "doors"]
        assert len(doors) == 1 and doors[0][0] == newest_doors and doors[0][2] == canonical_scope(B), doors
    finally:
        clean()
    print("ok: one word under two portal lists is kept once, with its alert")


if __name__ == "__main__":
    failures = 0
    for name, fn in sorted(globals().items()):
        if name.startswith("test_") and callable(fn):
            try:
                fn()
            except Exception as exc:  # noqa: BLE001
                failures += 1
                print("FAIL ", name, repr(exc)[:400])
    sys.exit(1 if failures else 0)
