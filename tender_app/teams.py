"""Team workspaces: one team per user, a shared pipeline (copies of tenders members choose to share), comments and tasks.

Roles: owner (everything, deletes the team), admin (members and anyone's items), member (share, comment, update, tasks),
viewer (read only). A user's own pipeline is never changed by team actions. Pure helpers are at the top; the SQL below
takes a cursor so it can be tested against the dev database.
"""
from __future__ import annotations

import re
from datetime import date, datetime
from typing import Any, Optional

ROLES = ("owner", "admin", "member", "viewer")
ASSIGNABLE_ROLES = ("admin", "member", "viewer")
STAGES = ("watching", "bidding", "submitted", "won", "lost")
MAX_NAME = 80
MAX_COMMENT = 1000
MAX_TASK = 200


def clean_name(raw: Any) -> str:
    return re.sub(r"\s+", " ", str(raw or "")).strip()[:MAX_NAME]


def clean_text(raw: Any, limit: int) -> str:
    return str(raw or "").strip()[:limit]


def clean_role(raw: Any) -> Optional[str]:
    role = str(raw or "").strip().lower()
    return role if role in ASSIGNABLE_ROLES else None


def clean_due(raw: Any) -> Optional[date]:
    """A YYYY-MM-DD string as a date; None when empty or not a real date."""
    text = str(raw or "").strip()
    if not text:
        return None
    try:
        return datetime.strptime(text[:10], "%Y-%m-%d").date()
    except ValueError:
        return None


def can_write(role: Optional[str]) -> bool:
    return role in ("owner", "admin", "member")


def is_admin(role: Optional[str]) -> bool:
    return role in ("owner", "admin")


def ensure_schema(cur: Any) -> None:
    from tender_app.db import schema_cursor
    cur = schema_cursor(cur)
    cur.execute(
        """CREATE TABLE IF NOT EXISTS teams (
               id SERIAL PRIMARY KEY,
               name VARCHAR(80) NOT NULL,
               owner TEXT NOT NULL,
               created_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'))"""
    )
    # username is the primary key: a user belongs to at most one team
    cur.execute(
        """CREATE TABLE IF NOT EXISTS team_members (
               username TEXT PRIMARY KEY,
               team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
               role VARCHAR(10) NOT NULL,
               added_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'))"""
    )
    cur.execute(
        """CREATE TABLE IF NOT EXISTS team_items (
               id SERIAL PRIMARY KEY,
               team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
               tender_key VARCHAR(255) NOT NULL,
               title TEXT NOT NULL DEFAULT '',
               source VARCHAR(100) NOT NULL DEFAULT '',
               contracting_authority TEXT,
               submission_deadline TEXT,
               estimated_value TEXT,
               stage VARCHAR(50) NOT NULL DEFAULT 'watching',
               added_by TEXT NOT NULL,
               assignee TEXT,
               created_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'),
               updated_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'),
               UNIQUE (team_id, tender_key))"""
    )
    cur.execute(
        """CREATE TABLE IF NOT EXISTS team_comments (
               id SERIAL PRIMARY KEY,
               team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
               tender_key VARCHAR(255) NOT NULL,
               username TEXT NOT NULL,
               body TEXT NOT NULL,
               created_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'))"""
    )
    cur.execute(
        """CREATE TABLE IF NOT EXISTS team_tasks (
               id SERIAL PRIMARY KEY,
               team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
               tender_key VARCHAR(255),
               title VARCHAR(200) NOT NULL,
               assignee TEXT,
               due DATE,
               done BOOLEAN NOT NULL DEFAULT FALSE,
               created_by TEXT NOT NULL,
               created_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'))"""
    )
    cur.execute("CREATE INDEX IF NOT EXISTS team_comments_item ON team_comments (team_id, tender_key)")


def membership(cur: Any, username: str) -> Optional[dict]:
    cur.execute(
        "SELECT t.id, t.name, m.role FROM team_members m JOIN teams t ON t.id = m.team_id WHERE m.username = %s",
        (username,),
    )
    row = cur.fetchone()
    return {"id": row[0], "name": row[1], "role": row[2]} if row else None


def members(cur: Any, team_id: int) -> list[dict]:
    cur.execute(
        """SELECT username, role FROM team_members WHERE team_id = %s
           ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'member' THEN 2 ELSE 3 END, username""",
        (team_id,),
    )
    return [{"username": r[0], "role": r[1]} for r in cur.fetchall()]


def items(cur: Any, team_id: int) -> list[dict]:
    cur.execute(
        """SELECT i.tender_key, i.title, i.source, i.contracting_authority, i.submission_deadline, i.estimated_value,
                  i.stage, i.added_by, i.assignee,
                  (SELECT COUNT(*) FROM team_comments c WHERE c.team_id = i.team_id AND c.tender_key = i.tender_key)
           FROM team_items i WHERE i.team_id = %s ORDER BY i.updated_at DESC""",
        (team_id,),
    )
    return [
        {"tender_key": r[0], "title": r[1], "source": r[2], "contracting_authority": r[3] or "",
         "submission_deadline": r[4] or "", "estimated_value": r[5] or "", "stage": r[6], "added_by": r[7],
         "assignee": r[8] or "", "comment_count": int(r[9] or 0)}
        for r in cur.fetchall()
    ]


def tasks(cur: Any, team_id: int) -> list[dict]:
    cur.execute(
        """SELECT id, tender_key, title, assignee, due, done FROM team_tasks WHERE team_id = %s
           ORDER BY done, due NULLS LAST, id""",
        (team_id,),
    )
    return [
        {"id": r[0], "tender_key": r[1] or "", "title": r[2], "assignee": r[3] or "",
         "due": r[4].isoformat() if r[4] else "", "done": bool(r[5])}
        for r in cur.fetchall()
    ]


def is_member(cur: Any, team_id: int, username: str) -> bool:
    cur.execute("SELECT 1 FROM team_members WHERE team_id = %s AND username = %s", (team_id, username))
    return cur.fetchone() is not None


def has_item(cur: Any, team_id: int, tender_key: str) -> bool:
    cur.execute("SELECT 1 FROM team_items WHERE team_id = %s AND tender_key = %s", (team_id, tender_key))
    return cur.fetchone() is not None
