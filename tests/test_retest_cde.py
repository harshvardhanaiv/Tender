"""Client re-test 4 Dec: the company on pipeline cards (D2) and whether a value includes VAT (E1).

Run: python tests/test_retest_cde.py"""
import os
import sys
import time

os.environ.setdefault("ENABLE_SCHEDULERS", "0")
os.environ.setdefault("ENABLE_EMAIL_SCHEDULER", "0")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def test_find_a_tender_value_says_whether_vat_is_in_it():
    from etenders_scraper.sources import find_tender as ft
    assert ft._best_value_vat({"Total value including VAT": "£213,600"}) == ("£213,600", "incl")
    assert ft._best_value_vat({"Total value excluding VAT": "£178,000", "Total value including VAT": "£213,600"}) == ("£178,000", "excl")
    assert ft._best_value_vat({}) == ("", "")


def test_merging_keeps_the_vat_note_with_its_own_figure():
    from tender_app.notice_merge import merge_copies
    live = {"source": "contracts_finder", "resource_id": "a1", "title": "Roof", "estimated_value_eur": "£5,000"}
    saved = {"source": "contracts_finder", "resource_id": "a1", "title": "Roof", "estimated_value_eur": "5000 GBP", "value_vat": "excl"}
    assert "value_vat" not in merge_copies([live, saved])[0], "the saved copy's note is not put on the live figure"
    bare = {"source": "contracts_finder", "resource_id": "a1", "title": "Roof", "estimated_value_eur": ""}
    assert merge_copies([bare, saved])[0]["value_vat"] == "excl", "but it comes with the saved figure"


def test_pipeline_company_can_be_set_on_one_card_or_many():
    import server
    from tender_app.db import get_db_connection
    app = server.create_app()
    app.config["TESTING"] = True
    user = "zz_pipeline_company"
    conn = get_db_connection()
    cur = conn.cursor()
    cur.execute("DELETE FROM pipeline WHERE username=%s", (user,))
    cur.execute("DELETE FROM company_profiles WHERE username=%s", (user,))
    cur.execute("INSERT INTO company_profiles (username, name, profile_text) VALUES (%s, %s, %s)", (user, "Windows Etc Ltd", "windows"))
    for key in ("zz:1", "zz:2", "zz:3"):
        cur.execute("INSERT INTO pipeline (username, tender_key, title, stage, company) VALUES (%s, %s, %s, 'watching', '')", (user, key, key))
    conn.commit()
    try:
        c = app.test_client()
        with c.session_transaction() as s:
            s.update(logged_in=True, username=user, last_activity=time.time(), csrf_token="t")
        h = {"X-CSRF-Token": "t", "X-Requested-With": "XMLHttpRequest"}
        r = c.post("/api/pipeline/company", json={"keys": ["zz:1", "zz:2"], "company": "Windows Etc Ltd"}, headers=h)
        assert r.status_code == 200 and r.get_json()["updated"] == 2, r.get_data(as_text=True)
        assert c.post("/api/pipeline/company", json={"keys": ["zz:3"], "company": "Someone Else Ltd"}, headers=h).status_code == 400, \
            "only the account's own companies"
        assert c.post("/api/pipeline/company", json={"keys": [], "company": ""}, headers=h).status_code == 400
        cur.execute("SELECT tender_key, company FROM pipeline WHERE username=%s ORDER BY tender_key", (user,))
        assert cur.fetchall() == [("zz:1", "Windows Etc Ltd"), ("zz:2", "Windows Etc Ltd"), ("zz:3", "")]
    finally:
        cur.execute("DELETE FROM pipeline WHERE username=%s", (user,))
        cur.execute("DELETE FROM company_profiles WHERE username=%s", (user,))
        conn.commit()
        conn.close()


if __name__ == "__main__":
    failed = 0
    for name, f in list(globals().items()):
        if name.startswith("test_") and callable(f):
            try:
                f()
                print("ok  ", name)
            except Exception as exc:  # noqa: BLE001
                failed += 1
                print("FAIL", name, type(exc).__name__, exc)
    sys.exit(1 if failed else 0)
