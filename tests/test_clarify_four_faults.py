"""29 Dec 2026, the third paid clarifications run on Tessa's Colchester documents left four faults: the financial tests are in a
picture inside the Word ITT that was not read, tied scores were not asked about, one JCT question was asked twice, and two
questions asked six things or more each. No AI and no database.
Run: python tests/test_clarify_four_faults.py"""
import io
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from docx import Document  # noqa: E402
from docx.shared import Inches  # noqa: E402
from PIL import Image, ImageDraw, ImageFont  # noqa: E402

from tender_app import clarify_accuracy as acc  # noqa: E402
from tender_app import clarify_packs as cp  # noqa: E402
from tender_app import clarify_stable as st  # noqa: E402
from tender_app import doc_pictures, tender_pack  # noqa: E402
from tender_app.clarify_split import split_overloaded  # noqa: E402

TABLE = [(3, 62, "Criteria"), (111, 62, "Measure"), (679, 62, "Marks"),
         (3, 205, "Current Ratio"), (111, 205, ">0.9"), (712, 206, "5"), (1073, 205, "#DIV/0!"),
         (3, 305, "Liquid Ratio"), (111, 305, ">0.5"), (712, 305, "5"),
         (3, 605, "Gearing"), (111, 605, "<1.0"), (712, 605, "5"),
         (3, 768, "TOTAL SCORE"), (111, 768, ">=50%"), (705, 768, "35")]


def text_record(x, y, text, options=0):
    raw = text.encode("utf-16le")
    raw += b"\0" * (-len(raw) % 4)
    return struct.pack("<II", 84, 76 + len(raw)) + b"\0" * 28 + struct.pack("<iiIII", x, y, len(text), 76, options) + b"\0" * 20 + raw


def emf(cells):
    head = struct.pack("<II", 1, 88) + b"\0" * 32 + b" EMF" + b"\0" * 44
    # the last row first: the order in the file is not the order on the page
    return head + b"".join(text_record(*c) for c in reversed(cells)) + struct.pack("<II", 14, 20) + b"\0" * 12


def png(lines=(), size=(1200, 500)):
    img = Image.new("RGB", size, "white")
    try:
        font = ImageFont.load_default(36)
    except TypeError:
        font = ImageFont.load_default()
    for i, line in enumerate(lines):
        ImageDraw.Draw(img).text((40, 40 + i * 80), line, fill="black", font=font)
    out = io.BytesIO()
    img.save(out, "PNG")
    return out.getvalue()


def word(*parts):
    """A Word file of paragraphs (text) and pictures ((bytes, width in inches)); a metafile is put in the place of a PNG."""
    doc = Document()
    for i, p in enumerate(parts):
        if isinstance(p, str):
            doc.add_paragraph(p)
            continue
        blob, width = p
        plain = blob[:4] == b"\x89PNG"
        doc.add_picture(io.BytesIO(blob if plain else png(size=(400 + i, 200))), width=Inches(width))
        if not plain:
            rid = [e.get(doc_pictures._REL + "embed") for e in doc.element.body.iter() if str(e.tag).endswith("}blip")][-1]
            doc.part.related_parts[rid]._blob = blob
    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()


def all_text(d):
    return "\n".join(c[2] for c in d["chunks"])


def test_metafile_text():
    text = doc_pictures.metafile_text(emf(TABLE + [(0, 0, "glyphs", 0x10)]))
    assert text.split("\n") == ["Criteria | Measure | Marks", "Current Ratio | >0.9 | 5", "Liquid Ratio | >0.5 | 5",
                                "Gearing | <1.0 | 5", "TOTAL SCORE | >=50% | 35"], text
    for broken in (emf(TABLE)[:150], b"", b"\0" * 200):
        assert isinstance(doc_pictures.metafile_text(broken), str)
    print("ok: the text of a metafile, row by row")


def test_word_pictures():
    data = word("Annex A Financial standing assessment model", (emf(TABLE), 6), "Annex B Contract terms", "The terms follow.")
    d = tender_pack._read_docx("ITT.docx", data)
    where = [c[1] for c in d["chunks"] if "Liquid Ratio | >0.5" in c[2]]
    assert where == ["Annex A"], d["chunks"]
    assert d["status"] == "read" and d["note"] == "text read from 1 picture", d
    # a scanned table goes through text recognition; a small logo is left alone; a picture that cannot be read is said
    if tender_pack._ocr_available():
        d = tender_pack._read_docx("ITT.docx", word("Scoring", (png(["Tenders are scored on quality and price", "The minimum turnover is 500000"]), 6)))
        assert "minimum turnover" in all_text(d) and d["note"] == "text read from 1 picture", d
        d = tender_pack._read_docx("ITT.docx", word("Scoring", (png(size=(1200, 501)), 6)))
        assert d["status"] == "read" and d["note"] == "1 picture with no readable text", d
    d = tender_pack._read_docx("ITT.docx", word("Scoring", (png(["Colchester City Council logo"]), 1.8)))
    assert d["note"] == "" and "logo" not in all_text(d), d
    d = tender_pack._read_docx("ITT.docx", word("Scoring", (b"\xd7\xcd\xc6\x9a" + b"\0" * 60, 6), (emf([]), 6)))
    assert d["status"] == "partly_read" and d["note"] == "2 pictures could not be read, so check them yourself", d
    old = tender_pack._ocr_available
    tender_pack._ocr_available = lambda: False
    try:
        d = tender_pack._read_docx("ITT.docx", word("Scoring", (png(["Not recognised here"], (1200, 502)), 6)))
        assert "1 picture could not be read" in d["note"], d
    finally:
        tender_pack._ocr_available = old
    print("ok: pictures inside a Word file are read at their place, and one that cannot be read is said")


def test_financial_tests_answered():
    d = tender_pack._read_docx("ITT.docx", word("Bidders must achieve 50% to pass the assessment.", (emf(TABLE), 6)))
    ask = "What minimum financial threshold (e.g. turnover or ratio) applies?"
    q = {"question": ask, "origin": "pack_prompt", "issue": "The pack does not state the threshold.", "quote": "a minimum financial threshold"}
    kept, dropped = acc.drop_stated_facts([q], [d], all_text(d))
    assert not kept and "Current Ratio >0.9; Liquid Ratio >0.5; Gearing <1.0" in dropped[0]["answer"], (kept, dropped)
    for still in ("What alternative evidence of financial standing is accepted from a new company?",
                  "How is the consolidated risk category determined, and what financial thresholds produce a 'high' rating?",
                  "What minimum financial threshold applies where a bidder cannot provide three years of accounts?"):
        assert acc.drop_stated_facts([{**q, "question": still}], [d], all_text(d))[0], still
    assert acc.drop_stated_facts([q], [], "The current ratio will be reviewed. Financial standing is assessed.")[0], "no figures, so still asked"
    print("ok: the financial tests in the picture answer the question about them")


SCORED = "2.1 Approach. Evaluation method: Scored 0 to 5. Weighting: 20.00%. 2.2 Resources. Scored 0 to 5. Weighting: 5.00%."


def test_tied_scores():
    def ties(asked, packs, text):
        return [q for q in cp.must_ask(asked, packs, text) if "tied scores" in q["question"]]
    got = ties([], ["works", "windows", "housing"], SCORED)
    assert len(got) == 1 and got[0]["heading"] == "Evaluation" and got[0]["origin"] == "pack_check", got
    assert ties([], ["it"], SCORED)
    for said in ("In the event of a tie, the higher quality score wins.", "Where two tenders have equal total scores, price decides.",
                 "Tied bids are separated by the social value score.", "The tie-break is the lowest price."):
        assert not ties([], ["works"], SCORED + " " + said), said
    assert not ties([{"question": "How are ties broken?"}], ["works"], SCORED), "already asked"
    assert not ties([], ["lease"], SCORED) and not ties([], ["works"], "Replacement windows. Price 100%."), "nothing scored, or a lease"
    # words that only look like it
    assert ties([], ["works"], SCORED + " Tied accommodation is excluded. The Council treats all staff equally; properties are identical.")
    print("ok: tied scores are asked about on every run when the documents do not cover them")


def test_no_repeats():
    text = SCORED + " Terms: JCT Minor Works Contract, 2024 Edition. One year with the possibility to extend."
    ask = {"question": "How will individual works be instructed under the JCT Minor Works Contract, 2024 Edition (e.g. orders or call-offs)?",
           "origin": "pack_prompt", "heading": "Contract and risk", "priority": "High", "source": [{"doc": "ITT", "section": "3"}],
           "assumption_if_unanswered": "We assume a written order."}
    amended = {"question": "Will the JCT Minor Works Contract be amended before the tender deadline?", "origin": "pack_prompt",
               "heading": "Contract and risk", "priority": "Medium", "source": [{"doc": "ITT", "section": "4"}]}
    out = cp.finalise([dict(ask), dict(amended)], ["works"], text)["questions"]
    jct = [q for q in out if "JCT" in q["question"]]
    assert len(jct) == 2 and sorted(q["origin"] for q in jct) == ["pack_check", "pack_prompt"], [q["question"] for q in out]
    check = next(q for q in jct if q["origin"] == "pack_check")
    assert "extension years" in check["question"] and check["merged"] and check["assumption_if_unanswered"], check
    clash = {**ask, "origin": "contradiction"}
    assert cp.absorb([clash], cp.must_ask([], ["works"], text)) == [clash], "a contradiction is never folded away"
    # "made safe" counts as asked
    asked = [{"question": "Must every opening be made safe, weathertight and secure on the day the old window is removed?"}]
    assert not any("same day" in q["question"] for q in cp.must_ask(asked, ["windows"], "Replacement windows and doors"))
    print("ok: a point is asked once when the app and the AI both raise it")


def test_topics_do_not_swallow_other_questions():
    def mk(text, pri="High"):
        return {"question": text, "priority": pri, "origin": "pack_prompt", "quote": "x", "source": []}
    qs = [mk("Is there any limit on the proportion of the contract that may be subcontracted?"),
          mk("Must enhanced DBS checks for all operatives, including sub-contractors, be completed before the start date, and who bears the cost?"),
          mk("Who are the CDM client, Principal Designer and Principal Contractor for these works?"),
          mk("Who pays for asbestos removal or unforeseen conditions found during the works?"),
          mk("What retention percentage applies?"), mk("Please confirm the retention rate and release date."),
          mk("Which insurance levels are required?"), mk("What level of public liability insurance is required?")]
    kept, held = st.stabilise([dict(q) for q in qs])
    texts = [q["question"] for q in kept]
    assert all(q["question"] in texts for q in qs[:4]), held
    assert sum("retention" in t for t in texts) == 1 and sum("insurance" in t for t in texts) == 1, texts
    again, _ = st.stabilise([dict(q) for q in reversed(qs)])
    assert sorted(q["question"] for q in again) == sorted(texts), "the same list whatever order it came in"
    print("ok: merging by topic keeps questions on other points")


def test_split():
    j1 = {"question": "Please confirm which Building Regulations sign-offs and certificates must be supplied and by whom, the required length and "
                      "backing of product guarantees and workmanship warranties, what must be included in the handover pack, the defects response "
                      "times, whether installations must be certified through FENSA or Certass (or an equivalent competent person scheme), and "
                      "whether resident satisfaction is measured and affects payment or KPIs.",
          "assumption_if_unanswered": "Our bid assumes Building Regulations sign-off is provided by us, guarantees and warranties are 10 years "
                                      "backed by insurance, the handover pack includes certificates, defects are responded to within 24 hours, "
                                      "and resident satisfaction is measured but does not affect payment.",
          "origin": "pack_prompt", "source": [{"doc": "ITT"}], "priority": "High", "issue": "Six things."}
    out = split_overloaded([j1])
    assert [q["question"] for q in out] == [
        "Which Building Regulations sign-offs and certificates must be supplied and by whom?",
        "Please confirm the required length and backing of product guarantees and workmanship warranties.",
        "What must be included in the handover pack?", "Please confirm the defects response times.",
        "Please confirm whether installations must be certified through FENSA or Certass (or an equivalent competent person scheme).",
        "Please confirm whether resident satisfaction is measured and affects payment or KPIs."], [q["question"] for q in out]
    assert out[1]["assumption_if_unanswered"] == "Our bid assumes guarantees and warranties are 10 years backed by insurance."
    assert out[4]["assumption_if_unanswered"] == "" and all(q["source"] == [{"doc": "ITT"}] and q["priority"] == "High" for q in out)
    listed = split_overloaded([{"question": "Does the Specification state the working hours, delivery and storage arrangements, welfare "
                                            "facilities, segregation of occupied areas, notice periods, the no-access procedure, and who "
                                            "pays for aborted visits?", "origin": "pack_prompt"}])
    assert len(listed) == 3 and all(q["question"].startswith("Does the Specification state ") for q in listed), listed
    whole = ["Which areas remain in use and what segregation is required?",
             "Are variant bids allowed, how are they evaluated, and must they come with a compliant bid?",
             "Are site visits offered, when, and must they be booked; and if no visit is arranged, how should the declaration be completed?",
             "The Form of Tender says the bidder has visited the site, which visits are planned, who attends, and what must be signed?",
             "Is the Pricing Schedule, which is attached at Annex B, the only price document, and how are rates indexed?",
             "Are the product types, materials, colours, U-values, trickle vents and fire doors set out in the Specification?"]
    qs = [{"question": w, "origin": "pack_prompt"} for w in whole] + [{**j1, "origin": "contradiction"}, {**j1, "origin": "pack_check"}]
    assert split_overloaded(qs) == qs, [q["question"] for q in split_overloaded(qs)]
    # split questions stay apart in the final list
    final = cp.finalise([{**q, "heading": "Quality, handover and defects"} for q in out], ["works"], "Windows")["questions"]
    assert sum(q.get("check") == "split" for q in final) == 6, [q["question"] for q in final]
    print("ok: a question on several subjects becomes one for each")


if __name__ == "__main__":
    test_metafile_text()
    test_word_pictures()
    test_financial_tests_answered()
    test_tied_scores()
    test_no_repeats()
    test_topics_do_not_swallow_other_questions()
    test_split()
    print("ALL PASSED")
