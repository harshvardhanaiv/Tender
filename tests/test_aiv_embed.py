"""The AIV embed address (it carries a token) comes from server config and reaches admins only."""

import os
import re
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ["ENABLE_SCHEDULERS"] = "0"
os.environ["ENABLE_EMAIL_SCHEDULER"] = "0"

from tender_app.aiv import embed_url

ROOT = Path(__file__).resolve().parents[1]
FAKE = "https://aiv.example.invalid/embed/a_u__{user}&a_t__not-a-real-token"
failures = 0


def check(name, ok):
    global failures
    print(("ok   " if ok else "FAIL ") + name)
    failures += 0 if ok else 1


check("unset means not configured", embed_url("a@b.com", {}) == "")
check("a non-https address is refused", embed_url("a@b.com", {"AIV_EMBED_URL": "http://x/{user}"}) == "")
check("the username is filled in and escaped",
      embed_url("a b&c@d.com", {"AIV_EMBED_URL": FAKE})
      == "https://aiv.example.invalid/embed/a_u__a%20b%26c%40d.com&a_t__not-a-real-token")

# nothing the browser downloads may contain a token (a JWT starts with a base64 '{"')
jwt = re.compile(r"eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}")
leaks = [p.name for p in (ROOT / "web").rglob("*") if p.suffix in (".js", ".html") and jwt.search(p.read_text(encoding="utf-8", errors="ignore"))]
check("no access token in any web file " + str(leaks), not leaks)

import server
from tender_app.blueprints import admin_bp

app = server.create_app()
client = app.test_client()
os.environ["AIV_EMBED_URL"] = FAKE


def sign_in(email):
    with client.session_transaction() as s:
        s["logged_in"] = True
        s["username"] = email
        s["email"] = email
        s["last_activity"] = time.time()


r = client.get("/api/aiv/embed-url")
check("signed out: 401", r.status_code == 401 and "not-a-real-token" not in r.get_data(as_text=True))

sign_in("zz_aiv_member@example.invalid")
r = client.get("/api/aiv/embed-url")
check("a member gets 403 and no address", r.status_code == 403 and "not-a-real-token" not in r.get_data(as_text=True))

admin = "zz_aiv_admin@example.invalid"
admin_bp.ADMIN_EMAILS = set(admin_bp.ADMIN_EMAILS) | {admin}
sign_in(admin)
r = client.get("/api/aiv/embed-url")
body = r.get_json()
check("an admin gets their own address", r.status_code == 200 and body["configured"] and "zz_aiv_admin%40example.invalid" in body["url"])
check("the answer is not cached", "no-store" in (r.headers.get("Cache-Control") or ""))

os.environ.pop("AIV_EMBED_URL")
body = client.get("/api/aiv/embed-url").get_json()
check("not configured is reported, with no address", body == {"ok": True, "configured": False, "url": ""})

print(f"failures: {failures}")
sys.exit(1 if failures else 0)
