"""The declarations of a bid, when the AI repeated itself.

A paid run on live (29 Dec 2026) gave 195 lines, 94 of them different: "any interest in any organisation that may be a grant
body" 25 times, then a group, a contractor, a dormant company ... "Things to confirm" went from 23 to 101.
"""
from __future__ import annotations

import re
from typing import Any

_START = 10       # lines that share this many first words are one list
_REPEATS = 3      # this many exact repeats in one list: the AI was going round in circles
_MOST = 12        # a list this long that also repeats is noise; a shorter one can be real exclusion grounds and is kept
_DANGLING = {"that", "which", "may", "be", "is", "are", "a", "an", "the", "of", "or", "and", "for", "in", "to", "with", "by", "as",
             "any", "each", "every", "other", "such", "has", "have", "from", "on", "at", "if", "whether", "its", "their", "no", "not"}


def _said(line: str) -> str:
    m = re.search(r"\[CONFIRM\s*:?\s*(.*?)\]", line, re.I)
    return " ".join((m.group(1) if m else line).split())


def _shared_start(texts: list[str]) -> str:
    """What every text begins with, without a half phrase at its end ("... in any organisation that may be a")."""
    words = [t.split() for t in texts]
    n = 0
    while all(len(w) > n for w in words) and len({w[n].lower() for w in words}) == 1:
        n += 1
    kept = words[0][:n]
    while kept and kept[-1].lower().strip(",;:") in _DANGLING:
        kept.pop()
    return " ".join(kept).rstrip(",;:")


def tidy_lines(content: str) -> tuple[str, bool]:
    """(the text with no line said twice and a runaway list said once, whether there was a runaway list)."""
    lines = content.split("\n")
    groups: dict[str, list[str]] = {}
    for line in lines:
        said = _said(line)
        if said:
            groups.setdefault(" ".join(said.lower().split()[:_START]), []).append(said)
    runaway = {}
    for start, said in groups.items():
        different = list({s.lower(): s for s in said}.values())
        if len(said) - len(different) >= _REPEATS and len(different) > _MOST:
            runaway[start] = _shared_start(different)
    out, seen = [], set()
    for line in lines:
        said = _said(line)
        if not said:
            out.append(line)
            continue
        start = " ".join(said.lower().split()[:_START])
        if start in runaway:
            if start not in seen:
                seen.add(start)
                out.append(f"[CONFIRM: {runaway[start]}]")
            continue
        if said.lower() not in seen:
            seen.add(said.lower())
            out.append(line)
    return "\n".join(out), bool(runaway)


def tidy_declarations(bid_response: Any, only_runaway: bool = False) -> bool:
    """Tidies the declarations in place; True when they changed. only_runaway: for a saved bid, which the bidder may have
    edited, so it is touched only when it holds a runaway list. Its list of open items then loses the removed lines."""
    section = bid_response.get("declarations") if isinstance(bid_response, dict) else None
    before = section.get("content") if isinstance(section, dict) else None
    if not isinstance(before, str) or "\n" not in before:
        return False
    after, runaway = tidy_lines(before)
    if after == before or (only_runaway and not runaway):
        return False
    section["content"] = after
    asked = bid_response.get("all_placeholders")
    if isinstance(asked, list) and asked:
        gone = {line.strip() for line in before.split("\n")} - {line.strip() for line in after.split("\n")}
        bid_response["all_placeholders"] = [a for a in asked if not (isinstance(a, dict) and str(a.get("placeholder_text") or "").strip() in gone)]
    return True
