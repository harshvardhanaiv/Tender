"""Database connections are reused after close() (9 Dec: Documents slow straight after sign-in)."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tender_app import db  # noqa: E402


def test_closed_connection_is_reused_and_left_clean():
    db.close_idle_connections()
    c = db.get_db_connection()
    raw = c._conn
    cur = c.cursor()
    try:
        cur.execute("SELECT 1/0")
    except Exception:
        pass
    c.close()
    assert c.closed
    c.close()  # a second close is harmless
    c2 = db.get_db_connection()
    assert c2._conn is raw, "the spare connection should be reused"
    cur = c2.cursor()
    cur.execute("SELECT 2")  # the failed transaction was rolled back before reuse
    assert cur.fetchone()[0] == 2
    c2.close()


def test_pool_can_be_turned_off():
    os.environ["TF_DB_POOL"] = "0"
    try:
        c = db.get_db_connection()
        assert not isinstance(c, db.PooledConnection)
        c.close()
    finally:
        os.environ.pop("TF_DB_POOL", None)


if __name__ == "__main__":
    test_closed_connection_is_reused_and_left_clean()
    test_pool_can_be_turned_off()
    print("ok")
