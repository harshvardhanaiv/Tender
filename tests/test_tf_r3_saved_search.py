"""TF-R3 (Client Feedback Fix Plan, release plan 7 Dec 2026): a saved search keeps its date and value (and counties,
portals, distance), and a new saved search sends no emails until the user switches its alerts on (R3.3, R3.4).
Run: python tests/test_tf_r3_saved_search.py (needs the database)."""
import os
import sys
import time
from pathlib import Path

os.environ.setdefault("ENABLE_SCHEDULERS", "0")
os.environ.setdefault("ENABLE_EMAIL_SCHEDULER", "0")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import server  # noqa: E402
from tender_app.db import get_db_connection  # noqa: E402

U = "zz_tf_r3_saved@example.test"


def sql(query, args=()):
    conn = get_db_connection()
    cur = conn.cursor()
    cur.execute(query, args)
    rows = cur.fetchall() if cur.description else []
    conn.commit()
    cur.close()
    conn.close()
    return rows


def test_saved_search_keeps_filters_and_starts_with_alerts_off():
    server.init_db()
    for t in ("saved_searches", "users"):
        sql(f"DELETE FROM {t} WHERE username = %s", (U,))
    sql("INSERT INTO users (username, email, role) VALUES (%s, %s, 'member')", (U, U))
    app = server.create_app()
    c = app.test_client()
    with c.session_transaction() as s:
        s["logged_in"] = True
        s["username"] = U
        s["last_activity"] = time.time()
    h = {"X-CSRF-Token": c.get("/api/me").get_json()["csrf_token"]}
    filters = {"statusFilter": "opportunities", "dateFilterPreset": "60", "valueMin": 10000, "valueMax": 250000,
               "valueIncludeUnstated": True, "counties": ["Kent"], "portals": None, "distance": None}
    try:
        r = c.post("/api/saved-searches", headers=h, json={"name": "boiler", "query": "boiler", "scope": "all", "filters": filters})
        assert r.status_code == 200 and r.get_json()["emailAlertsEnabled"] is False, r.get_json()
        got = c.get("/api/saved-searches").get_json()["searches"]
        assert [(s["query"], s["emailAlertsEnabled"], s["filters"]) for s in got] == [("boiler", False, filters)], got
        assert sql("SELECT alerts_enabled FROM saved_searches WHERE username = %s", (U,)) == [(False,)]
        # the user chooses: switching them on is kept
        sid = got[0]["id"]
        assert c.patch(f"/api/saved-searches/{sid}", headers=h, json={"email_alerts_enabled": True}).get_json()["emailAlertsEnabled"]
        assert c.get("/api/saved-searches").get_json()["searches"][0]["emailAlertsEnabled"] is True
        # an explicit choice at save time is honoured
        r = c.post("/api/saved-searches", headers=h, json={"name": "roof", "query": "roof", "filters": {}, "alerts_enabled": True})
        assert r.get_json()["emailAlertsEnabled"] is True
    finally:
        for t in ("saved_searches", "users"):
            sql(f"DELETE FROM {t} WHERE username = %s", (U,))
    print("ok: date, value and counties are kept; a new saved search starts with alerts off")


if __name__ == "__main__":
    test_saved_search_keeps_filters_and_starts_with_alerts_off()
    print("ALL PASSED")
