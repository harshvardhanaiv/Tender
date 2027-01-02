"""Run: python tests/test_team_suppliers.py   (the API part needs the dev database and skips itself without one)

Team › Suppliers (supplier contacts plan, phase 1): the team's shared supplier list with contacts, who may see and change
it (suppliers.view / .edit / .manage), duplicates, the team boundary, CSV import and export, adding from Supplier
intelligence, and the new permissions reaching teams that already had roles exactly once. Phase 2 (run_contact_api):
emails from a member's own mailbox through a fake mail server, do-not-contact and Blocked never emailed, the daily limit,
the call/note log, follow-up tasks and the timeline."""
import json
import os
import sys
import time
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.environ.update(ENABLE_EMAIL_SCHEDULER="0", ENABLE_SCHEDULERS="0", EMAIL_DRY_RUN="1", TEAM_ROLES="1")

from tender_app import team_perms as tp  # noqa: E402
from tender_app import team_suppliers as ts  # noqa: E402

RUN = uuid.uuid4().hex[:8]
OWNER = f"zz_ts_{RUN}_owner@test.invalid"
MEMBER = f"zz_ts_{RUN}_member@test.invalid"
VIEWER = f"zz_ts_{RUN}_viewer@test.invalid"
OUTSIDER = f"zz_ts_{RUN}_out@test.invalid"
CSRF = "test-csrf-token"
H = {"X-CSRF-Token": CSRF}


def test_cleaning():
    assert ts.clean_company_number("1234567") == "01234567"
    assert ts.clean_company_number("sc 123456") == "SC123456"
    assert ts.clean_company_number("12-34-56-78") == "12345678"
    assert ts.clean_company_number("ABC") == "" and ts.clean_company_number("123456789") == ""
    assert ts.clean_email(" Sam@Example.CO.UK ") == "sam@example.co.uk"
    assert ts.clean_email("mailto:info@kml.co.uk") == "info@kml.co.uk"
    assert ts.clean_email("not an email") == "" and ts.clean_email("a@b") == "" and ts.clean_email("a..b@x.com") == ""
    assert ts.clean_phone("01702 000000") == "01702 000000"
    assert ts.clean_phone("tel:+44 7700 900000") == "+44 7700 900000"
    assert ts.clean_phone("123") == "" and ts.clean_phone("12+34567890") == ""
    assert ts.clean_url("example.co.uk") == "https://example.co.uk"
    assert ts.clean_url("javascript:alert(1)") == ""
    assert ts.clean_url("linkedin.com/in/sam", "linkedin.com") == "https://linkedin.com/in/sam"
    assert ts.clean_url("https://uk.linkedin.com/in/sam", "linkedin.com") == "https://uk.linkedin.com/in/sam"
    assert ts.clean_url("https://evil-linkedin.com/in/sam", "linkedin.com") == ""
    assert ts.clean_list("Scaffolding; access, scaffolding|Roofing") == ["Scaffolding", "access", "Roofing"]
    assert len(ts.clean_list([str(i) for i in range(40)])) == ts.MAX_LIST
    assert ts.clean_status("Preferred") == "preferred" and ts.clean_status("vip") == "new"
    assert ts.clean_rating("4") == 4 and ts.clean_rating(0) is None and ts.clean_rating("9") is None and ts.clean_rating("") is None
    assert ts.name_key("KML Scaffolding Ltd.") == ts.name_key("kml scaffolding limited") == "kml scaffolding"
    s, p = ts.clean_supplier({"name": "  ", "company_number": "xx", "website": "not a site"})
    assert len(p) == 3, p
    s, p = ts.clean_supplier({"status": "approved"}, partial=True)
    assert s == {"status": "approved"} and not p
    c, p = ts.clean_contact({"name": "", "email": ""})
    assert p and "name, an email" in p[0]
    c, p = ts.clean_contact({"email": "bad", "linkedin": "https://facebook.com/x"})
    assert len(p) == 3 and "email" in p[0] and "LinkedIn" in p[1], p


def test_csv():
    text = "\ufeffCompany Name;Email;Phone;Trades;Rating\nKML Scaffolding Ltd;info@kml.co.uk;01702 000000;Scaffolding, Access;5\n;x@y.com;;;\nBad Co;bad;;;\n"
    rows, problems = ts.parse_csv(text)
    assert not problems and len(rows) == 3, (rows, problems)
    r = rows[0]
    assert r["supplier"]["name"] == "KML Scaffolding Ltd" and r["supplier"]["trades"] == ["Scaffolding", "Access"] and r["supplier"]["rating"] == 5
    assert r["contact"]["email"] == "info@kml.co.uk" and r["contact"]["source"] == "import" and not r["problems"]
    assert rows[1]["problems"] == ["Give the supplier a name."]
    assert rows[2]["problems"] and "email" in rows[2]["problems"][0]
    assert ts.parse_csv("email,phone\na@b.com,1\n")[1][0].startswith("No supplier name column")
    assert ts.parse_csv("")[1] == ["The file is empty."]
    assert ts.parse_csv("name\n")[1] == ["The file has headings but no suppliers."]
    out = ts.to_csv([{"name": "=HYPERLINK(\"x\")", "trades": ["A", "B"], "profiles": [{"name": "KML"}],
                      "contacts": [{"email": "a@b.com", "do_not_contact": True}, {"name": "-Sam"}]}])
    lines = out.strip().splitlines()
    assert lines[0].startswith("name,company_number") and len(lines) == 3
    assert "'=HYPERLINK" in lines[1] and "A; B" in lines[1] and lines[1].endswith(",yes")
    assert "'-Sam" in lines[2]


def test_permissions():
    assert {"suppliers.view", "suppliers.edit", "suppliers.manage"} <= set(tp.KEYS)
    assert not (ts and tp.TEAM_SUPPLIERS & tp.OWN_WORK), "supplier list rights are not own-account rights"
    sysr = {k: p for k, _n, _d, p in tp.SYSTEM_ROLES}
    assert tp.TEAM_SUPPLIERS <= sysr["owner"] and tp.TEAM_SUPPLIERS <= sysr["admin"]
    assert {"suppliers.view", "suppliers.edit", "suppliers.contact"} <= sysr["member"] and "suppliers.manage" not in sysr["member"]
    assert "suppliers.view" in sysr["viewer"] and not ({"suppliers.edit", "suppliers.manage", "suppliers.contact"} & sysr["viewer"])
    assert set(tp.MSG) == set(tp.KEYS)
    for perm, source in tp.ADDED_LATER:
        assert perm in tp.KEYS and source in tp.KEYS
    assert tp.perm_for("GET", "/api/team/suppliers") is None


def test_suggest():
    meta = {"org_name": "Windows Etc Ltd", "address": "Unit 4, Severalls Park, Colchester CO4 9RA", "sectors": "Windows and doors, Housing"}
    text = ("Windows Etc Ltd is an Essex-based installer of PVCu replacement windows and composite doors for social housing "
            "landlords. Around 45 staff. Typical contracts: planned window and door replacement programmes.")
    w = ts.suggest_words(text, meta)
    assert w[:3] == ["windows", "doors", "housing"], w
    for bad in ("essex", "colchester", "staff", "around", "based", "typical", "etc"):
        assert bad not in w, (bad, w)
    # the company's name is not a word of its work unless the description uses it
    w = ts.suggest_words("AIVHUB LTD builds data analytics software. AIVHUB's platform shows data.", {"org_name": "AIVHUB LTD"})
    assert "aivhub" not in w and w[0] == "data", w
    assert ts.suggest_words("", {}) == []
    assert ts.clean_words("Roofing, scaffolding;; ab, ROOFING, <b>flat roofs</b>") == ["roofing", "scaffolding", "bflat roofsb"]
    assert ts.clean_words(["a" * 40]) == ["a" * 30]
    assert ts.word_pattern("windows") == "%window%" and ts.word_pattern("flat roof") == "%flat roof%"
    assert ts.profile_region({"nuts": "UKJ11"}) == "South East" and ts.profile_region({"county": "East of England"}) == "East of England"
    assert ts.profile_region({}) == ""
    assert ts._house_number("CF265401") == "" and ts._house_number("1371473") == "01371473" and ts._house_number("SC123456") == "SC123456"
    assert ts.same_region("London", "UKI - London") and ts.same_region("South East", "South East") and not ts.same_region("", "UK")
    # a specialist with fewer awards beats a large firm whose matching awards are a small part of its work
    rows = [{"name": "Big Co", "awards": 200, "strong": 40, "total_awards": 4000, "matched": ["a", "b"], "region": "UK"},
            {"name": "Small Co", "awards": 30, "strong": 25, "total_awards": 35, "matched": ["a", "b"], "region": "UK"},
            {"name": "One word", "awards": 90, "strong": 0, "total_awards": 100, "matched": ["a"], "region": "UK"}]
    assert [r["name"] for r in ts.rank_suggestions(rows)] == ["Small Co", "Big Co", "One word"]
    near = [{"name": "Far", "awards": 10, "strong": 10, "total_awards": 10, "matched": ["a"], "region": "North East"},
            {"name": "Near", "awards": 10, "strong": 10, "total_awards": 10, "matched": ["a"], "region": "UKJ - South East"}]
    ranked = ts.rank_suggestions(near, "South East")
    assert [r["name"] for r in ranked] == ["Near", "Far"] and ranked[0]["near"] is True
    # live test 23 Dec: the source's SME flag on a firm with hundreds of contracts or huge value is not believed
    assert ts.plausible_sme("SME", 2_000_000, 12) is True
    assert ts.plausible_sme("SME", 2_000_000, 526) is False, "Boxxe: 526 contracts"
    assert ts.plausible_sme("SME", 80_000_000, 20) is False, "too much public contract value"
    assert ts.plausible_sme("Non-SME", 1, 1) is False and ts.plausible_sme(None, 0, 0) is False
    # the trade half of "Add from Supplier intelligence": words of a trade, never a company number
    assert ts.trade_words("data analytics") == ["data", "analytics"]
    assert ts.trade_words("Scaffolding services") == ["scaffolding"], "filler words dropped"
    assert ts.trade_words("services") == ["services"], "kept when nothing else is left"
    assert ts.trade_words("01234567") == [] and ts.trade_words("SC123456") == [] and ts.trade_words("  ") == []


def test_contact_pure():
    """Phase 2: filling templates, choosing who gets an email, the log form and the opt-out line."""
    assert ts.first_name("Sam Lee") == "Sam" and ts.first_name("Mr Jon Smith") == "Mr Smith" and ts.first_name("") == ""
    sup = {"name": "Acme Roofing", "status": "approved", "contacts": [
        {"id": 1, "name": "Pat Cole", "email": "pat@acme.invalid", "is_primary": False, "do_not_contact": False},
        {"id": 2, "name": "Sam Lee", "email": "sam@acme.invalid", "is_primary": True, "do_not_contact": False},
        {"id": 3, "name": "No Thanks", "email": "no@acme.invalid", "is_primary": False, "do_not_contact": True},
        {"id": 4, "name": "Phone Only", "email": "", "phone": "01234 567890", "is_primary": False, "do_not_contact": False}]}
    assert ts.pick_contact(sup)[0]["id"] == 2, "the main contact with an email"
    assert ts.pick_contact(sup, 1)[0]["id"] == 1
    assert ts.pick_contact(sup, 3) == (None, "the contact asked not to be contacted")
    assert ts.pick_contact(sup, 4) == (None, "the contact has no email address")
    assert ts.pick_contact(sup, 99)[0] is None
    assert ts.pick_contact(dict(sup, status="blocked")) == (None, "the supplier is marked Blocked")
    assert ts.pick_contact({"name": "X", "contacts": [sup["contacts"][2]]}) == (None, "the contact asked not to be contacted")
    assert ts.pick_contact({"name": "X", "contacts": []}) == (None, "no contact has an email address")
    vals = ts.merge_values(sup, sup["contacts"][1], "QA Scaffolds", "", "Roof repairs", "9 January")
    text, missing = ts.fill("Hello {first_name}, {supplier} / {company} by {deadline} for {tender}. {my_name} {unknown}", vals)
    assert text == "Hello Sam, Acme Roofing / QA Scaffolds by 9 January for Roof repairs. QA Scaffolds {unknown}" and missing == [], text
    _t, missing = ts.fill("{tender} {tender} {deadline}", ts.merge_values(sup, None, "", ""))
    assert missing == ["tender", "deadline"]
    assert ts.merge_values(sup, None, "", "")["first_name"] == "there"
    for tpl in ts.TEMPLATES:
        used = set(ts._FIELD.findall(tpl["subject"] + tpl["body"]))
        assert used <= set(ts.MERGE_FIELDS), (tpl["id"], used)
    req, problems = ts.clean_email_request({"subject": " Hi ", "body": "Body", "recipients": [{"supplier_id": "5"}, {"supplier_id": 5}, {"supplier_id": "x"}, 7]})
    assert not problems and req["recipients"] == [{"supplier_id": 5, "contact_id": None}] and req["account_id"] is None
    _r, problems = ts.clean_email_request({"subject": "", "body": "", "recipients": []})
    assert problems == ["Write a subject.", "Write the message.", "Choose who to email."]
    _r, problems = ts.clean_email_request({"subject": "a", "body": "b", "recipients": [{"supplier_id": i} for i in range(ts.MAX_BULK + 1)]})
    assert problems and "up to" in problems[0]
    _r, problems = ts.clean_email_request({"subject": "a", "body": "b", "account_id": True, "recipients": [{"supplier_id": 1}]})
    assert problems == ["account_id must be a whole number."]
    entry, problems = ts.clean_log({"kind": "Call", "outcome": "voicemail", "note": " left a message ", "contact_id": "2"})
    assert not problems and entry["kind"] == "call" and entry["outcome"] == "voicemail" and entry["note"] == "left a message" and entry["contact_id"] == 2
    entry, problems = ts.clean_log({"kind": "note", "outcome": "answered", "direction": "sideways"})
    assert problems == ["Write the note."] and entry["outcome"] == "" and entry["direction"] == "out"
    assert ts.clean_log({"kind": "fax"})[1] == ["Choose what kind of contact it was."]
    assert ts.clean_log({"kind": "call", "outcome": "maybe"})[1] == ["Choose how the call went."]
    line = ts.opt_out_line("QA Scaffolds")
    assert "QA Scaffolds's supplier list" in line and "unsubscribe" in line and "our supplier list" in ts.opt_out_line("")
    assert ts.follow_up_title("Acme") == "Follow up with Acme"


def _client(app, user):
    c = app.test_client()
    with c.session_transaction() as s:
        s.update(logged_in=True, username=user, email=user, last_activity=time.time(), csrf_token=CSRF)
    return c


def run_api():
    from server import create_app
    from tender_app.db import get_db_connection
    app = create_app()
    conn = get_db_connection()
    with conn.cursor() as cur:
        for u in (OWNER, MEMBER, VIEWER, OUTSIDER):
            cur.execute("INSERT INTO users (username, password_hash) VALUES (%s, 'x') ON CONFLICT DO NOTHING", (u,))
        cur.execute("INSERT INTO company_profiles (username, name, profile_text) VALUES (%s, %s, '') RETURNING id", (OWNER, f"QA Scaffolds {RUN}"))
        own_profile = cur.fetchone()[0]
        cur.execute("INSERT INTO company_profiles (username, name, profile_text) VALUES (%s, %s, '') RETURNING id", (OUTSIDER, f"QA Other {RUN}"))
        other_profile = cur.fetchone()[0]
    conn.commit()
    o, m, v, x = (_client(app, u) for u in (OWNER, MEMBER, VIEWER, OUTSIDER))
    team_id = other_team = None
    intel_made = []
    try:
        assert o.get("/api/team/suppliers").status_code == 404, "not in a team yet"
        assert o.post("/api/team", json={"name": f"QA suppliers {RUN}"}, headers=H).status_code == 200
        with conn.cursor() as cur:
            cur.execute("SELECT team_id FROM team_members WHERE username = %s", (OWNER,))
            team_id = cur.fetchone()[0]
            for u, r in ((MEMBER, "member"), (VIEWER, "viewer")):
                cur.execute("INSERT INTO team_members (username, team_id, role) VALUES (%s, %s, %s)", (u, team_id, r))
        conn.commit()
        # live test 23 Dec: notes, ratings and documents show a member's own name, not their login email
        with conn.cursor() as cur:
            cur.execute("UPDATE users SET display_name = %s WHERE username = %s", (f"QA Member {RUN}", MEMBER))
            cur.execute("UPDATE users SET display_name = %s WHERE username = %s", (f"QA Outsider {RUN}", OUTSIDER))
            cur.execute("UPDATE users SET display_name = '' WHERE username = %s", (OWNER,))
        conn.commit()
        names = o.get("/api/team").get_json()["names"]
        assert names.get(MEMBER) == f"QA Member {RUN}", names
        assert OWNER not in names and OUTSIDER not in names, "only members who set a name; never people outside the team"
        assert x.post("/api/team", json={"name": f"QA other {RUN}"}, headers=H).status_code == 200
        with conn.cursor() as cur:
            cur.execute("SELECT team_id FROM team_members WHERE username = %s", (OUTSIDER,))
            other_team = cur.fetchone()[0]
        conn.commit()

        # a new team's roles carry the permissions and are marked done, so nothing is added twice
        for c, want in ((o, tp.TEAM_SUPPLIERS), (m, {"suppliers.view", "suppliers.edit", "suppliers.contact", "rfq.send"}), (v, {"suppliers.view"})):
            perms = set(c.get("/api/me/permissions").get_json()["perms"])
            assert perms & tp.TEAM_SUPPLIERS == set(want), (perms & tp.TEAM_SUPPLIERS, want)
        d = o.get("/api/team/suppliers").get_json()
        assert d["ok"] and d["suppliers"] == [] and d["can"] == {"edit": True, "manage": True, "intel": True, "contact": True, "tasks": True,
                                                                 "rfq": True, "award": True}, d
        assert [p["id"] for p in d["profiles"]] == [own_profile], "only the team's company profiles"
        assert v.get("/api/team/suppliers").get_json()["can"]["edit"] is False
        # 22 Dec: the company lists show only your own profiles, as the search page does, not every teammate's
        assert v.get("/api/team/suppliers").get_json()["profiles"] == [], "a member sees only their own companies"
        assert v.get("/api/team/rfqs").get_json()["profiles"] == []
        assert o.get("/api/team").get_json()["supplier_count"] == 0

        # a viewer can't add; a member can, with a contact
        assert v.post("/api/team/suppliers", json={"name": "X"}, headers=H).status_code == 403
        body = {"name": "KML Scaffolding Ltd", "company_number": "1234567", "website": "kml.example.co.uk", "trades": "Scaffolding; Access",
                "status": "approved", "rating": 5, "profile_ids": [own_profile],
                "contacts": [{"name": "Sam Lee", "role": "Estimator", "email": "Sam@KML.example.co.uk", "phone": "01702 000000",
                              "mobile": "07700 900000", "whatsapp": True}]}
        r = m.post("/api/team/suppliers", json=body, headers=H)
        assert r.status_code == 200, r.get_json()
        s = r.get_json()["supplier"]
        sid = s["id"]
        assert s["company_number"] == "01234567" and s["website"] == "https://kml.example.co.uk" and s["trades"] == ["Scaffolding", "Access"]
        assert s["profiles"] == [{"id": own_profile, "name": f"QA Scaffolds {RUN}"}] and s["created_by"] == MEMBER
        assert len(s["contacts"]) == 1 and s["contacts"][0]["is_primary"] and s["contacts"][0]["email"] == "sam@kml.example.co.uk"
        assert m.post("/api/team/suppliers", json={"name": "No company", "profile_ids": [other_profile]}, headers=H).status_code == 400, \
            "a company profile from outside the team is refused"
        assert m.post("/api/team/suppliers", json={"name": "Bad", "company_number": "XYZ"}, headers=H).status_code == 400

        # duplicates: same number or same name, unless asked
        r = m.post("/api/team/suppliers", json={"name": "Someone", "company_number": "01234567"}, headers=H)
        assert r.status_code == 409 and r.get_json()["duplicate"]["id"] == sid and r.get_json()["duplicate"]["why"] == "company number"
        r = m.post("/api/team/suppliers", json={"name": "kml scaffolding limited"}, headers=H)
        assert r.status_code == 409 and r.get_json()["duplicate"]["why"] == "name"
        r = m.post("/api/team/suppliers", json={"name": "kml scaffolding limited", "allow_duplicate": True}, headers=H)
        assert r.status_code == 200
        dup_id = r.get_json()["id"]

        # everyone in the team sees the same list; another team sees none of it
        assert [s["name"] for s in v.get("/api/team/suppliers").get_json()["suppliers"]] == ["kml scaffolding limited", "KML Scaffolding Ltd"], "A to Z"
        assert x.get("/api/team/suppliers").get_json()["suppliers"] == []
        assert x.get(f"/api/team/suppliers/{sid}").status_code == 404
        assert x.patch(f"/api/team/suppliers/{sid}", json={"status": "blocked"}, headers=H).status_code == 404
        assert x.post(f"/api/team/suppliers/{sid}/contacts", json={"email": "a@b.com"}, headers=H).status_code == 404

        # edit details; a viewer can't
        assert v.patch(f"/api/team/suppliers/{sid}", json={"status": "blocked"}, headers=H).status_code == 403
        r = m.patch(f"/api/team/suppliers/{sid}", json={"status": "preferred", "notes": "Good on short notice", "profile_ids": []}, headers=H)
        assert r.status_code == 200 and r.get_json()["supplier"]["status"] == "preferred" and r.get_json()["supplier"]["profiles"] == []
        r = m.patch(f"/api/team/suppliers/{dup_id}", json={"company_number": "01234567"}, headers=H)
        assert r.status_code == 409, "renumbering into a duplicate is caught too"

        # contacts: add, no repeats, do-not-contact keeps its first date, the main contact moves
        r = m.post(f"/api/team/suppliers/{sid}/contacts", json={"name": "Office", "phone": "01702 111111", "is_primary": True}, headers=H)
        assert r.status_code == 200
        cs = r.get_json()["supplier"]["contacts"]
        assert [c["is_primary"] for c in cs] == [True, False] and cs[0]["name"] == "Office"
        assert m.post(f"/api/team/suppliers/{sid}/contacts", json={"email": "SAM@kml.example.co.uk"}, headers=H).status_code == 409
        assert m.post(f"/api/team/suppliers/{sid}/contacts", json={"name": ""}, headers=H).status_code == 400
        sam = [c for c in cs if c["email"]][0]["id"]
        r = m.patch(f"/api/team/suppliers/{sid}/contacts/{sam}", json={"do_not_contact": True}, headers=H)
        first = [c for c in r.get_json()["supplier"]["contacts"] if c["id"] == sam][0]
        assert first["do_not_contact"] and first["opted_out_at"]
        r = m.patch(f"/api/team/suppliers/{sid}/contacts/{sam}", json={"do_not_contact": True, "role": "Director"}, headers=H)
        again = [c for c in r.get_json()["supplier"]["contacts"] if c["id"] == sam][0]
        assert again["opted_out_at"] == first["opted_out_at"] and again["role"] == "Director"
        assert x.patch(f"/api/team/suppliers/{sid}/contacts/{sam}", json={"name": "x"}, headers=H).status_code == 404

        # only managers delete, import and export
        assert m.delete(f"/api/team/suppliers/{dup_id}", headers=H).status_code == 403
        assert o.delete(f"/api/team/suppliers/{dup_id}", headers=H).status_code == 200
        assert m.get("/api/team/suppliers/export.csv").status_code == 403
        csv_text = ("name,company_number,email,phone,trades\n"
                    "KML Scaffolding Ltd,01234567,new@kml.example.co.uk,,\n"      # already in the list: adds a contact
                    f"QA Roofing {RUN},,info@roof.example.co.uk,01206 000000,Roofing\n"
                    f"QA Roofing {RUN},,second@roof.example.co.uk,,\n"             # same file, same supplier
                    ",,x@y.com,,\n")
        assert m.post("/api/team/suppliers/import", json={"csv": csv_text}, headers=H).status_code == 403
        r = o.post("/api/team/suppliers/import", json={"csv": csv_text, "preview": True}, headers=H).get_json()
        assert r["ok"] and r["preview"] and r["added"] == 1 and r["contacts_added"] == 3 and len(r["skipped"]) == 1 and r["skipped"][0]["line"] == 5, r
        assert len(o.get("/api/team/suppliers").get_json()["suppliers"]) == 1, "a preview changes nothing"
        r = o.post("/api/team/suppliers/import", json={"csv": csv_text, "profile_ids": [own_profile]}, headers=H).get_json()
        assert r["ok"] and not r["preview"] and r["added"] == 1, r
        lst = o.get("/api/team/suppliers").get_json()["suppliers"]
        roof = [s for s in lst if s["name"] == f"QA Roofing {RUN}"][0]
        assert len(roof["contacts"]) == 2 and roof["source"] == "import" and roof["profiles"][0]["id"] == own_profile
        kml = [s for s in lst if s["id"] == sid][0]
        assert len(kml["contacts"]) == 3
        r = o.post("/api/team/suppliers/import", json={"csv": csv_text}, headers=H).get_json()
        assert r["added"] == 0 and r["contacts_added"] == 0 and r["merged"] == 3, "importing again adds nothing"
        assert o.post("/api/team/suppliers/import", json={"csv": "email\na@b.com\n"}, headers=H).status_code == 400
        r = o.get("/api/team/suppliers/export.csv")
        text = r.get_data(as_text=True)
        assert r.status_code == 200 and r.mimetype == "text/csv" and "KML Scaffolding Ltd" in text and f"QA Roofing {RUN}" in text
        assert "attachment" in r.headers["Content-Disposition"]

        # from Supplier intelligence: copies the record and its contact details
        with conn.cursor() as cur:
            cur.execute("SELECT id, name FROM suppliers WHERE email LIKE '%%@%%' AND name <> '' ORDER BY id LIMIT 1")
            intel = cur.fetchone()
        if intel:
            r = m.post("/api/team/suppliers/from-intel", json={"supplier_id": intel[0], "profile_ids": [own_profile]}, headers=H)
            assert r.status_code in (200, 409), r.get_json()
            if r.status_code == 200:
                got = r.get_json()["supplier"]
                assert got["supplier_id"] == intel[0] and got["source"] == "intel" and got["contacts"], got
                again = m.post("/api/team/suppliers/from-intel", json={"supplier_id": intel[0]}, headers=H)
                assert again.status_code == 409
        else:
            print("  (no supplier with an email in this database: from-intel only checked for a missing id)")
        assert m.post("/api/team/suppliers/from-intel", json={"supplier_id": 2_000_000_000}, headers=H).status_code == 404
        assert v.post("/api/team/suppliers/from-intel", json={"supplier_id": 1}, headers=H).status_code == 403

        # several at once: new ones are added, ones already there come back with their id, a missing one doesn't stop the rest
        many = "/api/team/suppliers/from-intel-many"
        num = 100000 + int(RUN, 16) % 800000
        with conn.cursor() as cur:
            cur.execute("INSERT INTO suppliers (name, company_number, email) VALUES (%s,%s,'one@many.invalid'), (%s,%s,NULL), "
                        "(%s,%s,'kml@many.invalid') RETURNING id",   # ZZ numbers: no real company has one
                        (f"ZZ Many One {RUN}", f"ZZ{num}", f"ZZ Many Two {RUN}", f"ZZ{num + 1}", "KML Scaffolding Ltd", f"ZZ{num + 2}"))
            intel_made.extend(r[0] for r in cur.fetchall())
        conn.commit()
        one, two, kml2 = intel_made
        before = len(o.get("/api/team/suppliers").get_json()["suppliers"])
        r = m.post(many, json={"supplier_ids": [one, two, one, kml2, 2_000_000_000], "profile_ids": [own_profile]}, headers=H)
        d = r.get_json()
        assert r.status_code == 200 and [x["state"] for x in d["results"]] == ["added", "added", "added", "failed"], d
        assert d["results"][3]["error"] == "it was not found" and len(d["suppliers"]) == 3
        assert d["suppliers"][0]["contacts"][0]["email"] == "one@many.invalid" and d["suppliers"][0]["profiles"][0]["id"] == own_profile
        assert d["results"][2]["id"] != sid, "same name, another company number: not the company already in the list"
        again = m.post(many, json={"supplier_ids": [two, one]}, headers=H).get_json()
        assert [x["state"] for x in again["results"]] == ["existing", "existing"] and [x["id"] for x in again["results"]] == [d["results"][1]["id"], d["results"][0]["id"]]
        assert len(o.get("/api/team/suppliers").get_json()["suppliers"]) == before + 3
        for bad_ids in ([], ["x"], None, list(range(1, ts.MAX_INTEL_ADD + 2))):
            assert m.post(many, json={"supplier_ids": bad_ids}, headers=H).status_code == 400, bad_ids
        assert v.post(many, json={"supplier_ids": [one]}, headers=H).status_code == 403
        r = m.post(many, json={"supplier_ids": [one], "profile_ids": [other_profile]}, headers=H).get_json()
        assert r["results"][0]["state"] == "existing"

        assert o.get("/api/team").get_json()["supplier_count"] == len(o.get("/api/team/suppliers").get_json()["suppliers"])

        # suggested suppliers for a company: from its profile's words, leaving out the list and the company itself
        with conn.cursor() as cur:
            cur.execute("UPDATE company_profiles SET profile_text = %s, meta_json = %s WHERE id = %s",
                        ("We erect scaffolding and temporary roofing for housing repairs and maintenance.",
                         '{"org_name": "QA Scaffolds", "sectors": "Scaffolding, Roofing", "nuts": "UKH12"}', own_profile))
        conn.commit()
        r = v.get(f"/api/team/suppliers/suggested?profile_id={own_profile}")
        d = r.get_json()
        assert r.status_code == 200 and d["ok"] and d["words"][:2] == ["scaffolding", "roofing"] and d["region"] == "East of England", d
        assert d["profile_words"] == d["words"] and d["profile"]["id"] == own_profile
        assert len(d["suggestions"]) <= ts.SUGGEST_LIMIT
        for g in d["suggestions"]:
            assert g["matched"] and g["awards"] >= 1 and g["supplier_id"] and "score" not in g, g
        if d["suggestions"]:
            first = d["suggestions"][0]
            r = m.post("/api/team/suppliers/from-intel", json={"supplier_id": first["supplier_id"], "profile_ids": [own_profile]}, headers=H)
            assert r.status_code in (200, 409), r.get_json()
            d2 = v.get(f"/api/team/suppliers/suggested?profile_id={own_profile}").get_json()
            assert first["supplier_id"] not in [g["supplier_id"] for g in d2["suggestions"]], "already in the list"
        else:
            print("  (no award matches scaffolding/roofing in this database: suggestions only checked for shape)")
        d = v.get(f"/api/team/suppliers/suggested?profile_id={own_profile}&words=Flat+roofs,%3Cb%3E").get_json()
        assert d["words"] == ["flat roofs"] and d["profile_words"][0] == "scaffolding", d
        assert v.get(f"/api/team/suppliers/suggested?profile_id={other_profile}").status_code == 404, "another team's company"
        assert x.get(f"/api/team/suppliers/suggested?profile_id={own_profile}").status_code == 404
        assert v.get("/api/team/suppliers/suggested?profile_id=abc").status_code == 400
        assert v.get("/api/team/suppliers/suggested").get_json()["profile"]["id"] == own_profile, "the first company by default"

        # search by trade (live test 23 Dec: "data analytics" found 1 company by its name)
        r = v.get("/api/team/suppliers/by-trade?q=scaffolding+services")
        d = r.get_json()
        assert r.status_code == 200 and d["ok"] and d["words"] == ["scaffolding"], d
        assert len(d["suppliers"]) <= ts.TRADE_SEARCH_LIMIT
        for g in d["suppliers"]:
            assert g["id"] and g["name"] and g["matched"] == ["scaffolding"] and g["matching_awards"] >= 1, g
            assert isinstance(g["sme"], bool) and "score" not in g
        assert len({ts.name_key(g["name"]) for g in d["suppliers"]}) == len(d["suppliers"]), "each company once"
        if not d["suppliers"]:
            print("  (no award matches scaffolding in this database: by-trade only checked for shape)")
        d = v.get("/api/team/suppliers/by-trade?q=01234567").get_json()
        assert d["ok"] and d["words"] == [] and d["suppliers"] == [], "a company number is not a trade"
        assert v.get("/api/team/suppliers/by-trade").get_json()["suppliers"] == []
        # public Supplier intelligence data, not the team's: someone in another team gets the same answer
        assert x.get("/api/team/suppliers/by-trade?q=scaffolding").get_json()["words"] == ["scaffolding"]

        # the suggestions' scan is kept in the database for a day, for every worker (live test 23 Dec: 8.6 s each time)
        words = ["scaffolding"]
        key = ts._words_key(words)
        marker = [{"supplier_id": -1, "name": "CACHED MARKER", "awards": 1, "strong": 1, "matched": words}]
        with conn.cursor() as cur:
            ts._SUGGEST_CACHE.clear()
            ts._award_matches(cur, words)
            cur.execute("SELECT count(*) FROM supplier_suggest_cache WHERE words_key = %s", (key,))
            assert cur.fetchone()[0] == 1, "the answer is kept"
            cur.execute("UPDATE supplier_suggest_cache SET rows_json = %s, built_at = CURRENT_TIMESTAMP WHERE words_key = %s",
                        (json.dumps(marker), key))
            ts._SUGGEST_CACHE.clear()
            assert ts._award_matches(cur, words)[0]["name"] == "CACHED MARKER", "another worker reads the kept answer"
            cur.execute("UPDATE supplier_suggest_cache SET built_at = CURRENT_TIMESTAMP - INTERVAL '7 hours' WHERE words_key = %s", (key,))
            ts._SUGGEST_CACHE.clear()
            # CI's database has no awards, so a rebuilt answer can be empty: only the marker must be gone
            names = [g["name"] for g in ts._award_matches(cur, words, background=False)]
            assert "CACHED MARKER" not in names, "the warm-up rebuilds a stale answer"
            cur.execute("UPDATE supplier_suggest_cache SET rows_json = %s, built_at = CURRENT_TIMESTAMP - INTERVAL '2 days' WHERE words_key = %s",
                        (json.dumps(marker), key))
            ts._SUGGEST_CACHE.clear()
            names = [g["name"] for g in ts._award_matches(cur, words)]
            assert "CACHED MARKER" not in names, "an answer older than a day is not used"
        conn.commit()
        ts._SUGGEST_CACHE.clear()

        run_contact_api(conn, o, m, v, x, team_id, own_profile)

        # a team that had roles before these permissions existed gets them once, from what each role already had
        with conn.cursor() as cur:
            cur.execute("DELETE FROM team_role_permissions WHERE permission LIKE 'suppliers.%%' AND role_id IN (SELECT id FROM team_roles WHERE team_id = %s)", (team_id,))
            cur.execute("DELETE FROM team_perm_added WHERE team_id = %s", (team_id,))
            added = tp.add_later_perms(cur, team_id)
            assert added == ["suppliers.view", "suppliers.edit", "suppliers.manage", "suppliers.contact", "rfq.send", "rfq.award"], added
            cur.execute("""SELECT r.system_key, p.permission FROM team_role_permissions p JOIN team_roles r ON r.id = p.role_id
                           WHERE r.team_id = %s AND p.permission LIKE 'suppliers.%%'""", (team_id,))
            got = {}
            for key, perm in cur.fetchall():
                got.setdefault(key, set()).add(perm)
            assert got.get("member") == {"suppliers.view", "suppliers.edit", "suppliers.contact"} and got.get("viewer") == {"suppliers.view"}, got
            assert got.get("admin") == {k for k in tp.TEAM_SUPPLIERS if k.startswith("suppliers.")}, got
            # an admin then takes "edit" away from Members: it is not given back
            cur.execute("""DELETE FROM team_role_permissions WHERE permission = 'suppliers.edit' AND role_id =
                           (SELECT id FROM team_roles WHERE team_id = %s AND system_key = 'member')""", (team_id,))
            assert tp.add_later_perms(cur, team_id) == []
            tp.migrate_all(cur)
            cur.execute("""SELECT 1 FROM team_role_permissions WHERE permission = 'suppliers.edit' AND role_id =
                           (SELECT id FROM team_roles WHERE team_id = %s AND system_key = 'member')""", (team_id,))
            assert cur.fetchone() is None
        conn.commit()
        time.sleep(tp_ttl())
        assert m.post("/api/team/suppliers", json={"name": "After"}, headers=H).status_code == 403
        assert m.get("/api/team/suppliers").get_json()["can"]["edit"] is False

        # deleting the team takes its suppliers with it
        assert o.delete("/api/team", headers=H).status_code == 200
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) FROM team_suppliers WHERE team_id = %s", (team_id,))
            assert cur.fetchone()[0] == 0
        conn.commit()
        team_id = None
        print("test_team_suppliers API: ok")
    finally:
        conn.rollback()
        with conn.cursor() as cur:
            for t in (team_id, other_team):
                if t:
                    cur.execute("DELETE FROM teams WHERE id = %s", (t,))
            cur.execute("DELETE FROM suppliers WHERE id = ANY(%s)", (intel_made,))
            cur.execute("DELETE FROM company_profiles WHERE username LIKE %s", (f"zz_ts_{RUN}_%",))
            cur.execute("SELECT to_regclass('user_mail_accounts') IS NOT NULL")
            if cur.fetchone()[0]:
                cur.execute("DELETE FROM user_mail_accounts WHERE username LIKE %s", (f"zz_ts_{RUN}_%",))
            cur.execute("DELETE FROM users WHERE username LIKE %s", (f"zz_ts_{RUN}_%",))
        conn.commit()
        conn.close()


class FakeSmtp:
    """A fake mail server: records what it was given. Nothing is ever sent."""

    def __init__(self):
        self.sent, self.refuse = [], set()

    def factory(self, host, port, security):
        import smtplib
        owner = self

        class Conn:
            def ehlo(self):
                pass

            def starttls(self, context=None):
                pass

            def login(self, user, password):
                pass

            def send_message(self, msg):
                if msg["To"] in owner.refuse:
                    raise smtplib.SMTPRecipientsRefused({msg["To"]: (550, b"no such user")})
                owner.sent.append(msg)

            def quit(self):
                pass

            def close(self):
                pass

        return Conn()


def run_contact_api(conn, o, m, v, x, team_id, own_profile):
    """Phase 2 through the real routes: emails from the member's own mailbox (a fake mail server), who gets them and who
    never does, the daily limit, the call/note log, follow-up tasks and the timeline."""
    from cryptography.fernet import Fernet
    from tender_app import mail_account as ma
    from tender_app import security
    from tender_app.blueprints import team_bp
    key = Fernet.generate_key().decode()
    smtp = FakeSmtp()
    saved = (team_bp.MAIL_CRED_KEY, team_bp._SMTP_FACTORY, team_bp._SMTP_PAUSE)
    team_bp.MAIL_CRED_KEY, team_bp._SMTP_FACTORY, team_bp._SMTP_PAUSE = key, smtp.factory, 0
    security._buckets.clear()
    try:
        add = lambda body: m.post("/api/team/suppliers", json=body, headers=H).get_json()  # noqa: E731
        mail = add({"name": f"QA Mail Co {RUN}", "profile_ids": [own_profile], "contacts": [
            {"name": "Sam Lee", "email": "sam@mailco.invalid", "is_primary": True},
            {"name": "No Thanks", "email": "no@mailco.invalid", "do_not_contact": True}]})
        sid = mail["id"]
        cons = {c["name"]: c["id"] for c in mail["supplier"]["contacts"]}
        blocked = add({"name": f"QA Blocked {RUN}", "status": "blocked", "contacts": [{"email": "b@blocked.invalid"}]})["id"]
        phone = add({"name": f"QA Phone only {RUN}", "contacts": [{"name": "Phone", "phone": "01234 567890"}]})
        phone_sid, phone_cid = phone["id"], phone["supplier"]["contacts"][0]["id"]

        st = m.get("/api/team/suppliers/mail-setup").get_json()
        assert st["ok"] and st["available"] and st["accounts"] == [] and len(st["templates"]) == 5 and st["sent_today"] == 0, st
        assert st["can"]["contact"] and not v.get("/api/team/suppliers/mail-setup").get_json()["can"]["contact"]
        email = {"recipients": [{"supplier_id": sid}], "subject": "Hello", "body": "Hello {first_name}"}
        r = m.post("/api/team/suppliers/email", json=email, headers=H)
        assert r.status_code == 409 and "Connections" in r.get_json()["error"], "no mailbox set up yet"
        ma.save(conn, MEMBER, {"provider": "other", "host": "smtp.qa.invalid", "port": 465, "security": "ssl", "login": "me@qa.invalid",
                               "from_email": "me@qa.invalid", "from_name": "Quinn QA", "reply_to": "", "daily_cap": 10}, "not-a-real-password", key)
        conn.commit()
        acc = m.get("/api/team/suppliers/mail-setup").get_json()["accounts"]
        assert len(acc) == 1 and acc[0]["verified"] and "password" not in str(acc).lower().replace("password_enc", ""), acc

        assert v.post("/api/team/suppliers/email", json=email, headers=H).status_code == 403, "a viewer cannot email"
        assert x.post("/api/team/suppliers/email", json=email, headers=H).status_code in (400, 409), "another team's supplier"
        r = m.post("/api/team/suppliers/email", json=dict(email, body="About {tender} by {deadline}"), headers=H)
        assert r.status_code == 400 and "the tender" in r.get_json()["error"] and "reply-by" in r.get_json()["error"], r.get_json()
        assert not smtp.sent

        r = m.post("/api/team/suppliers/email", headers=H, json={
            "recipients": [{"supplier_id": sid}, {"supplier_id": blocked}, {"supplier_id": phone_sid}],
            "subject": "Request for a quote: {tender}", "body": "Hello {first_name},\n\nA price by {deadline}, please.\n\n{my_name}, {company}",
            "tender": "Roof repairs", "deadline": "9 January", "profile_id": own_profile, "follow_up": "2027-01-05"})
        d = r.get_json()
        assert r.status_code == 200 and d["ok"] and [s["to"] for s in d["sent"]] == ["sam@mailco.invalid"], d
        assert {s["supplier_id"]: s["reason"] for s in d["skipped"]} == {blocked: "the supplier is marked Blocked",
                                                                         phone_sid: "no contact has an email address"}, d["skipped"]
        assert len(smtp.sent) == 1
        msg = smtp.sent[0]
        text = msg.get_content()
        assert msg["To"] == "sam@mailco.invalid" and msg["Subject"] == "Request for a quote: Roof repairs", msg["Subject"]
        assert text.startswith("Hello Sam,") and "by 9 January" in text and f"Quinn QA, QA Scaffolds {RUN}" in text, text
        assert "unsubscribe" in text and f"QA Scaffolds {RUN}'s supplier list" in text and msg["List-Unsubscribe"]
        with conn.cursor() as cur:
            cur.execute("SELECT title, due::text, assignee FROM team_tasks WHERE team_id = %s AND team_supplier_id = %s", (team_id, sid))
            assert cur.fetchall() == [(f"Follow up with QA Mail Co {RUN}", "2027-01-05", MEMBER)]
        conn.commit()
        tl = v.get(f"/api/team/suppliers/{sid}/activity").get_json()
        assert tl["ok"] and len(tl["activity"]) == 1 and tl["activity"][0]["status"] == "sent" and tl["activity"][0]["task_id"], tl
        assert tl["activity"][0]["contact_name"] == "Sam Lee" and len(tl["follow_ups"]) == 1
        row = [s for s in v.get("/api/team/suppliers").get_json()["suppliers"] if s["id"] == sid][0]
        assert row["last_contact"]["kind"] == "email" and row["follow_ups"] == {"open": 1, "next_due": "2027-01-05"}, row
        st = m.get("/api/team/suppliers/mail-setup").get_json()
        assert st["sent_today"] == 1 and st["accounts"][0]["sent_today"] == 1, "counts against the mailbox's own limit"

        # the person who asked not to be contacted never gets an email, even when picked
        r = m.post("/api/team/suppliers/email", json=dict(email, recipients=[{"supplier_id": sid, "contact_id": cons["No Thanks"]}]), headers=H)
        assert r.status_code == 400 and "asked not to be contacted" in r.get_json()["error"] and len(smtp.sent) == 1
        # a refused address is recorded as not sent
        smtp.refuse.add("sam@mailco.invalid")
        d = m.post("/api/team/suppliers/email", json=email, headers=H).get_json()
        assert not d["ok"] and not d["sent"] and d["failed"] and "refused" in d["error"], d
        smtp.refuse.clear()
        assert [a["status"] for a in v.get(f"/api/team/suppliers/{sid}/activity").get_json()["activity"]] == ["failed", "sent"]
        # the daily limit holds
        with conn.cursor() as cur:
            cur.execute("UPDATE user_mail_accounts SET daily_cap = 1 WHERE username = %s", (MEMBER,))
        conn.commit()
        r = m.post("/api/team/suppliers/email", json=email, headers=H)
        assert r.status_code == 429 and "limit" in r.get_json()["error"] and len(smtp.sent) == 1, r.get_json()

        # the log: a call with a follow-up, a note, and who may do what
        log = {"kind": "call", "contact_id": cons["Sam Lee"], "outcome": "voicemail", "note": "Left a message", "follow_up": "2027-01-06"}
        assert v.post(f"/api/team/suppliers/{sid}/activity", json=log, headers=H).status_code == 403
        assert x.post(f"/api/team/suppliers/{sid}/activity", json=log, headers=H).status_code == 404
        assert m.post(f"/api/team/suppliers/{sid}/activity", json=dict(log, contact_id=phone_cid), headers=H).status_code == 400
        assert m.post(f"/api/team/suppliers/{sid}/activity", json=dict(log, follow_up="2027-02-31"), headers=H).status_code == 400
        assert m.post(f"/api/team/suppliers/{sid}/activity", json={"kind": "note"}, headers=H).status_code == 400
        d = m.post(f"/api/team/suppliers/{sid}/activity", json=log, headers=H).get_json()
        assert d["ok"] and d["task_id"] and d["activity"][0]["kind"] == "call" and d["activity"][0]["outcome"] == "voicemail", d
        assert len(d["follow_ups"]) == 2 and d["supplier"]["last_contact"]["kind"] == "call"
        call_id = d["id"]
        note = m.post(f"/api/team/suppliers/{phone_sid}/activity", json={"kind": "note", "note": "Prefers phone"}, headers=H).get_json()
        assert note["ok"] and note["supplier"]["last_contact"] is None, "a note is not a contact"
        assert x.get(f"/api/team/suppliers/{sid}/activity").status_code == 404, "another team cannot read the history"
        email_id = [a["id"] for a in v.get(f"/api/team/suppliers/{sid}/activity").get_json()["activity"] if a["status"] == "sent"][0]
        assert m.delete(f"/api/team/suppliers/{sid}/activity/{email_id}", headers=H).status_code == 409, "sent emails stay"
        assert v.delete(f"/api/team/suppliers/{sid}/activity/{call_id}", headers=H).status_code == 403
        assert o.delete(f"/api/team/suppliers/{sid}/activity/{call_id}", headers=H).status_code == 200, "an admin may remove it"
        # deleting a supplier keeps its follow-up tasks in Team Tasks, unlinked
        assert o.delete(f"/api/team/suppliers/{sid}", headers=H).status_code == 200
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*), COUNT(team_supplier_id) FROM team_tasks WHERE team_id = %s AND title LIKE %s", (team_id, f"Follow up with QA Mail Co {RUN}"))
            assert cur.fetchone() == (2, 0)
            cur.execute("SELECT COUNT(*) FROM team_supplier_activity WHERE team_supplier_id = %s", (sid,))
            assert cur.fetchone()[0] == 0
        conn.commit()
        print("test_team_suppliers contact API: ok")
    finally:
        team_bp.MAIL_CRED_KEY, team_bp._SMTP_FACTORY, team_bp._SMTP_PAUSE = saved


def tp_ttl():
    """The permission checks keep each person's permissions for up to 5 s (team_bp._PERM_TTL); the routes here read
    them fresh, so there is nothing to wait for."""
    return 0.0


def main():
    test_cleaning()
    test_csv()
    test_permissions()
    test_suggest()
    test_contact_pure()
    print("test_team_suppliers pure: ok")
    try:
        import psycopg2  # noqa: F401
        from tender_app.db import get_db_connection
        get_db_connection().close()
    except Exception as e:
        print("SKIP API part (no database):", e)
        return
    run_api()


if __name__ == "__main__":
    main()
