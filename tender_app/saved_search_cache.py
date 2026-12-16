"""
Search caching and background polling synchronization module.
Provides fast-path caching for Saved Searches and Recent Searches, diff tracking
for 'New' tenders, freshness timestamps, email alert opt-in checks, and background polling.
"""
from __future__ import annotations
import json
import time
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional, Tuple

RECENT_SEARCHES_CAP = 50


def canonical_scope(scope: Any) -> str:
    """A search's portal list written one way: the same portals in any order are one search (live retest 16 Dec, 3.4:
    "cleaning" was kept twice because the page listed the portals in a different order)."""
    text = str(scope or "").strip().lower()
    if "," not in text:
        return text or "all"
    return ",".join(sorted({p.strip() for p in text.split(",") if p.strip()})) or "all"


def recent_search_ids(cur, username: str, query: str, scope: Any) -> List[Tuple[int, bool]]:
    """(id, email alerts on) of the user's recent searches for these words and this portal list in any order,
    newest first."""
    cur.execute(
        "SELECT id, scope, email_alerts_enabled FROM recent_searches WHERE username = %s AND LOWER(query) = LOWER(%s) "
        "ORDER BY searched_at DESC, id DESC",
        (username, str(query or "").strip()),
    )
    want = canonical_scope(scope)
    return [(r[0], bool(r[2])) for r in cur.fetchall() if canonical_scope(r[1]) == want]


def merge_recent_copies(cur, username: str, query: Any = None) -> Dict[str, int]:
    """Keep one recent search per word (live retest 17 Dec, 6.2/6.4: "cleaning" and "doors" were each kept twice, once
    per portal list, while the page shows and treats them as one). Of each word's copies the one with email alerts on is
    kept, else the newest; the others and their cached results are removed. With `query`, only that word.
    Returns {lowercased word: id kept} for the words that had copies."""
    sql = ("SELECT id, LOWER(query), email_alerts_enabled FROM recent_searches WHERE username = %s"
           + (" AND LOWER(query) = LOWER(%s)" if query is not None else "") + " ORDER BY searched_at DESC, id DESC")
    cur.execute(sql, (username, str(query).strip()) if query is not None else (username,))
    groups: Dict[str, List[Tuple[int, bool]]] = {}
    for rid, word, alerts in cur.fetchall():
        groups.setdefault(word or "", []).append((rid, bool(alerts)))
    kept: Dict[str, int] = {}
    extra: List[int] = []
    for word, rows in groups.items():
        if len(rows) < 2:
            continue
        keep = next((i for i, alerts in rows if alerts), rows[0][0])
        kept[word] = keep
        extra += [i for i, _ in rows if i != keep]
    if extra:
        cur.execute("DELETE FROM recent_search_cache WHERE recent_search_id = ANY(%s)", (extra,))
        cur.execute("DELETE FROM recent_searches WHERE id = ANY(%s)", (extra,))
    return kept


def _is_invalid_row(r: dict) -> bool:
    if not isinstance(r, dict):
        return True
    if r.get("is_error_page") is True or r.get("is_bad_page") is True:
        return True
    title = str(r.get("title") or "").strip().lower()
    if not title or title in ("error", "404", "not found", "access denied"):
        return True
    return False


def _generate_tender_id(row: dict) -> str:
    import hashlib
    if not isinstance(row, dict):
        return ""
    rid = str(row.get("resource_id") or row.get("id") or "").strip()
    if rid:
        return rid
    url = str(row.get("detail_url") or row.get("url") or row.get("link") or "").strip()
    title = str(row.get("title") or "").strip()
    portal = str(row.get("source") or row.get("portal") or "").strip()
    if url:
        return hashlib.md5(url.encode("utf-8")).hexdigest()
    raw = f"{portal}:{title}".lower()
    return hashlib.md5(raw.encode("utf-8")).hexdigest()


def _get_table_meta(search_type: str = "saved") -> Tuple[str, str, str, str]:
    """Returns (parent_table, cache_table, fk_column, select_cols)."""
    if search_type == "recent":
        return ("recent_searches", "recent_search_cache", "recent_search_id", "id, username, query, scope, last_refreshed_at, email_alerts_enabled")
    return ("saved_searches", "saved_search_cache", "saved_search_id", "id, username, name, query, scope, last_refreshed_at")


def refresh_search_cache(
    get_db_conn_fn,
    search_id: int,
    search_type: str = "saved",
    username: Optional[str] = None,
    force_live: bool = False
) -> Dict[str, Any]:
    """
    Executes a saved or recent search query through the search pipeline, diffs against
    its cache table, updates timestamps/status, and marks new vs removed items.
    """
    parent_tbl, cache_tbl, fk_col, select_cols = _get_table_meta(search_type)
    conn = get_db_conn_fn()
    cur = conn.cursor()

    # 1. Fetch search metadata
    query_sql = f"SELECT {select_cols} FROM {parent_tbl} WHERE id = %s"
    params = [search_id]
    if username:
        query_sql += " AND username = %s"
        params.append(username)
    cur.execute(query_sql, tuple(params))
    row = cur.fetchone()
    if not row:
        cur.close()
        conn.close()
        return {"ok": False, "error": f"{search_type.capitalize()} search {search_id} not found"}

    if search_type == "recent":
        s_id, s_user, s_query, s_scope, s_last_refreshed, s_email_alerts = row
        s_name = s_query
    else:
        s_id, s_user, s_name, s_query, s_scope, s_last_refreshed = row
        s_email_alerts = True

    s_scope = s_scope or "all"

    # 2. Run query through the scraper / search pipeline
    try:
        from server import search_single_source, start_progressive_search, job_snapshot
        fresh_rows = []
        if s_scope == "all" or "," in s_scope:
            job = start_progressive_search(s_query, s_scope)
            # A broad "all portals" search can take well over the old 7.5s cap to finish —
            # wait up to ~60s for phase=="complete" so the cache reflects the full result
            # set, not just whichever few portals happened to answer first.
            for _ in range(120):
                time.sleep(0.5)
                rows, meta, phase = job_snapshot(job)
                if phase == "complete" or len(rows) > 0:
                    fresh_rows = rows
                    if phase == "complete":
                        break
        else:
            rows, meta = search_single_source(s_query, s_scope)
            fresh_rows = rows or []
    except Exception as e:
        print(f"[{cache_tbl}] Error running search for '{s_query}' ({s_scope}): {e}")
        fresh_rows = []

    # Filter invalid / error / fake tenders
    fresh_rows = [r for r in fresh_rows if not _is_invalid_row(r)]

    new_count, updated_count, total_active, now_ts = _diff_and_upsert_rows(
        cur, cache_tbl, fk_col, parent_tbl, s_id, fresh_rows
    )

    conn.commit()
    cur.close()
    conn.close()

    return {
        "ok": True,
        "success": True,
        "search_id": s_id,
        "search_type": search_type,
        "query": s_query,
        "scope": s_scope,
        "total_active": total_active,
        "new_count": new_count,
        "updated_count": updated_count,
        "last_refreshed_at": now_ts.isoformat() + "Z"
    }


def _diff_and_upsert_rows(cur, cache_tbl: str, fk_col: str, parent_tbl: str, s_id: int, fresh_rows: list) -> Tuple[int, int, int, datetime]:
    """Shared diff/upsert core used by both a live re-scrape and a direct sync from
    rows the caller already fetched (e.g. a search the browser just completed).
    Existing cached tenders are never dropped — results only accumulate."""
    cur.execute(
        f"SELECT tender_id, first_seen_at, last_confirmed_at, status FROM {cache_tbl} WHERE {fk_col} = %s",
        (s_id,)
    )
    existing_cache = {r[0]: {"first_seen": r[1], "last_confirmed": r[2], "status": r[3]} for r in cur.fetchall()}

    now_ts = datetime.utcnow()
    seen_ids = set()
    new_count = 0
    updated_count = 0
    batch = []
    for r in fresh_rows:
        tid = _generate_tender_id(r)
        if not tid or tid in seen_ids:
            continue
        seen_ids.add(tid)
        batch.append((s_id, tid, now_ts, now_ts, json.dumps(r, default=str)))
        if tid in existing_cache:
            updated_count += 1
        else:
            new_count += 1

    # One statement per 200 rows, not one per row: a search the browser just showed can be 500+ rows, and the
    # database is on another server, so row-by-row writing took seconds and held a server thread (16 Dec, live).
    # An existing row keeps its first_seen_at; the rest is written as before.
    if batch:
        from psycopg2.extras import execute_values
        cur.execute("SAVEPOINT cache_batch")
        try:
            execute_values(
                cur,
                f"""INSERT INTO {cache_tbl} ({fk_col}, tender_id, first_seen_at, last_confirmed_at, status, tender_data)
                    VALUES %s
                    ON CONFLICT ({fk_col}, tender_id) DO UPDATE SET
                        last_confirmed_at = EXCLUDED.last_confirmed_at, status = 'active', tender_data = EXCLUDED.tender_data""",
                batch,
                template="(%s, %s, %s, %s, 'active', %s)",
                page_size=200,
            )
            cur.execute("RELEASE SAVEPOINT cache_batch")
        except Exception:  # noqa: BLE001 - a table made without its unique key: write row by row as before
            cur.execute("ROLLBACK TO SAVEPOINT cache_batch")
            for sid, tid, first, last, data in batch:
                if tid in existing_cache:
                    cur.execute(
                        f"UPDATE {cache_tbl} SET last_confirmed_at = %s, status = 'active', tender_data = %s WHERE {fk_col} = %s AND tender_id = %s",
                        (last, data, sid, tid),
                    )
                else:
                    cur.execute(
                        f"""INSERT INTO {cache_tbl} ({fk_col}, tender_id, first_seen_at, last_confirmed_at, status, tender_data)
                            VALUES (%s, %s, %s, %s, 'active', %s)""",
                        (sid, tid, first, last, data),
                    )

    # Do NOT mark vanished tenders as 'removed' (tenders accumulate additively on refresh/sync).

    cur.execute(
        f"UPDATE {parent_tbl} SET last_refreshed_at = %s WHERE id = %s",
        (now_ts, s_id),
    )

    cur.execute(
        f"SELECT COUNT(*) FROM {cache_tbl} WHERE {fk_col} = %s AND (status = 'active' OR status IS NULL)",
        (s_id,)
    )
    tot_row = cur.fetchone()
    total_active = tot_row[0] if tot_row else len(seen_ids)

    return new_count, updated_count, total_active, now_ts


def sync_search_cache_from_rows(
    get_db_conn_fn,
    search_id: int,
    rows: list,
    search_type: str = "recent",
    username: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Writes rows the caller already fetched (a search the browser just ran and fully
    displayed) straight into the cache — no re-scrape, so the cache always reflects
    the complete result set the user actually saw, not whatever a time-boxed
    re-scrape managed to gather.
    """
    parent_tbl, cache_tbl, fk_col, select_cols = _get_table_meta(search_type)
    conn = get_db_conn_fn()
    cur = conn.cursor()

    query_sql = f"SELECT id FROM {parent_tbl} WHERE id = %s"
    params = [search_id]
    if username:
        query_sql += " AND username = %s"
        params.append(username)
    cur.execute(query_sql, tuple(params))
    if not cur.fetchone():
        cur.close()
        conn.close()
        return {"ok": False, "error": f"{search_type.capitalize()} search {search_id} not found"}

    fresh_rows = [r for r in (rows or []) if not _is_invalid_row(r)]
    new_count, updated_count, total_active, now_ts = _diff_and_upsert_rows(
        cur, cache_tbl, fk_col, parent_tbl, search_id, fresh_rows
    )

    conn.commit()
    cur.close()
    conn.close()

    return {
        "ok": True,
        "success": True,
        "search_id": search_id,
        "search_type": search_type,
        "total_active": total_active,
        "new_count": new_count,
        "updated_count": updated_count,
        "last_refreshed_at": now_ts.isoformat() + "Z",
    }


def get_cached_search_results(
    get_db_conn_fn,
    search_id: int,
    search_type: str = "saved",
    username: Optional[str] = None,
    window_hours: int = 48
) -> Dict[str, Any]:
    """
    Fetches active cached tenders, computes '_is_new' flag within window_hours,
    and returns metadata (last_refreshed_at, total, new_count, rows).
    Auto-populates on first access if never refreshed.
    """
    parent_tbl, cache_tbl, fk_col, select_cols = _get_table_meta(search_type)
    conn = get_db_conn_fn()
    cur = conn.cursor()

    query_sql = f"SELECT {select_cols} FROM {parent_tbl} WHERE id = %s"
    params = [search_id]
    if username:
        query_sql += " AND username = %s"
        params.append(username)
    cur.execute(query_sql, tuple(params))
    row = cur.fetchone()
    if not row:
        cur.close()
        conn.close()
        return {"ok": False, "error": f"{search_type.capitalize()} search {search_id} not found"}

    if search_type == "recent":
        s_id, s_user, s_query, s_scope, s_last_refreshed, s_email_alerts = row
        s_name = s_query
    else:
        s_id, s_user, s_name, s_query, s_scope, s_last_refreshed = row
        s_email_alerts = True

    cur.close()
    conn.close()

    # Auto-populate on first access if never refreshed
    if not s_last_refreshed:
        ref_res = refresh_search_cache(get_db_conn_fn, search_id, search_type=search_type, username=username)
        if not ref_res.get("ok"):
            return ref_res

    conn = get_db_conn_fn()
    cur = conn.cursor()
    cur.execute(
        f"SELECT tender_id, first_seen_at, last_confirmed_at, tender_data FROM {cache_tbl} WHERE {fk_col} = %s AND (status = 'active' OR status = 'removed' OR status IS NULL) ORDER BY first_seen_at DESC",
        (s_id,)
    )
    rows_data = cur.fetchall()

    cur.execute(f"SELECT last_refreshed_at FROM {parent_tbl} WHERE id = %s", (s_id,))
    lr_row = cur.fetchone()
    latest_refreshed = lr_row[0] if lr_row else s_last_refreshed
    cur.close()
    conn.close()

    threshold_dt = datetime.utcnow() - timedelta(hours=window_hours)
    result_rows = []
    new_tenders_count = 0

    for tid, f_seen, l_conf, t_data in rows_data:
        try:
            item = json.loads(t_data)
        except Exception:
            continue

        is_new = False
        if f_seen:
            f_dt = f_seen if isinstance(f_seen, datetime) else None
            if not f_dt:
                try:
                    f_dt = datetime.fromisoformat(str(f_seen).replace("Z", ""))
                except Exception:
                    pass
            if f_dt and f_dt >= threshold_dt:
                is_new = True
                new_tenders_count += 1

        item["_cached"] = True
        item["_first_seen_at"] = str(f_seen)
        item["_last_confirmed_at"] = str(l_conf)
        item["_is_new"] = is_new
        result_rows.append(item)

    # Rows stored before value/procedure/published were scraped: fill them from the notice pages (time-boxed;
    # the rest are filled on later views or by `python -m tender_app.bravo_backfill`).
    try:
        from tender_app.bravo_backfill import enrich_rows, persist_cache_rows
        changed = enrich_rows(result_rows, budget=20.0, max_rows=15)
        if changed:
            persist_cache_rows(get_db_conn_fn, search_type, s_id, changed)
    except Exception as e:
        print(f"[{cache_tbl}] detail backfill skipped: {e}")

    iso_refreshed = ""
    if latest_refreshed:
        if isinstance(latest_refreshed, datetime):
            iso_refreshed = latest_refreshed.isoformat() + "Z"
        else:
            iso_refreshed = str(latest_refreshed)
            if not iso_refreshed.endswith("Z"):
                iso_refreshed += "Z"

    return {
        "ok": True,
        "success": True,
        "search_id": s_id,
        "search_type": search_type,
        "saved_search_id": s_id if search_type == "saved" else None,
        "recent_search_id": s_id if search_type == "recent" else None,
        "name": s_name,
        "query": s_query,
        "scope": s_scope or "all",
        "last_refreshed_at": iso_refreshed,
        "email_alerts_enabled": bool(s_email_alerts),
        "total": len(result_rows),
        "new_count": new_tenders_count,
        "rows": result_rows
    }


def invalidate_search_cache(get_db_conn_fn, search_id: int, search_type: str = "saved") -> bool:
    """Purges cached results for a given search."""
    parent_tbl, cache_tbl, fk_col, _ = _get_table_meta(search_type)
    try:
        conn = get_db_conn_fn()
        cur = conn.cursor()
        cur.execute(f"DELETE FROM {cache_tbl} WHERE {fk_col} = %s", (search_id,))
        cur.execute(f"UPDATE {parent_tbl} SET last_refreshed_at = NULL WHERE id = %s", (search_id,))
        conn.commit()
        cur.close()
        conn.close()
        return True
    except Exception as e:
        print(f"[{cache_tbl}] Error invalidating cache for {search_id}: {e}")
        return False


def copy_recent_cache_to_saved(get_db_conn_fn, recent_id_or_query, saved_id_or_scope, saved_search_id: Optional[int] = None, username: Optional[str] = None):
    """
    When saving a search that already has cached entries in recent_search_cache,
    copy them into saved_search_cache so discovery history and [NEW] badges carry over.
    Supports calling as:
      copy_recent_cache_to_saved(get_db, recent_id, saved_search_id)
    OR
      copy_recent_cache_to_saved(get_db, query, scope, saved_search_id, username)
    """
    try:
        conn = get_db_conn_fn()
        cur = conn.cursor()

        if isinstance(recent_id_or_query, int):
            recent_id = recent_id_or_query
            target_saved_id = saved_id_or_scope
            cur.execute(
                "SELECT last_refreshed_at FROM recent_searches WHERE id = %s",
                (recent_id,)
            )
            r_row = cur.fetchone()
            last_refreshed = r_row[0] if r_row else None
        else:
            query = recent_id_or_query
            scope = saved_id_or_scope
            target_saved_id = saved_search_id
            # Find matching recent search
            found = recent_search_ids(cur, username, query, scope)
            r_row = None
            if found:
                cur.execute("SELECT id, last_refreshed_at FROM recent_searches WHERE id = %s", (found[0][0],))
                r_row = cur.fetchone()
            if not r_row:
                cur.close()
                conn.close()
                return {"ok": True, "copied": 0}
            recent_id, last_refreshed = r_row

        cur.execute(
            "SELECT tender_id, first_seen_at, last_confirmed_at, status, tender_data FROM recent_search_cache WHERE recent_search_id = %s",
            (recent_id,)
        )
        cached_items = cur.fetchall()
        if not cached_items:
            cur.close()
            conn.close()
            return {"ok": True, "copied": 0}

        copied = 0
        for tid, f_seen, l_conf, status, t_data in cached_items:
            cur.execute(
                """INSERT INTO saved_search_cache (saved_search_id, tender_id, first_seen_at, last_confirmed_at, status, tender_data)
                    VALUES (%s, %s, %s, %s, %s, %s)
                    ON CONFLICT (saved_search_id, tender_id) DO UPDATE
                    SET last_confirmed_at = EXCLUDED.last_confirmed_at, status = EXCLUDED.status, tender_data = EXCLUDED.tender_data""",
                (target_saved_id, tid, f_seen, l_conf, status, t_data),
            )
            copied += 1

        if last_refreshed:
            cur.execute(
                "UPDATE saved_searches SET last_refreshed_at = %s WHERE id = %s",
                (last_refreshed, target_saved_id),
            )

        conn.commit()
        cur.close()
        conn.close()
        return {"ok": True, "copied": copied}
    except Exception as e:
        print(f"[SavedSearchCache] Error copying recent cache to saved: {e}")
        return {"ok": False, "error": str(e), "copied": 0}


def cleanup_expired_cache_entries(get_db_conn_fn, retention_days: int = 30) -> int:
    """
    Purges removed tenders older than retention window from saved_search_cache,
    and prunes recent_search_cache for entries outside the top-N recent-searches window
    (RECENT_SEARCHES_CAP) and older than retention.
    """
    total_deleted = 0
    try:
        conn = get_db_conn_fn()
        cur = conn.cursor()
        cutoff = datetime.utcnow() - timedelta(days=retention_days)

        # 1. Clean saved_search_cache
        cur.execute(
            "DELETE FROM saved_search_cache WHERE status = 'removed' AND last_confirmed_at < %s",
            (cutoff,)
        )
        total_deleted += cur.rowcount

        cur.execute("DELETE FROM saved_search_cache WHERE saved_search_id NOT IN (SELECT id FROM saved_searches)")
        total_deleted += cur.rowcount

        # 2. Clean recent_search_cache:
        # A) Orphaned entries whose recent_search was deleted
        cur.execute("DELETE FROM recent_search_cache WHERE recent_search_id NOT IN (SELECT id FROM recent_searches)")
        total_deleted += cur.rowcount

        # B) Entries aged out of the top-N recent searches AND past retention window
        cur.execute(f"""
            DELETE FROM recent_search_cache
            WHERE recent_search_id NOT IN (
                SELECT id FROM (
                    SELECT id, ROW_NUMBER() OVER (PARTITION BY username ORDER BY searched_at DESC) as rn
                    FROM recent_searches
                ) sub WHERE rn <= {RECENT_SEARCHES_CAP}
            ) AND last_confirmed_at < %s
        """, (cutoff,))
        total_deleted += cur.rowcount

        conn.commit()
        cur.close()
        conn.close()
        return total_deleted
    except Exception as e:
        print(f"[SearchCache] Error during cleanup: {e}")
        return total_deleted


# Backward-compatible convenience aliases
def refresh_saved_search_cache(get_db_conn_fn, saved_search_id: int, username: Optional[str] = None, force_live: bool = False):
    return refresh_search_cache(get_db_conn_fn, saved_search_id, search_type="saved", username=username, force_live=force_live)


def get_cached_saved_search_results(get_db_conn_fn, saved_search_id: int, username: Optional[str] = None, window_hours: int = 48):
    return get_cached_search_results(get_db_conn_fn, saved_search_id, search_type="saved", username=username, window_hours=window_hours)


def invalidate_saved_search_cache(get_db_conn_fn, saved_search_id: int):
    return invalidate_search_cache(get_db_conn_fn, saved_search_id, search_type="saved")


def refresh_recent_search_cache(get_db_conn_fn, recent_search_id: int, username: Optional[str] = None, force_live: bool = False):
    return refresh_search_cache(get_db_conn_fn, recent_search_id, search_type="recent", username=username, force_live=force_live)


def get_cached_recent_search_results(get_db_conn_fn, recent_search_id: int, username: Optional[str] = None, window_hours: int = 48):
    return get_cached_search_results(get_db_conn_fn, recent_search_id, search_type="recent", username=username, window_hours=window_hours)


def invalidate_recent_search_cache(get_db_conn_fn, recent_search_id: int):
    return invalidate_search_cache(get_db_conn_fn, recent_search_id, search_type="recent")
