import unittest

from tender_app.text_fix import repair_text


class RepairTextTest(unittest.TestCase):
    def test_utf8_read_as_cp1252(self):
        self.assertEqual(repair_text("AtkinsRÃ©alis UK Limited"), "AtkinsRéalis UK Limited")
        self.assertEqual(repair_text("Lot 1B - Demolition above Â£50k"), "Lot 1B - Demolition above £50k")
        self.assertEqual(repair_text("YOUNG PEOPLEâ\x80\x99S SERVICE"), "YOUNG PEOPLE’S SERVICE")
        self.assertEqual(repair_text("ALTER TECHNOLOGY TÃ\x9cV NORD SAU"), "ALTER TECHNOLOGY TÜV NORD SAU")

    def test_letter_i_acute_survives_its_soft_hyphen(self):
        # "í" is C3 AD: read as cp1252 it is "Ã" + a soft hyphen, which must not be dropped before the repair
        self.assertEqual(repair_text("CompaÃ±Ã­a EspaÃ±ola"), "Compañía Española")
        self.assertEqual(repair_text("RuairÃ­"), "Ruairí")
        self.assertEqual(repair_text("MarÃ­a BelÃ©n"), "María Belén")
        self.assertEqual(repair_text("Soft­hyphen​"), "Softhyphen")

    def test_damaged_twice(self):
        self.assertEqual(repair_text("(the Ã\x82Â¿MobilesÃ\x82Â¿)"), "(the ¿Mobiles¿)")

    def test_invisible_characters_removed(self):
        self.assertEqual(repair_text("AECOM Limited​"), "AECOM Limited")
        self.assertEqual(repair_text("﻿Inn­Churches"), "InnChurches")
        self.assertEqual(repair_text("AECOM Limitedâ\x80\x8b"), "AECOM Limited")
        self.assertEqual(repair_text("AtkinsRÃ©alis Limited​"), "AtkinsRéalis Limited")
        self.assertEqual(repair_text("Modality LLPâ\x80¯"), "Modality LLP")
        self.assertEqual(repair_text("Programmeâ\x80¯Julyâ\x80¯2026"), "Programme July 2026")
        self.assertEqual(repair_text("No damage here"), "No damage here")

    def test_good_text_unchanged(self):
        for s in ["AtkinsRéalis", "Pöyry Energy", "£50k – 19 Years", "Ãlvaro", "plain ASCII Ltd", "", None, 5]:
            self.assertEqual(repair_text(s), s)

    def test_text_that_does_not_round_trip_is_kept(self):
        s = "PricewaterhouseCoopers Consultores, Auditores y CompaÃ±í"
        self.assertEqual(repair_text(s), s)


class IngestRepairsTextTest(unittest.TestCase):
    """Runs against the database and rolls everything back."""

    def test_garbled_award_is_stored_repaired(self):
        import uuid
        from etenders_scraper.awards import ingest_award_record
        from tender_app.db import get_db_connection
        try:
            conn = get_db_connection()
        except Exception as ex:  # no database here
            self.skipTest(str(ex))
        cur = conn.cursor()
        cur.execute("SELECT to_regclass('supplier_aliases'), to_regclass('suppliers'), to_regclass('contract_awards')")
        if not all(cur.fetchone()):
            self.skipTest("needs the award tables")
        run = uuid.uuid4().hex[:8]
        url = f"https://example.test/{run}"
        try:
            ok = ingest_award_record({
                "supplier_name": f"Zz RÃ©alis {run} Limited​", "authority_name": f"Zz ARETÃ\x89 Trust {run}",
                "tender_title": "Works above Â£50k â\x80\x93 phase 2", "date_signed": "2026-01-15",
                "source_portal": "Sell2Wales", "notice_url": url}, conn)
            self.assertTrue(ok)
            cur.execute("SELECT supplier_name, authority_name, tender_title FROM contract_awards WHERE notice_url = %s", (url,))
            self.assertEqual(cur.fetchone(), (f"Zz Réalis {run} Limited", f"Zz ARETÉ Trust {run}", "Works above £50k – phase 2"))
            cur.execute("SELECT COUNT(*) FROM suppliers WHERE name = %s", (f"Zz Réalis {run} Limited",))
            self.assertEqual(cur.fetchone()[0], 1)
        finally:
            conn.rollback()
            conn.close()


if __name__ == "__main__":
    unittest.main()
