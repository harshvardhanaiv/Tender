"""An award that says nothing about a supplier's contact details must not blank the stored ones.

Runs against the database and rolls everything back.
"""
import os
import sys
import uuid

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from etenders_scraper.awards import ingest_award_record  # noqa: E402
from tender_app.db import get_db_connection  # noqa: E402

RUN = uuid.uuid4().hex[:8]
NAME = f"Zzkeep Contacts {RUN} Ltd"
COLUMNS = "address, email, phone, website, region"


def award(**extra):
    return {"supplier_name": NAME, "authority_name": f"Zz Test Council {RUN}", "tender_title": "Zz test",
            "date_signed": "2026-01-15", "source_portal": "Sell2Wales",
            "notice_url": f"https://example.test/{RUN}/{uuid.uuid4().hex}", **extra}


def stored(cur):
    cur.execute(f"SELECT {COLUMNS} FROM suppliers WHERE name = %s", (NAME,))
    rows = cur.fetchall()
    assert len(rows) == 1, f"expected one supplier row, got {len(rows)}"
    return tuple(rows[0])


def main():
    conn = get_db_connection()
    cur = conn.cursor()
    cur.execute("SELECT to_regclass('supplier_aliases'), to_regclass('suppliers'), to_regclass('contract_awards')")
    if not all(cur.fetchone()):
        conn.close()
        # the award ingester reads supplier_aliases; a database without the migrations cannot run it
        import unittest
        raise unittest.SkipTest("needs the suppliers, supplier_aliases and contract_awards tables")
    try:
        cur = conn.cursor()
        domain = f"zzkeep{RUN}.example"
        full = ("1 High Street, Cardiff", f"info@{domain}", "029 2000 0000", f"https://{domain}", "Wales")
        assert ingest_award_record(award(address=full[0], email=full[1], phone=full[2], website=full[3], region=full[4]), conn)
        assert stored(cur) == full, stored(cur)

        assert ingest_award_record(award(), conn)
        assert stored(cur) == full, f"blank award changed the supplier: {stored(cur)}"

        assert ingest_award_record(award(address="2 Dock Road, Swansea", region="Scotland"), conn)
        assert stored(cur) == ("2 Dock Road, Swansea", *full[1:4], "Scotland"), stored(cur)

        cur.execute("DELETE FROM contract_awards WHERE authority_name = %s", (f"Zz Test Council {RUN}",))
        cur.execute("DELETE FROM suppliers WHERE name = %s", (NAME,))
        assert ingest_award_record(award(), conn)
        assert stored(cur)[4] == "UK", f"a new supplier still starts as UK: {stored(cur)}"
        print("ok    test_award_ingest_keeps_contacts")
    finally:
        conn.rollback()
        conn.close()


if __name__ == "__main__":
    main()
