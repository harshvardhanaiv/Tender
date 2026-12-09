"""S3 (9 Dec 2026): a notice with no value takes the one its description states, marked "from description".
Run: python tests/test_value_text.py
"""
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from tender_app.value_text import fill_value_from_description, value_from_text


def test_value_read_from_description():
    row = {"title": "Boiler replacement", "estimated_value": "",
           "description": "Replacement of two gas boilers at the school. The estimated value is £152,920 excluding VAT."}
    assert fill_value_from_description(row) and row["estimated_value"] == 152920 and row["value_source"] == "description"
    assert value_from_text("Budget up to £1.2m for the works.") == 1_200_000
    assert value_from_text("Works of circa £45k.") == 45_000
    print("ok    test_value_read_from_description")


def test_other_amounts_are_not_a_value():
    for text in ("Bidders need public liability insurance of £5,000,000.", "A minimum turnover of £500,000 is required.",
                 "Rates are £45 per hour.", "Insurance £10m; turnover £2m.", ""):
        assert value_from_text(text) is None, text
    # two amounts with no value word: no way to tell which, so none
    assert value_from_text("Lot 1 £20,000 and Lot 2 £30,000") is None
    # a value already given is kept
    row = {"estimated_value": "90000", "description": "The estimated value is £152,920."}
    assert not fill_value_from_description(row) and row["estimated_value"] == "90000"
    print("ok    test_other_amounts_are_not_a_value")


if __name__ == "__main__":
    test_value_read_from_description()
    test_other_amounts_are_not_a_value()
