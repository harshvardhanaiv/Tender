"""Run: python tests/test_company_evidence.py

11 Dec: a bidder uploaded a Social Value policy and a Sustainability policy to the company, and the fit check still said
"No evidence for Social Value / Sustainability" with the same 38/100 every time. The documents on file now go into the
fit check, and its saved answer is not reused once they change."""
import os
import sys
import tempfile
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from tender_app import company_evidence as ce  # noqa: E402
from tender_app.doc_date_extractor import extract_text_from_file  # noqa: E402


def main():
    tmp = tempfile.mkdtemp()
    sv = os.path.join(tmp, "Social_Value_Policy.txt")
    Path(sv).write_text("M A Security Systems Social Value Policy. We employ local apprentices and volunteer 200 hours a year.")
    docs = [
        {"id": 1, "filename": "Social_Value_Policy.txt", "file_path": sv, "file_size": 99, "expiry_date": None, "uploaded_at": "a"},
        {"id": 2, "filename": "NSI Gold certificate.pdf", "file_path": "/nope.pdf", "file_size": 5, "expiry_date": "2027-03-01", "uploaded_at": "b"},
        {"id": 3, "filename": "Old insurance.pdf", "file_path": sv, "file_size": 7, "expiry_date": "2025-01-01", "uploaded_at": "c"},
        {"id": 4, "filename": "Social_Value_Policy.txt", "file_path": sv, "file_size": 99, "expiry_date": None, "uploaded_at": "d"},
    ]
    block = ce.documents_block(docs, extract_text_from_file, today=date(2026, 12, 11))
    assert "3 documents on file" in block, block          # the duplicate upload is listed once
    assert "- Social Value Policy" in block
    assert "- NSI Gold certificate (valid until 2027-03-01)" in block
    assert "- Old insurance (EXPIRED 2025-01-01)" in block
    assert "[Social Value Policy] M A Security Systems Social Value Policy. We employ local apprentices" in block
    assert block.count("[Old insurance]") == 0, "an expired document gives no extract"
    assert len(block) <= 5500
    # names only when nothing can be read
    assert "- NSI Gold certificate" in ce.documents_block(docs, None)
    assert ce.documents_block([], extract_text_from_file) == ""
    # a long document is cut, the list always fits
    big = os.path.join(tmp, "Sustainability.txt")
    Path(big).write_text("carbon " * 20000)
    many = [{"id": i, "filename": f"Doc {i}.txt", "file_path": big, "file_size": i} for i in range(30)]
    b2 = ce.documents_block(many, extract_text_from_file, max_total=3000)
    assert len(b2) <= 3000 and "- Doc 29" in b2
    # the fingerprint changes when a document is added, replaced or re-dated
    f1 = ce.fingerprint(docs)
    assert f1 and f1 == ce.fingerprint(list(reversed(docs)))
    assert ce.fingerprint(docs[:3]) != f1
    assert ce.fingerprint([{**docs[1], "expiry_date": "2028-01-01"}, docs[0], docs[2], docs[3]]) != f1
    assert ce.fingerprint([]) == ""

    # server wiring: the fit check reads the documents and keys its saved answer on them
    src = (ROOT / "server.py").read_text(encoding="utf-8")
    i = src.index("def api_bid_check():")
    body = src[i:i + 6000]
    assert body.index("_load_bidder_context(username, profile_id, _bp)") < body.index("hit = _BID_CHECK_CACHE.get(key)")
    assert '_bp.get("docs_key", "")' in body
    assert 'company_context=_bp.get("documents", "")' in body and 'answer_bank=_bp.get("answer_bank", "")' in body
    j = src.index("def _load_bidder_context(")
    loader = src[j:j + 5000]
    assert "FROM company_profile_documents WHERE profile_id=%s AND username=%s" in loader
    print("test_company_evidence: ok")


if __name__ == "__main__":
    main()
