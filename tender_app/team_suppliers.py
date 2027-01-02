"""Team supplier list (phase 1 of the supplier contacts plan, 21 Dec 2026).

A team keeps one shared list of the suppliers and subcontractors it works with: each supplier has its details, the
company profiles (bidding companies) it serves, a status, a rating, notes, tags and the people to contact. Every team
member sees the same list; who may change it follows the team permissions suppliers.view / .edit / .manage.

Phase 1 is the list; phase 2 (at the end of this file) adds emails from the person's own mailbox, a call/note log and
the supplier timeline. Contact details are entered by the team, copied from Supplier
intelligence (public award data and the supplier's own website) or imported from a CSV, and each contact keeps where it
came from (`source`) and a do-not-contact flag.

Pure helpers at the top (tested without a database); the SQL below takes a cursor.
"""
from __future__ import annotations

import csv
import io
import json
import re
import threading
import time
from typing import Any, Optional

STATUSES = ("new", "approved", "preferred", "blocked")
CHANNELS = ("email", "phone", "whatsapp", "linkedin")
SOURCES = ("manual", "intel", "website", "import")
MAX_NAME = 160
MAX_TEXT = 300
MAX_NOTES = 4000
MAX_LIST = 20
MAX_ITEM = 60
MAX_SUPPLIERS = 5000          # per team
MAX_CONTACTS = 50             # per supplier
MAX_INTEL_ADD = 60            # added from Supplier intelligence in one go (a search shows up to 50)
MAX_IMPORT_ROWS = 2000
MAX_IMPORT_BYTES = 1_000_000

_EMAIL = re.compile(r"^[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")
_CH = re.compile(r"^(?:[A-Z]{2}\d{6}|\d{8})$")


# ── Cleaning one value ──────────────────────────────────────────────────────────────────────────────────────────────
def one_line(raw: Any, limit: int = MAX_TEXT) -> str:
    return re.sub(r"\s+", " ", str(raw if raw is not None else "")).strip()[:limit]


def clean_notes(raw: Any) -> str:
    text = str(raw if raw is not None else "").replace("\r\n", "\n").strip()
    return text[:MAX_NOTES]


def clean_company_number(raw: Any) -> str:
    """A Companies House number (8 digits, or 2 letters + 6 digits) in its usual form; '' when not one."""
    text = re.sub(r"[\s-]", "", str(raw or "")).upper()
    if not text:
        return ""
    if text.isdigit() and len(text) < 8:
        text = text.zfill(8)
    return text if _CH.match(text) else ""


def clean_email(raw: Any) -> str:
    text = one_line(raw, 254).lower()
    if text.startswith("mailto:"):
        text = text[7:]
    return text if _EMAIL.match(text) and ".." not in text else ""


def clean_phone(raw: Any) -> str:
    """Digits with an optional leading +, spaces kept for reading; '' when it has fewer than 7 or more than 15 digits."""
    text = one_line(raw, 40)
    if text.lower().startswith("tel:"):
        text = text[4:]
    text = re.sub(r"[^\d+ ()-]", "", text).strip()
    digits = re.sub(r"\D", "", text)
    if not 7 <= len(digits) <= 15:
        return ""
    if "+" in text[1:]:
        return ""
    return re.sub(r"\s+", " ", text)


def clean_url(raw: Any, host_must_end: str = "") -> str:
    """An http(s) web address ('example.co.uk' becomes 'https://example.co.uk'); '' when not one."""
    text = one_line(raw, 300)
    if not text:
        return ""
    if not re.match(r"^https?://", text, re.I):
        text = "https://" + text
    m = re.match(r"^https?://([A-Za-z0-9.-]+\.[A-Za-z]{2,})(:\d+)?(/[^\s<>\"']*)?$", text)
    if not m:
        return ""
    host = m.group(1).lower()
    if host_must_end and not (host == host_must_end or host.endswith("." + host_must_end)):
        return ""
    return text


def clean_list(raw: Any) -> list[str]:
    """A list from a list or a ';' / ',' separated string: trimmed, no repeats (case ignored), at most MAX_LIST."""
    if isinstance(raw, str):
        raw = re.split(r"[;,|]", raw)
    out, seen = [], set()
    for item in raw or []:
        text = one_line(item, MAX_ITEM)
        if text and text.lower() not in seen:
            seen.add(text.lower())
            out.append(text)
        if len(out) >= MAX_LIST:
            break
    return out


def clean_status(raw: Any, default: str = "new") -> str:
    text = str(raw or "").strip().lower()
    return text if text in STATUSES else default


def clean_rating(raw: Any) -> Optional[int]:
    """0 or empty = not rated (None); otherwise 1 to 5."""
    try:
        n = int(float(str(raw).strip()))
    except (TypeError, ValueError):
        return None
    return n if 1 <= n <= 5 else None


def name_key(name: str) -> str:
    """How two supplier names are compared for duplicates: case, punctuation and Ltd / Limited / PLC ignored."""
    text = re.sub(r"[^a-z0-9 ]", " ", str(name or "").lower())
    text = re.sub(r"\b(ltd|limited|plc|llp|the|co|company|uk)\b", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def clean_supplier(body: dict, partial: bool = False) -> tuple[dict, list[str]]:
    """The supplier fields from a request body, and the problems found. With partial, only the fields present."""
    out: dict[str, Any] = {}
    problems: list[str] = []
    has = (lambda k: k in body) if partial else (lambda k: True)
    if has("name"):
        out["name"] = one_line(body.get("name"), MAX_NAME)
        if not out["name"]:
            problems.append("Give the supplier a name.")
    if has("company_number"):
        raw = str(body.get("company_number") or "").strip()
        out["company_number"] = clean_company_number(raw)
        if raw and not out["company_number"]:
            problems.append("That is not a Companies House number (8 digits, or 2 letters and 6 digits).")
    if has("website"):
        raw = str(body.get("website") or "").strip()
        out["website"] = clean_url(raw)
        if raw and not out["website"]:
            problems.append("The website address doesn't look right.")
    for key in ("address", "region"):
        if has(key):
            out[key] = one_line(body.get(key), MAX_TEXT)
    for key in ("trades", "tags"):
        if has(key):
            out[key] = clean_list(body.get(key))
    if has("status"):
        out["status"] = clean_status(body.get("status"))
    if has("rating"):
        out["rating"] = clean_rating(body.get("rating"))
    if has("notes"):
        out["notes"] = clean_notes(body.get("notes"))
    if has("profile_ids"):
        ids = []
        for v in body.get("profile_ids") or []:
            try:
                n = int(v)
            except (TypeError, ValueError):
                continue
            if n > 0 and n not in ids:
                ids.append(n)
        out["profile_ids"] = ids[:MAX_LIST]
    return out, problems


def clean_contact(body: dict, partial: bool = False) -> tuple[dict, list[str]]:
    out: dict[str, Any] = {}
    problems: list[str] = []
    has = (lambda k: k in body) if partial else (lambda k: True)
    for key in ("name", "role"):
        if has(key):
            out[key] = one_line(body.get(key), 120)
    if has("email"):
        raw = str(body.get("email") or "").strip()
        out["email"] = clean_email(raw)
        if raw and not out["email"]:
            problems.append("The email address doesn't look right.")
    for key in ("phone", "mobile"):
        if has(key):
            raw = str(body.get(key) or "").strip()
            out[key] = clean_phone(raw)
            if raw and not out[key]:
                problems.append(f"The {'mobile' if key == 'mobile' else 'phone'} number doesn't look right.")
    if has("linkedin"):
        raw = str(body.get("linkedin") or "").strip()
        out["linkedin"] = clean_url(raw, "linkedin.com")
        if raw and not out["linkedin"]:
            problems.append("The LinkedIn link must be a linkedin.com address.")
    if has("whatsapp"):
        out["whatsapp"] = bool(body.get("whatsapp"))
    if has("preferred_channel"):
        ch = str(body.get("preferred_channel") or "").strip().lower()
        out["preferred_channel"] = ch if ch in CHANNELS else ""
    if has("is_primary"):
        out["is_primary"] = bool(body.get("is_primary"))
    if has("do_not_contact"):
        out["do_not_contact"] = bool(body.get("do_not_contact"))
    if has("source"):
        src = str(body.get("source") or "").strip().lower()
        out["source"] = src if src in SOURCES else "manual"
    if has("notes"):
        out["notes"] = one_line(body.get("notes"), MAX_TEXT)
    if not partial and not any(out.get(k) for k in ("name", "email", "phone", "mobile", "linkedin")):
        problems.append("Give the contact a name, an email, a phone number or a LinkedIn link.")
    return out, problems


# ── CSV import and export ───────────────────────────────────────────────────────────────────────────────────────────
# The column headings a CSV may use for each field (lower case, spaces and underscores ignored).
_HEADINGS = {
    "name": ("name", "supplier", "suppliername", "company", "companyname", "organisation", "organization", "business"),
    "company_number": ("companynumber", "companieshouse", "companieshousenumber", "crn", "registrationnumber", "companyno"),
    "website": ("website", "web", "url", "site"),
    "address": ("address", "fulladdress"),
    "region": ("region", "area", "county", "location"),
    "trades": ("trades", "trade", "services", "categories", "category", "skills"),
    "status": ("status",),
    "rating": ("rating", "score", "stars"),
    "notes": ("notes", "note", "comments"),
    "tags": ("tags", "labels"),
    "contact_name": ("contactname", "contact", "person", "fullname"),
    "contact_role": ("contactrole", "role", "jobtitle", "title", "position"),
    "contact_email": ("contactemail", "email", "emailaddress", "mail"),
    "contact_phone": ("contactphone", "phone", "telephone", "tel", "phonenumber", "landline"),
    "contact_mobile": ("contactmobile", "mobile", "mobilephone", "cell"),
}
_HEADING_OF = {alias: field for field, aliases in _HEADINGS.items() for alias in aliases}
EXPORT_COLUMNS = ("name", "company_number", "status", "rating", "trades", "region", "address", "website", "tags",
                  "companies", "notes", "contact_name", "contact_role", "contact_email", "contact_phone",
                  "contact_mobile", "do_not_contact")


def _heading(text: str) -> str:
    return _HEADING_OF.get(re.sub(r"[\s_\-./]", "", str(text or "").lower().lstrip("\ufeff")), "")


def parse_csv(text: str) -> tuple[list[dict], list[str]]:
    """Rows of a supplier CSV as {"line", "supplier", "contact", "problems"}, and problems with the file itself.

    The first row is the headings. Unknown columns are ignored; a row needs a supplier name."""
    if not isinstance(text, str) or not text.strip():
        return [], ["The file is empty."]
    if len(text.encode("utf-8")) > MAX_IMPORT_BYTES:
        return [], ["The file is bigger than 1 MB. Split it into smaller files."]
    try:
        dialect = csv.Sniffer().sniff(text[:4096], delimiters=",;\t")
    except csv.Error:
        dialect = csv.excel
    reader = csv.reader(io.StringIO(text), dialect)
    try:
        head = next(reader)
    except StopIteration:
        return [], ["The file is empty."]
    fields = [_heading(h) for h in head]
    if "name" not in fields:
        return [], ["No supplier name column. Name the first row's columns, for example: name, email, phone, trades."]
    rows: list[dict] = []
    for line_no, cells in enumerate(reader, start=2):
        if not any(str(c).strip() for c in cells):
            continue
        if len(rows) >= MAX_IMPORT_ROWS:
            return rows, [f"Only the first {MAX_IMPORT_ROWS} rows are read. Split the file to add more."]
        raw = {}
        for field, cell in zip(fields, cells):
            if field and str(cell).strip() and field not in raw:
                raw[field] = cell
        supplier, problems = clean_supplier({k: raw.get(k) for k in
                                             ("name", "company_number", "website", "address", "region", "trades",
                                              "status", "rating", "notes", "tags")})
        contact = None
        if any(raw.get(k) for k in ("contact_name", "contact_role", "contact_email", "contact_phone", "contact_mobile")):
            contact, cproblems = clean_contact({"name": raw.get("contact_name"), "role": raw.get("contact_role"),
                                                "email": raw.get("contact_email"), "phone": raw.get("contact_phone"),
                                                "mobile": raw.get("contact_mobile"), "source": "import"})
            problems += cproblems
        rows.append({"line": line_no, "supplier": supplier, "contact": contact, "problems": problems})
    if not rows:
        return [], ["The file has headings but no suppliers."]
    return rows, []


def _cell(value: Any) -> str:
    """A CSV cell that a spreadsheet will not run as a formula."""
    text = "; ".join(value) if isinstance(value, list) else ("" if value is None else str(value))
    return "'" + text if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text


def to_csv(suppliers: list[dict]) -> str:
    """One row per contact (a supplier with no contacts gets one row), headings first."""
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(EXPORT_COLUMNS)
    for s in suppliers:
        base = [s.get("name"), s.get("company_number"), s.get("status"), s.get("rating") or "", s.get("trades") or [],
                s.get("region"), s.get("address"), s.get("website"), s.get("tags") or [],
                [p.get("name") for p in s.get("profiles") or []], s.get("notes")]
        contacts = s.get("contacts") or [{}]
        for c in contacts:
            row = base + [c.get("name"), c.get("role"), c.get("email"), c.get("phone"), c.get("mobile"),
                          "yes" if c.get("do_not_contact") else ""]
            w.writerow([_cell(v) for v in row])
    return buf.getvalue()


# ── Database ────────────────────────────────────────────────────────────────────────────────────────────────────────
def ensure_schema(cur: Any) -> None:
    from tender_app.db import schema_cursor
    cur = schema_cursor(cur)
    cur.execute(
        """CREATE TABLE IF NOT EXISTS team_suppliers (
               id SERIAL PRIMARY KEY,
               team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
               supplier_id INTEGER,
               name VARCHAR(160) NOT NULL,
               name_key VARCHAR(160) NOT NULL DEFAULT '',
               company_number VARCHAR(8) NOT NULL DEFAULT '',
               website TEXT NOT NULL DEFAULT '',
               address TEXT NOT NULL DEFAULT '',
               region TEXT NOT NULL DEFAULT '',
               trades TEXT NOT NULL DEFAULT '[]',
               tags TEXT NOT NULL DEFAULT '[]',
               status VARCHAR(12) NOT NULL DEFAULT 'new',
               rating SMALLINT,
               notes TEXT NOT NULL DEFAULT '',
               source VARCHAR(10) NOT NULL DEFAULT 'manual',
               created_by TEXT NOT NULL,
               updated_by TEXT NOT NULL DEFAULT '',
               created_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'),
               updated_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'))"""
    )
    cur.execute("CREATE INDEX IF NOT EXISTS team_suppliers_team ON team_suppliers (team_id, name_key)")
    ensure_suggest_cache(cur)   # suggested suppliers kept for a day (see _award_matches)
    cur.execute(
        """CREATE TABLE IF NOT EXISTS team_supplier_profiles (
               team_supplier_id INTEGER NOT NULL REFERENCES team_suppliers(id) ON DELETE CASCADE,
               profile_id INTEGER NOT NULL,
               PRIMARY KEY (team_supplier_id, profile_id))"""
    )
    cur.execute(
        """CREATE TABLE IF NOT EXISTS team_supplier_contacts (
               id SERIAL PRIMARY KEY,
               team_supplier_id INTEGER NOT NULL REFERENCES team_suppliers(id) ON DELETE CASCADE,
               name VARCHAR(120) NOT NULL DEFAULT '',
               role VARCHAR(120) NOT NULL DEFAULT '',
               email VARCHAR(254) NOT NULL DEFAULT '',
               phone VARCHAR(40) NOT NULL DEFAULT '',
               mobile VARCHAR(40) NOT NULL DEFAULT '',
               whatsapp BOOLEAN NOT NULL DEFAULT FALSE,
               linkedin TEXT NOT NULL DEFAULT '',
               preferred_channel VARCHAR(10) NOT NULL DEFAULT '',
               is_primary BOOLEAN NOT NULL DEFAULT FALSE,
               do_not_contact BOOLEAN NOT NULL DEFAULT FALSE,
               opted_out_at TIMESTAMP,
               source VARCHAR(10) NOT NULL DEFAULT 'manual',
               notes VARCHAR(300) NOT NULL DEFAULT '',
               created_by TEXT NOT NULL DEFAULT '',
               created_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'))"""
    )
    cur.execute("CREATE INDEX IF NOT EXISTS team_supplier_contacts_sup ON team_supplier_contacts (team_supplier_id)")
    ensure_contact_schema(cur)


_SUP_COLS = ("id", "supplier_id", "name", "company_number", "website", "address", "region", "trades", "tags", "status",
             "rating", "notes", "source", "created_by", "updated_by", "created_at", "updated_at")
_CON_COLS = ("id", "team_supplier_id", "name", "role", "email", "phone", "mobile", "whatsapp", "linkedin",
             "preferred_channel", "is_primary", "do_not_contact", "opted_out_at", "source", "notes", "created_by",
             "created_at")


def _iso(v):
    return v.isoformat() if hasattr(v, "isoformat") else v


def _sup_row(row) -> dict:
    d = dict(zip(_SUP_COLS, row))
    for k in ("trades", "tags"):
        try:
            d[k] = json.loads(d[k] or "[]")
        except ValueError:
            d[k] = []
    for k in ("created_at", "updated_at"):
        d[k] = _iso(d[k])
    return d


def _con_row(row) -> dict:
    d = dict(zip(_CON_COLS, row))
    for k in ("created_at", "opted_out_at"):
        d[k] = _iso(d[k])
    return d


def team_profiles(cur: Any, team_id: int) -> list[dict]:
    """The company profiles of everyone in the team (what a supplier can be linked to)."""
    cur.execute(
        """SELECT p.id, p.name, p.username FROM company_profiles p
           JOIN team_members m ON m.username = p.username WHERE m.team_id = %s ORDER BY p.name, p.id""",
        (team_id,),
    )
    return [{"id": r[0], "name": r[1] or "Unnamed company", "owner": r[2]} for r in cur.fetchall()]


def my_profiles(cur: Any, username: str) -> list[dict]:
    """The viewer's own company profiles, as the company picker on the search page lists them (default first). The
    Suppliers screens offer only these: listing every teammate's companies (22 Dec) showed names the user never sees
    elsewhere, and the same company twice when two members each have a profile for it."""
    cur.execute(
        "SELECT id, name, username FROM company_profiles WHERE username = %s ORDER BY is_default DESC NULLS LAST, name, id",
        (username,),
    )
    return [{"id": r[0], "name": r[1] or "Unnamed company", "owner": r[2]} for r in cur.fetchall()]


def find_duplicate(cur: Any, team_id: int, name: str, company_number: str = "", not_id: int = 0) -> Optional[dict]:
    """A supplier already in the team list with the same Companies House number, or the same name."""
    if company_number:
        cur.execute("SELECT id, name FROM team_suppliers WHERE team_id = %s AND company_number = %s AND id <> %s LIMIT 1",
                    (team_id, company_number, not_id))
        row = cur.fetchone()
        if row:
            return {"id": row[0], "name": row[1], "why": "company number"}
    key = name_key(name)
    if key:
        cur.execute("SELECT id, name FROM team_suppliers WHERE team_id = %s AND name_key = %s AND id <> %s LIMIT 1",
                    (team_id, key, not_id))
        row = cur.fetchone()
        if row:
            return {"id": row[0], "name": row[1], "why": "name"}
    return None


def count(cur: Any, team_id: int) -> int:
    cur.execute("SELECT COUNT(*) FROM team_suppliers WHERE team_id = %s", (team_id,))
    return int(cur.fetchone()[0])


def insert_supplier(cur: Any, team_id: int, username: str, s: dict, source: str = "manual",
                    supplier_id: Optional[int] = None) -> int:
    cur.execute(
        """INSERT INTO team_suppliers (team_id, supplier_id, name, name_key, company_number, website, address, region,
                                       trades, tags, status, rating, notes, source, created_by, updated_by)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
        (team_id, supplier_id, s["name"], name_key(s["name"]), s.get("company_number") or "", s.get("website") or "",
         s.get("address") or "", s.get("region") or "", json.dumps(s.get("trades") or []), json.dumps(s.get("tags") or []),
         s.get("status") or "new", s.get("rating"), s.get("notes") or "", source if source in SOURCES else "manual",
         username, username),
    )
    return cur.fetchone()[0]


def update_supplier(cur: Any, sid: int, username: str, s: dict) -> None:
    sets, vals = [], []
    for key in ("name", "company_number", "website", "address", "region", "status", "rating", "notes"):
        if key in s:
            sets.append(f"{key} = %s")
            vals.append(s[key])
    if "name" in s:
        sets.append("name_key = %s")
        vals.append(name_key(s["name"]))
    for key in ("trades", "tags"):
        if key in s:
            sets.append(f"{key} = %s")
            vals.append(json.dumps(s[key]))
    sets += ["updated_by = %s", "updated_at = (NOW() AT TIME ZONE 'utc')"]
    vals += [username, sid]
    cur.execute(f"UPDATE team_suppliers SET {', '.join(sets)} WHERE id = %s", vals)


def set_profiles(cur: Any, sid: int, profile_ids: list[int]) -> None:
    cur.execute("DELETE FROM team_supplier_profiles WHERE team_supplier_id = %s", (sid,))
    for pid in profile_ids:
        cur.execute("INSERT INTO team_supplier_profiles (team_supplier_id, profile_id) VALUES (%s, %s) ON CONFLICT DO NOTHING",
                    (sid, pid))


def owned(cur: Any, team_id: int, sid: int) -> bool:
    cur.execute("SELECT 1 FROM team_suppliers WHERE id = %s AND team_id = %s", (sid, team_id))
    return cur.fetchone() is not None


def contact_owned(cur: Any, team_id: int, sid: int, cid: int) -> bool:
    cur.execute(
        """SELECT 1 FROM team_supplier_contacts c JOIN team_suppliers s ON s.id = c.team_supplier_id
           WHERE c.id = %s AND c.team_supplier_id = %s AND s.team_id = %s""",
        (cid, sid, team_id),
    )
    return cur.fetchone() is not None


def contact_count(cur: Any, sid: int) -> int:
    cur.execute("SELECT COUNT(*) FROM team_supplier_contacts WHERE team_supplier_id = %s", (sid,))
    return int(cur.fetchone()[0])


def same_contact(cur: Any, sid: int, c: dict) -> Optional[int]:
    """A contact of this supplier with the same email (or, without one, the same name and phone)."""
    if c.get("email"):
        cur.execute("SELECT id FROM team_supplier_contacts WHERE team_supplier_id = %s AND email = %s LIMIT 1", (sid, c["email"]))
    else:
        cur.execute(
            """SELECT id FROM team_supplier_contacts WHERE team_supplier_id = %s AND email = '' AND LOWER(name) = LOWER(%s)
               AND phone = %s AND mobile = %s LIMIT 1""",
            (sid, c.get("name") or "", c.get("phone") or "", c.get("mobile") or ""),
        )
    row = cur.fetchone()
    return row[0] if row else None


def insert_contact(cur: Any, sid: int, username: str, c: dict) -> int:
    if c.get("is_primary"):
        cur.execute("UPDATE team_supplier_contacts SET is_primary = FALSE WHERE team_supplier_id = %s", (sid,))
    elif contact_count(cur, sid) == 0:
        c = dict(c, is_primary=True)   # the first contact is the main one
    cur.execute(
        """INSERT INTO team_supplier_contacts (team_supplier_id, name, role, email, phone, mobile, whatsapp, linkedin,
                                               preferred_channel, is_primary, do_not_contact, opted_out_at, source, notes,
                                               created_by)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,CASE WHEN %s THEN (NOW() AT TIME ZONE 'utc') END,%s,%s,%s) RETURNING id""",
        (sid, c.get("name") or "", c.get("role") or "", c.get("email") or "", c.get("phone") or "", c.get("mobile") or "",
         bool(c.get("whatsapp")), c.get("linkedin") or "", c.get("preferred_channel") or "", bool(c.get("is_primary")),
         bool(c.get("do_not_contact")), bool(c.get("do_not_contact")), c.get("source") or "manual", c.get("notes") or "",
         username),
    )
    return cur.fetchone()[0]


def update_contact(cur: Any, sid: int, cid: int, c: dict) -> None:
    if c.get("is_primary"):
        cur.execute("UPDATE team_supplier_contacts SET is_primary = FALSE WHERE team_supplier_id = %s AND id <> %s", (sid, cid))
    sets, vals = [], []
    for key in ("name", "role", "email", "phone", "mobile", "whatsapp", "linkedin", "preferred_channel", "is_primary",
                "notes"):
        if key in c:
            sets.append(f"{key} = %s")
            vals.append(c[key])
    if "do_not_contact" in c:
        # the date someone asked not to be contacted is kept from the first time it was ticked
        sets.append("do_not_contact = %s")
        vals.append(c["do_not_contact"])
        sets.append("opted_out_at = CASE WHEN %s THEN COALESCE(opted_out_at, (NOW() AT TIME ZONE 'utc')) END")
        vals.append(c["do_not_contact"])
    if not sets:
        return
    vals.append(cid)
    cur.execute(f"UPDATE team_supplier_contacts SET {', '.join(sets)} WHERE id = %s", vals)
    cur.execute("UPDATE team_suppliers SET updated_at = (NOW() AT TIME ZONE 'utc') WHERE id = %s", (sid,))


def _profiles_of(cur: Any, ids: list[int]) -> dict[int, list[dict]]:
    if not ids:
        return {}
    cur.execute(
        """SELECT sp.team_supplier_id, p.id, p.name FROM team_supplier_profiles sp
           JOIN company_profiles p ON p.id = sp.profile_id WHERE sp.team_supplier_id = ANY(%s) ORDER BY p.name""",
        (ids,),
    )
    out: dict[int, list[dict]] = {}
    for sid, pid, pname in cur.fetchall():
        out.setdefault(sid, []).append({"id": pid, "name": pname or "Unnamed company"})
    return out


def _contacts_of(cur: Any, ids: list[int]) -> dict[int, list[dict]]:
    if not ids:
        return {}
    cur.execute(f"SELECT {', '.join(_CON_COLS)} FROM team_supplier_contacts WHERE team_supplier_id = ANY(%s) "
                "ORDER BY is_primary DESC, LOWER(name), id", (ids,))
    out: dict[int, list[dict]] = {}
    for row in cur.fetchall():
        c = _con_row(row)
        out.setdefault(c["team_supplier_id"], []).append(c)
    return out


def list_suppliers(cur: Any, team_id: int, with_contacts: bool = True) -> list[dict]:
    cur.execute(f"SELECT {', '.join(_SUP_COLS)} FROM team_suppliers WHERE team_id = %s ORDER BY LOWER(name), id LIMIT %s",
                (team_id, MAX_SUPPLIERS))
    sups = [_sup_row(r) for r in cur.fetchall()]
    ids = [s["id"] for s in sups]
    profs = _profiles_of(cur, ids)
    cons = _contacts_of(cur, ids) if with_contacts else {}
    summ = contact_summary(cur, team_id, ids)
    for s in sups:
        s["profiles"] = profs.get(s["id"], [])
        s["contacts"] = cons.get(s["id"], [])
        s["last_contact"] = (summ.get(s["id"]) or {}).get("last_contact")
        s["follow_ups"] = (summ.get(s["id"]) or {}).get("follow_ups")
    docs = _doc_summaries(cur, ids)
    rates = _rating_summaries(cur, ids)
    for s in sups:
        s["docs"] = docs.get(s["id"])
        s["ratings"] = rates.get(s["id"])
    return sups


def _doc_summaries(cur: Any, ids: list[int]) -> dict:
    """Whether each supplier's documents are current (team_supplier_docs.summaries); {} when that table is not there."""
    from datetime import datetime as _dt
    from tender_app import team_supplier_docs as sd
    if not ids:
        return {}
    cur.execute("SELECT to_regclass('team_supplier_docs') IS NOT NULL")
    if not cur.fetchone()[0]:
        return {}
    return sd.summaries(cur, ids, _dt.utcnow().date())


def _rating_summaries(cur: Any, ids: list[int]) -> dict:
    """The average job rating of each supplier (team_supplier_extras.rating_summaries); {} before that table exists."""
    from tender_app import team_supplier_extras as sx
    return sx.rating_summaries(cur, ids)


def get_supplier(cur: Any, team_id: int, sid: int) -> Optional[dict]:
    cur.execute(f"SELECT {', '.join(_SUP_COLS)} FROM team_suppliers WHERE id = %s AND team_id = %s", (sid, team_id))
    row = cur.fetchone()
    if not row:
        return None
    s = _sup_row(row)
    s["profiles"] = _profiles_of(cur, [sid]).get(sid, [])
    s["contacts"] = _contacts_of(cur, [sid]).get(sid, [])
    summ = contact_summary(cur, team_id, [sid]).get(sid) or {}
    s["last_contact"] = summ.get("last_contact")
    s["follow_ups"] = summ.get("follow_ups")
    s["docs"] = _doc_summaries(cur, [sid]).get(sid)
    s["ratings"] = _rating_summaries(cur, [sid]).get(sid)
    return s


def from_intel(cur: Any, supplier_id: int) -> Optional[tuple[dict, list[dict]]]:
    """A supplier from Supplier intelligence as (supplier fields, contacts): the details on record plus what the
    website lookup found (if it was run). None when there is no such supplier."""
    cur.execute("SELECT name, company_number, address, email, phone, website, region FROM suppliers WHERE id = %s",
                (supplier_id,))
    row = cur.fetchone()
    if not row:
        return None
    name, cnum, address, email, phone, website, region = row
    sup, _ = clean_supplier({"name": name, "company_number": cnum, "address": address, "website": website,
                             "region": region})
    if not sup.get("company_number"):
        sup["company_number"] = ""
    contacts: list[dict] = []
    emails = [clean_email(email)] if clean_email(email) else []
    phones = [clean_phone(phone)] if clean_phone(phone) else []
    found_site = ""
    cur.execute("SELECT to_regclass('public.supplier_contact_enrichment')")
    if cur.fetchone()[0]:
        cur.execute("SELECT website, emails, phones FROM supplier_contact_enrichment WHERE supplier_id = %s", (supplier_id,))
        enr = cur.fetchone()
        if enr:
            found_site = clean_url(enr[0])
            for raw, bucket, fn in ((enr[1], emails, clean_email), (enr[2], phones, clean_phone)):
                try:
                    vals = json.loads(raw or "[]")
                except ValueError:
                    vals = []
                for v in vals if isinstance(vals, list) else []:
                    v = fn(v.get("value") if isinstance(v, dict) else v)
                    if v and v not in bucket:
                        bucket.append(v)
    if not sup.get("website") and found_site:
        sup["website"] = found_site
    try:
        from tender_app.supplier_contacts import ROLE_LOCALPARTS as _role_boxes
    except Exception:
        _role_boxes = ("info", "enquiries", "hello", "contact", "office", "sales", "admin")
    for i, e in enumerate(emails[:3]):
        # info@ / enquiries@ is the general inbox; anything else is probably a person's own address, so no role is guessed
        general = e.partition("@")[0].split("+")[0] in _role_boxes
        contacts.append({"name": "", "role": "General enquiries" if general else "", "email": e,
                         "phone": phones[i] if i < len(phones) else "", "source": "intel" if i == 0 and e == clean_email(email) else "website"})
    for p in phones[len(contacts):3]:
        contacts.append({"name": "", "role": "Office", "email": "", "phone": p, "source": "intel" if p == clean_phone(phone) else "website"})
    return sup, contacts


# ── Suggested suppliers for a company (21 Dec 2026) ─────────────────────────────────────────────────────────────────
# "Which suppliers do the kind of work this company bids for?" The company profile's own words (what it says it does,
# its sectors) are matched against the titles and CPV descriptions of public contract awards, and the suppliers who won
# those awards are suggested. A supplier ranks higher when many of its awards match two or more of the words and when
# those awards are a large share of all its work, so a specialist comes before a large firm that does a bit of
# everything. Each suggestion says which words matched and shows one of its award titles.

# Words that say little about the work in a company description, on top of growth_studio.STOPWORDS.
SUGGEST_STOPWORDS = frozenset("""
based founded headquartered staff around including include includes typical approx approximately turnover key
personnel manager managers management managing managed director directors registered approved accredited
certified award awarded winning year years over across within directly employ employed employees core mission
enterprise grade designed help helps helping deliver delivering delivers specialist specialists specialising
specializing specialise leading local national region regional throughout range wide new high best small medium
large micro private limited company companies business businesses firm offer offering offers people member members
including various typically client trusted established family owned independent full fully number end via
enable enables enabling ensure ensures ensuring transform transforms actionable raw powerful organisation
organisations organization organizations solution solutions provider providers
""".split())

# NUTS1 codes and the region names the award data uses, for a "near you" hint.
UK_REGIONS = {
    "UKC": "North East", "UKD": "North West", "UKE": "Yorkshire and The Humber", "UKF": "East Midlands",
    "UKG": "West Midlands", "UKH": "East of England", "UKI": "London", "UKJ": "South East", "UKK": "South West",
    "UKL": "Wales", "UKM": "Scotland", "UKN": "Northern Ireland",
}
MAX_SUGGEST_WORDS = 6
SUGGEST_LIMIT = 12
_PLACES: Optional[frozenset] = None


def _place_words() -> frozenset:
    """One-word UK and Irish place names (counties, towns, regions): where a company is says nothing about its work."""
    global _PLACES
    if _PLACES is None:
        words = {"uk", "britain", "british", "england", "english", "scotland", "scottish", "wales", "welsh", "ireland",
                 "irish", "northern", "southern", "eastern", "western", "midlands", "london"}
        try:
            from tender_app import place_suggest as ps
            names = list(ps._COUNTY_TOWNS) + [p["name"] for p in ps.PLACES]
            for county, towns in ps._COUNTY_TOWNS.items():
                names += towns.split(",")
        except Exception:
            names = []
        for n in names + list(UK_REGIONS.values()):
            for w in re.findall(r"[a-z]+", str(n).lower()):
                if len(w) >= 4:
                    words.add(w)
        _PLACES = frozenset(words)
    return _PLACES


def profile_meta(raw: Any) -> dict:
    if isinstance(raw, dict):
        return raw
    try:
        val = json.loads(raw or "{}")
    except (TypeError, ValueError):
        return {}
    return val if isinstance(val, dict) else {}


def suggest_words(profile_text: str, meta: Optional[dict] = None, limit: int = MAX_SUGGEST_WORDS) -> list[str]:
    """The words that best say what a company does, most telling first, as whole words ("windows", not "window").
    Sectors and services the company listed count three times as much as its free description; its own name,
    address, place names and words such as "based" or "staff" never count."""
    from collections import Counter
    from tender_app.growth_studio import STOPWORDS, stem
    meta = meta or {}
    word_re = re.compile(r"[a-z][a-z0-9]+")
    skip = {stem(w) for w in STOPWORDS | SUGGEST_STOPWORDS} | set(STOPWORDS) | set(SUGGEST_STOPWORDS)
    places = _place_words()
    own_text = " ".join(str(meta.get(k) or "") for k in (
        "addr1", "addr2", "address", "city", "county", "postcode", "country", "cov_city", "cov_region",
        "contact_name", "contact_name_2", "website", "email", "email_2"))
    own = {stem(w) for w in word_re.findall(own_text.lower())}
    # The company's own name is taken out of its description first; a word of the name still counts when the
    # description uses it at least twice more ("Windows Etc Ltd ... replacement windows ... window programmes").
    org = str(meta.get("org_name") or "").strip()
    text = str(profile_text or "")
    listed = " ".join(", ".join(map(str, v)) if isinstance(v, list) else str(v or "")
                      for v in (meta.get(k) for k in ("sectors", "services", "keywords", "trades", "products", "specialisms")))
    if org:
        text = re.sub(re.escape(org), " ", text, flags=re.IGNORECASE)
        rest = Counter(stem(w) for w in word_re.findall(text.lower()))
        rest.update({stem(w): 2 for w in word_re.findall(listed.lower())})   # a sector the company listed always counts
        own |= {stem(w) for w in word_re.findall(org.lower()) if rest[stem(w)] < 2}
    counts: Counter = Counter()
    forms: dict[str, Counter] = {}

    def add(text: str, weight: int) -> None:
        for w in word_re.findall(text.lower()):
            s = stem(w)
            if len(w) < 4 or w in skip or s in skip or s in own or w in places or s in places or any(c.isdigit() for c in w):
                continue
            counts[s] += weight
            forms.setdefault(s, Counter())[w] += 1

    for k in ("sectors", "services", "keywords", "trades", "products", "specialisms"):
        v = meta.get(k)
        add(", ".join(map(str, v)) if isinstance(v, list) else str(v or ""), 3)
    add(text, 1)
    return [forms[s].most_common(1)[0][0] for s, _ in counts.most_common(limit)]


def clean_words(raw: Any, limit: int = MAX_SUGGEST_WORDS) -> list[str]:
    """Words a person typed to change the suggestions: letters, digits, spaces, & and -, 3 to 30 long, no repeats."""
    items = raw if isinstance(raw, list) else re.split(r"[,;|]+", str(raw or ""))
    out: list[str] = []
    for item in items:
        w = re.sub(r"[^a-z0-9 &-]", "", str(item).lower())
        w = re.sub(r"\s+", " ", w).strip()[:30]
        if len(w) >= 3 and w not in out:
            out.append(w)
        if len(out) >= limit:
            break
    return out


def word_pattern(word: str) -> str:
    """The LIKE pattern for a word: its stem, so "windows" also finds "window"; a phrase is matched as typed."""
    from tender_app.growth_studio import stem
    word = word.lower().strip()
    return "%" + (word if " " in word else stem(word)) + "%"


def word_regex(word: str) -> str:
    """The same, from the start of a word only, so "erect" does not match "direct" (PostgreSQL's \\m)."""
    return "\\m" + re.escape(word_pattern(word).strip("%"))


def profile_region(meta: Optional[dict]) -> str:
    """The UK region a company is in, as the award data names it, or ""."""
    meta = meta or {}
    nuts = str(meta.get("nuts") or "").upper()[:3]
    if nuts in UK_REGIONS:
        return UK_REGIONS[nuts]
    text = " ".join(str(meta.get(k) or "") for k in ("cov_region", "region", "county", "address")).lower()
    for name in UK_REGIONS.values():
        if name.lower() in text:
            return name
    return ""


def same_region(region: str, supplier_region: Optional[str]) -> bool:
    if not region or not supplier_region:
        return False
    sr = supplier_region.lower()
    code = next((c for c, n in UK_REGIONS.items() if n == region), "")
    return region.lower() in sr or bool(code and sr.startswith(code.lower()))


def suggestion_score(r: dict) -> float:
    """Awards that match two or more of the words, scaled by how much of the supplier's work they are."""
    total = max(int(r.get("total_awards") or 0), int(r.get("awards") or 0), 1)
    focus = min(1.0, (r.get("awards") or 0) / total)
    return (r.get("strong") or 0) * (0.25 + focus) + 0.1 * len(r.get("matched") or [])


def rank_suggestions(rows: list[dict], region: str = "") -> list[dict]:
    """Best score first; nearby breaks ties, then more awards."""
    for r in rows:
        r["near"] = same_region(region, r.get("region"))
        r["score"] = round(suggestion_score(r), 3)
    return sorted(rows, key=lambda r: (-(r["score"] + (0.5 if r["near"] else 0)), -(r.get("awards") or 0), r.get("name") or ""))


def _house_number(raw: Any) -> str:
    """A Companies House number from the award data; Contracts Finder's own ids ("CF265401") are not one."""
    num = clean_company_number(raw)
    return "" if num.startswith("CF") else num


_SUGGEST_CACHE: dict = {}
_SUGGEST_TTL = 600.0

def plausible_sme(flag: Any, total_value: Any, total_awards: Any) -> bool:
    """The source's SME flag, unless the firm has far too much public work for a small or medium business: the same test
    Supplier intelligence applies (live test 23 Dec: Experian, Boxxe with 526 contracts and Dun & Bradstreet showed "SME")."""
    if (str(flag or "")).upper() != "SME":
        return False
    try:
        from tender_app.blueprints.suppliers_bp import _implausible_sme
    except Exception:   # the same limits, if the blueprint cannot be loaded here
        return not (float(total_value or 0) > 50_000_000 or int(total_awards or 0) >= 150)
    return not _implausible_sme(total_value, total_awards)


# The award scan below reads every award: 2.5 s on a warm local database, 8.6 s on live (live test 23 Dec), because the
# 10-minute memory cache lived in one worker, so most visits paid for it. A trigram index was tried and was slower (most
# words match tens of thousands of awards). Instead each answer is also kept in the database for a day, for every worker
# and across restarts; an answer older than six hours is served at once and rebuilt in the background, and the companies
# of every team are warmed after start (start_suggestion_warmup). Awards arrive daily, so a day-old answer is fine.
SUGGEST_KEEP_S = 24 * 3600
SUGGEST_REFRESH_S = 6 * 3600
SUGGEST_ROWS = 300
_refreshing: set = set()
_refresh_lock = threading.Lock()


def ensure_suggest_cache(cur: Any) -> None:
    cur.execute("""CREATE TABLE IF NOT EXISTS supplier_suggest_cache (
                       words_key VARCHAR(400) PRIMARY KEY,
                       rows_json TEXT NOT NULL,
                       built_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)""")


def _words_key(words: list[str]) -> str:
    return "|".join(words)[:400]


def _cache_read(cur: Any, key: str) -> Optional[tuple[list[dict], float]]:
    """(rows, age in seconds) kept for these words, or None. Never breaks the caller's transaction."""
    try:
        cur.execute("SAVEPOINT suggest_cache")
        cur.execute("SELECT rows_json, EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - built_at)) FROM supplier_suggest_cache "
                    "WHERE words_key = %s", (key,))
        row = cur.fetchone()
        cur.execute("RELEASE SAVEPOINT suggest_cache")
    except Exception:
        cur.execute("ROLLBACK TO SAVEPOINT suggest_cache")
        return None
    if not row:
        return None
    try:
        rows = json.loads(row[0])
    except (TypeError, ValueError):
        return None
    return (rows, float(row[1] or 0)) if isinstance(rows, list) else None


def _cache_write(cur: Any, key: str, rows: list[dict]) -> None:
    """Keep the answer (the caller commits). A missing table is made once; any failure only costs the cache."""
    for attempt in (1, 2):
        try:
            cur.execute("SAVEPOINT suggest_cache")
            if attempt == 2:
                ensure_suggest_cache(cur)
            cur.execute("""INSERT INTO supplier_suggest_cache (words_key, rows_json, built_at) VALUES (%s, %s, CURRENT_TIMESTAMP)
                           ON CONFLICT (words_key) DO UPDATE SET rows_json = EXCLUDED.rows_json, built_at = CURRENT_TIMESTAMP""",
                        (key, json.dumps(rows)))
            cur.execute("RELEASE SAVEPOINT suggest_cache")
            return
        except Exception:
            cur.execute("ROLLBACK TO SAVEPOINT suggest_cache")


def _remember(key: str, rows: list[dict]) -> None:
    if len(_SUGGEST_CACHE) > 200:
        _SUGGEST_CACHE.clear()
    _SUGGEST_CACHE[key] = (time.time(), [dict(r) for r in rows])


def _refresh_in_background(words: list[str]) -> None:
    """Rebuild one stale answer on its own connection; at most one rebuild per set of words at a time."""
    key = _words_key(words)
    with _refresh_lock:
        if key in _refreshing:
            return
        _refreshing.add(key)

    def run() -> None:
        try:
            from tender_app.db import get_db_connection
            conn = get_db_connection()
            try:
                cur = conn.cursor()
                rows = _award_matches_query(cur, words)
                _cache_write(cur, key, rows)
                conn.commit()
                _remember(key, rows)
            finally:
                conn.close()
        except Exception as ex:   # the stale answer stays in use
            print(f"[suggest] background refresh failed for {key!r}: {ex}")
        finally:
            with _refresh_lock:
                _refreshing.discard(key)

    threading.Thread(target=run, daemon=True, name="SuggestRefresh").start()


def _award_matches(cur: Any, words: list[str], limit: int = SUGGEST_ROWS, background: bool = True) -> list[dict]:
    """Suppliers whose award titles or CPV descriptions hold any of the words: which words, how many awards, and how
    many of those match two or more words. From memory (10 minutes), else the database (a day), else the scan.
    background=False rebuilds a stale answer now instead of on another thread (the warm-up, which runs on its own)."""
    key = _words_key(words)
    hit = _SUGGEST_CACHE.get(key)
    if hit and time.time() - hit[0] < _SUGGEST_TTL:
        return [dict(r) for r in hit[1][:limit]]
    stored = _cache_read(cur, key)
    if stored and stored[1] < SUGGEST_KEEP_S and not (not background and stored[1] > SUGGEST_REFRESH_S):
        rows = stored[0]
        if stored[1] > SUGGEST_REFRESH_S:
            _refresh_in_background(words)
    else:
        rows = _award_matches_query(cur, words)
        _cache_write(cur, key, rows)
    _remember(key, rows)
    return [dict(r) for r in rows[:limit]]


def _award_matches_query(cur: Any, words: list[str]) -> list[dict]:
    """The scan itself: every award's title and CPV description against the words, best first (SUGGEST_ROWS rows)."""
    # The LIKE finds candidates quickly; the regular expression then checks each word starts a word. An award counts
    # as strong when it matches two of the words, one of them among the company's top two (with a single word: any).
    pats = [word_pattern(w) for w in words]
    regs = [word_regex(w) for w in words]
    need = min(2, len(words))
    core = regs[:2]
    flags = ", ".join("bool_or(txt ~ %s)" for _ in regs)
    each = " + ".join("(txt ~ %s)::int" for _ in regs)
    cur.execute(
        f"""WITH a AS (
                SELECT supplier_id, lower(coalesce(tender_title, '') || ' ' || coalesce(cpv_description, '')) AS txt,
                       tender_title, date_signed
                  FROM contract_awards WHERE supplier_id IS NOT NULL),
            h AS (
                SELECT supplier_id, count(*) AS n, count(*) FILTER (WHERE txt ~ ANY(%s) AND {each} >= %s) AS strong,
                       max(tender_title) AS example, max(date_signed) AS latest, {flags}
                  FROM a WHERE txt LIKE ANY(%s) AND txt ~ ANY(%s) GROUP BY supplier_id
                 ORDER BY 3 DESC, 2 DESC LIMIT 3000)
            SELECT s.id, s.name, s.company_number, s.region, s.email, s.phone, s.website, s.sme_status,
                   coalesce(st.total_awards, 0), coalesce(st.total_value, 0), h.*
              FROM h JOIN suppliers s ON s.id = h.supplier_id
              LEFT JOIN supplier_stats st ON st.supplier_id = s.id
             WHERE coalesce(st.listable, true) AND NOT coalesce(st.group_large, false)""",
        [core] + regs + [need] + regs + [pats, regs],
    )
    rows = []
    for r in cur.fetchall():
        sid, name, cnum, region, email, phone, website, sme, total, total_value = r[:10]
        n, strong, example, latest = r[11], r[12], r[13], r[14]
        matched = [w for w, f in zip(words, r[15:]) if f]
        rows.append({"supplier_id": sid, "name": name, "company_number": _house_number(cnum), "region": region or "",
                     "email": clean_email(email), "phone": clean_phone(phone), "website": clean_url(website),
                     "sme": plausible_sme(sme, total_value, total), "awards": int(n or 0), "strong": int(strong or 0),
                     "total_awards": int(total or 0), "example": one_line(example, 160), "latest": (latest or "")[:10],
                     "matched": matched})
    rows.sort(key=lambda x: -suggestion_score(x))
    return rows[:SUGGEST_ROWS]


def warm_suggestions_once(get_connection: Any, max_profiles: int = 200, pause_s: float = 1.0) -> int:
    """Build (or rebuild when older than six hours) the suggestions of every company profile of a team member, one at a
    time, so the first person to open the Suppliers tab is answered from the cache. Returns how many word sets it checked."""
    conn = get_connection()
    done: set = set()
    try:
        cur = conn.cursor()
        cur.execute("""SELECT p.profile_text, p.meta_json FROM company_profiles p
                        WHERE p.username IN (SELECT username FROM team_members) ORDER BY p.id LIMIT %s""", (max_profiles,))
        profiles = cur.fetchall()
        for text, meta_raw in profiles:
            words = suggest_words(text or "", profile_meta(meta_raw))
            key = _words_key(words)
            if not words or key in done:
                continue
            done.add(key)
            _SUGGEST_CACHE.pop(key, None)   # look at the database's copy, not this worker's memory
            _award_matches(cur, words, background=False)
            conn.commit()
            time.sleep(pause_s)
    finally:
        conn.close()
    return len(done)


def start_suggestion_warmup(get_connection: Any, first_delay_s: float = 240.0, every_s: float = 4 * 3600) -> None:
    """warm_suggestions_once now (after the start-up rush) and every few hours, on a background thread."""
    def loop() -> None:
        time.sleep(first_delay_s)
        while True:
            try:
                n = warm_suggestions_once(get_connection)
                print(f"[suggest] warmed suggestions for {n} sets of words")
            except Exception as ex:
                print(f"[suggest] warm-up failed: {ex}")
            time.sleep(every_s)

    threading.Thread(target=loop, daemon=True, name="SuggestWarm").start()


def suggest_for_profile(cur: Any, team_id: int, profile_id: int, words: Optional[list[str]] = None,
                        limit: int = SUGGEST_LIMIT) -> dict:
    """Suggested suppliers for one of the team's company profiles. Leaves out suppliers already in the team list and
    the company itself."""
    cur.execute("SELECT name, profile_text, meta_json FROM company_profiles WHERE id = %s", (profile_id,))
    row = cur.fetchone()
    if not row:
        return {"words": [], "profile_words": [], "suggestions": [], "region": ""}
    pname, text, meta_raw = row
    meta = profile_meta(meta_raw)
    auto = suggest_words(text or "", meta)
    use = words if words else auto
    region = profile_region(meta)
    out = {"profile": {"id": profile_id, "name": pname}, "words": use, "profile_words": auto, "region": region,
           "suggestions": []}
    if not use:
        return out
    cur.execute("SELECT supplier_id, company_number, name_key FROM team_suppliers WHERE team_id = %s", (team_id,))
    have_ids, have_nums, have_keys = set(), set(), set()
    for sid, cnum, key in cur.fetchall():
        if sid:
            have_ids.add(sid)
        if cnum:
            have_nums.add(cnum)
        if key:
            have_keys.add(key)
    own_num = clean_company_number(meta.get("reg_number") or meta.get("company_number") or "")
    own_key = name_key(meta.get("org_name") or pname or "")
    seen: set = set()
    picked = []
    for r in rank_suggestions(_award_matches(cur, use), region):
        key = name_key(r["name"])
        num = clean_company_number(r["company_number"])
        if r["supplier_id"] in have_ids or (num and num in have_nums) or key in have_keys:
            continue
        if (own_num and num == own_num) or (own_key and key == own_key) or key in seen:
            continue
        seen.add(key)
        for k in ("score", "total_awards", "strong"):
            r.pop(k, None)
        picked.append(r)
        if len(picked) >= limit:
            break
    out["suggestions"] = picked
    return out


TRADE_SEARCH_LIMIT = 25


def trade_words(q: str) -> list[str]:
    """The words of a typed search that can describe a trade ("data analytics" -> data, analytics). Filler words such as
    "services" or "and" are dropped unless nothing else is left; a company number or a single short word gives none."""
    from tender_app.growth_studio import STOPWORDS
    text = str(q or "").strip()
    if not text or re.fullmatch(r"[A-Za-z]{0,2}\d[\d ]*", text):   # 01234567, SC123456: a company number, not a trade
        return []
    words = clean_words(re.split(r"\s+", text))
    useful = [w for w in words if w not in STOPWORDS and w not in SUGGEST_STOPWORDS]
    return useful or words


def trade_search(cur: Any, q: str, limit: int = TRADE_SEARCH_LIMIT) -> list[dict]:
    """Suppliers that won public contracts for the work typed ("scaffolding", "data analytics"), best match first: the
    same matching and ranking as the suggestions, for the "Add from Supplier intelligence" box, whose text says it
    searches by trade (live test 23 Dec: "data analytics" found 1 company by name)."""
    from tender_app.place_query import split_trade_place
    trade, place = split_trade_place(q)
    words = trade_words(trade)
    if not words:
        return []
    out, seen = [], set()
    if place:
        limit = PLACE_SEARCH_LIMIT
    for r in place_matches(cur, words, place) if place else rank_suggestions(_award_matches(cur, words)):
        key = name_key(r["name"])
        if key in seen:
            continue
        seen.add(key)
        out.append({"id": r["supplier_id"], "name": r["name"], "company_number": r["company_number"], "region": r["region"],
                    "email": r["email"], "phone": r["phone"], "total_awards": r["total_awards"] or r["awards"],
                    "matching_awards": r["awards"], "example": r["example"], "matched": r["matched"], "sme": r["sme"]})
        if place:
            out[-1].update(located=r["located"], based=r["based"], here=r["here"])
        if len(out) >= limit:
            break
    return out


PLACE_SEARCH_LIMIT = 40


def place_matches(cur: Any, words: list[str], place: Any) -> list[dict]:
    """suppliers_in_place, kept like the other award scans; the ones whose location is not on record come last, five at most."""
    from tender_app.place_query import suppliers_in_place
    key = ("@" + place.label.lower() + "|" + _words_key(words))[:400]
    hit = _SUGGEST_CACHE.get(key)
    if hit and time.time() - hit[0] < _SUGGEST_TTL:
        rows = hit[1]
    else:
        stored = _cache_read(cur, key)
        if stored and stored[1] < SUGGEST_REFRESH_S:
            rows = stored[0]
        else:
            rows = suppliers_in_place(cur, words, place)
            _cache_write(cur, key, rows)
        _remember(key, rows)
    known = [r for r in rows if r["located"]]
    return [dict(r) for r in known[:PLACE_SEARCH_LIMIT - 5] + [r for r in rows if not r["located"]][:5]]


# ── Phase 2: contacting suppliers (21 Dec 2026) ──────────────────────────────────────────────────────────────────────
# Emails go out from the signed-in person's own mailbox (the SMTP accounts set up in Connections, user_mailer.py); calls,
# WhatsApp and LinkedIn stay links the person uses themself, and a short form logs what happened. Everything lands on the
# supplier's timeline (team_supplier_activity), which the whole team sees. A follow-up date becomes a Team task linked to
# the supplier. A contact marked "do not contact", or a supplier marked Blocked, is never emailed.

ACTIVITY_KINDS = ("email", "call", "whatsapp", "linkedin", "meeting", "note", "quote")   # "quote": from team_rfq (phase 3)
LOG_KINDS = ("email", "call", "whatsapp", "linkedin", "meeting", "note")   # what the log form may record by hand
CALL_OUTCOMES = ("answered", "voicemail", "no_answer", "wrong_number")
OUTCOME_LABEL = {"answered": "Answered", "voicemail": "Left a voicemail", "no_answer": "No answer",
                 "wrong_number": "Wrong number"}
DIRECTIONS = ("out", "in")
MAX_SUBJECT = 200
MAX_BODY = 10000
MAX_LOG_NOTE = 2000
MAX_BULK = 25                 # suppliers in one send
PER_USER_DAILY = 50           # supplier emails per person per 24 hours, on top of the mailbox's own limit
MERGE_FIELDS = ("first_name", "contact_name", "supplier", "company", "my_name", "tender", "deadline")
_FIELD = re.compile(r"\{([a-z_]+)\}")

TEMPLATES = (
    {"id": "intro", "label": "Introduction",
     "subject": "Introduction from {company}",
     "body": "Hello {first_name},\n\nI'm {my_name} at {company}. We bid for public sector contracts, and we're looking for "
             "reliable partners to work with on upcoming tenders.\n\nWould you be open to a short call about the work "
             "{supplier} does and the areas you cover?\n\nKind regards,\n{my_name}\n{company}"},
    {"id": "quote", "label": "Ask for a quote",
     "subject": "Request for a quote: {tender}",
     "body": "Hello {first_name},\n\nWe're preparing a bid for {tender} and would like a price from {supplier} for your "
             "part of the work.\n\nCould you send your quote by {deadline}? Reply to this email and I'll send the scope "
             "and any drawings.\n\nKind regards,\n{my_name}\n{company}"},
    {"id": "reminder", "label": "Reminder",
     "subject": "Reminder: {tender}",
     "body": "Hello {first_name},\n\nJust a reminder about my earlier email on {tender}. If you can, please reply by "
             "{deadline}, even if it's to say you can't price it this time.\n\nKind regards,\n{my_name}\n{company}"},
    {"id": "award", "label": "Good news (chosen)",
     "subject": "Good news: {tender}",
     "body": "Hello {first_name},\n\nThank you for your quote for {tender}. We'd like to go ahead with {supplier}, and "
             "I'll be in touch shortly with next steps.\n\nKind regards,\n{my_name}\n{company}"},
    {"id": "decline", "label": "Polite decline",
     "subject": "Thank you: {tender}",
     "body": "Hello {first_name},\n\nThank you for your quote for {tender}. On this occasion we've gone with another "
             "supplier, but we'd be glad to ask you again for future work.\n\nKind regards,\n{my_name}\n{company}"},
)


def opt_out_line(company: str) -> str:
    """Added under every email to a supplier (UK GDPR / PECR: an easy way to say no). Not editable."""
    who = company or "us"
    return ("\n\n--\nYou're receiving this because your business is on " + (who + "'s" if company else "our") +
            " supplier list. If you'd rather not hear from us, reply with \"unsubscribe\" and we'll take you off it.")


def first_name(name: str) -> str:
    parts = [p for p in re.split(r"\s+", str(name or "").strip()) if p]
    if not parts:
        return ""
    if parts[0].rstrip(".").lower() in ("mr", "mrs", "ms", "miss", "dr", "prof", "sir") and len(parts) > 1:
        return " ".join(parts[:2]) if len(parts) == 2 else parts[0] + " " + parts[-1]
    return parts[0]


def merge_values(supplier: dict, contact: Optional[dict], company: str, my_name: str, tender: str = "",
                 deadline: str = "") -> dict:
    c = contact or {}
    return {"first_name": first_name(c.get("name") or "") or "there", "contact_name": c.get("name") or "",
            "supplier": supplier.get("name") or "", "company": company or "", "my_name": my_name or company or "",
            "tender": tender or "", "deadline": deadline or ""}


def fill(text: str, values: dict) -> tuple[str, list[str]]:
    """The text with {field}s filled in, and the known fields it uses that have no value (unknown {words} are kept)."""
    missing: list[str] = []

    def one(m):
        key = m.group(1)
        if key not in MERGE_FIELDS:
            return m.group(0)
        val = values.get(key) or ""
        if not val and key not in missing:
            missing.append(key)
        return val

    return _FIELD.sub(one, str(text or "")), missing


FIELD_LABEL = {"first_name": "the contact's first name", "contact_name": "the contact's name", "supplier": "the supplier",
               "company": "your company", "my_name": "your name", "tender": "the tender", "deadline": "the reply-by date"}


def clean_email_request(body: dict) -> tuple[dict, list[str]]:
    """{subject, body, account_id, profile_id, tender, deadline, follow_up, recipients:[{supplier_id, contact_id}]}."""
    problems: list[str] = []
    out: dict = {"subject": one_line(body.get("subject"), MAX_SUBJECT),
                 "body": str(body.get("body") or "").replace("\r\n", "\n").strip()[:MAX_BODY],
                 "tender": one_line(body.get("tender"), 200), "deadline": one_line(body.get("deadline"), 60),
                 "follow_up": str(body.get("follow_up") or "").strip()[:10], "recipients": []}
    if not out["subject"]:
        problems.append("Write a subject.")
    if not out["body"]:
        problems.append("Write the message.")
    for key in ("account_id", "profile_id"):
        raw = body.get(key)
        if raw in (None, ""):
            out[key] = None
            continue
        if isinstance(raw, bool) or not str(raw).isdigit() or len(str(raw)) > 9:
            problems.append(f"{key} must be a whole number.")
            out[key] = None
        else:
            out[key] = int(raw)
    seen = set()
    for r in body.get("recipients") if isinstance(body.get("recipients"), list) else []:
        if not isinstance(r, dict):
            continue
        try:
            sid = int(r.get("supplier_id"))
        except (TypeError, ValueError):
            continue
        cid_raw = r.get("contact_id")
        try:
            cid = int(cid_raw) if cid_raw not in (None, "") else None
        except (TypeError, ValueError):
            cid = None
        if sid in seen:
            continue
        seen.add(sid)
        out["recipients"].append({"supplier_id": sid, "contact_id": cid})
    if not out["recipients"]:
        problems.append("Choose who to email.")
    elif len(out["recipients"]) > MAX_BULK:
        problems.append(f"Email up to {MAX_BULK} suppliers at a time.")
    return out, problems


def pick_contact(supplier: dict, contact_id: Optional[int] = None) -> tuple[Optional[dict], str]:
    """The contact to email at a supplier, or (None, why not). A chosen contact is used as chosen; otherwise the main
    contact with an email, then any contact with an email. Do-not-contact people are never picked."""
    if supplier.get("status") == "blocked":
        return None, "the supplier is marked Blocked"
    cs = supplier.get("contacts") or []
    if contact_id is not None:
        c = next((x for x in cs if x.get("id") == contact_id), None)
        if not c:
            return None, "that contact is not at this supplier"
        if c.get("do_not_contact"):
            return None, "the contact asked not to be contacted"
        if not c.get("email"):
            return None, "the contact has no email address"
        return c, ""
    usable = [c for c in cs if c.get("email") and not c.get("do_not_contact")]
    if not usable:
        if any(c.get("email") and c.get("do_not_contact") for c in cs):
            return None, "the contact asked not to be contacted"
        return None, "no contact has an email address"
    usable.sort(key=lambda c: (not c.get("is_primary"),))
    return usable[0], ""


def clean_log(body: dict) -> tuple[dict, list[str]]:
    """A contact logged by hand: {kind, contact_id, direction, outcome, subject, note, follow_up, follow_up_title}."""
    problems: list[str] = []
    kind = str(body.get("kind") or "").strip().lower()
    if kind not in LOG_KINDS:
        problems.append("Choose what kind of contact it was.")
    outcome = str(body.get("outcome") or "").strip().lower()
    if kind == "call":
        if outcome and outcome not in CALL_OUTCOMES:
            problems.append("Choose how the call went.")
    else:
        outcome = ""
    direction = str(body.get("direction") or "out").strip().lower()
    if direction not in DIRECTIONS:
        direction = "out"
    note = str(body.get("note") or "").replace("\r\n", "\n").strip()[:MAX_LOG_NOTE]
    if kind == "note" and not note:
        problems.append("Write the note.")
    cid_raw = body.get("contact_id")
    try:
        cid = int(cid_raw) if cid_raw not in (None, "") else None
    except (TypeError, ValueError):
        cid = None
    return {"kind": kind, "outcome": outcome, "direction": direction, "note": note, "contact_id": cid,
            "subject": one_line(body.get("subject"), MAX_SUBJECT),
            "follow_up": str(body.get("follow_up") or "").strip()[:10],
            "follow_up_title": one_line(body.get("follow_up_title"), 200)}, problems


def follow_up_title(supplier_name: str, given: str = "") -> str:
    return (given or ("Follow up with " + (supplier_name or "the supplier")))[:200]


def ensure_contact_schema(cur: Any) -> None:
    from tender_app.db import schema_cursor
    cur = schema_cursor(cur)
    cur.execute(
        """CREATE TABLE IF NOT EXISTS team_supplier_activity (
               id SERIAL PRIMARY KEY,
               team_supplier_id INTEGER NOT NULL REFERENCES team_suppliers(id) ON DELETE CASCADE,
               contact_id INTEGER,
               kind VARCHAR(10) NOT NULL,
               direction VARCHAR(3) NOT NULL DEFAULT 'out',
               subject VARCHAR(200) NOT NULL DEFAULT '',
               body TEXT NOT NULL DEFAULT '',
               outcome VARCHAR(20) NOT NULL DEFAULT '',
               to_address VARCHAR(254) NOT NULL DEFAULT '',
               status VARCHAR(10) NOT NULL DEFAULT 'done',
               error VARCHAR(300) NOT NULL DEFAULT '',
               ref VARCHAR(250) NOT NULL DEFAULT '',
               mail_account_id INTEGER,
               task_id INTEGER,
               by_user TEXT NOT NULL,
               at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'))"""
    )
    cur.execute("CREATE INDEX IF NOT EXISTS team_supplier_activity_sup ON team_supplier_activity (team_supplier_id, at DESC)")
    cur.execute("CREATE INDEX IF NOT EXISTS team_supplier_activity_user ON team_supplier_activity (by_user, kind, at)")
    cur.execute("ALTER TABLE team_tasks ADD COLUMN IF NOT EXISTS team_supplier_id INTEGER")
    cur.execute("CREATE INDEX IF NOT EXISTS team_tasks_supplier ON team_tasks (team_supplier_id) WHERE team_supplier_id IS NOT NULL")


_ACT_COLS = ("id", "team_supplier_id", "contact_id", "kind", "direction", "subject", "body", "outcome", "to_address",
             "status", "error", "mail_account_id", "task_id", "by_user", "at")


def add_activity(cur: Any, sid: int, username: str, kind: str, **f) -> int:
    cur.execute(
        """INSERT INTO team_supplier_activity (team_supplier_id, contact_id, kind, direction, subject, body, outcome,
                                               to_address, status, error, ref, mail_account_id, task_id, by_user)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
        (sid, f.get("contact_id"), kind, f.get("direction") or "out", (f.get("subject") or "")[:MAX_SUBJECT],
         (f.get("body") or "")[:MAX_BODY], f.get("outcome") or "", (f.get("to_address") or "")[:254],
         f.get("status") or "done", (f.get("error") or "")[:300], (f.get("ref") or "")[:250], f.get("mail_account_id"),
         f.get("task_id"), username),
    )
    return cur.fetchone()[0]


def add_follow_up(cur: Any, team_id: int, sid: int, username: str, title: str, due) -> int:
    cur.execute(
        """INSERT INTO team_tasks (team_id, tender_key, title, assignee, due, created_by, team_supplier_id)
           VALUES (%s, NULL, %s, %s, %s, %s, %s) RETURNING id""",
        (team_id, title[:200], username, due, username, sid),
    )
    return cur.fetchone()[0]


def activity(cur: Any, sid: int, limit: int = 200) -> list[dict]:
    cur.execute(
        f"""SELECT {', '.join('a.' + c for c in _ACT_COLS)}, c.name, c.email
            FROM team_supplier_activity a LEFT JOIN team_supplier_contacts c ON c.id = a.contact_id
            WHERE a.team_supplier_id = %s ORDER BY a.at DESC, a.id DESC LIMIT %s""",
        (sid, limit),
    )
    out = []
    for row in cur.fetchall():
        d = dict(zip(_ACT_COLS, row[: len(_ACT_COLS)]))
        d["at"] = _iso(d["at"])
        d["contact_name"] = row[len(_ACT_COLS)] or row[len(_ACT_COLS) + 1] or ""
        out.append(d)
    return out


def follow_ups(cur: Any, team_id: int, sid: int) -> list[dict]:
    cur.execute(
        """SELECT id, title, assignee, due, done FROM team_tasks WHERE team_id = %s AND team_supplier_id = %s
           ORDER BY done, due NULLS LAST, id LIMIT 50""",
        (team_id, sid),
    )
    return [{"id": r[0], "title": r[1], "assignee": r[2] or "", "due": r[3].isoformat() if r[3] else "", "done": bool(r[4])}
            for r in cur.fetchall()]


def contact_summary(cur: Any, team_id: int, ids: list[int]) -> dict[int, dict]:
    """For the list: when each supplier was last contacted (and how), and its open follow-ups."""
    if not ids:
        return {}
    out: dict[int, dict] = {}
    cur.execute(
        """SELECT DISTINCT ON (team_supplier_id) team_supplier_id, at, kind FROM team_supplier_activity
           WHERE team_supplier_id = ANY(%s) AND status <> 'failed' AND kind <> 'note'
           ORDER BY team_supplier_id, at DESC""",
        (ids,),
    )
    for sid, at, kind in cur.fetchall():
        out.setdefault(sid, {})["last_contact"] = {"at": _iso(at), "kind": kind}
    cur.execute(
        """SELECT team_supplier_id, COUNT(*), MIN(due) FROM team_tasks
           WHERE team_id = %s AND team_supplier_id = ANY(%s) AND NOT done GROUP BY team_supplier_id""",
        (team_id, ids),
    )
    for sid, n, due in cur.fetchall():
        out.setdefault(sid, {})["follow_ups"] = {"open": int(n), "next_due": due.isoformat() if due else ""}
    return out


def sent_last_day(cur: Any, username: str) -> int:
    cur.execute(
        """SELECT COUNT(*) FROM team_supplier_activity WHERE by_user = %s AND kind = 'email' AND status = 'sent'
           AND mail_account_id IS NOT NULL AND at >= (NOW() AT TIME ZONE 'utc') - INTERVAL '24 hours'""",
        (username,),
    )
    return int(cur.fetchone()[0])
