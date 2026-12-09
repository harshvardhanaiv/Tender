"""M3 (9 Dec): the bidding company is found by id or name, never replaced by the account's default company."""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tender_app import bid_company  # noqa: E402
from tender_app.db import get_db_connection  # noqa: E402

USER = "zz_bid_company"


def _setup():
    conn = get_db_connection()
    cur = conn.cursor()
    cur.execute("DELETE FROM company_profiles WHERE username = %s", (USER,))
    ids = {}
    for name, default, contact in (("Solitaire Group Limited", True, "Caroline Corrigan"), ("AIVHUB LTD", False, "Asha Patel")):
        cur.execute("INSERT INTO company_profiles (username, name, profile_text, is_default, meta_json) VALUES (%s, %s, %s, %s, %s) RETURNING id",
                    (USER, name, "", default, json.dumps({"contact_name": contact})))
        ids[name] = cur.fetchone()[0]
    conn.commit()
    cur.close()
    conn.close()
    return ids


def _cleanup():
    conn = get_db_connection()
    cur = conn.cursor()
    cur.execute("DELETE FROM company_profiles WHERE username = %s", (USER,))
    conn.commit()
    cur.close()
    conn.close()


def test_resolve_by_id_name_and_never_the_default():
    ids = _setup()
    try:
        hit = bid_company.resolve(get_db_connection, USER, ids["AIVHUB LTD"], "Solitaire Group Limited")
        assert hit["name"] == "AIVHUB LTD", "the id wins over a stale name"
        assert bid_company.resolve(get_db_connection, USER, None, "aivhub limited")["id"] == ids["AIVHUB LTD"]
        assert bid_company.resolve(get_db_connection, USER, None, "Windows Etc") is None, "no match must not fall back to the default"
        assert bid_company.resolve(get_db_connection, USER, None, "") is None
        assert "used=" in bid_company.log("test", USER, ids["AIVHUB LTD"], "AIVHUB LTD", hit)
    finally:
        _cleanup()


def test_name_key():
    assert bid_company.name_key("Windows Etc. Ltd") == bid_company.name_key("windows etc limited")
    assert bid_company.name_key("AIVHUB LTD") != bid_company.name_key("Solitaire Group Limited")


if __name__ == "__main__":
    test_resolve_by_id_name_and_never_the_default()
    test_name_key()
    print("ok")
