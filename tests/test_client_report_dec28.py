"""Client report v2 of 28 Dec 2026: clarification questions the documents answer (1) and the placeholder count of the Word
file (3). No AI service and no database. Run: python tests/test_client_report_dec28.py"""
import io
import json
import re
import sys
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from tender_app import clarify_facts  # noqa: E402
from tender_app.bid_release4 import group_placeholders, open_item  # noqa: E402
from tender_app.bid_writer import PLACEHOLDER_RE  # noqa: E402
from tender_app.clarify_last_check import CONFIRM_UNDERSTANDING, last_check  # noqa: E402

DOCS = [{"name": "ITT", "chunks": [
    (None, "2", "Variant Bids The Council will not accept variant bids. Evaluation Process follows."),
    (None, "3", "Where the pricing of a Tender is considered abnormally low, the Council reserves the right to reject the Tender."),
    (None, "4", "Lowest price x weighting as a percentage divided by the Bidder's price. The start date is 1 March 2027."),
    (None, "5", "All operatives, managers and subcontractors must hold an enhanced DBS check before starting on site.")]}]


def reply(*results):
    asked = []

    def ask(prompt):
        asked.append(prompt)
        return json.dumps({"results": list(results)})
    ask.asked = asked
    return ask


def part(quote, asks="x"):
    return {"asks": asks, "quote": quote, "where": "ITT, section 2"}


def test_an_answered_question_is_not_asked():
    ask = reply({"id": 0, "parts": [part("The Council will not accept variant bids.")], "ask": ""})
    got = last_check([{"question": "Are variant bids allowed?"}], DOCS, ask)
    assert not got["kept"] and "will not accept variant bids" in got["answered"][0]["answer"] and got["answered"][0]["answered_in"]
    assert "reserves the right to reject" in ask.asked[0], "the whole of the documents is read, not a few passages"


def test_a_refusal_of_variant_bids_answers_the_whole_question():
    from tender_app.clarify_accuracy import drop_stated_facts
    q = {"question": "Are variant or alternative bids allowed, and if so how are they evaluated against the base bid?",
         "issue": "The position on variants is not stated or unclear."}
    kept, dropped = drop_stated_facts([q], DOCS)
    assert not kept and "will not accept variant bids" in dropped[0]["answer"]
    allowed = [{"name": "ITT", "chunks": [(None, "2", "Variant bids are welcome beside a compliant bid.")]}]
    assert drop_stated_facts([q], allowed)[0] == [q], "when they are allowed, how they are scored is worth asking"


def test_a_made_up_answer_removes_nothing():
    for quote in ("The Council welcomes variant bids at any time from everyone.", "", "variant"):
        got = last_check([{"question": "Are variant bids allowed?"}], DOCS, reply({"id": 0, "parts": [part(quote)], "ask": ""}))
        assert [q["question"] for q in got["kept"]] == ["Are variant bids allowed?"], quote


def test_only_the_missing_part_is_asked():
    q = {"question": "What is the price formula, how are abnormally low tenders handled and how are ties broken?"}
    got = last_check([q], DOCS, reply({"id": 0, "ask": "How will the Council separate two bids with the same total score?", "parts": [
        part("Lowest price x weighting as a percentage"), part("the Council reserves the right to reject the Tender"), part("")]}))
    assert got["kept"][0]["question"] == "How will the Council separate two bids with the same total score?" and got["narrowed"] == 1
    assert got["kept"][0]["original_question"].startswith("What is the price formula")


def test_no_question_asks_to_confirm_our_understanding():
    words = "Please confirm our understanding that enhanced DBS checks cover all operatives."
    assert not last_check([{"question": words}], DOCS, None)["kept"], "without the AI it is still not sent"
    got = last_check([{"question": words}], DOCS, reply({"id": 0, "parts": [part("")], "ask": "Will the Council accept existing DBS checks?"}))
    assert got["kept"][0]["question"] == "Will the Council accept existing DBS checks?"
    again = reply({"id": 0, "parts": [part("")], "ask": "Is it correct that checks apply to all?"})
    assert not last_check([{"question": words}], DOCS, again)["kept"], "a rewrite in the same words is not used"
    got = last_check([{"question": "Please confirm that parking is free."}], DOCS, None)
    assert got["kept"][0]["question"] == "Please confirm whether parking is free."
    assert not CONFIRM_UNDERSTANDING.search("Please confirm whether subcontracting is allowed.")
    assert "confirm our understanding that <" not in clarify_facts.VERIFY_PROMPT


def test_a_contradiction_and_a_failed_check_are_kept():
    f1 = {"question": "The ITT is issued on 19 December, after the return date of 18 December. Which applies?", "origin": "contradiction"}

    def broken(_p):
        raise RuntimeError("busy")
    got = last_check([f1, {"question": "What is the start date?"}], DOCS, broken)
    assert len(got["kept"]) == 2 and not got["by_model"]
    assert last_check([{"question": "a?"}], [], broken)["kept"], "a run on the notice alone"


def test_every_slice_of_a_long_pack_is_read():
    long = [{"name": "Spec", "chunks": [(None, "1", "filler words here " * 15000)]}] + DOCS
    def ask(prompt):
        hit = "will not accept variant bids" in prompt.split("THE DOCUMENTS:")[1]
        return json.dumps({"results": [{"id": 0, "parts": [part("The Council will not accept variant bids." if hit else "")], "ask": "Are variants allowed?"}]})
    got = last_check([{"question": "Are variant bids allowed?"}], long, ask)
    assert not got["kept"], got["kept"]


def test_the_word_to_do_list_does_not_repeat_the_placeholders():
    tags = ["[CONFIRM: ISO 9001 is held]", "[NEEDS INPUT: name]", "[CONFIRM: ISO 9001 is held]"]
    rows = group_placeholders([{"section": "Team", **open_item(t)} for t in tags])
    assert [r["tag"] for r in rows] == ["ISO 9001 is held x 2", "name"] and not PLACEHOLDER_RE.search(json.dumps([r["tag"] for r in rows])[1:-1])
    assert rows[0]["action"].startswith("Check") and rows[1]["action"].startswith("Fill")


def test_a_long_placeholder_is_counted():
    assert len(PLACEHOLDER_RE.findall("[CONFIRM: " + "the bidder agrees " * 40 + "] [1] [x] [link](http://x) [NEEDS INPUT]")) == 2


def test_the_word_file_holds_what_the_page_counts():
    server = (Path(__file__).resolve().parent.parent / "server.py").read_text(encoding="utf-8")
    todo = server.split('add_heading("Appendix C: Placeholder Summary')[1].split("if final_export:")[0]
    assert "_open_item(m)" in todo and "[PLACEHOLDER" not in todo and "[NEEDS INPUT" not in todo


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn(); print("ok", name)
