"""UX test 28 Dec: a tender's value reaches the model with its currency (B10). Run: python tests/test_ux_fixes_dec28.py"""
import re
from pathlib import Path

SRC = (Path(__file__).resolve().parents[1] / "server.py").read_text(encoding="utf-8")
ns = {"re": re}
exec(SRC[SRC.index("def _value_with_currency("):SRC.index("def _parse_deadline_date(")], ns)
v = ns["_value_with_currency"]
assert v({"estimated_value_eur": "85000", "source": "custom"}) == "£85,000"
assert v({"estimated_value_eur": "1,250,000.50", "source": "find_tender"}) == "£1,250,000.50"
assert v({"estimated_value_eur": "90000", "source": "etenders_ie"}) == "€90,000"
assert v({"estimated_value_eur": "85000 GBP", "source": "find_tender"}) == "85000 GBP"
assert v({"estimated_value_eur": "—", "source": "custom"}) == "—" and v({}) == ""
print("5 passed, 0 skipped, 0 failed")
