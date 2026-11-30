"""AI output quality fixes (30 Nov 2026).  Run in the app container:  python tests/test_ai_quality_fixes.py

 - grounding: invented numbers / certifications in generated text are found and marked [CONFIRM]
 - answer bank: invented facts are retried once, then marked; clean answers pass untouched
 - cover letter addressee is a name, not a sentence
 - bid decision summary is cut at a sentence end
 - playbook: a user with a profile but no listed services never gets another company's service list
 - supplier summary: registration label and wording
"""
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
failures = 0


def check(name, cond):
    global failures
    if cond:
        print("PASS", name)
    else:
        failures += 1
        print("FAIL", name)


from tender_app.grounding import flag_ungrounded, ungrounded_claims  # noqa: E402
from tender_app.bid_release4 import addressee  # noqa: E402
from tender_app.bid_decision import _trim_sentences  # noqa: E402

PROFILE = "Northgate is a Leeds SME with ISO 9001 and Cyber Essentials Plus. We delivered a GBP 420k school extension for Leeds City Council in 2024. 62 staff."
bad = "70% of our workforce lives within 15 miles. We provided two work placements and our SMSTS trained staff run weekly walks."
claims = ungrounded_claims(bad, PROFILE)
check("invented percentage found", any("70" in c for c in claims))
check("invented number word found", any(c.lower() == "two" for c in claims))
check("invented certification found", any(c.upper() == "SMSTS" for c in claims))
good = "We hold ISO 9001 and Cyber Essentials Plus. We delivered a £420k school extension for Leeds City Council with a team of 62."
check("facts from the profile are not flagged", ungrounded_claims(good, PROFILE) == [])
check("420k matches GBP 420,000 written out", ungrounded_claims("a £420,000 contract", PROFILE) == [])
check("years are ignored", ungrounded_claims("since 2019", PROFILE) == [])
text, left = flag_ungrounded(bad, PROFILE)
check("flagged sentences carry [CONFIRM]", text.count("[CONFIRM") >= 2 and left)
check("clean text is unchanged", flag_ungrounded(good, PROFILE) == (good, []))

# addressee
check("sentence is not an addressee", addressee({"bid_addressee": "Victoria Moore (contact name on notice); tenders to be submitted by email to"}) == "Victoria Moore")
check("name and role kept", addressee({"bid_addressee": "Olha Brusniak, Project Officer, M.: +380 123456789"}) == "Olha Brusniak, Project Officer")
check("only a sentence gives empty", addressee({"bid_addressee": "tenders to be submitted by email to the council"}) == "")

# trimming
long = "First reason. " * 100
t = _trim_sentences(long, 1100)
check("cut at a sentence end", t.endswith(".") and len(t) <= 1100)
check("short text untouched", _trim_sentences("Short one.", 1100) == "Short one.")

# server pieces
import server  # noqa: E402
from tender_app.db import get_db_connection  # noqa: E402

app = server.create_app()
H = {"X-CSRF-Token": "t"}
U = "zz_aq_user"


def sql(q, a=()):
    c = get_db_connection(); cur = c.cursor(); cur.execute(q, a)
    r = cur.fetchall() if cur.description else None
    c.commit(); c.close(); return r


try:
    sql("DELETE FROM company_profiles WHERE username=%s", (U,))
    pid = sql("INSERT INTO company_profiles (username,name,profile_text,meta_json,is_default) VALUES (%s,%s,%s,%s,true) RETURNING id",
              (U, "Northgate", PROFILE, "{}"))[0][0]
    cl = app.test_client()
    with cl.session_transaction() as s:
        s.update(logged_in=True, username=U, email=f"{U}@test.invalid", last_activity=time.time(), csrf_token="t")

    calls = []
    real = server.call_chat_api

    def fake(**k):
        calls.append(k)
        return bad if len(calls) == 1 else "We run a documented health and safety system across every project."

    server.call_chat_api = fake
    try:
        r = cl.post("/api/answer-bank/generate", json={"question": "Describe your approach to social value.", "profile_id": pid}, headers=H)
        d = r.get_json()
        check("answer bank retried once after invented facts", len(calls) == 2 and "previous draft" in calls[1]["user"])
        check("retry result is clean and unflagged", d["ok"] and "[CONFIRM" not in d["answer"] and d["unverified"] == [])
        check("fact rule is in the prompt", "STRICT FACT RULE" in calls[0]["system"])
        calls.clear()
        server.call_chat_api = lambda **k: (calls.append(k) or bad)
        d = cl.post("/api/answer-bank/generate", json={"question": "Describe social value.", "profile_id": pid}, headers=H).get_json()
        check("still-invented facts are marked, not hidden", "[CONFIRM" in d["answer"] and d["unverified"])
    finally:
        server.call_chat_api = real

    from tender_app.blueprints.suppliers_bp import _resolve_seller_services
    with app.test_request_context("/"):
        from flask import session
        session["username"] = U
        conn = get_db_connection()
        ctx, services = _resolve_seller_services(conn.cursor(), conn)
        conn.close()
    check("profile without services never gets the foreign default list", services and not any("Surge" in x or "PMO" in x for x in services))
    check("services come from the user's own profile text", any("Leeds" in x or "Northgate" in x for x in services))
finally:
    try:
        sql("DELETE FROM company_profiles WHERE username=%s", (U,))
    except Exception:
        pass

print("failures:", failures)
sys.exit(1 if failures else 0)
