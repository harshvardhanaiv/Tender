"""Clarification questions, batch C4 of the developer specification (7 Dec 2026).

* The three outputs of section 6, built from the ticked questions: the email (the template and its nine rules), the
  portal message text (the same questions, plain, split to the portal's length limit) and the Excel clarification log
  (13 columns; TenderFlow fills the first ten, the bid team the rest).
* Tracking (stage 7): each question moves Draft -> Sent (date) -> Answered. The user edits, ticks and unticks, pastes
  the buyer's answer, or imports the buyer's published clarification log, whose answers are matched to the questions.
* The answers then reach the Bid response as published clarifications.

Refs (P1, E1 ...) never change after the run, whatever is edited or unticked (spec stage 6).
"""
from __future__ import annotations

import csv
import io
import json
import re
from datetime import date
from typing import Any, Callable

from tender_app.clarify_packs import (GROUP_ORDER, GROUP_TITLE, LEGACY_GROUP_ORDER, LEGACY_GROUP_TITLE, _key_words,
                                      is_legacy, reference_of, short_cite)

STATUSES = ("draft", "sent", "answered")
LOG_COLUMNS = ["Ref", "Priority", "Category", "Document", "Section / page", "What the documents say", "Question",
               "Why it matters", "Our assumption if unanswered", "Date sent", "Buyer's answer", "Date answered",
               "Impact on bid"]
PORTAL_LIMIT = 2000  # characters per message when the portal's own limit is not known


# ---------------------------------------------------------------------------
# Questions: keys, selection, edits and statuses
# ---------------------------------------------------------------------------

def key(q: dict) -> str:
    return str(q.get("ref") or q.get("no") or "")


def ensure_fields(questions: list[dict], window_status: str = "") -> list[dict]:
    """The tracking fields of the question schema. With less than 48 hours left only "Send first" is ticked."""
    for q in questions:
        q.setdefault("status", "draft")
        if "include" not in q:
            q["include"] = bool(q.get("send_first")) if window_status == "closing" and any(
                x.get("send_first") for x in questions) else True
    return questions


def selected(questions: list[dict]) -> list[dict]:
    """Ticked and not yet sent: what the next email or portal message holds."""
    return [q for q in questions if q.get("include", True) and q.get("status", "draft") == "draft"]


def logged(questions: list[dict]) -> list[dict]:
    """Ticked, whatever the status: what the Excel log holds."""
    return [q for q in questions if q.get("include", True)]


def _today() -> str:
    return date.today().isoformat()


def apply_updates(questions: list[dict], updates: list[dict]) -> list[str]:
    """Edits from the cards. Each update names a question by ref; unknown fields are ignored. Returns the refs changed."""
    by_key = {key(q): q for q in questions}
    changed = []
    for u in updates or []:
        q = by_key.get(str(u.get("ref") or ""))
        if q is None:
            continue
        if "include" in u:
            q["include"] = bool(u["include"])
        if isinstance(u.get("question"), str) and u["question"].strip() and u["question"].strip() != q.get("question"):
            q.setdefault("original_question", q.get("question", ""))
            q["question"] = u["question"].strip()
        for field in ("impact", "assumption_if_unanswered"):
            if isinstance(u.get(field), str):
                q[field] = u[field].strip()
        if isinstance(u.get("answer"), str):
            q["answer"] = u["answer"].strip()
            if q["answer"] and "status" not in u:
                u["status"] = "answered"
        status = str(u.get("status") or "").lower()
        if status in STATUSES:
            q["status"] = status
            if status == "draft":
                q.pop("sent_on", None)
                q.pop("answered_on", None)
            # B6 (9 Dec): only marking a question sent dates it. A buyer's answer pasted in (often to a question another
            # bidder asked, or one sent outside TenderFlow) is Answered with no invented "Sent" date.
            if status == "sent":
                q.setdefault("sent_on", u.get("sent_on") or _today())
            elif status == "answered" and u.get("sent_on"):
                q.setdefault("sent_on", u["sent_on"])
            if status == "answered":
                q["answered_on"] = u.get("answered_on") or q.get("answered_on") or _today()
        changed.append(key(q))
    return changed


def mark_sent(questions: list[dict], on: str | None = None) -> dict[str, Any]:
    """The ticked drafts become Sent, as one batch. Returns {"batch": n, "refs": [...]}."""
    batch = max([int(q.get("batch") or 0) for q in questions] + [0]) + 1
    refs = []
    for q in selected(questions):
        q["status"] = "sent"
        q["sent_on"] = on or _today()
        q["batch"] = batch
        refs.append(key(q))
    return {"batch": batch if refs else batch - 1, "refs": refs}


def next_batch(questions: list[dict]) -> int:
    return max([int(q.get("batch") or 0) for q in questions] + [0]) + 1


# ---------------------------------------------------------------------------
# Names and references
# ---------------------------------------------------------------------------

_KEEP_UPPER = {"NHS", "UK", "DC", "CC", "BC", "MBC", "CIC", "PLC", "LLP", "LTD", "ICB", "PSDS", "ASHP", "HVAC", "CDM",
               "ITT", "ICT", "IT", "EV", "LED", "PV", "II", "III", "IV", "NEC", "JCT", "CCS", "TFL", "MOD", "DWP", "HMRC"}


def tidy_name(text: str) -> str:
    """No capitals for names (spec section 6, rule 9): 'SIR ROGER MANWOOD'S SCHOOL' -> "Sir Roger Manwood's School".
    Text already in mixed case is left as it is."""
    t = " ".join(str(text or "").split())
    letters = [c for c in t if c.isalpha()]
    if len(letters) < 4 or sum(c.isupper() for c in letters) / len(letters) < 0.8:
        return t

    def word(w: str) -> str:
        core = re.sub(r"[^A-Za-z]", "", w)
        if core.upper() in _KEEP_UPPER or re.fullmatch(r"[A-Z]*\d[\dA-Z/-]*", w):
            return w if core.upper() != "LTD" else w.replace("LTD", "Ltd")
        low = w.lower()
        return re.sub(r"^([^a-z]*)([a-z])", lambda m: m.group(1) + m.group(2).upper(), low)
    words = [word(w) for w in t.split(" ")]
    small = {"And", "Of", "The", "For", "In", "On", "At", "To"}
    return " ".join(w.lower() if i and w in small else w for i, w in enumerate(words))


def notice_number(analysis: dict) -> str:
    facts = analysis.get("notice") or {}
    return str(facts.get("notice_id") or "").strip()


def first_value(analysis: dict, field: str) -> str:
    vals = ((analysis.get("fact_sheet") or {}).get(field) or {}).get("values") or []
    return str(vals[0].get("value") or "").strip() if vals else ""


# ---------------------------------------------------------------------------
# The email (section 6: rules and template)
# ---------------------------------------------------------------------------

_LEAD_CITE = re.compile(r"^\((?:[^()]|\([^()]*\))*\)\s*")


def short_reference(analysis: dict) -> str:
    """The reference for the subject line: the one most of the buyer's documents share ('25/1250' from '25/1250 ITT-01',
    'RePP 25/1250' and '25/1250'), or the first one given."""
    vals = [str(v.get("value") or "").strip() for v in
            ((analysis.get("fact_sheet") or {}).get("buyer_reference") or {}).get("values") or []]
    vals = [v for v in vals if v]
    if not vals:
        return ""
    tokens: dict[str, int] = {}
    for v in vals:
        for t in set(re.findall(r"[A-Za-z]*\d[\w/.-]*\d|\d+", v)):
            tokens[t] = tokens.get(t, 0) + 1
    best = max(tokens.items(), key=lambda kv: (kv[1], len(kv[0])), default=("", 0))
    return best[0] if best[1] >= 2 else vals[0]


def _line(q: dict) -> str:
    text = " ".join(str(q.get("question") or "").split())
    cite = short_cite(q)
    if cite:
        text = _LEAD_CITE.sub("", text)  # a long citation the writer put first gives way to the short one
    return f"{key(q)}. {f'({cite}) ' if cite else ''}{text}"


def _grouped(questions: list[dict]) -> list[tuple[str, list[dict]]]:
    """[(heading line, questions)]: "A. Tender process and documents" ... (8 Dec); an analysis saved with the older
    groups (P, E, T ...) keeps its titles, numbered 1, 2 ...; one from before the packs is one list."""
    if is_legacy(questions):
        groups = [(LEGACY_GROUP_TITLE[g], [q for q in questions if q["group"] == g]) for g in LEGACY_GROUP_ORDER
                  if any(q["group"] == g for q in questions)]
        return [(f"{n}. {t}", qs) for n, (t, qs) in enumerate(groups, 1)]
    if all(q.get("group") in GROUP_TITLE for q in questions):
        return [(f"{g}. {GROUP_TITLE[g]}", [q for q in questions if q["group"] == g]) for g in GROUP_ORDER
                if any(q["group"] == g for q in questions)]
    # an analysis from before the packs: one list, as numbered
    return [("Questions", questions)] if questions else []


def reference_from_names(names: list[str]) -> str:
    """'0509-PA' when the buyer's files share it ('0509-PA ... ITT ....docx', '0509-PA ... PSQ ....docx')."""
    counts: dict[str, int] = {}
    for n in names or []:
        m = re.match(r"\s*([A-Za-z]{0,6}\d[\w/.]*(?:-[A-Za-z0-9]+)*)", str(n))
        if m and len(m.group(1)) >= 3:
            counts[m.group(1)] = counts.get(m.group(1), 0) + 1
    best = max(counts.items(), key=lambda kv: kv[1], default=("", 0))
    return best[0] if best[1] >= 2 else ""


def sign_off(sender: dict | None, company: str) -> list[str]:
    s = sender or {}
    name = s.get("name") or "[NEEDS INPUT: your name]"
    role = s.get("role") or "[NEEDS INPUT: your role]"
    contact = " · ".join(x for x in (s.get("phone"), s.get("email")) if x) or "[NEEDS INPUT: phone and email]"
    return ["Kind regards,", tidy_name(name), f"{role}, {tidy_name(company) or '[NEEDS INPUT: company name]'}", contact]


def email(analysis: dict, *, title: str, company: str, sender: dict | None = None) -> dict[str, Any]:
    """{"to", "subject", "body", "portal_only", "count", "batch"} from the ticked drafts."""
    questions = selected(analysis.get("questions_table") or [])
    window = analysis.get("clarification_window") or {}
    ch = window.get("channel") or {}
    title = tidy_name(title)
    ref = first_value(analysis, "buyer_reference")
    sref = short_reference(analysis) or reference_from_names(analysis.get("documents_read") or [])
    ref = ref or sref
    notice = notice_number(analysis)
    batch = next_batch(analysis.get("questions_table") or [])
    to = ", ".join(ch.get("addresses") or []) if ch.get("kind") == "email" else ""
    subject = f"Clarification request – {title}{f' (Ref {sref})' if sref else ''} – Batch {batch}"
    addressee = tidy_name(re.split(r"\s*[,(]", (window.get("addressee") or "").strip())[0])  # the name, not the role
    greeting = f"Dear {addressee}," if addressee and "@" not in addressee else "Dear Procurement Team,"
    refs = " – ".join(x for x in (title, f"ITT ref {ref}" if ref else "", f"Find a Tender notice {notice}" if notice else "") if x)
    deadline = window.get("deadline") or ""
    lines = [greeting, "", refs, "",
             "We are preparing a tender for the above and would be grateful for clarification on the points below"
             + (f", submitted before the clarification deadline of {deadline}." if deadline else ".")
             + " We understand that questions and responses may be anonymised and shared with all tenderers.", ""]
    for heading, group in _grouped(questions):
        lines.append(heading)
        lines += [_line(q) for q in group]
        lines.append("")
    lines += ["We would be grateful if you could confirm receipt of this request.", ""] + sign_off(sender, company)
    return {"to": to, "subject": subject, "body": "\n".join(lines), "portal_only": ch.get("kind") == "portal",
            "channel": ch.get("text") or to, "count": len(questions), "batch": batch}


def email_text(out: dict) -> str:
    head = [f"To: {out['to']}"] if out.get("to") else []
    return "\n".join(head + [f"Subject: {out['subject']}", "", out["body"]])


# ---------------------------------------------------------------------------
# Portal message text
# ---------------------------------------------------------------------------

def portal_messages(analysis: dict, *, title: str, limit: int = PORTAL_LIMIT) -> list[str]:
    """The same questions as plain text, no headings, split into messages of at most ``limit`` characters.
    The refs are kept so the answers can be matched back."""
    questions = selected(analysis.get("questions_table") or [])
    if not questions:
        return []
    ref = short_reference(analysis)
    head = f"Clarification request – {tidy_name(title)}{f' (Ref {ref})' if ref else ''}"
    items = [_line(q) for q in questions]
    limit = max(300, int(limit or PORTAL_LIMIT))
    parts: list[list[str]] = [[]]
    room = limit - len(head) - 20
    for item in items:
        while len(item) > room:  # one question longer than a message: split it at a space
            cut = item.rfind(" ", 0, room) or room
            parts[-1].append(item[:cut])
            parts.append([])
            item = "(cont.) " + item[cut:].strip()
        if parts[-1] and sum(len(x) + 2 for x in parts[-1]) + len(item) > room:
            parts.append([])
        parts[-1].append(item)
    total = len(parts)
    return [f"{head}{f' – part {i} of {total}' if total > 1 else ''}\n\n" + "\n\n".join(p) for i, p in enumerate(parts, 1)]


# ---------------------------------------------------------------------------
# The Excel clarification log
# ---------------------------------------------------------------------------

def _source_parts(q: dict) -> tuple[str, str]:
    docs, where = [], []
    for s in q.get("source") or []:
        if isinstance(s, dict) and s.get("doc"):
            docs.append(str(s["doc"]))
            bits = [str(s["section"]) if s.get("section") else "", f"p {s['page']}" if s.get("page") else ""]
            if any(bits):
                where.append(f"{s['doc']}: " + ", ".join(b for b in bits if b))
    if not docs:
        docs = [q.get("reference") or ""]
    return "; ".join(dict.fromkeys(docs)), "; ".join(where)


def log_rows(questions: list[dict]) -> list[list[str]]:
    rows = []
    for q in logged(questions):
        doc, where = _source_parts(q)
        sent = q.get("sent_on") or ("Not yet sent" if q.get("status", "draft") == "draft" else "")
        rows.append([key(q), q.get("priority") or "Medium", q.get("group_title") or q.get("category") or q.get("heading") or "General", doc or "Tender documents",
                     where or "Not stated", q.get("quote") or q.get("issue") or f"Not quoted: see {q.get('reference') or doc}", q.get("question") or "",
                     q.get("why_it_matters") or q.get("bid_impact") or "It affects how the bid is priced, planned or written.",
                     # B8 (9 Dec evening): columns A-J are always filled
                     q.get("assumption_if_unanswered") or q.get("assumption")
                     or "If unanswered, we will price and plan on the most reasonable reading of the documents and state "
                        "it as an assumption in our tender.", sent,
                     q.get("answer") or "", q.get("answered_on") or "", q.get("impact") or ""])
    return rows


def log_xlsx(questions: list[dict], title: str) -> bytes:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    wb = Workbook()
    ws = wb.active
    ws.title = "Clarification log"
    ws.append(LOG_COLUMNS)
    for cell in ws[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="1E3A8A" if cell.column <= 10 else "64748B")
        cell.alignment = Alignment(wrap_text=True, vertical="top")
    for row in log_rows(questions):
        ws.append(row)
    widths = [7, 10, 22, 22, 18, 40, 60, 36, 40, 12, 40, 13, 30]
    for i, w in enumerate(widths, 1):
        ws.column_dimensions[ws.cell(1, i).column_letter].width = w
    for row in ws.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = Alignment(wrap_text=True, vertical="top")
    ws.freeze_panes = "B2"
    info = wb.create_sheet("About")
    info.append([tidy_name(title)])
    info.append(["Columns A-J are filled by TenderFlow; K-M (the buyer's answer, the date and the impact on the bid) "
                 "by the bid team."])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


# ---------------------------------------------------------------------------
# The buyer's answers: import their published log and match it to the questions
# ---------------------------------------------------------------------------

_Q_HEAD = re.compile(r"question|query|clarification|enquiry", re.I)
# A whole word: "Our assumption if unanswered" and "Date answered" are not the answer column.
_A_HEAD = re.compile(r"\b(?:answers?|responses?|repl(?:y|ies))\b", re.I)
_A_NOT = re.compile(r"\bdate\b|\bwhen\b", re.I)


def _answer_col(cells: list[str]) -> int | None:
    found = [j for j, c in enumerate(cells) if _A_HEAD.search(c) and not _A_NOT.search(c)]
    # The buyer's answer before any other answer column (our own draft answer, say)
    return next((j for j in found if re.search(r"buyer|authority|client", cells[j], re.I)), found[0] if found else None)


def _table_pairs(rows: list[list[Any]]) -> list[dict]:
    for i, row in enumerate(rows[:10]):
        cells = [str(c or "").strip() for c in row]
        qcol = next((j for j, c in enumerate(cells) if _Q_HEAD.search(c) and not _A_HEAD.search(c)), None)
        acol = _answer_col(cells)
        if qcol is None or acol is None or qcol == acol:
            continue
        out = []
        for r in rows[i + 1:]:
            vals = [str(c or "").strip() for c in r]
            if len(vals) > max(qcol, acol) and vals[qcol] and vals[acol]:
                out.append({"question": vals[qcol], "answer": vals[acol]})
        return out
    return []


_Q_MARK = r"(?:Q(?:uestion)?\s*(?:No\.?\s*)?\d*\s*[.:)\-–]|Query\s*\d*\s*[.:)\-–]|Clarification\s*(?:No\.?\s*)?\d+\s*[.:)\-–])"
_A_MARK = r"(?:A(?:nswer)?\s*\d*\s*[.:)\-–]|Response\s*\d*\s*[.:)\-–]|Reply\s*\d*\s*[.:)\-–])"
_QA_TEXT = re.compile(rf"(?:^|\n)\s*{_Q_MARK}\s*(.+?)\n\s*{_A_MARK}\s*(.+?)(?=\n\s*{_Q_MARK}|\Z)", re.I | re.S)
_Q_COUNT = re.compile(rf"(?:^|\n)\s*{_Q_MARK}", re.I)

EXTRACT_QA = """The text below is a buyer's published clarification log (questions from bidders and the buyer's answers).
List every question and its answer, word for word. Return ONLY JSON: {"pairs": [{"question": "...", "answer": "..."}]}

"""


LOG_SLICE = 60_000


def log_pairs(text: str, ask: Callable[[str], str] | None = None) -> list[dict]:
    """Question and answer pairs from the text of a clarification log: by its Q/A labels; by the AI when the labels
    find fewer than half of the numbered questions (or none). A long log is read in slices, so every question is read."""
    text = text or ""
    pairs = [{"question": " ".join(q.split()), "answer": " ".join(a.split())} for q, a in _QA_TEXT.findall(text)]
    marked = len(_Q_COUNT.findall(text))
    if (pairs and len(pairs) * 2 >= marked) or not ask or not text.strip():
        return pairs
    got_all: list[dict] = []
    for start in range(0, len(text), LOG_SLICE):
        piece = text[max(0, start - 1500): start + LOG_SLICE]  # a little overlap: a pair cut at the edge is read whole
        try:
            raw = ask(EXTRACT_QA + piece)
            m = re.search(r"\{.*\}", raw or "", re.S)
            got = json.loads(m.group(0)) if m else {}
        except Exception as exc:  # noqa: BLE001 - that slice is still read as a document by the other checks
            print(f"[clarify] clarification log slice not split into questions: {exc}")
            continue
        for p in got.get("pairs") or []:
            if isinstance(p, dict) and p.get("question") and p.get("answer"):
                q = " ".join(str(p["question"]).split())
                if all(q != x["question"] for x in got_all):
                    got_all.append({"question": q, "answer": " ".join(str(p["answer"]).split())})
    return got_all or pairs


def buyer_pairs(name: str, data: bytes, ask: Callable[[str], str] | None = None) -> list[dict]:
    """Question and answer pairs from the buyer's clarification log: a spreadsheet or CSV is read by its columns;
    a PDF or Word log by its Q/A labels, or by the AI when there are none."""
    low = name.lower()
    if low.endswith((".xlsx", ".xlsm")):
        from openpyxl import load_workbook
        wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        pairs: list[dict] = []
        for ws in wb.worksheets:
            pairs += _table_pairs([list(r) for r in ws.iter_rows(values_only=True)])
        return pairs
    if low.endswith(".csv"):
        text = data.decode("utf-8-sig", "replace")
        return _table_pairs(list(csv.reader(io.StringIO(text))))
    if low.endswith(".txt"):
        text = data.decode("utf-8", "replace")
    else:
        from tender_app import tender_pack
        text = "\n".join(t for d in tender_pack.read_file(name, data) for _, _, t in d.get("chunks") or [])
    return log_pairs(text, ask)


def match_answers(questions: list[dict], pairs: list[dict], threshold: float = 0.3) -> list[dict]:
    """Each buyer answer to the question it answers: by our ref when the buyer kept it (e.g. "T2."), else by the words
    the two questions share. One answer per question, the best match first."""
    refs = {key(q): q for q in questions if q.get("ref")}
    scored = []
    for p in pairs:
        bq = str(p.get("question") or "")
        m = re.match(r"\s*\(?([PETSCLH]\d{1,2})[.):\s]", bq)
        if m and m.group(1) in refs:
            scored.append((2.0, m.group(1), p))
            continue
        words = _key_words({"question": bq})
        best, best_key = 0.0, ""
        for q in questions:
            w = _key_words(q)
            if words and w:
                score = len(words & w) / min(len(words), len(w))
                if score > best:
                    best, best_key = score, key(q)
        if best >= threshold:
            scored.append((best, best_key, p))
    out, used = [], set()
    for score, k, p in sorted(scored, key=lambda x: -x[0]):
        if k in used:
            continue
        used.add(k)
        out.append({"ref": k, "answer": p["answer"], "buyer_question": p["question"], "score": round(score, 2)})
    return out


# ---------------------------------------------------------------------------
# Into the Bid response
# ---------------------------------------------------------------------------

def answered_for_bid(questions: list[dict]) -> list[dict]:
    """The buyer's answers as published clarifications for the bid writers (Q, A, source)."""
    return [{"question": q.get("question", ""), "answer": q["answer"],
             "source": f"Our clarification {key(q)}, answered {q.get('answered_on') or ''}".strip().rstrip(",")}
            for q in questions if q.get("status") == "answered" and str(q.get("answer") or "").strip()]
