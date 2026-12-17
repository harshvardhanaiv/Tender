"""Live re-test 10.1 (17 Dec): every Summary came back with its eligibility list empty, so none was charged.

The compliance part's reply is read in the shapes a model gives it, and an explicit empty list is an answer (the
documents set none), not a failure. Only a reply with no eligibility at all marks the Summary incomplete.
"""
from __future__ import annotations

import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = open(os.path.join(ROOT, "server.py"), encoding="utf-8").read()


def _normalise():
    m = re.search(r"def _summary_part_normalise.*?\n(?=\ndef )", SRC, re.S)
    assert m, "_summary_part_normalise exists"
    ns = {"re": re, "json": json}
    exec(m.group(0), ns)  # noqa: S102 - our own source
    return ns["_summary_part_normalise"]


def test_eligibility_in_other_shapes():
    f = _normalise()
    assert f("compliance", {"eligibility": ["a"]})["eligibility"] == ["a"]
    assert f("compliance", {"compliance": {"eligibility": ["a", "b"]}})["eligibility"] == ["a", "b"]
    assert f("compliance", {"mandatory_requirements": ["x"]})["eligibility"] == ["x"]
    assert f("compliance", ["y"])["eligibility"] == ["y"]
    assert f("compliance", {"eligibility": {"insurance": ["PL 5m"], "accreditations": ["CHAS"]}})["eligibility"] == ["PL 5m", "CHAS"]
    assert f("compliance", {"eligibility": "- one\n- two"})["eligibility"] == ["one", "two"]
    assert f("compliance", {"eligibility": [{"requirement": "r1"}]})["eligibility"] == ["r1"]


def test_empty_list_is_an_answer_and_nothing_is_not():
    f = _normalise()
    assert f("compliance", {"eligibility": []}) == {"eligibility": []}
    assert "eligibility" not in f("compliance", {})
    assert "eligibility" not in f("compliance", {"note": "none"})
    assert f("compliance", None) == {}


def test_other_parts_untouched():
    f = _normalise()
    assert f("commercial", {"key_deadlines": {"submission": "x"}}) == {"key_deadlines": {"submission": "x"}}
    assert f("executive", {"overview": "o"}) == {"overview": "o"}
    assert f("technical", {"technical": {"scope_of_work": ["s"]}}) == {"scope_of_work": ["s"]}


def test_summary_marks_incomplete_only_without_an_answer():
    assert '("eligibility" in part) if k == "eligibility"' in SRC
    assert "max_tokens=2500" in SRC and "_summary_part_normalise(ag[\"key\"]" in SRC
    assert "gave no eligibility list; reply starts" in SRC


if __name__ == "__main__":
    for _name, _fn in list(globals().items()):
        if _name.startswith("test_") and callable(_fn):
            _fn()
            print("ok:", _name)
    print("ALL PASSED")
