"""Clarification spec, batch C3: sector packs, the contradiction scan, coverage, no cap, "Send first", and no IT or
FM questions on works tenders. Offline; the AI is a stub that answers like the spec's examples.
Run: python tests/test_clarify_c3.py"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tender_app import clarify_facts as cf  # noqa: E402
from tender_app import clarify_packs as cp  # noqa: E402
from tests.test_clarify_c2 import MANWOOD_API, MANWOOD_DOCS  # noqa: E402


def q(heading, question, priority="Medium", doc="ITT", section="1.1", origin=None, issue=""):
    out = {"heading": heading, "question": question, "priority": priority, "issue": issue,
           "source": [{"doc": doc, "section": section}] if doc else []}
    if origin:
        out["origin"] = origin
    return out


def test_choose_packs():
    assert cp.choose_packs("45331000 Heating installation; 09332000", "PSDS4 ASHP Project") == ["works"]
    assert cp.choose_packs("45000000", "Roof refurbishment, Thanet") == ["works"]
    assert cp.choose_packs("79710000 Security services") == ["fm"]
    assert cp.choose_packs("90910000 Cleaning services") == ["fm"]
    assert cp.choose_packs("79400000 Business consultancy") == ["professional"]
    assert cp.choose_packs("72000000 IT services") == ["it"]
    assert cp.choose_packs("85000000") == ["health"]
    # Mathewsgreen: a lease of a community building, whatever its codes say
    assert "lease" in cp.choose_packs("", "Mathewsgreen community hall",
                                      "Heads of terms for a new lease; the tenant's repairing covenant and rent review.")
    assert cp.choose_packs("", "Air source heat pump installation at the school") == ["works"]
    print("ok: packs are chosen from the CPV codes, and from the words when there are none")


def test_tupe_only_for_services():
    flat = lambda packs: " ".join(x for items in cp.pack_prompts(packs).values() for x in items)  # noqa: E731
    assert "TUPE" not in flat(["works"]) and "TUPE" in flat(["fm"])
    works = cp.pack_prompts(["works", "windows", "housing"])
    assert [h for h, _ in cp.HEADINGS] == [n for _, n in cp.SECTIONS] and cp.GROUP_ORDER == "ABCDEFGHIJK"
    assert all(works[h] for h, _ in cp.HEADINGS), "every section A-K has checks for a housing windows tender"
    print("ok: TUPE is only checked for services packs; works in occupied homes cover sections A-K")


def test_fact_conflicts_become_questions():
    sheet = cf.build_fact_sheet(MANWOOD_API, MANWOOD_DOCS, {})
    qs = cp.fact_conflict_questions(sheet)
    keys = " ".join(x["question"] for x in qs)
    assert "clarification deadline" in keys and "tender deadline" in keys, keys
    assert all(x["origin"] == "contradiction" and x["priority"] == "Critical" for x in qs)
    assert all(" | " in x["quote"] for x in qs), "both sources are quoted"
    print("ok: the fact sheet's conflicts are questions straight away (C3.1, P1)")


def test_generate_runs_scan_and_packs():
    sheet = cf.build_fact_sheet(MANWOOD_API, MANWOOD_DOCS, {})
    prompts = []

    def ask(prompt):
        prompts.append(prompt)
        if prompt.startswith(cp.CONTRADICTION_RULES[:30]):
            return json.dumps({"questions": [
                q("Process and deadlines", "Annex I-03 is listed in the ITT but was not published. Please publish it.",
                  "High", "ITT", "1.2"),
                q("Technical and design", "The specification names Kronoterm units; are equivalent alternatives accepted?",
                  "High", "Specification", "4.1"),
            ]})
        headings = [h for h, _ in cp.HEADINGS if f"## {h}\n" in prompt]
        return json.dumps({"questions": [q(headings[0], f"Question on {headings[0]}?")],
                           "nothing_to_ask": headings[1:2]})

    run = cp.generate(ask, tender_context="TENDER", known_facts="KNOWN FACTS", packs=["works"],
                      documents_received=["ITT"], sheet=sheet)
    assert run["calls"] == len(prompts) >= 3 and run["failed"] == 0
    scan = [p for p in prompts if p.startswith(cp.CONTRADICTION_RULES[:30])]
    assert len(scan) == 1 and "DOCUMENTS RECEIVED:\n- ITT" in scan[0]
    for p in prompts:
        assert "KNOWN FACTS" in p and "TENDER" in p
        assert "Staff transfer (TUPE)" not in p.split("SCHEMA")[0] or p is scan[0], "no TUPE check on works"
    origins = [x["origin"] for x in run["questions"]]
    assert origins.count("contradiction") >= 4, origins  # 2 fact conflicts + 2 from the scan
    assert run["nothing_to_ask"]
    print("ok: one contradiction scan and the pack calls run together")


def test_failed_call_is_counted():
    def ask(prompt):
        raise RuntimeError("down")
    run = cp.generate(ask, tender_context="", known_facts="", packs=["works"], documents_received=[], sheet={})
    assert run["failed"] == run["calls"] and run["questions"] == []


def test_finalise_refs_send_first_no_cap():
    words = ("roof wall floor door window gutter drain flue boiler pump radiator valve tank pipe "
             "cable switch panel meter lamp fan duct grille louvre").split()
    qs = [q("Commercial and pricing", f"How should the {w} be priced?", "Medium", section=str(i))
          for i, w in enumerate(words[:22])]
    qs += [q("Process and deadlines", "Which clarification deadline applies, 2 Dec or 11 Dec?", "High",
             origin="contradiction"),
           q("Eligibility and evaluation", "The turnover ratio of 2x contract value excludes small firms; will 1.5x do?",
             "Critical"),
           q("Contract, liability and insurance", "The CDM duties overlap between the Principal Contractor and others.",
             "High")]
    out = cp.finalise(qs, ["works"])
    fin = out["questions"]
    assert len(fin) == 25, "no cap and nothing merged by mistake"
    assert len({x["group"] for x in fin}) == 4
    p1 = next(x for x in fin if x["ref"] == "A1")
    assert p1["priority"] == "Critical", "a contradiction on deadlines is critical"
    assert [x["no"] for x in fin] == list(range(1, 26))
    assert [x["group"] for x in fin] == sorted((x["group"] for x in fin), key=cp.GROUP_ORDER.index)
    first = [x["ref"] for x in fin if x["send_first"]]
    assert len(first) == 10 and {"A1", "B1", "F1"} <= set(first), first
    assert all(x["reference"] and x["group_title"] for x in fin)
    print("ok: section refs (A1, B1 ...), no cap, the top ten are 'Send first'")


def test_finalise_drops_and_merges():
    qs = [
        q("Staff transfer (TUPE)", "Will TUPE apply to the existing caretaking staff?", "High"),
        q("Commercial and pricing", "Please confirm the KPIs and service credits regime.", "High"),
        q("Technical and design", "Please provide the BMS API documentation and data ownership terms.", "Medium"),
        q("Programme and third-party dependencies", "Is a first-time-fix rate expected for reactive call-outs?", "Low"),
        q("Contract, liability and insurance", "Who sits on the contract governance board?", "Low"),
        q("Technical and design", "Who is responsible for the data quality of the asset register?", "Low"),
        q("Commercial and pricing", "Is there a provisional sum for asbestos removal?", "High", doc=""),
        q("Technical and design", "Who installs the network upgrade before the electrical installation?", "High",
          "ITT", "1.4.2"),
        q("Technical and design", "Who installs the network upgrade prior to electrical installation works?", "Medium",
          "Specification", "3.1"),
    ]
    out = cp.finalise(qs, ["works"])
    kept = out["questions"]
    assert len(kept) == 1, [x["question"] for x in kept]
    assert "ITT 1.4.2" in kept[0]["reference"] and "Specification 3.1" in kept[0]["reference"], "sources combined"
    reasons = [d["reason"] for d in out["dropped"]]
    off = [r for r in reasons if r != "no source in the documents"]
    assert len(off) == 6 and reasons.count("no source in the documents") == 1, reasons
    assert any("TUPE" in r for r in off)  # the reason says why, not "outside this tender's sector" (8 Dec round 2)
    print("ok: works tenders get no TUPE, KPI, first-time-fix, governance, API or data-quality questions (C3.5)")


def test_off_topic_kept_when_pack_allows_it():
    tupe = q("Staff transfer (TUPE)", "Will TUPE apply to the cleaning staff?", "High")
    assert not cp.off_topic(tupe, ["fm"])
    assert cp.off_topic(tupe, ["works"])
    assert not cp.off_topic(tupe, ["works", "fm"])


def test_coverage_and_letter():
    fin = cp.finalise([q("Tender process and documents", "Which deadline applies?", "High", origin="contradiction"),
                       q("Payment and social value", "Which TOMs measures are scored?", "Medium", "ITT", "6.1")], ["works"])["questions"]
    heads = cp.pack_prompts(["works"])
    cov = cp.coverage(fin, ["Health, safety and CDM"], heads)
    by = {c["heading"]: c for c in cov}
    assert by["Tender process and documents"]["count"] == 1 and by["Health, safety and CDM"]["status"] == "nothing to ask"
    assert by["Handover, warranty and compliance"]["status"] == "no questions"
    body = cp.letter_body(fin)
    assert body[0] == "A. Tender process and documents" and body[1].startswith("A1. (ITT 1.1) Which deadline"), body
    assert "K. Payment and social value" in body and any(x.startswith("K1. (ITT 6.1)") for x in body)
    text = cp.summary_text(fin, cov, ["works"], notice_only=True)
    assert "2 questions across 2 sections" in text and "upload the pack" in text and "sections covered 3/11" in text, text
    print("ok: coverage shows each section's count or 'nothing to ask'; the letter is in sections A-K")


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
    print("ALL PASSED")
