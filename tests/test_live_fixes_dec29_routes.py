"""29 Dec 2026, live: old scores on the Pipeline (N2), portal pages in a saved deep analysis (N3).
Run: python tests/test_live_fixes_dec29_routes.py (needs the database)."""
import json
import os
import sys
import time
from pathlib import Path

os.environ.setdefault("ENABLE_SCHEDULERS", "0")
os.environ.setdefault("ENABLE_EMAIL_SCHEDULER", "0")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import server  # noqa: E402
from tender_app.db import get_db_connection  # noqa: E402

U = "zz_dec29@example.test"


def sql(query, args=()):
    conn = get_db_connection()
    cur = conn.cursor()
    cur.execute(query, args)
    rows = cur.fetchall() if cur.description else []
    conn.commit()
    cur.close()
    conn.close()
    return rows


def clean():
    for t in ("pipeline", "analyses", "custom_tenders"):
        sql(f"DELETE FROM {t} WHERE username = %s", (U,))
    sql("DELETE FROM tender_notices WHERE resource_id = 'zz-dec29'")


def main():
    clean()
    try:
        sql("INSERT INTO tender_notices (source, resource_id, title, description, cpv_codes) VALUES ('find_tender','zz-dec29','ZZ','Cleaning of schools','90910000')")
        sql("INSERT INTO custom_tenders (username, resource_id, row_json) VALUES (%s,'zz-c1',%s)", (U, json.dumps({"description": "Window cleaning"})))
        ins = "INSERT INTO pipeline (username, tender_key, title, source, stage, fit_score, created_at) VALUES (%s,%s,%s,'x','watching',%s,%s)"
        for key, score, at in (("find_tender:zz-dec29", 100, "2026-12-01"), ("custom:zz-c1", 90, "2026-12-01"), ("pcs:zz-gone", 88, "2026-12-01"),
                               ("pcs:zz-new", 77, "2026-12-29 09:00"), ("pcs:zz-none", None, "2026-12-01")):
            sql(ins, (U, key, "ZZ " + key, score, at))
        items = [{"type": "portal", "url": "https://www.find-tender.service.gov.uk/privacy-notice", "label": "Privacy notice"},
                 {"type": "form", "url": "https://forms.gle/x", "label": "Form"}]
        aid = sql("INSERT INTO analyses (username, source, resource_id, tender_title, company, files_json, type, analysis_json) "
                  "VALUES (%s,'find_tender','zz-dec29','ZZ','','[]','deep',%s) RETURNING id", (U, json.dumps({"action_items": items})))[0][0]
        c = server.create_app().test_client()
        with c.session_transaction() as s:
            s["username"], s["logged_in"], s["last_activity"] = U, True, time.time()
        got = {i["tender_key"]: i for i in c.get("/api/pipeline").get_json()["items"]}
        assert got["find_tender:zz-dec29"]["old_fit"] and got["find_tender:zz-dec29"]["description"] == "Cleaning of schools"
        assert got["find_tender:zz-dec29"]["cpv_codes"] == "90910000" and got["custom:zz-c1"]["description"] == "Window cleaning"
        assert got["pcs:zz-gone"]["old_fit"] and "description" not in got["pcs:zz-gone"]
        assert "old_fit" not in got["pcs:zz-new"] and "old_fit" not in got["pcs:zz-none"]
        kept = c.get(f"/api/analyses/{aid}").get_json()["analysis"]["analysis_json"]["action_items"]
        assert [k["url"] for k in kept] == ["https://forms.gle/x"], kept
        print("test_live_fixes_dec29_routes: passed")
    finally:
        clean()


main()
