"""Run: python tests/test_message_center.py   (the API part needs the dev database and skips itself without one)

10 Dec request: a Message center between "Bid on custom tender" and Credits (notifications and alerts), a scoring
criteria section with weights and strongest / weakest areas (issue 1.5), and the "do not bid" advice with its score,
reasons and an explanation on hover (issue 1.6)."""
import json
import os
import subprocess
import sys
import time
import uuid
from datetime import date, datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from tender_app.joined_files import joined_text  # noqa: E402  (app.js is kept as parts in web/js/app/)
os.environ["ENABLE_EMAIL_SCHEDULER"] = "0"
os.environ["ENABLE_SCHEDULERS"] = "0"
os.environ["EMAIL_DRY_RUN"] = "1"

RUN = uuid.uuid4().hex[:8]
USER = f"zz_mc_{RUN}@test.invalid"
CSRF = "test-csrf-token"
H = {"X-CSRF-Token": CSRF}


def read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


def test_live_messages():
    from tender_app import messages as mc
    today = date(2026, 12, 10)
    parse = lambda s: datetime.strptime(s, "%d/%m/%Y").date() if s else None  # noqa: E731
    d = mc.deadline_messages([("a:1", "Roads", "12/12/2026", "bidding"), ("a:2", "Old", "01/12/2026", "watching"),
                              ("a:3", "Far", "30/12/2026", "watching"), ("a:4", "No date", "", "watching")], parse, today)
    assert [m["key"] for m in d] == ["deadline:a:1:2026-12-12"] and d[0]["severity"] == "red"
    assert "in 2 days" in d[0]["title"]
    c = mc.credit_messages(8, [(8, datetime(2026, 12, 15)), (5, datetime(2027, 3, 1))], today)
    assert [m["key"] for m in c] == ["credits:low:low", "credits:expiry:2026-12-15"]
    assert "8 credits expire in 5 days" == c[1]["title"]
    assert mc.credit_messages(500, [], today) == []
    assert mc.credit_messages(0, [], today)[0]["severity"] == "red"
    m = mc.match_messages([("x:1", "Library", datetime(2026, 12, 9)), ("x:2", "Pool", datetime(2026, 12, 8))], today)
    assert m[0]["title"].startswith("2 new tenders") and "Library" in m[0]["body"]
    t = mc.task_messages([(7, "Write Q3", date(2026, 12, 9), "alex", None)], today)
    assert t[0]["severity"] == "red" and "overdue" in t[0]["body"]
    ch = mc.tender_change_messages([{"id": 5, "tender_key": "a:1", "kind": "deadline_changed", "message": "Moved", "severity": "warn"},
                                    {"id": None, "tender_key": "a:9", "kind": "clarification_changes", "message": "x"}], {"a:1": "Roads"})
    assert [x["key"] for x in ch] == ["deep:5"] and "Roads" in ch[0]["title"]


def test_state_and_order():
    from tender_app import messages as mc
    msgs = [{"key": "credits:low:low", "severity": "warn", "when": "2026-12-10"},
            {"key": "deadline:a:1:2026-12-12", "severity": "red", "when": "2026-12-10"},
            {"key": "m:3", "severity": "info", "when": "2026-12-10T09:00:00Z", "read": False},
            {"key": "matches:x", "severity": "info", "when": "2026-12-10"}]
    st = {"matches:x": (datetime.now(), datetime.now()), "credits:low:low": (datetime.now(), None)}
    out = mc.order(mc.apply_state(msgs, st))
    assert [m["key"] for m in out] == ["deadline:a:1:2026-12-12", "m:3", "credits:low:low"]
    assert out[-1]["read"] is True
    assert mc.valid_key("deep:4") and mc.valid_key("m:1") and not mc.valid_key("drop table") and not mc.valid_key("")


def test_page_wiring():
    html = read("web/index.html")
    i_custom, i_mc, i_cred = html.index('id="btnUploadCustomTender"'), html.index('id="btnMessageCenter"'), html.index('id="btnCredits"')
    assert i_custom < i_mc < i_cred, "Message center sits between Bid on custom tender and Credits"
    assert 'id="messageCenterPanel"' in html and "/message-center.js" in html and "/scoring-view.js" in html
    app = joined_text("app.js")
    assert "TFMessageCenter.open" in app and "bidplan:" in app
    # The Summary draws the scoring card from summaryScoringInner (its model/view split for React)
    assert "summaryScoringInner(s, row)" in app and "ScoringView.section" in app
    assert "html: pre.html" in app and "options.html" in app
    srv = read("server.py")
    assert '"key": "scoring"' in srv and '"scoring_criteria": _clean_scoring_criteria' in srv


def test_clean_scoring_criteria():
    from server import _clean_scoring_criteria
    out = _clean_scoring_criteria([{"criterion": "Technical", "weight": "50%", "category": "Technical"},
                                   {"criterion": "Price", "weight": None}, {"criterion": "", "weight": 10},
                                   {"criterion": "Silly", "weight": 400}, "junk"])
    assert out == [{"criterion": "Technical", "weight": 50, "category": "Technical"},
                   {"criterion": "Price", "weight": None, "category": ""},
                   {"criterion": "Silly", "weight": None, "category": ""}]


def test_clean_scoring_sub_criteria():
    from server import _clean_scoring_criteria
    out = _clean_scoring_criteria([
        {"criterion": "Quality", "weight": 60}, {"criterion": "Methodology", "parent": "Quality", "weight_in_parent": 50},
        {"criterion": "Team", "parent": "Quality", "weight": 15}, {"criterion": "Price", "weight": 40, "parent": "Price"}])
    assert out[1] == {"criterion": "Methodology", "weight": 30, "category": "", "parent": "Quality", "weight_in_parent": 50}
    assert out[2]["weight_in_parent"] == 25 and "parent" not in out[3], out


def test_scoring_view_sub_criteria():
    script = r"""
const S = require(process.argv[1]);
const strip = h => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const summary = [{criterion:"Quality",weight:60},{criterion:"Methodology",parent:"Quality",weight:30,weight_in_parent:50},
  {criterion:"Mobilisation",parent:"Quality",weight:15},{criterion:"Team",parent:"Quality"},{criterion:"Price",weight:40}];
const dec = {verdict:"Bid", fit_score:63, criteria:[{criterion:"Methodology",weight:30,rating:"strong"},
  {criterion:"Mobilisation",weight:15,rating:"partial"},{criterion:"Team",weight:15,rating:"none"},{criterion:"Price",weight:40,rating:"partial"}], mandatory:[]};
const whole = {verdict:"Bid", fit_score:60, criteria:[{criterion:"Quality",weight:60,rating:"strong"},{criterion:"Price",weight:40,rating:"partial"}]};
console.log(JSON.stringify({
  plain: strip(S.section({criteria: summary})),
  rated: strip(S.section({decision: dec, criteria: summary})),
  whole: strip(S.section({decision: whole, criteria: summary})),
  diss: strip(S.section({criteria: [{criterion:"Quality",weighting_percent:70,sub_criteria:["Approach (50%)","Resources - 30%","Risk 20%"]},{criterion:"Price",weighting_percent:30}]})),
  score: S.breakdown(S.normalise(summary).length ? dec.criteria : []).score,
  leaves: S.normalise(summary).map(r => [r.criterion, Math.round(r.weight)]),
}));
"""
    r = subprocess.run(["node", "-e", script, str(ROOT / "web/scoring-view.js")], capture_output=True, text=True, encoding="utf-8", check=True)
    o = json.loads(r.stdout)
    # the sub-criteria are what is marked; the main criterion is their heading with its own weight
    assert o["leaves"] == [["Methodology", 30], ["Mobilisation", 15], ["Team", 15], ["Price", 40]], o["leaves"]
    assert "Quality 3 sub-criteria 60%" in o["plain"] and "↳ Methodology 30% 50% of Quality" in o["plain"]
    assert "↳ Team ≈ 15% ≈ 25% of Quality" in o["plain"] and "shared equally" in o["plain"]
    assert "Quality 3 sub-criteria 60% 37.5 / 60" in o["rated"] and "↳ Team 15% 25% of Quality No evidence 0 / 15" in o["rated"]
    assert "Quality 60% Strong evidence 60 / 60 ↳ Methodology 30% 50% of Quality part of Quality" in o["whole"]
    assert "↳ Approach 35% 50% of Quality" in o["diss"] and "↳ Risk 14% 20% of Quality" in o["diss"]
    assert o["score"] == 58   # 30 + 7.5 + 0 + 20


def test_scoring_view_in_node():
    script = r"""
const S = require(process.argv[1]);
const d = {verdict:"No-bid", fit_score:20, criteria:[
  {criterion:"Technical approach", weight:50, rating:"none"}, {criterion:"Social value", weight:20, rating:"partial"},
  {criterion:"Price", weight:10, rating:"strong"}, {criterion:"Relevant experience", weight:20, rating:"none"}],
  mandatory:[{requirement:"Run a venue", status:"not met"}, {requirement:"Insurance", status:"met"}], capability_gaps:["no venue"]};
const b = S.breakdown(d.criteria);
const out = {score:b.score, groups:b.groups.map(g=>[g.name, g.share]), strongest:b.strongest.map(r=>r.criterion),
  weakest:b.weakest.map(r=>r.criterion), reasons:S.reasons(d), explain:S.explain(d), badge:S.badge(d),
  section:S.section({decision:d, criteria:[{criterion:"Social value", category:"Experience"}]}),
  equal:S.breakdown([{criterion:"A"},{criterion:"B"}]).rows.map(r=>r.share),
  advice:S.adviceHtml(d)};
console.log(JSON.stringify(out));
"""
    r = subprocess.run(["node", "-e", script, str(ROOT / "web/scoring-view.js")], capture_output=True, text=True, encoding="utf-8", check=True)
    o = json.loads(r.stdout)
    assert o["score"] == 20, o["score"]   # the same sum the server makes: 0 + 10 + 10 + 0
    assert ["Technical & quality", 50] in o["groups"] and ["Commercial / price", 10] in o["groups"]
    assert o["strongest"] == ["Price", "Social value"]
    assert o["weakest"][0] == "Technical approach"
    assert o["reasons"][0].startswith("Pass/fail requirement not met: Run a venue")
    assert any("50% of the marks" in x for x in o["reasons"])
    assert any("Technical approach (50%): none" in x for x in o["explain"])
    assert ">20<" in o["badge"] and "sv-tip" in o["badge"] and 'tabindex="0"' in o["badge"]
    assert "Strongest" in o["section"] and "Compliance (pass/fail): 1 of 2 met" in o["section"]
    assert "Experience" in o["section"]   # the Summary's category is used for the same criterion
    assert o["equal"] == [50, 50]
    assert "Advice: do not bid" in o["advice"] and "\n" not in o["advice"]


def _client(app, user):
    c = app.test_client()
    with c.session_transaction() as s:
        s.update(logged_in=True, username=user, email=user, last_activity=time.time(), csrf_token=CSRF)
    return c


def run_api():
    from server import create_app
    from tender_app.db import get_db_connection
    app = create_app()
    conn = get_db_connection()
    soon = (date.today() + timedelta(days=2)).strftime("%d/%m/%Y")
    with conn.cursor() as cur:
        cur.execute("INSERT INTO users (username, password_hash) VALUES (%s, 'x') ON CONFLICT DO NOTHING", (USER,))
        cur.execute("INSERT INTO pipeline (username, tender_key, title, source, submission_deadline, stage) VALUES (%s, %s, 'Roads', 'custom', %s, 'bidding')",
                    (USER, f"custom:{RUN}", soon))
        cur.execute("INSERT INTO credit_wallet (username, balance) VALUES (%s, 3)", (USER,))
    conn.commit()
    c = _client(app, USER)
    try:
        assert app.test_client().get("/api/messages").status_code == 401
        d = c.get("/api/messages").get_json()
        keys = [m["key"] for m in d["messages"]]
        assert any(k.startswith(f"deadline:custom:{RUN}:") for k in keys), keys
        assert "credits:low:low" in keys and d["unread"] == len(keys)
        # a delegate's update on a shared bid plan lands as one message for the day
        r = c.put("/api/bid-plan/tracker", json={"tender_key": f"custom:{RUN}", "title": "Roads bid",
                  "plan": {"title": "Roads bid", "steps": ["Register"]}}, headers=H)
        assert r.status_code == 200, r.get_json()
        r = c.post("/api/bid-plan/tracker/delegates", json={"tender_key": f"custom:{RUN}", "email": "sam@test.invalid",
                   "name": "Sam", "items": ["section:steps"], "send_email": False}, headers=H)
        tok = r.get_json()["token"]
        anon = app.test_client()
        plan = anon.get(f"/api/plan-share/{tok}").get_json()
        item = next(iter(plan["state"].get("items", {})), None)
        node = subprocess.run(["node", "-e", "const B=require(process.argv[1]);const d=JSON.parse(process.argv[2]);"
                               "console.log(B.sections(d.plan,d.state).find(s=>s.key==='steps').items[0].id)",
                               str(ROOT / "web/bid-plan-tracker.js"), json.dumps(plan)], capture_output=True, text=True, encoding="utf-8", check=True)
        iid = node.stdout.strip()
        assert anon.post(f"/api/plan-share/{tok}/item", json={"id": iid, "done": True, "label": "Register"}).status_code == 200
        assert anon.post(f"/api/plan-share/{tok}/item", json={"id": iid, "note": "Done today", "label": "Register"}).status_code == 200
        d = c.get("/api/messages").get_json()
        plan_msgs = [m for m in d["messages"] if m["kind"] == "plan"]
        upd = [m for m in plan_msgs if "updated your bid plan" in m["title"]]
        assert len(upd) == 1 and upd[0]["body"].splitlines()[0].startswith("Note on Register"), plan_msgs
        assert any("opened the bid plan" in m["title"] for m in plan_msgs)
        assert upd[0]["action"]["type"] == "bidplan" and item is None
        # read and dismiss: CSRF needed; remembered; live and stored messages alike
        assert c.post("/api/messages/read", json={"keys": ["credits:low:low"]}).status_code == 403
        assert c.post("/api/messages/read", json={"keys": ["credits:low:low", upd[0]["key"]]}, headers=H).status_code == 200
        d = c.get("/api/messages").get_json()
        by = {m["key"]: m for m in d["messages"]}
        assert by["credits:low:low"]["read"] and by[upd[0]["key"]]["read"]
        assert c.post("/api/messages/dismiss", json={"keys": ["credits:low:low"]}, headers=H).status_code == 200
        assert "credits:low:low" not in [m["key"] for m in c.get("/api/messages").get_json()["messages"]]
        assert c.post("/api/messages/read", json={"all": True}, headers=H).status_code == 200
        assert c.get("/api/messages").get_json()["unread"] == 0
        # another user sees none of it
        other = _client(app, f"zz_mc_{RUN}_other@test.invalid")
        assert not [m for m in other.get("/api/messages").get_json()["messages"] if RUN in m["key"] or m["kind"] == "plan"]
    finally:
        with conn.cursor() as cur:
            for t, col in (("user_messages", "username"), ("message_state", "username"), ("pipeline", "username"),
                           ("credit_wallet", "username"), ("bid_plan_delegates", "owner"), ("bid_plan_tracker", "owner"),
                           ("users", "username")):
                cur.execute(f"DELETE FROM {t} WHERE {col} = %s", (USER,))
        conn.commit()
        conn.close()


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            print("PASS", name)
    try:
        run_api()
        print("PASS api")
    except Exception as exc:  # noqa: BLE001
        if exc.__class__.__name__ in ("OperationalError", "RuntimeError") and "connect" in str(exc).lower():
            print("SKIP api (no database)")
        else:
            raise
