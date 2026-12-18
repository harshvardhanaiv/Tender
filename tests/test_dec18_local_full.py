"""18 Dec local full test.

D3: a custom tender with Value left blank is saved as "—". Clarifications read that as a value: the page said
"Value excluding VAT: you entered —, but ... gives GBP 650,000" and a CRITICAL question asked the buyer which was right.
E4: the Generate button counted "Starting… 245 s" while "Before we write your bid" waited for an answer.
Run: python tests/test_dec18_local_full.py
"""
from __future__ import annotations

import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from tender_app import clarify_facts as cf  # noqa: E402
from tender_app import clarify_packs as cp  # noqa: E402


def _sheet(form_value):
    return cf.build_fact_sheet(None, {"value_ex_vat": [{"value": "GBP 650,000", "source": "ITT p4"}]},
                               {"source": "custom", "estimated_value_eur": form_value})


def test_blank_marks():
    for v in ("—", "-", "–", " — ", "0", "0.00", "£0", "GBP 0", "€ 0", ""):
        assert cf.is_blank_mark(v), v
    for v in ("GBP 650,000", "£10", "100", "5 Feb 2027", "2027-02-05", "TBC 2027"):
        assert not cf.is_blank_mark(v), v
    print("ok: dash and zero are blank; real values are not")


def test_blank_value_is_no_clash_and_no_question():
    for blank in ("—", "-", "0", "£0", None, ""):
        sheet = _sheet(blank)
        assert cf.form_clashes(sheet) == [], (blank, cf.form_clashes(sheet))
        assert not (sheet.get("value_ex_vat") or {}).get("conflict"), blank
        qs = [q for q in cp.fact_conflict_questions(sheet) if "value" in q["question"].lower()]
        assert qs == [], (blank, qs)
        vals = [v["value"] for v in (sheet.get("value_ex_vat") or {}).get("values") or []]
        assert vals == ["GBP 650,000"], vals
    print("ok: a blank Value gives no clash note and no question")


def test_a_typed_value_still_clashes():
    sheet = _sheet("£500,000")
    assert sheet["value_ex_vat"]["conflict"]
    assert any("you entered" in c for c in cf.form_clashes(sheet)), cf.form_clashes(sheet)
    print("ok: a real typed value that differs is still shown")


def test_the_ai_is_not_told_a_dash_is_the_value():
    src = open(os.path.join(ROOT, "server.py"), encoding="utf-8").read()
    assert re.search(r"if clarify_facts\.is_blank_mark\(value\):\s*\n(?:\s*#.*\n)*\s*value = \(\"not entered", src)
    print("ok: the tender header says the value was not entered")


def test_generate_button_says_it_is_waiting():
    run = open(os.path.join(ROOT, "web/js/app/29-bid-run.js"), encoding="utf-8").read()
    i_wait = run.index("b.textContent = BID_WAIT_MARK")
    i_box = run.index('"Before we write your bid",')
    i_reset = run.index("_bidClickAt = Date.now();\n      _busyBtns")
    assert i_wait < i_box < i_reset, "label set before the box, count restarted after it"
    # the busy label is put back after a cancel, whichever of the two it shows
    assert "if (busy(b)) { b.disabled = false; b.textContent = orig[i]; }" in run
    css = open(os.path.join(ROOT, "web/css/styles/04-analysis-docs.css"), encoding="utf-8").read()
    assert ".modal--dialog { max-height: calc(100vh - 56px)" in css
    print("ok: the button says it is waiting; the box fits a short screen")


if __name__ == "__main__":
    test_blank_marks()
    test_blank_value_is_no_clash_and_no_question()
    test_a_typed_value_still_clashes()
    test_the_ai_is_not_told_a_dash_is_the_value()
    test_generate_button_says_it_is_waiting()
    print("ALL PASSED")
