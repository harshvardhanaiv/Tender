"""Run: python tests/test_buyer_types_self_correct.py   (needs the dev database; works on a temporary table only)

N4 (29 Dec 2026): a buyer type is stored at import, so awards kept the old type after the rule was fixed. Every rebuild of
the totals now corrects them, and refuses when a rule change would rewrite an unusually large share of the awards."""
import inspect
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
from tender_app import stats  # noqa: E402
from tender_app.db import get_db_connection  # noqa: E402

LG, OTHER, POLICE = "Local Government / Council", "Other Public Bodies", "Police & Emergency Services"


def _conn(rows):
    """A connection whose contract_awards is a temporary table (pg_temp is searched first), so real awards are never touched."""
    conn = get_db_connection()
    cur = conn.cursor()
    cur.execute("CREATE TEMP TABLE contract_awards (id SERIAL, authority_name TEXT, buyer_type TEXT)")
    cur.executemany("INSERT INTO pg_temp.contract_awards (authority_name, buyer_type) VALUES (%s, %s)", rows)
    conn.commit()
    return conn, cur


def _drop(conn, cur):
    cur.execute("DROP TABLE pg_temp.contract_awards")
    conn.commit()
    conn.close()


def test_wrong_and_missing_types_are_corrected():
    conn, cur = _conn([("Nursing and Midwifery Council", LG), ("Metropolitan Police Service", LG), ("City of Lincoln", OTHER), ("Kent County Council", None),
                       ("Kent County Council", LG), ("", LG), (None, None)])
    try:
        assert stats.sync_buyer_types(conn) == 4
        cur.execute("SELECT authority_name, buyer_type FROM contract_awards ORDER BY id")
        assert [r[1] for r in cur.fetchall()] == [OTHER, POLICE, LG, LG, LG, LG, None]
        assert stats.sync_buyer_types(conn) == 0, "a second run has nothing to do"
    finally:
        _drop(conn, cur)


def test_a_rule_that_would_rewrite_everything_is_refused():
    conn, cur = _conn([("Kent County Council", LG)] * 1500)
    real = stats.classify_buyer_type
    try:
        stats.classify_buyer_type = lambda name: OTHER
        assert stats.sync_buyer_types(conn) == 0
        cur.execute("SELECT DISTINCT buyer_type FROM contract_awards")
        assert cur.fetchall() == [(LG,)]
    finally:
        stats.classify_buyer_type = real
        _drop(conn, cur)


def test_every_rebuild_checks_the_types_first():
    src = inspect.getsource(stats.refresh_all)
    assert -1 < src.find("sync_buyer_types(conn)") < src.find("refresh_award_values(conn)")


if __name__ == "__main__":
    test_wrong_and_missing_types_are_corrected()
    test_a_rule_that_would_rewrite_everything_is_refused()
    test_every_rebuild_checks_the_types_first()
    print("test_buyer_types_self_correct: all passed")
