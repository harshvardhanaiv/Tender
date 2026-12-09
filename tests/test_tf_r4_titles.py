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


if __name__ == "__main__":
    test_stand_in_titles_are_replaced_by_the_real_one()
    print("ALL PASSED")
