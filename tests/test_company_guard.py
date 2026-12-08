"""8 Dec client report: a bid written as Windows Etc Ltd named Caroline Corrigan of Solitaire Group Limited, another
company on the same account. company_guard keeps another company's people, emails and phones out of a bid and says
when a draft names them. Run: python tests/test_company_guard.py"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from tender_app import company_guard as g  # noqa: E402

PROFILES = [
    (229, "Windows Etc Ltd", '{"contact_name": "Tom Price", "email": "tom@windowsetc.co.uk"}', "Key Personnel: Tom Price, Director."),
    (230, "Solitaire Group Limited", '{"contact_name": "Caroline Corrigan", "email": "caroline@solitairegroup.co.uk", "phone": "01206 555123"}',
     "Key Personnel: Caroline Corrigan, Bid Manager; Peter Lane, Contracts Manager."),
    (46, "Test", "{}", ""),
]


def test_other_companies_people_are_found():
    f = g.others(PROFILES, 229)
    assert set(f["people"]) == {"Caroline Corrigan", "Peter Lane"}, f["people"]
    assert "caroline@solitairegroup.co.uk" in f["emails"] and "01206555123" in f["phones"]
    assert "Solitaire" in f["companies"] and "Test" not in f["companies"], "a plain word is not a company to look for"
    assert "Tom Price" not in f["people"], "the bidding company's own people are never foreign"


def test_a_person_in_both_companies_is_not_foreign():
    both = [(1, "A Ltd", '{"contact_name": "Sam Hill"}', ""), (2, "B Ltd", '{"contact_name": "Sam Hill"}', "")]
    assert g.others(both, 1)["people"] == {}


def test_draft_is_scrubbed_and_warned():
    f = g.others(PROFILES, 229)
    draft = {"cover_letter": {"content": "Yours sincerely, Caroline Corrigan, caroline@solitairegroup.co.uk, 01206 555 123. "
                                         "Tom Price will lead. Solitaire Group fitted 5,000 windows."}}
    out, found = g.scrub(draft, f, "Windows Etc Ltd")
    text = out["cover_letter"]["content"]
    assert "Caroline Corrigan, caroline" not in text and "caroline@" not in text and "555 123" not in text
    assert "[NEEDS INPUT: name of the Windows Etc Ltd person" in text and "Tom Price will lead" in text
    kinds = {x["kind"] for x in found}
    assert kinds == {"person", "email", "phone", "company"}, kinds
    msg = g.warning(found, "Windows Etc Ltd")
    assert "Caroline Corrigan" in msg and "Solitaire Group Limited" in msg


def test_shared_entries_naming_another_company_are_left_out():
    f = g.others(PROFILES, 229)
    kept, dropped = g.keep_shared([("q", "Peter Lane manages our contracts"), ("q", "We fit A-rated windows")], f, lambda r: r[1])
    assert dropped == 1 and kept == [("q", "We fit A-rated windows")]


def test_nothing_happens_without_other_companies():
    out, found = g.scrub({"a": "Caroline Corrigan"}, {}, "X")
    assert out == {"a": "Caroline Corrigan"} and found == []
    assert g.others([PROFILES[0]], 229)["people"] == {}


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            print("ok", name)
