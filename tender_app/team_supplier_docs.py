"""Supplier documents with expiry dates (supplier contacts plan, phase 4 extras).

A team keeps each supplier's insurance certificates and accreditations (CHAS, SMAS, ISO and so on) on the supplier card,
each with an optional expiry date and an optional file. The list, the card and the quote comparison show whether a
supplier's documents are current, and the person who added a document gets a Message centre notice before it lapses.

Files are kept in the database (BYTEA), like the quote-request documents in team_rfq, and are always served as a download.
"""
from __future__ import annotations

import re
from datetime import date, datetime, timedelta
from typing import Any, Iterable, Optional

from tender_app.team_rfq import FILE_ACCEPT, MAX_FILE_BYTES, clean_filename, size_text

MAX_DOCS = 40                          # per supplier
MAX_TOTAL_BYTES = 60 * 1024 * 1024     # all files of one supplier
MAX_LABEL = 120
MAX_REF = 80
MAX_COVER = 60
MAX_NOTES = 1000
SOON_DAYS = 30                         # "expires soon" from this many days before the expiry date
NOTICE_AFTER_DAYS = 14                 # an expired document stays in the Message centre this long

# (key, label, group). The group decides the wording and which fields the form shows (cover is for insurance).
KINDS = (
    ("public_liability", "Public liability insurance", "insurance"),
    ("employers_liability", "Employer's liability insurance", "insurance"),
    ("professional_indemnity", "Professional indemnity insurance", "insurance"),
    ("contract_works", "Contract works insurance", "insurance"),
    ("chas", "CHAS", "accreditation"),
    ("smas", "SMAS Worksafe", "accreditation"),
    ("constructionline", "Constructionline", "accreditation"),
    ("safecontractor", "SafeContractor", "accreditation"),
    ("iso9001", "ISO 9001 (quality)", "accreditation"),
    ("iso14001", "ISO 14001 (environment)", "accreditation"),
    ("iso45001", "ISO 45001 (health and safety)", "accreditation"),
    ("cyber_essentials", "Cyber Essentials", "accreditation"),
    ("trade_body", "Trade body membership (Gas Safe, NICEIC and similar)", "accreditation"),
    ("cscs", "CSCS or other site cards", "other"),
    ("method_statement", "Method statement or risk assessment", "other"),
    ("other", "Other document", "other"),
)
KIND_LABEL = {k: label for k, label, _ in KINDS}
KIND_GROUP = {k: g for k, _, g in KINDS}

STATE_LABEL = {"expired": "Expired", "soon": "Expires soon", "current": "Current", "no_date": "No expiry date"}
_DATE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")


# ── Cleaning ──────────────────────────────────────────────────────────────────────────────────────────────────────
def _one_line(raw: Any, limit: int) -> str:
    return re.sub(r"\s+", " ", str(raw or "")).strip()[:limit]


def clean_date(raw: Any) -> tuple[Optional[date], str]:
    """(date or None, problem). Accepts YYYY-MM-DD (what a date input sends) or DD/MM/YYYY."""
    text = str(raw or "").strip()
    if not text:
        return None, ""
    m = _DATE.match(text) or re.match(r"^(\d{1,2})/(\d{1,2})/(\d{4})$", text)
    if not m:
        return None, "Enter the date as day/month/year."
    try:
        if _DATE.match(text):
            d = date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        else:
            d = date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
    except ValueError:
        return None, "That date does not exist."
    if not (2000 <= d.year <= 2100):
        return None, "That date is out of range."
    return d, ""


def clean_doc(body: dict, partial: bool = False) -> tuple[dict, list[str]]:
    """{kind, label, reference, cover, issued_on, expires_on, notes}; with partial=True only the keys given."""
    out: dict = {}
    problems: list[str] = []
    if not partial or "kind" in body:
        kind = str(body.get("kind") or "").strip()
        if kind not in KIND_LABEL:
            problems.append("Choose what kind of document this is.")
        out["kind"] = kind
    if not partial or "label" in body:
        out["label"] = _one_line(body.get("label"), MAX_LABEL)
    if out.get("kind") == "other" and not out.get("label") and not partial:
        problems.append("Give the document a name.")
    if not partial or "reference" in body:
        out["reference"] = _one_line(body.get("reference"), MAX_REF)
    if not partial or "cover" in body:
        out["cover"] = _one_line(body.get("cover"), MAX_COVER)
    for key, word in (("issued_on", "issue"), ("expires_on", "expiry")):
        if not partial or key in body:
            d, why = clean_date(body.get(key))
            if why:
                problems.append(f"The {word} date: {why[0].lower()}{why[1:]}")
            out[key] = d
    if out.get("issued_on") and out.get("expires_on") and out["expires_on"] < out["issued_on"]:
        problems.append("The expiry date is before the issue date.")
    if not partial or "notes" in body:
        out["notes"] = str(body.get("notes") or "").strip()[:MAX_NOTES]
    return out, problems


# ── State ─────────────────────────────────────────────────────────────────────────────────────────────────────────
def _as_date(v: Any) -> Optional[date]:
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, date):
        return v
    d, _ = clean_date(str(v or "")[:10])
    return d


def state(expires_on: Any, today: date) -> str:
    """expired, soon (within SOON_DAYS), current, or no_date."""
    d = _as_date(expires_on)
    if not d:
        return "no_date"
    if d < today:
        return "expired"
    if (d - today).days <= SOON_DAYS:
        return "soon"
    return "current"


def doc_name(d: dict) -> str:
    """What to call a document: its own name for "Other", else the kind (plus its own name when it adds something)."""
    base = KIND_LABEL.get(d.get("kind") or "", "Document")
    label = (d.get("label") or "").strip()
    if d.get("kind") == "other":
        return label or base
    return f"{base}: {label}" if label and label.lower() != base.lower() else base


def summary(docs: Iterable[dict], today: date) -> dict:
    """{total, expired, soon, current, no_date, worst, next_expiry, next_name} for the list and the comparison.
    worst: expired > soon > current > no_date > none (no documents at all)."""
    out = {"total": 0, "expired": 0, "soon": 0, "current": 0, "no_date": 0, "worst": "none", "next_expiry": None, "next_name": ""}
    nxt = None
    for d in docs:
        st = state(d.get("expires_on"), today)
        out["total"] += 1
        out[st] += 1
        exp = _as_date(d.get("expires_on"))
        if exp and exp >= today and (nxt is None or exp < nxt):
            nxt = exp
            out["next_name"] = doc_name(d)
    for st in ("expired", "soon", "current", "no_date"):
        if out[st]:
            out["worst"] = st
            break
    out["next_expiry"] = nxt.isoformat() if nxt else None
    return out


def summary_text(s: dict) -> str:
    """Short words for a chip, e.g. "1 expired", "Expires 3 Jan", "3 current", "No documents"."""
    if not s or not s.get("total"):
        return "No documents"
    if s.get("expired"):
        return f"{s['expired']} expired"
    if s.get("soon") and s.get("next_expiry"):
        d = _as_date(s["next_expiry"])
        return f"Expires {d.day} {d.strftime('%b')}" if d else "Expires soon"
    if s.get("current"):
        return f"{s['current']} current"
    return f"{s['total']} on file"


# ── Database ──────────────────────────────────────────────────────────────────────────────────────────────────────
def ensure_schema(cur: Any) -> None:
    from tender_app.db import schema_cursor
    cur = schema_cursor(cur)
    cur.execute(
        """CREATE TABLE IF NOT EXISTS team_supplier_docs (
               id SERIAL PRIMARY KEY,
               team_supplier_id INTEGER NOT NULL REFERENCES team_suppliers(id) ON DELETE CASCADE,
               kind VARCHAR(30) NOT NULL,
               label VARCHAR(120) NOT NULL DEFAULT '',
               reference VARCHAR(80) NOT NULL DEFAULT '',
               cover VARCHAR(60) NOT NULL DEFAULT '',
               issued_on DATE,
               expires_on DATE,
               notes TEXT NOT NULL DEFAULT '',
               filename VARCHAR(160),
               content_type VARCHAR(120),
               size INTEGER,
               data BYTEA,
               created_by TEXT NOT NULL DEFAULT '',
               updated_by TEXT NOT NULL DEFAULT '',
               created_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'),
               updated_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'))"""
    )
    cur.execute("CREATE INDEX IF NOT EXISTS team_supplier_docs_sup ON team_supplier_docs (team_supplier_id)")
    cur.execute("CREATE INDEX IF NOT EXISTS team_supplier_docs_exp ON team_supplier_docs (expires_on) WHERE expires_on IS NOT NULL")


_COLS = ("id", "team_supplier_id", "kind", "label", "reference", "cover", "issued_on", "expires_on", "notes", "filename",
         "content_type", "size", "created_by", "updated_by", "created_at", "updated_at")


def _iso(v):
    return v.isoformat() if hasattr(v, "isoformat") else v


def _row(row, today: date) -> dict:
    d = dict(zip(_COLS, row))
    d["state"] = state(d["expires_on"], today)
    d["state_label"] = STATE_LABEL[d["state"]]
    for k in ("issued_on", "expires_on", "created_at", "updated_at"):
        d[k] = _iso(d[k])
    d["kind_label"] = KIND_LABEL.get(d["kind"], "Document")
    d["group"] = KIND_GROUP.get(d["kind"], "other")
    d["name"] = doc_name(d)
    d["has_file"] = bool(d["filename"])
    d["size"] = int(d["size"] or 0)
    d["size_text"] = size_text(d["size"]) if d["has_file"] else ""
    return d


def _order() -> str:
    # expired first, then by expiry date, undated last
    return "ORDER BY (expires_on IS NULL), expires_on, id"


def docs_for(cur: Any, sid: int, today: date) -> list[dict]:
    cur.execute(f"SELECT {', '.join(_COLS)} FROM team_supplier_docs WHERE team_supplier_id = %s {_order()}", (sid,))
    return [_row(r, today) for r in cur.fetchall()]


def get_doc(cur: Any, sid: int, doc_id: int, today: date) -> Optional[dict]:
    cur.execute(f"SELECT {', '.join(_COLS)} FROM team_supplier_docs WHERE id = %s AND team_supplier_id = %s", (doc_id, sid))
    r = cur.fetchone()
    return _row(r, today) if r else None


def summaries(cur: Any, sids: list[int], today: date) -> dict[int, dict]:
    """{team_supplier_id: summary} for the suppliers given (missing ones have no documents)."""
    if not sids:
        return {}
    cur.execute("SELECT team_supplier_id, kind, label, expires_on FROM team_supplier_docs WHERE team_supplier_id = ANY(%s)",
                (list(sids),))
    by: dict[int, list[dict]] = {}
    for sid, kind, label, exp in cur.fetchall():
        by.setdefault(sid, []).append({"kind": kind, "label": label, "expires_on": exp})
    out = {}
    for sid in sids:
        s = summary(by.get(sid, []), today)
        s["text"] = summary_text(s)
        out[sid] = s
    return out


def used(cur: Any, sid: int) -> tuple[int, int]:
    """(how many documents, total file bytes) of one supplier."""
    cur.execute("SELECT COUNT(*), COALESCE(SUM(size), 0) FROM team_supplier_docs WHERE team_supplier_id = %s", (sid,))
    n, size = cur.fetchone()
    return int(n), int(size)


def insert_doc(cur: Any, sid: int, username: str, d: dict, file: Optional[tuple[str, str, bytes]] = None) -> int:
    name, ctype, data = file if file else (None, None, None)
    cur.execute(
        """INSERT INTO team_supplier_docs (team_supplier_id, kind, label, reference, cover, issued_on, expires_on, notes,
                                           filename, content_type, size, data, created_by, updated_by)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
        (sid, d["kind"], d.get("label") or "", d.get("reference") or "", d.get("cover") or "", d.get("issued_on"),
         d.get("expires_on"), d.get("notes") or "", name, ctype, len(data) if data is not None else None, data, username, username),
    )
    return cur.fetchone()[0]


def update_doc(cur: Any, sid: int, doc_id: int, username: str, d: dict,
               file: Optional[tuple[str, str, bytes]] = None, drop_file: bool = False) -> bool:
    cols = {k: d[k] for k in ("kind", "label", "reference", "cover", "issued_on", "expires_on", "notes") if k in d}
    if file:
        cols.update({"filename": file[0], "content_type": file[1], "size": len(file[2]), "data": file[2]})
    elif drop_file:
        cols.update({"filename": None, "content_type": None, "size": None, "data": None})
    sets = ", ".join(f"{k} = %s" for k in cols)
    cur.execute(
        f"UPDATE team_supplier_docs SET {sets + ', ' if sets else ''}updated_by = %s, updated_at = NOW() AT TIME ZONE 'utc' "
        "WHERE id = %s AND team_supplier_id = %s",
        tuple(cols.values()) + (username, doc_id, sid),
    )
    return cur.rowcount > 0


def file_data(cur: Any, sid: int, doc_id: int) -> Optional[dict]:
    cur.execute("SELECT filename, content_type, data FROM team_supplier_docs WHERE id = %s AND team_supplier_id = %s AND data IS NOT NULL",
                (doc_id, sid))
    r = cur.fetchone()
    return {"name": r[0], "type": r[1], "data": bytes(r[2])} if r else None


def read_upload(up: Any) -> tuple[Optional[tuple[str, str, bytes]], str]:
    """((name, content type, bytes), problem) from a werkzeug FileStorage, or (None, "") when no file was chosen."""
    if not up or not getattr(up, "filename", ""):
        return None, ""
    name, ctype, why = clean_filename(up.filename)
    if why:
        return None, why
    data = up.read(MAX_FILE_BYTES + 1)
    if not data:
        return None, f"{name}: the file is empty."
    if len(data) > MAX_FILE_BYTES:
        return None, f"{name}: it is over {MAX_FILE_BYTES // (1024 * 1024)} MB."
    return (name, ctype, data), ""


# ── Message centre ───────────────────────────────────────────────────────────────────────────────────────────────
def notice_rows(cur: Any, username: str, today: date) -> list[tuple]:
    """Documents this person added, in a team they are still in, that expire within SOON_DAYS or expired in the last
    NOTICE_AFTER_DAYS, for suppliers not blocked. (doc id, supplier id, supplier name, kind, label, expires_on)."""
    cur.execute(
        """SELECT d.id, s.id, s.name, d.kind, d.label, d.expires_on
           FROM team_supplier_docs d JOIN team_suppliers s ON s.id = d.team_supplier_id
           JOIN team_members m ON m.team_id = s.team_id AND m.username = %s
           WHERE d.created_by = %s AND s.status <> 'blocked' AND d.expires_on BETWEEN %s AND %s
           ORDER BY d.expires_on LIMIT 20""",
        (username, username, today - timedelta(days=NOTICE_AFTER_DAYS), today + timedelta(days=SOON_DAYS)),
    )
    return list(cur.fetchall())


def notices(rows: Iterable[tuple], today: date) -> list[dict]:
    """Message centre items. The key holds the expiry date and the state, so a renewed date (or the move from
    "expires soon" to "expired") is a new notice."""
    out = []
    for doc_id, sid, sname, kind, label, exp in rows:
        exp = _as_date(exp)
        if not exp:
            continue
        days = (exp - today).days
        what = doc_name({"kind": kind, "label": label})
        who = _one_line(sname, 120) or "a supplier"
        when = f"{exp.day} {exp.strftime('%b %Y')}"
        if days < 0:
            out.append({"key": f"supdoc:{doc_id}:expired:{exp.isoformat()}", "kind": "task", "severity": "red",
                        "title": f"Expired: {what} for {who}",
                        "body": f"It expired on {when}. Ask {who} for the new certificate and add it to their card in Team › Suppliers.",
                        "action": {"type": "team", "label": "Open Team"}, "when": exp.isoformat(), "sort": days})
        else:
            word = "today" if days == 0 else "tomorrow" if days == 1 else f"in {days} days"
            out.append({"key": f"supdoc:{doc_id}:soon:{exp.isoformat()}", "kind": "task", "severity": "warn" if days > 7 else "red",
                        "title": f"{what} for {who} expires {word}",
                        "body": f"It expires on {when}. Ask {who} for the renewed certificate before you use them on a bid.",
                        "action": {"type": "team", "label": "Open Team"}, "when": today.isoformat(), "sort": days})
    return out


LIMITS = {"max_docs": MAX_DOCS, "max_file_mb": MAX_FILE_BYTES // (1024 * 1024), "accept": FILE_ACCEPT, "soon_days": SOON_DAYS}
