"""CSS rules must not end in an :is(...) that could be written as plain selectors (Phase 2, 11 Dec 2026).

Such a rule is tried against every element of the page at every style update; written out it is only tried on
elements with that class. scripts/css_expand_is.py --write fixes any it finds. See docs/FRONTEND_BUILD.md."""
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import css_expand_is as cx  # noqa: E402


def test_no_rule_ends_in_an_expandable_is():
    r = subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "css_expand_is.py"), "--check"],
                       capture_output=True, text=True)
    assert r.returncode == 0, "run: python scripts/css_expand_is.py --write\n" + r.stdout


def test_expands_only_when_it_is_the_same_rule():
    out, n = cx.transform("body.x :is(.a, .b):hover { color: red; }")
    assert n == 1 and out == "body.x .a:hover,\nbody.x .b:hover { color: red; }"
    # mixed specificity (:is takes the highest): left alone
    assert cx.transform("body.x :is(.a, #b) { color: red; }")[1] == 0
    # an argument with a combinator: left alone
    assert cx.transform("body.x :is(.a .c, .b) { color: red; }")[1] == 0
    # :is() not at the end: left alone
    assert cx.transform(":is(.a, .b) .c { color: red; }")[1] == 0
    # comments before the rule are kept where they are
    assert cx.transform("/* note */\nbody :is(td, th) { x: 1 }")[0] == "/* note */\nbody td,\nbody th { x: 1 }"
