"""GET /api/fit-scores: a user's saved AI fit scores (28 Dec 2026). No database needed."""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from flask import Flask

from tender_app import fit_sync
from tender_app.blueprints import fit_scores_bp as fs


class _Cur:
    def __init__(self, *results): self.results, self.sql = list(results), []
    def execute(self, sql, params=None): self.sql.append((sql, params))
    def fetchall(self): return self.results.pop(0)


def test_saved_scores():
    h = fit_sync.profile_hash("Roofing", "{}")
    cur = _Cur([(7, "Roofing", None)], [
        ("pcs:1", "7", 82, json.dumps({"profile_hash": h, "reasons": ["a"] * 6, "gaps": ["b"], "summary": "ok"}), 1000.5),
        ("pcs:2", "7", 60, json.dumps({"profile_hash": "older"}), 900),
        ("pcs:3", "7", 0, None, 800), ("pcs:4", "7", 50, "[]", 700)])
    got = fs.saved_scores(cur, "u")
    assert [(r["key"], r.get("score"), r.get("band"), r.get("stale")) for r in got] == [
        ("pcs:1", 82, "strong", None), ("pcs:2", None, None, True), ("pcs:3", 0, "weak", None), ("pcs:4", 50, "possible", None)]
    assert got[0]["at"] == 1000500 and got[0]["reasons"] == ["a"] * 4 and got[0]["summary"] == "ok"
    assert all(params[0] == "u" for _, params in cur.sql), "only this user's rows"
    assert fs.saved_scores(_Cur([]), "u") == []


def test_needs_sign_in():
    class Conn:
        def cursor(self): return _Cur([])
        def close(self): pass
    app = Flask(__name__); app.secret_key = "t"
    app.register_blueprint(fs.init_fit_scores_blueprint(lambda: Conn()))
    c = app.test_client()
    assert c.get("/api/fit-scores").status_code == 401
    with c.session_transaction() as s: s["logged_in"], s["username"] = True, "u"
    assert c.get("/api/fit-scores").get_json() == {"ok": True, "scores": []}


if __name__ == "__main__":
    test_saved_scores(); test_needs_sign_in()
    print("test_fit_scores_api: all passed")
