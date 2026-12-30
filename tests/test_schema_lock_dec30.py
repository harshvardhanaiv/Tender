"""Live outage 30 Dec 2026: opening a page ran ALTER TABLE on `users`, which waited behind an open transaction, and every reader
of `users` queued behind it until the server had no threads left. Schema checks now look first and lock only what has to change.
Run: python tests/test_schema_lock_dec30.py   (needs the dev database; its own zz_ tables are removed)"""
import os
import re
import sys
import threading
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.environ["ENABLE_EMAIL_SCHEDULER"] = "0"
os.environ["ENABLE_SCHEDULERS"] = "0"
os.environ["EMAIL_DRY_RUN"] = "1"

from tender_app import db  # noqa: E402

try:
    db.get_db_connection(connect_timeout=3).close()
    DB_UP = True
except Exception:  # no database here: skip rather than fail
    DB_UP = False

T = "zz_schema_lock_probe"


class SplitTest(unittest.TestCase):
    def test_statements_are_split_outside_quotes_blocks_and_comments(self):
        got = db.split_statements("""-- one; not a statement
            CREATE TABLE a (x TEXT DEFAULT ';'); /* two; */ CREATE INDEX IF NOT EXISTS i ON a (x);
            DO $$ BEGIN PERFORM 1; END $$; SELECT 'it''s; fine';""")
        self.assertEqual([" ".join(s.split()) for s in got], [
            "CREATE TABLE a (x TEXT DEFAULT ';')", "CREATE INDEX IF NOT EXISTS i ON a (x)", "DO $$ BEGIN PERFORM 1; END $$", "SELECT 'it''s; fine'"])


@unittest.skipUnless(DB_UP, "needs the test database")
class SchemaCursorTest(unittest.TestCase):
    def setUp(self):
        self.other = db.get_db_connection()   # someone else's open transaction, which has only read the table
        cur = self.other.cursor()
        cur.execute(f"DROP TABLE IF EXISTS {T}")
        cur.execute(f"CREATE TABLE {T} (id INT NOT NULL, name TEXT)")
        cur.execute(f"CREATE INDEX {T}_name ON {T} (name)")
        self.other.commit()
        cur.execute(f"SELECT COUNT(*) FROM {T}")
        self.conn = db.get_db_connection()

    def tearDown(self):
        self.conn.rollback()
        self.conn.close()
        self.other.rollback()
        cur = self.other.cursor()
        cur.execute(f"DROP TABLE IF EXISTS {T}")
        self.other.commit()
        self.other.close()

    def locks(self):
        """Locks on the probe table held or waited for by the connection under test."""
        cur = self.other.cursor()
        cur.execute("SELECT mode FROM pg_locks WHERE relation = to_regclass(%s) AND pid = %s", (T, self.conn.get_backend_pid()))
        return [r[0] for r in cur.fetchall()]

    def test_what_is_there_already_is_not_locked(self):
        cur = db.schema_cursor(self.conn.cursor())
        started = time.time()
        cur.execute(f"ALTER TABLE {T} ADD COLUMN IF NOT EXISTS name TEXT")
        cur.execute(f"ALTER TABLE {T} ADD COLUMN IF NOT EXISTS Name TEXT, ADD COLUMN IF NOT EXISTS id INT")
        cur.execute(f"CREATE INDEX IF NOT EXISTS {T}_name ON {T} (name)")
        cur.execute(f"ALTER TABLE {T} ALTER COLUMN name DROP NOT NULL")
        cur.execute("ALTER TABLE IF EXISTS zz_no_such_table ADD COLUMN IF NOT EXISTS x INT")
        cur.execute(f"CREATE TABLE IF NOT EXISTS {T} (id INT); CREATE INDEX IF NOT EXISTS {T}_name ON {T} (name);")
        self.assertLess(time.time() - started, 1)
        self.assertEqual(self.locks(), [])

    def test_a_missing_column_gives_up_and_says_so(self):
        cur = db.schema_cursor(self.conn.cursor(), seconds=1)
        with self.assertRaises(db.psycopg2.errors.LockNotAvailable):
            cur.execute(f"ALTER TABLE {T} ADD COLUMN IF NOT EXISTS extra TEXT")
        self.assertEqual(self.locks(), [])
        cur.execute("SELECT 1")   # the transaction is still usable
        self.assertEqual(cur.fetchone()[0], 1)

    def test_a_missing_index_is_left_for_later(self):
        w = self.other.cursor()
        w.execute(f"INSERT INTO {T} VALUES (1, 'x')")   # a long write
        cur = db.schema_cursor(self.conn.cursor(), seconds=1)
        cur.execute(f"CREATE INDEX IF NOT EXISTS {T}_id ON {T} (id)")
        self.assertEqual(cur.skipped, 1)

    def test_a_change_is_made_and_its_lock_let_go_at_once(self):
        self.other.rollback()
        cur = db.schema_cursor(self.conn.cursor(), conn=self.conn)
        cur.execute(f"ALTER TABLE {T} ADD COLUMN IF NOT EXISTS extra TEXT; ALTER TABLE {T} ALTER COLUMN id DROP NOT NULL")
        self.assertEqual(self.locks(), [])
        seen = self.other.cursor()
        seen.execute("SELECT attname, attnotnull FROM pg_attribute WHERE attrelid = to_regclass(%s) AND attname IN ('id', 'extra') ORDER BY 1", (T,))
        self.assertEqual(seen.fetchall(), [("extra", False), ("id", False)])

    def test_a_savepoint_the_caller_opened_is_not_ended(self):
        self.other.rollback()
        cur = db.schema_cursor(self.conn.cursor(), conn=self.conn)
        cur.execute("SAVEPOINT mine")
        cur.execute(f"CREATE INDEX IF NOT EXISTS {T}_id ON {T} (id)")
        cur.execute("RELEASE SAVEPOINT mine")
        self.conn.commit()


@unittest.skipUnless(DB_UP, "needs the test database")
class RequestTest(unittest.TestCase):
    def test_only_a_page_request_has_a_limit_and_the_pool_keeps_them_apart(self):
        from flask import Flask
        show = lambda c: (c.cursor(), c)[0]   # noqa: E731

        def limit():
            conn = db.get_db_connection()
            cur = show(conn)
            cur.execute("SHOW lock_timeout")
            got, pid = cur.fetchone()[0], conn.get_backend_pid()
            conn.close()
            return got, pid
        db.close_idle_connections()
        job, job_pid = limit()
        with Flask("x").test_request_context("/"):
            page, page_pid = limit()
            self.assertEqual((page, page_pid), limit())
        self.assertEqual((job, page), ("0", "15s"))
        self.assertEqual(limit()[1], job_pid, "the job's spare connection was thrown away")

    def test_pages_answer_while_a_transaction_that_read_users_is_open(self):
        from server import create_app
        app = create_app()
        c = app.test_client()
        with c.session_transaction() as s:
            s.update(logged_in=True, username="zz_schema_lock", email="zz_schema_lock@test.invalid", last_activity=time.time())
        holder = db.get_db_connection()
        try:
            cur = holder.cursor()
            cur.execute("SELECT COUNT(*) FROM users")   # and then it does something else for a long time
            for t in ("team_members", "team_tasks", "user_messages", "company_people", "planning_applications"):
                cur.execute("SELECT to_regclass(%s) IS NOT NULL", (t,))
                if cur.fetchone()[0]:
                    cur.execute(f"SELECT 1 FROM {t} LIMIT 1")
            out = {}

            def ask(path):
                t0 = time.time()
                r = app.test_client()
                with r.session_transaction() as s:
                    s.update(logged_in=True, username="zz_schema_lock", email="zz_schema_lock@test.invalid", last_activity=time.time())
                out[path] = (r.get(path).status_code, time.time() - t0)
            paths = ["/api/funding?page=1", "/api/funding/tracked", "/api/funding/alerts", "/api/team", "/api/messages", "/api/me"]
            threads = [threading.Thread(target=ask, args=(p,), daemon=True) for p in paths]
            for t in threads:
                t.start()
                time.sleep(0.2)
            for t in threads:
                t.join(20)
            self.assertEqual({p: out.get(p, ("no answer",))[0] for p in paths}, {p: 200 for p in paths})
            self.assertLess(max(v[1] for v in out.values()), 10, out)
        finally:
            holder.rollback()
            holder.close()

    def test_a_table_held_from_outside_does_not_hold_the_page_for_ever(self):
        """Something other than the app has `users` to itself: pages say so after the limit, and work again once it lets go."""
        from server import create_app
        app = create_app()
        c = app.test_client()
        with c.session_transaction() as s:
            s.update(logged_in=True, username="zz_schema_lock", email="zz_schema_lock@test.invalid", last_activity=time.time())
        self.assertEqual(c.get("/api/me").status_code, 200)
        was, db._REQUEST_LOCK_MS = db._REQUEST_LOCK_MS, 1000
        holder = db.get_db_connection()
        try:
            holder.cursor().execute("LOCK TABLE users IN ACCESS EXCLUSIVE MODE")
            for path in ("/api/me", "/api/team", "/api/funding?page=1"):
                got = []
                t = threading.Thread(target=lambda: got.append(c.get(path).status_code), daemon=True)
                t0 = time.time()
                t.start()
                t.join(15)
                self.assertTrue(got, f"{path} is still waiting after {time.time() - t0:.0f}s")
        finally:
            db._REQUEST_LOCK_MS = was
            holder.rollback()
            holder.close()
        self.assertEqual(c.get("/api/me").status_code, 200)

    def test_starting_the_app_does_not_wait_for_a_reader_of_users(self):
        import server
        holder = db.get_db_connection()
        try:
            cur = holder.cursor()
            cur.execute("SELECT COUNT(*) FROM users")
            cur.execute("SELECT 1 FROM contract_awards LIMIT 1")
            cur.execute("SELECT 1 FROM suppliers LIMIT 1")
            done = threading.Thread(target=server.init_db, daemon=True)
            done.start()
            done.join(40)
            self.assertFalse(done.is_alive(), "init_db is waiting for a table it has nothing to change in")
        finally:
            holder.rollback()
            holder.close()


class RetryTest(unittest.TestCase):
    def test_a_busy_table_at_start_up_is_tried_again_until_it_is_done(self):
        from unittest import mock

        import server
        calls, done = [], threading.Event()

        def migrate(conn):
            calls.append(1)
            if len(calls) < 3:
                raise db.psycopg2.errors.LockNotAvailable("busy")
            done.set()
        with mock.patch.object(server, "run_saas_migrations", migrate), mock.patch.object(server, "get_db_connection", mock.MagicMock()):
            server._run_saas_migrations_pg(again_after=0.05)
            self.assertTrue(done.wait(5), "not tried again")
            time.sleep(0.3)
        self.assertEqual(len(calls), 3)


class NoBareSchemaStatementTest(unittest.TestCase):
    def test_every_module_that_changes_tables_goes_through_the_schema_cursor(self):
        bare = []
        for p in [ROOT / "server.py", *sorted((ROOT / "tender_app").rglob("*.py"))]:
            text = p.read_text(encoding="utf-8")
            if p.name != "db.py" and re.search(r"ALTER TABLE [\w{}. ]+ADD COLUMN IF NOT EXISTS|CREATE (UNIQUE )?INDEX IF NOT EXISTS", text) and "schema_cursor" not in text:
                bare.append(p.name)
        self.assertEqual(bare, [])


if __name__ == "__main__":
    unittest.main()
