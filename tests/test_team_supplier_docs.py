"""Run: python tests/test_team_supplier_docs.py   (the API part needs the dev database and skips itself without one)

Team suppliers, phase 4 extras: supplier documents with expiry dates. Pure: dates are read in both forms, the document
is cleaned, its state (expired, expires soon, current, no expiry date), the supplier summary and its chip text, and the
Message centre notices. API (real routes): a member adds a document with and without a file, a viewer sees but can't
change, another team can't see or download, a bad file type or a date in the wrong order is refused, a renewed date
clears the warning, the list and the quote comparison carry the summary, a removed document is gone, and the Message
centre warns the person who added a document before it lapses."""
import io
import os
import sys
import uuid
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tests"))
os.environ.update(ENABLE_EMAIL_SCHEDULER="0", ENABLE_SCHEDULERS="0", EMAIL_DRY_RUN="1", TEAM_ROLES="1")

from tender_app import team_supplier_docs as sd  # noqa: E402
from test_team_rfq import CSRF, _client  # noqa: E402

RUN = uuid.uuid4().hex[:8]
OWNER = f"zz_sd_{RUN}_owner@test.invalid"
MEMBER = f"zz_sd_{RUN}_member@test.invalid"
VIEWER = f"zz_sd_{RUN}_viewer@test.invalid"
OUTSIDER = f"zz_sd_{RUN}_out@test.invalid"
H = {"X-CSRF-Token": CSRF}


def test_pure():
    today = date(2027, 1, 10)
    assert sd.clean_date("2027-02-01") == (date(2027, 2, 1), "") and sd.clean_date("1/2/2027") == (date(2027, 2, 1), "")
    assert sd.clean_date("") == (None, "") and sd.clean_date("31/02/2027")[1] and sd.clean_date("soon")[1]
    assert sd.clean_date("1899-01-01")[1]

    d, p = sd.clean_doc({"kind": "public_liability", "label": "  Aviva  ", "cover": "£5m", "expires_on": "2027-06-30"})
    assert not p and d["label"] == "Aviva" and d["expires_on"] == date(2027, 6, 30) and d["issued_on"] is None
    assert sd.clean_doc({"kind": "nope"})[1] == ["Choose what kind of document this is."]
    assert sd.clean_doc({"kind": "other"})[1] == ["Give the document a name."]
    assert "before the issue date" in sd.clean_doc({"kind": "chas", "issued_on": "2027-02-01", "expires_on": "2027-01-01"})[1][0]
    part, p = sd.clean_doc({"expires_on": "2028-01-01"}, partial=True)
    assert not p and part == {"expires_on": date(2028, 1, 1)}, part

    assert [sd.state(x, today) for x in ("2027-01-09", "2027-01-10", "2027-02-09", "2027-02-10", None)] == \
        ["expired", "soon", "soon", "current", "no_date"]
    assert sd.doc_name({"kind": "iso9001"}) == "ISO 9001 (quality)"
    assert sd.doc_name({"kind": "chas", "label": "CHAS"}) == "CHAS"
    assert sd.doc_name({"kind": "public_liability", "label": "Aviva"}) == "Public liability insurance: Aviva"
    assert sd.doc_name({"kind": "other", "label": "Asbestos licence"}) == "Asbestos licence"

    docs = [{"kind": "chas", "expires_on": date(2027, 1, 1)}, {"kind": "public_liability", "expires_on": date(2027, 1, 20)},
            {"kind": "iso9001", "expires_on": date(2028, 1, 1)}, {"kind": "cscs", "expires_on": None}]
    s = sd.summary(docs, today)
    assert (s["total"], s["expired"], s["soon"], s["current"], s["no_date"], s["worst"]) == (4, 1, 1, 1, 1, "expired")
    assert s["next_expiry"] == "2027-01-20" and s["next_name"] == "Public liability insurance", s
    assert sd.summary_text(s) == "1 expired"
    s2 = sd.summary(docs[1:], today)
    assert s2["worst"] == "soon" and sd.summary_text(s2) == "Expires 20 Jan"
    assert sd.summary_text(sd.summary(docs[2:], today)) == "1 current"
    assert sd.summary([], today)["worst"] == "none" and sd.summary_text(sd.summary([], today)) == "No documents"

    rows = [(1, 5, "Acme Scaffolding", "public_liability", "", date(2027, 1, 8)),
            (2, 5, "Acme Scaffolding", "chas", "", date(2027, 1, 11)),
            (3, 6, "Brick Co", "iso9001", "", date(2027, 2, 5))]
    n = sd.notices(rows, today)
    assert [x["key"] for x in n] == ["supdoc:1:expired:2027-01-08", "supdoc:2:soon:2027-01-11", "supdoc:3:soon:2027-02-05"]
    assert n[0]["title"] == "Expired: Public liability insurance for Acme Scaffolding" and n[0]["severity"] == "red"
    assert n[1]["title"] == "CHAS for Acme Scaffolding expires tomorrow" and n[1]["severity"] == "red"
    assert n[2]["title"] == "ISO 9001 (quality) for Brick Co expires in 26 days" and n[2]["severity"] == "warn"
    print("test_team_supplier_docs pure: ok")


def run_api():
    import server  # noqa: F401  (registers the routes' helpers)
    from server import create_app
    from tender_app import security
    from tender_app.blueprints import messages_bp
    from tender_app.db import get_db_connection
    app = create_app()
    conn = get_db_connection()
    security._buckets.clear()
    o, m, v, x = (_client(app, u) for u in (OWNER, MEMBER, VIEWER, OUTSIDER))
    with conn.cursor() as cur:
        for u in (OWNER, MEMBER, VIEWER, OUTSIDER):
            cur.execute("INSERT INTO users (username, password_hash) VALUES (%s, 'x') ON CONFLICT DO NOTHING", (u,))
    conn.commit()
    team_id = other_team = None
    today = date.today()
    try:
        assert o.post("/api/team", json={"name": f"QA docs {RUN}"}, headers=H).status_code == 200
        assert x.post("/api/team", json={"name": f"QA docs other {RUN}"}, headers=H).status_code == 200
        with conn.cursor() as cur:
            cur.execute("SELECT team_id FROM team_members WHERE username = %s", (OWNER,))
            team_id = cur.fetchone()[0]
            cur.execute("SELECT team_id FROM team_members WHERE username = %s", (OUTSIDER,))
            other_team = cur.fetchone()[0]
            for u, r in ((MEMBER, "member"), (VIEWER, "viewer")):
                cur.execute("INSERT INTO team_members (username, team_id, role) VALUES (%s, %s, %s)", (u, team_id, r))
        conn.commit()
        r = m.post("/api/team/suppliers", json={"name": f"QA Scaffolding {RUN}"}, headers=H)
        assert r.status_code == 200, r.get_json()
        sid = r.get_json()["supplier"]["id"] if r.get_json().get("supplier") else r.get_json()["id"]
        base = f"/api/team/suppliers/{sid}/docs"

        g = v.get(base).get_json()
        assert g["ok"] and g["docs"] == [] and len(g["kinds"]) == len(sd.KINDS) and g["limits"]["soon_days"] == 30

        # a member adds one with a file, and one with only a date
        soon = (today + timedelta(days=10)).isoformat()
        pdf = b"%PDF-1.4 QA test certificate\n"
        r = m.post(base, data={"kind": "public_liability", "label": "QA Insurer", "cover": "£5m", "reference": "PL-1",
                               "expires_on": soon, "file": (io.BytesIO(pdf), "pl cert.pdf")},
                   headers=H, content_type="multipart/form-data")
        j = r.get_json()
        assert r.status_code == 200 and j["ok"], j
        pl = j["docs"][0]
        assert pl["state"] == "soon" and pl["has_file"] and pl["filename"] == "pl cert.pdf" and pl["created_by"] == MEMBER
        assert j["supplier"]["docs"]["worst"] == "soon" and j["supplier"]["docs"]["soon"] == 1
        past = (today - timedelta(days=3)).isoformat()
        r = m.post(base, json={"kind": "chas", "expires_on": past}, headers=H)
        assert r.status_code == 200 and r.get_json()["supplier"]["docs"]["worst"] == "expired"
        chas = [d for d in r.get_json()["docs"] if d["kind"] == "chas"][0]
        assert chas["state"] == "expired" and not chas["has_file"]

        # refused: a viewer, a bad file type, dates in the wrong order, "Other" with no name
        assert v.post(base, json={"kind": "chas"}, headers=H).status_code == 403
        r = m.post(base, data={"kind": "iso9001", "file": (io.BytesIO(b"MZ"), "virus.exe")}, headers=H, content_type="multipart/form-data")
        assert r.status_code == 400 and "can't be added" in r.get_json()["error"]
        r = m.post(base, json={"kind": "iso9001", "issued_on": "2027-05-01", "expires_on": "2027-04-01"}, headers=H)
        assert r.status_code == 400 and "before the issue date" in r.get_json()["error"]
        assert m.post(base, json={"kind": "other"}, headers=H).status_code == 400
        assert v.patch(f"{base}/{chas['id']}", json={"expires_on": "2030-01-01"}, headers=H).status_code == 403
        assert v.delete(f"{base}/{chas['id']}", headers=H).status_code == 403

        # the file downloads for the team only, as an attachment
        f = v.get(f"{base}/{pl['id']}/file")
        assert f.status_code == 200 and f.data == pdf and "attachment" in f.headers["Content-Disposition"]
        assert f.headers["X-Content-Type-Options"] == "nosniff"
        assert x.get(f"{base}/{pl['id']}/file").status_code in (403, 404)
        assert x.get(base).status_code in (403, 404)
        assert m.get(f"{base}/{chas['id']}/file").status_code == 404, "no file on that one"

        # the list shows the summary; the Message centre warns the person who added them
        lst = o.get("/api/team/suppliers").get_json()
        row = [s for s in lst["suppliers"] if s["id"] == sid][0]
        assert row["docs"]["expired"] == 1 and row["docs"]["soon"] == 1 and row["docs"]["text"] == "1 expired"
        keys = [n["key"] for n in messages_bp.collect(get_db_connection(), MEMBER) if n["key"].startswith("supdoc:")]
        assert keys == [f"supdoc:{chas['id']}:expired:{past}", f"supdoc:{pl['id']}:soon:{soon}"], keys
        assert not [n for n in messages_bp.collect(get_db_connection(), OWNER) if n["key"].startswith("supdoc:")]

        # renewing the CHAS date clears its warning; removing the file keeps the details
        later = (today + timedelta(days=200)).isoformat()
        r = m.patch(f"{base}/{chas['id']}", json={"expires_on": later}, headers=H)
        assert r.status_code == 200 and r.get_json()["supplier"]["docs"]["expired"] == 0
        r = m.patch(f"{base}/{pl['id']}", data={"remove_file": "1", "notes": "Asked for renewal"}, headers=H,
                    content_type="multipart/form-data")
        j = r.get_json()
        doc = [d for d in j["docs"] if d["id"] == pl["id"]][0]
        assert not doc["has_file"] and doc["notes"] == "Asked for renewal" and doc["cover"] == "£5m" and doc["updated_by"] == MEMBER
        keys = [n["key"] for n in messages_bp.collect(get_db_connection(), MEMBER) if n["key"].startswith("supdoc:")]
        assert keys == [f"supdoc:{pl['id']}:soon:{soon}"], keys
        with conn.cursor() as cur:
            cur.execute("SELECT action FROM team_audit_log WHERE team_id = %s AND action LIKE 'supplier.doc%%' ORDER BY id", (team_id,))
            acts = [a for (a,) in cur.fetchall()]
        conn.commit()
        assert acts == ["supplier.doc_added", "supplier.doc_added", "supplier.doc_renewed"], acts

        # the quote comparison shows whether the supplier's documents are current
        with conn.cursor() as cur:
            cur.execute("INSERT INTO team_rfqs (team_id, title, created_by, status) VALUES (%s, %s, %s, 'sent') RETURNING id",
                        (team_id, f"QA docs request {RUN}", MEMBER))
            rid = cur.fetchone()[0]
            cur.execute("INSERT INTO team_rfq_recipients (rfq_id, team_supplier_id, token, status, sent_by) "
                        "VALUES (%s, %s, %s, 'quoted', %s) RETURNING id", (rid, sid, uuid.uuid4().hex, MEMBER))
            rc = cur.fetchone()[0]
            cur.execute("INSERT INTO team_rfq_quotes (recipient_id, version, total, currency, vat) VALUES (%s, 1, 1200, 'GBP', 'excl')", (rc,))
        conn.commit()
        det = m.get(f"/api/team/rfqs/{rid}").get_json()
        assert det["comparison"][0]["docs"]["worst"] == "soon" and det["comparison"][0]["docs"]["total"] == 2, det["comparison"]

        # removed for everyone; another team can't touch it
        assert x.delete(f"{base}/{pl['id']}", headers=H).status_code in (403, 404)
        r = m.delete(f"{base}/{pl['id']}", headers=H)
        assert r.status_code == 200 and [d["id"] for d in r.get_json()["docs"]] == [chas["id"]]
        assert m.delete(f"{base}/{pl['id']}", headers=H).status_code == 404
        print("test_team_supplier_docs API: ok")
    finally:
        conn.rollback()
        pat = f"zz_sd_{RUN}_%"
        with conn.cursor() as cur:
            for t in (team_id, other_team):
                if t:
                    cur.execute("DELETE FROM teams WHERE id = %s", (t,))
            for tbl in ("user_messages", "message_state", "users"):
                cur.execute(f"DELETE FROM {tbl} WHERE username LIKE %s", (pat,))
        conn.commit()
        conn.close()


def main():
    test_pure()
    try:
        from tender_app.db import get_db_connection
        get_db_connection().close()
    except Exception as ex:
        print("SKIP API part (no database):", ex)
        return
    run_api()


if __name__ == "__main__":
    main()
