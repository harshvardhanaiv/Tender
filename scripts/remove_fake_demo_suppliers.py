"""Find and remove the generated demo suppliers and their made-up contract awards.

Background (live test 23 Dec 2026): the old SQLite users.db held generated demo data. It went into Postgres on 9-11 Sep 2026
and was copied to live on 8 Dec 2026. Supplier intelligence, the Team "Add from Supplier intelligence" search and the
buyer/supplier statistics show it to real users. Examples: "NetCorp Analytics Ltd", "Kite Logistics Services Ltd".

A supplier counts as fake only when ALL of these hold (the generator's fingerprint; no real company matched it locally):
    phone            +44 161 20xxxx
    company number   two digits or NI / OC / SC, then six digits
    website          https://www.<word>.co.uk, where <word> is the start of the name with the spaces removed
    email            procurement@<same word>.co.uk
    name             ends in Ltd, Limited or PLC

An award counts as fake only when ALL of these hold:
    source           Find a Tender, notice link https://www.find-tender.service.gov.uk/Notice/<6 digits>-2026
    title            one of the generator's templates: "National <trade> Contract", "Strategic Implementation of <trade>",
                     "Next Generation <trade> Procurement", "Regional <trade> Support Notice", "Provision of <trade> Framework",
                     "<City> Public Sector <trade> Agreement", "Managed Services for <trade>"
    supplier         a fake supplier (by id or exact name), or a name starting with one of the fake brand words
                     (some fake awards were linked to real companies with the same company number)

Real awards that were wrongly linked to a fake supplier are kept: their supplier link is cleared, and so is their company
number when it is the fake supplier's made-up one. The dry run lists them.

What --apply does, in one transaction:
    1. Saves every row it deletes to data/cleanup_backups/fake_demo_<db>_<time>.json (data/ is not committed).
    2. Deletes the fake awards from contract_awards and their copies from award_values.
    3. Deletes supplier_stats rows of the fake suppliers, then the fake suppliers (contact enrichment, charity links and
       aliases go with them by ON DELETE CASCADE).
    4. Clears buyer_top_suppliers cache rows that name a fake supplier (they are recomputed on the next view).
Team supplier lists and market engagement lists are user data: rows pointing at a fake supplier are listed, never changed.

Usage:
    python scripts/remove_fake_demo_suppliers.py                              # dry run on the local database
    python scripts/remove_fake_demo_suppliers.py --test-apply                 # do the deletes, show counts, roll back
    python scripts/remove_fake_demo_suppliers.py --apply                      # delete locally
    python scripts/remove_fake_demo_suppliers.py --live                       # dry run on live (LIVE_DB_* variables)
    python scripts/remove_fake_demo_suppliers.py --live --apply --confirm-live
    add --refresh-stats to rebuild award_values / supplier_stats / buyer_stats straight after (about 5 minutes);
    otherwise the app rebuilds them itself within six hours, or run scripts/refresh_stats.py.
"""
from __future__ import annotations

import argparse
import datetime as _dt
import decimal
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import psycopg2  # noqa: E402
import psycopg2.extras  # noqa: E402

# Stop rather than delete if the counts are far above what was found locally (781 suppliers, 2,952 awards on 23 Dec 2026).
MAX_SUPPLIERS = 1500
MAX_AWARDS = 6000

_WEB_WORD = r"substring(lower(coalesce(s.website, '')) from '^https://www\.([a-z]+)\.co\.uk$')"

FAKE_SUPPLIERS_SQL = f"""
CREATE TEMP TABLE fake_suppliers ON COMMIT DROP AS
SELECT s.id, s.name, s.company_number
FROM suppliers s
WHERE coalesce(s.phone, '') ~ '^\\+44 161 20[0-9]{{4}}$'
  AND s.company_number ~ '^([0-9]{{2}}|NI|OC|SC)[0-9]{{6}}$'
  AND {_WEB_WORD} IS NOT NULL
  AND lower(coalesce(s.email, '')) = 'procurement@' || {_WEB_WORD} || '.co.uk'
  AND left(lower(replace(s.name, ' ', '')), length({_WEB_WORD})) = {_WEB_WORD}
  AND s.name ~ ' (Ltd|Limited|PLC)$'
"""

FAKE_BRANDS_SQL = """
CREATE TEMP TABLE fake_brands ON COMMIT DROP AS
SELECT DISTINCT split_part(name, ' ', 1) AS brand FROM fake_suppliers
"""

_TITLE_RE = (
    "^(National [A-Za-z ]+ Contract"
    "|Strategic Implementation of [A-Za-z ]+"
    "|Next Generation [A-Za-z ]+ Procurement"
    "|Regional [A-Za-z ]+ Support Notice"
    "|Provision of [A-Za-z ]+ Framework"
    "|[A-Z][a-z]+ Public Sector [A-Za-z ]+ Agreement"
    "|Managed Services for [A-Za-z ]+)$"
)

FAKE_AWARDS_SQL = """
CREATE TEMP TABLE fake_awards ON COMMIT DROP AS
SELECT a.id, a.supplier_id, a.supplier_name
FROM contract_awards a
WHERE a.source_portal = 'Find a Tender'
  AND a.notice_url ~ '^https://www\\.find-tender\\.service\\.gov\\.uk/Notice/[0-9]{6}-2026$'
  AND a.tender_title ~ %s
  AND (a.supplier_id IN (SELECT id FROM fake_suppliers)
       OR a.supplier_name IN (SELECT name FROM fake_suppliers)
       OR split_part(a.supplier_name, ' ', 1) IN (SELECT brand FROM fake_brands))
"""


def connect(live: bool):
    if live:
        if not os.environ.get("LIVE_DB_PASSWORD") and sys.stdin.isatty():
            import getpass  # typed at the prompt, never stored
            os.environ["LIVE_DB_PASSWORD"] = getpass.getpass("Live database password: ")
        names = ["LIVE_DB_HOST", "LIVE_DB_PORT", "LIVE_DB_NAME", "LIVE_DB_USER", "LIVE_DB_PASSWORD"]
        missing = [n for n in names if not os.environ.get(n)]
        if missing:
            sys.exit("--live needs these environment variables: " + ", ".join(missing))
        return psycopg2.connect(host=os.environ["LIVE_DB_HOST"], port=int(os.environ["LIVE_DB_PORT"]),
                                dbname=os.environ["LIVE_DB_NAME"], user=os.environ["LIVE_DB_USER"],
                                password=os.environ["LIVE_DB_PASSWORD"], connect_timeout=15)
    from tender_app.db import get_db_connection
    return get_db_connection()


def table_exists(cur, name: str) -> bool:
    cur.execute("SELECT to_regclass(%s) IS NOT NULL", (f"public.{name}",))
    return bool(cur.fetchone()[0])


def one(cur, sql: str, params=None):
    cur.execute(sql, params)
    return cur.fetchone()[0]


def _json_default(v):
    if isinstance(v, (_dt.date, _dt.datetime)):
        return v.isoformat()
    if isinstance(v, decimal.Decimal):
        return str(v)
    return str(v)


def report(cur) -> dict:
    """Print what would change and return the counts."""
    out = {}
    out["suppliers"] = one(cur, "SELECT count(*) FROM fake_suppliers")
    out["brands"] = one(cur, "SELECT count(*) FROM fake_brands")
    out["awards"] = one(cur, "SELECT count(*) FROM fake_awards")
    print(f"Fake suppliers: {out['suppliers']} ({out['brands']} brand words)")
    cur.execute("SELECT name, company_number FROM fake_suppliers ORDER BY random() LIMIT 8")
    for name, number in cur.fetchall():
        print(f"    e.g. {name} ({number})")
    print(f"Fake awards: {out['awards']}")
    cur.execute("""SELECT a.tender_title, a.authority_name, a.contract_value FROM contract_awards a
                   WHERE a.id IN (SELECT id FROM fake_awards) ORDER BY random() LIMIT 5""")
    for title, buyer, value in cur.fetchall():
        print(f"    e.g. {title} | {buyer} | {value}")
    cur.execute("SELECT min(a.created_at), max(a.created_at) FROM contract_awards a WHERE a.id IN (SELECT id FROM fake_awards)")
    lo, hi = cur.fetchone()
    print(f"    created between {lo} and {hi}")

    # Fake awards linked to a supplier that is not fake (same company number by chance): deleted with the other fake awards.
    cur.execute("""SELECT s.id, s.name, count(*) FROM fake_awards f JOIN suppliers s ON s.id = f.supplier_id
                   WHERE f.supplier_id NOT IN (SELECT id FROM fake_suppliers) GROUP BY 1, 2 ORDER BY 3 DESC""")
    rows = cur.fetchall()
    out["fake_awards_on_real_suppliers"] = sum(r[2] for r in rows)
    print(f"Fake awards linked to real suppliers (deleted; the supplier stays): {out['fake_awards_on_real_suppliers']}")
    for sid, name, n in rows[:15]:
        print(f"    supplier {sid} {name}: {n}")

    # Awards that are linked to a fake supplier but do not look fake: kept, and unlinked when the supplier goes.
    cur.execute("""SELECT a.id, a.supplier_name, a.tender_title, a.source_portal FROM contract_awards a
                   WHERE a.supplier_id IN (SELECT id FROM fake_suppliers) AND a.id NOT IN (SELECT id FROM fake_awards)
                   ORDER BY a.id""")
    rows = cur.fetchall()
    out["real_awards_unlinked"] = len(rows)
    print(f"Other awards linked to a fake supplier (kept; supplier link and made-up company number cleared): {len(rows)}")
    for aid, sname, title, portal in rows[:20]:
        print(f"    award {aid} | {sname} | {title} | {portal}")

    if table_exists(cur, "award_values"):
        out["award_values"] = one(cur, """SELECT count(*) FROM award_values WHERE id IN (SELECT id FROM fake_awards)
                                          OR supplier_id IN (SELECT id FROM fake_suppliers)""")
        print(f"award_values rows to delete: {out['award_values']}")
    if table_exists(cur, "supplier_stats"):
        out["supplier_stats"] = one(cur, "SELECT count(*) FROM supplier_stats WHERE supplier_id IN (SELECT id FROM fake_suppliers)")
        print(f"supplier_stats rows to delete: {out['supplier_stats']}")
    if table_exists(cur, "buyer_top_suppliers"):
        out["buyer_top_suppliers"] = one(cur, """SELECT count(*) FROM buyer_top_suppliers b
                                                 WHERE EXISTS (SELECT 1 FROM jsonb_array_elements_text(b.suppliers) x
                                                               WHERE x IN (SELECT name FROM fake_suppliers))""")
        print(f"buyer_top_suppliers cache rows to clear: {out['buyer_top_suppliers']}")
    for table, col in (("supplier_contact_enrichment", "supplier_id"), ("supplier_charity", "supplier_id"),
                       ("supplier_aliases", "canonical_supplier_id")):
        if table_exists(cur, table):
            n = one(cur, f"SELECT count(*) FROM {table} WHERE {col} IN (SELECT id FROM fake_suppliers)")
            out[table] = n
            print(f"{table} rows removed with the supplier (cascade): {n}")
    if table_exists(cur, "grant_awards"):
        out["grant_awards"] = one(cur, "SELECT count(*) FROM grant_awards WHERE supplier_id IN (SELECT id FROM fake_suppliers)")
        print(f"grant_awards linked to a fake supplier (kept, link cleared): {out['grant_awards']}")

    # User data: listed only.
    for table in ("team_suppliers", "market_engagement_suppliers"):
        if table_exists(cur, table):
            cur.execute(f"SELECT count(*) FROM {table} WHERE supplier_id IN (SELECT id FROM fake_suppliers)")
            n = cur.fetchone()[0]
            out[table] = n
            note = " (user data: NOT changed; check these by hand)" if n else ""
            print(f"{table} rows pointing at a fake supplier: {n}{note}")
    return out


def backup(cur, label: str) -> Path:
    folder = ROOT / "data" / "cleanup_backups"
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"fake_demo_{label}_{_dt.datetime.now():%Y%m%d_%H%M%S}.json"
    dc = cur.connection.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    data = {}
    dc.execute("SELECT s.* FROM suppliers s WHERE s.id IN (SELECT id FROM fake_suppliers) ORDER BY s.id")
    data["suppliers"] = dc.fetchall()
    dc.execute("SELECT a.* FROM contract_awards a WHERE a.id IN (SELECT id FROM fake_awards) ORDER BY a.id")
    data["contract_awards"] = dc.fetchall()
    dc.execute("""SELECT a.id, a.supplier_id, a.company_number FROM contract_awards a WHERE a.supplier_id IN (SELECT id FROM fake_suppliers)
                  AND a.id NOT IN (SELECT id FROM fake_awards) ORDER BY a.id""")
    data["unlinked_awards"] = dc.fetchall()
    for table, col in (("supplier_contact_enrichment", "supplier_id"), ("supplier_charity", "supplier_id"),
                       ("supplier_aliases", "canonical_supplier_id")):
        if table_exists(cur, table):
            dc.execute(f"SELECT * FROM {table} WHERE {col} IN (SELECT id FROM fake_suppliers)")
            data[table] = dc.fetchall()
    if table_exists(cur, "grant_awards"):
        dc.execute("SELECT id, supplier_id FROM grant_awards WHERE supplier_id IN (SELECT id FROM fake_suppliers)")
        data["unlinked_grant_awards"] = dc.fetchall()
    dc.close()
    path.write_text(json.dumps(data, default=_json_default, indent=1), encoding="utf-8")
    return path


def apply(cur) -> dict:
    done = {}
    if table_exists(cur, "award_values"):
        cur.execute("""DELETE FROM award_values WHERE id IN (SELECT id FROM fake_awards)
                       OR supplier_id IN (SELECT id FROM fake_suppliers)""")
        done["award_values"] = cur.rowcount
    cur.execute("DELETE FROM contract_awards WHERE id IN (SELECT id FROM fake_awards)")
    done["contract_awards"] = cur.rowcount
    # Real awards matched to a fake supplier also took its made-up company number: clear both, so the usual name matching
    # can link them to the real company again.
    cur.execute("""UPDATE contract_awards a SET supplier_id = NULL,
                          company_number = CASE WHEN a.company_number = f.company_number THEN NULL ELSE a.company_number END
                   FROM fake_suppliers f WHERE a.supplier_id = f.id""")
    done["awards_unlinked"] = cur.rowcount
    if table_exists(cur, "supplier_stats"):
        cur.execute("DELETE FROM supplier_stats WHERE supplier_id IN (SELECT id FROM fake_suppliers)")
        done["supplier_stats"] = cur.rowcount
    if table_exists(cur, "buyer_top_suppliers"):
        cur.execute("""DELETE FROM buyer_top_suppliers b WHERE EXISTS (SELECT 1 FROM jsonb_array_elements_text(b.suppliers) x
                                                                      WHERE x IN (SELECT name FROM fake_suppliers))""")
        done["buyer_top_suppliers"] = cur.rowcount
    cur.execute("DELETE FROM suppliers WHERE id IN (SELECT id FROM fake_suppliers)")
    done["suppliers"] = cur.rowcount
    return done


def main() -> None:
    p = argparse.ArgumentParser(description="Remove the generated demo suppliers and their made-up awards (dry run by default).")
    p.add_argument("--apply", action="store_true", help="delete (default: dry run, nothing changes)")
    p.add_argument("--live", action="store_true", help="use the live database (LIVE_DB_* environment variables)")
    p.add_argument("--test-apply", action="store_true", help="run the deletes inside the transaction, print the counts, roll back")
    p.add_argument("--confirm-live", action="store_true", help="required together with --live --apply")
    p.add_argument("--refresh-stats", action="store_true", help="after --apply, rebuild award_values and the stats tables now")
    p.add_argument("--force", action="store_true", help=f"allow more than {MAX_SUPPLIERS} suppliers or {MAX_AWARDS} awards")
    args = p.parse_args()
    if args.live and args.apply and not args.confirm_live:
        sys.exit("Deleting on live needs --confirm-live as well. Run the dry run first: --live on its own.")

    label = "live" if args.live else "local"
    conn = connect(args.live)
    try:
        cur = conn.cursor()
        cur.execute("SET LOCAL statement_timeout = '15min'")
        cur.execute(FAKE_SUPPLIERS_SQL)
        cur.execute(FAKE_BRANDS_SQL)
        cur.execute("CREATE INDEX ON fake_suppliers (id)")
        cur.execute("CREATE INDEX ON fake_suppliers (name)")
        cur.execute(FAKE_AWARDS_SQL, (_TITLE_RE,))
        cur.execute("CREATE INDEX ON fake_awards (id)")
        cur.execute("ANALYZE fake_suppliers")
        cur.execute("ANALYZE fake_awards")
        print(f"Database: {label}")
        counts = report(cur)

        if args.test_apply:
            done = apply(cur)
            cur.execute("SELECT count(*) FROM suppliers WHERE id IN (SELECT id FROM fake_suppliers)")
            left_s = cur.fetchone()[0]
            cur.execute("SELECT count(*) FROM contract_awards WHERE id IN (SELECT id FROM fake_awards)")
            left_a = cur.fetchone()[0]
            conn.rollback()
            print("\nTEST APPLY (rolled back, nothing changed):", ", ".join(f"{k} {v}" for k, v in done.items()))
            print(f"    left afterwards inside the test: {left_s} fake suppliers, {left_a} fake awards")
            return
        if not args.apply:
            conn.rollback()
            print("\nDRY RUN: nothing was changed. Add --apply" + (" --confirm-live" if args.live else "") + " to delete.")
            return
        if not args.force and (counts["suppliers"] > MAX_SUPPLIERS or counts["awards"] > MAX_AWARDS):
            conn.rollback()
            sys.exit(f"Stopped: more rows than expected (limit {MAX_SUPPLIERS} suppliers / {MAX_AWARDS} awards). "
                     "Check the dry run, then add --force if they are right.")
        if counts["suppliers"] == 0 and counts["awards"] == 0:
            conn.rollback()
            print("Nothing to delete.")
            return
        path = backup(cur, label)
        print(f"\nBackup of every deleted row: {path}")
        done = apply(cur)
        conn.commit()
        print("Deleted:", ", ".join(f"{k} {v}" for k, v in done.items()))
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()

    if args.apply and args.refresh_stats:
        from tender_app.stats import refresh_all
        if args.live:
            print("Rebuilding the stats on live ...")
            print(refresh_all(lambda: connect(True)))
        else:
            from tender_app.db import get_db_connection
            print("Rebuilding the stats ...")
            print(refresh_all(get_db_connection))
    elif args.apply:
        print("The app rebuilds award_values and the stats within six hours; run scripts/refresh_stats.py to do it now.")


if __name__ == "__main__":
    main()
