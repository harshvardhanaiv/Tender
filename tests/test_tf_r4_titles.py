"""TF-R4 F3 (Client Feedback Fix Plan, release plan 7 Dec 2026): a tender is never saved or listed in History under the
stand-in a portal's silence produces ("Find a Tender Notice #ocds-h6vhtk-07cbb8") when its real title is known.
No portal is called. Run: python tests/test_tf_r4_titles.py"""
import os
import sys
from pathlib import Path

os.environ.setdefault("ENABLE_SCHEDULERS", "0")
os.environ.setdefault("ENABLE_EMAIL_SCHEDULER", "0")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import server  # noqa: E402


def test_stand_in_titles_are_replaced_by_the_real_one():
    assert server.is_stand_in_title("Find a Tender Notice #ocds-h6vhtk-07cbb8")
    assert server.is_stand_in_title("Contracts Finder Notice #abc-1") and server.is_stand_in_title("")
    assert not server.is_stand_in_title("Domestic Heating Service")
    real_find, real_details = server._find_tender_in_cache, server._get_tender_details_dict
    asked = []
    try:
        server._find_tender_in_cache = lambda s, r: {"title": "Domestic Heating Service"} if r == "ocds-h6vhtk-07cbb8" else None
        server._get_tender_details_dict = lambda s, r, **k: asked.append(r) or {"title": "From the portal"}
        assert server.real_tender_title("find_tender", "ocds-h6vhtk-07cbb8", "Find a Tender Notice #ocds-h6vhtk-07cbb8") == "Domestic Heating Service"
        assert server.real_tender_title("find_tender", "x1", "Find a Tender Notice #x1") == "From the portal"
        assert server.real_tender_title("find_tender", "x2", "Find a Tender Notice #x2", ask_portal=False) == "Find a Tender Notice #x2"
        assert server.real_tender_title("find_tender", "x3", "Roof repairs") == "Roof repairs"
        assert asked == ["x1"], asked
        server._get_tender_details_dict = lambda s, r, **k: {"title": "Find a Tender Notice #x4", "_stub": True}
        assert server.real_tender_title("find_tender", "x4", "") == "", "nothing better: as it came"
    finally:
        server._find_tender_in_cache, server._get_tender_details_dict = real_find, real_details
    src = Path(server.__file__).read_text(encoding="utf-8")
    assert src.count("clean_history_title(real_tender_title(source, resource_id, title), HISTORY_TITLE_FALLBACK)") == 5  # + the Deep analysis History save (9 Dec)
    print("ok: a stand-in title is replaced by the stored or the portal's real title before it is saved")


def test_a_bare_notice_id_is_a_stand_in_and_a_reopened_item_gets_the_real_title():
    """Live test 14 Dec: a bid reopened from History was headed with its raw notice ID."""
    for t in ("ocds-h6vhtk-0571d2", "041234-2026", "tender_12345", "PROC/2026/0042"):
        assert server.is_stand_in_title(t), t
    assert server.is_stand_in_title("abc-xyz", "ABC-XYZ"), "the item's own id"
    for t in ("Domestic Heating Service", "Roof repairs 2026-27", "Lot 2: Windows", "Catering"):
        assert not server.is_stand_in_title(t), t
    src = Path(server.__file__).read_text(encoding="utf-8")
    assert '"tender_title": _reopened_title(username, row[1], row[2], row[3]),' in src
    real_find = server._find_tender_in_cache
    try:
        server._find_tender_in_cache = lambda s, r: {"title": "Domestic Heating Service"} if r == "041234-2026" else None
        assert server.real_tender_title("find_tender", "041234-2026", "041234-2026", ask_portal=False) == "Domestic Heating Service"
    finally:
        server._find_tender_in_cache = real_find
    print("ok: a bare notice ID is replaced by the real title, and a reopened item is shown under it")


if __name__ == "__main__":
    test_stand_in_titles_are_replaced_by_the_real_one()
    test_a_bare_notice_id_is_a_stand_in_and_a_reopened_item_gets_the_real_title()
    print("ALL PASSED")
