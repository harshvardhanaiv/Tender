#!/usr/bin/env python3
"""Repair garbled text in stored awards and suppliers: UTF-8 read as cp1252 ("AtkinsRÃ©alis" -> "AtkinsRéalis",
"above Â£50k" -> "above £50k") and invisible zero-width characters. New imports are repaired as they are saved
(etenders_scraper/awards.py); this fixes what was stored before.

Only the columns below change, and only where tender_app.text_fix.repair_text gives a different value. Nothing is
merged or deleted: a repaired supplier name may now equal another supplier's name, and both records stay.

Dry run by default (read-only). --apply writes in batches of 500 that give up after 10 s if the table is busy,
and records every old value in data/backups/text_repair_undo_<side>_<time>.jsonl.

    docker compose run --rm --no-deps app python scripts/repair_text_encoding.py                # local, dry run
    docker compose run --rm --no-deps app python scripts/repair_text_encoding.py --apply        # local
    docker compose run --rm --no-deps app python scripts/repair_text_encoding.py --live-host <ip>   # live, dry run
The live password is asked for at the prompt (or LIVE_DB_PASSWORD) and is not stored.
"""
from __future__ import annotations

import argparse
import datetime as dt
import getpass
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import psycopg2  # noqa: E402
from psycopg2.extras import execute_values  # noqa: E402

from tender_app.text_fix import repair_text  # noqa: E402

COLUMNS = [
    ("contract_awards", "supplier_name"),
    ("contract_awards", "authority_name"),
    ("contract_awards", "tender_title"),
    ("suppliers", "name"),
]
# Rows worth looking at: a mojibake lead character or an invisible character. repair_text decides the rest.
CANDIDATE = "[ÂÃâ​‌‍⁠﻿­]"
BATCH = 500


def say(msg):
    print(msg, flush=True)


def changes(conn, table, col):
    cur = conn.cursor()
    cur.execute(f"SELECT id, {col} FROM {table} WHERE {col} ~ %s", (CANDIDATE,))
    # A value that would end up empty (a name made only of invisible characters) is left as it is.
    return [(rid, old, new) for rid, old in cur.fetchall() if (new := repair_text(old)) != old and new.strip()]


def redo_changes(conn, undo_file):
    """Rows an earlier run repaired wrongly (it dropped the soft hyphen that is half of "í"): the earlier undo log holds the
    original text, so repair that again and correct the row, but only while it still holds what the earlier run wrote."""
    cur = conn.cursor()
    todo = {}
    with open(undo_file, encoding="utf-8") as fh:
        for line in fh:
            d = json.loads(line)
            better = repair_text(d["old"])
            if better != d["new"] and better.strip():
                todo.setdefault((d["table"], d["column"]), []).append((d["id"], d["new"], better))
    out = {}
    for key, rows in todo.items():
        table, col = key
        cur.execute(f"SELECT id, {col} FROM {table} WHERE id = ANY(%s)", ([r[0] for r in rows],))
        now = dict(cur.fetchall())
        out[key] = [(rid, was, better) for rid, was, better in rows if now.get(rid) == was]
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--redo-from", help="an earlier text_repair_undo_*.jsonl: correct the rows it repaired wrongly")
    ap.add_argument("--apply", action="store_true", help="write the repairs (default: dry run)")
    ap.add_argument("--live-host", help="repair the live database at this host instead of local")
    ap.add_argument("--live-port", type=int, default=5440)
    ap.add_argument("--live-db", default="postgres")
    ap.add_argument("--live-user", default="postgres")
    args = ap.parse_args()

    if args.live_host:
        side = "live"
        password = os.environ.get("LIVE_DB_PASSWORD") or getpass.getpass("Live database password: ")
        conn = psycopg2.connect(host=args.live_host, port=args.live_port, dbname=args.live_db, user=args.live_user,
                                password=password, connect_timeout=15)
        say(f"Connected: live at {args.live_host}:{args.live_port}")
    else:
        from tender_app.db import get_db_connection
        side, conn = "local", get_db_connection()
        say("Connected: local")
    if not args.apply:
        conn.set_session(readonly=True)
    elif input(f"This writes to the {side} database. Type yes to continue: ").strip().lower() != "yes":
        say("Stopped, nothing changed.")
        return 1

    undo = None
    if args.apply:
        backups = ROOT / "data" / "backups"
        backups.mkdir(parents=True, exist_ok=True)
        undo_path = backups / f"text_repair_undo_{side}_{dt.datetime.utcnow():%Y%m%d_%H%M%S}.jsonl"
        undo = open(undo_path, "w", encoding="utf-8")

    cur = conn.cursor()
    redo = redo_changes(conn, args.redo_from) if args.redo_from else None
    for table, col in COLUMNS:
        if redo is not None:
            todo = redo.get((table, col), [])
        else:
            todo = changes(conn, table, col)
        say(f"{table}.{col}: {len(todo):,} rows to repair")
        for _, old, new in todo[:5]:
            say(f"    {old!r} -> {new!r}")
        if not args.apply:
            continue
        for i in range(0, len(todo), BATCH):
            batch = todo[i:i + BATCH]
            cur.execute("SET LOCAL lock_timeout = '10s'")
            execute_values(cur, f"UPDATE {table} t SET {col} = v.new FROM (VALUES %s) AS v(id, old, new) "
                                f"WHERE t.id = v.id AND t.{col} = v.old", batch, page_size=BATCH)
            for rid, old, new in batch:
                undo.write(json.dumps({"table": table, "column": col, "id": rid, "old": old, "new": new},
                                      ensure_ascii=False) + "\n")
            undo.flush()
            conn.commit()
        say(f"    repaired {len(todo):,}")

    if not args.apply:
        say("\nDRY RUN: nothing was changed. Run again with --apply to write.")
        return 0
    undo.close()
    say(f"\nDone. Old values recorded in data/backups/{undo_path.name}")
    if side == "local":
        say("Rebuilding local supplier and buyer totals (about 6 minutes)...")
        from tender_app.db import get_db_connection
        from tender_app.stats import refresh_all
        say(str(refresh_all(get_db_connection)))
    else:
        say("Live rebuilds its own totals within about six hours.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
