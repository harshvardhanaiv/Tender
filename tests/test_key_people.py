"""Run: python tests/test_key_people.py   (the API part needs the dev database and skips itself without one)

10 Dec request: key people with CVs, qualifications and licences per company, used in bids ("technical manager,
certified electrical engineers, ground worker with specific licence or certificate")."""
import io
import json
import os
import subprocess
import sys
import time
import uuid
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.environ["ENABLE_EMAIL_SCHEDULER"] = "0"
os.environ["ENABLE_SCHEDULERS"] = "0"
os.environ["EMAIL_DRY_RUN"] = "1"

from tender_app import key_people as kp  # noqa: E402

RUN = uuid.uuid4().hex[:8]
USER = f"zz_kp_{RUN}@test.invalid"
OTHER = f"zz_kp2_{RUN}@test.invalid"
CSRF = "test-csrf-token"
H = {"X-CSRF-Token": CSRF}
TODAY = date(2026, 12, 10)

PEOPLE = [
    {"name": "Sam Hughes", "role": "Technical Manager", "years_experience": 15, "summary": "Leads window replacement programmes.",
     "qualifications": [{"name": "SMSTS", "expires": "2028-01-31"}]},
    {"name": "Priya Shah", "role": "Electrical Engineer", "qualifications": [
        {"name": "18th Edition BS 7671", "expires": "2027-06-30"}, {"name": "NICEIC Approved Contractor", "expires": "2026-11-30"}]},
    {"name": "Dan Cole", "role": "Groundworker", "qualifications": [{"name": "NPORS 360 Excavator licence", "expires": "2027-01-15"}]},
]


def test_clean_and_dates():
    f = kp.clean({"name": "  Sam  Hughes ", "years_experience": "15", "qualifications": [
        {"name": "CSCS Gold", "expires": "31/03/2027"}, {"name": "IPAF", "expires": "03/2027"}, {"name": ""}, "First Aid"]})
    assert f["name"] == "Sam Hughes" and f["years_experience"] == 15
    assert [q["expires"] for q in f["qualifications"]] == ["2027-03-31", "2027-03-31", ""]
    try:
        kp.clean({"name": " "})
        raise AssertionError("a name is required")
    except ValueError:
        pass
    assert kp.clean({"name": "X", "years_experience": "abc"})["years_experience"] is None


def test_status_and_block():
    assert kp.status("2026-11-30", TODAY) == "expired"
    assert kp.status("2027-01-15", TODAY) == "expiring"
    assert kp.status("2028-01-31", TODAY) == "valid" and kp.status("", TODAY) == ""
    b = kp.block(PEOPLE, TODAY)
    assert "Sam Hughes, Technical Manager, 15 years' experience" in b
    assert "NICEIC Approved Contractor (EXPIRED 2026-11-30)" in b and "(EXPIRING 2027-01-15)" in b
    assert "[NEEDS INPUT: name and CV of the <role>]" in b
    assert kp.block([], TODAY) == ""


def test_roles_are_matched_and_gaps_flagged():
    reqs = kp.role_requirements([
        "A named Technical Manager with SMSTS",
        {"requirement": "Electrical work by an engineer holding 18th Edition BS 7671"},
        "Groundworks operatives must hold a valid NPORS excavator licence",
        "A qualified asbestos surveyor",
        "Public liability insurance of £10m",          # not about people
        "NICEIC registration",
    ])
    assert "Public liability insurance of £10m" not in reqs and len(reqs) == 5, reqs
    m = kp.match(reqs, PEOPLE, TODAY)
    who = {f["requirement"]: f["person"] for f in m["filled"]}
    assert who["A named Technical Manager with SMSTS"] == "Sam Hughes"
    assert who["Electrical work by an engineer holding 18th Edition BS 7671"] == "Priya Shah"
    assert who["Groundworks operatives must hold a valid NPORS excavator licence"] == "Dan Cole"
    assert "A qualified asbestos surveyor" in m["missing"]
    assert "NICEIC registration" in m["missing"], "an expired card does not fill a requirement"
    assert {(e["person"], e["status"]) for e in m["expired"]} == {("Priya Shah", "expired"), ("Dan Cole", "expiring")}
    issues = kp.qa_issues(m)
    assert any(i["severity"] == "P1" and "NICEIC" in i["detail"] for i in issues)
    assert any("asbestos surveyor" in i["detail"] and "Key people" in i["detail"] for i in issues)


def test_other_companys_key_people_are_caught():
    from tender_app import company_guard as g
    rows = [(1, "Windows Etc Ltd", "{}", "Windows installer.\n" + kp.guard_text([{"name": "Tom Price", "role": "Director"}])),
            (2, "Solitaire Group Limited", "{}", kp.guard_text(PEOPLE))]
    f = g.others(rows, 1)
    assert {"Sam Hughes", "Priya Shah", "Dan Cole"} <= set(f["people"]) and "Tom Price" not in f["people"]


def test_page_wiring():
    html = (ROOT / "web/index.html").read_text(encoding="utf-8")
    assert 'id="cpKeyPeopleCard"' in html and "/key-people.js" in html
    stub = html.index("<!-- Stubs for other variables")
    assert html.index('id="cpKeyPeopleCard"') < stub and html.index('id="cpBrandKitCard"') < stub, \
        "both cards sit in the visible form, not in the hidden stubs"
    js = (ROOT / "web/key-people.js").read_text(encoding="utf-8")
    out = subprocess.run(["node", "-e", "global.window={};global.document={addEventListener(){}};" + js +
                          ";const m=window.TFKeyPeople._merge({role:'',summary:'x',qualifications:[{name:'SMSTS'}]},"
                          "{role:'Site Manager',summary:'y',qualifications:[{name:'smsts'},{name:'CSCS Black'}]});"
                          "console.log(JSON.stringify(m))"], capture_output=True, text=True, timeout=30)
    m = json.loads(out.stdout.strip())
    assert m["role"] == "Site Manager" and m["summary"] == "x", "the CV fills empty fields only"
    assert [q["name"] for q in m["qualifications"]] == ["SMSTS", "CSCS Black"]


def _client(app, user):
    c = app.test_client()
    with c.session_transaction() as s:
        s.update(logged_in=True, username=user, email=user, last_activity=time.time(), csrf_token=CSRF)
    return c


def run_api():
    from server import create_app
    from tender_app.db import get_db_connection
    from tender_app.blueprints.people_bp import people_for
    app = create_app()
    conn = get_db_connection()
    with conn.cursor() as cur:
        for u in (USER, OTHER):
            cur.execute("INSERT INTO users (username, password_hash) VALUES (%s, 'x') ON CONFLICT DO NOTHING", (u,))
        cur.execute("INSERT INTO company_profiles (username, name, profile_text) VALUES (%s, 'Windows Etc Ltd', '') RETURNING id", (USER,))
        pid = cur.fetchone()[0]
    conn.commit()
    c, o = _client(app, USER), _client(app, OTHER)
    try:
        assert app.test_client().get(f"/api/company-profiles/{pid}/people").status_code == 401
        assert c.post(f"/api/company-profiles/{pid}/people", json={"name": "Sam"}).status_code == 403, "CSRF is required"
        r = c.post(f"/api/company-profiles/{pid}/people", headers=H, json={"name": "", "role": "x"})
        assert r.status_code == 400
        soon = (date.today() + timedelta(days=20)).isoformat()
        r = c.post(f"/api/company-profiles/{pid}/people", headers=H, json={
            "name": "Sam Hughes", "role": "Technical Manager", "years_experience": 15,
            "qualifications": [{"name": "SMSTS", "expires": soon}]})
        assert r.status_code == 201, r.get_json()
        person = r.get_json()["person"]
        lst = c.get(f"/api/company-profiles/{pid}/people").get_json()["people"]
        assert lst[0]["qualifications"][0]["status"] == "expiring"
        # another user can neither see nor change the company's people
        assert o.get(f"/api/company-profiles/{pid}/people").status_code == 404
        assert o.put(f"/api/people/{person['id']}", headers=H, json={"name": "X"}).status_code == 404
        assert o.post(f"/api/company-profiles/{pid}/people", headers=H, json={"name": "X"}).status_code == 404
        # CV: saved, read and downloadable (no AI read in the test)
        cv = b"Sam Hughes - Technical Manager. SMSTS. 15 years delivering window replacement programmes for councils."
        r = c.post(f"/api/people/{person['id']}/cv?read=0", headers=H, data={"file": (io.BytesIO(cv), "sam_cv.txt")},
                   content_type="multipart/form-data")
        d = r.get_json()
        assert r.status_code == 200 and d["cv_read"] and d["person"]["has_cv"], d
        assert c.get(f"/api/people/{person['id']}/cv").data == cv
        assert o.get(f"/api/people/{person['id']}/cv").status_code == 404
        r = c.post(f"/api/people/{person['id']}/cv", headers=H, data={"file": (io.BytesIO(b"x"), "cv.exe")},
                   content_type="multipart/form-data")
        assert r.status_code == 400
        # the bid writer gets them, with the CV text
        got = people_for(get_db_connection, USER, pid)
        assert got[0]["name"] == "Sam Hughes" and "window replacement" in got[0]["cv_text"]
        assert people_for(get_db_connection, OTHER, pid) == []
        r = c.put(f"/api/people/{person['id']}", headers=H, json={"name": "Sam Hughes", "role": "Contracts Manager"})
        assert r.get_json()["person"]["role"] == "Contracts Manager"
        assert c.delete(f"/api/people/{person['id']}/cv", headers=H).get_json()["person"]["has_cv"] is False
        assert c.delete(f"/api/people/{person['id']}", headers=H).status_code == 200
        assert c.get(f"/api/company-profiles/{pid}/people").get_json()["people"] == []
        # deleting the company removes its people
        c.post(f"/api/company-profiles/{pid}/people", headers=H, json={"name": "Dan Cole"})
        assert c.delete(f"/api/company-profiles/{pid}", headers=H).status_code == 200
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) FROM company_people WHERE profile_id = %s", (pid,))
            assert cur.fetchone()[0] == 0
    finally:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM company_people WHERE username IN (%s, %s)", (USER, OTHER))
            cur.execute("DELETE FROM company_profiles WHERE username IN (%s, %s)", (USER, OTHER))
            cur.execute("DELETE FROM users WHERE username IN (%s, %s)", (USER, OTHER))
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
