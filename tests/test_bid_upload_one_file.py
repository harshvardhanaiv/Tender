"""Live retest 16 Dec, 7.1: a 10-file pack (17 MB) was saved as one 23 MB request on every change and came back 502.
The page now keeps each file with its own request (POST /api/bid-uploads/file) and removes files by sending only the
names to keep (PUT /api/bid-uploads with "keep"). The old whole-set PUT still works.
Run: python tests/test_bid_upload_one_file.py (needs the database)."""
import os
import sys
import time
from pathlib import Path

os.environ.setdefault("ENABLE_SCHEDULERS", "0")
os.environ.setdefault("ENABLE_EMAIL_SCHEDULER", "0")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import server  # noqa: E402
from tender_app.db import get_db_connection  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
U = "zz_bid_upload_one@example.test"
KEY = "custom:custom-zz-one-file"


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


def stored():
    return sorted(r[0] for r in sql("SELECT filename FROM bid_uploads WHERE username = %s AND tender_key = %s", (U, KEY)))


def clean():
    sql("DELETE FROM bid_uploads WHERE username = %s", (U,))


def test_files_are_kept_one_request_each():
    clean()
    c = client()
    try:
        for i in range(1, 11):
            r = c.post("/api/bid-uploads/file", json={"tender_key": KEY, "filename": f"DEMO_{i:02d}.pdf", "content": "QUJD" * 1000})
            assert r.status_code == 200 and r.get_json()["ok"], r.data
        assert len(stored()) == 10
        # the same name again replaces it, not a second copy
        r = c.post("/api/bid-uploads/file", json={"tender_key": KEY, "filename": "DEMO_01.pdf", "content": "WFla"})
        assert r.get_json()["kept"] == 10
        assert sql("SELECT content FROM bid_uploads WHERE username = %s AND tender_key = %s AND filename = 'DEMO_01.pdf'", (U, KEY))[0][0] == "WFla"
        print("ok: 10 files kept with one small request each; a file sent again replaces itself")
    finally:
        clean()


def test_removing_files_sends_only_names():
    clean()
    c = client()
    try:
        for n in ("a.pdf", "b.pdf", "c.pdf"):
            c.post("/api/bid-uploads/file", json={"tender_key": KEY, "filename": n, "content": "QUJD"})
        r = c.put("/api/bid-uploads", json={"tender_key": KEY, "keep": ["a.pdf", "c.pdf"]})
        assert r.status_code == 200 and r.get_json() == {"ok": True, "kept": 2, "removed": 1}, r.data
        assert stored() == ["a.pdf", "c.pdf"]
        r = c.put("/api/bid-uploads", json={"tender_key": KEY, "keep": []})
        assert stored() == []
        print("ok: removed files go by name; nothing is re-sent")
    finally:
        clean()


def test_limits_hold_one_file_at_a_time():
    clean()
    c = client()
    try:
        for i in range(15):
            assert c.post("/api/bid-uploads/file", json={"tender_key": KEY, "filename": f"f{i}.pdf", "content": "QQ=="}).status_code == 200
        r = c.post("/api/bid-uploads/file", json={"tender_key": KEY, "filename": "f15.pdf", "content": "QQ=="})
        assert r.status_code == 400 and "At most" in r.get_json()["error"]
        # replacing one of the 15 is still allowed
        assert c.post("/api/bid-uploads/file", json={"tender_key": KEY, "filename": "f3.pdf", "content": "Qg=="}).status_code == 200
        assert c.post("/api/bid-uploads/file", json={"tender_key": KEY, "filename": "", "content": "QQ=="}).status_code == 400
        print("ok: at most 15 files per tender, checked file by file")
    finally:
        clean()


def test_old_whole_set_put_still_works():
    clean()
    c = client()
    try:
        r = c.put("/api/bid-uploads", json={"tender_key": KEY, "files": [{"filename": "x.pdf", "content": "QQ=="}]})
        assert r.status_code == 200 and r.get_json()["kept"] == 1
        assert stored() == ["x.pdf"]
        print("ok: a page still on the old code saves as before")
    finally:
        clean()


def test_page_sends_files_one_at_a_time_and_closes_the_old_tender():
    js = (ROOT / "web/js/app/34-bid-uploads-brand.js").read_text(encoding="utf-8")
    assert "async function pushBidUploads(" in js and '"/api/bid-uploads/file"' in js
    # no save of the whole set with contents from the page any more
    assert "JSON.stringify({ tender_key: key, files })" not in js
    start = js.index("window.startCustomBid = function")
    assert "closeAnalyseModal()" in js[start:start + 900], "a new custom tender closes the tender opened before"
    print("ok: the page sends one file per request, and a new custom tender closes the earlier tender's window")


if __name__ == "__main__":
    failures = 0
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            try:
                fn()
            except Exception as exc:  # noqa: BLE001
                failures += 1
                print("FAIL", name, repr(exc)[:500])
    sys.exit(1 if failures else 0)
