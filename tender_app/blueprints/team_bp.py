"""Team workspace and integrations routes: /api/team*, /api/integrations*, /api/export/*, /api/calendar/*."""
from __future__ import annotations

from datetime import datetime

from flask import Blueprint, Response, jsonify, request, session

from tender_app import integrations as ig
from tender_app import teams as tm
from tender_app import team_perms as tp
from tender_app.security import csrf_required, rate_limit

team_bp = Blueprint("team", __name__)

_get_db = None
_ready = False


def init_team_blueprint(get_db_connection):
    global _get_db
    _get_db = get_db_connection
    return team_bp


def _db():
    """A connection with the team and integration tables in place (created once per process)."""
    global _ready
    conn = _get_db()
    if not _ready:
        cur = conn.cursor()
        tm.ensure_schema(cur)
        tp.ensure_schema(cur)
        if tp.enabled():
            tp.migrate_all(cur)   # every team gets its roles; nobody's access changes
        cur.execute(
            """CREATE TABLE IF NOT EXISTS integration_settings (
                   username TEXT PRIMARY KEY, calendar_token TEXT, webhook_url TEXT,
                   updated_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'))"""
        )
        cur.execute("CREATE UNIQUE INDEX IF NOT EXISTS integration_settings_token ON integration_settings (calendar_token)")
        conn.commit()
        cur.close()
        _ready = True
    return conn


def _user():
    return session.get("username", "") if session.get("logged_in") else ""


def _err(msg, code=400):
    return jsonify({"ok": False, "error": msg}), code


def _with_team(write=False, admin=False, perm=None):
    """(conn, cur, username, team, None) or (None, None, None, None, response) when not allowed.

    With TEAM_ROLES=1 the check is the permission `perm` (role + the person's own grants - denies); otherwise the old fixed
    roles decide (write = owner/admin/member, admin = owner/admin), exactly as before."""
    username = _user()
    if not username:
        return None, None, None, None, (jsonify({"error": "Unauthorized"}), 401)
    conn = _db()
    cur = conn.cursor()
    team = tm.membership(cur, username)
    if not team:
        cur.close(); conn.close()
        return None, None, None, None, _err("You are not in a team yet.", 404)
    if tp.enabled():
        access = tp.member_access(cur, username)
        team["access"] = access
        team["perms"] = access["perms"] if access else set()
        team["is_owner"] = bool(access and access["is_owner"])
        team["role_name"] = access["role_name"] if access else team["role"]
        if perm and perm not in team["perms"]:
            conn.commit(); cur.close(); conn.close()
            return None, None, None, None, (jsonify({"ok": False, "error": tp.refusal(perm, team["role_name"]), "permission": perm}), 403)
        return conn, cur, username, team, None
    if admin and not tm.is_admin(team["role"]):
        cur.close(); conn.close()
        return None, None, None, None, _err("Only a team owner or admin can do that.", 403)
    if write and not tm.can_write(team["role"]):
        cur.close(); conn.close()
        return None, None, None, None, _err("Your role is read only.", 403)
    return conn, cur, username, team, None


def _can(team, perm, legacy):
    """A second check inside a route: the permission with roles on, else the old rule."""
    return (perm in team.get("perms", set())) if tp.enabled() else bool(legacy)


def _done(conn, cur, payload=None):
    conn.commit()
    cur.close()
    conn.close()
    _forget()
    return jsonify(payload if payload is not None else {"ok": True})


def _fail(conn, cur, msg, code=400):
    conn.rollback()
    cur.close()
    conn.close()
    return _err(msg, code)


def _need_roles():
    return None if tp.enabled() else _err("Team roles are not switched on.", 404)


# ── Per-process cache of each person's permissions for the checks on every gated request (a few seconds old at most) ─
_PERM_CACHE: dict = {}
_PERM_TTL = 5.0


def _forget():
    _PERM_CACHE.clear()


def _access_cached(username):
    import time as _t
    hit = _PERM_CACHE.get(username)
    if hit and _t.time() - hit[0] < _PERM_TTL:
        return hit[1]
    conn = _db()
    cur = conn.cursor()
    try:
        a = tp.member_access(cur, username)
        conn.commit()
    finally:
        cur.close(); conn.close()
    if len(_PERM_CACHE) > 2000:
        _PERM_CACHE.clear()
    _PERM_CACHE[username] = (_t.time(), a)
    return a


@team_bp.before_app_request
def _team_permission_gate():
    """With TEAM_ROLES=1, the actions in a person's own account that their team role does not allow are refused here
    (AI runs, downloads, intelligence pages, outreach, billing, exports, integrations). Not in a team: no change."""
    if not tp.enabled():
        return None
    perm = tp.perm_for(request.method, request.path)
    if not perm:
        return None
    username = _user()
    if not username:
        return None   # the route's own sign-in check answers
    try:
        a = _access_cached(username)
    except Exception as e:
        print("team permission check failed:", e)
        return jsonify({"ok": False, "error": "Your permissions could not be checked just now. Try again in a moment."}), 503
    if a is None or perm in a["perms"]:
        return None
    return jsonify({"ok": False, "error": tp.refusal(perm, a["role_name"]), "permission": perm}), 403


# ── Team ────────────────────────────────────────────────────────────────────────────────────────────────────────
def _members_detail(cur, team_id):
    """Members with their role, own changes and credits used this month (roles on)."""
    cur.execute(
        """SELECT m.username, m.role, m.role_id, r.name, r.system_key,
                  (SELECT COUNT(*) FROM team_member_overrides o WHERE o.team_id = m.team_id AND o.username = m.username),
                  (SELECT COALESCE(-SUM(l.delta), 0) FROM credit_ledger l WHERE l.username = m.username AND l.delta < 0
                     AND l.created_at >= date_trunc('month', NOW()))
           FROM team_members m LEFT JOIN team_roles r ON r.id = m.role_id WHERE m.team_id = %s
           ORDER BY COALESCE(r.position, 99), m.username""",
        (team_id,),
    )
    return [{"username": r[0], "role": r[1], "role_id": r[2], "role_name": r[3] or r[1], "system_key": r[4],
             "custom": int(r[5] or 0) > 0, "credits_month": int(r[6] or 0)} for r in cur.fetchall()]


@team_bp.get("/api/team")
def api_team():
    username = _user()
    if not username:
        return jsonify({"error": "Unauthorized"}), 401
    conn = _db()
    cur = conn.cursor()
    team = tm.membership(cur, username)
    out = {"ok": True, "me": username, "team": None, "roles_enabled": tp.enabled()}
    if team:
        if tp.enabled():
            a = tp.member_access(cur, username)
            team.update(role_name=a["role_name"], role_id=a["role_id"], is_owner=a["is_owner"])
            out.update(team=team, perms=sorted(a["perms"]))
            try:
                out["members"] = _members_detail(cur, team["id"])
            except Exception:
                conn.rollback()
                out["members"] = tm.members(cur, team["id"])
            see = "pipeline.view" in a["perms"]
            out.update(items=tm.items(cur, team["id"]) if see else [], tasks=tm.tasks(cur, team["id"]) if see else [],
                       can_see_pipeline=see)
        else:
            out.update(team=team, members=tm.members(cur, team["id"]), items=tm.items(cur, team["id"]),
                       tasks=tm.tasks(cur, team["id"]))
    elif tp.enabled():
        out["invites"] = _my_invites(cur, username)
    conn.commit()
    cur.close()
    conn.close()
    return jsonify(out)


@team_bp.post("/api/team")
@csrf_required
@rate_limit(10, 60)
def api_team_create():
    username = _user()
    if not username:
        return jsonify({"error": "Unauthorized"}), 401
    name = tm.clean_name((request.get_json(silent=True) or {}).get("name"))
    if not name:
        return _err("Give the team a name.")
    conn = _db()
    cur = conn.cursor()
    if tm.membership(cur, username):
        cur.close(); conn.close()
        return _err("You are already in a team. Leave it first to create another.", 409)
    cur.execute("INSERT INTO teams (name, owner) VALUES (%s, %s) RETURNING id", (name, username))
    team_id = cur.fetchone()[0]
    cur.execute("INSERT INTO team_members (username, team_id, role) VALUES (%s, %s, 'owner')", (username, team_id))
    if tp.enabled():
        tp.ensure_team_roles(cur, team_id, starters=True)
        tp.audit(cur, team_id, username, "team.created", name)
    return _done(conn, cur, {"ok": True, "id": team_id})


@team_bp.delete("/api/team")
@csrf_required
def api_team_delete():
    conn, cur, username, team, bad = _with_team()
    if bad:
        return bad
    if not (team.get("is_owner") if tp.enabled() else team["role"] == "owner"):
        return _fail(conn, cur, "Only the owner can delete the team.", 403)
    cur.execute("DELETE FROM teams WHERE id = %s", (team["id"],))  # members, items, comments and tasks go with it
    return _done(conn, cur)


def _role_row(cur, team_id, role_id):
    """(id, name, system_key) of a role in this team, or None."""
    try:
        rid = int(role_id)
    except (TypeError, ValueError):
        return None
    cur.execute("SELECT id, name, system_key FROM team_roles WHERE id = %s AND team_id = %s", (rid, team_id))
    return cur.fetchone()


def _default_role(cur, team_id):
    cur.execute("SELECT id, name, system_key FROM team_roles WHERE team_id = %s AND system_key = 'member'", (team_id,))
    return cur.fetchone()


def _assignable(cur, team, role):
    """Problem with giving someone this role, or None: never Owner, never more than the actor has."""
    if role[2] == "owner":
        return "There is one owner. The Owner role can't be given to anyone else."
    return tp.check_grant(team["perms"], tp.role_perms(cur, role[0]), team.get("is_owner"))


@team_bp.post("/api/team/members")
@csrf_required
@rate_limit(30, 60)
def api_team_member_add():
    conn, cur, username, team, bad = _with_team(admin=True, perm="team.members")
    if bad:
        return bad
    body = request.get_json(silent=True) or {}
    who = str(body.get("username") or "").strip()
    if tp.enabled():
        role = _role_row(cur, team["id"], body.get("role_id")) if body.get("role_id") else None
        if role is None and body.get("role"):
            key = tm.clean_role(body.get("role"))   # None for "owner" and unknown names, as with roles off
            if not key:
                return _fail(conn, cur, "Pick a role.")
            cur.execute("SELECT id, name, system_key FROM team_roles WHERE team_id = %s AND system_key = %s",
                        (team["id"], key))
            role = cur.fetchone()
        role = role or _default_role(cur, team["id"])
        if not who or not role:
            return _fail(conn, cur, "Enter their sign-in email and pick a role.")
        problem = _assignable(cur, team, role)
        if problem:
            return _fail(conn, cur, problem, 403)
    else:
        role = tm.clean_role(body.get("role") or "member")
        if not who or not role:
            return _fail(conn, cur, "Enter their sign-in email and pick a role.")
    cur.execute("SELECT username FROM users WHERE LOWER(username) = LOWER(%s)", (who,))
    row = cur.fetchone()
    if not row:
        return _fail(conn, cur, "No account with that email. Ask them to sign up first, then add them."
                     + (" Or send an invite: they can sign up from it." if tp.enabled() else ""), 404)
    who = row[0]
    if tm.membership(cur, who):
        return _fail(conn, cur, "That person is already in a team.", 409)
    if tp.enabled():
        cur.execute("INSERT INTO team_members (username, team_id, role, role_id) VALUES (%s, %s, %s, %s)",
                    (who, team["id"], tp.legacy_role(tp.role_perms(cur, role[0]), role[2]), role[0]))
        tp.audit(cur, team["id"], username, "member.added", who, f"Role: {role[1]}")
    else:
        cur.execute("INSERT INTO team_members (username, team_id, role) VALUES (%s, %s, %s)", (who, team["id"], role))
    return _done(conn, cur)


@team_bp.patch("/api/team/members/<path:member>")
@csrf_required
def api_team_member_role(member):
    conn, cur, username, team, bad = _with_team(admin=True, perm="team.assign")
    if bad:
        return bad
    body = request.get_json(silent=True) or {}
    cur.execute("SELECT role, role_id FROM team_members WHERE team_id = %s AND username = %s", (team["id"], member))
    row = cur.fetchone()
    if not row:
        return _fail(conn, cur, "That person is not in this team.", 404)
    if row[0] == "owner" or (tp.enabled() and tp.member_access(cur, member)["is_owner"]):
        return _fail(conn, cur, "The owner's role cannot be changed.", 403)
    if not tp.enabled():
        role = tm.clean_role(body.get("role"))
        if not role:
            return _fail(conn, cur, "Pick a role: admin, member or viewer.")
        cur.execute("UPDATE team_members SET role = %s WHERE team_id = %s AND username = %s", (role, team["id"], member))
        return _done(conn, cur)
    if member == username:
        return _fail(conn, cur, "You can't change your own role. Ask the owner or another admin.", 403)
    role = _role_row(cur, team["id"], body.get("role_id"))
    if role is None and body.get("role"):
        cur.execute("SELECT id, name, system_key FROM team_roles WHERE team_id = %s AND system_key = %s",
                    (team["id"], tm.clean_role(body.get("role")) or ""))
        role = cur.fetchone()
    if not role:
        return _fail(conn, cur, "Pick one of the team's roles.")
    problem = _assignable(cur, team, role)
    if problem:
        return _fail(conn, cur, problem, 403)
    cur.execute("SELECT name FROM team_roles WHERE id = %s", (row[1],))
    old = (cur.fetchone() or [""])[0]
    cur.execute("UPDATE team_members SET role_id = %s, role = %s WHERE team_id = %s AND username = %s",
                (role[0], tp.legacy_role(tp.role_perms(cur, role[0]), role[2]), team["id"], member))
    tp.audit(cur, team["id"], username, "member.role", member, f"{old or 'No role'} → {role[1]}")
    return _done(conn, cur)


@team_bp.delete("/api/team/members/<path:member>")
@csrf_required
def api_team_member_remove(member):
    conn, cur, username, team, bad = _with_team()
    if bad:
        return bad
    if member != username and not _can(team, "team.members", tm.is_admin(team["role"])):
        return _fail(conn, cur, tp.refusal("team.members", team.get("role_name", "")) if tp.enabled()
                     else "Only a team owner or admin can remove someone else.", 403)
    cur.execute("SELECT role FROM team_members WHERE team_id = %s AND username = %s", (team["id"], member))
    row = cur.fetchone()
    if not row:
        return _fail(conn, cur, "That person is not in this team.", 404)
    if row[0] == "owner" or (tp.enabled() and tp.member_access(cur, member)["is_owner"]):
        return _fail(conn, cur, "The owner cannot leave. Delete the team instead.", 403)
    cur.execute("DELETE FROM team_members WHERE team_id = %s AND username = %s", (team["id"], member))
    cur.execute("UPDATE team_items SET assignee = NULL WHERE team_id = %s AND assignee = %s", (team["id"], member))
    cur.execute("UPDATE team_tasks SET assignee = NULL WHERE team_id = %s AND assignee = %s", (team["id"], member))
    if tp.enabled():
        cur.execute("DELETE FROM team_member_overrides WHERE team_id = %s AND username = %s", (team["id"], member))
        tp.audit(cur, team["id"], username, "member.left" if member == username else "member.removed", member)
    return _done(conn, cur)


# ── Shared pipeline ─────────────────────────────────────────────────────────────────────────────────────────────
@team_bp.post("/api/team/items")
@csrf_required
def api_team_item_share():
    conn, cur, username, team, bad = _with_team(write=True, perm="pipeline.share")
    if bad:
        return bad
    key = str((request.get_json(silent=True) or {}).get("tender_key") or "").strip()
    cur.execute(
        """SELECT title, source, contracting_authority, submission_deadline, estimated_value, stage
           FROM pipeline WHERE username = %s AND tender_key = %s""",
        (username, key),
    )
    p = cur.fetchone()
    if not key or not p:
        return _fail(conn, cur, "That tender is not in your pipeline.", 404)
    cur.execute(
        """INSERT INTO team_items (team_id, tender_key, title, source, contracting_authority, submission_deadline,
                                   estimated_value, stage, added_by) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
           ON CONFLICT (team_id, tender_key) DO NOTHING""",
        (team["id"], key, p[0] or "", p[1] or "", p[2], p[3], p[4], p[5] if p[5] in tm.STAGES else "watching", username),
    )
    return _done(conn, cur)


@team_bp.patch("/api/team/items/<path:tender_key>")
@csrf_required
def api_team_item_update(tender_key):
    conn, cur, username, team, bad = _with_team(write=True, perm="pipeline.update")
    if bad:
        return bad
    body = request.get_json(silent=True) or {}
    if not tm.has_item(cur, team["id"], tender_key):
        return _fail(conn, cur, "That tender is not in the team pipeline.", 404)
    if "stage" in body:
        if body["stage"] not in tm.STAGES:
            return _fail(conn, cur, "Unknown stage.")
        cur.execute("UPDATE team_items SET stage = %s, updated_at = NOW() AT TIME ZONE 'utc' WHERE team_id = %s AND tender_key = %s",
                    (body["stage"], team["id"], tender_key))
    if "assignee" in body:
        who = str(body["assignee"] or "").strip()
        if who and not tm.is_member(cur, team["id"], who):
            return _fail(conn, cur, "You can only assign to a team member.")
        cur.execute("UPDATE team_items SET assignee = %s, updated_at = NOW() AT TIME ZONE 'utc' WHERE team_id = %s AND tender_key = %s",
                    (who or None, team["id"], tender_key))
    return _done(conn, cur)


@team_bp.delete("/api/team/items/<path:tender_key>")
@csrf_required
def api_team_item_remove(tender_key):
    conn, cur, username, team, bad = _with_team(write=True)
    if bad:
        return bad
    cur.execute("SELECT added_by FROM team_items WHERE team_id = %s AND tender_key = %s", (team["id"], tender_key))
    row = cur.fetchone()
    if not row:
        return _fail(conn, cur, "That tender is not in the team pipeline.", 404)
    if tp.enabled():
        need = "pipeline.share" if row[0] == username else "pipeline.remove_any"
        if need not in team["perms"]:
            return _fail(conn, cur, tp.refusal(need, team["role_name"]), 403)
    elif row[0] != username and not tm.is_admin(team["role"]):
        return _fail(conn, cur, "Only the person who shared it, or an admin, can remove it.", 403)
    cur.execute("DELETE FROM team_items WHERE team_id = %s AND tender_key = %s", (team["id"], tender_key))
    cur.execute("DELETE FROM team_comments WHERE team_id = %s AND tender_key = %s", (team["id"], tender_key))
    cur.execute("UPDATE team_tasks SET tender_key = NULL WHERE team_id = %s AND tender_key = %s", (team["id"], tender_key))
    return _done(conn, cur)


@team_bp.get("/api/team/comments")
def api_team_comments():
    conn, cur, username, team, bad = _with_team(perm="pipeline.view")
    if bad:
        return bad
    key = str(request.args.get("tender_key") or "")
    cur.execute("SELECT username, body, created_at FROM team_comments WHERE team_id = %s AND tender_key = %s ORDER BY id",
                (team["id"], key))
    rows = [{"username": r[0], "body": r[1], "created_at": r[2].isoformat() if r[2] else ""} for r in cur.fetchall()]
    cur.close(); conn.close()
    return jsonify({"ok": True, "comments": rows})


@team_bp.post("/api/team/comments")
@csrf_required
@rate_limit(60, 60)
def api_team_comment_add():
    conn, cur, username, team, bad = _with_team(write=True, perm="pipeline.comment")
    if bad:
        return bad
    body = request.get_json(silent=True) or {}
    key = str(body.get("tender_key") or "")
    text = tm.clean_text(body.get("body"), tm.MAX_COMMENT)
    if not text:
        return _fail(conn, cur, "Write a comment first.")
    if not tm.has_item(cur, team["id"], key):
        return _fail(conn, cur, "That tender is not in the team pipeline.", 404)
    cur.execute("INSERT INTO team_comments (team_id, tender_key, username, body) VALUES (%s,%s,%s,%s)",
                (team["id"], key, username, text))
    return _done(conn, cur)


# ── Tasks ───────────────────────────────────────────────────────────────────────────────────────────────────────
@team_bp.post("/api/team/tasks")
@csrf_required
@rate_limit(60, 60)
def api_team_task_add():
    conn, cur, username, team, bad = _with_team(write=True, perm="tasks.manage")
    if bad:
        return bad
    body = request.get_json(silent=True) or {}
    title = tm.clean_text(body.get("title"), tm.MAX_TASK)
    who = str(body.get("assignee") or "").strip()
    key = str(body.get("tender_key") or "").strip()
    if not title:
        return _fail(conn, cur, "Describe the task.")
    if who and not tm.is_member(cur, team["id"], who):
        return _fail(conn, cur, "You can only assign to a team member.")
    if key and not tm.has_item(cur, team["id"], key):
        return _fail(conn, cur, "That tender is not in the team pipeline.", 404)
    cur.execute(
        "INSERT INTO team_tasks (team_id, tender_key, title, assignee, due, created_by) VALUES (%s,%s,%s,%s,%s,%s) RETURNING id",
        (team["id"], key or None, title, who or None, tm.clean_due(body.get("due")), username),
    )
    return _done(conn, cur, {"ok": True, "id": cur.fetchone()[0]})


@team_bp.patch("/api/team/tasks/<int:task_id>")
@csrf_required
def api_team_task_update(task_id):
    conn, cur, username, team, bad = _with_team(write=True, perm="tasks.manage")
    if bad:
        return bad
    body = request.get_json(silent=True) or {}
    cur.execute("SELECT 1 FROM team_tasks WHERE id = %s AND team_id = %s", (task_id, team["id"]))
    if not cur.fetchone():
        return _fail(conn, cur, "Task not found.", 404)
    if "done" in body:
        cur.execute("UPDATE team_tasks SET done = %s WHERE id = %s", (bool(body["done"]), task_id))
    if "title" in body:
        title = tm.clean_text(body["title"], tm.MAX_TASK)
        if title:
            cur.execute("UPDATE team_tasks SET title = %s WHERE id = %s", (title, task_id))
    if "assignee" in body:
        who = str(body["assignee"] or "").strip()
        if who and not tm.is_member(cur, team["id"], who):
            return _fail(conn, cur, "You can only assign to a team member.")
        cur.execute("UPDATE team_tasks SET assignee = %s WHERE id = %s", (who or None, task_id))
    if "due" in body:
        cur.execute("UPDATE team_tasks SET due = %s WHERE id = %s", (tm.clean_due(body["due"]), task_id))
    return _done(conn, cur)


@team_bp.delete("/api/team/tasks/<int:task_id>")
@csrf_required
def api_team_task_delete(task_id):
    conn, cur, username, team, bad = _with_team(write=True, perm="tasks.manage")
    if bad:
        return bad
    cur.execute("DELETE FROM team_tasks WHERE id = %s AND team_id = %s", (task_id, team["id"]))
    if cur.rowcount == 0:
        conn.close()
        return jsonify({"ok": False, "error": "Task not found"}), 404
    return _done(conn, cur)


# ── Roles and permissions (TEAM_ROLES=1) ────────────────────────────────────────────────────────────────────────
def _catalogue():
    return [{"key": k, "group": g, "label": lab, "credits": c} for k, g, lab, c in tp.PERMISSIONS]


@team_bp.get("/api/me/permissions")
def api_me_permissions():
    """What the signed-in person may do: the app greys out what is not allowed (the server refuses it anyway)."""
    username = _user()
    if not username:
        return jsonify({"error": "Unauthorized"}), 401
    if not tp.enabled():
        return jsonify({"ok": True, "enabled": False, "in_team": False, "perms": list(tp.KEYS)})
    a = _access_cached(username)
    if a is None:
        # invitations waiting for this person (the link in the email goes through sign-in, which drops its address)
        conn = _db()
        cur = conn.cursor()
        try:
            waiting = len(_my_invites(cur, username))
        finally:
            cur.close(); conn.close()
        return jsonify({"ok": True, "enabled": True, "in_team": False, "perms": list(tp.KEYS), "invites": waiting})
    return jsonify({"ok": True, "enabled": True, "in_team": True, "team": a["team_name"], "role": a["role_name"],
                    "is_owner": a["is_owner"], "perms": sorted(a["perms"]),
                    "summary": tp.summary_line(a["role_name"], a["grants"], a["denies"]),
                    "refusals": {k: tp.refusal(k, a["role_name"]) for k in tp.KEYS if k not in a["perms"]}})


@team_bp.get("/api/team/roles")
def api_team_roles():
    bad = _need_roles()
    if bad:
        return bad
    conn, cur, username, team, bad = _with_team()
    if bad:
        return bad
    out = {"ok": True, "roles": tp.roles(cur, team["id"]), "catalogue": _catalogue(), "groups": list(tp.GROUPS),
           "perms": sorted(team["perms"]), "is_owner": team["is_owner"], "my_role_id": team["access"]["role_id"]}
    return _done(conn, cur, out)


@team_bp.post("/api/team/roles")
@csrf_required
@rate_limit(30, 60)
def api_team_role_create():
    bad = _need_roles()
    if bad:
        return bad
    conn, cur, username, team, bad = _with_team(perm="team.roles")
    if bad:
        return bad
    body = request.get_json(silent=True) or {}
    name = tp.clean_role_name(body.get("name"))
    if not name:
        return _fail(conn, cur, "Give the role a name.")
    perms = tp.clean_perms(body.get("permissions"))
    if body.get("copy_from"):
        src = _role_row(cur, team["id"], body.get("copy_from"))
        if src:
            perms |= tp.role_perms(cur, src[0]) if src[2] != "owner" else set(tp.KEYS)
    problem = tp.check_grant(team["perms"], perms, team["is_owner"])
    if problem:
        return _fail(conn, cur, problem, 403)
    cur.execute("SELECT 1 FROM team_roles WHERE team_id = %s AND LOWER(name) = LOWER(%s)", (team["id"], name))
    if cur.fetchone():
        return _fail(conn, cur, "There is already a role with that name.", 409)
    cur.execute("SELECT COALESCE(MAX(position), 0) + 1 FROM team_roles WHERE team_id = %s", (team["id"],))
    pos = cur.fetchone()[0]
    rid = tp._insert_role(cur, team["id"], name, tm.clean_text(body.get("description"), 300), perms, None, pos)
    tp.audit(cur, team["id"], username, "role.created", name, f"{len(perms)} permissions")
    return _done(conn, cur, {"ok": True, "id": rid})


@team_bp.patch("/api/team/roles/<int:role_id>")
@csrf_required
@rate_limit(60, 60)
def api_team_role_update(role_id):
    bad = _need_roles()
    if bad:
        return bad
    conn, cur, username, team, bad = _with_team(perm="team.roles")
    if bad:
        return bad
    role = _role_row(cur, team["id"], role_id)
    if not role:
        return _fail(conn, cur, "Role not found.", 404)
    if role[2] == "owner":
        return _fail(conn, cur, "The Owner role is locked: it always has every permission.", 403)
    body = request.get_json(silent=True) or {}
    notes = []
    if "name" in body:
        name = tp.clean_role_name(body.get("name"))
        if not name:
            return _fail(conn, cur, "Give the role a name.")
        cur.execute("SELECT 1 FROM team_roles WHERE team_id = %s AND LOWER(name) = LOWER(%s) AND id <> %s", (team["id"], name, role[0]))
        if cur.fetchone():
            return _fail(conn, cur, "There is already a role with that name.", 409)
        if name != role[1]:
            cur.execute("UPDATE team_roles SET name = %s WHERE id = %s", (name, role[0]))
            notes.append(f"renamed from {role[1]}")
    if "description" in body:
        cur.execute("UPDATE team_roles SET description = %s WHERE id = %s", (tm.clean_text(body.get("description"), 300), role[0]))
    if "hidden" in body:
        cur.execute("UPDATE team_roles SET is_hidden = %s WHERE id = %s", (bool(body.get("hidden")), role[0]))
        notes.append("hidden" if body.get("hidden") else "shown")
    if "permissions" in body:
        if role[0] == team["access"]["role_id"] and not team["is_owner"]:
            return _fail(conn, cur, "You can't change the permissions of your own role. Ask the owner.", 403)
        new = tp.clean_perms(body.get("permissions"))
        old = tp.role_perms(cur, role[0])
        problem = tp.check_grant(team["perms"], new - old, team["is_owner"])
        if problem:
            return _fail(conn, cur, problem, 403)
        cur.execute("DELETE FROM team_role_permissions WHERE role_id = %s", (role[0],))
        for p in sorted(new):
            cur.execute("INSERT INTO team_role_permissions (role_id, permission) VALUES (%s,%s)", (role[0], p))
        tp.sync_legacy_role(cur, team["id"], role[0])
        added, removed = sorted(new - old), sorted(old - new)
        if added:
            notes.append("added: " + ", ".join(tp.LABEL[k] for k in added))
        if removed:
            notes.append("removed: " + ", ".join(tp.LABEL[k] for k in removed))
    cur.execute("SELECT name FROM team_roles WHERE id = %s", (role[0],))
    tp.audit(cur, team["id"], username, "role.changed", cur.fetchone()[0], "; ".join(notes))
    return _done(conn, cur)


@team_bp.delete("/api/team/roles/<int:role_id>")
@csrf_required
def api_team_role_delete(role_id):
    bad = _need_roles()
    if bad:
        return bad
    conn, cur, username, team, bad = _with_team(perm="team.roles")
    if bad:
        return bad
    role = _role_row(cur, team["id"], role_id)
    if not role:
        return _fail(conn, cur, "Role not found.", 404)
    if role[2]:
        return _fail(conn, cur, f"{role[1]} is one of the team's built-in roles: hide it instead of deleting it.", 403)
    cur.execute("SELECT COUNT(*) FROM team_members WHERE role_id = %s", (role[0],))
    n = cur.fetchone()[0]
    if n:
        move = _role_row(cur, team["id"], (request.get_json(silent=True) or {}).get("move_to") or request.args.get("move_to"))
        if not move or move[0] == role[0]:
            return _fail(conn, cur, f"{n} {'person is' if n == 1 else 'people are'} in this role. Choose a role to move them to first.", 409)
        problem = _assignable(cur, team, move)
        if problem:
            return _fail(conn, cur, problem, 403)
        cur.execute("UPDATE team_members SET role_id = %s WHERE role_id = %s", (move[0], role[0]))
        tp.sync_legacy_role(cur, team["id"], move[0])
    cur.execute("UPDATE team_invites SET role_id = NULL WHERE role_id = %s", (role[0],))
    cur.execute("DELETE FROM team_roles WHERE id = %s", (role[0],))
    tp.audit(cur, team["id"], username, "role.deleted", role[1], f"{n} moved" if n else "")
    return _done(conn, cur)


@team_bp.get("/api/team/members/<path:member>/permissions")
def api_team_member_perms(member):
    bad = _need_roles()
    if bad:
        return bad
    conn, cur, username, team, bad = _with_team()
    if bad:
        return bad
    if member != username and "team.assign" not in team["perms"]:
        return _fail(conn, cur, tp.refusal("team.assign", team["role_name"]), 403)
    if not tm.is_member(cur, team["id"], member):
        return _fail(conn, cur, "That person is not in this team.", 404)
    a = tp.member_access(cur, member)
    return _done(conn, cur, {"ok": True, "username": member, "role_id": a["role_id"], "role_name": a["role_name"],
                             "is_owner": a["is_owner"], "role_permissions": sorted(a["role_perms"]),
                             "grants": sorted(a["grants"]), "denies": sorted(a["denies"]), "effective": sorted(a["perms"]),
                             "summary": tp.summary_line(a["role_name"], a["grants"], a["denies"]),
                             "catalogue": _catalogue(), "groups": list(tp.GROUPS)})


@team_bp.put("/api/team/members/<path:member>/permissions")
@csrf_required
@rate_limit(60, 60)
def api_team_member_perms_set(member):
    """The person's own changes on top of their role: grants and denies (a deny wins over the role)."""
    bad = _need_roles()
    if bad:
        return bad
    conn, cur, username, team, bad = _with_team(perm="team.assign")
    if bad:
        return bad
    if member == username:
        return _fail(conn, cur, "You can't change your own permissions. Ask the owner or another admin.", 403)
    if not tm.is_member(cur, team["id"], member):
        return _fail(conn, cur, "That person is not in this team.", 404)
    a = tp.member_access(cur, member)
    if a["is_owner"]:
        return _fail(conn, cur, "The owner always has every permission.", 403)
    body = request.get_json(silent=True) or {}
    grants = tp.clean_perms(body.get("grants")) - a["role_perms"]   # a grant of what the role gives is no change
    denies = tp.clean_perms(body.get("denies")) & a["role_perms"]   # a deny of what the role lacks is no change
    grants -= denies
    problem = tp.check_grant(team["perms"], grants - a["grants"], team["is_owner"])
    if problem:
        return _fail(conn, cur, problem, 403)
    cur.execute("DELETE FROM team_member_overrides WHERE team_id = %s AND username = %s", (team["id"], member))
    for p in sorted(grants):
        cur.execute("INSERT INTO team_member_overrides (team_id, username, permission, effect, set_by) VALUES (%s,%s,%s,'grant',%s)",
                    (team["id"], member, p, username))
    for p in sorted(denies):
        cur.execute("INSERT INTO team_member_overrides (team_id, username, permission, effect, set_by) VALUES (%s,%s,%s,'deny',%s)",
                    (team["id"], member, p, username))
    tp.audit(cur, team["id"], username, "member.permissions", member,
             "; ".join(x for x in (("allowed: " + ", ".join(tp.LABEL[k] for k in sorted(grants))) if grants else "",
                                   ("removed: " + ", ".join(tp.LABEL[k] for k in sorted(denies))) if denies else "") if x)
             or "back to the role's permissions")
    return _done(conn, cur, {"ok": True, "summary": tp.summary_line(a["role_name"], grants, denies)})


# ── Invites ─────────────────────────────────────────────────────────────────────────────────────────────────────
INVITE_DAYS = 7
_EMAIL_RX = __import__("re").compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _my_invites(cur, username):
    cur.execute(
        """SELECT i.id, t.name, i.invited_by, r.name, i.expires_at FROM team_invites i JOIN teams t ON t.id = i.team_id
           LEFT JOIN team_roles r ON r.id = i.role_id
           WHERE LOWER(i.email) = LOWER(%s) AND i.accepted_at IS NULL AND i.cancelled_at IS NULL
             AND i.expires_at > NOW() AT TIME ZONE 'utc' ORDER BY i.id DESC""",
        (username,),
    )
    return [{"id": r[0], "team": r[1], "invited_by": r[2], "role": r[3] or "Member",
             "expires_at": r[4].isoformat() if r[4] else ""} for r in cur.fetchall()]


def _send_invite(email, team_name, inviter, role_name):
    base = (request.host_url or "/").rstrip("/")
    link = f"{base}/?team_invite=1"
    from html import escape
    html = (f"<p>{escape(inviter)} has invited you to join <b>{escape(team_name)}</b> on TenderFlow as <b>{escape(role_name)}</b>.</p>"
            f"<p><a href=\"{escape(link)}\">Open TenderFlow</a> and sign in, or create an account with this email address "
            f"({escape(email)}). You will see the invitation at the top of the page.</p><p>The invitation expires in {INVITE_DAYS} days.</p>")
    plain = (f"{inviter} has invited you to join {team_name} on TenderFlow as {role_name}.\n\nOpen {link} and sign in, or create "
             f"an account with this email address ({email}). The invitation expires in {INVITE_DAYS} days.")
    try:
        from tender_app.email_svc import send_email
        return bool(send_email(email, f"You're invited to {team_name} on TenderFlow", html, is_html=True, plain_body=plain))
    except Exception as e:
        print("team invite email failed:", e)
        return False


@team_bp.get("/api/team/invites")
def api_team_invites():
    bad = _need_roles()
    if bad:
        return bad
    conn, cur, username, team, bad = _with_team(perm="team.members")
    if bad:
        return bad
    cur.execute(
        """SELECT i.id, i.email, r.name, i.invited_by, i.created_at, i.expires_at FROM team_invites i
           LEFT JOIN team_roles r ON r.id = i.role_id
           WHERE i.team_id = %s AND i.accepted_at IS NULL AND i.cancelled_at IS NULL ORDER BY i.id DESC""",
        (team["id"],),
    )
    from datetime import datetime as _dt
    now = _dt.utcnow()
    rows = [{"id": r[0], "email": r[1], "role": r[2] or "Member", "invited_by": r[3],
             "created_at": r[4].isoformat() if r[4] else "", "expires_at": r[5].isoformat() if r[5] else "",
             "expired": bool(r[5] and r[5] < now)} for r in cur.fetchall()]
    return _done(conn, cur, {"ok": True, "invites": rows})


@team_bp.post("/api/team/invites")
@csrf_required
@rate_limit(20, 3600)
def api_team_invite_create():
    bad = _need_roles()
    if bad:
        return bad
    conn, cur, username, team, bad = _with_team(perm="team.members")
    if bad:
        return bad
    body = request.get_json(silent=True) or {}
    email = str(body.get("email") or "").strip()[:200]
    if not _EMAIL_RX.match(email):
        return _fail(conn, cur, "Type a valid email address.")
    role = _role_row(cur, team["id"], body.get("role_id")) if body.get("role_id") else _default_role(cur, team["id"])
    if not role:
        return _fail(conn, cur, "Pick one of the team's roles.")
    problem = _assignable(cur, team, role)
    if problem:
        return _fail(conn, cur, problem, 403)
    cur.execute("SELECT m.team_id FROM team_members m JOIN users u ON u.username = m.username WHERE LOWER(u.username) = LOWER(%s)", (email,))
    row = cur.fetchone()
    if row:
        return _fail(conn, cur, "That person is already in this team." if row[0] == team["id"] else "That person is already in a team.", 409)
    cur.execute("""UPDATE team_invites SET cancelled_at = NOW() AT TIME ZONE 'utc'
                   WHERE team_id = %s AND LOWER(email) = LOWER(%s) AND accepted_at IS NULL AND cancelled_at IS NULL""",
                (team["id"], email))
    cur.execute(
        """INSERT INTO team_invites (team_id, email, role_id, invited_by, expires_at)
           VALUES (%s, %s, %s, %s, (NOW() AT TIME ZONE 'utc') + (%s * INTERVAL '1 day')) RETURNING id""",
        (team["id"], email, role[0], username, INVITE_DAYS),
    )
    iid = cur.fetchone()[0]
    tp.audit(cur, team["id"], username, "invite.sent", email, f"Role: {role[1]}")
    conn.commit()
    sent = _send_invite(email, team["name"], username, role[1])
    return _done(conn, cur, {"ok": True, "id": iid, "emailed": sent})


@team_bp.post("/api/team/invites/<int:invite_id>/resend")
@csrf_required
@rate_limit(20, 3600)
def api_team_invite_resend(invite_id):
    bad = _need_roles()
    if bad:
        return bad
    conn, cur, username, team, bad = _with_team(perm="team.members")
    if bad:
        return bad
    cur.execute("""SELECT i.email, r.name FROM team_invites i LEFT JOIN team_roles r ON r.id = i.role_id
                   WHERE i.id = %s AND i.team_id = %s AND i.accepted_at IS NULL AND i.cancelled_at IS NULL""", (invite_id, team["id"]))
    row = cur.fetchone()
    if not row:
        return _fail(conn, cur, "Invitation not found.", 404)
    cur.execute("UPDATE team_invites SET expires_at = (NOW() AT TIME ZONE 'utc') + (%s * INTERVAL '1 day') WHERE id = %s", (INVITE_DAYS, invite_id))
    tp.audit(cur, team["id"], username, "invite.resent", row[0])
    conn.commit()
    sent = _send_invite(row[0], team["name"], username, row[1] or "Member")
    return _done(conn, cur, {"ok": True, "emailed": sent})


@team_bp.delete("/api/team/invites/<int:invite_id>")
@csrf_required
def api_team_invite_cancel(invite_id):
    bad = _need_roles()
    if bad:
        return bad
    conn, cur, username, team, bad = _with_team(perm="team.members")
    if bad:
        return bad
    cur.execute("""UPDATE team_invites SET cancelled_at = NOW() AT TIME ZONE 'utc'
                   WHERE id = %s AND team_id = %s AND accepted_at IS NULL AND cancelled_at IS NULL RETURNING email""", (invite_id, team["id"]))
    row = cur.fetchone()
    if not row:
        return _fail(conn, cur, "Invitation not found.", 404)
    tp.audit(cur, team["id"], username, "invite.cancelled", row[0])
    return _done(conn, cur)


@team_bp.post("/api/team/invites/<int:invite_id>/accept")
@csrf_required
def api_team_invite_accept(invite_id):
    """The invited person joins: only the account with the invited email, only while it is valid, one team per person."""
    bad = _need_roles()
    if bad:
        return bad
    username = _user()
    if not username:
        return jsonify({"error": "Unauthorized"}), 401
    conn = _db()
    cur = conn.cursor()
    cur.execute("""SELECT i.team_id, i.role_id, i.email, t.name FROM team_invites i JOIN teams t ON t.id = i.team_id
                   WHERE i.id = %s AND LOWER(i.email) = LOWER(%s) AND i.accepted_at IS NULL AND i.cancelled_at IS NULL
                     AND i.expires_at > NOW() AT TIME ZONE 'utc'""", (invite_id, username))
    row = cur.fetchone()
    if not row:
        return _fail(conn, cur, "This invitation is not valid any more. Ask for a new one.", 404)
    if tm.membership(cur, username):
        return _fail(conn, cur, "You are already in a team. Leave it first, then accept.", 409)
    team_id, role_id, _email, team_name = row
    tp.ensure_team_roles(cur, team_id)
    role = _role_row(cur, team_id, role_id) or _default_role(cur, team_id)
    cur.execute("INSERT INTO team_members (username, team_id, role, role_id) VALUES (%s, %s, %s, %s)",
                (username, team_id, tp.legacy_role(tp.role_perms(cur, role[0]), role[2]) if role[2] != "owner" else "member", role[0]))
    cur.execute("UPDATE team_invites SET accepted_at = NOW() AT TIME ZONE 'utc' WHERE id = %s", (invite_id,))
    tp.audit(cur, team_id, username, "invite.accepted", username, f"Role: {role[1]}")
    return _done(conn, cur, {"ok": True, "team": team_name})


@team_bp.post("/api/team/invites/<int:invite_id>/decline")
@csrf_required
def api_team_invite_decline(invite_id):
    bad = _need_roles()
    if bad:
        return bad
    username = _user()
    if not username:
        return jsonify({"error": "Unauthorized"}), 401
    conn = _db()
    cur = conn.cursor()
    cur.execute("""UPDATE team_invites SET cancelled_at = NOW() AT TIME ZONE 'utc'
                   WHERE id = %s AND LOWER(email) = LOWER(%s) AND accepted_at IS NULL AND cancelled_at IS NULL RETURNING team_id""",
                (invite_id, username))
    row = cur.fetchone()
    if not row:
        return _fail(conn, cur, "Invitation not found.", 404)
    tp.audit(cur, row[0], username, "invite.declined", username)
    return _done(conn, cur)


# ── Activity ────────────────────────────────────────────────────────────────────────────────────────────────────
@team_bp.get("/api/team/activity")
def api_team_activity():
    bad = _need_roles()
    if bad:
        return bad
    conn, cur, username, team, bad = _with_team(perm="team.activity")
    if bad:
        return bad
    who = str(request.args.get("user") or "").strip()
    try:
        limit = max(1, min(500, int(request.args.get("limit") or 200)))
    except ValueError:
        limit = 200
    sql = "SELECT actor, action, target, detail, created_at FROM team_audit_log WHERE team_id = %s"
    args = [team["id"]]
    if who:
        sql += " AND (actor = %s OR target = %s)"
        args += [who, who]
    cur.execute(sql + " ORDER BY id DESC LIMIT %s", (*args, limit))
    rows = [{"actor": r[0], "action": r[1], "target": r[2], "detail": r[3], "at": r[4].isoformat() if r[4] else ""}
            for r in cur.fetchall()]
    return _done(conn, cur, {"ok": True, "activity": rows})


# ── Integrations ────────────────────────────────────────────────────────────────────────────────────────────────
_PIPE_SQL = """SELECT tender_key, title, source, contracting_authority, submission_deadline, estimated_value, stage, notes, fit_score
               FROM pipeline WHERE username = %s ORDER BY updated_at DESC"""
_PIPE_COLS = ("tender_key", "title", "source", "contracting_authority", "submission_deadline", "estimated_value",
              "stage", "notes", "fit_score")


def _pipeline_rows(cur, username):
    cur.execute(_PIPE_SQL, (username,))
    return [dict(zip(_PIPE_COLS, r)) for r in cur.fetchall()]


def _settings(cur, username):
    cur.execute("SELECT calendar_token, webhook_url FROM integration_settings WHERE username = %s", (username,))
    row = cur.fetchone()
    return (row[0], row[1]) if row else (None, None)


@team_bp.get("/api/integrations")
def api_integrations():
    username = _user()
    if not username:
        return jsonify({"error": "Unauthorized"}), 401
    conn = _db()
    cur = conn.cursor()
    token, hook = _settings(cur, username)
    cur.close(); conn.close()
    return jsonify({"ok": True, "calendar_url": f"/api/calendar/feed/{token}.ics" if token else None,
                    "webhook": {"url": hook or ""}})


@team_bp.post("/api/integrations/calendar/rotate")
@csrf_required
@rate_limit(10, 60)
def api_calendar_rotate():
    username = _user()
    if not username:
        return jsonify({"error": "Unauthorized"}), 401
    conn = _db()
    cur = conn.cursor()
    cur.execute(
        """INSERT INTO integration_settings (username, calendar_token) VALUES (%s, %s)
           ON CONFLICT (username) DO UPDATE SET calendar_token = EXCLUDED.calendar_token, updated_at = NOW() AT TIME ZONE 'utc'""",
        (username, ig.new_token()),
    )
    return _done(conn, cur)


def _ics_response(rows, name):
    return Response(ig.build_ics(rows, name=name), mimetype="text/calendar",
                    headers={"Content-Disposition": 'attachment; filename="tender-deadlines.ics"', "Cache-Control": "private, max-age=300"})


@team_bp.get("/api/calendar/deadlines.ics")
def api_calendar_download():
    username = _user()
    if not username:
        return jsonify({"error": "Unauthorized"}), 401
    conn = _db()
    cur = conn.cursor()
    rows = _pipeline_rows(cur, username)
    cur.close(); conn.close()
    return _ics_response(rows, "Tender deadlines")


@team_bp.get("/api/calendar/feed/<token>.ics")
@rate_limit(60, 60)
def api_calendar_feed(token):
    """Public by design (calendar apps cannot sign in): the long random token is the credential."""
    if not (24 <= len(token) <= 64):
        return Response("Not found", status=404)
    conn = _db()
    cur = conn.cursor()
    cur.execute("SELECT username FROM integration_settings WHERE calendar_token = %s", (token,))
    row = cur.fetchone()
    rows = _pipeline_rows(cur, row[0]) if row else None
    cur.close(); conn.close()
    if rows is None:
        return Response("Not found", status=404)
    return _ics_response(rows, "Tender deadlines")


def _csv_response(text, filename):
    return Response(text, mimetype="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="{filename}"', "Cache-Control": "no-store"})


@team_bp.get("/api/export/pipeline.csv")
def api_export_pipeline():
    username = _user()
    if not username:
        return jsonify({"error": "Unauthorized"}), 401
    fmt = request.args.get("crm", "generic").lower()
    if fmt not in ig.FORMAT_NAMES:
        fmt = "generic"
    conn = _db()
    cur = conn.cursor()
    rows = _pipeline_rows(cur, username)
    cur.close(); conn.close()
    return _csv_response(ig.build_csv(rows, fmt), f"pipeline-{fmt}-{datetime.utcnow():%Y%m%d}.csv")


@team_bp.get("/api/export/team.csv")
def api_export_team():
    conn, cur, username, team, bad = _with_team(perm="pipeline.view")
    if bad:
        return bad
    rows = tm.items(cur, team["id"])
    cur.close(); conn.close()
    return _csv_response(ig.build_csv(rows, "generic"), f"team-pipeline-{datetime.utcnow():%Y%m%d}.csv")


@team_bp.post("/api/integrations/webhook")
@csrf_required
@rate_limit(20, 60)
def api_webhook_save():
    username = _user()
    if not username:
        return jsonify({"error": "Unauthorized"}), 401
    url = str((request.get_json(silent=True) or {}).get("url") or "").strip()
    if url:
        problem = ig.check_webhook_url(url)
        if problem:
            return _err(problem)
    conn = _db()
    cur = conn.cursor()
    cur.execute(
        """INSERT INTO integration_settings (username, webhook_url) VALUES (%s, %s)
           ON CONFLICT (username) DO UPDATE SET webhook_url = EXCLUDED.webhook_url, updated_at = NOW() AT TIME ZONE 'utc'""",
        (username, url or None),
    )
    return _done(conn, cur)


@team_bp.post("/api/integrations/webhook/send")
@csrf_required
@rate_limit(5, 60)
def api_webhook_send():
    username = _user()
    if not username:
        return jsonify({"error": "Unauthorized"}), 401
    test = bool((request.get_json(silent=True) or {}).get("test"))
    conn = _db()
    cur = conn.cursor()
    _, url = _settings(cur, username)
    rows = [] if test else _pipeline_rows(cur, username)
    cur.close(); conn.close()
    if not url:
        return _err("Save a webhook address first.")
    payload = {"event": "test" if test else "pipeline.export", "source": "civenta", "tenders": [
        {**r, "deadline_date": (ig.parse_deadline(r.get("submission_deadline")) or "") and ig.parse_deadline(r.get("submission_deadline")).isoformat()}
        for r in rows]}
    ok, detail = ig.post_json(url, payload)
    if not ok:
        return _err(detail, 502)
    return jsonify({"ok": True, "sent": len(rows)})
