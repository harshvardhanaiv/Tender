"""Check that generated bid text only states facts the bidder actually supplied.

A model asked for a bid answer will invent plausible figures ("70% of staff live locally", "two apprentices", "SMSTS trained").
`ungrounded_claims` finds numbers and named certifications in the output that appear nowhere in the material it was given;
`flag_ungrounded` marks the sentences that carry them with [CONFIRM: ...] so a bidder cannot submit them unseen.

  ungrounded_claims(text, *sources)  -> sorted list of claim strings not found in any source
  flag_ungrounded(text, *sources)    -> (text with [CONFIRM] marks, claims)
"""
from __future__ import annotations

import re

_NUMBER_WORDS = "two three four five six seven eight nine ten eleven twelve dozen hundred thousand".split()
_CERTS = (r"ISO\s?\d{3,5}", r"SMSTS", r"CSCS", r"CHAS", r"SSIP", r"NEBOSH", r"IOSH", r"BREEAM", r"OHSAS\s?\d+", r"PAS\s?\d+",
          r"Cyber Essentials(?: Plus)?", r"Investors in People", r"Constructionline", r"SafeContractor", r"Achilles",
          r"Gas Safe", r"NICEIC", r"NAPIT", r"FORS", r"CCS", r"Living Wage", r"B Corp", r"Disability Confident")
_NUM = re.compile(r"(?<![\w.])£?\d[\d,]*(?:\.\d+)?\s?(?:%|k|m|bn|per cent|percent)?(?![\w])", re.I)
_WORD = re.compile(r"\b(" + "|".join(_NUMBER_WORDS) + r")\b", re.I)
_CERT = re.compile(r"\b(" + "|".join(_CERTS) + r")\b", re.I)
_YEAR = re.compile(r"^(19|20)\d{2}$")


_WORD_VAL = {w: str(i) for i, w in enumerate("zero one two three four five six seven eight nine ten eleven twelve".split())}
_PLACEHOLDER = re.compile(r"\[(?:NEEDS INPUT|CONFIRM)[^\]]*\]", re.I)


def _norm_num(s: str) -> str:
    if s.lower() in _WORD_VAL:
        return _WORD_VAL[s.lower()]
    t = re.sub(r"[£,\s]|per cent|percent", "", s.lower()).replace("%", "pc")
    m = re.fullmatch(r"(\d+(?:\.\d+)?)(k|m|bn)", t)
    if m:  # 420k == 420000
        v = float(m.group(1)) * {"k": 1e3, "m": 1e6, "bn": 1e9}[m.group(2)]
        return str(int(v)) if v == int(v) else str(v)
    return t


def _claims(text: str) -> list[str]:
    found: list[str] = []
    for m in _NUM.finditer(text):
        raw = m.group(0).strip()
        n = _norm_num(raw)
        if not n or _YEAR.match(n) or n in ("0", "1") or (n.isdigit() and int(n) <= 1 and "pc" not in n):
            continue
        found.append(raw)
    found += [m.group(0) for m in _WORD.finditer(text)]
    found += [m.group(0) for m in _CERT.finditer(text)]
    return found


def ungrounded_claims(text: str, *sources: str) -> list[str]:
    src = " ".join(s or "" for s in sources)
    src_nums = {_norm_num(c) for c in _claims(src)}
    src_low = re.sub(r"\s+", " ", src.lower())
    bad: set[str] = set()
    for c in _claims(_PLACEHOLDER.sub(" ", text or "")):
        key = _norm_num(c)
        if key in src_nums:
            continue
        if re.sub(r"\s+", " ", c.lower()) in src_low:
            continue
        # a plain number in the source written differently ("420k" vs "420,000") is accepted by value
        if key.endswith("k") and key[:-1].isdigit() and (key[:-1] + "000") in src_nums:
            continue
        bad.add(c.strip())
    return sorted(bad)


_SENT = re.compile(r"(?<=[.!?])\s+|\n+")


def flag_ungrounded(text: str, *sources: str) -> tuple[str, list[str]]:
    """Append a [CONFIRM] note to every sentence that holds a claim not found in the sources."""
    claims = ungrounded_claims(text, *sources)
    if not claims:
        return text, []
    out, pos = [], 0
    for m in re.finditer(r"[^\n]+", text):
        line = m.group(0)
        parts = re.split(r"(?<=[.!?])\s+", line)
        fixed = []
        for p in parts:
            hit = [c for c in claims if re.search(re.escape(c), p, re.I)]
            if hit and "[CONFIRM" not in p:
                p = p.rstrip() + f" [CONFIRM: {', '.join(hit[:3])} not found in your profile - check or remove]"
            fixed.append(p)
        out.append((m.start(), m.end(), " ".join(fixed)))
    res, last = [], 0
    for s, e, new in out:
        res.append(text[last:s])
        res.append(new)
        last = e
    res.append(text[last:])
    return "".join(res), claims
