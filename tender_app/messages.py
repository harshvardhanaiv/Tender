"""Message center: one list of the notifications and alerts a user needs to see.

Two kinds of message:
- stored: written when something happens (a delegate ticks an item on a shared bid plan, a team task is assigned).
  `post()` adds one; a repeat with the same `dedupe` key updates it and makes it unread again.
- live: worked out on each read from data the app already keeps (tracked tenders closing soon, low or expiring
  credits, new tenders matching saved searches, buyer answers, open team tasks, changes on tracked tenders). They
  carry a stable key, so reading or dismissing one is remembered in `message_state`; when the condition goes away,
  so does the message.
"""
from __future__ import annotations

import json
from datetime import date, datetime, timedelta, timezone
from typing import Any, Callable, Iterable

KINDS = ("deadline", "credits", "matches", "clarification", "tender_change", "plan", "task", "system")
SEVERITIES = ("red", "warn", "info")
LOW_CREDITS = 20          # at or below this balance the user is told
EXPIRY_DAYS = 14          # credits expiring within this many days
DEADLINE_DAYS = 7         # tracked tenders closing within this many days
MATCH_DAYS = 7            # new saved-search matches in the last N days
MAX_STORED = 200


def ensure_schema(cur: Any) -> None:
    from tender_app.db import schema_cursor
    cur = schema_cursor(cur)
    cur.execute("""CREATE TABLE IF NOT EXISTS user_messages (
        id SERIAL PRIMARY KEY,
        username VARCHAR(255) NOT NULL,
        kind VARCHAR(30) NOT NULL DEFAULT 'system',
        severity VARCHAR(10) NOT NULL DEFAULT 'info',
        title TEXT NOT NULL,
        body TEXT NOT NULL DEFAULT '',
        action_json TEXT,
        dedupe VARCHAR(255),
        created_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'),
        read_at TIMESTAMP,
        dismissed_at TIMESTAMP)""")
    cur.execute("CREATE UNIQUE INDEX IF NOT EXISTS user_messages_dedupe ON user_messages (username, dedupe)")
    cur.execute("CREATE INDEX IF NOT EXISTS user_messages_user ON user_messages (username, created_at DESC)")
    cur.execute("""CREATE TABLE IF NOT EXISTS message_state (
        username VARCHAR(255) NOT NULL,
        msg_key VARCHAR(300) NOT NULL,
        read_at TIMESTAMP,
        dismissed_at TIMESTAMP,
        PRIMARY KEY (username, msg_key))""")


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _iso(v: Any) -> str:
    if isinstance(v, datetime):
        return v.replace(tzinfo=None).isoformat(timespec="seconds") + "Z"
    if isinstance(v, date):
        return v.isoformat()
    return str(v or "")


def _clip(s: Any, n: int) -> str:
    s = " ".join(str(s or "").split())
    return s if len(s) <= n else s[: n - 1].rstrip() + "…"


def post(cur: Any, username: str, kind: str, title: str, body: str = "", *, severity: str = "info",
         action: dict | None = None, dedupe: str | None = None, append: bool = False) -> None:
    """Add a stored message (or refresh the one with the same dedupe key: new text, unread, on top again).
    append=True keeps the earlier text under the new line (a day of updates from one delegate is one message)."""
    if not username or not title:
        return
    kind = kind if kind in KINDS else "system"
    severity = severity if severity in SEVERITIES else "info"
    args = (username, kind, severity, _clip(title, 200), _clip(body, 1200),
            json.dumps(action) if action else None, (dedupe or None) and str(dedupe)[:255])
    if dedupe:
        cur.execute("""INSERT INTO user_messages (username, kind, severity, title, body, action_json, dedupe)
                       VALUES (%s,%s,%s,%s,%s,%s,%s)
                       ON CONFLICT (username, dedupe) DO UPDATE SET title = EXCLUDED.title, body = """ + (
                           "LEFT(EXCLUDED.body || E'\\n' || user_messages.body, 1200)," if append else "EXCLUDED.body,") + """
                         severity = EXCLUDED.severity, action_json = EXCLUDED.action_json,
                         created_at = NOW() AT TIME ZONE 'utc', read_at = NULL, dismissed_at = NULL""", args)
    else:
        cur.execute("""INSERT INTO user_messages (username, kind, severity, title, body, action_json, dedupe)
                       VALUES (%s,%s,%s,%s,%s,%s,%s)""", args)


def stored(cur: Any, username: str) -> list[dict]:
    cur.execute("""SELECT id, kind, severity, title, body, action_json, created_at, read_at FROM user_messages
                   WHERE username = %s AND dismissed_at IS NULL ORDER BY created_at DESC LIMIT %s""",
                (username, MAX_STORED))
    out = []
    for mid, kind, sev, title, body, action, created, read in cur.fetchall():
        try:
            act = json.loads(action) if action else None
        except ValueError:
            act = None
        out.append({"key": f"m:{mid}", "kind": kind, "severity": sev, "title": title, "body": body,
                    "action": act, "when": _iso(created), "read": read is not None})
    return out


def _days_word(n: int) -> str:
    return "today" if n == 0 else "tomorrow" if n == 1 else f"in {n} days"


def deadline_messages(tracked: Iterable[tuple], parse_date: Callable[[str], Any], today: date) -> list[dict]:
    """tracked: (tender_key, title, deadline text, stage) of watching/bidding tenders."""
    out = []
    for key, title, deadline, stage in tracked:
        d = parse_date(str(deadline or ""))
        if not d:
            continue
        days = (d - today).days
        if days < 0 or days > DEADLINE_DAYS:
            continue
        sev = "red" if days <= 2 else "warn"
        out.append({"key": f"deadline:{key}:{d.isoformat()}", "kind": "deadline", "severity": sev,
                    "title": f"Closes {_days_word(days)}: {_clip(title or 'a tracked tender', 120)}",
                    "body": f"Submission deadline {d.strftime('%d %b %Y')}. Stage: {stage or 'watching'}.",
                    "action": {"type": "tender", "tender_key": key, "label": "Open tender"},
                    "when": _iso(today), "sort": days})
    return out


def credit_messages(balance: int | None, lots: Iterable[tuple], today: date) -> list[dict]:
    """lots: (amount_left, expires_at) with credits left."""
    out = []
    if balance is not None and balance <= LOW_CREDITS:
        out.append({"key": f"credits:low:{'none' if balance <= 0 else 'low'}", "kind": "credits",
                    "severity": "red" if balance <= 0 else "warn",
                    "title": "You have no credits left" if balance <= 0 else f"Only {balance} credits left",
                    "body": "Summaries, analyses and bid drafts use credits. Top up so a bid isn't held up.",
                    "action": {"type": "credits", "label": "Buy credits"}, "when": _iso(today)})
    soon = []
    for amount, expires in lots:
        if not amount or not expires:
            continue
        d = expires.date() if isinstance(expires, datetime) else expires
        if 0 <= (d - today).days <= EXPIRY_DAYS:
            soon.append((d, int(amount)))
    if soon:
        first = min(x[0] for x in soon)
        total = sum(x[1] for x in soon)
        out.append({"key": f"credits:expiry:{first.isoformat()}", "kind": "credits", "severity": "warn",
                    "title": f"{total} credits expire {_days_word((first - today).days)}",
                    "body": f"The first of them expire on {first.strftime('%d %b %Y')}. Use them on a summary or bid before then.",
                    "action": {"type": "credits", "label": "See credits"}, "when": _iso(today)})
    return out


def match_messages(rows: Iterable[tuple], today: date) -> list[dict]:
    """rows: (tender_key, title, alerted_at) of tenders that matched a saved search recently."""
    rows = list(rows)
    if not rows:
        return []
    latest = max(r[2] for r in rows if r[2]) if any(r[2] for r in rows) else None
    names = [_clip(r[1], 70) for r in rows[:3] if r[1]]
    n = len(rows)
    return [{"key": f"matches:{(latest or today).strftime('%Y-%m-%d') if latest else today.isoformat()}:{n}",
             "kind": "matches", "severity": "info",
             "title": f"{n} new tender{'' if n == 1 else 's'} matched your saved searches",
             "body": ("Including: " + "; ".join(names) + ("…" if n > 3 else "")) if names else "",
             "action": {"type": "saved_searches", "label": "See saved searches"}, "when": _iso(latest or today)}]


def clarification_messages(rows: Iterable[tuple]) -> list[dict]:
    """rows: (id, tender_key, question, answered_at, changes_requirement) of buyer answers flagged as changing a
    requirement and not yet acknowledged."""
    out = []
    for cid, key, q, at, changes in rows:
        out.append({"key": f"clar:{cid}", "kind": "clarification", "severity": "warn" if changes else "info",
                    "title": "A buyer answer changes a requirement",
                    "body": _clip(q, 220), "action": {"type": "tender", "tender_key": key, "label": "Open tender"},
                    "when": _iso(at)})
    return out


def task_messages(rows: Iterable[tuple], today: date) -> list[dict]:
    """rows: (id, title, due, created_by, tender_key) of open team tasks assigned to the user."""
    out = []
    for tid, title, due, by, key in rows:
        days = (due - today).days if due else None
        sev = "red" if days is not None and days < 0 else "warn" if days is not None and days <= 2 else "info"
        when = ("overdue" if days < 0 else "due " + _days_word(days)) if days is not None else "no due date"
        out.append({"key": f"task:{tid}", "kind": "task", "severity": sev,
                    "title": f"Team task for you: {_clip(title, 120)}",
                    "body": f"From {by}, {when}.",
                    "action": {"type": "team", "label": "Open team"}, "when": _iso(due or today)})
    return out


def rfq_messages(rows: Iterable[tuple], today: date) -> list[dict]:
    """rows: (id, title, reply-by date, suppliers still to answer, suppliers that quoted) of requests for quote the user
    sent (team_rfq.due_rows). Due today or tomorrow with answers missing; or the date passed and a choice is waiting."""
    out = []
    for rid, title, due, waiting, quoted in rows:
        if not due:
            continue
        days = (due - today).days
        name = _clip(title or "a request for quote", 120)
        if days >= 0:
            if not waiting:
                continue
            out.append({"key": f"rfq:{rid}:due:{due.isoformat()}", "kind": "task", "severity": "red" if days == 0 else "warn",
                        "title": f"Quotes due {_days_word(days)}: {name}",
                        "body": f"{waiting} supplier{'' if waiting == 1 else 's'} {'has' if waiting == 1 else 'have'} not answered yet"
                                f"{f', {quoted} quoted' if quoted else ''}. You can send a reminder from the request.",
                        "action": {"type": "team", "label": "Open Team"}, "when": _iso(today), "sort": days})
        elif quoted:
            out.append({"key": f"rfq:{rid}:choose:{due.isoformat()}", "kind": "task", "severity": "info",
                        "title": f"Choose a quote: {name}",
                        "body": f"The reply-by date has passed and {quoted} supplier{'' if quoted == 1 else 's'} quoted. "
                                "Compare them and choose one, or close the request.",
                        "action": {"type": "team", "label": "Open Team"}, "when": _iso(due)})
        else:
            out.append({"key": f"rfq:{rid}:none:{due.isoformat()}", "kind": "task", "severity": "warn",
                        "title": f"No quotes came in: {name}",
                        "body": "The reply-by date has passed with no price. Move the date later and remind the suppliers, "
                                "ask others, or close the request.",
                        "action": {"type": "team", "label": "Open Team"}, "when": _iso(due)})
    return out


def tender_change_messages(alerts: Iterable[dict], titles: dict) -> list[dict]:
    """Alerts from deep_alerts_for_user: changes the nightly re-crawl found, forms due, requirement changes.
    Kinds already covered (clarification_changes) are left to clarification_messages."""
    out = []
    seen = set()
    for a in alerts:
        if a.get("kind") == "clarification_changes":
            continue
        key = f"deep:{a['id']}" if a.get("id") else f"deepref:{a.get('tender_key')}:{a.get('kind')}:{a.get('ref')}"
        if key in seen:
            continue
        seen.add(key)
        tk = str(a.get("tender_key") or "")
        title = titles.get(tk) or a.get("title") or "A tracked tender"
        out.append({"key": key[:300], "kind": "tender_change", "severity": "red" if a.get("severity") == "red" else "warn",
                    "title": ("Form due: " if a.get("kind") == "form_due" else "Changed: ") + _clip(title, 120),
                    "body": _clip(a.get("message"), 300), "action": {"type": "tender", "tender_key": tk, "label": "Open tender"},
                    "when": "", "deep_id": a.get("id")})
    return out


def apply_state(messages: list[dict], state: dict[str, tuple]) -> list[dict]:
    """Drop dismissed live messages and mark read ones. state: key -> (read_at, dismissed_at)."""
    out = []
    for m in messages:
        if m["key"].startswith("m:"):
            out.append(m)
            continue
        st = state.get(m["key"])
        if st and st[1]:
            continue
        m["read"] = bool(st and st[0])
        out.append(m)
    return out


_RANK = {"red": 0, "warn": 1, "info": 2}


def order(messages: list[dict]) -> list[dict]:
    """Unread first, then the most urgent, then the newest."""
    def k(m):
        return (m.get("read", False), _RANK.get(m.get("severity"), 3), -_ts(m.get("when")))
    return sorted(messages, key=k)


def _ts(v: str) -> float:
    try:
        return datetime.fromisoformat(str(v).rstrip("Z")).timestamp()
    except ValueError:
        return 0.0


def valid_key(key: Any) -> bool:
    k = str(key or "")
    return 0 < len(k) <= 300 and k.split(":", 1)[0] in (
        "m", "deadline", "credits", "matches", "clar", "task", "deep", "deepref", "rfq")
