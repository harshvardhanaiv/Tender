"""Client review 14 Dec: answers that point at each other, and the Bid response stream dropping after 2-3 minutes.

Run: python tests/review_14dec_test.py
"""
import os
import sys
import threading
import time

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from tender_app import bid_writer as bw  # noqa: E402
from tender_app.stream_keepalive import keepalive, PING  # noqa: E402

PASSED = 0


def ok(cond, msg):
    global PASSED
    assert cond, msg
    PASSED += 1


# 1. Cross-references between answers are found; the answer's own number, dates and the buyer's sections are not
cr = bw.cross_references
ok(cr("Our named contract lead, as set out in Q1, will manage it.", "2") == ["as set out in Q1"], "as set out in Q1")
ok(cr("See our response to Question 3 for mobilisation.", "2"), "see our response to question 3")
ok(cr("Please refer to Q4.", "2") and cr("our answer to Q5 gives the detail", "2"), "refer to Q4 / our answer to Q5")
ok(cr("This is detailed elsewhere in this bid.", "2"), "elsewhere in this bid")
ok(not cr("Question 2 asks for our approach, set out in Q2 below.", "2"), "its own question number is not a reference")
ok(not cr("We meet section 4 of the specification and start in Q1 2027.", "2"), "buyer's section and a quarter are not")
ok(not cr("See Appendix: Case Study 1.", "2"), "appendix pointers stay allowed")

# 2. The prompts no longer ask the writer to cross-refer, and say why
q = {"number": "2", "text": "Describe your account management.", "budget_words": 300}
p = bw.question_prompt(q, title="T", authority="B", company="C", tender_dissection="", clarifications_block="",
                       company_data="Contract lead: Jane Smith, Operations Director", company_context="", answer_bank="",
                       winning_bids="", other_questions=[{"number": "1", "text": "Who leads?"}, q])
ok("cross-refer instead" not in p and "refer to that question instead" not in p, "old cross-refer instruction gone")
ok("never refer to them" in p and "scored on its own" in p, "each answer must stand alone")
ok('"see section 4")' not in bw.GROUNDING_RULES, "grounding rule 19 no longer suggests 'see section 4'")

# 3. write_question rewrites an answer that points elsewhere, once, and keeps the rewrite only if it is better
calls = []


def fake(reply_first, reply_fix):
    def call(system, user, max_tokens):
        calls.append(user)
        return reply_fix if "YOUR ANSWER SO FAR" in user else reply_first
    return call


first = '{"response": "Our named contract lead, as set out in Q1, will run the account. We meet monthly.", "placeholders_used": []}'
fixed = '{"response": "Jane Smith, our Operations Director, will run the account. We meet monthly.", "placeholders_used": []}'
calls.clear()
out = bw.write_question(fake(first, fixed), q, p)
ok(out["response"].startswith("Jane Smith") and len(calls) == 2, f"rewritten to stand alone ({out['response']!r})")
ok('"as set out in Q1"' in calls[1], "the rewrite is told which reference to remove")
calls.clear()
out = bw.write_question(fake(first, '{"response": "As set out in Q1, see Q3 too, and"}'), q, p)
ok("as set out in Q1" in out["response"], "a worse or cut-off rewrite is not used")
calls.clear()
out = bw.write_question(fake(fixed, fixed), q, p)
ok(len(calls) == 1, "a standalone answer costs no extra call")

# 4. The QA gate lists a reference that is still there
bid = {"itt_question_responses": [{"question_number": "2", "response": "Our lead, as set out in Q1, will run it."}]}
issues = bw.qa_gate(bid)["issues"]
ok(any(i["check"] == "cross_reference" and i["severity"] == "P1" for i in issues), "QA gate flags the cross-reference")

# 5. The stream sends a ping while the generator is silent, passes items through, and raises its errors
def slow():
    yield "a\n"
    time.sleep(0.35)
    yield "b\n"


got = list(keepalive(slow, every=0.1))
ok(got[0] == "a\n" and got[-1] == "b\n" and got.count(PING) >= 2, f"pings while silent ({got})")


def boom():
    yield "a\n"
    raise ValueError("x")


try:
    list(keepalive(boom, every=0.1))
    ok(False, "error not raised")
except ValueError:
    ok(True, "the generator's error reaches the server")

# 6. Closing the stream (browser gone) closes the generator at its next yield, so its refund code still runs
closed = threading.Event()


def gen():
    try:
        yield "1\n"
        time.sleep(0.2)
        yield "2\n"
        yield "3\n"
    except GeneratorExit:
        closed.set()
        raise


s = keepalive(gen, every=0.05)
ok(next(s) == "1\n", "first item")
s.close()
ok(closed.wait(2), "the generator saw GeneratorExit after the browser left")

# 7. contextvars set by the request reach the worker thread
import contextvars  # noqa: E402
cv = contextvars.ContextVar("cv", default="unset")
cv.set("user-provider")


def read_cv():
    yield cv.get()


ok(list(keepalive(read_cv)) == ["user-provider"], "context variables reach the worker")

print(f"{PASSED} passed")
