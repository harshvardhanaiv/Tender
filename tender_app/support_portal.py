"""AIV Support Portal (https://support.aivhub.com): Tender's own tenant there.

Three pieces, all on the server, so the API key and the webhook secret never reach a browser:

1. User sync (POST /api/external/users/sync). A user is sent the first time they open Support, not at sign-up, so the
   people who never ask for help are never sent. The first sync of all also names the Tender admin (adminEmail), which
   makes their agent login on the portal and emails it to them; that is done once.
2. Embed token (POST /api/external/embed-token). A short-lived signed token for the signed-in user; the page opens
   <base>/embed?token=... in a panel. The token carries who the user is, so nothing in the address names them.
3. Webhooks (POST /api/webhooks/ticketing on Tender). Signed with HMAC-SHA256 over "<timestamp>.<raw body>"; checked,
   replay-limited by time, de-duplicated by X-Webhook-Id, then shown to the user in Messages.

Settings (.env.production, never in the repository): SUPPORT_API_KEY, SUPPORT_WEBHOOK_SECRET, SUPPORT_ADMIN_EMAIL,
SUPPORT_BASE_URL (default https://support.aivhub.com), SUPPORT_TENANT_SLUG (tender), SUPPORT_TENANT_NAME (Tender),
SUPPORT_TICKET_PREFIX (TEND), SUPPORT_LINK_AIV_AGENTS (off).
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import time
from typing import Any

import requests

TIMEOUT = 15
WEBHOOK_TOLERANCE_SEC = 300     # a signed event older (or newer) than this is refused: a replayed request
TOKEN_SECONDS = 900             # the portal's default; 60..3600 allowed
EXTERNAL_ID_PREFIX = "tender-u-"


def settings() -> dict[str, str]:
    """Read on each call, so a changed .env.production takes effect on the next restart without code changes."""
    env = os.environ.get
    return {
        "base": (env("SUPPORT_BASE_URL") or "https://support.aivhub.com").strip().rstrip("/"),
        "api_key": (env("SUPPORT_API_KEY") or "").strip(),
        "secret": (env("SUPPORT_WEBHOOK_SECRET") or "").strip(),
        "tenant": (env("SUPPORT_TENANT_SLUG") or "tender").strip(),
        "tenant_name": (env("SUPPORT_TENANT_NAME") or "Tender").strip(),
        "prefix": (env("SUPPORT_TICKET_PREFIX") or "TEND").strip(),
        "admin_email": (env("SUPPORT_ADMIN_EMAIL") or "").strip(),
    }


def enabled() -> bool:
    return bool(settings()["api_key"])


# ---------------------------------------------------------------------------
# Database
# ---------------------------------------------------------------------------

def ensure_schema(cur: Any) -> None:
    cur.execute("""CREATE TABLE IF NOT EXISTS support_portal_users (
        username VARCHAR(255) PRIMARY KEY,
        external_id VARCHAR(100) NOT NULL,
        synced_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'))""")
    cur.execute("""CREATE TABLE IF NOT EXISTS support_portal_state (
        key VARCHAR(100) PRIMARY KEY,
        value TEXT,
        updated_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'))""")
    cur.execute("""CREATE TABLE IF NOT EXISTS support_tickets (
        ticket_number VARCHAR(60) PRIMARY KEY,
        username VARCHAR(255),
        subject TEXT NOT NULL DEFAULT '',
        status VARCHAR(40) NOT NULL DEFAULT '',
        agent_name TEXT NOT NULL DEFAULT '',
        updated_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'))""")
    cur.execute("""CREATE TABLE IF NOT EXISTS support_webhook_events (
        event_id VARCHAR(200) PRIMARY KEY,
        event VARCHAR(60) NOT NULL DEFAULT '',
        received_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'))""")


def external_id_for(user_id: Any) -> str:
    return f"{EXTERNAL_ID_PREFIX}{user_id}"


def user_id_from_external(external_id: Any) -> int | None:
    s = str(external_id or "")
    if not s.startswith(EXTERNAL_ID_PREFIX):
        return None
    try:
        return int(s[len(EXTERNAL_ID_PREFIX):])
    except ValueError:
        return None


# ---------------------------------------------------------------------------
# Calls to the portal
# ---------------------------------------------------------------------------

class SupportError(Exception):
    """The portal refused or could not be reached. The message never contains the key."""


def _post(path: str, body: dict) -> dict:
    s = settings()
    if not s["api_key"]:
        raise SupportError("Support is not set up on this server.")
    try:
        r = requests.post(f"{s['base']}{path}", json=body, timeout=TIMEOUT,
                          headers={"X-API-Key": s["api_key"], "Accept": "application/json"})
    except requests.RequestException as e:
        raise SupportError(f"The support portal could not be reached ({type(e).__name__}).") from e
    try:
        data = r.json()
    except ValueError:
        data = {}
    if r.status_code >= 400 or (isinstance(data, dict) and data.get("success") is False):
        detail = (data.get("error") or data.get("message")) if isinstance(data, dict) else ""
        raise SupportError(f"The support portal answered {r.status_code}" + (f": {str(detail)[:200]}" if detail else "."))
    return data if isinstance(data, dict) else {}


def _split_name(name: str) -> tuple[str, str]:
    parts = str(name or "").strip().split(None, 1)
    return (parts[0] if parts else ""), (parts[1] if len(parts) > 1 else "")


def sync_body(user: dict, admin_email: str = "") -> dict:
    """The users/sync request for one Tender user. `user`: email, name, company, external_id."""
    s = settings()
    first, last = _split_name(user.get("name", ""))
    row = {"email": user["email"], "firstName": first, "lastName": last, "user_type": "customer_user",
           "externalId": user["external_id"]}
    if user.get("company"):
        row["companyName"] = user["company"]
    body = {"tenantSlug": s["tenant"], "tenantName": s["tenant_name"], "ticketPrefix": s["prefix"], "users": [row]}
    # the portal leaves AIV's own agents unlinked unless asked; SUPPORT_LINK_AIV_AGENTS=1 asks
    if (os.environ.get("SUPPORT_LINK_AIV_AGENTS") or "").strip().lower() in ("1", "true", "yes"):
        body["linkAivAgents"] = True
    if admin_email:
        body["adminEmail"] = admin_email
    return body


def embed_body(user: dict) -> dict:
    s = settings()
    return {"tenantSlug": s["tenant"], "email": user["email"], "name": user.get("name", ""),
            "company": user.get("company", ""), "externalId": user["external_id"], "expiresInSeconds": TOKEN_SECONDS}


def sync_user_once(conn, user: dict) -> bool:
    """Send this user to the portal unless they were sent before. The first sync of all also names the admin.
    True when a sync call was made now."""
    cur = conn.cursor()
    try:
        ensure_schema(cur)
        cur.execute("SELECT 1 FROM support_portal_users WHERE username = %s", (user["username"],))
        if cur.fetchone():
            conn.commit()
            return False
        admin = settings()["admin_email"]
        cur.execute("SELECT value FROM support_portal_state WHERE key = 'admin_synced'")
        row = cur.fetchone()
        send_admin = admin if admin and not (row and row[0] == admin.lower()) else ""
        conn.commit()
        _post("/api/external/users/sync", sync_body(user, send_admin))
        cur.execute("""INSERT INTO support_portal_users (username, external_id) VALUES (%s, %s)
                       ON CONFLICT (username) DO UPDATE SET external_id = EXCLUDED.external_id,
                       synced_at = NOW() AT TIME ZONE 'utc'""", (user["username"], user["external_id"]))
        if send_admin:
            cur.execute("""INSERT INTO support_portal_state (key, value) VALUES ('admin_synced', %s)
                           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW() AT TIME ZONE 'utc'""",
                        (send_admin.lower(),))
        conn.commit()
        return True
    finally:
        cur.close()


def embed_token(user: dict) -> dict:
    """{"url", "expires_in"} for the user's support panel."""
    data = _post("/api/external/embed-token", embed_body(user))
    token = str(data.get("token") or "")
    if not token:
        raise SupportError("The support portal gave no token.")
    expires = int(data.get("expires_in") or TOKEN_SECONDS)
    return {"url": f"{settings()['base']}/embed?token={requests.utils.quote(token, safe='')}", "expires_in": expires}


# ---------------------------------------------------------------------------
# Webhooks
# ---------------------------------------------------------------------------

def verify_signature(secret: str, timestamp: str, raw_body: bytes, signature: str, now: float | None = None,
                     tolerance: int = WEBHOOK_TOLERANCE_SEC) -> bool:
    """X-Webhook-Signature is "sha256=<hex>" of HMAC-SHA256(secret, "<timestamp>.<raw body>"). A timestamp is required
    and must be within `tolerance` seconds, so a captured request cannot be sent again later."""
    if not secret or not signature or not timestamp:
        return False
    try:
        ts = int(str(timestamp).strip())
    except ValueError:
        return False
    if abs((now if now is not None else time.time()) - ts) > tolerance:
        return False
    sig = str(signature).strip()
    if sig.lower().startswith("sha256="):
        sig = sig[7:]
    expected = hmac.new(secret.encode("utf-8"), f"{ts}.".encode("utf-8") + (raw_body or b""), hashlib.sha256).hexdigest()
    return hmac.compare_digest(sig.lower(), expected)


def sign(secret: str, timestamp: int, raw_body: bytes) -> str:
    """The header value the portal sends (used by the tests)."""
    return "sha256=" + hmac.new(secret.encode("utf-8"), f"{timestamp}.".encode("utf-8") + raw_body, hashlib.sha256).hexdigest()


def _status_words(status: Any) -> str:
    return str(status or "").strip().replace("_", " ").lower()


def _clip(s: Any, n: int) -> str:
    s = " ".join(str(s or "").split())
    return s if len(s) <= n else s[: n - 1].rstrip() + "…"


def event_message(payload: dict) -> dict | None:
    """What the user is told for one event: {title, body, severity, dedupe}, or None for nothing (their own reply)."""
    ev = str(payload.get("event") or "")
    d = payload.get("data") if isinstance(payload.get("data"), dict) else {}
    num = str(d.get("ticket_number") or "").strip() or "your ticket"
    dedupe = f"support:{num}"
    if ev == "ticket.created":
        return {"title": f"Support ticket {num} opened", "body": _clip(d.get("subject"), 300), "severity": "info",
                "dedupe": dedupe}
    if ev == "ticket.assigned":
        agent = d.get("agent") if isinstance(d.get("agent"), dict) else {}
        who = _clip(agent.get("name"), 80) or "A support agent"
        return {"title": f"{num}: {who} is looking at your ticket", "body": "", "severity": "info", "dedupe": dedupe}
    if ev == "message.created":
        is_agent = d.get("is_agent") is True or str(d.get("sender_type") or "").lower() == "agent"
        if not is_agent:
            return None
        who = _clip(d.get("sender_name"), 80) or "Support"
        text = _clip(d.get("body") or d.get("content"), 400)
        names = d.get("attachment_names") or [a.get("name") or a.get("file_name") for a in (d.get("attachments") or [])
                                              if isinstance(a, dict)]
        files = [str(n) for n in names if n]
        if files:
            text = (text + " " if text else "") + f"(Attached: {_clip(', '.join(files), 160)})"
        return {"title": f"Support replied on {num}", "body": f"{who}: {text}" if text else who, "severity": "warn",
                "dedupe": dedupe}
    if ev == "ticket.status_changed":
        st = _status_words(d.get("status"))
        return {"title": f"{num} is now {st or 'updated'}", "body": "", "severity": "info", "dedupe": dedupe}
    if ev == "analysis.completed":
        fix = d.get("suggested_fix") or ""
        cause = d.get("root_cause") or ""
        body = " ".join(x for x in (f"Cause: {_clip(cause, 200)}." if cause else "",
                                    f"Suggested fix: {_clip(fix, 200)}." if fix else "") if x)
        return {"title": f"{num}: the log check has finished", "body": body, "severity": "info", "dedupe": dedupe}
    return None


def find_username(cur: Any, data: dict) -> str:
    """The Tender user an event is about: by the externalId we sent, else by their email."""
    req = data.get("requester") if isinstance(data.get("requester"), dict) else {}
    uid = user_id_from_external(req.get("external_id"))
    if uid is not None:
        cur.execute("SELECT username FROM users WHERE id = %s", (uid,))
        row = cur.fetchone()
        if row:
            return row[0]
    email = str(req.get("email") or "").strip()
    if email:
        cur.execute("SELECT username FROM users WHERE LOWER(username) = LOWER(%s) LIMIT 1", (email,))
        row = cur.fetchone()
        if row:
            return row[0]
    num = str(data.get("ticket_number") or "").strip()
    if num:
        cur.execute("SELECT username FROM support_tickets WHERE ticket_number = %s", (num,))
        row = cur.fetchone()
        if row and row[0]:
            return row[0]
    return ""


def record_event(cur: Any, event_id: str, payload: dict) -> tuple[bool, str, dict | None]:
    """Store one event. Returns (new, username, message): new is False for an event already received (a retry)."""
    ev = str(payload.get("event") or "")[:60]
    if event_id:
        cur.execute("""INSERT INTO support_webhook_events (event_id, event) VALUES (%s, %s)
                       ON CONFLICT (event_id) DO NOTHING""", (event_id[:200], ev))
        if cur.rowcount == 0:
            return False, "", None
    d = payload.get("data") if isinstance(payload.get("data"), dict) else {}
    username = find_username(cur, d)
    num = str(d.get("ticket_number") or "").strip()[:60]
    if num:
        agent = d.get("agent") if isinstance(d.get("agent"), dict) else {}
        cur.execute("""INSERT INTO support_tickets (ticket_number, username, subject, status, agent_name)
                       VALUES (%s, %s, %s, %s, %s)
                       ON CONFLICT (ticket_number) DO UPDATE SET
                         username = COALESCE(NULLIF(EXCLUDED.username, ''), support_tickets.username),
                         subject = COALESCE(NULLIF(EXCLUDED.subject, ''), support_tickets.subject),
                         status = COALESCE(NULLIF(EXCLUDED.status, ''), support_tickets.status),
                         agent_name = COALESCE(NULLIF(EXCLUDED.agent_name, ''), support_tickets.agent_name),
                         updated_at = NOW() AT TIME ZONE 'utc'""",
                    (num, username or None, _clip(d.get("subject"), 300), str(d.get("status") or "")[:40],
                     _clip(agent.get("name"), 120)))
    return True, username, event_message(payload)


def parse_payload(raw_body: bytes) -> dict | None:
    try:
        data = json.loads((raw_body or b"").decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        return None
    return data if isinstance(data, dict) else None
