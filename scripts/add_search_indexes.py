"""Text indexes that stop tender search reading two whole tables on every new search.

Run once per database, after deploying:   python scripts/add_search_indexes.py

Built CONCURRENTLY, so the app and the importers keep writing while it runs. Safe to run again: indexes that exist
are skipped, and one left half-built by an interrupted run is dropped and rebuilt. CONCURRENTLY waits for open
transactions, so run it when no bulk import is in progress."""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tender_app.db import get_db_connection  # noqa: E402

INDEXES = [
    ("idx_tenders_rawjson_trgm", "tenders_master", "LOWER(raw_json)"),
    ("idx_awards_title_trgm", "contract_awards", "LOWER(tender_title)"),
    ("idx_awards_authname_trgm", "contract_awards", "LOWER(authority_name)"),
    ("idx_awards_cpvdesc_trgm", "contract_awards", "LOWER(cpv_description)"),
]


def main() -> int:
    conn = get_db_connection()
    try:
        conn.rollback()
        conn.autocommit = True  # CREATE INDEX CONCURRENTLY cannot run inside a transaction
        cur = conn.cursor()
        cur.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
        for name, table, expr in INDEXES:
            cur.execute("SELECT i.indisvalid FROM pg_class c JOIN pg_index i ON i.indexrelid = c.oid WHERE c.relname = %s", (name,))
            row = cur.fetchone()
            if row and row[0]:
                print(f"{name}: already there")
                continue
            if row:
                cur.execute(f"DROP INDEX CONCURRENTLY IF EXISTS {name}")
            started = time.time()
            cur.execute(f"CREATE INDEX CONCURRENTLY {name} ON {table} USING gin ({expr} gin_trgm_ops)")
            print(f"{name}: built in {time.time() - started:.0f}s", flush=True)
        for table in ("tenders_master", "contract_awards"):
            cur.execute(f"ANALYZE {table}")
    finally:
        conn.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
