"""Run: python tests/test_planning_consultation_cap.py   (plain asserts, no database, no network)

D23 (remaining part): a consultation / screening request is capped at a lead score of 25, but the detail breakdown
still listed the uncapped parts with no cap line, so the lines did not add up to the score shown. The cap now appears
as a negative "cap" line (like the other caps) and the page labels it.
"""
import sys
import traceback
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from tender_app.blueprints.planning_bp import _mark_consultation  # noqa: E402

PARTS = {"size": 30, "stage": 25, "status": 20, "recency": 10, "type": 5}  # sums to 90


def row(**kw):
    base = {"description": "Request for an EIA screening opinion for a solar farm", "lead_score": 90,
            "app_state": "Permitted", "lead_score_breakdown": dict(PARTS)}
    base.update(kw)
    return base


def test_a_consultation_is_capped_and_the_breakdown_adds_up_to_the_capped_score():
    r = _mark_consultation(row())
    b = r["lead_score_breakdown"]
    assert r["lead_score"] == 25 and r["is_consultation"] is True
    assert b["cap"] == -65.0, b
    assert sum(v for k, v in b.items()) == r["lead_score"], b
    assert r["low_value_reason"] == "consultation"


def test_an_existing_cap_is_added_to_not_replaced():
    parts = dict(PARTS, cap=-10)  # an earlier cap already took 10 points: the score was 80
    r = _mark_consultation(row(lead_score=80, lead_score_breakdown=parts))
    assert r["lead_score"] == 25
    assert sum(r["lead_score_breakdown"].values()) == 25, r["lead_score_breakdown"]


def test_a_low_score_is_left_alone():
    r = _mark_consultation(row(lead_score=20, lead_score_breakdown=dict(PARTS, cap=-70)))
    assert r["lead_score"] == 20 and r["lead_score_breakdown"]["cap"] == -70
    assert "low_value_reason" not in r


def test_a_normal_application_is_untouched():
    r = _mark_consultation(row(description="Erection of 40 dwellings"))
    assert r["lead_score"] == 90 and "is_consultation" not in r and "cap" not in r["lead_score_breakdown"]


def test_a_neighbouring_authority_consultation_is_a_consultation_not_an_approval():
    """Re-test 8 P1: "Consultation from Central Bedfordshire Council on application ..." led the list at 98 and was labelled Approved."""
    r = _mark_consultation(row(description="Consultation from Central Bedfordshire Council on application CB/26/02378/DB", lead_score=98))
    assert r["lead_score"] == 25 and r["app_state"] == "Consultation" and r["is_consultation"] is True
    assert "is_consultation" not in _mark_consultation(row(description="Erection of 40 dwellings, following consultation with the parish"))


def test_courtesy_and_adjoining_authority_consultations_match_the_rule():
    """Re-test 8 P1 on live: these led the list at 95-99 because the rule only knew "Consultation from ..."."""
    from tender_app.blueprints.planning_bp import _CONSULTATION_RE as rx
    for d in ("Courtesy Consultation for residential development of 270 new dwellings", "Adjacent Authority Consultation : Outline application",
              "Neigbouring Authority Consultation: (Buckinghamshire Council)", "Adjoining Authority Consultation: Full planning application",
              "Neighbouring borough consultation for: Outline application", "Consultation - Submission of Reserved Matters", "Formal Consultation from Surrey Heath"):
        assert rx.search(d), d
    for d in ("Erection of 40 dwellings following public consultation", "Outline application for 300 homes", "Change of use to consultation rooms"):
        assert not rx.search(d), d


def test_an_eia_screen_opinion_is_capped_like_a_screening_opinion():
    """Live test 2026-12-14: "EIA screen opinion" scored 63 because the rule only knew "screening"."""
    from tender_app.blueprints.planning_bp import _CONSULTATION_RE as rx
    from tender_app.growth_studio import is_screening_opinion
    r = _mark_consultation(row(description="EIA screen opinion", lead_score=63))
    assert r["lead_score"] == 25 and r["is_consultation"] is True and r["app_state"] == "Consultation"
    for d in ("EIA Screen Opinion for a solar farm", "Screen opinion request - battery storage", "EIA screen",
              "Environmental Impact Assessment (EIA) - Screening", "EIA: Scoping", "Request for an EIA screening opinion"):
        assert rx.search(d), d
        assert is_screening_opinion(d), d
    for d in ("Installation of privacy screen to balcony", "Erection of acoustic screen fence", "Screening of bin store",
              "Media screen installation request", "Outline application for 300 homes"):
        assert not rx.search(d), d
        assert not is_screening_opinion(d), d


# Draws a lead's detail with planning.js itself (in Node) and prints the HTML. Both the old HTML view and the React view
# draw from detailModel, so the label in its output is what the page shows.
DRAW_DETAIL = r"""
const fs = require("fs"), vm = require("vm");
const win = { addEventListener() {} };
vm.runInNewContext(fs.readFileSync(process.argv[1], "utf8"), { window: win, URL, AbortController,
  document: { readyState: "complete", getElementById: () => null, addEventListener() {} } });
const V = win.TFPlanningView;
const app = { id: "Leeds/1", lead_score: 25, low_value_reason: "consultation",
  lead_score_breakdown: { size: 30, stage: 25, status: 20, recency: 10, type: 5, cap: -65 } };
process.stdout.write(V.detailHtml(V.detailModel(app, {})));
"""


def test_the_page_labels_the_consultation_cap():
    import shutil
    import subprocess
    node = shutil.which("node")
    assert node, "node is needed to draw the planning page"
    html = subprocess.run([node, "-e", DRAW_DETAIL, str(ROOT / "web" / "planning.js")],
                          capture_output=True, text=True, check=True, timeout=30).stdout
    assert "Consultation / screening cap" in html, html
    assert "-65" in html, html


def main():
    tests = [(n, f) for n, f in sorted(globals().items()) if n.startswith("test_") and callable(f)]
    failed = 0
    for name, fn in tests:
        try:
            fn()
            print(f"ok    {name}")
        except Exception:
            failed += 1
            print(f"FAIL  {name}")
            traceback.print_exc()
    print(f"{len(tests) - failed} passed, 0 skipped, {failed} failed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
