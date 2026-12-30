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
import re
import threading
import time

import psycopg2
import psycopg2.errors
import psycopg2.extensions as _ext

_POOL_MAX_IDLE = int(os.environ.get("TF_DB_POOL_SIZE", "8") or 8)
_POOL_MAX_IDLE_S = 60.0          # older spare connections may have been dropped by a firewall: open a new one instead
# A page request gives up on a table or row that stays locked this long. With no limit, a few stuck requests held all the
# server's threads and the whole site stopped (30 Dec 2026). Jobs outside a request may wait as long as they need.
_REQUEST_LOCK_MS = int(os.environ.get("TF_REQUEST_LOCK_TIMEOUT_MS", "15000") or 0)
_pool_lock = threading.Lock()
_idle: list = []                  # [(connection, key, put_back_at)]

log = logging.getLogger(__name__)


def _in_request() -> bool:
    try:
        from flask import has_request_context
        return has_request_context()
    except ImportError:
        return False


def _settings(connect_timeout: int) -> dict:
    limit = {"options": f"-c lock_timeout={_REQUEST_LOCK_MS}"} if _REQUEST_LOCK_MS > 0 and _in_request() else {}
    return dict(
        **limit,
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
    return (s["host"], str(s["port"]), s["database"], s["user"], s["password"], s.get("options", ""))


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
        for i in range(len(_idle) - 1, -1, -1):   # newest first: the least likely to have been dropped
            conn, k, at = _idle[i]
            if conn.closed or now - at > _POOL_MAX_IDLE_S:
                stale.append(conn)
                del _idle[i]
            elif k == key:                        # a request's and a job's connections have different limits: leave the others
                found = conn
                del _idle[i]
                break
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


# ── Schema checks that lock nothing when there is nothing to do ───────────────────────────────────────────
# "ALTER TABLE users ADD COLUMN IF NOT EXISTS ..." needs the whole table to itself even when the column is there. Behind any
# open transaction it waits, and everyone who reads the table queues behind it. Opening the Funding page ran three of them on
# `users`, and on 30 Dec 2026 the site stopped: 16 waiting requests are all the server's threads. So look first (the catalogue
# needs no lock on the table), change only what is missing, and never wait long for the lock.

_ALTER = re.compile(r"ALTER\s+TABLE\s+(IF\s+EXISTS\s+)?(?:ONLY\s+)?([\w.]+)\s+(.*)", re.I | re.S)
_ADD_COLUMN = re.compile(r"\bADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+(\w+)", re.I)
_DROP_NOT_NULL = re.compile(r"ALTER\s+COLUMN\s+(\w+)\s+DROP\s+NOT\s+NULL\s*", re.I)
_ACTION = re.compile(r"(?:^|,)\s*(?:ADD|DROP|ALTER|RENAME|SET|OWNER|ENABLE|DISABLE)\b", re.I)
_INDEX = re.compile(r"CREATE\s+(?:UNIQUE\s+)?INDEX\s+IF\s+NOT\s+EXISTS\s+([\w.]+)\s", re.I)
_LOCKS = re.compile(r"(?:ALTER\s+TABLE|CREATE\s+(?:UNIQUE\s+)?INDEX|DROP\s+(?:INDEX|TABLE|TRIGGER)|CREATE\s+TRIGGER)\s", re.I)
_SAVEPOINT = re.compile(r"\s*(RELEASE\s+|ROLLBACK\s+TO\s+)?SAVEPOINT\s+(\w+)\s*;?\s*$", re.I)
_TOKEN = re.compile(r"--[^\n]*|/\*.*?\*/|'(?:[^']|'')*'|\"[^\"]*\"|(\$\w*\$).*?\1|;", re.S)


def split_statements(sql: str) -> list[str]:
    """The statements of a script, without their comments. Semicolons inside quotes, $$ blocks and comments do not count."""
    out, buf, at = [], [], 0
    for m in _TOKEN.finditer(sql):
        buf.append(sql[at:m.start()])
        text = m.group(0)
        if text == ";":
            out.append("".join(buf))
            buf = []
        elif not text.startswith(("--", "/*")):
            buf.append(text)
        at = m.end()
    out.append("".join(buf) + sql[at:])
    return [s.strip() for s in out if s.strip()]


class SchemaCursor:
    """A cursor for schema set-up; everything that is not a schema statement passes straight through.

    A statement whose change is already in place is not run. One that has to run waits at most `seconds` for the table, `tries`
    times. An index that cannot be built now is left for the next start; anything else raises LockNotAvailable, so the caller
    does not carry on without a column it needs. With `conn`, each change is committed at once, so its lock is let go before
    the next table is waited for.
    """

    def __init__(self, cur, conn=None, seconds: int = 5, tries: int = 1):
        self._cur, self._conn, self._seconds, self._tries = cur, conn, seconds, tries
        self.skipped = 0   # indexes left for later
        self._savepoints: set[str] = set()   # open ones: a commit would end them

    def __getattr__(self, name):
        return getattr(self._cur, name)

    def __iter__(self):
        return iter(self._cur)

    def __enter__(self):
        self._cur.__enter__()
        return self

    def __exit__(self, *exc):
        return self._cur.__exit__(*exc)

    def execute(self, sql, params=None):
        if params is not None:
            return self._cur.execute(sql, params)
        if not isinstance(sql, str):
            return self._cur.execute(sql)
        point = _SAVEPOINT.match(sql)
        if point:
            (self._savepoints.discard if point.group(1) else self._savepoints.add)(point.group(2).lower())
            return self._cur.execute(sql)
        parts = split_statements(sql)
        if not any(_LOCKS.match(p) for p in parts):
            return self._cur.execute(sql)
        for part in parts:
            self._statement(part)
        return None

    def _one(self, sql, params):
        self._cur.execute(sql, params)
        return self._cur.fetchone()

    def _in_place(self, sql: str) -> bool | None:
        """True: nothing to change. False: something is missing. None: not a statement that says "if not there yet"."""
        index = _INDEX.match(sql)
        if index:
            row = self._one("SELECT to_regclass(%s) IS NOT NULL", (index.group(1),))
            return bool(row and row[0])
        alter = _ALTER.match(sql)
        if not alter:
            return None
        if_exists, table, rest = alter.groups()
        columns = _ADD_COLUMN.findall(rest)
        nullable = _DROP_NOT_NULL.fullmatch(rest)
        if nullable:
            row = self._one("SELECT attnotnull FROM pg_attribute WHERE attrelid = to_regclass(%s) AND attname = %s AND NOT attisdropped",
                            (table, nullable.group(1).lower()))
            return bool(row) and not row[0]
        if not columns or len(columns) != len(_ACTION.findall(rest)):
            return None
        row = self._one("SELECT to_regclass(%s) IS NOT NULL, (SELECT COUNT(*) FROM pg_attribute "
                        "WHERE attrelid = to_regclass(%s) AND attname = ANY(%s) AND NOT attisdropped)",
                        (table, table, [c.lower() for c in columns]))
        if not row:   # no answer: make the change, within the time limit
            return False
        there, n = row
        return n == len(set(c.lower() for c in columns)) if there else bool(if_exists)

    def _statement(self, sql: str) -> None:
        if not _LOCKS.match(sql):
            self._cur.execute(sql)
            return
        in_place = self._in_place(sql)
        if in_place:
            return
        for left in range(self._tries - 1, -1, -1):
            if run_ddl_patiently(self._cur, sql, self._seconds):
                if in_place is False and self._conn is not None and not self._savepoints:
                    self._conn.commit()
                return
            if left:
                time.sleep(1)
        if _INDEX.match(sql):
            self.skipped += 1
        else:
            raise psycopg2.errors.LockNotAvailable(f"the table is busy, not changed yet: {sql[:80]}")


def schema_cursor(cur, conn=None, seconds: int = 5, tries: int = 1) -> SchemaCursor:
    return cur if isinstance(cur, SchemaCursor) else SchemaCursor(cur, conn, seconds, tries)
