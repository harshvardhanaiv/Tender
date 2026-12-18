"""Live test after PR #156 and #157 (18 Dec 2026): the server side of the fixes.

N2  the shared bid plan link no longer gives the owner's sign-in email or the other delegates' emails.
F5  a saved run opened from History comes without its files' contents (they made it ~27 MB); ?files=1 adds them.
N1  the free pre-check of a Clarifications run reads for 25 s at most.
Fit check: a document's issue date is named as such, and one with no expiry date is said to be current.
"""
import json
import re
from datetime import date
from pathlib import Path

from tender_app import company_evidence as ce
from tender_app.blueprints import plan_bp

ROOT = Path(__file__).resolve().parents[1]
SERVER = (ROOT / "server.py").read_text(encoding="utf-8")


def test_shared_plan_state_has_no_owner_email():
    state = {"items": {"a": {"done": True, "by": "owner@example.com", "at": "x"},
                       "b": {"done": True, "by": "Jo Delegate"},
                       "c": {"note": "n", "note_by": "other.person@example.org"},
                       "d": {"done": True, "by": "me@example.net"}},
             "sections": {"s1": ["line"]}}
    out = plan_bp._state_for_link(state, "owner@example.com", "Sam Owner", "me@example.net")
    text = json.dumps(out)
    assert "owner@example.com" not in text and "other.person@example.org" not in text
    assert out["items"]["a"]["by"] == "Sam Owner"
    assert out["items"]["b"]["by"] == "Jo Delegate"
    assert out["items"]["c"]["note_by"] == "o***@example.org"
    assert out["items"]["d"]["by"] == "me@example.net"     # the viewer's own
    assert out["sections"] == {"s1": ["line"]}
    assert state["items"]["a"]["by"] == "owner@example.com"  # the stored state is untouched


def test_mask_email():
    assert plan_bp._mask_email("jane@example.com") == "j***@example.com"
    assert plan_bp._mask_email("Jane") == "Jane"


def test_share_reply_uses_label_and_names():
    src = (ROOT / "tender_app" / "blueprints" / "plan_bp.py").read_text(encoding="utf-8")
    assert '"owner": owner_label' in src
    assert '"email": x["email"]' not in src
    assert 'return jsonify({"ok": True, "state": _state_for_link(state, d["owner"], owner_label, d["email"])})' in src


def test_history_record_without_file_contents():
    assert '_files_for_reply(json.loads(row[5]) if row[5] else [], request.args.get("files") == "1")' in SERVER
    m = re.search(r"    def _files_for_reply\(files, full\):\n(?:        .*\n|\n)+", SERVER)
    ns = {}
    exec("def _make():\n" + m.group(0) + "    return _files_for_reply\n", ns)
    f = ns["_make"]()
    files = [{"filename": "a.pdf", "content": "QUJD" * 10}]
    lite = f(files, False)
    assert lite[0]["filename"] == "a.pdf" and "content" not in lite[0] and lite[0]["content_omitted"] is True
    assert f(files, True) == files
    prop = {"files": files, "other": 1}
    assert "content" not in f(prop, False)["files"][0] and f(prop, False)["other"] == 1


def test_precheck_reads_for_25_seconds_at_most():
    assert "_until = time.monotonic() + 25" in SERVER
    assert "if time.monotonic() > _until:" in SERVER


def test_fit_check_names_issue_date_and_undated_as_current():
    docs = [{"filename": "KML Quality Certificate.pdf", "issue_date": "2025-03-01"},
            {"filename": "Insurance.pdf", "expiry_date": "2025-01-01"}]
    block = ce.documents_block(docs, None, today=date(2026, 12, 18))
    assert "KML Quality Certificate (issued 2025-03-01, no expiry date)" in block
    assert 'One marked "no expiry date" is current' in block
    assert "Insurance (EXPIRED 2025-01-01)" in block
