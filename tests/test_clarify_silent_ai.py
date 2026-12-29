"""29 Dec 2026: on Tessa's documents every AI reply to the clarification questions was unreadable. The run said "0 failed",
showed the 7 built-in checks as the whole result and kept the 6 credits. A reply that cannot be used is asked for again;
what still fails is counted, shown, and the charge goes back. Real database, stub AI.
Run: python tests/test_clarify_silent_ai.py"""
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_clarify_c2_endpoint as ep  # noqa: E402
from tender_app import clarify_packs as cp  # noqa: E402

U = "zz_clarify_silent_probe"
Q1 = {"heading": "Contract and risk", "question": "What is the liquidated damages rate?", "source": [{"doc": "ITT"}]}
Q2 = {"heading": "Contract and risk", "question": "What is the defects period?", "source": [{"doc": "ITT"}]}
CUT = json.dumps({"questions": [Q1, Q2]})[:-60]  # the second question stops half way


def test_read_reply():
    why = lambda raw, kind="pack": cp.read_reply(raw, kind)[1]  # noqa: E731
    assert why("") == why(None) == why("  \n") == "blank"
    assert why("I am sorry, I cannot help with that.") == "not JSON"
    assert why("{}") == why('{"answer": 1}') == "no question list"
    assert why('{"questions": [], "nothing_to_ask": []}') == "empty"
    assert why('{"questions": [], "missing_documents": []}', "contradiction") == "", "no contradiction found is an answer"
    assert why('{"questions": [], "nothing_to_ask": ["Social value"]}') == ""
    assert why("```json\n" + json.dumps({"questions": [Q1]}) + "\n```") == ""
    assert cp.read_reply(json.dumps([Q1]))[0]["questions"] == [Q1], "a bare list is a list of questions"
    data, reason = cp.read_reply(CUT)
    assert reason == "cut off" and data["questions"] == [Q1], (reason, data)
    print("ok: a blank, cut-off or unreadable reply is told from 'nothing to ask'")


def run(answer):
    """answer(kind, attempt number, prompt) -> the raw reply"""
    seen: dict = {}

    def ask(prompt):
        base = prompt.split("\n\nYour previous reply")[0]
        seen[base] = seen.get(base, 0) + 1
        return answer("pack" if prompt.startswith(cp.GENERATOR) else "contradiction", seen[base], prompt)
    out = cp.generate(ask, tender_context="T", known_facts="", packs=["works"], documents_received=["ITT"], sheet={},
                      slice_contexts=["PART-A", "PART-B"])
    return out, sorted(seen.values())


def test_generate():
    good = json.dumps({"questions": [Q1]})
    none = '{"questions": [], "missing_documents": []}'
    r, tries = run(lambda k, n, p: none if k != "pack" else "" if n == 1 else good)
    assert (r["failed"], r["incomplete"], r["answered"]) == (0, 0, 4) and tries == [1, 2, 2, 2, 2], (r, tries)
    r, tries = run(lambda k, n, p: none if k != "pack" else "")
    assert (r["failed"], r["answered"]) == (4, 0) and tries == [1, 3, 3, 3, 3] and r["error"].status_code == 503
    prompts = []
    r, _ = run(lambda k, n, p: none if k != "pack" else (prompts.append(p), CUT)[1])
    assert (r["failed"], r["incomplete"], r["answered"]) == (0, 4, 4) and len(r["questions"]) == 4
    assert any("was cut off" in p for p in prompts), "the second try asks for a shorter reply"
    empty = '{"questions": [], "nothing_to_ask": []}'
    r, tries = run(lambda k, n, p: none if k != "pack" else empty if "PART-B" in p else good)
    assert (r["failed"], r["incomplete"]) == (0, 0) and tries == [1, 1, 1, 2, 2], "one part with nothing to ask is believed"
    r, _ = run(lambda k, n, p: none if k != "pack" else empty)
    assert r["answered"] == 0 and r["incomplete"] == 4, "every part empty is not an answer"
    print("ok: asked again up to three times; what still fails is counted")


def test_replies_stay_short():
    """Asked for "as many questions as needed", six of seven replies ran into the length limit."""
    assert [cp.per_reply(n) for n in (1, 3, 6, 12, 24)] == [8, 8, 6, 3, 3]
    many = json.dumps({"questions": [{**Q1, "question": f"What is item {i}?", "priority": "Critical" if i == 19 else "Medium"}
                                     for i in range(20)]})
    prompts = []
    r, _ = run(lambda k, n, p: (prompts.append((k, p)), many)[1])
    assert all("Return at most 8 questions" in p for k, p in prompts if k == "pack") and not any("no limit" in p for _, p in prompts)
    assert all("at most 6 findings" in p for k, p in prompts if k != "pack") and not any("{limit}" in p for _, p in prompts)
    assert len(r["questions"]) == 4 * 8 + 6, len(r["questions"])
    assert sum(q["priority"] == "Critical" for q in r["questions"]) == 5, "the most important ones are kept"
    print("ok: each request returns a handful of questions, the most important ones")


def test_false_contradictions():
    """The weightings that add up were sent to the buyer as Critical contradictions."""
    from tender_app.clarify_last_check import last_check
    docs = [{"name": "ITT", "kind": "document", "status": "read", "unit": "pages", "chunks": [
        (1, "5", "Quality 50%. Social Value 10%: quantitative 4%, qualitative 6%. Commercial 40%. Issue of ITT 19 December 2026."),
        (2, "6", "Deadline for receipt of tenders 18 December 2026.")]}]

    def qs():
        return [{"origin": "contradiction", "question": "Do the quality weightings sum to 50% as in the ITT?", "quote": "Quality 50%"},
                {"origin": "contradiction", "question": "The issue date is after the return deadline. Which dates apply?", "quote": "19 December"},
                {"origin": "contradiction", "question": "Which clarification deadline applies?", "from_facts": True},
                {"origin": "pack_check", "question": "Is a site visit offered?"}]
    asked = []

    def ask(prompt):
        asked.append(prompt)
        assert "Issue of ITT 19 December 2026" in prompt and "Which clarification deadline" not in prompt and "site visit" not in prompt
        return json.dumps({"results": [{"id": 0, "conflict": False, "matters": False, "reason": "They add up to 50%."},
                                       {"id": 1, "conflict": True, "matters": True, "reason": "x"}]})
    r = last_check(qs(), docs, ask)
    assert [q["question"][:12] for q in r["kept"]] == ["The issue da", "Which clarif", "Is a site vi"] and len(asked) == 1
    assert r["answered"][0]["answer"] == "Not a contradiction a bidder needs settled: They add up to 50%."
    assert len(last_check(qs(), docs, lambda p: "")["kept"]) == 4, "no answer from the AI removes nothing"
    print("ok: a contradiction that is not one is not sent; a real one stays")


def test_endpoint():
    server, sql = ep.server, ep.sql

    def clean():
        for t in ("analyses", "credit_lots", "credit_ledger", "credit_wallet", "users"):
            try:
                sql(f"DELETE FROM {t} WHERE username = %s", (U,))
            except Exception:
                pass

    def one(q):
        conn = ep.get_db_connection()
        cur = conn.cursor()
        cur.execute(q, (U,))
        row = cur.fetchone()
        cur.close()
        conn.close()
        return row[0]

    mode = {"v": "good"}

    def ai(system="", user="", **kw):
        if "You are a UK public-sector bid manager" in user[:200] and "QUESTIONS AND PASSAGES" not in user:
            if mode["v"] == "silent" or (mode["v"] == "part" and "## Contract and risk" not in user):
                return ""
        return ep.fake_ai(system=system, user=user, **kw)

    clean()
    sql("INSERT INTO users (username, email, role) VALUES (%s, %s, 'member')", (U, U + "@example.test"))
    conn = ep.get_db_connection()
    ep.grant_credits(conn, U, 50, "test", "silent")
    conn.close()
    server.fetch_tender_documents_and_extract = ep.fake_fetch
    server.call_chat_api = ai
    server._get_tender_details_dict = lambda *a, **k: {}
    c = server.create_app().test_client()
    with c.session_transaction() as s:
        s.update(logged_in=True, username=U, last_activity=time.time())
    token = c.get("/api/me").get_json()["csrf_token"]
    saved = "SELECT count(*) FROM analyses WHERE username = %s"
    balance = "SELECT balance FROM credit_wallet WHERE username = %s"

    def post(how, refresh):
        mode["v"] = how
        r = c.post("/api/analyse", headers={"X-CSRF-Token": token}, json={"company": "Acme Heat Ltd", "refresh": refresh, "tender": {
            "title": "School heat pumps", "source": "find_tender", "resource_id": "zz-silent-1", "cpv_codes": "45331000",
            "contracting_authority": "Sir Roger Manwood's School"}})
        return r.status_code, r.get_json()

    try:
        code, d = post("part", False)
        assert code == 200 and d["analysis"]["incomplete"]["refunded"] and d["credits_used"] == 0, (code, d.get("error"))
        assert d["analysis"]["incomplete"]["parts"] >= 1 and d["analysis"]["questions_table"], d["analysis"]["incomplete"]
        assert one(balance) == 50, "an incomplete run is not charged"
        code, d = post("good", False)
        assert code == 200 and not d.get("cached") and "incomplete" not in d["analysis"], "an incomplete result is not served again"
        assert one(balance) == 44 and one(saved) == 2
        code, d = post("silent", True)
        assert code >= 500 and "No credits were used" in d["error"] and "try again" in d["hint"], (code, d)
        assert one(balance) == 44 and one(saved) == 2, "a failed re-run is not charged and keeps the earlier result"
        code, d = post("good", True)
        assert code == 200 and one(saved) == 1 and one(balance) == 38, "a good re-run replaces the earlier results"
        print("ok: /api/analyse warns, returns the credits, and keeps the earlier result when a run fails")
    finally:
        clean()


if __name__ == "__main__":
    test_read_reply()
    test_generate()
    test_replies_stay_short()
    test_false_contradictions()
    test_endpoint()
    print("ALL PASSED")
