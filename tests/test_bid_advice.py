"""The bid advice stays the same for the same evidence (28 Dec 2026: one tender gave 0, 50, 0 and 50, with three verdicts). No AI, no database."""
import json
import os
import sys
import threading

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tender_app import bid_decision as bd


def decide(criteria, **more):
    rows = [{"criterion": c[0], "rating": c[1], "weight": c[2] if len(c) > 2 else None} for c in criteria]
    return bd.normalise_decision({"criteria": rows, "mandatory": [], "partner_for": [], **more}, [], False)


def test_verdict_comes_from_the_evidence():
    crit = [("Dashboards", "strong"), ("Hosting", "strong"), ("Training", "partial")]
    assert {decide(crit, verdict=v)["verdict"] for v in ("Bid", "No-bid", "Bid with partner", "")} == {"Bid"}
    assert decide([("A", "none"), ("B", "none"), ("C", "partial")], verdict="Bid", partner_for=["x"])["verdict"] == "No-bid"
    assert decide([("A", "partial"), ("B", "partial")])["verdict"] == "Bid with partner", "only related work shown"
    # a main part with no evidence: never a plain bid, and the reason is given
    d = decide([("Reports", "strong"), ("Insight", "strong"), ("Till systems", "none")])
    assert d["fit_score"] == 67 and d["verdict"] == "Bid with partner" and d["adjusted_because"] == ["nothing in your company data shows Till systems"], d
    # a school roofer on a school roof: small gaps give a partner nothing to do
    d = decide([("Price", "none", 40), ("School roofing", "strong", 25), ("Safety", "partial", 15), ("Programme", "partial", 10), ("Social value", "none", 10)])
    assert d["fit_score"] == 58 and d["verdict"] == "Bid" and d["adjusted_because"] == [], d
    # pass/fail
    bad = [{"requirement": "Gas Safe", "status": "not met"}]
    assert decide(crit, mandatory=bad)["verdict"] == "No-bid"
    d = decide(crit, mandatory=bad, partner_for=["gas"])
    assert d["verdict"] == "Bid with partner" and d["adjusted_because"] == ["1 mandatory requirement(s) not met"], d
    assert decide([]) is None, "nothing judged, no advice"


def test_headings_and_price_are_not_rated():
    d = decide([("Award criteria", "none"), ("Dashboards", "strong"), ("Technical quality", "none")])
    assert [c["criterion"] for c in d["criteria"]] == ["Dashboards"]
    assert len(decide([("Award criteria", "partial")])["criteria"]) == 1, "kept when there is nothing else"
    assert len(decide([("Quality of training", "none"), ("Technical support", "strong")])["criteria"]) == 2
    for name, price in (("Price", True), ("Commercial submission", True), ("Total cost of ownership", False), ("Cost consultancy experience", False), ("Commercial property repairs", False)):
        assert bd.is_price(name) is price, name
    assert {decide([("Price", r, 50), ("Work", "strong", 50)])["fit_score"] for r in ("strong", "none", "partial")} == {75}


def _call(replies):
    lock, left = threading.Lock(), list(replies)
    def call(system, user, max_tokens):
        with lock:
            r = left.pop(0)
        if isinstance(r, Exception):
            raise r
        return r
    return call


def reply(*ratings):
    return json.dumps({"criteria": [{"criterion": f"C{i}", "rating": r} for i, r in enumerate(ratings)]})


def test_middle_of_three_readings():
    high, mid, low = reply("strong", "strong"), reply("strong", "partial"), reply("none", "none")
    for order in ((high, mid, low), (low, high, mid), (mid, low, high)):
        assert bd.assess_bid(_call(order), "P", [], False)["fit_score"] == 75
    # a reply that broke off after "Price: strong" scored 100: not used
    cut = '{"criteria": [{"criterion": "C0", "rating": "strong"}, {"criterion": "C1", "rat'
    assert bd.assess_bid(_call((cut, mid, cut)), "P", [], False)["fit_score"] == 75
    assert bd.assess_bid(_call((RuntimeError("down"), high, low)), "P", [], False)["fit_score"] == 0, "two left: the careful one"
    assert bd.assess_bid(_call((RuntimeError("down"),) * 3), "P", [], False) is None


def test_same_notice():
    full = "We need a print supplier for prospectuses and signage. Storage is included. Bids by post are not accepted."
    assert bd.same_notice(full, full[:40]) and bd.same_notice(full[:40] + "...", full) and bd.same_notice(full, "<p>" + full.upper() + "</p>")
    assert not bd.same_notice(full, full + " UPDATE: signage has been removed."), "added after the end"
    assert not bd.same_notice(full, full.replace("print", "web"))
    kept = [{"text": full, "n": 1}, {"text": full.replace("print", "web"), "n": 2}]
    assert bd.kept_reading(kept, full)["n"] == 1 and bd.kept_reading(kept, "Roofing works") is None


def test_prompt():
    p = bd.decision_prompt({}, company="X", company_data="", company_context="", answer_bank="", warnings=[], closed=False)
    assert "4 to 6 main pieces of work" in p and '"verdict"' not in p and "should bid for this tender" in p


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
    print("test_bid_advice: all passed")
