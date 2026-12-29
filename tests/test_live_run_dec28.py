"""The faults of the real AI run on live, 28 Dec 2026 (scratch/LIVE_UX_TEST_2026-12-28.md, A1-A8). No database or AI needed."""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tender_app import bid_writer, deep_scrape, fit_sync
from tender_app.bid_decision import capability_note
from tender_app.blueprints import fit_scores_bp
from tender_app.plain_words import flag_label, plain_words, stated


def test_own_product_is_named():
    note = capability_note({"verdict": "Bid with partner", "capability_gaps": ["no retail clients"], "criteria": [
        {"criterion": "Dashboards", "rating": "partial", "evidence": "AIV business intelligence platform"},
        {"criterion": "POS", "rating": "none", "evidence": "None in the company data"},
        {"criterion": "Support", "rating": "partial", "evidence": "None stated"}]})
    assert "- Dashboards: AIV business intelligence platform" in note and "- POS" not in note and "- Support" not in note
    assert "no retail clients" in note and "unrelated product" in note
    rules = bid_writer.GROUNDING_RULES
    assert "20. Name the bidder's own offer." in rules and "Claim only the features" in rules
    assert capability_note({"verdict": "Bid", "criteria": []}) == ""


class _Cur:
    def __init__(self, db): self.db, self.last = db, None
    def execute(self, sql, params=None):
        if "FROM company_profiles" in sql: self.last = [(7, "Data", "{}")]
        elif sql.startswith("SELECT reasons_json, score"): self.last = [(self.db["json"], self.db["score"])] if self.db else []
        elif sql.startswith("SELECT tender_key"): self.last = [("s:1", "7", self.db["score"], self.db["json"], 5)]
        elif sql.lstrip().startswith("INSERT"): self.db.update(score=params[3], json=params[5])
    def fetchone(self): return self.last[0] if self.last else None
    def fetchall(self): return self.last


def test_score_change_is_kept_for_the_page():
    h = fit_sync.profile_hash("Data", "{}")
    db = {"score": 72, "json": json.dumps({"profile_hash": h, "reasons": ["a"]})}
    class Conn:
        def cursor(self): return _Cur(db)
        def commit(self): pass
        def close(self): pass
    for score in (25, 30):   # checked twice: still says what the fit check gave, not the first bid check
        assert fit_sync.record_decision_score(Conn, "u", "s", "1", "", 7, {"fit_score": score, "verdict": "No-bid"})
        assert fit_scores_bp.saved_scores(_Cur(db), "u")[0]["score"] == score
        assert {k: fit_scores_bp.saved_scores(_Cur(db), "u")[0][k] for k in ("basis", "was")} == {"basis": "bid", "was": 72}
    # a score from an older profile text says nothing about this one
    db.update(score=72, json=json.dumps({"profile_hash": "older"}))
    fit_sync.record_decision_score(Conn, "u", "s", "1", "", 7, {"fit_score": 25})
    assert fit_scores_bp.saved_scores(_Cur(db), "u")[0]["was"] is None
    assert fit_sync.score_basis({"reasons": []}) == {}


def test_plain_words():
    got = plain_words({
        "source": "Notice (submission_deadline field in crawled notice data)",
        "why": "bid_addressee is null, value and currency are both null", "lots": ["contract_awarded_in_lots: No"],
        "url": "https://x.uk/a_b?resource_id=1", "step": "Open https://x.uk/my_page?tender_id=2 or mail a_b@x.uk; fill pricing_schedule_v.docx",
        "status_flag": "PLACEHOLDER_NEEDED", "n": 3, "law": "is null and void", "v": "Only one version was crawled"})
    assert got == {
        "source": "Notice", "why": "the person the bid is addressed to is not stated, value and currency are both not stated",
        "lots": ["contract awarded in lots: No"], "url": "https://x.uk/a_b?resource_id=1",
        "step": "Open https://x.uk/my_page?tender_id=2 or mail a_b@x.uk; fill pricing_schedule_v.docx",
        "status_flag": "PLACEHOLDER_NEEDED", "n": 3, "law": "is null and void", "v": "Only one version was read"}, got
    assert plain_words(None) is None
    assert [flag_label(x) for x in ("PLACEHOLDER_NEEDED", "SIGN_REQUIRED", "Scored", "SITE_VISIT")] == ["You supply this", "Signature needed", "Scored", "Site visit"]
    assert stated("NOT STATED", extra="NOT STATED") == "Not stated" and stated("12/01/2027", "12:00", extra="GMT") == "12/01/2027 12:00 (GMT)"
    assert stated("£50,000", extra="not stated") == "£50,000"


def test_portal_own_pages():
    fts = "https://www.find-tender.service.gov.uk"
    junk = [fts + p for p in ("/Home/Contact", "/Home/Privacy", "/contact-us", "/Home/Cookies?x=1", "/provide-feedback", "/provide-feedback-and-contact/?context=feedback", "/Developer/Documentation",
                              "/accessibility-statement", "/terms-and-conditions")] + ["https://ted.europa.eu", "https://ted.europa.eu/en/",
        "https://supplier-information.find-tender.service.gov.uk/provide-feedback-and-contact/?context=feedback"]
    real = [fts + "/Notice/001234-2026", fts + "/Register", "https://ted.europa.eu/en/notice/-/detail/123-2026", "https://x.delta-esourcing.com/respond/ABC",
            "https://procontract.due-north.com/Login", "https://www.contractsfinder.service.gov.uk/Notice/terms-of-reference", "https://council.gov.uk/privacy"]
    assert [u for u in junk if not deep_scrape.is_portal_chrome(u)] == []
    assert [u for u in real if deep_scrape.is_portal_chrome(u)] == []
    assert deep_scrape._classify(junk[0]) == "skip" and deep_scrape._classify(real[3]) == "portal"
    saved = {"action_items": [{"type": "portal", "url": junk[0]}, {"type": "portal", "url": real[3]}, {"type": "form", "url": "https://forms.gle/x"}], "deadlines": [1]}
    assert [a["url"] for a in deep_scrape.drop_portal_chrome(saved)["action_items"]] == [real[3], "https://forms.gle/x"]
    host = "www.find-tender.service.gov.uk"
    assert not deep_scrape._relevant_subpage(fts + "/Developer/Documentation", "Data and API", host)
    assert deep_scrape._relevant_subpage(fts + "/Notice/001234-2026", "View notice", host)


def test_briefing_prompt():
    with open(os.path.join(os.path.dirname(__file__), "..", "server.py"), encoding="utf-8") as fh:
        src = fh.read()
    part = src[src.index("def api_tender_deep_ai"):src.index("def api_tender_deep_saved_form")]
    assert re.search(r"TODAY: \{datetime\.now\(\)", part) and "never show field names" in part and part.count("plain_words(") >= 3


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
    print("test_live_run_dec28: all passed")
