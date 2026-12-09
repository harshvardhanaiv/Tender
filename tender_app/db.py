"""PostgreSQL connection factory — the only database TenderFlow uses."""
from __future__ import annotations

import logging
import os

import psycopg2
import psycopg2.errors

log = logging.getLogger(__name__)


def get_db_connection(connect_timeout: int = 10):
    return psycopg2.connect(
        host=os.environ.get("DB_HOST", "localhost"),
        port=os.environ.get("DB_PORT", "5432"),
        database=os.environ.get("DB_NAME", "postgres"),
        user=os.environ.get("DB_USER", "postgres"),
        password=os.environ.get("DB_PASSWORD", ""),
        connect_timeout=connect_timeout,
    )


def with_lock_timeout(cursor, work, seconds: int = 5, what: str = "schema change") -> bool:
    """Run work() but give up after `seconds` if it cannot get a table lock; True when it ran.

    Schema statements such as CREATE INDEX IF NOT EXISTS and ALTER TABLE ... IF NOT EXISTS lock the table even when they
    change nothing. Behind one long write (an import, a sync) they wait without limit, and every request that reads the
    table then queues behind them: on 8 Dec 2026 that took the live site down for over an hour. The statement is rolled
    back to a savepoint when it gives up, so the caller's transaction stays usable; the next start tries again.
    """
    cursor.execute("SAVEPOINT patient_lock")
    cursor.execute(f"SET LOCAL lock_timeout = '{int(seconds)}s'")
    try:
        work()
    except psycopg2.errors.LockNotAvailable:
        cursor.execute("ROLLBACK TO SAVEPOINT patient_lock")  # also undoes the SET LOCAL above
        cursor.execute("RELEASE SAVEPOINT patient_lock")
        log.warning("Skipped %s: the table stayed locked for %ss. It will be retried next time.", what, seconds)
        return False
    cursor.execute("RELEASE SAVEPOINT patient_lock")
    cursor.execute("SET LOCAL lock_timeout TO DEFAULT")
    return True


def run_ddl_patiently(cursor, sql: str, seconds: int = 5) -> bool:
    """One schema statement under with_lock_timeout."""
    return with_lock_timeout(cursor, lambda: cursor.execute(sql), seconds, what=sql.strip().split("\n")[0][:80])
