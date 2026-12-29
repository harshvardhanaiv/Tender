"""The AI repeated one declaration for 195 lines in a paid bid (live, 29 Dec 2026, P1). Run: python tests/test_bid_declarations.py"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from tender_app.bid_declarations import tidy_declarations  # noqa: E402

KINDS = ["grant body", "group", "contractor", "associate company", "supplier", "service provider", "partner", "licensor", "sister company",
         "holding company", "dormant company", "charity", "trust", "lender"]
LOOP = "[CONFIRM: the bidder will confirm whether it has any interest in any organisation that may be a {}]"
REAL = ["[CONFIRM: the bidder is not excluded for non-payment of taxes or social security contributions]",
        "[CONFIRM: the bidder is not excluded for grave professional misconduct]", "[CONFIRM: the bidder has no conflict of interest]"]


def bid(lines):
    return {"declarations": {"content": "\n".join(lines)}, "all_placeholders": [{"placeholder_text": x} for x in dict.fromkeys(lines)] + [{"placeholder_text": "[NEEDS INPUT: name]"}]}


def test_a_runaway_list_is_said_once():
    b = bid(REAL + [LOOP.format(k) for k in KINDS for _ in range(5)])
    assert tidy_declarations(b, only_runaway=True) is True
    assert b["declarations"]["content"].split("\n") == REAL + ["[CONFIRM: the bidder will confirm whether it has any interest in any organisation]"]
    assert [a["placeholder_text"] for a in b["all_placeholders"]] == REAL + ["[NEEDS INPUT: name]"]
    assert tidy_declarations(b, only_runaway=True) is False, "a second pass changes nothing"


def test_real_exclusion_grounds_are_never_lost():
    offences = ["bribery", "fraud", "theft", "money laundering", "terrorism", "modern slavery", "tax evasion", "corruption"]
    lines = [f"[CONFIRM: the bidder has not been convicted within the last five years of the offence of {o}]" for o in offences]
    b = bid(lines)
    assert tidy_declarations(b) is False
    b = bid(lines * 3)
    tidy_declarations(b)
    assert b["declarations"]["content"].split("\n") == lines, "said once each, all kept"
    many = [f"[CONFIRM: the bidder has not been convicted within the last five years of the offence numbered {i}]" for i in range(30)]
    assert tidy_declarations(bid(many)) is False, "a long list without repeats is not a loop"


def test_the_said_once_line_does_not_stop_half_way():
    ends = [f"[CONFIRM: the bidder will confirm whether it has any interest in any {k}]" for k in KINDS]
    b = bid(ends * 4)
    assert tidy_declarations(b, only_runaway=True) is True
    assert b["declarations"]["content"] == "[CONFIRM: the bidder will confirm whether it has any interest]", b["declarations"]["content"]


def test_a_saved_bid_without_a_loop_is_left_alone():
    b = bid(REAL + REAL[:1])
    assert tidy_declarations(b, only_runaway=True) is False and b["declarations"]["content"].count("taxes") == 2
    assert tidy_declarations(b) is True and b["declarations"]["content"].count("taxes") == 1
    for odd in (None, {}, {"declarations": None}, {"declarations": {"content": ""}}, "text"):
        assert tidy_declarations(odd) is False


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn(); print("ok", name)
