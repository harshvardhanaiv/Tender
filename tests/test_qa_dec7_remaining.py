"""QA report of 7 December, the items after the first four: uploads, long names, email addresses,
request bodies, other accounts' items, dropped connections and Scottish notice parsing.
Run: python tests/test_qa_dec7_remaining.py (needs the db container)."""
import io
import os
import sys
import time
import urllib.error
from pathlib import Path

os.environ["ENABLE_SCHEDULERS"] = "0"
os.environ["ENABLE_EMAIL_SCHEDULER"] = "0"

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import server  # noqa: E402
from etenders_scraper.sources import bravo_search  # noqa: E402
from tender_app.db import get_db_connection  # noqa: E402
from tender_app.plain_errors import is_connection_error, plain_error  # noqa: E402

U = "zz_qa_probe@example.test"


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
    for table in ("company_profile_documents", "company_profiles", "users"):
        sql(f"DELETE FROM {table} WHERE username = %s", (U,))


def dropped_line():
    assert is_connection_error(BrokenPipeError(32, "Broken pipe"))
    assert not is_connection_error(urllib.error.HTTPError("u", 500, "x", {}, None))
    for err in (BrokenPipeError(32, "Broken pipe"), RuntimeError("[Errno 32] Broken pipe")):
        assert "Errno" not in plain_error(err), plain_error(err)
    assert plain_error(ValueError("Add a company profile first")) == "Add a company profile first"

    calls = []

    def flaky(*_):
        calls.append(1)
        if len(calls) == 1:
            raise BrokenPipeError(32, "Broken pipe")
        return "ok"

    real, server._call_deepseek = server._call_deepseek, flaky
    try:
        app = server.create_app()
        with app.test_request_context():
            assert server.call_chat_api("", "hi", provider="deepseek", api_key="k") == "ok"
        assert len(calls) == 2
    finally:
        server._call_deepseek = real
    print("ok: a dropped connection is retried once and reads plainly")


def scottish_notice():
    page = ("<html><body><h1>Roof works</h1><div>Abstract:</div><div>Replace the roof of a school.</div>"
            "<div>CPV: 45261900, 45261900, 45000000.</div><div>Print or Save this Notice</div>"
            "<div>45261900 -</div><div>Roof repair and maintenance work</div></body></html>")

    class Reply:
        text = page

        def raise_for_status(self):
            pass

    real, bravo_search.requests.get = bravo_search.requests.get, lambda *a, **k: Reply()
    try:
        found = bravo_search.fetch_bravo_details("pcs", "X1")
    finally:
        bravo_search.requests.get = real
    assert found["description"] == "Replace the roof of a school.", found["description"]
    assert found["cpv_codes"] == "45261900 - Roof repair and maintenance work, 45000000", found["cpv_codes"]
    print("ok: Scottish notice has its description and each CPV code once")


def endpoints():
    client = server.create_app().test_client()
    with client.session_transaction() as s:
        s["logged_in"] = True
        s["username"] = U
        s["last_activity"] = time.time()
    headers = {"X-CSRF-Token": client.get("/api/me").get_json()["csrf_token"]}

    def post(path, **kw):
        return client.post(path, headers=headers, **kw)

    long_name = post("/api/company-profiles", json={"name": "N" * 101, "profile_text": "t"})
    assert long_name.status_code == 400 and "100" in long_name.get_json()["error"], long_name.get_json()
    made = post("/api/company-profiles", json={"name": "N" * 100, "profile_text": "t"}).get_json()
    pid = made["id"]
    print("ok: profile name limit")

    for name, data, expected in (("virus.exe", b"MZ", 400), ("empty.pdf", b"", 400), ("noext", b"x", 400)):
        for path in (f"/api/company-profiles/{pid}/documents", "/api/user-documents"):
            got = post(path, data={"file": (io.BytesIO(data), name)}, content_type="multipart/form-data")
            assert got.status_code == expected, (path, name, got.status_code, got.get_json())
    print("ok: programs and empty files are refused")

    bad = post("/api/email-settings/recipients/add", json={"email": "<script>@x.co"})
    assert bad.status_code == 400, bad.get_json()
    print("ok: a made-up address is refused")

    for path in ("/api/company-profiles", "/api/pipeline", "/api/saved-searches", "/api/proposals/save"):
        got = post(path, json=[1, 2])
        assert got.status_code == 400, (path, got.status_code)
    print("ok: a list as the body is a 400")

    for path in ("/api/analyses/999999999", "/api/saved-searches/999999999",
                 "/api/tender-clarifications/999999999", "/api/company-profiles/999999999",
                 "/api/answer-bank/999999999"):
        got = client.delete(path, headers=headers)
        assert got.status_code == 404, (path, got.status_code)
    assert sql("SELECT COUNT(*) FROM company_profiles WHERE username = %s", (U,))[0][0] == 1
    got = client.put("/api/answer-bank/999999999", headers=headers, json={"question": "q", "answer": "a"})
    assert got.status_code == 404, got.status_code
    print("ok: deleting what is not yours is not found")


def stripe_product_name():
    """Checkout shows the product's name: it is set to the plan name the app uses (QA #19)."""
    from tender_app import billing

    class Fake:
        renamed = []
        names = {"prod_T": "TenderFlow Professional"}

        class Price:
            @staticmethod
            def retrieve(pid):
                return {"product": "prod_T"}

        class Product:
            @staticmethod
            def retrieve(pid):
                return {"name": Fake.names[pid]}

            @staticmethod
            def modify(pid, name):
                Fake.renamed.append((pid, name))
                Fake.names[pid] = name

    billing._NAMED_PRICES.clear()
    billing._sync_product_name(Fake, "price_T", "Teams")
    billing._sync_product_name(Fake, "price_T", "Teams")  # once per price: no second Stripe call
    assert Fake.renamed == [("prod_T", "TenderFlow Teams")], Fake.renamed

    class Down(Fake):
        class Price:
            @staticmethod
            def retrieve(pid):
                raise RuntimeError("Stripe is down")

    billing._sync_product_name(Down, "price_X", "Solo")  # never stops a checkout
    print("ok: the Stripe product carries the plan name")


def main():
    clean()
    try:
        dropped_line()
        scottish_notice()
        endpoints()
        stripe_product_name()
    finally:
        clean()
    print("ALL PASSED")


if __name__ == "__main__":
    main()
