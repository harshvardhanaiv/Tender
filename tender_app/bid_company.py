"""The one company a tender is bid as (M3, 9 Dec).

Every generation call (clarifications and their sign-off, bid draft, fit check, deep-analysis answers) works for one
company profile. It is found by its id when the page sends one, else by its name. It is never replaced by the account's
default company: the clarification sign-off used to fall back to the default profile whenever the name on screen did not
match a profile exactly, which is how a Windows Etc draft could be signed by Solitaire's contact. ``log`` writes one line
per call saying which company fed it, so a draft can be traced afterwards.
"""
from __future__ import annotations

import json
import re

_SUFFIX = re.compile(r"\b(limited|ltd|plc|llp|llc|inc|co|company|group)\b")


def name_key(name: str) -> str:
    """Company names compared without case, punctuation or 'Ltd'/'Limited'-type endings."""
    s = re.sub(r"[^a-z0-9]+", " ", str(name or "").lower())
    s = _SUFFIX.sub(" ", s)
    return re.sub(r"\s+", " ", s).strip()


def resolve(get_db_connection, username: str, profile_id=None, company: str = "") -> dict | None:
    """{"id", "name", "meta"} of the bidding company, or None when neither the id nor the name matches a profile."""
    pid = None
    try:
        pid = int(str(profile_id).strip()) if str(profile_id or "").strip().isdigit() else None
    except (TypeError, ValueError):
        pid = None
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute("SELECT id, name, meta_json FROM company_profiles WHERE username = %s ORDER BY id", (username,))
        rows = cur.fetchall()
        cur.close()
    finally:
        conn.close()

    def pack(r):
        try:
            meta = json.loads(r[2]) if r[2] else {}
        except (TypeError, ValueError):
            meta = {}
        return {"id": r[0], "name": r[1] or "", "meta": meta if isinstance(meta, dict) else {}}

    if pid is not None:
        for r in rows:
            if r[0] == pid:
                return pack(r)
    want = name_key(company)
    if want:
        exact = [r for r in rows if str(r[1] or "").strip().lower() == str(company).strip().lower()]
        if exact:
            return pack(exact[-1])
        close = [r for r in rows if name_key(r[1]) == want]
        if len(close) == 1:
            return pack(close[0])
    return None


def log(kind: str, username: str, profile_id=None, company: str = "", resolved: dict | None = None) -> str:
    line = (f"[company] {kind} user={username} profile_id={profile_id or '-'} name={company or '-'} "
            f"used={(resolved or {}).get('id', '-')}:{(resolved or {}).get('name', '-')}")
    print(line, flush=True)
    return line
