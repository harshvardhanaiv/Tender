"""AIV support widget: /api/support/context tells the widget who is signed in (email, name, company, tenant) and
where it lives; signed-out visitors get 401 and load nothing. The signed-in pages load web/support-widget.js.
Run: python tests/test_support_widget.py (needs the database)."""
import os
import sys
import time
from pathlib import Path

os.environ.setdefault("ENABLE_SCHEDULERS", "0")
os.environ.setdefault("ENABLE_EMAIL_SCHEDULER", "0")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import server  # noqa: E402
from tender_app import config  # noqa: E402
from tender_app.db import get_db_connection  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
U = "zz_support_widget@example.test"


def sql(query, args=()):
    conn = get_db_connection()
    cur = conn.cursor()
    cur.execute(query, args)
    conn.commit()
    cur.close()
    conn.close()


def client(logged_in=True):
    c = server.create_app().test_client()
    if logged_in:
        with c.session_transaction() as s:
            s["logged_in"] = True
            s["username"] = U
            s["email"] = U
            s["last_activity"] = time.time()
    return c


def test_signed_out_gets_401():
    assert client(False).get("/api/support/context").status_code == 401


def test_signed_in_gets_email_name_company_tenant():
    sql("DELETE FROM company_profiles WHERE username = %s", (U,))
    sql("INSERT INTO company_profiles (username, name, profile_text, is_default) VALUES (%s, %s, '', TRUE)", (U, "Support Test Ltd"))
    try:
        r = client().get("/api/support/context")
        assert r.status_code == 200, r.data
        d = r.get_json()
        assert d["enabled"] is True
        assert d["host"] == config.SUPPORT_WIDGET_HOST
        assert d["email"] == U
        assert d["name"]  # display name, else made from the email
        assert d["company"] == "Support Test Ltd"
        assert d["tenant"] == config.SUPPORT_WIDGET_TENANT
    finally:
        sql("DELETE FROM company_profiles WHERE username = %s", (U,))


def test_turned_off_when_host_is_empty():
    old = config.SUPPORT_WIDGET_HOST
    config.SUPPORT_WIDGET_HOST = ""
    try:
        d = client().get("/api/support/context").get_json()
        assert d["enabled"] is False and "email" not in d
    finally:
        config.SUPPORT_WIDGET_HOST = old


def test_top_bar_has_a_support_button():
    html = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
    assert 'id="btnSupport"' in html
    # hidden until /api/support/context says support is on
    assert 'aria-label="Support" hidden' in html


def test_signed_in_pages_load_the_widget():
    for page in ("index.html", "buyer-workspace.html", "pricing.html", "plan.html"):
        assert "/support-widget.js" in (ROOT / "web" / page).read_text(encoding="utf-8"), page
    for page in ("login.html", "home.html"):
        assert "/support-widget.js" not in (ROOT / "web" / page).read_text(encoding="utf-8"), page


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            print("ok", name)
