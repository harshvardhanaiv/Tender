"""14 Dec re-check: the six bugs found by the local tests. No network, no database (fakes), no credits.
Run: python tests/recheck_14dec_test.py"""
from __future__ import annotations

import io
import os
import re
import sys
import tempfile
import time
import zipfile

os.environ["ENABLE_SCHEDULERS"] = "0"
os.environ["ENABLE_EMAIL_SCHEDULER"] = "0"
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

PASSED = 0


def ok(cond, msg):
    global PASSED
    assert cond, msg
    PASSED += 1


# ---- 1. A certificate on file is not called "only a policy" --------------------------------------------------------------
from tender_app import bid_release7 as r7  # noqa: E402

CERT = ("=== Company Context Document: QMS_ISO9001.pdf ===\nRegistration Certificate\n Certificate No.:\n  QC/IV/15/103332\n"
        "This is to certify that\nEXAMPLE LTD\nProvision of software development.\nISO 9001 : 2015\nQuality Management Systems\n"
        "Date of Initial Certification: 27/11/2025\nCertification Valid Until: 26/11/2028\n")
POLICY = "=== Company Context Document: isms.pdf ===\nInformation Security Policy\nISO 27001 information security policy\n"
ok(r7.confirm_certifications("EXAMPLE LTD holds ISO 9001:2015 certification.", CERT)[1] == 0, "the certificate PDF counts")
ok(r7.confirm_certifications("We hold ISO 27001 certification.", CERT)[1] == 1, "it proves ISO 9001 only, not ISO 27001")
ok(r7.confirm_certifications("We hold ISO 27001 certification.", POLICY + CERT)[1] == 1, "a policy beside a certificate is still a policy")
ok(r7.confirm_certifications("We hold ISO 27001 certification.",
                             "=== Company Context Document: c.pdf ===\nCertificate number 5\nWe are working towards ISO 27001\n")[1] == 1,
   "'working towards' on a certificate page is not the certificate")
ok(not r7.certificate_on_file("ISO 9001", "ISO 9001 quality policy, reviewed yearly"), "no certificate wording, no certificate")

# ---- 2. The company's own certificate is not a person to name --------------------------------------------------------------
from tender_app import key_people as kp  # noqa: E402

reqs = kp.role_requirements(["The supplier must hold a current ISO 9001 certificate",
                             "Cyber Essentials Plus certification is required",
                             "A named ISO 9001 lead auditor must be provided",
                             "All operatives must hold a CSCS card"])
ok(reqs == ["A named ISO 9001 lead auditor must be provided", "All operatives must hold a CSCS card"],
   "company certificates are left out, people asks stay: %s" % reqs)

# ---- Flask routes on a fake database ---------------------------------------------------------------------------------------
import server  # noqa: E402

PROFILES = [(1, "AIVHUB LTD", "{}", "AIVHUB LTD builds software."),
            (2, "CLARE HOUSE INDEPENDENT SCHOOL TRUST LIMITED", "{}", "A school trust.")]
DOCS = {}          # (table, id) -> [file_path, profile_id, username]
UPDATES = []
CHARGES = []
SIGN = {}


class Cur:
    def __init__(self):
        self._one, self._all = None, []

    def execute(self, sql, params=None):
        s = " ".join(str(sql).split()).lower()
        self._one, self._all = None, []
        if "select role from users" in s:
            self._one = ("member",)
        elif "select id, name, meta_json, profile_text from company_profiles" in s:
            self._all = list(PROFILES)
        elif s.startswith("select file_path from company_profile_documents"):
            d = DOCS.get(("company_profile_documents", params[0]))
            self._one = (d[0],) if d and d[1] == params[1] and d[2] == params[2] else None
        elif s.startswith("select file_path from user_documents"):
            d = DOCS.get(("user_documents", params[0]))
            self._one = (d[0],) if d and d[2] == params[1] else None
        elif s.startswith("update company_profile_documents") or s.startswith("update user_documents"):
            UPDATES.append((s.split()[1], params))
        elif s.startswith("select") and "from bid_signoffs" in s:
            self._all = [(k[2], v, "2026-12-14 10:00:00") for k, v in SIGN.items() if k[0] == params[0] and k[1] == params[1]]
        elif "from company_profiles" in s and "select 1" in s:
            self._one = (1,)

    def fetchone(self):
        return self._one

    def fetchall(self):
        return self._all

    def close(self):
        pass


class Conn:
    def cursor(self):
        return Cur()

    def commit(self):
        pass

    def rollback(self):
        pass

    def close(self):
        pass


server.get_db_connection = lambda *a, **k: Conn()
server.init_db = lambda: None
import tender_app.blueprints.profiles_bp as pbp  # noqa: E402
import tender_app.credits as credits  # noqa: E402
import tender_app.metering as metering  # noqa: E402

metering.consume_credits = lambda conn, user, cost, reason, ref_id="": CHARGES.append((cost, reason)) or 500
credits.refund_credits = lambda conn, user, amount, reason, ref_id="": 500
credits.get_balance = lambda conn, user: 500

app = server.create_app()
pbp._get_db = lambda: Conn()
client = app.test_client()
USER = "zz_recheck_14dec"
with client.session_transaction() as s:
    s["logged_in"] = True
    s["username"] = USER
    s["last_activity"] = time.time()
    s["csrf_token"] = "t"
H = {"X-CSRF-Token": "t"}

# ---- 3. Document dates are saved and read from the file ----------------------------------------------------------------------
tmp = tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf-8")
tmp.write("Certificate of registration\nDate of issue: 27/11/2025\nExpiry date: 26/11/2028\n")
tmp.close()
DOCS[("company_profile_documents", 12)] = [tmp.name, 2, USER]
DOCS[("user_documents", 7)] = [tmp.name, None, USER]

r = client.post("/api/company-profiles/2/documents/12/dates", headers=H, json={"issue_date": "2025-11-27", "expiry_date": "2028-11-26"})
ok(r.status_code == 200 and r.get_json()["ok"], "company document dates saved (%s %s)" % (r.status_code, r.data[:200]))
ok(UPDATES[-1] == ("company_profile_documents", ("2025-11-27", "2028-11-26", 12, USER)), "the row is updated: %s" % (UPDATES[-1],))
r = client.post("/api/user-documents/7/dates", headers=H, json={"issue_date": "", "expiry_date": "2028-11-26"})
ok(r.status_code == 200 and UPDATES[-1][0] == "user_documents", "a Global document's dates are saved too")
r = client.post("/api/company-profiles/1/documents/12/dates", headers=H, json={"expiry_date": "2028-11-26"})
ok(r.status_code == 404, "another company's document is refused (%s)" % r.status_code)
n = len(UPDATES)
r = client.post("/api/company-profiles/2/documents/12/dates", headers=H, json={"expiry_date": "26/11/2028"})
ok(r.status_code == 400 and len(UPDATES) == n, "a date that is not YYYY-MM-DD is refused")
r = client.post("/api/company-profiles/2/documents/12/dates", headers=H, json={"issue_date": "2028-01-01", "expiry_date": "2027-01-01"})
ok(r.status_code == 400 and "before" in r.get_json()["error"], "expiry before issue is refused")
r = client.post("/api/company-profiles/2/documents/12/auto-dates", headers=H)
j = r.get_json()
ok(r.status_code == 200 and j["ok"] and j["expiry_date"] == "2028-11-26", "auto-detect reads the file: %s" % j)
ok(len(UPDATES) == n, "auto-detect saves nothing by itself")
ok(client.post("/api/user-documents/7/auto-dates", headers=H).get_json()["ok"], "auto-detect for a Global document")
os.unlink(tmp.name)

# ---- 4. A final export refused for the sign-off list is not charged -------------------------------------------------------------
GOODA = "We will run the centre with a trained team, clear opening hours and a monthly review with the council. " * 4
S1 = {"itt_questions": [{"number": "1", "question_text": "About you", "weighting": "100%"}],
      "submission_deadline": {"date": "08/12/2099", "time": "12:00"},
      "required_submission_documents": [{"name": "DDQ", "kind": "form"}]}
RBID = {"itt_question_responses": [{"question_number": "1", "question_text": "About you", "response": GOODA,
                                    "weighting": "100%", "budget_words": 80}]}
EXPORT = {"title": "Centre", "authority": "Council", "company_name": "AIVHUB LTD", "profile_id": 1, "final_export": True,
          "bid_response": RBID, "dissection": S1, "bid_key": "bk14"}
CHARGES.clear()
r = client.post("/api/download-proposal", headers=H, json=EXPORT)
ok(r.status_code == 409 and r.get_json()["code"] == "SIGNOFF_REQUIRED", "the final export waits for the sign-off (%s)" % r.status_code)
ok(CHARGES == [], "and takes no credits: %s" % CHARGES)
for k in ("insurance", "declarations", "doc-ddq"):
    SIGN[(USER, "bk14", k)] = USER
r = client.post("/api/download-proposal", headers=H, json=EXPORT)
ok(r.status_code == 200 and [c[1] for c in CHARGES] == ["download_proposal"], "signed off: exported and charged once (%s %s)" % (r.status_code, CHARGES))

# ---- 5. A reopened draft keeps its own company name in the download --------------------------------------------------------------
CLARE = "CLARE HOUSE INDEPENDENT SCHOOL TRUST LIMITED"
DRAFT = {"title": "School catering", "authority": "Council", "company_name": CLARE, "profile_id": 1,
         "bid_response": {"document_title": f"Tender response from {CLARE}",
                          "itt_question_responses": [{"question_number": "1", "question_text": "About you",
                                                      "response": f"{CLARE} runs two schools."}]}}
r = client.post("/api/download-proposal", headers=H, json=DRAFT)
ok(r.status_code == 200, "draft downloads (%s)" % r.status_code)
xml = zipfile.ZipFile(io.BytesIO(r.data)).read("word/document.xml").decode("utf-8")
text = re.sub(r"<[^>]+>", "", xml)
ok("check this part" not in text and f"{CLARE} runs two schools" in text,
   "sent with the default company's id, the draft's own name stays")
r = client.post("/api/download-proposal", headers=H, json={**DRAFT, "bid_response": {"itt_question_responses": [
    {"question_number": "1", "question_text": "About you", "response": "AIVHUB LTD will deliver this."}]}})
text = re.sub(r"<[^>]+>", "", zipfile.ZipFile(io.BytesIO(r.data)).read("word/document.xml").decode("utf-8"))
ok("AIVHUB LTD will deliver" not in text and "check this part" in text, "another company's name is still replaced")

# ---- 6 and the export id: front-end checks ---------------------------------------------------------------------------------------
from tender_app.joined_files import joined_text  # noqa: E402

js = joined_text("app.js")
ok('fetch("/api/me", { cache: "no-store" })' in js, "the credit badge asks for a fresh balance")
ok('opts.cache === "no-store"' in js, "the shared-request cache lets a fresh request through")
ok("profile_id: bidExportProfileId()" in js and js.count("bidExportProfileId()") >= 3, "downloads send the draft's own company")

print(f"recheck 14 Dec: {PASSED} checks passed")
