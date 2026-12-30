"""Team › Suppliers extras (22 Dec 2026): ratings after a job, a supplier's past public contract awards, and replies to
supplier emails matched into the supplier's timeline.

Ratings
    Anyone who can contact suppliers rates a job they did: quality, price, timeliness and communication (1-5 each, at
    least one), "would use again", a short comment, and optionally the quote request the job came from. One rating per
    person per quote request. The card shows the averages; the list and the quote comparison show the overall average.

Past awards
    Public contract awards the supplier won, from contract_awards: by the Supplier intelligence link when the supplier
    came from there, else by Companies House number, else by an exact (case-blind) name match, which the card says is a
    name match so the user can judge it. Read only and free.

Replies
    Supplier emails are sent from the person's own mailbox (Connections > Email), so replies land there. "Check for
    replies" signs in to that same mailbox over IMAP (read only, nothing marked as read) and searches only for messages
    FROM the addresses of supplier contacts this person emailed from TenderFlow in the last REPLY_WINDOW_DAYS. Each one
    found is added to that supplier's timeline once (by its Message-ID), with the quoted text cut off. Nothing else in
    the mailbox is read or kept. The check runs when asked, and at most once every AUTO_GAP_MINUTES when the Suppliers
    tab opens.
"""
from __future__ import annotations

import email
import email.policy
import imaplib
import re
import socket
import ssl
from datetime import date, datetime, timedelta
from email.utils import getaddresses, parsedate_to_datetime
from typing import Any, Callable, Iterable, Optional

# ── ratings ──────────────────────────────────────────────────────────────────────────────────────────────────────
CRITERIA = (("quality", "Quality of work"), ("price", "Price and value"), ("timing", "On time"),
            ("comms", "Communication"))
MAX_COMMENT = 1000
MAX_JOB = 200
MAX_RATINGS = 500        # per supplier


def _one_line(raw: Any, limit: int) -> str:
    return " ".join(str(raw or "").split())[:limit]


def _score(raw: Any) -> Optional[int]:
    if raw in (None, "", 0, "0"):
        return None
    try:
        n = int(raw)
    except (TypeError, ValueError):
        return -1
    return n if 1 <= n <= 5 else -1


def clean_rating(body: dict) -> tuple[dict, list[str]]:
    """(clean rating, problems). At least one score; each score 1-5; would_use yes / no / not said."""
    out: dict[str, Any] = {}
    problems: list[str] = []
    for key, label in CRITERIA:
        v = _score(body.get(key))
        if v == -1:
            problems.append(f"{label} must be a score from 1 to 5.")
            v = None
        out[key] = v
    if not problems and all(out[k] is None for k, _ in CRITERIA):
        problems.append("Give at least one score from 1 to 5.")
    wu = body.get("would_use")
    out["would_use"] = True if wu in (True, "yes", "true", 1, "1") else False if wu in (False, "no", "false", 0, "0") else None
    out["job"] = _one_line(body.get("job"), MAX_JOB)
    out["comment"] = str(body.get("comment") or "").strip()[:MAX_COMMENT]
    rfq = body.get("rfq_id")
    try:
        out["rfq_id"] = int(rfq) if rfq not in (None, "", 0, "0") else None
    except (TypeError, ValueError):
        problems.append("That quote request is not one of yours.")
        out["rfq_id"] = None
    if not out["job"] and out["rfq_id"] is None:
        problems.append("Say which job this was.")
    return out, problems


def overall(r: dict) -> Optional[float]:
    vals = [r.get(k) for k, _ in CRITERIA if r.get(k)]
    return round(sum(vals) / len(vals), 1) if vals else None


def rating_summary(rows: list[dict]) -> dict:
    """Averages per criterion and overall, how many ratings, and how many would use the supplier again."""
    out: dict[str, Any] = {"count": len(rows), "avg": None, "would_use": 0, "would_not": 0}
    for key, _ in CRITERIA:
        vals = [r[key] for r in rows if r.get(key)]
        out[key] = round(sum(vals) / len(vals), 1) if vals else None
    alls = [overall(r) for r in rows]
    alls = [a for a in alls if a is not None]
    out["avg"] = round(sum(alls) / len(alls), 1) if alls else None
    out["would_use"] = sum(1 for r in rows if r.get("would_use") is True)
    out["would_not"] = sum(1 for r in rows if r.get("would_use") is False)
    return out


def ensure_schema(cur: Any) -> None:
    from tender_app.db import schema_cursor
    cur = schema_cursor(cur)
    cur.execute(
        """CREATE TABLE IF NOT EXISTS team_supplier_ratings (
               id SERIAL PRIMARY KEY,
               team_supplier_id INTEGER NOT NULL REFERENCES team_suppliers(id) ON DELETE CASCADE,
               rfq_id INTEGER,
               job VARCHAR(200) NOT NULL DEFAULT '',
               quality SMALLINT, price SMALLINT, timing SMALLINT, comms SMALLINT,
               would_use BOOLEAN,
               comment TEXT NOT NULL DEFAULT '',
               by_user TEXT NOT NULL,
               created_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'),
               updated_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'))"""
    )
    cur.execute("CREATE INDEX IF NOT EXISTS team_supplier_ratings_sup ON team_supplier_ratings (team_supplier_id, created_at DESC)")
    cur.execute("""CREATE UNIQUE INDEX IF NOT EXISTS team_supplier_ratings_one ON team_supplier_ratings (team_supplier_id, rfq_id, by_user)
                   WHERE rfq_id IS NOT NULL""")
    cur.execute(
        """CREATE TABLE IF NOT EXISTS team_supplier_reply_checks (
               username TEXT NOT NULL,
               team_id INTEGER NOT NULL,
               checked_at TIMESTAMP NOT NULL,
               found INTEGER NOT NULL DEFAULT 0,
               error VARCHAR(300) NOT NULL DEFAULT '',
               PRIMARY KEY (username, team_id))"""
    )


_RATE_COLS = ("id", "team_supplier_id", "rfq_id", "job", "quality", "price", "timing", "comms", "would_use", "comment",
              "by_user", "created_at", "updated_at")


def _iso(v: Any) -> Any:
    return v.isoformat() if hasattr(v, "isoformat") else v


def ratings_for(cur: Any, sid: int) -> list[dict]:
    cur.execute(
        f"""SELECT {', '.join('r.' + c for c in _RATE_COLS)}, q.title FROM team_supplier_ratings r
            LEFT JOIN team_rfqs q ON q.id = r.rfq_id WHERE r.team_supplier_id = %s ORDER BY r.created_at DESC, r.id DESC""",
        (sid,),
    )
    out = []
    for row in cur.fetchall():
        d = dict(zip(_RATE_COLS, row[: len(_RATE_COLS)]))
        d["created_at"], d["updated_at"] = _iso(d["created_at"]), _iso(d["updated_at"])
        d["rfq_title"] = row[len(_RATE_COLS)] or ""
        d["overall"] = overall(d)
        out.append(d)
    return out


def get_rating(cur: Any, sid: int, rid: int) -> Optional[dict]:
    return next((r for r in ratings_for(cur, sid) if r["id"] == rid), None)


def rating_summaries(cur: Any, sids: list[int]) -> dict[int, dict]:
    """{team_supplier_id: {avg, count}} for the list and the quote comparison (suppliers with no ratings left out)."""
    if not sids:
        return {}
    cur.execute("SELECT to_regclass('team_supplier_ratings') IS NOT NULL")
    if not cur.fetchone()[0]:
        return {}
    cur.execute("SELECT team_supplier_id, quality, price, timing, comms, would_use FROM team_supplier_ratings WHERE team_supplier_id = ANY(%s)",
                (list(sids),))
    by: dict[int, list[dict]] = {}
    for sid, q, p, t, c, wu in cur.fetchall():
        by.setdefault(sid, []).append({"quality": q, "price": p, "timing": t, "comms": c, "would_use": wu})
    out = {}
    for sid, rows in by.items():
        s = rating_summary(rows)
        out[sid] = {"avg": s["avg"], "count": s["count"], "would_use": s["would_use"], "would_not": s["would_not"]}
    return out


def rateable_jobs(cur: Any, team_id: int, sid: int) -> list[dict]:
    """The team's quote requests this supplier was asked for, the one where its quote was chosen first."""
    cur.execute(
        """SELECT DISTINCT ON (q.id) q.id, q.title, q.status,
                  EXISTS (SELECT 1 FROM team_rfq_quotes x JOIN team_rfq_recipients y ON y.id = x.recipient_id
                          WHERE x.id = q.chosen_quote_id AND y.team_supplier_id = %s) AS chosen, q.created_at
           FROM team_rfqs q JOIN team_rfq_recipients r ON r.rfq_id = q.id
           WHERE q.team_id = %s AND r.team_supplier_id = %s ORDER BY q.id DESC LIMIT 50""",
        (sid, team_id, sid),
    )
    rows = [{"id": r[0], "title": r[1], "status": r[2], "chosen": bool(r[3])} for r in cur.fetchall()]
    rows.sort(key=lambda r: (not r["chosen"], -r["id"]))
    return rows


def rfq_for_supplier(cur: Any, team_id: int, sid: int, rfq_id: int) -> bool:
    cur.execute("""SELECT 1 FROM team_rfqs q JOIN team_rfq_recipients r ON r.rfq_id = q.id
                   WHERE q.id = %s AND q.team_id = %s AND r.team_supplier_id = %s LIMIT 1""", (rfq_id, team_id, sid))
    return cur.fetchone() is not None


def rating_exists(cur: Any, sid: int, rfq_id: Optional[int], username: str, not_id: int = 0) -> bool:
    if rfq_id is None:
        return False
    cur.execute("SELECT 1 FROM team_supplier_ratings WHERE team_supplier_id = %s AND rfq_id = %s AND by_user = %s AND id <> %s",
                (sid, rfq_id, username, not_id))
    return cur.fetchone() is not None


def count_ratings(cur: Any, sid: int) -> int:
    cur.execute("SELECT COUNT(*) FROM team_supplier_ratings WHERE team_supplier_id = %s", (sid,))
    return int(cur.fetchone()[0])


def insert_rating(cur: Any, sid: int, username: str, r: dict) -> int:
    cur.execute(
        """INSERT INTO team_supplier_ratings (team_supplier_id, rfq_id, job, quality, price, timing, comms, would_use, comment, by_user)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
        (sid, r["rfq_id"], r["job"], r["quality"], r["price"], r["timing"], r["comms"], r["would_use"], r["comment"], username),
    )
    return cur.fetchone()[0]


def update_rating(cur: Any, rid: int, r: dict) -> None:
    cur.execute(
        """UPDATE team_supplier_ratings SET rfq_id = %s, job = %s, quality = %s, price = %s, timing = %s, comms = %s,
               would_use = %s, comment = %s, updated_at = (NOW() AT TIME ZONE 'utc') WHERE id = %s""",
        (r["rfq_id"], r["job"], r["quality"], r["price"], r["timing"], r["comms"], r["would_use"], r["comment"], rid),
    )


# ── past awards ──────────────────────────────────────────────────────────────────────────────────────────────────
AWARDS_SHOWN = 10


def _norm_name(name: str) -> str:
    return " ".join(str(name or "").lower().split())


def award_match(s: dict) -> tuple[str, Any]:
    """How a team supplier is matched to the award data: ("intel", supplier id), ("number", company number),
    ("name", lower-case name) or ("", None) when there is nothing safe to match on."""
    if s.get("supplier_id"):
        return "intel", int(s["supplier_id"])
    num = str(s.get("company_number") or "").strip().upper()
    if num and not num.startswith("CF"):
        return "number", num
    name = _norm_name(s.get("name"))
    if len(name) >= 6:
        return "name", name
    return "", None


def _award_date(raw: Any) -> str:
    text = str(raw or "")[:10]
    return text if re.fullmatch(r"\d{4}-\d{2}-\d{2}", text) else ""


def past_awards(cur: Any, s: dict, limit: int = AWARDS_SHOWN) -> dict:
    """{matched_by, count, total_value, buyers, latest, awards: [...]}. Values are summed in GBP only."""
    how, key = award_match(s)
    out: dict[str, Any] = {"matched_by": how, "count": 0, "total_value": 0, "buyers": 0, "latest": "", "awards": []}
    if not how:
        return out
    if how == "intel":
        where, arg = "supplier_id = %s", key
    elif how == "number":
        where, arg = "upper(company_number) = %s", key
    else:   # LIKE with the wildcards escaped is an exact match that can use the trigram index on lower(supplier_name)
        where = "lower(supplier_name) LIKE %s"
        arg = key.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    cur.execute(
        f"""SELECT COUNT(*), COALESCE(SUM(contract_value) FILTER (WHERE COALESCE(currency, 'GBP') = 'GBP'), 0),
                   COUNT(DISTINCT upper(authority_name)), MAX(date_signed)
            FROM contract_awards WHERE {where}""",
        (arg,),
    )
    n, total, buyers, latest = cur.fetchone()
    out.update(count=int(n or 0), total_value=float(total or 0), buyers=int(buyers or 0), latest=_award_date(latest))
    if not n:
        return out
    cur.execute(
        f"""SELECT id, tender_title, authority_name, contract_value, currency, date_signed, cpv_description, notice_url
            FROM contract_awards WHERE {where}
            ORDER BY CASE WHEN date_signed ~ '^[0-9]{{4}}-' THEN date_signed END DESC NULLS LAST, id DESC LIMIT %s""",
        (arg, limit),
    )
    for aid, title, buyer, value, cur_, signed, cpv, url in cur.fetchall():
        link = str(url or "")
        out["awards"].append({"id": aid, "title": _one_line(title, 200) or "Untitled contract", "buyer": _one_line(buyer, 160),
                              "value": float(value) if value is not None else None, "currency": (cur_ or "GBP")[:3],
                              "date": _award_date(signed), "cpv": _one_line(cpv, 120),
                              "url": link if link.startswith(("https://", "http://")) else ""})
    return out


# ── replies matched into the timeline ────────────────────────────────────────────────────────────────────────────
REPLY_WINDOW_DAYS = 60      # supplier emails sent this recently are watched for replies
AUTO_GAP_MINUTES = 10       # an automatic check (tab opened) runs at most this often per person and team
MAX_ADDRESSES = 40          # supplier addresses searched in one check
MAX_PER_ADDRESS = 20        # newest messages read per address
MAX_NEW = 100               # replies added in one check
MAX_REPLY_TEXT = 4000
IMAP_TIMEOUT = 20

IMAP_PRESETS = {"gmail": "imap.gmail.com", "outlook": "outlook.office365.com", "zoho": "imap.zoho.com",
                "onecom": "imap.one.com"}


class ReplyError(Exception):
    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


def imap_host(account: dict) -> str:
    """The IMAP server for an SMTP account: the provider's known one, else the SMTP host with smtp./send. swapped for
    imap. (mail.example.com is usually both)."""
    preset = IMAP_PRESETS.get(str(account.get("provider") or ""))
    if preset:
        return preset
    host = str(account.get("host") or "").strip().lower()
    for prefix in ("smtp.", "send.", "smtpout.", "outgoing."):
        if host.startswith(prefix):
            return "imap." + host[len(prefix):]
    return host


def _default_imap(host: str) -> Any:
    import os
    if os.environ.get("EMAIL_DRY_RUN", "").strip().lower() in ("1", "true", "yes"):
        raise ReplyError("Email dry-run is on (development): no mailbox is read from this run.")
    return imaplib.IMAP4_SSL(host, 993, ssl_context=ssl.create_default_context(), timeout=IMAP_TIMEOUT)


def _explain(exc: Exception) -> str:
    if isinstance(exc, ReplyError):
        return exc.message
    if isinstance(exc, imaplib.IMAP4.error):
        text = str(exc).lower()
        if "auth" in text or "login" in text or "credentials" in text or "password" in text:
            return ("The mailbox refused the sign-in for reading replies. Some providers need IMAP switched on, or an "
                    "app password that allows IMAP.")
        return "The mailbox would not let TenderFlow read replies (IMAP error)."
    if isinstance(exc, (socket.timeout, TimeoutError)):
        return "The mail server did not answer in time."
    if isinstance(exc, (ssl.SSLError, OSError)):
        return "TenderFlow could not reach the mailbox's IMAP server to read replies."
    return "Replies could not be read from the mailbox."


_IMAP_SAFE = re.compile(r"^[A-Za-z0-9._%+\-@]+$")


def imap_date(d: date) -> str:
    return f"{d.day:02d}-{('Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec')[d.month - 1]}-{d.year}"


_QUOTE_START = re.compile(r"^(on .{3,200} wrote:|-{2,}\s*original message\s*-{2,}|from:\s.+|sent from my .+|_{5,})$", re.I)


def reply_text(raw: str, limit: int = MAX_REPLY_TEXT) -> str:
    """The new text of a reply: quoted lines (> ...) and everything from "On ... wrote:" / "Original message" down are
    cut off, blank lines squeezed."""
    out: list[str] = []
    for line in str(raw or "").replace("\r\n", "\n").split("\n"):
        s = line.strip()
        if s.startswith(">"):
            continue
        if _QUOTE_START.match(s) and out:
            break
        out.append(line.rstrip())
    text = re.sub(r"\n{3,}", "\n\n", "\n".join(out)).strip()
    return text[:limit]


def _html_to_text(html: str) -> str:
    html = re.sub(r"(?is)<(script|style).*?</\1>", " ", html)
    html = re.sub(r"(?i)<br\s*/?>|</p>|</div>|</li>", "\n", html)
    text = re.sub(r"<[^>]+>", " ", html)
    import html as _h
    return re.sub(r"[ \t]+", " ", _h.unescape(text))


def parse_message(raw: bytes) -> dict:
    """The parts of one email that are kept: sender address, subject, date, Message-ID, the ids it answers, and the
    new text."""
    msg = email.message_from_bytes(raw, policy=email.policy.default)
    senders = [a.lower() for _, a in getaddresses([str(msg.get("From") or "")]) if a]
    refs = " ".join(str(msg.get(h) or "") for h in ("In-Reply-To", "References"))
    try:
        at = parsedate_to_datetime(str(msg.get("Date"))) if msg.get("Date") else None
        if at is not None and at.tzinfo is not None:
            at = (at - at.utcoffset()).replace(tzinfo=None)
    except (TypeError, ValueError, IndexError):
        at = None
    body = ""
    try:
        part = msg.get_body(preferencelist=("plain", "html"))
        if part is not None:
            body = part.get_content()
            if part.get_content_type() == "text/html":
                body = _html_to_text(body)
    except (KeyError, LookupError, UnicodeError):
        body = ""
    return {"from": senders[0] if senders else "", "subject": _one_line(msg.get("Subject"), 200),
            "message_id": _one_line(msg.get("Message-ID"), 250), "answers": re.findall(r"<[^<>\s]+>", refs),
            "at": at, "text": reply_text(body)}


def fetch_from(account: dict, password: str, addresses: list[str], since: date,
               factory: Optional[Callable[[str], Any]] = None) -> list[dict]:
    """Messages in INBOX from any of the addresses since the date, newest MAX_PER_ADDRESS each. Read only: the box is
    opened with EXAMINE and bodies are read with BODY.PEEK, so nothing is marked as read. Raises ReplyError."""
    factory = factory or _default_imap
    box = None
    try:
        box = factory(imap_host(account))
        box.login(account["login"], password)
        typ, _ = box.select("INBOX", readonly=True)
        if typ != "OK":
            raise ReplyError("The mailbox's inbox could not be opened.")
        found: list[dict] = []
        seen: set[bytes] = set()
        for addr in addresses[:MAX_ADDRESSES]:
            if not _IMAP_SAFE.match(addr):
                continue
            typ, data = box.search(None, "SINCE", imap_date(since), "FROM", '"' + addr + '"')
            if typ != "OK" or not data or not data[0]:
                continue
            ids = [i for i in data[0].split() if i not in seen][-MAX_PER_ADDRESS:]
            for num in ids:
                seen.add(num)
                typ, parts = box.fetch(num, "(BODY.PEEK[])")
                if typ != "OK":
                    continue
                raw = next((p[1] for p in parts or [] if isinstance(p, tuple) and len(p) > 1 and isinstance(p[1], bytes)), None)
                if raw:
                    m = parse_message(raw)
                    if m["from"] == addr:          # IMAP FROM is a substring match; keep exact senders only
                        found.append(m)
        return found
    except ReplyError:
        raise
    except Exception as exc:  # noqa: BLE001 - every failure becomes one plain message, never the password
        raise ReplyError(_explain(exc)) from None
    finally:
        if box is not None:
            try:
                box.logout()
            except Exception:  # noqa: BLE001
                pass


def watched(cur: Any, team_id: int, username: str, today: date) -> list[dict]:
    """What this person sent to this team's suppliers from TenderFlow lately: one row per (mailbox, address) with the
    supplier, contact, the Message-IDs sent there and the first send date. Blocked suppliers and do-not-contact
    contacts are left out."""
    cur.execute(
        """SELECT a.mail_account_id, lower(a.to_address), a.team_supplier_id, a.contact_id, a.ref, a.at
           FROM team_supplier_activity a JOIN team_suppliers s ON s.id = a.team_supplier_id
           LEFT JOIN team_supplier_contacts c ON c.id = a.contact_id
           WHERE s.team_id = %s AND a.by_user = %s AND a.kind = 'email' AND a.direction = 'out' AND a.status = 'sent'
             AND a.mail_account_id IS NOT NULL AND a.to_address <> '' AND s.status <> 'blocked'
             AND NOT COALESCE(c.do_not_contact, FALSE) AND a.at >= %s
           ORDER BY a.at""",
        (team_id, username, today - timedelta(days=REPLY_WINDOW_DAYS)),
    )
    by: dict[tuple, dict] = {}
    for acc, addr, sid, cid, ref, at in cur.fetchall():
        w = by.setdefault((acc, addr), {"account_id": acc, "address": addr, "sid": sid, "contact_id": cid, "refs": {},
                                        "since": at.date() if hasattr(at, "date") else today})
        w["sid"], w["contact_id"] = sid, cid       # the latest send wins when an address moved supplier
        if ref:
            w["refs"][ref] = sid
    return list(by.values())


def match(found: list[dict], w: dict) -> list[dict]:
    """Messages to record for one watched address: from that address, after the first send, each once. A message that
    answers one of our emails goes to the supplier that email went to."""
    out, seen = [], set()
    first = datetime.combine(w["since"], datetime.min.time())
    for m in found:
        if m["from"] != w["address"] or not m["message_id"] or m["message_id"] in seen:
            continue
        if m["at"] is not None and m["at"] < first:
            continue
        seen.add(m["message_id"])
        sid = next((w["refs"][r] for r in m["answers"] if r in w["refs"]), w["sid"])
        out.append({**m, "sid": sid, "contact_id": w["contact_id"], "answers_ours": any(r in w["refs"] for r in m["answers"])})
    return out


def already(cur: Any, sid: int, message_id: str) -> bool:
    cur.execute("SELECT 1 FROM team_supplier_activity WHERE team_supplier_id = %s AND direction = 'in' AND kind = 'email' AND ref = %s LIMIT 1",
                (sid, message_id[:250]))
    return cur.fetchone() is not None


def last_check(cur: Any, username: str, team_id: int) -> Optional[dict]:
    cur.execute("SELECT checked_at, found, error FROM team_supplier_reply_checks WHERE username = %s AND team_id = %s",
                (username, team_id))
    row = cur.fetchone()
    return {"at": _iso(row[0]), "found": row[1], "error": row[2]} if row else None


def too_soon(cur: Any, username: str, team_id: int, now: datetime) -> bool:
    cur.execute("SELECT checked_at FROM team_supplier_reply_checks WHERE username = %s AND team_id = %s", (username, team_id))
    row = cur.fetchone()
    return bool(row and row[0] and now - row[0] < timedelta(minutes=AUTO_GAP_MINUTES))


def note_check(cur: Any, username: str, team_id: int, now: datetime, found: int, error: str = "") -> None:
    cur.execute(
        """INSERT INTO team_supplier_reply_checks (username, team_id, checked_at, found, error) VALUES (%s,%s,%s,%s,%s)
           ON CONFLICT (username, team_id) DO UPDATE SET checked_at = EXCLUDED.checked_at, found = EXCLUDED.found, error = EXCLUDED.error""",
        (username, team_id, now, found, (error or "")[:300]),
    )


def reply_notice_rows(cur: Any, username: str, today: date) -> list[tuple]:
    """Replies found in this person's mailbox in the last 7 days, in a team they are still in."""
    cur.execute(
        """SELECT a.id, s.name, a.subject, a.at FROM team_supplier_activity a JOIN team_suppliers s ON s.id = a.team_supplier_id
           JOIN team_members m ON m.team_id = s.team_id AND m.username = %s
           WHERE a.by_user = %s AND a.kind = 'email' AND a.direction = 'in' AND a.at >= %s ORDER BY a.at DESC LIMIT 20""",
        (username, username, today - timedelta(days=7)),
    )
    return list(cur.fetchall())


def reply_notices(rows: Iterable[tuple]) -> list[dict]:
    out = []
    for aid, sname, subject, at in rows:
        who = _one_line(sname, 120) or "A supplier"
        out.append({"key": f"supreply:{aid}", "kind": "system", "severity": "info", "title": f"{who} replied",
                    "body": (f"“{subject}”. " if subject else "") + "The reply is on their card in Team › Suppliers.",
                    "action": {"type": "team", "label": "Open Team"}, "when": _iso(at), "sort": 0})
    return out


LIMITS = {"criteria": [{"key": k, "label": l} for k, l in CRITERIA], "max_comment": MAX_COMMENT,
          "reply_window_days": REPLY_WINDOW_DAYS, "auto_gap_minutes": AUTO_GAP_MINUTES}
