""""Download draft (Word + PDF)": word counts under each answer, and the PDF of a just-paid Word file is not charged again. No network, no Docker.
Run: python tests/draft_word_pdf_test.py"""
from __future__ import annotations

import base64
import io
import json
import os
import struct
import sys
import time
import zipfile
import zlib
import xml.dom.minidom

os.environ["ENABLE_SCHEDULERS"] = "0"
os.environ["ENABLE_EMAIL_SCHEDULER"] = "0"
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import server  # noqa: E402

STORE = {}
SIGN = {}


class Cur:
    def __init__(self):
        self._one = None
        self._all = []

    def execute(self, sql, params=None):
        s = " ".join(str(sql).split()).lower()
        self._one, self._all = None, []
        if "select role from users" in s:
            self._one = ("member",)
        elif "select balance" in s or ("from credit_wallet" in s and "select" in s):
            self._one = (500,)
        elif "from brand_kits" in s:
            k = STORE.get((params[0], params[1])) or STORE.get((params[0], 0))
            self._one = (k,) if k else None
        elif "insert into brand_kits" in s:
            STORE[(params[0], params[1])] = params[2]
        elif s.startswith("select") and "from bid_signoffs" in s:
            self._all = [(k[2], v, "2026-11-17 10:00:00") for k, v in SIGN.items() if k[0] == params[0] and k[1] == params[1]]
        elif "insert into bid_signoffs" in s:
            SIGN[(params[0], params[1], params[2])] = params[3]
        elif "delete from bid_signoffs" in s:
            SIGN.pop((params[0], params[1], params[2]), None)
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
pbp._get_db = lambda: Conn()
import tender_app.credits as credits  # noqa: E402
import tender_app.metering as metering  # noqa: E402
CHARGES = []
metering.consume_credits = lambda conn, user, cost, reason, ref_id="": CHARGES.append(reason) or 500
credits.refund_credits = lambda conn, user, amount, reason, ref_id="": 500
credits.get_balance = lambda conn, user: 500

app = server.create_app()
app.testing = True
client = app.test_client()
with client.session_transaction() as s:
    s["logged_in"] = True
    s["username"] = "zz_draft_test"
    s["last_activity"] = time.time()
    s["csrf_token"] = "t"
H = {"X-CSRF-Token": "t"}
n = 0


def ok(c, m):
    global n
    n += 1
    assert c, "FAILED: " + m


from tender_app.bid_writer import word_count_label, answer_words  # noqa: E402

ok(word_count_label({"response": "one two three", "word_limit": 1000}) == "3 / 1,000 words", "limit label")
ok(word_count_label({"response": "a b c d", "word_limit": 3}).endswith("over the limit"), "over the limit")
ok(word_count_label({"response": "a b", "budget_words": 700}) == "2 words (target about 700)", "budget label")
ok(word_count_label({"response": "We name [NEEDS INPUT: name of contract lead] here"}) == "4 words", "a tag counts as one word")

ANSWER = " ".join(["word"] * 650)
BID = {"cover_letter": {"content": "Dear Team,\n\nWe submit our bid."},
       "itt_question_responses": [{"question_number": "Q4", "question_text": "Submission and compliance",
                                   "response": ANSWER + " end.", "word_limit": 1000}]}
EXP = {"title": "Milton Keynes College Security", "authority": "Milton Keynes College", "company_name": "M A SECURITY",
       "bid_response": BID, "checklist": [], "clarifications": [], "bid_key": "mk-1"}

# Word draft: the count sits under the answer
r = client.post("/api/download-proposal", headers=H, json=EXP)
ok(r.status_code == 200, "docx %s" % r.status_code)
doc = zipfile.ZipFile(io.BytesIO(r.data)).read("word/document.xml").decode()
ok("651 / 1,000 words" in doc, "word count in the Word draft")

# Final export: the counts stay (buyers often ask bidders to state them)
r = client.post("/api/download-proposal", headers=H, json={**EXP, "final_export": True})
ok(r.status_code == 200, "final export %s" % r.status_code)
ok("651 / 1,000 words" in zipfile.ZipFile(io.BytesIO(r.data)).read("word/document.xml").decode(), "count in a final export")

# Charges: a lone PDF is charged; Word then paired PDF is charged once; the pairing is used once only
CHARGES.clear()
r = client.post("/api/download-proposal-pdf", headers=H, json={**EXP, "paired": True})
ok(r.status_code == 200 and len(CHARGES) == 1, "a paired PDF without a paid Word file is charged: %s" % CHARGES)
CHARGES.clear()
r1 = client.post("/api/download-proposal", headers=H, json={**EXP, "with_pdf": True})
r2 = client.post("/api/download-proposal-pdf", headers=H, json={**EXP, "paired": True})
ok(r1.status_code == 200 and r2.status_code == 200 and len(CHARGES) == 1, "Word + PDF is one charge: %s" % CHARGES)
r3 = client.post("/api/download-proposal-pdf", headers=H, json={**EXP, "paired": True})
ok(r3.status_code == 200 and len(CHARGES) == 2, "the pairing is used once: %s" % CHARGES)
# another bid's PDF does not ride on this Word file
CHARGES.clear()
client.post("/api/download-proposal", headers=H, json={**EXP, "with_pdf": True})
client.post("/api/download-proposal-pdf", headers=H, json={**EXP, "bid_key": "other", "paired": True})
ok(len(CHARGES) == 2, "another bid is charged: %s" % CHARGES)

# the PDF carries the count too
import pymupdf  # noqa: E402
text = "".join(p.get_text() for p in pymupdf.open(stream=r2.data, filetype="pdf"))
ok("651 / 1,000 words" in text, "word count in the PDF draft")

print(f"draft_word_pdf_test: {n} checks passed")
