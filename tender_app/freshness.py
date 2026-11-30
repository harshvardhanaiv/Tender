"""Data freshness: when each scheduled job last succeeded, and an alert when one has gone quiet.

The nightly jobs (planning, funding, awards, the portal index) fail silently: the page keeps showing old data and nobody is told. This
reads the evidence each job already leaves in the database and says, per job, ok / stale / never.

  collect(cursor, now)            -> list of items {key, label, last_ok, age_hours, max_age_hours, status, detail}
  stale_items(items)              -> the items that need attention
  check_and_alert(get_conn, ...)  -> log (and report to Sentry when configured) each newly stale job once per day
  start_monitor(get_conn)         -> hourly background check; FRESHNESS_MONITOR=0 switches it off
"""
from __future__ import annotations

import os
import threading
import time
from datetime import datetime, timezone
from typing import Any, Callable

# (key, label, query returning one timestamp or None, max age in hours)
CHECKS: list[tuple[str, str, str, float]] = [
    ("planning", "Planning leads (PlanIt nightly)", "SELECT last_success_at FROM planning_harvest_state WHERE source = 'planit'", 72),
    ("funding", "Funding (Find a Grant)", "SELECT MAX(seen_at) FROM funding_opportunities", 48),
    ("awards", "Contract awards", "SELECT MAX(created_at) FROM contract_awards", 96),
]
# the stored-notice index: one row per source in index_runs; a successful finish is what counts
INDEX_MAX_AGE_HOURS = {"pcs": 6.0, "contracts_finder": 6.0, "find_tender": 3.0}


def _aware(ts: Any) -> datetime | None:
    if ts is None:
        return None
    if isinstance(ts, datetime):
        return ts if ts.tzinfo else ts.replace(tzinfo=timezone.utc)
    return None


def classify(last_ok: datetime | None, max_age_hours: float, now: datetime) -> tuple[str, float | None]:
    """('ok'|'stale'|'never', age in hours)."""
    last_ok = _aware(last_ok)
    if last_ok is None:
        return "never", None
    age = (now - last_ok).total_seconds() / 3600.0
    return ("ok" if age <= max_age_hours else "stale"), round(age, 1)


def _item(key: str, label: str, last_ok: Any, max_age: float, now: datetime, detail: str = "") -> dict[str, Any]:
    status, age = classify(last_ok, max_age, now)
    ts = _aware(last_ok)
    return {"key": key, "label": label, "last_ok": ts.isoformat() if ts else None, "age_hours": age,
            "max_age_hours": max_age, "status": status, "detail": detail}


def collect(cursor, now: datetime | None = None) -> list[dict[str, Any]]:
    now = now or datetime.now(timezone.utc)
    items: list[dict[str, Any]] = []
    for key, label, sql, max_age in CHECKS:
        try:
            cursor.execute(sql)
            row = cursor.fetchone()
            items.append(_item(key, label, row[0] if row else None, max_age, now))
        except Exception as exc:  # a missing table must not hide the other jobs
            try:
                cursor.connection.rollback()
            except Exception:
                pass
            items.append({"key": key, "label": label, "last_ok": None, "age_hours": None, "max_age_hours": max_age,
                          "status": "never", "detail": f"could not read: {type(exc).__name__}"})
    try:
        cursor.execute("SELECT DISTINCT ON (source) source, finished_at, ok, error FROM index_runs WHERE ok "
                       "ORDER BY source, finished_at DESC")
        done = {r[0]: r[1] for r in cursor.fetchall()}
        cursor.execute("SELECT DISTINCT ON (source) source, ok, error FROM index_runs ORDER BY source, started_at DESC")
        latest = {r[0]: (r[1], r[2]) for r in cursor.fetchall()}
    except Exception:
        try:
            cursor.connection.rollback()
        except Exception:
            pass
        done, latest = {}, {}
    for src, max_age in INDEX_MAX_AGE_HOURS.items():
        ok, err = latest.get(src, (None, ""))
        detail = "" if ok in (None, True) else f"latest run failed: {str(err or '')[:120]}"
        items.append(_item(f"index_{src}", f"Portal index: {src}", done.get(src), max_age, now, detail))
    return items


def stale_items(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [i for i in items if i["status"] != "ok"]


def check_and_alert(get_conn: Callable[[], Any], alerted: dict[str, float], now_ts: float | None = None,
                    report: Callable[[str], None] | None = None) -> list[dict[str, Any]]:
    """One check. Each job that is stale (or has never run) is announced at most once every 24 hours. Returns the stale items."""
    conn = get_conn()
    try:
        items = collect(conn.cursor())
    finally:
        conn.close()
    bad = stale_items(items)
    now_ts = now_ts if now_ts is not None else time.time()
    for it in bad:
        if now_ts - alerted.get(it["key"], 0) < 24 * 3600:
            continue
        alerted[it["key"]] = now_ts
        age = "has never succeeded" if it["age_hours"] is None else f"last succeeded {it['age_hours']} h ago (limit {it['max_age_hours']} h)"
        msg = f"[Freshness] {it['label']} {age}. {it['detail']}".strip()
        print(msg, flush=True)
        if report:
            try:
                report(msg)
            except Exception:
                pass
    return bad


def _sentry_report(msg: str) -> None:
    import sentry_sdk  # already a dependency; a no-op when no DSN is configured
    sentry_sdk.capture_message(msg, level="warning")


def start_monitor(get_conn: Callable[[], Any], every_s: float = 3600.0, first_delay_s: float = 600.0) -> None:
    if os.environ.get("FRESHNESS_MONITOR", "1") == "0":
        return
    alerted: dict[str, float] = {}

    def loop() -> None:
        time.sleep(first_delay_s)
        while True:
            try:
                check_and_alert(get_conn, alerted, report=_sentry_report)
            except Exception as exc:  # the monitor must never take anything down
                print(f"[Freshness] check failed: {type(exc).__name__}: {exc}", flush=True)
            time.sleep(every_s)

    threading.Thread(target=loop, daemon=True, name="FreshnessMonitor").start()
