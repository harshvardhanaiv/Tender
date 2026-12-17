"""v5 T1: documents can be moved to another company or to Global, one or several at a time, and only your own.
Run: python tests/test_documents_move.py (needs the db container)."""
import os
import sys
import time
from pathlib import Path

os.environ["ENABLE_SCHEDULERS"] = "0"
os.environ["ENABLE_EMAIL_SCHEDULER"] = "0"

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import server  # noqa: E402
from tender_app.db import get_db_connection  # noqa: E402

U = "zz_move_probe@example.test"
OTHER = "zz_move_other@example.test"


def sql(query, args=()):
    conn = get_db_connection()
    cur = conn.cursor()
    cur.execute(query, args)
    rows = cur.fetchall() if cur.description else []
    conn.commit()
    cur.close()
    conn.close()
    return rows


def clean():
    for user in (U, OTHER):
        for table in ("company_profile_documents", "user_documents", "company_profiles", "users"):
            sql(f"DELETE FROM {table} WHERE username = %s", (user,))


def main():
    server.create_app()
    clean()
    try:
        app = server.create_app()
        client = app.test_client()
        with client.session_transaction() as s:
            s["logged_in"] = True
            s["username"] = U
            s["last_activity"] = time.time()
        headers = {"X-CSRF-Token": client.get("/api/me").get_json()["csrf_token"]}

        def post(path, body):
            return client.post(path, headers=headers, json=body)

        a = post("/api/company-profiles", {"name": "Move A", "profile_text": "t"}).get_json()["id"]
        b = post("/api/company-profiles", {"name": "Move B", "profile_text": "t"}).get_json()["id"]
        theirs = sql("INSERT INTO company_profiles (username, name, profile_text) VALUES (%s, 'Theirs', 't') RETURNING id", (OTHER,))[0][0]
        d1 = sql("INSERT INTO company_profile_documents (profile_id, username, filename, file_path, file_size, expiry_date) "
                 "VALUES (%s, %s, 'iso.pdf', '/tmp/iso.pdf', 10, '2027-01-01') RETURNING id", (a, U))[0][0]
        d2 = sql("INSERT INTO company_profile_documents (profile_id, username, filename, file_path, file_size) "
                 "VALUES (%s, %s, 'pl.pdf', '/tmp/pl.pdf', 20) RETURNING id", (a, U))[0][0]
        g1 = sql("INSERT INTO user_documents (username, filename, file_path, file_size) VALUES (%s, 'g.pdf', '/tmp/g.pdf', 5) RETURNING id", (U,))[0][0]

        r = post("/api/user-documents/move", {"items": [{"id": d1, "type": "profile"}, {"id": d2, "type": "profile"}], "to": b})
        assert r.status_code == 200 and len(r.get_json()["moved"]) == 2, r.get_json()
        assert sql("SELECT COUNT(*) FROM company_profile_documents WHERE profile_id = %s", (b,))[0][0] == 2
        print("ok: several documents move to another company")

        r = post("/api/user-documents/move", {"items": [{"id": d1, "type": "profile"}], "to": "global"}).get_json()
        new = r["moved"][0]
        assert new["type"] == "user", r
        got = sql("SELECT filename, expiry_date FROM user_documents WHERE id = %s", (new["id"],))
        assert got == [("iso.pdf", "2027-01-01")], got
        assert not sql("SELECT 1 FROM company_profile_documents WHERE id = %s", (d1,))
        print("ok: a company document moves to Global with its dates")

        r = post("/api/user-documents/move", {"items": [{"id": g1, "type": "user"}], "to": a}).get_json()
        assert r["moved"][0]["type"] == "profile", r
        assert sql("SELECT profile_id FROM company_profile_documents WHERE id = %s", (r["moved"][0]["id"],)) == [(a,)]
        assert not sql("SELECT 1 FROM user_documents WHERE id = %s", (g1,))
        print("ok: a Global document moves to a company")

        assert post("/api/user-documents/move", {"items": [{"id": d2, "type": "profile"}], "to": theirs}).status_code == 404
        assert post("/api/user-documents/move", {"items": [], "to": a}).status_code == 400
        assert post("/api/user-documents/move", {"items": [{"id": d2, "type": "profile"}], "to": "x"}).status_code == 400
        print("ok: another account's company, nothing chosen or no company are refused")
    finally:
        clean()
    print("ALL PASSED")


if __name__ == "__main__":
    main()
