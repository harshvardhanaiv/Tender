"""PostgreSQL connection factory — the only database TenderFlow uses.

Every request used to open a new connection to the database and close it again. The database is on another
server, so each connect costs a network round trip plus the sign-in; at sign-in the app asks for about 16 things at
once and the 8 server threads queued behind those connects (the Documents list took seconds to appear, 9 Dec).
Closed connections are now kept for reuse: ``close()`` on what ``get_db_connection`` returns puts the connection
back (rolled back, so no half-finished work carries over) instead of dropping it. A connection that has been idle
too long, is broken, or finds the spare list full is really closed. Callers are unchanged. TF_DB_POOL=0 turns it off.
"""
from __future__ import annotations

import logging
import os
import threading
import time

import psycopg2
import psycopg2.errors
import psycopg2.extensions as _ext

_POOL_MAX_IDLE = int(os.environ.get("TF_DB_POOL_SIZE", "8") or 8)
_POOL_MAX_IDLE_S = 60.0          # older spare connections may have been dropped by a firewall: open a new one instead
_pool_lock = threading.Lock()
_idle: list = []                  # [(connection, key, put_back_at)]

log = logging.getLogger(__name__)


def _settings(connect_timeout: int) -> dict:
    return dict(
        host=os.environ.get("DB_HOST", "localhost"),
        port=os.environ.get("DB_PORT", "5432"),
        database=os.environ.get("DB_NAME", "postgres"),
        user=os.environ.get("DB_USER", "postgres"),
        password=os.environ.get("DB_PASSWORD", ""),
        connect_timeout=connect_timeout,
    )


def _pool_on() -> bool:
    return os.environ.get("TF_DB_POOL", "1") != "0"


def _key(s: dict) -> tuple:
    return (s["host"], str(s["port"]), s["database"], s["user"], s["password"])


class PooledConnection:
    """A psycopg2 connection whose close() returns it for reuse. Everything else is passed straight through."""

    __slots__ = ("_conn", "_key")

    def __init__(self, conn, key):
        object.__setattr__(self, "_conn", conn)
        object.__setattr__(self, "_key", key)

    def __getattr__(self, name):
        conn = object.__getattribute__(self, "_conn")
        if conn is None:
            raise psycopg2.InterfaceError("connection already closed")
        return getattr(conn, name)

    def __setattr__(self, name, value):
        conn = object.__getattribute__(self, "_conn")
        if conn is None:
            raise psycopg2.InterfaceError("connection already closed")
        setattr(conn, name, value)

    def __enter__(self):
        return self._conn.__enter__() and self

    def __exit__(self, *exc):
        return self._conn.__exit__(*exc)

    @property
    def closed(self):
        conn = object.__getattribute__(self, "_conn")
        return 1 if conn is None else conn.closed

    def close(self):
        conn = object.__getattribute__(self, "_conn")
        if conn is None:
            return
        object.__setattr__(self, "_conn", None)
        _put_back(conn, object.__getattribute__(self, "_key"))

    def __del__(self):  # a caller that never closed: the connection is still reused rather than leaked
        try:
            self.close()
        except Exception:
            pass


def _put_back(conn, key) -> None:
    try:
        if conn.closed:
            return
        if conn.get_transaction_status() != _ext.TRANSACTION_STATUS_IDLE:
            conn.rollback()
        if conn.autocommit:
            conn.autocommit = False
        if conn.get_transaction_status() != _ext.TRANSACTION_STATUS_IDLE:
            raise psycopg2.InterfaceError("not idle")
    except Exception:
        try:
            conn.close()
        except Exception:
            pass
        return
    with _pool_lock:
        if len(_idle) < _POOL_MAX_IDLE:
            _idle.append((conn, key, time.monotonic()))
            return
    try:
        conn.close()
    except Exception:
        pass


def _take(key):
    now = time.monotonic()
    stale = []
    found = None
    with _pool_lock:
        while _idle:
            conn, k, at = _idle.pop()          # newest first: the least likely to have been dropped
            if k == key and not conn.closed and now - at <= _POOL_MAX_IDLE_S:
                found = conn
                break
            stale.append(conn)
    for c in stale:
        try:
            c.close()
        except Exception:
            pass
    return found


def close_idle_connections() -> None:
    """Close every spare connection (tests, or after the database settings change)."""
    with _pool_lock:
        conns = [c for c, _k, _a in _idle]
        _idle.clear()
    for c in conns:
        try:
            c.close()
        except Exception:
            pass


def get_db_connection(connect_timeout: int = 10):
    s = _settings(connect_timeout)
    if not _pool_on():
        return psycopg2.connect(**s)
    key = _key(s)
    conn = _take(key)
    if conn is None:
        conn = psycopg2.connect(keepalives=1, keepalives_idle=30, keepalives_interval=10, keepalives_count=3, **s)
    return PooledConnection(conn, key)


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
