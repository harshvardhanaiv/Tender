"""One subject per clarification question.

29 Dec 2026 (Tessa's Colchester tender): two questions each asked six things ("Which certificates must be supplied and by whom,
what are the required guarantees, what must be in the handover pack, what are the defects response times, must installations be
certified through FENSA, and does resident satisfaction affect payment?"). A buyer cannot give one answer to that, and a part
is easily missed. A question of three or more subjects becomes one question for each; two linked points stay together
("which areas stay in use and what segregation is required"). No AI is used, so nothing is added to what was asked."""
from __future__ import annotations

import copy
import re

MOST = 8            # questions made from one
_KEEP = ("contradiction", "pack_check", "missing_document")
_AUX = r"(?:is|are|was|were|does|do|did|must|will|would|can|could|should|shall|may|has|have)"
_ASKS = rf"(?:which|what|who|whose|whom|where|when|how|whether|{_AUX})"
# "how are they evaluated", "must it be booked": such a clause leans on the one before it, so it stays with it
_LEANS = r"(?:\S+\s+){1,4}(?:they|it|them|these|those|this|its|their)\b"
# ", which is attached at Annex A," tells more about the thing before it; ", and which is ..." asks
_RELATIVE = rf"(?:which|who|whose|whom|where|when)\s+{_AUX}\b"
_NEXT = rf"{_ASKS}\b(?!\s*[,;?])(?!\s+or\s+not\b)"
_CUT = re.compile(rf"\?\s+(?:and\s+)?(?=[A-Z])(?!{_LEANS})"
                  rf"|[,;]\s+(?:and|or)\s+(?!{_LEANS})(?={_NEXT})"
                  rf"|[,;]\s+(?!{_LEANS})(?!{_RELATIVE})(?={_NEXT})"
                  rf"|;\s+(?:and\s+)?(?=if\b)")
_CUT_NOUN = re.compile(r"[,;]\s+(?:and\s+)?(?=(?:the|any)\s+[a-z])")
_LISTS = re.compile(r"^(please (?:confirm|clarify|state|provide|advise)|what (?:is|are)|can you (?:confirm|clarify))\s+(?=(?:the|any|which|what|who|how|whether)\b)", re.I)
_OPENS = re.compile(rf"^(?:(?:which|what|who|whose|how|{_AUX})\b|(?:where|when)\s+{_AUX}\b)", re.I)
_BRACKETS = re.compile(r"\([^()]*\)|\"[^\"]*\"|“[^”]*”")
_ASSUMES = re.compile(r"^((?:our|the) (?:bid|price|tender|submission|offer) assumes|we assume)\s+(that\s+)?", re.I)


def _pieces(text: str) -> list[str]:
    """The text cut between its subjects; commas inside brackets and quotations do not count. A question that opens with
    the facts ("The Form of Tender says ..., but ...") is left whole: its parts need them."""
    listing = bool(_LISTS.match(text))
    if not listing and not _OPENS.match(text):
        return [text]
    masked = _BRACKETS.sub(lambda m: "\u0001" * len(m.group(0)), text)
    cuts = [m.span() for m in _CUT.finditer(masked)]
    if listing:   # "What are the working hours, ..., the notice periods, ...": a list of things
        cuts += [m.span() for m in _CUT_NOUN.finditer(masked)]
    out, start, condition = [], 0, False
    for a, b in sorted(set(cuts)):
        if a < start or len(text[start:a].split()) < 4:
            continue
        if re.match(r"if\b", text[start:a], re.I) and not condition:
            condition = True   # "if no visit is arranged, how should ...": the condition stays with its question
            continue
        out.append(text[start:a])
        start, condition = b, False
    if out and len(text[start:].split()) < 4:
        start = text.rindex(out.pop(), 0, start)
    out.append(text[start:])
    return [p.strip(" ,;") for p in out]


def _as_question(piece: str, lead: str) -> str:
    body = piece.strip().rstrip("?. ,;")
    first = body.split(" ", 1)[0].lower()
    if _LISTS.match(body) and not re.match(r"what (?:is|are)\b", body, re.I):
        rest = _LISTS.sub("", body, count=1)
        if re.match(r"(?:which|what|who|how)\b", rest, re.I) and re.search(r"\b(?:is|are|must|will|apply|applies|can|should)\b", rest):
            body, first = rest, rest.split(" ", 1)[0].lower()   # "Please confirm which ... must ..." -> "Which ... must ...?"
        else:
            return body[0].upper() + body[1:] + "."
    if first == "whether":
        return f"Please confirm {body}."
    if re.fullmatch(_ASKS, first):
        return body[0].upper() + body[1:] + "?"
    if re.match(r"what (?:is|are)", lead, re.I):
        return f"{lead[0].upper()}{lead[1:]} {body}?"
    return f"Please confirm {body}."


def _words(text: str) -> set[str]:
    skip = {"which", "what", "that", "this", "with", "must", "will", "from", "have", "whether", "please", "confirm", "provide",
            "required", "requir", "contra", "assume", "assumes", "there", "their", "they", "bidder"}
    return {w[:6] for w in re.findall(r"[a-z][a-z-]{3,}", text.lower()) if w not in skip and w[:6] not in skip}


def _share_assumption(text: str, questions: list[str]) -> list[str]:
    """Each part of "Our bid assumes A, B and that C" goes with the question it is about; one about none goes with the first."""
    m = _ASSUMES.match(text or "")
    if not m:
        return [text] + [""] * (len(questions) - 1)
    clauses: list[str] = []
    for c in re.split(r"[,;]\s+(?:and\s+)?", (m.group(2) or "") + text[m.end():].rstrip(". ")):
        if clauses and len(c.split()) < 4:
            clauses[-1] += f", {c}"
        elif c.strip():
            clauses.append(f"that {c.strip()}" if m.group(2) and not c.startswith("that ") else c.strip())
    words = [_words(q) for q in questions]
    mine: list[list[str]] = [[] for _ in questions]
    for c in clauses:
        shared = [len(_words(c) & w) for w in words]
        mine[shared.index(max(shared)) if max(shared) else 0].append(c)
    lead = m.group(1)[0].upper() + m.group(1)[1:]
    return [f"{lead} {', and '.join(cs)}." if cs else "" for cs in mine]


_STATES = re.compile(r"^(?:do|does)\s+[^,;]{3,70}?\s(?:state|specify|set out|give|define|cover|include)\s+", re.I)


def _long_list(text: str) -> list[str]:
    """"Does the Specification state A, B, C, D, E and F?" (five things or more) as questions on three of them each."""
    lead = _STATES.match(text)
    if not lead:
        return []
    body = text[lead.end():].rstrip("?. ")
    masked = _BRACKETS.sub(lambda m: "\u0001" * len(m.group(0)), body)
    items, start = [], 0
    clause = rf"(?:{_ASKS})\b"
    for m in re.finditer(r"[,;]\s+(?:and\s+)?|\s+and\s+(?=(?:whether|who|how|when|where|what|which)\b)", masked):
        if re.match(clause, body[start:], re.I) and not re.match(clause, body[m.end():], re.I):
            continue   # "whether making good, redecoration and disposal are included" is one thing asked
        items.append(body[start:m.start()].strip())
        start = m.end()
    items.append(body[start:].strip())
    if len(items) < 5 or any(not i or re.match(r"if\b", i, re.I) for i in items):
        return []
    groups = [items[i:i + 3] for i in range(0, len(items), 3)]
    return [text[:lead.end()] + (", ".join(g[:-1]) + ", and " if len(g) > 1 else "") + g[-1] + "?" for g in groups]


def split_overloaded(questions: list[dict]) -> list[dict]:
    out: list[dict] = []
    for q in questions:
        text = " ".join(str(q.get("question") or "").split())
        if q.get("origin") in _KEEP:
            out.append(q)
            continue
        pieces = _pieces(text)
        lead = _LISTS.match(text)
        asked = ([_as_question(p, lead.group(1) if lead else "") for p in pieces] if 3 <= len(pieces) <= MOST
                 else _long_list(text))
        if not asked:
            out.append(q)
            continue
        assumed = _share_assumption(str(q.get("assumption_if_unanswered") or ""), asked)
        for one, assumption in zip(asked, assumed):
            new = copy.deepcopy(q)
            new.pop("merged", None)
            new.update(question=one, assumption_if_unanswered=assumption, issue="", check="split",
                       original_question=q.get("original_question") or text)
            out.append(new)
    return out
