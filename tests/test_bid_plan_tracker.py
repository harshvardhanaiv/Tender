"""Run: python tests/test_bid_plan_tracker.py   (the API part needs the dev database and skips itself without one)

Bid plan tracker (10 Dec request): tick boxes and notes on every item, Edit on every section, delegating items or
sections by email with a private link, and an email to the owner when a delegate updates the plan. Also the brand kit
found on another copy of the same company, and distances beyond 150 miles."""
import os
import re
import sys
import time
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from tender_app.joined_files import joined_text  # noqa: E402  (app.js is kept as parts in web/js/app/)
os.environ["ENABLE_EMAIL_SCHEDULER"] = "0"
os.environ["ENABLE_SCHEDULERS"] = "0"
os.environ["EMAIL_DRY_RUN"] = "1"

RUN = uuid.uuid4().hex[:8]
OWNER = f"zz_bpt_{RUN}_owner@test.invalid"
CSRF = "test-csrf-token"
H = {"X-CSRF-Token": CSRF}
PLAN = {"title": "Community Centre EOI", "steps": ["Register on the portal"],
        "requirements": {"mandatory": [{"requirement": "Valid DBS checks"}]}}


def read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


def test_pure_rules():
    from tender_app import bid_plan_share as bp
    st = bp.load_state("not json")
    assert st == {"items": {}, "sections": {}}
    assert bp.apply_item(st, "steps:abc12", {"done": True}, "ann") is None
    assert st["items"]["steps:abc12"]["done"] and st["items"]["steps:abc12"]["by"] == "ann"
    assert bp.apply_item(st, "steps:abc12", {"note": "  booked  "}, "bob") is None
    assert st["items"]["steps:abc12"]["note"] == "booked" and st["items"]["steps:abc12"]["note_by"] == "bob"
    assert bp.apply_item(st, "steps:abc12", {"done": False, "note": ""}, "ann") is None
    assert "steps:abc12" not in st["items"], "an unticked item with no note is dropped"
    for bad in ("", "x", "steps:ABC", "section:steps", "steps:" + "a" * 40, "<script>:x"):
        assert bp.apply_item(st, bad, {"done": True}, "a"), bad
    assert bp.apply_item(st, "steps:abc12", {}, "a") == "Nothing to change."
    assert bp.apply_section(st, "dates", ["  a  ", "", "b" * 900]) is None
    assert st["sections"]["dates"] == ["a", "b" * bp.MAX_LINE]
    assert bp.apply_section(st, "dates", None) is None and "dates" not in st["sections"]
    assert bp.apply_section(st, "Bad Key", ["x"]) and bp.apply_section(st, "dates", "x")
    assert bp.clean_role("EDIT") == "edit" and bp.clean_role("owner") == "contribute"
    assert bp.clean_email("sam@firm.co.uk") and not bp.clean_email("sam") and not bp.clean_email("a@b")
    assert bp.clean_items(["steps:abc", "section:files", "steps:abc", "nope"]) == ["steps:abc", "section:files"]
    subject, html, plain = bp.delegate_email("ann@x.com", "Sam <b>", "Bid <i>", "https://h/plan.html?t=T", "edit", ["Item <1>"], "Please <do>")
    assert "Sam &lt;b&gt;" in html and "Item &lt;1&gt;" in html and "Please &lt;do&gt;" in html and "<i>" not in html
    assert "change the text" in plain and "https://h/plan.html?t=T" in plain and subject.startswith("Your part")


def test_ids_match_between_browser_module_and_server_rules():
    """The browser makes the ids; the server only accepts ids of that shape."""
    import json
    import subprocess
    from tender_app import bid_plan_share as bp
    js = ("const T=require(%r);const p=%s;const s=T.sections(p,{sections:{custom:['Our own','Our own']}});"
          "console.log(JSON.stringify(s.flatMap(x=>x.items.map(i=>i.id))))") % (str(ROOT / "web/bid-plan-tracker.js"), json.dumps(PLAN))
    try:
        out = subprocess.run(["node", "-e", js], capture_output=True, text=True, timeout=30)
    except FileNotFoundError:
        print("SKIP ids (no node)")
        return
    ids = json.loads(out.stdout)
    assert len(ids) == 4 and len(set(ids)) == 4, ids                      # the same line twice keeps two tick boxes
    assert all(bp.valid_item_id(i) for i in ids), ids


def test_page_wiring():
    app = joined_text("app.js")
    html = read("web/index.html")
    assert '<script src="/bid-plan-tracker.js' in html and html.index("bid-plan-tracker.js") < html.index('src="/app.js')
    assert "initBidPlanTracker(" in app and "openBptDelegate" in app and "/api/bid-plan/tracker/delegates" in app
    assert "Rebuild from documents" in app, "a saved plan opens at once and can be rebuilt"
    srv = read("server.py")
    assert '"/plan.html", "/bid-plan-tracker.js"' in srv and '"/api/plan-share/"' in srv
    page = read("web/plan.html")
    assert "noindex" in page and "no-referrer" in page, "the private link is not indexed or leaked in Referer"


def test_brand_kit_reload_and_distance_options():
    app = joined_text("app.js")
    assert "_brandKitSeq" in app and "seq !== _brandKitSeq" in app, "an older brand-kit answer must not win"
    i = app.index("function setBidProfile(id)")
    assert "loadBrandKit()" in app[i:i + 400], "setting the bid's company reads its brand kit"
    html = read("web/index.html")
    sel = html[html.index('id="rmDistanceMiles"'):]
    sel = sel[:sel.index("</select>")]
    miles = [int(m) for m in re.findall(r'value="(\d+)"', sel)]
    assert miles[-1] >= 500 and 200 in miles and miles == sorted(miles), miles
    assert 'id="rngRadiusFilter" min="0" max="500"' in html


def test_brand_kit_from_another_copy_of_the_company():
    from tender_app.brand_kit import _company_key
    assert _company_key("AIVHUB Limited") == _company_key("aivhub ltd") == "aivhub ltd"
    assert _company_key("AIVHUB Ltd") != _company_key("AIVHUB Group Ltd")


def _client(app, user):
    c = app.test_client()
    with c.session_transaction() as s:
        s.update(logged_in=True, username=user, email=user, last_activity=time.time(), csrf_token=CSRF)
    return c


def run_api():
    from server import create_app
    from tender_app.db import get_db_connection
    from tender_app.brand_kit import load_kit, save_kit, sanitize_kit
    app = create_app()
    conn = get_db_connection()
    with conn.cursor() as cur:
        cur.execute("INSERT INTO users (username, password_hash) VALUES (%s, 'x') ON CONFLICT DO NOTHING", (OWNER,))
    conn.commit()
    o = _client(app, OWNER)
    anon = app.test_client()
    key = f"custom:{RUN}"
    try:
        # brand kit saved on one copy of the company is found from the other copy
        with conn.cursor() as cur:
            cur.execute("INSERT INTO company_profiles (username, name, profile_text) VALUES (%s, 'Zed Works Ltd', 'x') RETURNING id", (OWNER,))
            a = cur.fetchone()[0]
            cur.execute("INSERT INTO company_profiles (username, name, profile_text) VALUES (%s, 'Zed Works Limited', 'x') RETURNING id", (OWNER,))
            b = cur.fetchone()[0]
        conn.commit()
        kit, _ = sanitize_kit({"color": "AA3300", "font": "Arial", "footer_text": "Zed footer", "logo_b64": ""})
        save_kit(conn, OWNER, b, kit)
        assert (load_kit(conn, OWNER, a) or {}).get("footer_text") == "Zed footer"
        r = o.get(f"/api/brand-kit?profile_id={a}&logo=1")
        assert r.get_json()["exists"], r.get_json()

        # the plan is kept, ticked, noted and edited
        assert o.post("/api/bid-plan/tracker/item", json={"tender_key": key, "id": "steps:abc"}, headers=H).status_code == 404
        r = o.put("/api/bid-plan/tracker", json={"tender_key": key, "plan": PLAN}, headers=H)
        assert r.status_code == 200, r.get_json()
        r = o.post("/api/bid-plan/tracker/item", json={"tender_key": key, "id": "steps:abc", "done": True}, headers=H)
        assert r.get_json()["state"]["items"]["steps:abc"]["done"]
        assert o.post("/api/bid-plan/tracker/item", json={"tender_key": key, "id": "steps:abc", "done": True}).status_code == 403, "CSRF"
        r = o.post("/api/bid-plan/tracker/section", json={"tender_key": key, "key": "custom", "lines": ["Book the DBS checks"]}, headers=H)
        assert r.get_json()["state"]["sections"]["custom"] == ["Book the DBS checks"]

        # delegate by email: one private link, the invitation is (dry-run) sent
        assert o.post("/api/bid-plan/tracker/delegates", json={"tender_key": key, "email": "nope"}, headers=H).status_code == 400
        r = o.post("/api/bid-plan/tracker/delegates", json={"tender_key": key, "email": "sam@firm.example", "name": "Sam",
                   "items": ["section:mandatory"], "labels": ["Mandatory requirements"], "role": "contribute"}, headers=H)
        d = r.get_json()
        assert r.status_code == 200 and d["emailed"] and "/plan.html?t=" in d["link"], d
        token = d["token"]
        r2 = o.post("/api/bid-plan/tracker/delegates", json={"tender_key": key, "email": "SAM@firm.example",
                    "items": ["steps:abc"], "labels": ["Register"], "send_email": False}, headers=H)
        assert r2.get_json()["token"] == token, "the same person keeps one link"
        dels = o.get(f"/api/bid-plan/tracker?tender_key={key}").get_json()["delegates"]
        assert len(dels) == 1 and dels[0]["items"] == ["section:mandatory", "steps:abc"], dels

        # the delegate opens the link without signing in, ticks and adds a note; contribute cannot edit sections
        r = anon.get(f"/api/plan-share/{token}")
        assert r.status_code == 200 and r.get_json()["plan"]["title"] == PLAN["title"], r.get_json()
        assert r.get_json()["you"]["role"] == "contribute"
        r = anon.post(f"/api/plan-share/{token}/item", json={"id": "mandatory:xyz", "done": True, "label": "Valid DBS checks"})
        assert r.status_code == 200 and r.get_json()["state"]["items"]["mandatory:xyz"]["by"] == "Sam", r.get_json()
        assert anon.post(f"/api/plan-share/{token}/section", json={"key": "steps", "lines": ["x"]}).status_code == 403
        st = o.get(f"/api/bid-plan/tracker?tender_key={key}").get_json()["state"]
        assert st["items"]["mandatory:xyz"]["done"], "the owner sees the delegate's tick"

        # edit role may rewrite a section
        assert o.patch(f"/api/bid-plan/tracker/delegates/{token}", json={"role": "edit"}, headers=H).status_code == 200
        assert anon.post(f"/api/plan-share/{token}/section", json={"key": "steps", "lines": ["Register by Friday"]}).status_code == 200

        # wrong or removed links stop working
        assert anon.get("/api/plan-share/not-a-token").status_code == 404
        assert o.delete(f"/api/bid-plan/tracker/delegates/{token}", headers=H).status_code == 200
        assert anon.get(f"/api/plan-share/{token}").status_code == 404
        assert anon.get(f"/api/bid-plan/tracker?tender_key={key}").status_code == 401
        assert anon.get("/plan.html").status_code == 200, "the delegate page opens without signing in"
    finally:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM bid_plan_delegates WHERE owner = %s", (OWNER,))
            cur.execute("DELETE FROM bid_plan_tracker WHERE owner = %s", (OWNER,))
            cur.execute("DELETE FROM brand_kits WHERE username = %s", (OWNER,))
            cur.execute("DELETE FROM company_profiles WHERE username = %s", (OWNER,))
            cur.execute("DELETE FROM users WHERE username = %s", (OWNER,))
        conn.commit()
        conn.close()


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            print("PASS", name)
    try:
        run_api()
        print("PASS api")
    except Exception as exc:  # noqa: BLE001
        if exc.__class__.__name__ in ("OperationalError", "RuntimeError") and "connect" in str(exc).lower():
            print("SKIP api (no database)")
        else:
            raise
    print("failures: 0")
