"""A schema statement stuck behind a long write must give up, not hold up the site (8 Dec 2026 outage)."""
from __future__ import annotations

import os
import sys
import time
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

try:
    from tender_app.db import get_db_connection, run_ddl_patiently, with_lock_timeout
    _conn = get_db_connection(connect_timeout=3)
    _conn.close()
    DB_UP = True
except Exception:  # no database here: skip rather than fail
    DB_UP = False

TABLE = "zz_lock_timeout_probe"


@unittest.skipUnless(DB_UP, "needs the test database")
class LockTimeoutDdlTest(unittest.TestCase):
    def setUp(self):
        self.writer = get_db_connection()
        cur = self.writer.cursor()
        cur.execute(f"DROP TABLE IF EXISTS {TABLE}")
        cur.execute(f"CREATE TABLE {TABLE} (id INT, name TEXT)")
        self.writer.commit()
        # A long write that has not committed: holds a row-exclusive lock on the table.
        cur.execute(f"INSERT INTO {TABLE} VALUES (1, 'x')")

    def tearDown(self):
        self.writer.rollback()
        cur = self.writer.cursor()
        cur.execute(f"DROP TABLE IF EXISTS {TABLE}")
        self.writer.commit()
        self.writer.close()

    def test_index_gives_up_behind_a_long_write_and_the_transaction_stays_usable(self):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            started = time.time()
            ran = run_ddl_patiently(cur, f"CREATE INDEX IF NOT EXISTS idx_{TABLE} ON {TABLE}(id)", seconds=1)
            self.assertFalse(ran)
            self.assertLess(time.time() - started, 5)
            cur.execute("SELECT 1")  # not left in an aborted transaction
            self.assertEqual(cur.fetchone()[0], 1)
            cur.execute("SHOW lock_timeout")  # the short limit does not leak into later statements
            self.assertIn(cur.fetchone()[0], ("0", "0ms"))
        finally:
            conn.rollback()
            conn.close()

    def test_runs_normally_when_nothing_is_in_the_way(self):
        self.writer.rollback()
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            self.assertTrue(run_ddl_patiently(cur, f"CREATE INDEX IF NOT EXISTS idx_{TABLE} ON {TABLE}(id)", seconds=1))
            cur.execute("SELECT 1 FROM pg_indexes WHERE indexname = %s", (f"idx_{TABLE}",))
            self.assertIsNotNone(cur.fetchone())
            cur.execute("SHOW lock_timeout")
            self.assertIn(cur.fetchone()[0], ("0", "0ms"))
        finally:
            conn.rollback()
            conn.close()

    def test_other_errors_are_not_swallowed(self):
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            with self.assertRaises(Exception):
                with_lock_timeout(cur, lambda: cur.execute("SELECT * FROM zz_no_such_table"), seconds=1)
        finally:
            conn.rollback()
            conn.close()


if __name__ == "__main__":
    unittest.main()
