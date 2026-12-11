"""Speed up CSS matching by rewriting rules that end in :is(...).

Chrome sorts rules by the last class, id or tag in each selector, and only tries a rule on elements that have it.
A selector that ends in `:is(.a, .b)` has none of those, so it is tried on every element of the page (about 1,900 at
start-up), at every style update. `PREFIX :is(.a, .b)REST` is rewritten to `PREFIX .aREST, PREFIX .bREST` only where
that is exactly the same rule: every argument is one compound selector (no combinator, no pseudo-element, no vendor
prefix) and all arguments have the same specificity, so :is()'s "highest argument" specificity changes nothing.
Anything else is left alone. Comments, formatting and declarations are kept as they are.

    python scripts/css_expand_is.py            # list what can be rewritten
    python scripts/css_expand_is.py --write    # rewrite it
    python scripts/css_expand_is.py --check    # exit 1 if anything can be rewritten (used by the tests)

See docs/FRONTEND_BUILD.md, "Start-up hot spots".
"""
import re, sys

def split_top(s, seps):
    out, d, cur, q = [], 0, "", None
    for ch in s:
        if q:
            cur += ch
            if ch == q: q = None
            continue
        if ch in "\"'": q = ch; cur += ch; continue
        if ch in "([": d += 1
        elif ch in ")]": d -= 1
        if d == 0 and ch in seps:
            out.append(cur); cur = ""
            continue
        cur += ch
    out.append(cur)
    return out

def has_combinator(s):
    d = 0; q = None
    st = s.strip()
    for ch in st:
        if q:
            if ch == q: q = None
            continue
        if ch in "\"'": q = ch; continue
        if ch in "([": d += 1
        elif ch in ")]": d -= 1
        elif d == 0 and ch in " >+~\n\t": return True
    return False

def specificity(comp):
    """specificity of one compound selector (no combinators)."""
    a = b = c = 0
    i = 0; s = comp
    while i < len(s):
        ch = s[i]
        if ch == "#":
            a += 1; i += 1
            while i < len(s) and re.match(r"[\w-]", s[i]): i += 1
        elif ch == ".":
            b += 1; i += 1
            while i < len(s) and re.match(r"[\w-]", s[i]): i += 1
        elif ch == "[":
            b += 1; d = 0
            while i < len(s):
                if s[i] == "[": d += 1
                elif s[i] == "]":
                    d -= 1
                    if d == 0: i += 1; break
                i += 1
        elif ch == ":":
            if s.startswith("::", i): return None  # pseudo-element: not handled
            m = re.match(r":([\w-]+)", s[i:])
            if not m: return None
            name = m.group(1); i += len(m.group(0))
            if name.startswith("-"): return None
            if i < len(s) and s[i] == "(":
                d = 0; j = i
                while j < len(s):
                    if s[j] == "(": d += 1
                    elif s[j] == ")":
                        d -= 1
                        if d == 0: break
                    j += 1
                inner = s[i + 1:j]; i = j + 1
                if name == "where": continue
                if name in ("is", "not", "has", "matches"):
                    best = (0, 0, 0)
                    for arg in split_top(inner, ","):
                        arg = arg.strip()
                        if has_combinator(arg): return None
                        sp = specificity(arg)
                        if sp is None: return None
                        best = max(best, sp)
                    a += best[0]; b += best[1]; c += best[2]
                else:
                    b += 1  # :nth-child(...) etc.
            else:
                b += 1
        elif ch == "*":
            i += 1
        elif re.match(r"[a-zA-Z]", ch):
            c += 1
            while i < len(s) and re.match(r"[\w-]", s[i]): i += 1
        else:
            return None
    return (a, b, c)

def rightmost_split(sel):
    """(prefix, rightmost compound) at the last top-level combinator."""
    d = 0; q = None; last = 0
    for i, ch in enumerate(sel):
        if q:
            if ch == q: q = None
            continue
        if ch in "\"'": q = ch; continue
        if ch in "([": d += 1
        elif ch in ")]": d -= 1
        elif d == 0 and ch in " >+~\n\t": last = i + 1
    return sel[:last], sel[last:]

def expand_selector(sel):
    lead = sel[: len(sel) - len(sel.lstrip())]
    core = sel.strip()
    prefix, comp = rightmost_split(core)
    if not comp.startswith(":is("):
        return None
    d = 0; j = 3
    while j < len(comp):
        if comp[j] == "(": d += 1
        elif comp[j] == ")":
            d -= 1
            if d == 0: break
        j += 1
    inner, rest = comp[4:j], comp[j + 1:]
    args = [a.strip() for a in split_top(inner, ",")]
    if len(args) < 1 or any(not a for a in args): return None
    specs = set()
    for a in args:
        if has_combinator(a) or a.startswith(":") and not re.match(r":(hover|focus|focus-visible|focus-within|active|disabled|checked|root)\b", a): return None
        if "::" in a or ":-" in a or "\\" in a: return None
        sp = specificity(a)
        if sp is None: return None
        specs.add(sp)
    if len(specs) != 1: return None
    # rest: only pseudo-classes / pseudo-elements / attributes, no further type or class glued awkwardly
    if rest and not re.match(r"^(:|\[)", rest): return None
    # an argument starting with a type selector must stay first in the compound: it is, since rest is appended
    out = []
    for a in args:
        if rest.startswith("::") or rest.startswith(":") or rest.startswith("["):
            out.append(prefix + a + rest)
        else:
            out.append(prefix + a)
    return out

def transform(css):
    """Walk the rules and rewrite selector lists; everything else is kept byte for byte."""
    i = 0; n = len(css); changed = 0
    prelude_start = 0
    while i < n:
        if css.startswith("/*", i):
            j = css.find("*/", i + 2)
            i = n if j < 0 else j + 2
            continue
        ch = css[i]
        if ch in "\"'":
            j = i + 1
            while j < n and css[j] != ch:
                j += 2 if css[j] == "\\" else 1
            i = j + 1
            continue
        if ch == "{":
            # leading white space and comments belong before the selector list, not in it
            lead_m = re.match(r"(\s*(?:/\*.*?\*/\s*)*)", css[prelude_start:i], flags=re.S)
            prelude_start += len(lead_m.group(1))
            prelude = css[prelude_start:i]
            if not prelude.strip().startswith("@") and ":is(" in prelude and "/*" not in prelude:
                new = []; did = False
                for s in split_top(prelude, ","):
                    e = expand_selector(s)
                    if e:
                        did = True
                        lead = s[: len(s) - len(s.lstrip())]
                        trail = s[len(s.rstrip()):]
                        indent = lead.split("\n")[-1] if "\n" in lead else ""
                        new.append(lead + (",\n" + indent).join(e) + trail)
                    else:
                        new.append(s)
                if did:
                    changed += 1
                    joined = ",".join(new)
                    css = css[:prelude_start] + joined + css[i:]
                    n = len(css); i = prelude_start + len(joined)
            prelude_start = i + 1; i += 1
            continue
        if ch in "};":
            prelude_start = i + 1
        i += 1
    return css, changed


DEFAULT_FILES = ["web/theme.css", "web/pages.css", "web/responsive-fixes.css", "web/mobile.css", "web/workspace.css",
                 "web/tooltips.css", "web/growth-studio.css", "web/buyer-workspace.css", "web/connections.css",
                 "web/funding.css"]


def default_files(root):
    import glob, os
    files = [os.path.join(root, f) for f in DEFAULT_FILES]
    files += sorted(glob.glob(os.path.join(root, "web", "css", "styles", "*.css")))
    return [f for f in files if os.path.exists(f)]


if __name__ == "__main__":
    import os
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    write, check = "--write" in sys.argv, "--check" in sys.argv
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    total = 0
    for f in args or default_files(root):
        src = open(f, encoding="utf-8").read()
        new, c = transform(src)
        total += c
        if c:
            print(f, c, "rules can be rewritten")
            if write:
                open(f, "w", encoding="utf-8").write(new)
    print("total", total)
    if check and total:
        sys.exit(1)
