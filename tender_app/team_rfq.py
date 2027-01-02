"""Team suppliers, phase 3 (21 Dec 2026): requests for quote (RFQ).

A team member writes a request (title, scope, optional price lines, site, reply-by date) and attaches the requirement
documents (drawings, specifications, schedules). It is emailed from their own mailbox (as phase 2's supplier emails, same
limits) to chosen suppliers; each supplier gets its own private link to quote.html?t=<token>. The link needs no sign-in:
the supplier reads the scope, downloads the documents and sends a price (total or per line, VAT basis, lead time,
validity, notes and a file), or declines. A new price before the reply-by date is a new version; earlier ones are kept.
The team compares the latest quote from each supplier side by side and chooses one.

What the link shows: this request, its documents and the supplier's own quotes. Never another supplier, never the team's
sign-in emails. It stops working when revoked, and TOKEN_DAYS_AFTER_DEADLINE days after the reply-by date.

Files are kept in the database (BYTEA), like CVs in people_bp, so they need no shared disk on the server.
"""
from __future__ import annotations

import json
import os
import re
import secrets
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any, Optional

STATUSES = ("draft", "sent", "closed", "awarded")
STATUS_LABEL = {"draft": "Draft", "sent": "Waiting for quotes", "closed": "Closed", "awarded": "Supplier chosen"}
RECIPIENT_STATUSES = ("pending", "sent", "failed", "opened", "quoted", "declined", "manual")
MAX_TITLE = 200
MAX_SCOPE = 20000
MAX_SITE = 300
MAX_REF = 200
MAX_LINES = 50
MAX_LINE_TEXT = 300
MAX_UNIT = 30
MAX_MESSAGE = 6000
MAX_RFQS = 500                       # open + closed per team
MAX_FILES = 10                       # requirement documents per request
MAX_FILE_BYTES = 10 * 1024 * 1024
MAX_TOTAL_BYTES = 40 * 1024 * 1024   # all requirement documents of one request
MAX_QUOTE_FILES = 5                  # files one supplier may upload to one request
MAX_NOTES = 4000
MAX_LEAD = 120
MAX_DECLINE = 500
MAX_NAME = 120
MAX_MONEY = Decimal("9999999999.99")
TOKEN_DAYS_AFTER_DEADLINE = 30
TOKEN_DAYS_NO_DEADLINE = 90          # from when the request was first sent, when it has no reply-by date
CURRENCIES = ("GBP", "EUR")
CURRENCY_SIGN = {"GBP": "£", "EUR": "€"}
VAT_BASES = ("excl", "incl", "none")
VAT_LABEL = {"excl": "excluding VAT", "incl": "including VAT", "none": "no VAT (not VAT registered)"}

# What may be uploaded, and the type it is served back as (always as a download, never shown inline).
FILE_TYPES = {
    ".pdf": "application/pdf",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xls": "application/vnd.ms-excel",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".csv": "text/csv",
    ".txt": "text/plain",
    ".rtf": "application/rtf",
    ".odt": "application/vnd.oasis.opendocument.text",
    ".ods": "application/vnd.oasis.opendocument.spreadsheet",
    ".ppt": "application/vnd.ms-powerpoint",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".zip": "application/zip",
    ".dwg": "application/octet-stream",
    ".dxf": "application/octet-stream",
}
FILE_ACCEPT = ",".join(sorted(FILE_TYPES))
_UNSAFE_NAME = re.compile(r"[^\w .()\-&+,']+", re.UNICODE)


def _one_line(raw: Any, limit: int) -> str:
    return re.sub(r"\s+", " ", str(raw or "")).strip()[:limit]


def _text(raw: Any, limit: int) -> str:
    return str(raw or "").replace("\r\n", "\n").replace("\r", "\n").strip()[:limit]


def _int_or_none(raw: Any) -> tuple[Optional[int], bool]:
    """(value, ok). Empty is (None, True)."""
    if raw in (None, ""):
        return None, True
    if isinstance(raw, bool):
        return None, False
    s = str(raw).strip()
    if not s.isdigit() or len(s) > 9:
        return None, False
    return int(s), True


def clean_date(raw: Any) -> tuple[Optional[date], bool]:
    text = str(raw or "").strip()
    if not text:
        return None, True
    try:
        return datetime.strptime(text[:10], "%Y-%m-%d").date(), True
    except ValueError:
        return None, False


def long_date(d: Optional[date]) -> str:
    """Friday 9 January 2027."""
    if not d:
        return ""
    return f"{d.strftime('%A')} {d.day} {d.strftime('%B %Y')}"


def parse_money(raw: Any) -> Optional[Decimal]:
    """£12,345.60 / 12345.6 / €1 000 -> Decimal('12345.60'); None when empty, not a number, negative or too big."""
    if raw is None or isinstance(raw, bool):
        return None
    s = re.sub(r"[£€$,\s]", "", str(raw)).strip()
    if not s or not re.fullmatch(r"\d+(?:\.\d{1,2})?|\.\d{1,2}", s):
        return None
    try:
        v = Decimal(s).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    except InvalidOperation:
        return None
    if v < 0 or v > MAX_MONEY:
        return None
    return v


def parse_qty(raw: Any) -> Optional[Decimal]:
    if raw in (None, "") or isinstance(raw, bool):
        return None
    s = str(raw).replace(",", "").strip()
    if not re.fullmatch(r"\d{1,9}(?:\.\d{1,3})?", s):
        return None
    v = Decimal(s)
    return v if v > 0 else None


def money_text(v: Any, currency: str = "GBP") -> str:
    if v is None or v == "":
        return ""
    d = Decimal(str(v))
    return f"{CURRENCY_SIGN.get(currency, '')}{d:,.2f}"


def clean_lines(raw: Any) -> tuple[list[dict], list[str]]:
    """[{text, qty, unit}] - the price lines a supplier is asked to price. Blank rows are dropped."""
    problems: list[str] = []
    out: list[dict] = []
    for i, r in enumerate(raw if isinstance(raw, list) else []):
        if not isinstance(r, dict):
            continue
        text = _one_line(r.get("text"), MAX_LINE_TEXT)
        qty_raw = r.get("qty")
        if not text and qty_raw in (None, ""):
            continue
        if not text:
            problems.append(f"Line {i + 1} needs a description.")
            continue
        qty = parse_qty(qty_raw)
        if qty_raw not in (None, "") and qty is None:
            problems.append(f"The quantity on line {i + 1} is not a number.")
        out.append({"text": text, "qty": str(qty) if qty is not None else "", "unit": _one_line(r.get("unit"), MAX_UNIT)})
    if len(out) > MAX_LINES:
        problems.append(f"Up to {MAX_LINES} price lines.")
        out = out[:MAX_LINES]
    return out, problems


def clean_rfq(body: dict, partial: bool = False) -> tuple[dict, list[str]]:
    """{title, scope, site, tender_ref, tender_key, profile_id, deadline, lines}; with partial=True only the keys given."""
    problems: list[str] = []
    out: dict = {}
    if not partial or "title" in body:
        out["title"] = _one_line(body.get("title"), MAX_TITLE)
        if not out["title"]:
            problems.append("Give the request a title, for example \"Scaffolding for Colchester school roof\".")
    if not partial or "scope" in body:
        out["scope"] = _text(body.get("scope"), MAX_SCOPE)
    if not partial or "site" in body:
        out["site"] = _one_line(body.get("site"), MAX_SITE)
    if not partial or "tender_ref" in body:
        out["tender_ref"] = _one_line(body.get("tender_ref"), MAX_REF)
    if not partial or "tender_key" in body:
        out["tender_key"] = _one_line(body.get("tender_key"), 200) or None
    if not partial or "profile_id" in body:
        pid, ok = _int_or_none(body.get("profile_id"))
        if not ok:
            problems.append("Choose a company from the list.")
        out["profile_id"] = pid
    if not partial or "deadline" in body:
        d, ok = clean_date(body.get("deadline"))
        if not ok:
            problems.append("The reply-by date is not a real date.")
        out["deadline"] = d
    if not partial or "lines" in body:
        lines, lp = clean_lines(body.get("lines"))
        problems.extend(lp)
        out["lines"] = lines
    return out, problems


def clean_filename(name: Any) -> tuple[str, str, str]:
    """(safe name, content type, problem). Only the kinds in FILE_TYPES."""
    base = os.path.basename(str(name or "").replace("\\", "/")).strip()
    ext = os.path.splitext(base)[1].lower()
    if ext not in FILE_TYPES:
        return "", "", ("That kind of file can't be added. Use PDF, Word, Excel, CSV, text, PowerPoint, an image (PNG or JPG), "
                        "a drawing (DWG or DXF) or a ZIP.")
    stem = _UNSAFE_NAME.sub("_", os.path.splitext(base)[0]).strip(" ._") or "document"
    return stem[:140] + ext, FILE_TYPES[ext], ""


def size_text(n: int) -> str:
    n = int(n or 0)
    if n >= 1024 * 1024:
        return f"{n / (1024 * 1024):.1f} MB"
    if n >= 1024:
        return f"{max(1, round(n / 1024))} KB"
    return f"{n} bytes"


def new_token() -> str:
    return secrets.token_urlsafe(24)


def link_expires(deadline: Optional[date], first_sent: Optional[datetime]) -> Optional[date]:
    """The last day a supplier's link works."""
    if deadline:
        return deadline + timedelta(days=TOKEN_DAYS_AFTER_DEADLINE)
    if first_sent:
        return first_sent.date() + timedelta(days=TOKEN_DAYS_NO_DEADLINE + TOKEN_DAYS_AFTER_DEADLINE)
    return None


def link_problem(rfq: dict, rcpt: dict, today: date) -> str:
    """Why a supplier's link no longer opens, or ''."""
    if rcpt.get("revoked"):
        return "This link was withdrawn. Ask the company that sent it if you still need it."
    exp = link_expires(rfq.get("deadline"), rcpt.get("sent_at"))
    if exp and today > exp:
        return "This link has expired. Ask the company that sent it for a new one."
    return ""


def submit_problem(rfq: dict, rcpt: dict, today: date) -> str:
    """Why a supplier cannot send (or change) a price now, or ''."""
    if rfq.get("status") == "awarded":
        return "A supplier has already been chosen for this request, so it's closed for prices."
    if rfq.get("status") == "closed":
        return "This request is closed for prices."
    if rfq.get("status") == "draft":
        return "This request is not open for prices yet."
    if rfq.get("deadline") and today > rfq["deadline"]:
        return f"The reply-by date ({long_date(rfq['deadline'])}) has passed. Contact the company if you'd still like to quote."
    return ""


def clean_quote(body: dict, lines: list[dict]) -> tuple[dict, list[str]]:
    """A supplier's price: {total, currency, vat, line_prices[], lead_time, validity_days, notes, name}.

    With line prices and no total, the total is the sum of price x quantity (a line with no quantity counts once)."""
    problems: list[str] = []
    currency = str(body.get("currency") or "GBP").strip().upper()
    if currency not in CURRENCIES:
        currency = "GBP"
    vat = str(body.get("vat") or "excl").strip().lower()
    if vat not in VAT_BASES:
        problems.append("Say whether the price includes VAT.")
        vat = "excl"
    raw_lines = body.get("line_prices")
    if isinstance(raw_lines, str):
        try:
            raw_lines = json.loads(raw_lines or "[]")
        except ValueError:
            raw_lines = []
    raw_lines = raw_lines if isinstance(raw_lines, list) else []
    prices: list[Optional[str]] = []
    computed = Decimal("0")
    any_price = False
    for i, ln in enumerate(lines):
        raw = raw_lines[i] if i < len(raw_lines) else None
        if raw in (None, ""):
            prices.append(None)
            continue
        p = parse_money(raw)
        if p is None:
            problems.append(f"The price for \"{ln['text'][:60]}\" is not an amount.")
            prices.append(None)
            continue
        any_price = True
        prices.append(str(p))
        qty = Decimal(ln["qty"]) if ln.get("qty") else Decimal("1")
        computed += (p * qty).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    total_raw = body.get("total")
    total = parse_money(total_raw)
    if total_raw not in (None, "") and total is None:
        problems.append("The total is not an amount. Write it like 12500 or 12,500.00.")
    if total is None and any_price and not (total_raw not in (None, "")):
        total = computed if computed <= MAX_MONEY else None
    if total is None and not any(p for p in problems if "total" in p):
        problems.append("Enter your total price, or a price for each line.")
    elif total is not None and total == 0:
        problems.append("The total can't be zero.")
    validity, ok = _int_or_none(body.get("validity_days"))
    if not ok or (validity is not None and not 1 <= validity <= 365):
        problems.append("Say how many days the price is valid for (1 to 365).")
        validity = None
    return {"total": str(total) if total is not None else None, "currency": currency, "vat": vat,
            "line_prices": prices if any_price else [], "lead_time": _one_line(body.get("lead_time"), MAX_LEAD),
            "validity_days": validity, "notes": _text(body.get("notes"), MAX_NOTES),
            "name": _one_line(body.get("name"), MAX_NAME)}, problems


def compare(recipients: list[dict]) -> list[dict]:
    """The latest quote from each supplier, cheapest first within each currency, with how far each is above the lowest.

    [{recipient_id, supplier, quote, lowest, above_pct}] - quotes on a different VAT basis are compared as given and
    flagged by the screen, not converted."""
    rows = []
    for r in recipients:
        q = (r.get("quotes") or [None])[0]
        if not q or q.get("total") in (None, ""):
            continue
        rows.append({"recipient_id": r["id"], "supplier": r.get("supplier_name") or "", "team_supplier_id": r.get("team_supplier_id"),
                     "quote": q, "total": Decimal(str(q["total"])), "currency": q.get("currency") or "GBP"})
    best: dict[str, Decimal] = {}
    for x in rows:
        cur = x["currency"]
        if cur not in best or x["total"] < best[cur]:
            best[cur] = x["total"]
    rows.sort(key=lambda x: (x["currency"] != "GBP", x["currency"], x["total"], x["supplier"].lower()))
    out = []
    for x in rows:
        low = best[x["currency"]]
        above = None if x["total"] == low or low == 0 else float(((x["total"] - low) / low * 100).quantize(Decimal("0.1")))
        out.append({"recipient_id": x["recipient_id"], "team_supplier_id": x["team_supplier_id"], "supplier": x["supplier"],
                    "quote": x["quote"], "lowest": x["total"] == low, "above_pct": above})
    return out


# ── The email a supplier gets ─────────────────────────────────────────────────────────────────────────────────────
DEFAULT_SUBJECT = "Request for quote: {tender}"
DEFAULT_MESSAGE = ("Hello {first_name},\n\nWe're pricing {tender} and would like a quote from {supplier}.\n\n"
                   "The scope, the documents and a short form for your price are on this page (no sign-in needed):\n{link}\n\n"
                   "Please send your price by {deadline}. If you can't price it this time, the page has a button to say so.\n\n"
                   "Kind regards,\n{my_name}\n{company}")
REMINDER_SUBJECT = "Reminder: request for quote, {tender}"
REMINDER_MESSAGE = ("Hello {first_name},\n\nA reminder about our request for a quote for {tender}. The scope, documents and "
                    "the form for your price are here:\n{link}\n\nPlease reply by {deadline}, even if it's to say you can't "
                    "price it this time.\n\nKind regards,\n{my_name}\n{company}")


def put_link(text: str, link: str) -> str:
    """{link} is replaced; a message without it gets the link added at the end, so every email carries it."""
    if "{link}" in text:
        return text.replace("{link}", link)
    return text.rstrip() + "\n\nThe scope, documents and the form for your price (no sign-in needed):\n" + link


def clean_send(body: dict, max_bulk: int) -> tuple[dict, list[str]]:
    """{account_id, subject, message, recipients:[{supplier_id, contact_id}]}."""
    problems: list[str] = []
    acc, ok = _int_or_none(body.get("account_id"))
    if not ok:
        problems.append("Choose the email account to send from.")
    out = {"account_id": acc, "subject": _one_line(body.get("subject"), 200) or DEFAULT_SUBJECT,
           "message": _text(body.get("message"), MAX_MESSAGE) or DEFAULT_MESSAGE, "recipients": []}
    seen = set()
    for r in body.get("recipients") if isinstance(body.get("recipients"), list) else []:
        if not isinstance(r, dict):
            continue
        sid, ok1 = _int_or_none(r.get("supplier_id"))
        cid, ok2 = _int_or_none(r.get("contact_id"))
        if sid is None or not ok1 or sid in seen:
            continue
        seen.add(sid)
        out["recipients"].append({"supplier_id": sid, "contact_id": cid if ok2 else None})
    if not out["recipients"]:
        problems.append("Choose the suppliers to ask.")
    elif len(out["recipients"]) > max_bulk:
        problems.append(f"Ask up to {max_bulk} suppliers at a time.")
    return out, problems


# ── Tables ──────────────────────────────────────────────────────────────────────────────────────────────────────────
def ensure_schema(cur: Any) -> None:
    from tender_app.db import schema_cursor
    cur = schema_cursor(cur)
    cur.execute(
        """CREATE TABLE IF NOT EXISTS team_rfqs (
               id SERIAL PRIMARY KEY,
               team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
               profile_id INTEGER,
               title VARCHAR(200) NOT NULL,
               scope TEXT NOT NULL DEFAULT '',
               site VARCHAR(300) NOT NULL DEFAULT '',
               tender_ref VARCHAR(200) NOT NULL DEFAULT '',
               tender_key VARCHAR(200),
               lines_json TEXT NOT NULL DEFAULT '[]',
               deadline DATE,
               status VARCHAR(10) NOT NULL DEFAULT 'draft',
               chosen_quote_id INTEGER,
               created_by TEXT NOT NULL,
               created_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'),
               updated_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'),
               closed_at TIMESTAMP)"""
    )
    cur.execute("CREATE INDEX IF NOT EXISTS team_rfqs_team ON team_rfqs (team_id, created_at DESC)")
    cur.execute(
        """CREATE TABLE IF NOT EXISTS team_rfq_recipients (
               id SERIAL PRIMARY KEY,
               rfq_id INTEGER NOT NULL REFERENCES team_rfqs(id) ON DELETE CASCADE,
               team_supplier_id INTEGER NOT NULL REFERENCES team_suppliers(id) ON DELETE CASCADE,
               contact_id INTEGER,
               to_address VARCHAR(254) NOT NULL DEFAULT '',
               token VARCHAR(64) NOT NULL UNIQUE,
               status VARCHAR(10) NOT NULL DEFAULT 'pending',
               error VARCHAR(300) NOT NULL DEFAULT '',
               decline_reason VARCHAR(500) NOT NULL DEFAULT '',
               revoked BOOLEAN NOT NULL DEFAULT FALSE,
               sent_by TEXT,
               sent_at TIMESTAMP,
               opened_at TIMESTAMP,
               reminded_at TIMESTAMP,
               answered_at TIMESTAMP,
               created_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'),
               UNIQUE (rfq_id, team_supplier_id))"""
    )
    cur.execute(
        """CREATE TABLE IF NOT EXISTS team_rfq_quotes (
               id SERIAL PRIMARY KEY,
               recipient_id INTEGER NOT NULL REFERENCES team_rfq_recipients(id) ON DELETE CASCADE,
               version INTEGER NOT NULL DEFAULT 1,
               total NUMERIC(14,2),
               currency VARCHAR(3) NOT NULL DEFAULT 'GBP',
               vat VARCHAR(4) NOT NULL DEFAULT 'excl',
               line_prices TEXT NOT NULL DEFAULT '[]',
               lead_time VARCHAR(120) NOT NULL DEFAULT '',
               validity_days INTEGER,
               notes TEXT NOT NULL DEFAULT '',
               submitted_name VARCHAR(120) NOT NULL DEFAULT '',
               entered_by TEXT,
               submitted_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'))"""
    )
    cur.execute("CREATE INDEX IF NOT EXISTS team_rfq_quotes_rcpt ON team_rfq_quotes (recipient_id, version DESC)")
    cur.execute(
        """CREATE TABLE IF NOT EXISTS team_rfq_files (
               id SERIAL PRIMARY KEY,
               rfq_id INTEGER NOT NULL REFERENCES team_rfqs(id) ON DELETE CASCADE,
               recipient_id INTEGER REFERENCES team_rfq_recipients(id) ON DELETE CASCADE,
               filename VARCHAR(160) NOT NULL,
               content_type VARCHAR(120) NOT NULL,
               size INTEGER NOT NULL,
               data BYTEA NOT NULL,
               by_user TEXT,
               at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'))"""
    )
    cur.execute("CREATE INDEX IF NOT EXISTS team_rfq_files_rfq ON team_rfq_files (rfq_id, recipient_id)")
    # Phase 4: the request's "Quotes due" task in Team Tasks (sync_task), and when its price went into a bid
    cur.execute("ALTER TABLE team_tasks ADD COLUMN IF NOT EXISTS rfq_id INTEGER")
    cur.execute("CREATE INDEX IF NOT EXISTS team_tasks_rfq ON team_tasks (rfq_id) WHERE rfq_id IS NOT NULL")
    cur.execute("ALTER TABLE team_rfqs ADD COLUMN IF NOT EXISTS used_in_bid_at TIMESTAMP")
    cur.execute("ALTER TABLE team_rfqs ADD COLUMN IF NOT EXISTS used_in_bid_by TEXT")
    cur.execute("CREATE INDEX IF NOT EXISTS team_rfqs_tender ON team_rfqs (team_id, tender_key) WHERE tender_key IS NOT NULL")
    # Phase 4 D: an automatic reminder N days before the reply-by date, from the mailbox of the person who switched it on
    for col, kind in (("auto_remind_days", "INTEGER"), ("auto_remind_by", "TEXT"), ("auto_remind_account", "INTEGER"),
                      ("auto_remind_base", "TEXT"), ("auto_reminded_at", "TIMESTAMP"), ("auto_remind_note", "TEXT")):
        cur.execute(f"ALTER TABLE team_rfqs ADD COLUMN IF NOT EXISTS {col} {kind}")
    cur.execute("CREATE INDEX IF NOT EXISTS team_rfqs_auto_remind ON team_rfqs (deadline) "
                "WHERE auto_remind_days IS NOT NULL AND auto_reminded_at IS NULL")


def _iso(v):
    return v.isoformat() if v else ""


_RFQ_COLS = ("id", "team_id", "profile_id", "title", "scope", "site", "tender_ref", "tender_key", "lines_json", "deadline",
             "status", "chosen_quote_id", "created_by", "created_at", "updated_at", "closed_at", "used_in_bid_at", "used_in_bid_by",
             "auto_remind_days", "auto_remind_by", "auto_remind_account", "auto_reminded_at", "auto_remind_note")


def _rfq_row(row) -> dict:
    d = dict(zip(_RFQ_COLS, row))
    try:
        d["lines"] = json.loads(d.pop("lines_json") or "[]")
    except ValueError:
        d["lines"] = []
    return d


def rfq_public(d: dict) -> dict:
    """For JSON: dates as text."""
    out = dict(d)
    for k in ("deadline", "created_at", "updated_at", "closed_at", "used_in_bid_at", "auto_reminded_at"):
        out[k] = _iso(out.get(k))
    out["auto_remind_on"] = _iso(auto_remind_when(d.get("deadline"), d.get("auto_remind_days")))
    out["auto_remind_note"] = out.get("auto_remind_note") or ""
    out["status_label"] = STATUS_LABEL.get(out.get("status"), out.get("status"))
    return out


def count(cur: Any, team_id: int) -> int:
    cur.execute("SELECT COUNT(*) FROM team_rfqs WHERE team_id = %s", (team_id,))
    return int(cur.fetchone()[0])


def create(cur: Any, team_id: int, username: str, r: dict) -> int:
    cur.execute(
        """INSERT INTO team_rfqs (team_id, profile_id, title, scope, site, tender_ref, tender_key, lines_json, deadline, created_by)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
        (team_id, r.get("profile_id"), r["title"], r.get("scope") or "", r.get("site") or "", r.get("tender_ref") or "",
         r.get("tender_key"), json.dumps(r.get("lines") or []), r.get("deadline"), username),
    )
    return cur.fetchone()[0]


def update(cur: Any, rfq_id: int, r: dict) -> None:
    cols = {"profile_id": r.get("profile_id"), "title": r.get("title"), "scope": r.get("scope"), "site": r.get("site"),
            "tender_ref": r.get("tender_ref"), "tender_key": r.get("tender_key"), "deadline": r.get("deadline")}
    sets, vals = [], []
    for k, v in cols.items():
        if k in r:
            sets.append(f"{k} = %s")
            vals.append(v)
    if "lines" in r:
        sets.append("lines_json = %s")
        vals.append(json.dumps(r["lines"]))
    if not sets:
        return
    if "deadline" in r:   # a new reply-by date: the automatic reminder goes again before it
        sets.append("auto_reminded_at = CASE WHEN deadline IS DISTINCT FROM %s THEN NULL ELSE auto_reminded_at END")
        sets.append("auto_remind_note = CASE WHEN deadline IS DISTINCT FROM %s THEN NULL ELSE auto_remind_note END")
        vals += [r.get("deadline"), r.get("deadline")]
    cur.execute(f"UPDATE team_rfqs SET {', '.join(sets)}, updated_at = NOW() AT TIME ZONE 'utc' WHERE id = %s", (*vals, rfq_id))


def get(cur: Any, team_id: int, rfq_id: int, lock: bool = False) -> Optional[dict]:
    cur.execute(f"SELECT {', '.join(_RFQ_COLS)} FROM team_rfqs WHERE id = %s AND team_id = %s" + (" FOR UPDATE" if lock else ""),
                (rfq_id, team_id))
    row = cur.fetchone()
    return _rfq_row(row) if row else None


def set_status(cur: Any, rfq_id: int, status: str, chosen: Optional[int] = None) -> None:
    cur.execute(
        """UPDATE team_rfqs SET status = %s, chosen_quote_id = %s, updated_at = NOW() AT TIME ZONE 'utc',
                  closed_at = CASE WHEN %s IN ('closed', 'awarded') THEN COALESCE(closed_at, NOW() AT TIME ZONE 'utc') ELSE NULL END
           WHERE id = %s""",
        (status, chosen, status, rfq_id),
    )


def list_rfqs(cur: Any, team_id: int) -> list[dict]:
    """Every request of the team, newest first, with how many suppliers were asked, answered, and the lowest price."""
    cur.execute(
        f"""SELECT {', '.join('q.' + c for c in _RFQ_COLS)},
                   (SELECT COUNT(*) FROM team_rfq_recipients r WHERE r.rfq_id = q.id AND r.status <> 'pending'),
                   (SELECT COUNT(*) FROM team_rfq_recipients r WHERE r.rfq_id = q.id AND r.status IN ('quoted', 'manual')),
                   (SELECT COUNT(*) FROM team_rfq_recipients r WHERE r.rfq_id = q.id AND r.status = 'declined'),
                   (SELECT COUNT(*) FROM team_rfq_files f WHERE f.rfq_id = q.id AND f.recipient_id IS NULL),
                   p.name
            FROM team_rfqs q LEFT JOIN company_profiles p ON p.id = q.profile_id
            WHERE q.team_id = %s ORDER BY q.created_at DESC, q.id DESC LIMIT %s""",
        (team_id, MAX_RFQS),
    )
    rows = cur.fetchall()
    out = []
    n = len(_RFQ_COLS)
    for row in rows:
        d = rfq_public(_rfq_row(row[:n]))
        d.update({"asked": int(row[n]), "quoted": int(row[n + 1]), "declined": int(row[n + 2]), "files": int(row[n + 3]),
                  "company": row[n + 4] or ""})
        out.append(d)
    lows = lowest_quotes(cur, [d["id"] for d in out])
    for d in out:
        d["lowest"] = lows.get(d["id"])
    return out


def lowest_quotes(cur: Any, rfq_ids: list[int]) -> dict[int, dict]:
    """{rfq_id: {total, currency}} from each supplier's latest quote, GBP first."""
    if not rfq_ids:
        return {}
    cur.execute(
        """SELECT r.rfq_id, q.total, q.currency FROM team_rfq_recipients r
           JOIN LATERAL (SELECT total, currency FROM team_rfq_quotes x WHERE x.recipient_id = r.id ORDER BY version DESC LIMIT 1) q ON TRUE
           WHERE r.rfq_id = ANY(%s) AND q.total IS NOT NULL""",
        (rfq_ids,),
    )
    best: dict[int, tuple] = {}
    for rid, total, currency in cur.fetchall():
        key = (currency != "GBP", total)
        if rid not in best or key < best[rid][0]:
            best[rid] = (key, {"total": str(total), "currency": currency})
    return {k: v[1] for k, v in best.items()}


def profile_name(cur: Any, profile_id: Optional[int]) -> str:
    if not profile_id:
        return ""
    cur.execute("SELECT name FROM company_profiles WHERE id = %s", (profile_id,))
    row = cur.fetchone()
    return (row[0] or "") if row else ""


# ── Files ───────────────────────────────────────────────────────────────────────────────────────────────────────────
def files(cur: Any, rfq_id: int, recipient_id: Optional[int] = None, everyone: bool = False) -> list[dict]:
    """The request's own documents (recipient_id None), one supplier's uploads, or with everyone=True all of them."""
    if everyone:
        cur.execute("""SELECT id, recipient_id, filename, content_type, size, by_user, at FROM team_rfq_files
                       WHERE rfq_id = %s ORDER BY recipient_id NULLS FIRST, id""", (rfq_id,))
    elif recipient_id is None:
        cur.execute("""SELECT id, recipient_id, filename, content_type, size, by_user, at FROM team_rfq_files
                       WHERE rfq_id = %s AND recipient_id IS NULL ORDER BY id""", (rfq_id,))
    else:
        cur.execute("""SELECT id, recipient_id, filename, content_type, size, by_user, at FROM team_rfq_files
                       WHERE rfq_id = %s AND recipient_id = %s ORDER BY id""", (rfq_id, recipient_id))
    return [{"id": r[0], "recipient_id": r[1], "name": r[2], "type": r[3], "size": int(r[4]), "size_text": size_text(r[4]),
             "by": r[5] or "", "at": _iso(r[6])} for r in cur.fetchall()]


def files_used(cur: Any, rfq_id: int, recipient_id: Optional[int] = None) -> tuple[int, int]:
    """(how many, total bytes) of the request's documents or of one supplier's uploads."""
    if recipient_id is None:
        cur.execute("SELECT COUNT(*), COALESCE(SUM(size), 0) FROM team_rfq_files WHERE rfq_id = %s AND recipient_id IS NULL", (rfq_id,))
    else:
        cur.execute("SELECT COUNT(*), COALESCE(SUM(size), 0) FROM team_rfq_files WHERE rfq_id = %s AND recipient_id = %s",
                    (rfq_id, recipient_id))
    n, size = cur.fetchone()
    return int(n), int(size)


def add_file(cur: Any, rfq_id: int, name: str, ctype: str, data: bytes, by_user: Optional[str],
             recipient_id: Optional[int] = None) -> int:
    cur.execute(
        """INSERT INTO team_rfq_files (rfq_id, recipient_id, filename, content_type, size, data, by_user)
           VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
        (rfq_id, recipient_id, name, ctype, len(data), data, by_user),
    )
    return cur.fetchone()[0]


def file_data(cur: Any, rfq_id: int, file_id: int) -> Optional[dict]:
    cur.execute("SELECT id, recipient_id, filename, content_type, data FROM team_rfq_files WHERE id = %s AND rfq_id = %s",
                (file_id, rfq_id))
    r = cur.fetchone()
    return {"id": r[0], "recipient_id": r[1], "name": r[2], "type": r[3], "data": bytes(r[4])} if r else None


# ── Suppliers asked, and their quotes ─────────────────────────────────────────────────────────────────────────────────
_RC_COLS = ("id", "rfq_id", "team_supplier_id", "contact_id", "to_address", "token", "status", "error", "decline_reason",
            "revoked", "sent_by", "sent_at", "opened_at", "reminded_at", "answered_at", "created_at")
_Q_COLS = ("id", "recipient_id", "version", "total", "currency", "vat", "line_prices", "lead_time", "validity_days", "notes",
           "submitted_name", "entered_by", "submitted_at")


def _quote_row(row) -> dict:
    d = dict(zip(_Q_COLS, row))
    d["total"] = str(d["total"]) if d["total"] is not None else None
    try:
        d["line_prices"] = json.loads(d["line_prices"] or "[]")
    except ValueError:
        d["line_prices"] = []
    d["submitted_at"] = _iso(d["submitted_at"])
    d["total_text"] = money_text(d["total"], d["currency"]) if d["total"] is not None else ""
    d["vat_label"] = VAT_LABEL.get(d["vat"], "")
    return d


def quotes_for(cur: Any, recipient_ids: list[int]) -> dict[int, list[dict]]:
    if not recipient_ids:
        return {}
    cur.execute(f"SELECT {', '.join(_Q_COLS)} FROM team_rfq_quotes WHERE recipient_id = ANY(%s) ORDER BY recipient_id, version DESC",
                (recipient_ids,))
    out: dict[int, list[dict]] = {}
    for row in cur.fetchall():
        q = _quote_row(row)
        out.setdefault(q["recipient_id"], []).append(q)
    return out


def recipients(cur: Any, rfq_id: int, with_token: bool = False) -> list[dict]:
    cur.execute(
        f"""SELECT {', '.join('r.' + c for c in _RC_COLS)}, s.name, c.name, c.email
            FROM team_rfq_recipients r JOIN team_suppliers s ON s.id = r.team_supplier_id
            LEFT JOIN team_supplier_contacts c ON c.id = r.contact_id
            WHERE r.rfq_id = %s ORDER BY lower(s.name), r.id""",
        (rfq_id,),
    )
    rows = cur.fetchall()
    n = len(_RC_COLS)
    out = []
    for row in rows:
        d = dict(zip(_RC_COLS, row[:n]))
        for k in ("sent_at", "opened_at", "reminded_at", "answered_at", "created_at"):
            d[k] = _iso(d[k])
        d["supplier_name"] = row[n] or ""
        d["contact_name"] = row[n + 1] or ""
        if not with_token:
            d.pop("token", None)
        out.append(d)
    qs = quotes_for(cur, [d["id"] for d in out])
    for d in out:
        d["quotes"] = qs.get(d["id"], [])
    return out


def recipient(cur: Any, rfq_id: int, rid: int) -> Optional[dict]:
    cur.execute(f"SELECT {', '.join(_RC_COLS)} FROM team_rfq_recipients WHERE id = %s AND rfq_id = %s", (rid, rfq_id))
    row = cur.fetchone()
    return dict(zip(_RC_COLS, row)) if row else None


def recipient_for_supplier(cur: Any, rfq_id: int, sid: int) -> Optional[dict]:
    cur.execute(f"SELECT {', '.join(_RC_COLS)} FROM team_rfq_recipients WHERE rfq_id = %s AND team_supplier_id = %s", (rfq_id, sid))
    row = cur.fetchone()
    return dict(zip(_RC_COLS, row)) if row else None


def add_recipient(cur: Any, rfq_id: int, sid: int, contact_id: Optional[int], to_address: str, status: str = "pending") -> dict:
    cur.execute(
        f"""INSERT INTO team_rfq_recipients (rfq_id, team_supplier_id, contact_id, to_address, token, status)
            VALUES (%s,%s,%s,%s,%s,%s) RETURNING {', '.join(_RC_COLS)}""",
        (rfq_id, sid, contact_id, (to_address or "")[:254], new_token(), status),
    )
    return dict(zip(_RC_COLS, cur.fetchone()))


def mark_sent(cur: Any, rid: int, ok: bool, error: str, username: str, contact_id: Optional[int], to_address: str) -> None:
    cur.execute(
        """UPDATE team_rfq_recipients SET status = CASE WHEN %s THEN
                      (CASE WHEN status IN ('quoted', 'declined', 'opened', 'manual') THEN status ELSE 'sent' END)
                    ELSE (CASE WHEN status IN ('quoted', 'declined', 'opened', 'sent', 'manual') THEN status ELSE 'failed' END) END,
                  error = %s, sent_by = CASE WHEN %s THEN %s ELSE sent_by END,
                  sent_at = CASE WHEN %s THEN COALESCE(sent_at, NOW() AT TIME ZONE 'utc') ELSE sent_at END,
                  contact_id = %s, to_address = %s, revoked = CASE WHEN %s THEN FALSE ELSE revoked END
           WHERE id = %s""",
        (ok, "" if ok else (error or "")[:300], ok, username, ok, contact_id, (to_address or "")[:254], ok, rid),
    )


def by_token(cur: Any, token: str) -> Optional[tuple[dict, dict]]:
    """(recipient, rfq) for a supplier's link, or None."""
    t = str(token or "")
    if not t or len(t) > 64 or not re.fullmatch(r"[A-Za-z0-9_\-]+", t):
        return None
    cur.execute(f"SELECT {', '.join(_RC_COLS)} FROM team_rfq_recipients WHERE token = %s", (t,))
    row = cur.fetchone()
    if not row:
        return None
    rc = dict(zip(_RC_COLS, row))
    cur.execute(f"SELECT {', '.join(_RFQ_COLS)} FROM team_rfqs WHERE id = %s", (rc["rfq_id"],))
    r = cur.fetchone()
    return (rc, _rfq_row(r)) if r else None


def add_quote(cur: Any, rid: int, q: dict, entered_by: Optional[str] = None) -> dict:
    cur.execute("SELECT COALESCE(MAX(version), 0) FROM team_rfq_quotes WHERE recipient_id = %s", (rid,))
    version = int(cur.fetchone()[0]) + 1
    cur.execute(
        f"""INSERT INTO team_rfq_quotes (recipient_id, version, total, currency, vat, line_prices, lead_time, validity_days,
                                         notes, submitted_name, entered_by)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING {', '.join(_Q_COLS)}""",
        (rid, version, q["total"], q["currency"], q["vat"], json.dumps(q.get("line_prices") or []), q.get("lead_time") or "",
         q.get("validity_days"), q.get("notes") or "", q.get("name") or "", entered_by),
    )
    out = _quote_row(cur.fetchone())
    cur.execute("""UPDATE team_rfq_recipients SET status = %s, answered_at = NOW() AT TIME ZONE 'utc', decline_reason = ''
                   WHERE id = %s""", ("manual" if entered_by else "quoted", rid))
    return out


def quote_owner(cur: Any, rfq_id: int, quote_id: int) -> Optional[dict]:
    """The quote (with its supplier) if it belongs to this request."""
    cur.execute(
        f"""SELECT {', '.join('q.' + c for c in _Q_COLS)}, r.team_supplier_id, s.name FROM team_rfq_quotes q
            JOIN team_rfq_recipients r ON r.id = q.recipient_id JOIN team_suppliers s ON s.id = r.team_supplier_id
            WHERE q.id = %s AND r.rfq_id = %s""",
        (quote_id, rfq_id),
    )
    row = cur.fetchone()
    if not row:
        return None
    q = _quote_row(row[: len(_Q_COLS)])
    q["team_supplier_id"] = row[len(_Q_COLS)]
    q["supplier_name"] = row[len(_Q_COLS) + 1] or ""
    return q


def for_link(rfq: dict, rc: dict, company: str, supplier_name: str, docs: list[dict], own_files: list[dict],
             quotes: list[dict], today: date) -> dict:
    """What a supplier's link returns: this request and this supplier's own answers only."""
    why = submit_problem(rfq, rc, today)
    return {"ok": True, "title": rfq["title"], "company": company or "", "scope": rfq.get("scope") or "",
            "site": rfq.get("site") or "", "tender_ref": rfq.get("tender_ref") or "", "lines": rfq.get("lines") or [],
            "deadline": _iso(rfq.get("deadline")), "deadline_text": long_date(rfq.get("deadline")),
            "supplier": supplier_name, "status": rc["status"], "declined": rc["status"] == "declined",
            "decline_reason": rc.get("decline_reason") or "", "can_submit": not why, "closed_reason": why,
            "chosen": rfq.get("status") == "awarded",
            "documents": [{"id": f["id"], "name": f["name"], "size_text": f["size_text"]} for f in docs],
            "your_files": [{"id": f["id"], "name": f["name"], "size_text": f["size_text"], "at": f["at"]} for f in own_files],
            "quotes": [{k: q[k] for k in ("version", "total", "total_text", "currency", "vat", "vat_label", "line_prices",
                                          "lead_time", "validity_days", "notes", "submitted_name", "submitted_at")}
                       for q in quotes if not q.get("entered_by")],
            "currencies": list(CURRENCIES), "vat_bases": [{"id": k, "label": VAT_LABEL[k]} for k in VAT_BASES],
            "accept": FILE_ACCEPT, "max_file_mb": MAX_FILE_BYTES // (1024 * 1024), "max_files": MAX_QUOTE_FILES}


# ── Phase 4 (22 Dec 2026): the chosen price in a bid, and the reply-by date in Tasks, the calendar and notices ─────────
# "Use in bid": a request linked to a tender (tender_key, the pipeline's "source:resource_id") whose quote was chosen
# shows on that tender's bid page; one click adds bid_texts() to the draft's Pricing notes and Team and personnel. The
# words come only from the chosen quote: no figure is made up, and nothing is sent anywhere.
_VAT_IN_BID = {"excl": "excluding VAT", "incl": "including VAT", "none": "(no VAT: the supplier is not VAT registered)"}


def _day(iso: Any) -> Optional[date]:
    if isinstance(iso, datetime):
        return iso.date()
    if isinstance(iso, date):
        return iso
    d, ok = clean_date(str(iso or "")[:10])
    return d if ok else None


def bid_texts(rfq: dict, quote: dict, supplier: str, quotes_count: int = 1) -> dict:
    """{pricing, team, mark}: the paragraph (and priced lines) for Pricing notes, the line for Team and personnel, and the
    words that show it is already in a draft."""
    total = money_text(quote.get("total"), quote.get("currency") or "GBP")
    when = _day(quote.get("submitted_at"))
    bits = []
    if quote.get("lead_time"):
        bits.append("lead time " + quote["lead_time"])
    if quote.get("validity_days"):
        bits.append(f"valid for {quote['validity_days']} days" + (f" from {when.day} {when.strftime('%B %Y')}" if when else ""))
    mark = f"{supplier} quoted {total}"
    head = f"Subcontract price, {rfq.get('title') or 'this work'}: {mark} {_VAT_IN_BID.get(quote.get('vat'), '')}".rstrip()
    head += (" (" + "; ".join(bits) + ")" if bits else "") + "."
    if quotes_count > 1:
        head += f" Chosen from {quotes_count} quotes received."
    lines = []
    prices = quote.get("line_prices") or []
    for i, ln in enumerate(rfq.get("lines") or []):
        p = prices[i] if i < len(prices) else None
        if not p:
            continue
        rate = Decimal(str(p))
        cur = quote.get("currency") or "GBP"
        if ln.get("qty"):
            qty = Decimal(str(ln["qty"]))
            amount = (rate * qty).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            qty_text = (f"{qty.normalize():f}" + (" " + ln["unit"] if ln.get("unit") else "")).strip()
            lines.append(f"- {ln['text']}: {qty_text} at {money_text(rate, cur)} = {money_text(amount, cur)}")
        else:
            lines.append(f"- {ln['text']}: {money_text(rate, cur)}")
    pricing = head + ("\n" + "\n".join(lines) if lines else "")
    team = (f"Subcontractor: {supplier}, for {rfq.get('title') or 'this work'}, at the price they quoted"
            + (f" on {when.day} {when.strftime('%B %Y')}" if when else "") + ".")
    return {"pricing": pricing, "team": team, "mark": mark}


def quotes_count(cur: Any, rfq_id: int) -> int:
    """How many suppliers sent a price."""
    cur.execute("""SELECT COUNT(DISTINCT r.id) FROM team_rfq_recipients r JOIN team_rfq_quotes q ON q.recipient_id = r.id
                   WHERE r.rfq_id = %s AND q.total IS NOT NULL""", (rfq_id,))
    return int(cur.fetchone()[0])


def for_tender(cur: Any, team_id: int, tender_key: str, title: str = "") -> dict:
    """The team's requests for one tender: {chosen: [{rfq_id, title, supplier, total_text, ..., texts}], open: [...]}.

    A tender of one's own (source "custom") opened from History has no id on the bid page, so its key there is
    "custom:<title>" while the pipeline's is "custom:custom-<n>". For those, a request linked to a custom tender of the
    same title (tender_ref holds the pipeline's title) counts too."""
    key = str(tender_key or "").strip()[:200]
    out: dict = {"chosen": [], "open": []}
    if not key:
        return out
    name = _one_line(title, 200) if key.startswith("custom:") else ""
    cur.execute(f"""SELECT {', '.join(_RFQ_COLS)} FROM team_rfqs
                    WHERE team_id = %s AND (tender_key = %s
                          OR (%s <> '' AND left(tender_key, 7) = 'custom:' AND lower(tender_ref) = lower(%s)))
                    ORDER BY created_at DESC LIMIT 20""",
                (team_id, key, name, name))
    for r in [_rfq_row(x) for x in cur.fetchall()]:
        if r["status"] == "awarded" and r["chosen_quote_id"]:
            q = quote_owner(cur, r["id"], r["chosen_quote_id"])
            if not q:
                continue
            out["chosen"].append({"rfq_id": r["id"], "title": r["title"], "supplier": q["supplier_name"],
                                  "total_text": q["total_text"], "vat_label": q["vat_label"], "lead_time": q["lead_time"],
                                  "used_in_bid_at": _iso(r.get("used_in_bid_at")),
                                  "texts": bid_texts(r, q, q["supplier_name"], quotes_count(cur, r["id"]))})
        elif r["status"] in ("draft", "sent"):
            out["open"].append({"rfq_id": r["id"], "title": r["title"], "status_label": STATUS_LABEL[r["status"]],
                                "deadline": _iso(r["deadline"])})
    return out


def mark_used_in_bid(cur: Any, rfq_id: int, username: str) -> None:
    cur.execute("UPDATE team_rfqs SET used_in_bid_at = NOW() AT TIME ZONE 'utc', used_in_bid_by = %s WHERE id = %s", (username, rfq_id))


def tender_day(text: Any) -> str:
    """A pipeline deadline as "2027-02-05", or "". Portals also write "31-Dec-26", which parse_deadline does not read."""
    from tender_app.integrations import parse_deadline
    d = parse_deadline(text)
    if not d:
        m = re.match(r"\s*(\d{1,2})-([A-Za-z]{3})-(\d{2}|\d{4})(?!\d)", str(text or ""))
        if m:
            year = m.group(3) if len(m.group(3)) == 4 else "20" + m.group(3)
            d = parse_deadline(f"{m.group(1)} {m.group(2)} {year}")
    return d.isoformat() if d else ""


def tender_options(cur: Any, team_id: int, username: str) -> list[dict]:
    """Tenders and projects a request can be for: the team's shared pipeline, then the person's own pipeline.
    [{key, title, buyer, deadline, value, stage, company}]; company is the one the tender was tracked for, when known."""
    out: list[dict] = []
    seen: dict[str, dict] = {}
    cur.execute("""SELECT tender_key, title, contracting_authority, submission_deadline, estimated_value, stage, ''
                   FROM team_items WHERE team_id = %s ORDER BY updated_at DESC LIMIT 200""", (team_id,))
    rows = list(cur.fetchall())
    cur.execute("""SELECT tender_key, title, contracting_authority, submission_deadline, estimated_value, stage, company
                   FROM pipeline WHERE username = %s ORDER BY updated_at DESC LIMIT 200""", (username,))
    rows += list(cur.fetchall())
    for key, title, buyer, deadline, value, stage, company in rows:
        if not key or len(key) > 200:
            continue
        company = _one_line(company, 200)
        if key in seen:
            seen[key]["company"] = seen[key]["company"] or company
            continue
        value = _one_line(value, 60)
        seen[key] = {"key": key, "title": _one_line(title, 200) or key, "buyer": _one_line(buyer, 200),
                     "deadline": tender_day(deadline), "value": value if re.search(r"[1-9]", value) else "",
                     "stage": str(stage or "watching").lower(), "company": company}
        out.append(seen[key])
    return out


def task_title(rfq: dict) -> str:
    return ("Quotes due: " + (rfq.get("title") or ""))[:200]


def sync_task(cur: Any, rfq: Optional[dict], username: str) -> None:
    """Keep the request's "Quotes due" task in Team Tasks in step with it: open while it waits for quotes and has a
    reply-by date, ticked once it is closed or a quote is chosen, gone when it is a draft or has no date."""
    if not rfq:
        return
    cur.execute("SELECT id FROM team_tasks WHERE rfq_id = %s AND team_id = %s ORDER BY id LIMIT 1", (rfq["id"], rfq["team_id"]))
    row = cur.fetchone()
    if rfq["status"] == "sent" and rfq.get("deadline"):
        if row:
            cur.execute("UPDATE team_tasks SET title = %s, due = %s, done = FALSE WHERE id = %s", (task_title(rfq), rfq["deadline"], row[0]))
        else:
            cur.execute("""INSERT INTO team_tasks (team_id, tender_key, title, assignee, due, created_by, rfq_id)
                           VALUES (%s, NULL, %s, %s, %s, %s, %s)""",
                        (rfq["team_id"], task_title(rfq), username, rfq["deadline"], username, rfq["id"]))
    elif row and rfq["status"] in ("closed", "awarded") and rfq.get("deadline"):
        cur.execute("UPDATE team_tasks SET title = %s, done = TRUE WHERE id = %s", (task_title(rfq), row[0]))
    elif row:
        cur.execute("DELETE FROM team_tasks WHERE id = %s", (row[0],))


def calendar_rows(cur: Any, team_id: int) -> list[dict]:
    """The team's open requests with a reply-by date, as rows for integrations.build_ics."""
    cur.execute(
        """SELECT q.id, q.title, q.deadline, q.status, p.name,
                  (SELECT COUNT(*) FROM team_rfq_recipients r WHERE r.rfq_id = q.id
                     AND (r.sent_at IS NOT NULL OR r.status IN ('quoted', 'manual'))),
                  (SELECT COUNT(*) FROM team_rfq_recipients r WHERE r.rfq_id = q.id AND r.status IN ('quoted', 'manual'))
           FROM team_rfqs q LEFT JOIN company_profiles p ON p.id = q.profile_id
           WHERE q.team_id = %s AND q.status IN ('draft', 'sent') AND q.deadline IS NOT NULL
           ORDER BY q.deadline LIMIT 200""",
        (team_id,),
    )
    out = []
    for rid, title, deadline, status, company, asked, quoted in cur.fetchall():
        desc = " | ".join(x for x in ("Request for quote", company or "",
                                      f"{quoted} of {asked} suppliers have quoted" if asked else "Not sent yet") if x)
        out.append({"tender_key": f"rfq:{rid}", "title": title, "submission_deadline": deadline.isoformat(),
                    "summary": "Quotes due: " + title, "description": desc})
    return out


def due_rows(cur: Any, username: str, today: date) -> list[tuple]:
    """For the Message center: requests this person sent or created that wait for quotes, with a reply-by date from 14
    days ago to tomorrow. (id, title, deadline, waiting, quoted)."""
    cur.execute(
        """SELECT q.id, q.title, q.deadline,
                  (SELECT COUNT(*) FROM team_rfq_recipients r WHERE r.rfq_id = q.id AND NOT r.revoked AND r.status IN ('sent', 'opened')),
                  (SELECT COUNT(*) FROM team_rfq_recipients r WHERE r.rfq_id = q.id AND r.status IN ('quoted', 'manual'))
           FROM team_rfqs q JOIN team_members m ON m.team_id = q.team_id AND m.username = %s
           WHERE q.status = 'sent' AND q.deadline BETWEEN %s AND %s
             AND (q.created_by = %s OR EXISTS (SELECT 1 FROM team_rfq_recipients r WHERE r.rfq_id = q.id AND r.sent_by = %s))
           ORDER BY q.deadline LIMIT 20""",
        (username, today - timedelta(days=14), today + timedelta(days=1), username, username),
    )
    return list(cur.fetchall())


# ---- Phase 4 D: automatic reminder before the reply-by date ----------------------------------------------------------

AUTO_REMIND_DAYS = (1, 2, 3, 5, 7)


def auto_remind_when(deadline: Optional[date], days: Any) -> Optional[date]:
    """The day the automatic reminder goes, or None when it is off or there is no reply-by date."""
    if not deadline or not days:
        return None
    return deadline - timedelta(days=int(days))


def auto_remind_due(deadline: Optional[date], days: Any, today: date) -> bool:
    """True from the reminder day up to the reply-by date itself (a job that missed its day still reminds in time)."""
    when = auto_remind_when(deadline, days)
    return bool(when and when <= today <= deadline)


def clean_auto_remind(body: dict) -> tuple[Optional[int], Optional[int], str]:
    """(days or None for off, account id, problem)."""
    days, ok = _int_or_none(body.get("days"))
    if not ok or (days is not None and days != 0 and days not in AUTO_REMIND_DAYS):
        return None, None, "Choose when the reminder goes: " + ", ".join(str(d) for d in AUTO_REMIND_DAYS) + " days before."
    if not days:
        return None, None, ""
    acc, ok = _int_or_none(body.get("account_id"))
    if not ok or acc is None:
        return None, None, "Choose the email account the reminder goes from."
    return days, acc, ""


def set_auto_remind(cur: Any, rfq_id: int, days: Optional[int], username: str, account_id: Optional[int], base: str) -> None:
    """Switch it on (by this person, from this mailbox) or off. Switching on again re-arms it."""
    if not days:
        cur.execute("""UPDATE team_rfqs SET auto_remind_days = NULL, auto_remind_by = NULL, auto_remind_account = NULL,
                              auto_remind_base = NULL, auto_reminded_at = NULL, auto_remind_note = NULL WHERE id = %s""", (rfq_id,))
        return
    cur.execute("""UPDATE team_rfqs SET auto_remind_days = %s, auto_remind_by = %s, auto_remind_account = %s,
                          auto_remind_base = %s, auto_reminded_at = NULL, auto_remind_note = NULL WHERE id = %s""",
                (days, username, account_id, base[:300], rfq_id))


def due_auto_reminders(cur: Any, today: date) -> list[int]:
    """Requests whose automatic reminder should go now."""
    cur.execute(
        """SELECT id FROM team_rfqs
           WHERE status = 'sent' AND auto_remind_days IS NOT NULL AND auto_reminded_at IS NULL AND deadline IS NOT NULL
             AND deadline >= %s AND deadline - auto_remind_days <= %s
           ORDER BY deadline LIMIT 200""",
        (today, today),
    )
    return [r[0] for r in cur.fetchall()]


def claim_auto_reminder(cur: Any, rfq_id: int, today: date) -> Optional[dict]:
    """Take one request's reminder for this run, so a second worker or a later run never sends it again.
    {team_id, username, account_id, base} or None when someone else took it (or it is no longer due)."""
    cur.execute(
        """UPDATE team_rfqs SET auto_reminded_at = NOW() AT TIME ZONE 'utc', auto_remind_note = 'Sending…'
           WHERE id = %s AND status = 'sent' AND auto_remind_days IS NOT NULL AND auto_reminded_at IS NULL
             AND deadline >= %s AND deadline - auto_remind_days <= %s
           RETURNING team_id, auto_remind_by, auto_remind_account, COALESCE(auto_remind_base, '')""",
        (rfq_id, today, today),
    )
    row = cur.fetchone()
    return {"team_id": row[0], "username": row[1], "account_id": row[2], "base": row[3]} if row else None


def note_auto_reminder(cur: Any, rfq_id: int, note: str) -> None:
    cur.execute("UPDATE team_rfqs SET auto_remind_note = %s WHERE id = %s", (_one_line(note, 300), rfq_id))


def auto_remind_text(sent: int, skipped: int, failed: int, why: str = "") -> str:
    """What the request shows after the automatic reminder ran."""
    if why:
        return "Not sent: " + why
    parts = [f"Reminded {sent} supplier{'s' if sent != 1 else ''}" if sent else "Nobody was reminded"]
    if failed:
        parts.append(f"{failed} failed")
    if skipped:
        parts.append(f"{skipped} skipped")
    return ", ".join(parts) + "."


# ---- Phase 4 B: a first draft of the scope from the tender's Summary (AI, charged) ------------------------------------

AI_SCOPE_MAX = 6000
AI_SCOPE_LINES = 15
_SUMMARY_FIELDS = (("authority", "Buyer"), ("overview", "Overview"), ("scope_of_work", "Scope of work"),
                   ("requirements", "Requirements"), ("eligibility", "Eligibility"), ("key_deadlines", "Key dates"),
                   ("estimated_value", "Estimated value"))


def summary_for(cur: Any, team_id: int, username: str, tender_key: str, title: str = "") -> Optional[dict]:
    """The latest saved Summary of the tender: the person's own first, then a team member's. A custom tender's Summary
    may be saved without its id (made from History), so for those the title also finds it."""
    key = str(tender_key or "")
    source, _, rid = key.partition(":")
    if not source or not rid:
        return None
    name = _one_line(title, 300) if source == "custom" else ""
    cur.execute(
        """SELECT a.analysis_json FROM analyses a
           WHERE a.type = 'summary'
             AND (a.username = %s OR a.username IN (SELECT username FROM team_members WHERE team_id = %s))
             AND ((a.source = %s AND a.resource_id = %s) OR (%s <> '' AND a.source = 'custom' AND lower(a.tender_title) = lower(%s)))
           ORDER BY (a.username = %s) DESC, (a.resource_id = %s) DESC, a.id DESC LIMIT 1""",
        (username, team_id, source, rid, name, name, username, rid),
    )
    row = cur.fetchone()
    if not row:
        return None
    try:
        d = json.loads(row[0] or "{}")
    except ValueError:
        return None
    return d if isinstance(d, dict) else None


def _summary_text(s: dict, limit: int = 9000) -> str:
    out = []
    for key, label in _SUMMARY_FIELDS:
        v = s.get(key)
        if isinstance(v, list):
            items = [_one_line(x if not isinstance(x, dict) else json.dumps(x), 400) for x in v[:40] if x]
            if items:
                out.append(label + ":\n" + "\n".join("- " + x for x in items))
        elif isinstance(v, dict):
            out.append(label + ": " + _one_line(json.dumps(v), 1500))
        elif v not in (None, ""):
            out.append(label + ": " + _text(v, 3000))
    return "\n\n".join(out)[:limit]


def scope_prompt(rfq_title: str, site: str, tender_title: str, summary: dict, notes: str = "") -> tuple[str, str]:
    system = (
        "You write the scope for a request for quote that a UK or Irish contractor sends to its subcontractors and suppliers, "
        "for one package of work within a public tender it is bidding for. Use only the facts in the tender summary you are "
        "given and the user's notes. Never invent quantities, sizes, dates, standards, accreditations or prices: when the "
        "documents do not give a quantity, leave it blank. Write plain British English, short sentences, no marketing.\n"
        "Return JSON only, in this shape: {\"scope\": \"...\", \"lines\": [{\"text\": \"...\", \"qty\": \"\", \"unit\": \"\"}], "
        "\"check\": [\"...\"]}.\n"
        "scope: the work in this package only, as short paragraphs or dash lists under these headings where the summary has "
        "something for them: The work; Site and access; Standards and specifications; Programme; Include in your price; "
        "Not included; What to send back. "
        f"lines: up to {AI_SCOPE_LINES} items the supplier can price for this package, qty only when stated. "
        "check: up to 6 things the contractor should confirm before sending (facts the summary does not give)."
    )
    user = (f"Package to be priced: {_one_line(rfq_title, MAX_TITLE)}\n"
            + (f"Site: {_one_line(site, MAX_SITE)}\n" if site else "")
            + (f"Notes from the contractor: {_text(notes, 800)}\n" if notes else "")
            + f"\nTender: {_one_line(tender_title or summary.get('title'), 300)}\n\n{_summary_text(summary)}")
    return system, user


def clean_ai_scope(obj: Any) -> dict:
    """{scope, lines, check} from the model's reply. Raises ValueError when it has no scope (then nothing is charged)."""
    if not isinstance(obj, dict):
        raise ValueError("The AI reply could not be read.")
    scope = obj.get("scope")
    if isinstance(scope, list):
        scope = "\n".join(str(x) for x in scope if x)
    scope = _text(scope, AI_SCOPE_MAX)
    if len(scope) < 20:
        raise ValueError("The AI reply had no scope in it.")
    raw = []
    for r in (obj.get("lines") if isinstance(obj.get("lines"), list) else [])[:AI_SCOPE_LINES]:
        if isinstance(r, str):
            r = {"text": r}
        if isinstance(r, dict):
            qty = r.get("qty")
            raw.append({"text": r.get("text") or r.get("item") or "", "unit": r.get("unit") or "",
                        "qty": qty if qty not in (None, "") and parse_qty(qty) is not None else ""})
    lines, _ = clean_lines(raw)
    check = [_one_line(x, 200) for x in (obj.get("check") if isinstance(obj.get("check"), list) else []) if isinstance(x, str) and x.strip()][:6]
    return {"scope": scope, "lines": lines, "check": check}
