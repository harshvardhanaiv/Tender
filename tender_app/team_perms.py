"""Team roles and permissions (plan of 10 Dec, option A).

A team owner or admin makes roles, ticks what each role may do, moves people between roles and gives or takes away single
permissions for one person ("user-wise"). Switched on with TEAM_ROLES=1; with it off the team works exactly as before
(the fixed owner / admin / member / viewer roles).

What a person may do = their role's permissions + their own "grant" overrides - their own "deny" overrides. The team owner
always has everything. Someone who is not in a team keeps full access to their own work, as before.

Moving to this model changes nobody's access: every team gets Owner, Admin, Member and Viewer roles with today's powers,
and every member is put in the matching role. Today nothing outside the team pages is limited by the team role, so Member
and Viewer keep every AI, intelligence, outreach, billing and export permission; only the team pages differ.

Pure helpers at the top (tested without a database); the SQL below takes a cursor.
"""
from __future__ import annotations

import os
import re
from typing import Any, Iterable, Optional

# ── The permissions ────────────────────────────────────────────────────────────────────────────────────────────────
# (key, group, label, uses credits). Every key here is enforced on the server: either by a team route or by PATH_RULES.
PERMISSIONS: tuple[tuple[str, str, str, bool], ...] = (
    ("pipeline.view", "Team pipeline", "See the team pipeline, comments and tasks", False),
    ("pipeline.share", "Team pipeline", "Share tenders with the team", False),
    ("pipeline.update", "Team pipeline", "Change a tender's stage and owner", False),
    ("pipeline.remove_any", "Team pipeline", "Remove tenders someone else shared", False),
    ("pipeline.comment", "Team pipeline", "Comment on team tenders", False),
    ("tasks.manage", "Team pipeline", "Add, edit and tick off tasks", False),
    ("suppliers.view", "Team suppliers", "See the team's supplier list and contacts", False),
    ("suppliers.edit", "Team suppliers", "Add and edit suppliers and their contacts", False),
    ("suppliers.manage", "Team suppliers", "Delete suppliers, import and export the list", False),
    ("suppliers.contact", "Team suppliers", "Email suppliers and log calls and notes", False),
    ("rfq.send", "Team suppliers", "Ask suppliers for quotes, with the requirement documents", False),
    ("rfq.award", "Team suppliers", "Choose the winning quote", False),
    ("ai.summary", "AI work", "Run tender summaries", True),
    ("ai.fit", "AI work", "Run AI fit scores", True),
    ("ai.analysis", "AI work", "Run analysis and deep analysis", True),
    ("ai.clarifications", "AI work", "Write clarification questions", True),
    ("ai.bid", "AI work", "Generate and rework bid responses", True),
    ("ai.export", "AI work", "Download proposals, packs and AI documents", True),
    ("intel.buyers", "Market intelligence", "Buyer intelligence", False),
    ("intel.suppliers", "Market intelligence", "Supplier intelligence", False),
    ("intel.planning", "Market intelligence", "Planning leads", False),
    ("intel.funding", "Market intelligence", "Funding", False),
    ("intel.growth", "Market intelligence", "Growth Studio", False),
    ("outreach.send", "Outreach", "Send outreach emails", False),
    ("billing.buy", "Billing", "Buy credits and manage the plan", False),
    ("export.csv", "Exports & integrations", "Export pipelines as CSV", False),
    ("integrations.manage", "Exports & integrations", "Set up the calendar feed and webhooks", False),
    ("team.members", "Team admin", "Invite and remove people", False),
    ("team.assign", "Team admin", "Change people's roles and their own permissions", False),
    ("team.roles", "Team admin", "Create and edit roles", False),
    ("team.activity", "Team admin", "See the activity log", False),
)
KEYS: tuple[str, ...] = tuple(p[0] for p in PERMISSIONS)
LABEL = {p[0]: p[2] for p in PERMISSIONS}
GROUPS: tuple[str, ...] = tuple(dict.fromkeys(p[1] for p in PERMISSIONS))
TEAM_PAGE = {"pipeline.view", "pipeline.share", "pipeline.update", "pipeline.remove_any", "pipeline.comment", "tasks.manage"}
TEAM_ADMIN = {"team.members", "team.assign", "team.roles", "team.activity"}
TEAM_SUPPLIERS = {"suppliers.view", "suppliers.edit", "suppliers.manage", "suppliers.contact", "rfq.send", "rfq.award"}
OWN_WORK = set(KEYS) - TEAM_PAGE - TEAM_ADMIN - TEAM_SUPPLIERS   # what a person does in their own account

# Today's four roles, with exactly today's powers (see the module note).
SYSTEM_ROLES: tuple[tuple[str, str, str, frozenset], ...] = (
    ("owner", "Owner", "Everything, including deleting the team. Locked.", frozenset(KEYS)),
    ("admin", "Admin", "Everything except deleting the team.", frozenset(KEYS)),
    ("member", "Member", "Shares tenders, comments, updates stages and adds tasks.",
     frozenset(OWN_WORK | {"pipeline.view", "pipeline.share", "pipeline.update", "pipeline.comment", "tasks.manage",
                           "suppliers.view", "suppliers.edit", "suppliers.contact", "rfq.send"})),
    ("viewer", "Viewer", "Sees the team's work but cannot change it.", frozenset(OWN_WORK | {"pipeline.view", "suppliers.view"})),
)
# Extra starter roles for a team created once roles are on (an existing team keeps its four).
STARTER_ROLES: tuple[tuple[str, str, frozenset], ...] = (
    ("Bid Manager", "Runs bids end to end and manages who does what, but not roles or billing.",
     frozenset((set(KEYS) - {"team.roles", "billing.buy"}))),
    ("Bid Writer", "Writes bids and works on team tenders.",
     frozenset(TEAM_PAGE - {"pipeline.remove_any"} | {"suppliers.view", "suppliers.edit", "suppliers.contact", "rfq.send"}
               | {k for k in OWN_WORK if k.startswith(("ai.", "intel."))})),
    ("Finance", "Credits, plan and exports only.", frozenset({"pipeline.view", "billing.buy", "export.csv", "team.activity"})),
)
# Permissions added after teams already had roles. A team's roles get each one once, from a permission they already
# hold (so a Member gets "edit" because Members can share tenders), and never again: an admin who later takes it away
# keeps it taken away. A team whose roles are made after the permission existed is marked as done straight away.
ADDED_LATER: tuple[tuple[str, str], ...] = (
    ("suppliers.view", "pipeline.view"),
    ("suppliers.edit", "pipeline.share"),
    ("suppliers.manage", "team.members"),
    ("suppliers.contact", "pipeline.share"),
    ("rfq.send", "pipeline.share"),
    ("rfq.award", "team.members"),
)
LEGACY_ORDER = ("owner", "admin", "member", "viewer")

MSG = {
    "pipeline.view": "see the team pipeline",
    "pipeline.share": "share tenders with the team",
    "pipeline.update": "change team tenders",
    "pipeline.remove_any": "remove tenders other people shared",
    "pipeline.comment": "comment on team tenders",
    "tasks.manage": "manage team tasks",
    "suppliers.view": "see the team's suppliers",
    "suppliers.edit": "add or edit team suppliers",
    "suppliers.manage": "delete, import or export team suppliers",
    "suppliers.contact": "email suppliers or log calls and notes",
    "rfq.send": "ask suppliers for quotes",
    "rfq.award": "choose the winning quote",
    "ai.summary": "run summaries",
    "ai.fit": "run AI fit scores",
    "ai.analysis": "run analyses",
    "ai.clarifications": "write clarification questions",
    "ai.bid": "generate bid responses",
    "ai.export": "download proposals and AI documents",
    "intel.buyers": "use Buyer intelligence",
    "intel.suppliers": "use Supplier intelligence",
    "intel.planning": "use Planning leads",
    "intel.funding": "use Funding",
    "intel.growth": "use Growth Studio",
    "outreach.send": "send outreach emails",
    "billing.buy": "buy credits or change the plan",
    "export.csv": "export CSV files",
    "integrations.manage": "change integrations",
    "team.members": "invite or remove people",
    "team.assign": "change people's roles or permissions",
    "team.roles": "create or edit roles",
    "team.activity": "see the activity log",
}


def enabled() -> bool:
    return os.environ.get("TEAM_ROLES", "").strip().lower() in ("1", "true", "yes", "on")


def refusal(perm: str, role_name: str = "") -> str:
    what = MSG.get(perm, "do that")
    return (f"Your team role{' (' + role_name + ')' if role_name else ''} doesn't allow you to {what}. "
            "Ask your team owner or an admin.")


def clean_perms(raw: Any) -> set[str]:
    """Known permission keys only."""
    return {str(p) for p in (raw or []) if str(p) in KEYS}


def clean_role_name(raw: Any) -> str:
    return re.sub(r"\s+", " ", str(raw or "")).strip()[:60]


def effective(role_perms: Iterable[str], grants: Iterable[str] = (), denies: Iterable[str] = (), is_owner: bool = False) -> set[str]:
    """Role + grants - denies; the owner always has everything."""
    if is_owner:
        return set(KEYS)
    return (clean_perms(role_perms) | clean_perms(grants)) - clean_perms(denies)


def legacy_role(perms: Iterable[str], key: Optional[str] = None) -> str:
    """The old fixed role a role behaves like, kept in team_members.role so switching TEAM_ROLES off stays sensible."""
    if key in LEGACY_ORDER:
        return key
    p = set(perms)
    if "team.members" in p:
        return "admin"
    if "pipeline.share" in p or "pipeline.update" in p:
        return "member"
    return "viewer"


def check_grant(actor_perms: set[str], wanted: Iterable[str], actor_is_owner: bool = False) -> Optional[str]:
    """Nobody gives a permission they don't have themselves. Returns the problem, or None."""
    if actor_is_owner:
        return None
    missing = sorted(clean_perms(wanted) - actor_perms)
    if missing:
        return "You can't give permissions you don't have yourself: " + ", ".join(LABEL[m] for m in missing[:4]) + "."
    return None


def summary_line(role_name: str, grants: Iterable[str], denies: Iterable[str]) -> str:
    g, d = len(clean_perms(grants)), len(clean_perms(denies))
    bits = [role_name or "No role"]
    if g:
        bits.append(f"+ {g} extra")
    if d:
        bits.append(f"− {d} removed")
    return " ".join(bits)


# ── Which server routes need which permission ─────────────────────────────────────────────────────────────────────
# (methods, path pattern, permission). The team routes check their own; these are the actions in a person's own account.
_W = ("POST", "PUT", "PATCH", "DELETE")
PATH_RULES: tuple[tuple[tuple[str, ...], re.Pattern, str], ...] = tuple(
    (m, re.compile(p), k) for m, p, k in (
        (("POST",), r"^/api/summary$", "ai.summary"),
        (("POST",), r"^/api/fit-score$", "ai.fit"),
        (("POST",), r"^/api/(analyse|tender-deep-ai|tender-deep-form-answers)$", "ai.analysis"),
        (("POST",), r"^/api/analyses/\d+/clarifications$", "ai.clarifications"),
        (("POST",), r"^/api/(proposal|bid-regenerate-section|enrich-proposal|generate-methodology|extract-gantt)$", "ai.bid"),
        (("POST",), r"^/api/download-(proposal|proposal-pdf|submission-pack|covering-letter|dissection|checklist|clarifications)$", "ai.export"),
        (("GET", "POST"), r"^/api/buyers(/|$)", "intel.buyers"),
        (("GET", "POST"), r"^/api/suppliers(/|$)", "intel.suppliers"),
        (("GET", "POST"), r"^/api/planning(/|$)", "intel.planning"),
        (("GET", "POST"), r"^/api/funding(/|$)", "intel.funding"),
        (("GET", "POST", "PUT", "PATCH", "DELETE"), r"^/api/growth(/|$)", "intel.growth"),
        (("POST",), r"^/api/email/outreach/send$", "outreach.send"),
        (("POST",), r"^/api/billing/(checkout|portal|cancel|confirm)$", "billing.buy"),
        (("GET",), r"^/api/export/", "export.csv"),
        (_W, r"^/api/integrations(/|$)", "integrations.manage"),
    )
)
# Background reads the app makes for everyone (status lights, counts): never refused, or the page shows errors.
PATH_ALWAYS = re.compile(r"^/api/(suppliers/status|funding/tracked)$")


def perm_for(method: str, path: str) -> Optional[str]:
    if PATH_ALWAYS.match(path or ""):
        return None
    m = (method or "GET").upper()
    for methods, rx, key in PATH_RULES:
        if m in methods and rx.match(path or ""):
            return key
    return None


# ── Database ──────────────────────────────────────────────────────────────────────────────────────────────────────
def ensure_schema(cur: Any) -> None:
    from tender_app.db import schema_cursor
    cur = schema_cursor(cur)
    cur.execute(
        """CREATE TABLE IF NOT EXISTS team_roles (
               id SERIAL PRIMARY KEY,
               team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
               name VARCHAR(60) NOT NULL,
               description TEXT NOT NULL DEFAULT '',
               system_key VARCHAR(10),
               is_hidden BOOLEAN NOT NULL DEFAULT FALSE,
               position INTEGER NOT NULL DEFAULT 100,
               created_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'),
               UNIQUE (team_id, name))"""
    )
    cur.execute(
        """CREATE TABLE IF NOT EXISTS team_role_permissions (
               role_id INTEGER NOT NULL REFERENCES team_roles(id) ON DELETE CASCADE,
               permission VARCHAR(40) NOT NULL,
               PRIMARY KEY (role_id, permission))"""
    )
    cur.execute("ALTER TABLE team_members ADD COLUMN IF NOT EXISTS role_id INTEGER REFERENCES team_roles(id) ON DELETE SET NULL")
    cur.execute(
        """CREATE TABLE IF NOT EXISTS team_member_overrides (
               team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
               username TEXT NOT NULL,
               permission VARCHAR(40) NOT NULL,
               effect VARCHAR(5) NOT NULL CHECK (effect IN ('grant', 'deny')),
               set_by TEXT NOT NULL,
               set_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'),
               PRIMARY KEY (team_id, username, permission))"""
    )
    cur.execute(
        """CREATE TABLE IF NOT EXISTS team_invites (
               id SERIAL PRIMARY KEY,
               team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
               email TEXT NOT NULL,
               role_id INTEGER REFERENCES team_roles(id) ON DELETE SET NULL,
               invited_by TEXT NOT NULL,
               created_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'),
               expires_at TIMESTAMP NOT NULL,
               accepted_at TIMESTAMP,
               cancelled_at TIMESTAMP)"""
    )
    cur.execute("CREATE INDEX IF NOT EXISTS team_invites_email ON team_invites (LOWER(email))")
    cur.execute(
        """CREATE TABLE IF NOT EXISTS team_audit_log (
               id SERIAL PRIMARY KEY,
               team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
               actor TEXT NOT NULL,
               action VARCHAR(40) NOT NULL,
               target TEXT NOT NULL DEFAULT '',
               detail TEXT NOT NULL DEFAULT '',
               created_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'))"""
    )
    cur.execute("CREATE INDEX IF NOT EXISTS team_audit_team ON team_audit_log (team_id, id DESC)")
    cur.execute(
        """CREATE TABLE IF NOT EXISTS team_perm_added (
               team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
               permission VARCHAR(40) NOT NULL,
               added_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'),
               PRIMARY KEY (team_id, permission))"""
    )


def add_later_perms(cur: Any, team_id: int, seed: bool = True) -> list[str]:
    """Give a team's roles the permissions added after the team had roles (ADDED_LATER), once per team.

    seed=False only marks them done (the team's roles were just made and already carry them). Returns what was added."""
    cur.execute("SELECT permission FROM team_perm_added WHERE team_id = %s", (team_id,))
    done = {r[0] for r in cur.fetchall()}
    added = []
    for perm, source in ADDED_LATER:
        if perm in done:
            continue
        if seed:
            cur.execute(
                """INSERT INTO team_role_permissions (role_id, permission)
                   SELECT p.role_id, %s FROM team_role_permissions p JOIN team_roles r ON r.id = p.role_id
                   WHERE r.team_id = %s AND p.permission = %s
                   ON CONFLICT DO NOTHING""",
                (perm, team_id, source),
            )
            added.append(perm)
        cur.execute("INSERT INTO team_perm_added (team_id, permission) VALUES (%s, %s) ON CONFLICT DO NOTHING", (team_id, perm))
    return added


def _insert_role(cur, team_id, name, description, perms, system_key=None, position=100) -> int:
    cur.execute(
        """INSERT INTO team_roles (team_id, name, description, system_key, position) VALUES (%s,%s,%s,%s,%s)
           ON CONFLICT (team_id, name) DO UPDATE SET name = EXCLUDED.name RETURNING id""",
        (team_id, name, description, system_key, position),
    )
    rid = cur.fetchone()[0]
    for p in sorted(clean_perms(perms)):
        cur.execute("INSERT INTO team_role_permissions (role_id, permission) VALUES (%s,%s) ON CONFLICT DO NOTHING", (rid, p))
    return rid


def ensure_team_roles(cur: Any, team_id: int, starters: bool = False) -> None:
    """Give a team its roles (once) and put every member without one in the role matching their old role."""
    cur.execute("SELECT system_key, id FROM team_roles WHERE team_id = %s AND system_key IS NOT NULL", (team_id,))
    have = dict(cur.fetchall())
    fresh = not have
    for pos, (key, name, desc, perms) in enumerate(SYSTEM_ROLES):
        if key not in have:
            have[key] = _insert_role(cur, team_id, name, desc, perms, key, pos)
            if starters and key == "admin":
                for i, (sname, sdesc, sperms) in enumerate(STARTER_ROLES):
                    _insert_role(cur, team_id, sname, sdesc, sperms, None, 10 + i)
    add_later_perms(cur, team_id, seed=not fresh)
    for key, rid in have.items():
        cur.execute("UPDATE team_members SET role_id = %s WHERE team_id = %s AND role_id IS NULL AND role = %s", (rid, team_id, key))
    # someone with an unknown old role gets Viewer rather than nothing
    cur.execute("UPDATE team_members SET role_id = %s WHERE team_id = %s AND role_id IS NULL", (have["viewer"], team_id))


def migrate_all(cur: Any) -> int:
    """Every existing team gets its roles. Returns how many teams were set up."""
    cur.execute("SELECT t.id FROM teams t WHERE NOT EXISTS (SELECT 1 FROM team_roles r WHERE r.team_id = t.id)")
    ids = [r[0] for r in cur.fetchall()]
    for tid in ids:
        ensure_team_roles(cur, tid)
    cur.execute("SELECT DISTINCT team_id FROM team_members WHERE role_id IS NULL")
    for (tid,) in cur.fetchall():
        ensure_team_roles(cur, tid)
    # teams that already had roles get the permissions added since (once each)
    cur.execute(
        """SELECT DISTINCT r.team_id FROM team_roles r WHERE NOT EXISTS
               (SELECT 1 FROM team_perm_added a WHERE a.team_id = r.team_id AND a.permission = %s)""",
        (ADDED_LATER[-1][0],),
    )
    for (tid,) in cur.fetchall():
        add_later_perms(cur, tid)
    return len(ids)


def role_perms(cur: Any, role_id: Optional[int]) -> set[str]:
    if not role_id:
        return set()
    cur.execute("SELECT permission FROM team_role_permissions WHERE role_id = %s", (role_id,))
    return clean_perms(r[0] for r in cur.fetchall())


def overrides(cur: Any, team_id: int, username: str) -> tuple[set[str], set[str]]:
    cur.execute("SELECT permission, effect FROM team_member_overrides WHERE team_id = %s AND username = %s", (team_id, username))
    g, d = set(), set()
    for p, e in cur.fetchall():
        (g if e == "grant" else d).add(p)
    return clean_perms(g), clean_perms(d)


def member_access(cur: Any, username: str) -> Optional[dict]:
    """The person's team, role and effective permissions; None when they are not in a team."""
    cur.execute(
        """SELECT m.team_id, t.name, t.owner, m.role, m.role_id, r.name, r.system_key
           FROM team_members m JOIN teams t ON t.id = m.team_id LEFT JOIN team_roles r ON r.id = m.role_id
           WHERE m.username = %s""",
        (username,),
    )
    row = cur.fetchone()
    if not row:
        return None
    team_id, team_name, owner, legacy, role_id, role_name, system_key = row
    if role_id is None:
        ensure_team_roles(cur, team_id)
        return member_access(cur, username)
    is_owner = owner == username or system_key == "owner"
    grants, denies = overrides(cur, team_id, username)
    rp = role_perms(cur, role_id)
    return {"team_id": team_id, "team_name": team_name, "is_owner": is_owner, "role_id": role_id,
            "role_name": role_name or legacy, "system_key": system_key, "legacy_role": legacy,
            "role_perms": rp, "grants": grants, "denies": denies,
            "perms": effective(rp, grants, denies, is_owner)}


def has(cur: Any, username: str, perm: str) -> tuple[bool, str]:
    """(allowed, reason). Not in a team: allowed, as before."""
    a = member_access(cur, username)
    if a is None or perm in a["perms"]:
        return True, ""
    return False, refusal(perm, a["role_name"])


def roles(cur: Any, team_id: int) -> list[dict]:
    cur.execute(
        """SELECT r.id, r.name, r.description, r.system_key, r.is_hidden, r.position,
                  (SELECT COUNT(*) FROM team_members m WHERE m.role_id = r.id)
           FROM team_roles r WHERE r.team_id = %s ORDER BY r.position, r.id""",
        (team_id,),
    )
    out = []
    for rid, name, desc, key, hidden, pos, n in cur.fetchall():
        perms = role_perms(cur, rid) if key != "owner" else set(KEYS)
        out.append({"id": rid, "name": name, "description": desc or "", "system_key": key, "locked": key == "owner",
                    "hidden": bool(hidden), "people": int(n or 0), "permissions": sorted(perms)})
    return out


def holders_of(cur: Any, team_id: int, perm: str) -> list[str]:
    """Everyone in the team who currently has a permission (the owner always does)."""
    cur.execute("SELECT username FROM team_members WHERE team_id = %s", (team_id,))
    names = [r[0] for r in cur.fetchall()]
    return [u for u in names if perm in ((member_access(cur, u) or {}).get("perms") or set())]


def audit(cur: Any, team_id: int, actor: str, action: str, target: str = "", detail: str = "") -> None:
    cur.execute("INSERT INTO team_audit_log (team_id, actor, action, target, detail) VALUES (%s,%s,%s,%s,%s)",
                (team_id, actor, action[:40], str(target or "")[:300], str(detail or "")[:1000]))


def sync_legacy_role(cur: Any, team_id: int, role_id: int) -> None:
    """Keep the old role column in step with the role's permissions (used when TEAM_ROLES is switched off)."""
    cur.execute("SELECT system_key FROM team_roles WHERE id = %s", (role_id,))
    row = cur.fetchone()
    key = row[0] if row else None
    lg = legacy_role(role_perms(cur, role_id), key)
    cur.execute("UPDATE team_members SET role = %s WHERE team_id = %s AND role_id = %s AND role <> 'owner'", (lg, team_id, role_id))
