"""8 Dec Colchester review (Replacement Windows & Doors of Housing Stock): sections A-K, the works / housing / windows
packs, missing documents as an upload prompt (never a buyer question), "Not covered in", the priority mix, the form's
date set aside from buyer questions, and the email's A-K headings with the reference from the file names.
No AI service is called. Run: python tests/test_clarify_colchester.py"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from tender_app import clarify_facts as cf  # noqa: E402
from tender_app import clarify_outputs as co  # noqa: E402
from tender_app import clarify_packs as cp  # noqa: E402

RECEIVED = ["0509-PA Colchester Bidder Response – SVP – PA23 v2 – Issued Nov 2026.docx",
            "0509-PA Colchester ITT & Bidder Guidance – SVP – PA23 v2 – Issued Nov 2026.docx",
            "0509-PA Colchester PSQ – PA23 – Issued 2026 v1.docx"]


def q(heading, text, priority="High", doc="ITT", section="4", **kw):
    return dict({"heading": heading, "question": text, "priority": priority,
                 "source": [{"doc": doc, "section": section}] if doc else []}, **kw)


def test_packs_cover_a_to_k():
    packs = cp.choose_packs("", "Replacement Windows & Doors of Housing Stock", "Colchester City Council")
    assert packs == ["works", "windows", "housing"], packs
    heads = cp.pack_prompts(packs)
    assert all(heads[name] for _, name in cp.SECTIONS), {h: len(v) for h, v in heads.items()}
    flat = " ".join(x for v in heads.values() for x in v)
    for topic in ("PAS 24", "FD30S", "FENSA", "no-access", "Section 20", "Principal Designer", "KPIs", "U-values"):
        assert topic in flat, topic
    assert "27001" not in flat and "Cyber Essentials" not in flat
    print("ok: a housing windows tender is checked against all eleven sections, A to K")


def test_missing_documents_are_not_questions():
    qs = [q("Quantities and pricing", "Please provide the Pricing Document 2026 referenced in ITT section 4."),
          q("Scope and specification", "Please issue the Specification so window types can be confirmed."),
          q("Contract and risk", "How will JCT MW 2024 work for a rolling 1+1+1 programme?", doc="Bidder Response", section="")]
    fin = cp.finalise(qs, ["works", "windows", "housing"], "", RECEIVED,
                      [{"name": "Master Compliance Matrix", "cited_in": "ITT 4"}])
    assert [x["question"][:8] for x in fin["questions"]] == ["How will"], fin["questions"]
    names = [d["name"] for d in fin["missing_documents"]]
    assert names[0] == "Master Compliance Matrix" and "Pricing Document 2026" in names and "Specification" in names, names
    assert not any("provide" in x["question"].lower() for x in fin["questions"]), "test 1.2"
    text = cp.summary_text(fin["questions"], [], ["works"], False, fin["missing_documents"])
    assert text.startswith("Partial: 3 referenced documents are missing (Master Compliance Matrix"), text
    print("ok: referenced documents become an upload prompt and the run is labelled Partial (tests 1.1, 1.2)")


def test_sections_refs_not_covered_and_priority_mix():
    psq = ["Must employer's liability of £10m be held at tender or only at award?",
           "Is a turnover below twice the contract value a fail, or can a parent guarantee be offered?",
           "Is CHAS or SafeContractor accreditation mandatory, and are SSIP equivalents accepted?",
           "Which Procurement Act exclusion grounds need self-cleaning evidence?"]
    qs = [q("Eligibility (PSQ)", t, "Critical", "PSQ", str(i)) for i, t in enumerate(psq)]
    qs += [q("Residents, users and access", "Who pays for aborted visits when a resident gives no access?", "Critical", doc=""),
           q("Programme and mobilisation", "How are orders released and what lead time is allowed?", "Critical"),
           q("Payment and social value", "Is the Social Value Portal fee payable on a £100k contract?", "Critical", "ITT", "2.5"),
           q("Handover, warranty and compliance", "Must the 10-year guarantee be insurance-backed?", "Critical")]
    fin = cp.finalise(qs, ["works", "windows", "housing"], "", RECEIVED)
    refs = [x["ref"] for x in fin["questions"]]
    assert refs[:4] == ["B1", "B2", "B3", "B4"] and {"G1", "I1", "J1", "K1"} <= set(refs), refs
    g1 = next(x for x in fin["questions"] if x["ref"] == "G1")
    assert g1["reference"] == "Not covered in: Bidder Response, ITT, PSQ" and g1["not_covered"], g1["reference"]
    crit = sum(1 for x in fin["questions"] if x["priority"] == "Critical")
    assert crit <= len(qs) // 3 and fin["priority_note"].startswith("8 of 8 questions were marked Critical"), (crit, fin["priority_note"])
    print("ok: A1..K5 refs, 'Not covered in' for silent topics, Critical kept to a third (tests 3.4, 4.2)")


def test_form_date_is_flagged_not_asked():
    sheet = cf.build_fact_sheet(None, {"tender_deadline": [{"value": "2026-12-18T12:00", "source": "ITT 1.3"}]},
                                {"source": "custom", "submission_deadline": "2026-12-15"})
    assert sheet["tender_deadline"]["conflict"]
    clash = cf.form_clashes(sheet)
    assert len(clash) == 1 and "you entered 15 Dec 2026" in clash[0] and "ITT 1.3 gives 18 Dec 2026" in clash[0], clash
    assert not cp.fact_conflict_questions(cf.without_form(sheet)), "the user's own date is never asked of the buyer"
    print("ok: a clash between the custom tender form and the ITT is shown to the user, not asked of the buyer (2.1)")


def test_email_has_reference_and_a_to_k_headings():
    fin = cp.finalise([q("Contract and risk", "How will JCT MW 2024 work for a rolling 1+1+1 programme?", "High", "ITT", "6.1"),
                       q("Eligibility (PSQ)", "Must £10m employer's liability be held at tender?", "High", "PSQ", "8")],
                      ["works"], "", RECEIVED)["questions"]
    co.ensure_fields(fin)
    out = co.email({"questions_table": fin, "documents_read": RECEIVED, "clarification_window": {}},
                   title="Replacement Windows & Doors of Housing Stock", company="Windows Etc Ltd")
    assert "(Ref 0509-PA)" in out["subject"], out["subject"]
    body = out["body"]
    assert "B. Eligibility (PSQ)\nB1. (PSQ 8) Must" in body and "F. Contract and risk\nF1. (ITT 6.1) How" in body, body
    assert "[Legal]" not in body and "[Commercial]" not in body
    print("ok: the email's subject has 0509-PA, the questions sit under A-K headings with their references (5.1)")


def test_unpublished_annex_from_the_portal_is_still_asked():
    """Manwood (pack downloaded from the portal): an annex its register lists but the buyer never published is asked
    for; Colchester (files uploaded by the user): a referenced document is an upload prompt."""
    issued = {"heading": "Process and deadlines", "origin": "missing_document", "priority": "High",
              "source": [{"doc": "ITT", "section": "7"}], "quote": "Annex I-03 KronoHP Quotation",
              "question": "Annex I-03 (KronoHP Quotation) is listed in the tender documents but has not been published "
                          "with them. Please could it be issued?"}
    fin = cp.finalise([issued], ["works"], "", ["ITT.pdf"])
    assert [x["ref"] for x in fin["questions"]] == ["A1"] and not fin["missing_documents"], fin
    print("ok: an annex the buyer never published is asked for (portal pack); uploads give an upload prompt")


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
    print("ALL PASSED")
