"""10 Dec live search test, server side.

- Saving a search failed on every try: older databases kept `scope` as VARCHAR(50) and a portal list is longer, so the
  migration widens the search text columns to TEXT.
- New recent searches have their email alert off until the user switches it on.
- Removing a recent search with scope=* removes the word under every portal list.
- /api/search answers at once: the stored-notice reads run in a background thread, and the search stays "loading" until
  they are in.

Run: python tests/live_10dec_search_test.py
"""
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from tender_app.db_ext import _widen_text_columns  # noqa: E402


class FakeCursor:
    def __init__(self, short):
        self.short = short
        self.sql = []
        self._rows = []

    def execute(self, sql, params=None):
        self.sql.append((sql, params))
        if "information_schema.columns" in sql:
            self._rows = [(c,) for c in self.short.get(params[0], [])]

    def fetchall(self):
        return self._rows


def test_widens_only_short_columns():
    cur = FakeCursor({"saved_searches": ["scope", "query"]})
    _widen_text_columns(cur, "saved_searches", ("name", "query", "scope"))
    alters = [s for s, _ in cur.sql if s.startswith("ALTER")]
    assert alters == [
        "ALTER TABLE saved_searches ALTER COLUMN query TYPE TEXT",
        "ALTER TABLE saved_searches ALTER COLUMN scope TYPE TEXT",
    ], alters


def test_nothing_to_widen():
    cur = FakeCursor({})
    _widen_text_columns(cur, "recent_searches", ("query", "scope"))
    assert not [s for s, _ in cur.sql if s.startswith("ALTER")]


def test_migrations_widen_both_tables():
    src = (ROOT / "tender_app" / "db_ext.py").read_text(encoding="utf-8")
    assert '_widen_text_columns(cursor, "saved_searches", ("name", "query", "scope"))' in src
    assert '_widen_text_columns(cursor, "recent_searches", ("query", "scope"))' in src


def test_recent_search_alert_off_and_delete_every_copy():
    src = (ROOT / "tender_app" / "blueprints" / "profiles_bp.py").read_text(encoding="utf-8")
    assert "VALUES (%s, %s, %s, CURRENT_TIMESTAMP, FALSE)" in src
    assert "CURRENT_TIMESTAMP, TRUE)" not in src
    assert 'if q and scope == "*":' in src
    assert src.count('"DELETE FROM recent_searches WHERE username = %s AND LOWER(query) = LOWER(%s)",') == 1


def test_search_reads_stored_notices_in_background():
    src = (ROOT / "server.py").read_text(encoding="utf-8")
    body = src[src.index("    def api_search():"):src.index('    @app.post("/api/search/stop")')]
    assert "def _read_stored_part():" in body
    assert 'threading.Thread(target=_read_in_background, daemon=True, name="search-stored-part").start()' in body
    # the stored reads happen inside the helper only, never inline on the request
    assert body.count("search_tenders_db(q, limit=500)") == 1
    assert re.search(r"def _read_stored_part\(\):[\s\S]*search_tenders_db\(q, limit=500\)", body)
    assert 'meta["stored_loading"] = True' in body
    assert 'if phase == "complete":\n                phase = "loading"' in body
    assert 'not getattr(job, "cancelled", False)' in body
    assert "SEARCH_DB_PART_WAIT_SEC" in src and "_SEARCH_DB_INFLIGHT: dict = {}" in src
    # a quick database still answers within the first request
    assert "if _done.wait(SEARCH_DB_PART_QUICK_SEC):" in body
    assert 'SEARCH_DB_PART_QUICK_SEC = float(os.environ.get("SEARCH_DB_PART_QUICK_SEC", "1.5"))' in src


if __name__ == "__main__":
    n = 0
    for name, f in list(globals().items()):
        if name.startswith("test_") and callable(f):
            f()
            n += 1
            print(f"ok  {name}")
    print(f"live_10dec_search_test: {n} passed")
