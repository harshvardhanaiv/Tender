"""The last check of a clarification run: every question left is read against the whole of the documents.

The earlier "already answered?" check (clarify_facts.check_answered) sees five passages for each question, chosen by the words
they share. On Tessa's Colchester tender (28 Dec 2026) the passage that answered was not always one of them, so the buyer was
asked whether variant bids are allowed beside "The Council will not accept variant bids", and 5 of 30 questions only asked the
buyer to confirm what the ITT says. Here:

* the AI is given the documents in full, splits each question into its parts and quotes the words that answer each part;
* a quotation counts only when it is really in the documents, so an answer the AI made up never removes a question;
* a question answered in full is not asked; one answered in part asks only what is left open;
* no question may ask the buyer to "confirm our understanding".
Two passages that disagree (origin "contradiction") are never treated as answered: the buyer has to say which applies. Whether
they really disagree is checked on its own (29 Dec: "the weightings total 50% in one document and 50% in the other; do they
reconcile?" was sent as Critical). A disagreement between two values the fact sheet read is not checked again."""
from __future__ import annotations

import json
import re
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable

from tender_app.clarify_accuracy import _norm_text, _sources, document_texts, quote_found

SLICE = 200_000      # characters of the documents in one request (Tessa's three documents are 127,000)
BATCH = 10           # questions in one request
_EXEMPT = ("contradiction", "pack_check", "missing_document")

CONFIRM_UNDERSTANDING = re.compile(
    r"(?:please |can you |could you |kindly )?confirm (?:that )?(?:our|this|the bidder'?s) (?:understanding|interpretation|reading|assumption)"
    r"|(?:is|are) (?:our|this) (?:understanding|interpretation|reading|assumption) correct|our understanding (?:is|that)"
    r"|is it correct that|are we correct (?:that|in)|we (?:understand|assume) that", re.I)
_CONFIRM_THAT = re.compile(r"\b((?:please|kindly|can you|could you)\s+confirm)\s+that\b", re.I)

PROMPT = """You are given the COMPLETE tender documents of a UK public buyer and the clarification questions a bidder wants to send.
A question whose answer is already in the documents wastes the buyer's time and makes the bidder look careless.

For each question:
1. Split it into the separate things it asks ("parts"). One thing asked is one part.
2. For each part look through ALL the documents. When they state the answer, copy the exact words that state it into "quote"
   (word for word, 5 to 40 words, no "..."), and the document and section into "where". A stated rule answers a question on that
   subject even when it is short ("The Council will not accept variant bids." answers "are variant bids allowed?"). A right the buyer
   reserves ("may be rejected", "may ask for evidence") answers "how are these handled?". A stated date answers a question on
   that date. When they do not state it, "quote" is "".
   A part that depends on another ("and if so, how are they evaluated?") falls away when the answer is no: quote the same words for
   it. The reason, background or any further detail the question does not ask for is not a missing part. "Is that the only one?",
   "is it final?" and "does it still apply?" about something the documents state are answered by the statement: quote it.
3. When some parts are answered and others are not, or the question is worded as a request to confirm something, write "ask": one
   direct question that asks ONLY what the documents do not state. Never write "please confirm our understanding", "is it correct
   that" or "please confirm that". Do not repeat what the documents already say, except the few words needed to be understood.
A question that points out that two passages disagree, or that dates or figures cannot both be right, is not answered by either
passage: its "quote" is "".
Return ONLY JSON: {"results": [{"id": <id>, "parts": [{"asks": "...", "quote": "...", "where": "..."}], "ask": "..."}]}
"""


CONFLICT_PROMPT = """You are given the COMPLETE tender documents of a UK public buyer and findings that say two passages contradict each other.
Check each finding. Look both passages up, work out any total yourself, and decide:
* "conflict": true only when both passages cannot be right at once: different dates, amounts, periods, rules or duties for the
  same thing. It is false when the figures add up or agree, when one passage gives a total and the other its parts, when the
  passages are about different things, or when only the wording of a title, a number or a cross-reference differs.
* "matters": true when a bidder would do, price or submit something differently depending on which passage is right.
* "reason": at most 20 words.
Return ONLY JSON: {"results": [{"id": <id>, "conflict": true, "matters": true, "reason": "..."}]}
"""


def _document_slices(documents: list[dict] | None) -> list[str]:
    """The documents as text with their names and sections, cut into requests of at most SLICE characters."""
    pieces = []
    for d in documents or []:
        if not isinstance(d, dict) or d.get("status") == "not_read":
            continue
        pieces.append(f"\n===== DOCUMENT: {d.get('name') or 'document'} =====\n")
        for c in d.get("chunks") or []:
            if isinstance(c, (list, tuple)) and len(c) > 2 and str(c[2] or "").strip():
                text = (f"[section {c[1]}] " if c[1] else "") + str(c[2]).strip() + "\n"
                pieces += [text[i:i + SLICE] for i in range(0, len(text), SLICE)]
    out, size = [[]], 0
    for p in pieces:
        if size + len(p) > SLICE and out[-1]:
            out.append([])
            size = 0
        out[-1].append(p)
        size += len(p)
    return ["".join(x) for x in out if "".join(x).strip()]


def _read_results(raw: str) -> dict[int, dict]:
    text = re.sub(r"^```(?:json)?|```$", "", (raw or "").strip(), flags=re.M).strip()
    try:
        data = json.loads(text)
    except ValueError:
        m = re.search(r"\{.*\}", text, re.S)
        try:
            data = json.loads(m.group(0)) if m else {}
        except ValueError:
            data = {}
    out = {}
    for r in (data.get("results") if isinstance(data, dict) else None) or []:
        try:
            out[int(r["id"])] = r
        except (TypeError, ValueError, KeyError):
            continue
    return out


def _really_said(quote: str, texts: list[tuple[str, str]]) -> bool:
    """Stricter than quote_found alone, which lets a very short quotation through."""
    said = _norm_text(quote)
    return len(said) >= 12 and len(said.split()) >= 3 and quote_found(quote, texts)


def _reword(question: str) -> str:
    return _CONFIRM_THAT.sub(r"\1 whether", question)


def last_check(questions: list[dict], documents: list[dict] | None, ask: Callable[[str], str] | None) -> dict[str, Any]:
    """{"kept": [...], "answered": [...], "narrowed": n, "by_model": bool}. A failed request keeps its questions."""
    texts = document_texts(documents)
    slices = _document_slices(documents) if texts else []
    todo = [(i, q) for i, q in enumerate(questions) if q.get("origin") not in _EXEMPT]
    # both passages must be in front of the AI, so documents too large for one request are not checked for this
    claims = [(i, q) for i, q in enumerate(questions)
              if q.get("origin") == "contradiction" and not q.get("from_facts")] if len(slices) == 1 else []
    found: dict[int, list[dict]] = {}
    if ask and slices and (todo or claims):
        jobs = [(PROMPT, s, todo[i:i + BATCH]) for s in slices for i in range(0, len(todo), BATCH)]
        jobs += [(CONFLICT_PROMPT, slices[0], claims[i:i + BATCH]) for i in range(0, len(claims), BATCH)]

        def run(job):
            rules, docs, batch = job
            asked = "\n".join(f"Question id {i}: {q.get('question', '')}"
                              + (f" (passages: {q.get('quote') or ''})" if rules is CONFLICT_PROMPT else "") for i, q in batch)
            try:
                return _read_results(ask(f"{rules}\nTHE DOCUMENTS:\n{docs}\n\nTHE QUESTIONS:\n{asked}"))
            except Exception as exc:  # noqa: BLE001 - a failed check keeps the questions rather than losing them
                print(f"[clarify] last check: a request failed: {exc}")
                return {}
        with ThreadPoolExecutor(max_workers=min(3, len(jobs))) as pool:
            for part in pool.map(run, jobs):
                for i, r in part.items():
                    found.setdefault(i, []).append(r)
    kept, answered, narrowed = [], [], 0
    for i, q in enumerate(questions):
        if q.get("origin") in _EXEMPT:
            said_no = next((r for r in found.get(i) or [] if r.get("conflict") is False or r.get("matters") is False), None)
            if said_no:
                why = " ".join(str(said_no.get("reason") or "").split()).rstrip(".")
                answered.append({**q, "answered_in": "; ".join(_sources(q)) or "the tender documents",
                                 "answer": "Not a contradiction a bidder needs settled" + (f": {why}." if why else ".")})
                continue
            q["question"] = _reword(str(q.get("question") or ""))
            kept.append(q)
            continue
        results = found.get(i) or []
        parts = [[p for p in r.get("parts") or [] if isinstance(p, dict)] for r in results]
        said = [[p for p in ps if _really_said(str(p.get("quote") or ""), texts)] for ps in parts]
        whole = next((s for s, ps in zip(said, parts) if ps and len(s) == len(ps)), None)
        some = [p for s in said for p in s]
        if whole:
            answered.append({**q, "answered_in": "; ".join(dict.fromkeys(str(p.get("where") or "").strip() for p in whole if p.get("where")))
                             or "; ".join(_sources(q)) or "the tender documents",
                             "answer": " / ".join(f"\"{' '.join(str(p['quote']).split())}\"" for p in whole)})
            continue
        text = str(q.get("question") or "")
        confirms = bool(CONFIRM_UNDERSTANDING.search(text))
        # across several slices each request sees part of the pack, so its "ask" can still hold what another slice answers
        open_part = next((a for r, s in zip(results, said) for a in [str(r.get("ask") or "").strip()]
                          if a and (s or len(results) == 1) and not CONFIRM_UNDERSTANDING.search(a)), "")
        if open_part and (some or confirms):
            q.setdefault("original_question", text)
            q["question"] = _reword(open_part)
            q["check"] = "partly answered" if some else q.get("check") or "reworded"
            narrowed += 1
        elif confirms:
            quote = " ".join(str(q.get("quote") or "").split())
            answered.append({**q, "answered_in": "; ".join(_sources(q)) or "the tender documents",
                             "answer": "Not asked: it only asks the buyer to confirm what the documents say"
                                       + (f" (\"{quote[:240]}\")." if quote else ".")})
            continue
        else:
            q["question"] = _reword(text)
        kept.append(q)
    return {"kept": kept, "answered": answered, "narrowed": narrowed, "by_model": bool(found)}
