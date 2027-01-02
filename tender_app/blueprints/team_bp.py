"""Team workspace and integrations routes: /api/team*, /api/integrations*, /api/export/*, /api/calendar/*."""
from __future__ import annotations

import threading
from datetime import datetime, timedelta

from flask import Blueprint, Response, jsonify, request, session

from tender_app import integrations as ig
from tender_app import mail_account as ma
from tender_app import teams as tm
from tender_app import user_mailer as um
from tender_app import team_perms as tp
from tender_app import team_suppliers as ts
from tender_app import team_rfq as rq
from tender_app import team_supplier_docs as sd
from tender_app import team_supplier_extras as sx
from tender_app.config import CREDIT_COST_RFQ_SCOPE, MAIL_CRED_KEY
from tender_app.metering import require_credits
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
        ts.ensure_schema(cur)
        rq.ensure_schema(cur)
        sd.ensure_schema(cur)
        sx.ensure_schema(cur)
        if tp.enabled():
            tp.migrate_all(cur)   # every team gets its roles; nobody's access changes
        cur.execute(
            """CREATE TABLE IF NOT EXISTS integration_settings (
                   username TEXT PRIMARY KEY, calendar_token TEXT, webhook_url TEXT,
                   updated_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc'))"""
        )
        from tender_app.db import schema_cursor
        schema_cursor(cur).execute("CREATE UNIQUE INDEX IF NOT EXISTS integration_settings_token ON integration_settings (calendar_token)")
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


def _member_names(cur, team_id):
    """{username: display name} for the team's members who have set a name, so notes, ratings and documents show
    "Added by Jane Smith" rather than the login email (live test 23 Dec). Members without a name are left out."""
    try:
        cur.execute(
            """SELECT u.username, u.display_name FROM users u JOIN team_members m ON m.username = u.username
               WHERE m.team_id = %s AND COALESCE(TRIM(u.display_name), '') <> ''""",
            (team_id,),
        )
        return {r[0]: r[1].strip() for r in cur.fetchall()}
    except Exception:
        cur.connection.rollback()
        return {}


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
    if team:
        out["supplier_count"] = ts.count(cur, team["id"])
        out["names"] = _member_names(cur, team["id"])
        if out.get("tasks"):
            # phase 4: a request for quote's "Quotes due" task opens that request
            cur.execute("SELECT id, rfq_id FROM team_tasks WHERE team_id = %s AND rfq_id IS NOT NULL", (team["id"],))
            links = dict(cur.fetchall())
            for t in out["tasks"]:
                if links.get(t["id"]):
                    t["rfq_id"] = links[t["id"]]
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


# ── Team suppliers (supplier contacts plan, phase 1) ───────────────────────────────────────────────────────────
# Permissions: "suppliers.view" (everyone in the team by default), "suppliers.edit" (add and change suppliers and
# contacts), "suppliers.manage" (delete, import, export). With TEAM_ROLES off: any member sees, owner/admin/member edit,
# owner/admin manage.
def _sup_team(level):
    if level == "contact":
        return _with_team(write=True, perm="suppliers.contact")
    if level == "manage":
        return _with_team(write=True, admin=True, perm="suppliers.manage")
    if level == "edit":
        return _with_team(write=True, perm="suppliers.edit")
    return _with_team(perm="suppliers.view")


def _sup_can(team):
    return {"edit": _can(team, "suppliers.edit", tm.can_write(team["role"])),
            "manage": _can(team, "suppliers.manage", tm.is_admin(team["role"])),
            "intel": _can(team, "intel.suppliers", True),
            "contact": _can(team, "suppliers.contact", tm.can_write(team["role"])),
            "tasks": _can(team, "tasks.manage", tm.can_write(team["role"])),
            "rfq": _can(team, "rfq.send", tm.can_write(team["role"])),
            "award": _can(team, "rfq.award", tm.is_admin(team["role"]))}


def _sup_profiles(cur, team, raw_ids):
    """The profile ids that belong to someone in the team, or (None, problem)."""
    allowed = {p["id"] for p in ts.team_profiles(cur, team["id"])}
    bad = [i for i in raw_ids if i not in allowed]
    if bad:
        return None, "A company chosen is not one of your team's company profiles."
    return raw_ids, None


def _sup_audit(cur, team, username, action, target, detail=""):
    if tp.enabled():
        tp.audit(cur, team["id"], username, action, target, detail)


@team_bp.get("/api/team/suppliers")
def api_team_suppliers():
    conn, cur, username, team, bad = _sup_team("view")
    if bad:
        return bad
    out = {"ok": True, "suppliers": ts.list_suppliers(cur, team["id"]), "profiles": ts.my_profiles(cur, username),
           "can": _sup_can(team), "limit": ts.MAX_SUPPLIERS, "statuses": list(ts.STATUSES)}
    conn.commit(); cur.close(); conn.close()
    return jsonify(out)


@team_bp.get("/api/team/suppliers/suggested")
@rate_limit(30, 60)
def api_team_suppliers_suggested():
    """Suppliers that won public contracts for the kind of work one of the team's companies does (its profile's own
    words, or the words given in ?words=a,b). Needs the Supplier intelligence permission, as the data comes from there."""
    conn, cur, username, team, bad = _sup_team("view")
    if bad:
        return bad
    if not _can(team, "intel.suppliers", True):
        return _fail(conn, cur, tp.refusal("intel.suppliers", team.get("role_name", "")), 403)
    profiles = ts.team_profiles(cur, team["id"])
    mine = ts.my_profiles(cur, username) or profiles  # your own company first; a member with none gets the team's first
    try:
        pid = int(request.args.get("profile_id") or (mine[0]["id"] if mine else 0))
    except (TypeError, ValueError):
        return _fail(conn, cur, "Choose a company.")
    if pid not in {p["id"] for p in profiles}:
        return _fail(conn, cur, "That company is not one of your team's company profiles.", 404)
    words = ts.clean_words(request.args.get("words")) if request.args.get("words") is not None else None
    out = ts.suggest_for_profile(cur, team["id"], pid, words)
    conn.commit(); cur.close(); conn.close()
    return jsonify(dict({"ok": True}, **out))


@team_bp.get("/api/team/suppliers/by-trade")
@rate_limit(30, 60)
def api_team_suppliers_by_trade():
    """Suppliers that won public contracts for the work typed in ?q= (the trade half of "Add from Supplier
    intelligence"; the name half is /api/suppliers/search). Needs the Supplier intelligence permission."""
    conn, cur, username, team, bad = _sup_team("view")
    if bad:
        return bad
    if not _can(team, "intel.suppliers", True):
        return _fail(conn, cur, tp.refusal("intel.suppliers", team.get("role_name", "")), 403)
    q = (request.args.get("q") or "").strip()[:100]
    from tender_app.place_query import split_trade_place
    trade, place = split_trade_place(q)
    words = ts.trade_words(trade)
    results = ts.trade_search(cur, q) if words else []
    conn.commit(); cur.close(); conn.close()
    return jsonify({"ok": True, "query": q, "words": words, "suppliers": results, "trade": trade, "place": place.label if place else ""})


@team_bp.get("/api/team/suppliers/<int:sid>")
def api_team_supplier_get(sid):
    conn, cur, username, team, bad = _sup_team("view")
    if bad:
        return bad
    s = ts.get_supplier(cur, team["id"], sid)
    conn.commit(); cur.close(); conn.close()
    if not s:
        return _err("Supplier not found.", 404)
    return jsonify({"ok": True, "supplier": s})


def _add_supplier(cur, team, username, body, source="manual", supplier_id=None, contacts=None):
    """(id, None) or (None, (message, code, extra))."""
    sup, problems = ts.clean_supplier(body)
    if problems:
        return None, (problems[0], 400, {"problems": problems})
    ids, perr = _sup_profiles(cur, team, sup.get("profile_ids") or [])
    if perr:
        return None, (perr, 400, {})
    if ts.count(cur, team["id"]) >= ts.MAX_SUPPLIERS:
        return None, (f"Your team list is full ({ts.MAX_SUPPLIERS} suppliers). Delete some first.", 409, {})
    dup = ts.find_duplicate(cur, team["id"], sup["name"], sup.get("company_number") or "")
    if dup and not body.get("allow_duplicate"):
        return None, (f"{dup['name']} is already in your list (same {dup['why']}).", 409, {"duplicate": dup})
    cleaned = []
    given = contacts if contacts is not None else body.get("contacts")
    for c in (given if isinstance(given, list) else [])[: ts.MAX_CONTACTS]:
        cc, cp = ts.clean_contact(c if isinstance(c, dict) else {})
        if cp:
            return None, ("Contact: " + cp[0], 400, {"problems": cp})
        cleaned.append(cc)
    sid = ts.insert_supplier(cur, team["id"], username, sup, source, supplier_id)
    ts.set_profiles(cur, sid, ids)
    for cc in cleaned:
        if not ts.same_contact(cur, sid, cc):
            ts.insert_contact(cur, sid, username, cc)
    _sup_audit(cur, team, username, "supplier.added", sup["name"], source)
    return sid, None


@team_bp.post("/api/team/suppliers")
@csrf_required
@rate_limit(120, 60)
def api_team_supplier_add():
    conn, cur, username, team, bad = _sup_team("edit")
    if bad:
        return bad
    sid, err = _add_supplier(cur, team, username, request.get_json(silent=True) or {})
    if err:
        conn.rollback(); cur.close(); conn.close()
        return jsonify(dict({"ok": False, "error": err[0]}, **err[2])), err[1]
    s = ts.get_supplier(cur, team["id"], sid)
    return _done(conn, cur, {"ok": True, "id": sid, "supplier": s})


@team_bp.post("/api/team/suppliers/from-intel")
@csrf_required
@rate_limit(60, 60)
def api_team_supplier_from_intel():
    """Copy a supplier from Supplier intelligence into the team list, with the contact details on record."""
    conn, cur, username, team, bad = _sup_team("edit")
    if bad:
        return bad
    if not _can(team, "intel.suppliers", True):
        return _fail(conn, cur, tp.refusal("intel.suppliers", team.get("role_name", "")), 403)
    body = request.get_json(silent=True) or {}
    try:
        supplier_id = int(body.get("supplier_id"))
    except (TypeError, ValueError):
        return _fail(conn, cur, "Choose a supplier.")
    found = ts.from_intel(cur, supplier_id)
    if not found:
        return _fail(conn, cur, "That supplier was not found.", 404)
    sup, contacts = found
    sup["profile_ids"] = body.get("profile_ids") or []
    sup["status"] = body.get("status") or "new"
    sup["trades"] = body.get("trades") or []
    sup["allow_duplicate"] = body.get("allow_duplicate")
    sid, err = _add_supplier(cur, team, username, sup, "intel", supplier_id, contacts)
    if err:
        conn.rollback(); cur.close(); conn.close()
        return jsonify(dict({"ok": False, "error": err[0]}, **err[2])), err[1]
    s = ts.get_supplier(cur, team["id"], sid)
    return _done(conn, cur, {"ok": True, "id": sid, "supplier": s})


@team_bp.post("/api/team/suppliers/from-intel-many")
@csrf_required
@rate_limit(20, 60)
def api_team_suppliers_from_intel_many():
    """Put several suppliers from Supplier intelligence in the team list at once, so one email or request can go to all
    of them. One already in the list is not added again: its id comes back. Each supplier gets its own result."""
    conn, cur, username, team, bad = _sup_team("edit")
    if bad:
        return bad
    if not _can(team, "intel.suppliers", True):
        return _fail(conn, cur, tp.refusal("intel.suppliers", team.get("role_name", "")), 403)
    body = request.get_json(silent=True) or {}
    raw = body.get("supplier_ids")
    try:
        wanted = list(dict.fromkeys(int(i) for i in (raw if isinstance(raw, list) else [])))
    except (TypeError, ValueError):
        return _fail(conn, cur, "Choose the suppliers again.")
    if not wanted:
        return _fail(conn, cur, "Choose at least one supplier.")
    if len(wanted) > ts.MAX_INTEL_ADD:
        return _fail(conn, cur, f"Add up to {ts.MAX_INTEL_ADD} suppliers at a time.")
    results, ids = [], []
    for supplier_id in wanted:
        cur.execute("SELECT id FROM team_suppliers WHERE team_id = %s AND supplier_id = %s ORDER BY id LIMIT 1", (team["id"], supplier_id))
        row = cur.fetchone()
        sid, state, error = (row[0] if row else None), "existing", ""
        found = None if sid else ts.from_intel(cur, supplier_id)
        if not sid and not found:
            error = "it was not found"
        elif not sid:
            sup, contacts = found
            sup.update(profile_ids=body.get("profile_ids") or [], status="new", trades=[])
            sid, err = _add_supplier(cur, team, username, sup, "intel", supplier_id, contacts)
            state = "added"
            dup = err[2].get("duplicate") if err else None
            if dup:
                # The same name with another Companies House number is another company: never write to the wrong one.
                other = (ts.get_supplier(cur, team["id"], dup["id"]) or {}).get("company_number") or ""
                if dup["why"] == "name" and other and sup.get("company_number") and other != sup["company_number"]:
                    sid, err = _add_supplier(cur, team, username, dict(sup, allow_duplicate=True), "intel", supplier_id, contacts)
                else:
                    sid, state, err = dup["id"], "existing", None
            if err:
                error = err[0].rstrip(".")
        if sid and sid not in ids:
            ids.append(sid)
        results.append({"supplier_id": supplier_id, "id": sid, "state": state if sid else "failed", "error": error})
    suppliers = [ts.get_supplier(cur, team["id"], i) for i in ids]
    return _done(conn, cur, {"ok": True, "results": results, "suppliers": suppliers})


@team_bp.patch("/api/team/suppliers/<int:sid>")
@csrf_required
def api_team_supplier_update(sid):
    conn, cur, username, team, bad = _sup_team("edit")
    if bad:
        return bad
    if not ts.owned(cur, team["id"], sid):
        return _fail(conn, cur, "Supplier not found.", 404)
    body = request.get_json(silent=True) or {}
    sup, problems = ts.clean_supplier(body, partial=True)
    if problems:
        return _fail(conn, cur, problems[0])
    if "name" in sup or "company_number" in sup:
        cur.execute("SELECT name, company_number FROM team_suppliers WHERE id = %s", (sid,))
        old_name, old_cnum = cur.fetchone()
        dup = ts.find_duplicate(cur, team["id"], sup.get("name", old_name), sup.get("company_number", old_cnum), not_id=sid)
        if dup and not body.get("allow_duplicate"):
            conn.rollback(); cur.close(); conn.close()
            return jsonify({"ok": False, "error": f"{dup['name']} is already in your list (same {dup['why']}).",
                            "duplicate": dup}), 409
    if "profile_ids" in sup:
        ids, perr = _sup_profiles(cur, team, sup.pop("profile_ids"))
        if perr:
            return _fail(conn, cur, perr)
        ts.set_profiles(cur, sid, ids)
    ts.update_supplier(cur, sid, username, sup)
    if "status" in sup:
        _sup_audit(cur, team, username, "supplier.status", ts.get_supplier(cur, team["id"], sid)["name"], sup["status"])
    s = ts.get_supplier(cur, team["id"], sid)
    return _done(conn, cur, {"ok": True, "supplier": s})


@team_bp.delete("/api/team/suppliers/<int:sid>")
@csrf_required
def api_team_supplier_delete(sid):
    conn, cur, username, team, bad = _sup_team("manage")
    if bad:
        return bad
    cur.execute("DELETE FROM team_suppliers WHERE id = %s AND team_id = %s RETURNING name", (sid, team["id"]))
    row = cur.fetchone()
    if not row:
        return _fail(conn, cur, "Supplier not found.", 404)
    # its follow-up tasks stay in Team Tasks, no longer linked
    cur.execute("UPDATE team_tasks SET team_supplier_id = NULL WHERE team_id = %s AND team_supplier_id = %s", (team["id"], sid))
    _sup_audit(cur, team, username, "supplier.deleted", row[0])
    return _done(conn, cur)


@team_bp.post("/api/team/suppliers/<int:sid>/contacts")
@csrf_required
@rate_limit(120, 60)
def api_team_supplier_contact_add(sid):
    conn, cur, username, team, bad = _sup_team("edit")
    if bad:
        return bad
    if not ts.owned(cur, team["id"], sid):
        return _fail(conn, cur, "Supplier not found.", 404)
    c, problems = ts.clean_contact(request.get_json(silent=True) or {})
    if problems:
        return _fail(conn, cur, problems[0])
    if ts.contact_count(cur, sid) >= ts.MAX_CONTACTS:
        return _fail(conn, cur, f"A supplier can have up to {ts.MAX_CONTACTS} contacts.", 409)
    if ts.same_contact(cur, sid, c):
        return _fail(conn, cur, "That contact is already on this supplier.", 409)
    cid = ts.insert_contact(cur, sid, username, c)
    cur.execute("UPDATE team_suppliers SET updated_at = (NOW() AT TIME ZONE 'utc'), updated_by = %s WHERE id = %s",
                (username, sid))
    s = ts.get_supplier(cur, team["id"], sid)
    return _done(conn, cur, {"ok": True, "id": cid, "supplier": s})


@team_bp.patch("/api/team/suppliers/<int:sid>/contacts/<int:cid>")
@csrf_required
def api_team_supplier_contact_update(sid, cid):
    conn, cur, username, team, bad = _sup_team("edit")
    if bad:
        return bad
    if not ts.contact_owned(cur, team["id"], sid, cid):
        return _fail(conn, cur, "Contact not found.", 404)
    c, problems = ts.clean_contact(request.get_json(silent=True) or {}, partial=True)
    if problems:
        return _fail(conn, cur, problems[0])
    ts.update_contact(cur, sid, cid, c)
    if "do_not_contact" in c:
        _sup_audit(cur, team, username, "supplier.do_not_contact", ts.get_supplier(cur, team["id"], sid)["name"], "on" if c["do_not_contact"] else "off")
    s = ts.get_supplier(cur, team["id"], sid)
    return _done(conn, cur, {"ok": True, "supplier": s})


@team_bp.delete("/api/team/suppliers/<int:sid>/contacts/<int:cid>")
@csrf_required
def api_team_supplier_contact_delete(sid, cid):
    conn, cur, username, team, bad = _sup_team("edit")
    if bad:
        return bad
    if not ts.contact_owned(cur, team["id"], sid, cid):
        return _fail(conn, cur, "Contact not found.", 404)
    cur.execute("DELETE FROM team_supplier_contacts WHERE id = %s", (cid,))
    s = ts.get_supplier(cur, team["id"], sid)
    return _done(conn, cur, {"ok": True, "supplier": s})


@team_bp.post("/api/team/suppliers/import")
@csrf_required
@rate_limit(10, 60)
def api_team_supplier_import():
    """A CSV (sent as text). preview=true only checks it. A row whose supplier is already in the list adds its contact
    to that supplier (when new); rows with problems are skipped and reported with their line number."""
    conn, cur, username, team, bad = _sup_team("manage")
    if bad:
        return bad
    body = request.get_json(silent=True) or {}
    rows, file_problems = ts.parse_csv(body.get("csv"))
    if not rows:
        return _fail(conn, cur, file_problems[0] if file_problems else "Nothing to import.")
    ids, perr = _sup_profiles(cur, team, ts.clean_supplier({"profile_ids": body.get("profile_ids") or []}, partial=True)[0]["profile_ids"])
    if perr:
        return _fail(conn, cur, perr)
    preview = bool(body.get("preview"))
    room = ts.MAX_SUPPLIERS - ts.count(cur, team["id"])
    result = {"added": 0, "contacts_added": 0, "merged": 0, "skipped": [], "lines": len(rows)}
    made: dict[str, int] = {}   # name_key / company number -> id, for repeats inside the file
    for r in rows:
        if r["problems"]:
            result["skipped"].append({"line": r["line"], "reason": r["problems"][0]})
            continue
        sup = r["supplier"]
        key = sup.get("company_number") or ts.name_key(sup["name"])
        sid = made.get(key)
        if sid is None:
            dup = ts.find_duplicate(cur, team["id"], sup["name"], sup.get("company_number") or "")
            sid = dup["id"] if dup else None
        if sid is not None:
            if r["contact"] and (sid < 0 or not ts.same_contact(cur, sid, r["contact"])):
                if not preview and ts.contact_count(cur, sid) < ts.MAX_CONTACTS:
                    ts.insert_contact(cur, sid, username, r["contact"])
                result["contacts_added"] += 1
            else:
                result["merged"] += 1
            continue
        if room <= 0:
            result["skipped"].append({"line": r["line"], "reason": f"Your list is full ({ts.MAX_SUPPLIERS} suppliers)."})
            continue
        room -= 1
        if preview:
            made[key] = -r["line"]
        else:
            sid = ts.insert_supplier(cur, team["id"], username, sup, "import")
            ts.set_profiles(cur, sid, ids)
            if r["contact"]:
                ts.insert_contact(cur, sid, username, r["contact"])
            made[key] = sid
        result["added"] += 1
        if r["contact"]:
            result["contacts_added"] += 1
    result["notes"] = file_problems
    if preview:
        conn.rollback(); cur.close(); conn.close()
        return jsonify(dict(result, ok=True, preview=True))
    _sup_audit(cur, team, username, "suppliers.imported", f"{result['added']} suppliers",
               f"{result['contacts_added']} contacts, {len(result['skipped'])} rows skipped")
    return _done(conn, cur, dict(result, ok=True, preview=False))


@team_bp.get("/api/team/suppliers/export.csv")
def api_team_supplier_export():
    conn, cur, username, team, bad = _sup_team("manage")
    if bad:
        return bad
    rows = ts.list_suppliers(cur, team["id"])
    conn.commit(); cur.close(); conn.close()
    stamp = datetime.utcnow().strftime("%Y-%m-%d")
    return Response("\ufeff" + ts.to_csv(rows), mimetype="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="team-suppliers-{stamp}.csv"',
                             "Cache-Control": "no-store"})


# ── Team suppliers, phase 2: emails, the call/note log and the timeline ─────────────────────────────────────────
# Emails go from the signed-in person's own mailbox (Connections › Email, mail_account.py / user_mailer.py), within that
# mailbox's daily limit and at most ts.PER_USER_DAILY supplier emails a day. Needs "suppliers.contact".
_SMTP_FACTORY = None                 # tests put a fake SMTP connection here; None means a real one
_SMTP_PAUSE = um.SEND_PAUSE_SECONDS


def _mail_on():
    return bool((MAIL_CRED_KEY or "").strip())


@team_bp.get("/api/team/suppliers/mail-setup")
def api_team_suppliers_mail_setup():
    """What the email composer needs: the person's own email accounts (no passwords), the templates and the limits."""
    conn, cur, username, team, bad = _sup_team("view")
    if bad:
        return bad
    try:
        accounts = [a for a in ma.public_all(conn, username) if a] if _mail_on() else []
    except Exception:   # noqa: BLE001 - the composer still opens and says to set up an account
        conn.rollback()
        accounts = []
    used = ts.sent_last_day(cur, username)
    out = {"ok": True, "available": _mail_on(), "accounts": accounts, "templates": list(ts.TEMPLATES),
           "fields": list(ts.MERGE_FIELDS), "per_user_daily": ts.PER_USER_DAILY, "sent_today": used,
           "max_bulk": ts.MAX_BULK, "opt_out": ts.opt_out_line("{company}"), "can": _sup_can(team)}
    conn.commit(); cur.close(); conn.close()
    return jsonify(out)


@team_bp.get("/api/team/suppliers/<int:sid>/activity")
def api_team_supplier_activity(sid):
    conn, cur, username, team, bad = _sup_team("view")
    if bad:
        return bad
    if not ts.owned(cur, team["id"], sid):
        return _fail(conn, cur, "Supplier not found.", 404)
    out = {"ok": True, "activity": ts.activity(cur, sid), "follow_ups": ts.follow_ups(cur, team["id"], sid)}
    conn.commit(); cur.close(); conn.close()
    return jsonify(out)


@team_bp.post("/api/team/suppliers/<int:sid>/activity")
@csrf_required
@rate_limit(60, 60)
def api_team_supplier_log(sid):
    """Log a call, WhatsApp, LinkedIn message, meeting, an email sent elsewhere, or a note; optionally with a follow-up
    date, which becomes a Team task linked to the supplier."""
    conn, cur, username, team, bad = _sup_team("contact")
    if bad:
        return bad
    if not ts.owned(cur, team["id"], sid):
        return _fail(conn, cur, "Supplier not found.", 404)
    entry, problems = ts.clean_log(request.get_json(silent=True) or {})
    if problems:
        return _fail(conn, cur, problems[0])
    if entry["contact_id"] is not None and not ts.contact_owned(cur, team["id"], sid, entry["contact_id"]):
        return _fail(conn, cur, "That contact is not at this supplier.")
    due = None
    if entry["follow_up"]:
        due = tm.clean_due(entry["follow_up"])
        if not due:
            return _fail(conn, cur, "The follow-up date is not a real date.")
        if not _can(team, "tasks.manage", tm.can_write(team["role"])):
            return _fail(conn, cur, tp.refusal("tasks.manage", team.get("role_name", "")), 403)
    aid = ts.add_activity(cur, sid, username, entry["kind"], contact_id=entry["contact_id"], direction=entry["direction"],
                          subject=entry["subject"], body=entry["note"], outcome=entry["outcome"])
    task_id = None
    if due:
        cur.execute("SELECT name FROM team_suppliers WHERE id = %s", (sid,))
        task_id = ts.add_follow_up(cur, team["id"], sid, username, ts.follow_up_title(cur.fetchone()[0], entry["follow_up_title"]), due)
        cur.execute("UPDATE team_supplier_activity SET task_id = %s WHERE id = %s", (task_id, aid))
    out = {"ok": True, "id": aid, "task_id": task_id, "activity": ts.activity(cur, sid),
           "follow_ups": ts.follow_ups(cur, team["id"], sid), "supplier": ts.get_supplier(cur, team["id"], sid)}
    return _done(conn, cur, out)


@team_bp.delete("/api/team/suppliers/<int:sid>/activity/<int:aid>")
@csrf_required
def api_team_supplier_log_delete(sid, aid):
    """Remove a logged entry: your own, or anyone's with suppliers.manage. Emails sent from TenderFlow stay on record."""
    conn, cur, username, team, bad = _sup_team("contact")
    if bad:
        return bad
    cur.execute(
        """SELECT a.by_user, a.kind, a.mail_account_id, a.direction FROM team_supplier_activity a JOIN team_suppliers s ON s.id = a.team_supplier_id
           WHERE a.id = %s AND a.team_supplier_id = %s AND s.team_id = %s""",
        (aid, sid, team["id"]),
    )
    row = cur.fetchone()
    if not row:
        return _fail(conn, cur, "That entry was not found.", 404)
    if row[1] == "email" and row[2] is not None and row[3] == "out":
        return _fail(conn, cur, "Emails sent from TenderFlow stay on the timeline.", 409)
    if row[0] != username and not _can(team, "suppliers.manage", tm.is_admin(team["role"])):
        return _fail(conn, cur, "You can only remove entries you added.", 403)
    cur.execute("DELETE FROM team_supplier_activity WHERE id = %s", (aid,))
    out = {"ok": True, "activity": ts.activity(cur, sid), "supplier": ts.get_supplier(cur, team["id"], sid)}
    return _done(conn, cur, out)


# ── Supplier documents with expiry dates (phase 4 extras) ────────────────────────────────────────────────────
# Insurance and accreditations on the supplier card. Seeing them needs suppliers.view; adding, changing and removing
# them needs suppliers.edit. A file is optional (the date alone is useful) and is always served as a download.
def _docs_out(conn, cur, team, sid, extra=None):
    out = {"ok": True, "docs": sd.docs_for(cur, sid, _today()), "supplier": ts.get_supplier(cur, team["id"], sid)}
    out.update(extra or {})
    return _done(conn, cur, out)


def _doc_body():
    """(fields, upload, remove_file) from a multipart form or a JSON body."""
    if request.files or (request.content_type or "").startswith("multipart/"):
        body = request.form.to_dict()
        return body, request.files.get("file"), str(body.get("remove_file") or "") in ("1", "true", "yes")
    body = request.get_json(silent=True) or {}
    return body, None, bool(body.get("remove_file"))


@team_bp.get("/api/team/suppliers/<int:sid>/docs")
def api_team_supplier_docs(sid):
    conn, cur, username, team, bad = _sup_team("view")
    if bad:
        return bad
    if not ts.owned(cur, team["id"], sid):
        return _fail(conn, cur, "Supplier not found.", 404)
    out = {"ok": True, "docs": sd.docs_for(cur, sid, _today()),
           "kinds": [{"key": k, "label": label, "group": g} for k, label, g in sd.KINDS], "limits": sd.LIMITS}
    conn.commit(); cur.close(); conn.close()
    return jsonify(out)


@team_bp.post("/api/team/suppliers/<int:sid>/docs")
@csrf_required
@rate_limit(30, 60)
def api_team_supplier_doc_add(sid):
    conn, cur, username, team, bad = _sup_team("edit")
    if bad:
        return bad
    cur.execute("SELECT name FROM team_suppliers WHERE id = %s AND team_id = %s FOR UPDATE", (sid, team["id"]))
    row = cur.fetchone()
    if not row:
        return _fail(conn, cur, "Supplier not found.", 404)
    body, up, _ = _doc_body()
    d, problems = sd.clean_doc(body)
    if problems:
        return _fail(conn, cur, problems[0])
    f, why = sd.read_upload(up)
    if why:
        return _fail(conn, cur, why)
    n, total = sd.used(cur, sid)
    if n >= sd.MAX_DOCS:
        return _fail(conn, cur, f"A supplier can have up to {sd.MAX_DOCS} documents. Remove old ones first.", 409)
    if f and total + len(f[2]) > sd.MAX_TOTAL_BYTES:
        return _fail(conn, cur, f"This supplier's files together would be over {sd.MAX_TOTAL_BYTES // (1024 * 1024)} MB. "
                                "Remove old files first.", 409)
    did = sd.insert_doc(cur, sid, username, d, f)
    _sup_audit(cur, team, username, "supplier.doc_added", row[0], sd.doc_name(d))
    return _docs_out(conn, cur, team, sid, {"doc_id": did})


@team_bp.patch("/api/team/suppliers/<int:sid>/docs/<int:did>")
@csrf_required
@rate_limit(60, 60)
def api_team_supplier_doc_update(sid, did):
    conn, cur, username, team, bad = _sup_team("edit")
    if bad:
        return bad
    if not ts.owned(cur, team["id"], sid):
        return _fail(conn, cur, "Supplier not found.", 404)
    old = sd.get_doc(cur, sid, did, _today())
    if not old:
        return _fail(conn, cur, "That document was not found.", 404)
    body, up, drop = _doc_body()
    d, problems = sd.clean_doc(body, partial=True)
    if not problems:
        kind = d.get("kind", old["kind"])
        label = d.get("label", old["label"])
        if kind == "other" and not label:
            problems.append("Give the document a name.")
        issued = d.get("issued_on") if "issued_on" in d else sd._as_date(old["issued_on"])
        expires = d.get("expires_on") if "expires_on" in d else sd._as_date(old["expires_on"])
        if issued and expires and expires < issued and not ("issued_on" in d and "expires_on" in d):
            problems.append("The expiry date is before the issue date.")
    if problems:
        return _fail(conn, cur, problems[0])
    f, why = sd.read_upload(up)
    if why:
        return _fail(conn, cur, why)
    if f:
        _, total = sd.used(cur, sid)
        if total - old["size"] + len(f[2]) > sd.MAX_TOTAL_BYTES:
            return _fail(conn, cur, f"This supplier's files together would be over {sd.MAX_TOTAL_BYTES // (1024 * 1024)} MB.", 409)
    sd.update_doc(cur, sid, did, username, d, f, drop_file=drop)
    if "expires_on" in d and str(d["expires_on"] or "") != str(old["expires_on"] or ""):
        cur.execute("SELECT name FROM team_suppliers WHERE id = %s", (sid,))
        _sup_audit(cur, team, username, "supplier.doc_renewed", cur.fetchone()[0],
                   f"{old['name']}: {d['expires_on'].isoformat() if d['expires_on'] else 'no expiry date'}")
    return _docs_out(conn, cur, team, sid)


@team_bp.delete("/api/team/suppliers/<int:sid>/docs/<int:did>")
@csrf_required
def api_team_supplier_doc_delete(sid, did):
    conn, cur, username, team, bad = _sup_team("edit")
    if bad:
        return bad
    if not ts.owned(cur, team["id"], sid):
        return _fail(conn, cur, "Supplier not found.", 404)
    old = sd.get_doc(cur, sid, did, _today())
    if not old:
        return _fail(conn, cur, "That document was not found.", 404)
    cur.execute("DELETE FROM team_supplier_docs WHERE id = %s AND team_supplier_id = %s", (did, sid))
    cur.execute("SELECT name FROM team_suppliers WHERE id = %s", (sid,))
    _sup_audit(cur, team, username, "supplier.doc_removed", cur.fetchone()[0], old["name"])
    return _docs_out(conn, cur, team, sid)


@team_bp.get("/api/team/suppliers/<int:sid>/docs/<int:did>/file")
def api_team_supplier_doc_file(sid, did):
    conn, cur, username, team, bad = _sup_team("view")
    if bad:
        return bad
    f = sd.file_data(cur, sid, did) if ts.owned(cur, team["id"], sid) else None
    conn.commit(); cur.close(); conn.close()
    if not f:
        return _err("That file was not found.", 404)
    return _file_response(f)


# ── Supplier extras: ratings after a job, past awards, replies, AI call (phase 4 extras, 22 Dec 2026) ─────────
# Ratings: seeing them needs suppliers.view; rating a job needs suppliers.contact; you change only your own rating and
# remove your own (or anyone's with suppliers.manage). Past awards: suppliers.view, read only. Replies: the person's
# own mailbox, suppliers.contact. AI call: suppliers.contact plus Growth Studio's own permission and every check of
# its call route (team_supplier_extras.py and growth_bp.place_call say more).
_IMAP_FACTORY = None                 # tests put a fake IMAP connection here; None means a real one


def _ratings_out(cur, team, sid, extra=None):
    rows = sx.ratings_for(cur, sid)
    out = {"ok": True, "ratings": rows, "summary": sx.rating_summary(rows), "jobs": sx.rateable_jobs(cur, team["id"], sid),
           "limits": sx.LIMITS, "supplier": ts.get_supplier(cur, team["id"], sid)}
    out.update(extra or {})
    return out


@team_bp.get("/api/team/suppliers/<int:sid>/ratings")
def api_team_supplier_ratings(sid):
    conn, cur, username, team, bad = _sup_team("view")
    if bad:
        return bad
    if not ts.owned(cur, team["id"], sid):
        return _fail(conn, cur, "Supplier not found.", 404)
    return _done(conn, cur, _ratings_out(cur, team, sid))


def _rating_checks(cur, team, sid, username, r, not_id=0):
    if r["rfq_id"] is not None and not sx.rfq_for_supplier(cur, team["id"], sid, r["rfq_id"]):
        return "That quote request did not go to this supplier."
    if sx.rating_exists(cur, sid, r["rfq_id"], username, not_id):
        return "You have already rated this supplier for that job. Change your rating instead."
    return None


@team_bp.post("/api/team/suppliers/<int:sid>/ratings")
@csrf_required
@rate_limit(30, 60)
def api_team_supplier_rate(sid):
    conn, cur, username, team, bad = _sup_team("contact")
    if bad:
        return bad
    cur.execute("SELECT name FROM team_suppliers WHERE id = %s AND team_id = %s", (sid, team["id"]))
    row = cur.fetchone()
    if not row:
        return _fail(conn, cur, "Supplier not found.", 404)
    r, problems = sx.clean_rating(request.get_json(silent=True) or {})
    if problems:
        return _fail(conn, cur, problems[0])
    why = _rating_checks(cur, team, sid, username, r)
    if why:
        return _fail(conn, cur, why, 409)
    if sx.count_ratings(cur, sid) >= sx.MAX_RATINGS:
        return _fail(conn, cur, f"A supplier can have up to {sx.MAX_RATINGS} ratings.", 409)
    rid = sx.insert_rating(cur, sid, username, r)
    _sup_audit(cur, team, username, "supplier.rated", row[0], f"{sx.overall(r)} out of 5")
    return _done(conn, cur, _ratings_out(cur, team, sid, {"id": rid}))


@team_bp.patch("/api/team/suppliers/<int:sid>/ratings/<int:rid>")
@csrf_required
@rate_limit(30, 60)
def api_team_supplier_rate_edit(sid, rid):
    conn, cur, username, team, bad = _sup_team("contact")
    if bad:
        return bad
    old = sx.get_rating(cur, sid, rid) if ts.owned(cur, team["id"], sid) else None
    if not old:
        return _fail(conn, cur, "That rating was not found.", 404)
    if old["by_user"] != username:
        return _fail(conn, cur, "You can only change your own rating.", 403)
    r, problems = sx.clean_rating(request.get_json(silent=True) or {})
    if problems:
        return _fail(conn, cur, problems[0])
    why = _rating_checks(cur, team, sid, username, r, not_id=rid)
    if why:
        return _fail(conn, cur, why, 409)
    sx.update_rating(cur, rid, r)
    return _done(conn, cur, _ratings_out(cur, team, sid))


@team_bp.delete("/api/team/suppliers/<int:sid>/ratings/<int:rid>")
@csrf_required
def api_team_supplier_rate_delete(sid, rid):
    conn, cur, username, team, bad = _sup_team("contact")
    if bad:
        return bad
    old = sx.get_rating(cur, sid, rid) if ts.owned(cur, team["id"], sid) else None
    if not old:
        return _fail(conn, cur, "That rating was not found.", 404)
    if old["by_user"] != username and not _can(team, "suppliers.manage", tm.is_admin(team["role"])):
        return _fail(conn, cur, "You can only remove your own rating.", 403)
    cur.execute("DELETE FROM team_supplier_ratings WHERE id = %s", (rid,))
    cur.execute("SELECT name FROM team_suppliers WHERE id = %s", (sid,))
    _sup_audit(cur, team, username, "supplier.rating_removed", cur.fetchone()[0], f"by {old['by_user']}")
    return _done(conn, cur, _ratings_out(cur, team, sid))


@team_bp.get("/api/team/suppliers/<int:sid>/awards")
def api_team_supplier_awards(sid):
    """Public contract awards this supplier won (read only)."""
    conn, cur, username, team, bad = _sup_team("view")
    if bad:
        return bad
    s = ts.get_supplier(cur, team["id"], sid)
    if not s:
        return _fail(conn, cur, "Supplier not found.", 404)
    try:
        cur.execute("SET LOCAL statement_timeout = 8000")
        out = sx.past_awards(cur, s)
    except Exception:   # noqa: BLE001 - slow or missing award data: say so, the card still works
        conn.rollback()
        return _fail(conn, cur, "Past awards could not be looked up just now. Try again in a minute.", 503)
    out["ok"] = True
    return _done(conn, cur, out)


@team_bp.get("/api/team/suppliers/replies")
def api_team_supplier_replies_status():
    """When this person's mailbox was last checked for supplier replies."""
    conn, cur, username, team, bad = _sup_team("view")
    if bad:
        return bad
    out = {"ok": True, "available": _mail_on(), "last": sx.last_check(cur, username, team["id"]), "limits": sx.LIMITS}
    return _done(conn, cur, out)


@team_bp.post("/api/team/suppliers/replies/check")
@csrf_required
@rate_limit(6, 60)
def api_team_supplier_replies_check():
    """Read replies to supplier emails from the person's own mailbox (IMAP, read only) into the suppliers' timelines.
    {"auto": true} (the Suppliers tab opening) does nothing if this person checked in the last few minutes."""
    conn, cur, username, team, bad = _sup_team("contact")
    if bad:
        return bad
    body = request.get_json(silent=True) or {}
    if not _mail_on():
        return _done(conn, cur, {"ok": True, "available": False, "found": 0, "checked": 0, "errors": [], "suppliers": []})
    now = datetime.utcnow().replace(microsecond=0)
    if body.get("auto") is True and sx.too_soon(cur, username, team["id"], now):
        return _done(conn, cur, {"ok": True, "available": True, "skipped": True, "found": 0, "checked": 0, "errors": [],
                                 "suppliers": [], "last": sx.last_check(cur, username, team["id"])})
    ws = sx.watched(cur, team["id"], username, _today())
    groups = {}
    for w in ws:
        groups.setdefault(w["account_id"], []).append(w)
    added, errors = [], []
    for acc_id, group in groups.items():
        account = ma.get(conn, username, acc_id)
        if not account:
            errors.append("A mailbox you emailed suppliers from is no longer set up in Connections, so its replies can't be read.")
            continue
        try:
            password = ma.password_for(account, MAIL_CRED_KEY)
            found = sx.fetch_from(account, password, [w["address"] for w in group], min(w["since"] for w in group),
                                  factory=_IMAP_FACTORY)
        except um.MailError as exc:
            errors.append(exc.message)
            continue
        except sx.ReplyError as exc:
            errors.append(f"{account['from_email']}: {exc.message}")
            continue
        for w in group:
            for m in sx.match(found, w):
                if len(added) >= sx.MAX_NEW or sx.already(cur, m["sid"], m["message_id"]):
                    continue
                aid = ts.add_activity(cur, m["sid"], username, "email", contact_id=m["contact_id"], direction="in",
                                      subject=m["subject"], body=m["text"], to_address=w["address"], status="received",
                                      ref=m["message_id"], mail_account_id=acc_id)
                if m["at"] is not None:
                    cur.execute("UPDATE team_supplier_activity SET at = %s WHERE id = %s", (min(m["at"], now), aid))
                added.append(m["sid"])
    sx.note_check(cur, username, team["id"], now, len(added), "; ".join(errors))
    out = {"ok": True, "available": True, "found": len(added), "checked": len(ws), "errors": errors,
           "suppliers": sorted(set(added)), "last": sx.last_check(cur, username, team["id"])}
    return _done(conn, cur, out)


@team_bp.post("/api/team/suppliers/<int:sid>/ai-call")
@csrf_required
@rate_limit(10, 60)
def api_team_supplier_ai_call(sid):
    """Have Outreach's AI phone one of the supplier's contacts (an office landline), e.g. to chase a quote. The call is
    made by Growth Studio's call code with all its checks; it is logged on the supplier's timeline."""
    from tender_app.blueprints import growth_bp as gb
    from tender_app.config import ENABLE_GROWTH_STUDIO
    conn, cur, username, team, bad = _sup_team("contact")
    if bad:
        return bad
    if not ENABLE_GROWTH_STUDIO:
        return _fail(conn, cur, "AI calls are not switched on for this server.", 409)
    if not _can(team, "intel.growth", True):
        return _fail(conn, cur, tp.refusal("intel.growth", team.get("role_name", "")), 403)
    s = ts.get_supplier(cur, team["id"], sid)
    if not s:
        return _fail(conn, cur, "Supplier not found.", 404)
    if s["status"] == "blocked":
        return _fail(conn, cur, "This supplier is marked Blocked, so it can't be called from here.", 409)
    body = request.get_json(silent=True) or {}
    try:
        cid = int(body.get("contact_id"))
    except (TypeError, ValueError):
        cid = 0
    c = next((x for x in s.get("contacts") or [] if x["id"] == cid), None)
    if not c or not (c.get("phone") or "").strip():
        return _fail(conn, cur, "Choose a contact with an office phone number.")
    if c.get("do_not_contact"):
        return _fail(conn, cur, "This contact asked not to be contacted.", 409)
    goal = " ".join(str(body.get("goal") or "").split())
    payload = {"attempt": body.get("attempt"), "number": c["phone"], "buyer": s["name"], "goal": goal,
               "questions": body.get("questions") if isinstance(body.get("questions"), list) else [],
               "instructions": body.get("instructions") or "", "business_line": body.get("business_line"),
               "tps_checked": body.get("tps_checked"), "confirm": body.get("confirm")}
    try:
        res = gb.place_call(conn, username, payload)
    except gb._Http as exc:   # noqa: SLF001 - the call route's own early exit, in the user's words
        return _fail(conn, cur, exc.message, exc.status if exc.status in (400, 402, 403, 409, 422, 429, 502) else 400)
    call = res["call"]
    ts.add_activity(cur, sid, username, "call", contact_id=c["id"], subject="AI call through Outreach",
                    body=goal, ref=f"outreach:{call.get('outreach_id') or call.get('id')}"[:250])
    _sup_audit(cur, team, username, "supplier.ai_called", s["name"], call.get("number_masked") or "")
    out = {"ok": True, "call": call, "mode": res["mode"], "activity": ts.activity(cur, sid),
           "follow_ups": ts.follow_ups(cur, team["id"], sid), "supplier": ts.get_supplier(cur, team["id"], sid)}
    return _done(conn, cur, out)


@team_bp.post("/api/team/suppliers/email")
@csrf_required
@rate_limit(10, 60)
def api_team_suppliers_email():
    """Email one or more suppliers from the person's own mailbox: one email each, to the chosen contact or the main
    contact with an email. {field}s are filled in per supplier, and an opt-out line is added under every email."""
    conn, cur, username, team, bad = _sup_team("contact")
    if bad:
        return bad
    if not _mail_on():
        return _fail(conn, cur, "Sending email is not switched on for this server. Ask your administrator to set MAIL_CRED_KEY.", 409)
    req, problems = ts.clean_email_request(request.get_json(silent=True) or {})
    if problems:
        return _fail(conn, cur, problems[0])
    company = ""
    if req["profile_id"] is not None:
        prof = next((p for p in ts.team_profiles(cur, team["id"]) if p["id"] == req["profile_id"]), None)
        if not prof:
            return _fail(conn, cur, "That company is not one of your team's company profiles.")
        company = prof["name"]
    due = None
    if req["follow_up"]:
        due = tm.clean_due(req["follow_up"])
        if not due:
            return _fail(conn, cur, "The follow-up date is not a real date.")
        if not _can(team, "tasks.manage", tm.can_write(team["role"])):
            return _fail(conn, cur, tp.refusal("tasks.manage", team.get("role_name", "")), 403)
    account = ma.get(conn, username, req["account_id"])
    if not account or not account["verified_at"]:
        return _fail(conn, cur, "Set up your email account in Connections first, then send again.", 409)
    try:
        password = ma.password_for(account, MAIL_CRED_KEY)
    except um.MailError as exc:
        return _fail(conn, cur, exc.message, 409)
    my_name = account.get("from_name") or ""
    items, skipped = [], []
    for r in req["recipients"]:
        s = ts.get_supplier(cur, team["id"], r["supplier_id"])
        if not s:
            skipped.append({"supplier_id": r["supplier_id"], "name": "", "reason": "it is not in your team's list"})
            continue
        c, why = ts.pick_contact(s, r["contact_id"])
        if not c:
            skipped.append({"supplier_id": s["id"], "name": s["name"], "reason": why})
            continue
        vals = ts.merge_values(s, c, company, my_name, req["tender"], req["deadline"])
        vals["contact_name"] = vals["contact_name"] or s["name"]
        subject, miss1 = ts.fill(req["subject"], vals)
        body, miss2 = ts.fill(req["body"], vals)
        missing = [m for m in miss1 + miss2 if m]
        if missing:
            return _fail(conn, cur, "Fill in " + ", ".join(dict.fromkeys(ts.FIELD_LABEL[m] for m in missing)) +
                         ", or take it out of the email.")
        items.append({"key": s["id"], "to": c["email"], "subject": subject[: ts.MAX_SUBJECT],
                      "body": body + ts.opt_out_line(company), "contact_id": c["id"], "name": s["name"]})
    if not items:
        why = "; ".join(f"{x['name'] or 'a supplier'}: {x['reason']}" for x in skipped)
        return _fail(conn, cur, "Nobody could be emailed. " + why + ".")
    room_box = int(account["daily_cap"]) - ma.sent_last_day(conn, username, account["id"])
    room_me = ts.PER_USER_DAILY - ts.sent_last_day(cur, username)
    room = min(room_box, room_me)
    if room <= 0:
        msg = (f"Your limit of {account['daily_cap']} emails a day from {account['from_email']} is used up." if room_box <= 0
               else f"You've sent {ts.PER_USER_DAILY} supplier emails in the last 24 hours, the most allowed.")
        return _fail(conn, cur, msg + " Try again tomorrow.", 429)
    warnings = []
    if len(items) > room:
        warnings.append(f"Only {room} could be sent now because of the daily limit. Send again tomorrow for the rest.")
        for it in items[room:]:
            skipped.append({"supplier_id": it["key"], "name": it["name"], "reason": "the daily limit was reached"})
        items = items[:room]
    sent, failed = [], []
    stopped = None

    def record(item, res):
        nonlocal stopped
        if res["error"] == "not attempted":
            failed.append({"supplier_id": item["key"], "name": item["name"], "reason": "not sent because an earlier email failed"})
            return
        status = "sent" if res["ok"] else "failed"
        aid = ts.add_activity(cur, item["key"], username, "email", contact_id=item["contact_id"], subject=item["subject"],
                              body=item["body"], to_address=item["to"], status=status, error=res["error"] or "",
                              ref=res["message_id"] or "", mail_account_id=account["id"])
        if res["ok"]:
            sent.append({"supplier_id": item["key"], "name": item["name"], "to": item["to"], "activity_id": aid})
        else:
            failed.append({"supplier_id": item["key"], "name": item["name"], "reason": res["error"]})
            if res.get("fatal") and not stopped:
                stopped = res["error"]
        conn.commit()

    um.send_batch(ma.smtp_settings(account), password, items, on_result=record, factory=_SMTP_FACTORY, pause=_SMTP_PAUSE)
    if due:
        for s in sent:
            tid = ts.add_follow_up(cur, team["id"], s["supplier_id"], username, ts.follow_up_title(s["name"]), due)
            cur.execute("UPDATE team_supplier_activity SET task_id = %s WHERE id = %s", (tid, s["activity_id"]))
    if sent:
        _sup_audit(cur, team, username, "suppliers.emailed", f"{len(sent)} supplier{'s' if len(sent) != 1 else ''}",
                   ", ".join(s["name"] for s in sent)[:300])
    conn.commit()
    try:
        ma.note_error(conn, username, stopped, account["id"])
    except Exception:   # noqa: BLE001 - the emails are already recorded
        conn.rollback()
    touched = [ts.get_supplier(cur, team["id"], x["supplier_id"]) for x in sent + failed]
    out = {"ok": bool(sent), "sent": sent, "failed": failed, "skipped": skipped, "warnings": warnings, "stopped": stopped,
           "from": account["from_email"], "suppliers": [s for s in touched if s]}
    if not sent:
        out["error"] = stopped or (failed[0]["reason"] if failed else "Nothing was sent.")
    return _done(conn, cur, out)


# ── Team suppliers, phase 3: requests for quote (team_rfq.py) ────────────────────────────────────────────────────
# "rfq.send" writes, documents and sends requests, reminds, enters a quote received another way, closes and reopens;
# "rfq.award" chooses the quote. Seeing them needs "suppliers.view". With TEAM_ROLES off: owner/admin/member send,
# owner/admin choose. Emails go from the sender's own mailbox, within the same limits as phase 2's supplier emails.
# The supplier's side is /api/quote/<token>* below (no sign-in; the token is the key; allowed by check_auth in server.py).
def _rfq_team(level):
    if level == "award":
        return _with_team(write=True, admin=True, perm="rfq.award")
    if level == "send":
        return _with_team(write=True, perm="rfq.send")
    return _with_team(perm="suppliers.view")


def _base_url():
    try:
        from tender_app.config import APP_BASE_URL
        if APP_BASE_URL:
            return APP_BASE_URL.rstrip("/")
    except Exception:  # noqa: BLE001
        pass
    return request.host_url.rstrip("/")


def _quote_link(token):
    return f"{_base_url()}/quote.html?t={token}"


def _rfq_get(cur, team, rfq_id, lock=False):
    return rq.get(cur, team["id"], rfq_id, lock=lock)


def _rfq_detail(cur, team, rfq):
    rc = rq.recipients(cur, rfq["id"])
    allf = rq.files(cur, rfq["id"], everyone=True)
    for r in rc:
        r["files"] = [f for f in allf if f["recipient_id"] == r["id"]]
    out = rq.rfq_public(rfq)
    out["company"] = rq.profile_name(cur, rfq["profile_id"])
    comparison = rq.compare(rc)
    # whether each supplier's insurance and accreditations are current, for the comparison table
    docs = sd.summaries(cur, sorted({x["team_supplier_id"] for x in comparison if x.get("team_supplier_id")}), _today())
    rates = sx.rating_summaries(cur, sorted({x["team_supplier_id"] for x in comparison if x.get("team_supplier_id")}))
    for x in comparison:
        x["docs"] = docs.get(x.get("team_supplier_id"))
        x["ratings"] = rates.get(x.get("team_supplier_id"))
    bid = None
    if rfq["status"] == "awarded" and rfq["chosen_quote_id"]:
        q = rq.quote_owner(cur, rfq["id"], rfq["chosen_quote_id"])
        if q:
            bid = rq.bid_texts(rfq, q, q["supplier_name"], len(comparison))
    return {"ok": True, "rfq": out, "documents": [f for f in allf if f["recipient_id"] is None], "recipients": rc,
            "comparison": comparison, "can": _sup_can(team), "bid": bid}


def _rfq_out(conn, cur, team, rfq_id, extra=None):
    rfq = _rfq_get(cur, team, rfq_id)
    out = _rfq_detail(cur, team, rfq) if rfq else {"ok": True}
    out.update(extra or {})
    return _done(conn, cur, out)


def _rfq_closed(rfq):
    if rfq["status"] == "awarded":
        return "A quote has been chosen, so this request is finished. Take the choice back to change it."
    if rfq["status"] == "closed":
        return "This request is closed. Reopen it first."
    return ""


def _notify(conn, username, title, body, dedupe):
    try:
        from tender_app.blueprints.messages_bp import post_message
        post_message(conn, username, "task", title, body, action={"type": "team", "label": "Open Team"}, dedupe=dedupe)
    except Exception as e:  # noqa: BLE001 - a notice is never worth failing the action for
        print("rfq notice not posted:", e)


@team_bp.get("/api/team/rfqs")
def api_team_rfqs():
    conn, cur, username, team, bad = _rfq_team("view")
    if bad:
        return bad
    out = {"ok": True, "rfqs": rq.list_rfqs(cur, team["id"]), "can": _sup_can(team), "profiles": ts.my_profiles(cur, username),
           "limits": {"max_files": rq.MAX_FILES, "max_file_mb": rq.MAX_FILE_BYTES // (1024 * 1024),
                      "max_total_mb": rq.MAX_TOTAL_BYTES // (1024 * 1024), "accept": rq.FILE_ACCEPT, "max_lines": rq.MAX_LINES,
                      "max_bulk": ts.MAX_BULK},
           "default_subject": rq.DEFAULT_SUBJECT, "default_message": rq.DEFAULT_MESSAGE,
           "reminder_subject": rq.REMINDER_SUBJECT, "reminder_message": rq.REMINDER_MESSAGE,
           "currencies": list(rq.CURRENCIES), "vat_bases": [{"id": k, "label": rq.VAT_LABEL[k]} for k in rq.VAT_BASES],
           "tenders": rq.tender_options(cur, team["id"], username),
           "ai_scope_cost": CREDIT_COST_RFQ_SCOPE, "auto_remind_days": list(rq.AUTO_REMIND_DAYS)}
    conn.commit(); cur.close(); conn.close()
    return jsonify(out)


def _rfq_tender(cur, team, username, r):
    """A request may only be linked to a tender in the team's or the person's own pipeline. Returns a problem or ''."""
    key = r.get("tender_key")
    if not key:
        return ""
    found = [t for t in rq.tender_options(cur, team["id"], username) if t["key"] == key]
    if not found:
        return "Choose the tender from your pipeline, or leave it empty."
    if not r.get("tender_ref"):
        r["tender_ref"] = found[0]["title"][: rq.MAX_REF]
    return ""


def _rfq_sync(cur, team, rfq_id, username):
    """The request's "Quotes due" task follows its state (team_rfq.sync_task)."""
    rq.sync_task(cur, rq.get(cur, team["id"], rfq_id), username)


@team_bp.post("/api/team/rfqs")
@csrf_required
@rate_limit(30, 60)
def api_team_rfq_create():
    conn, cur, username, team, bad = _rfq_team("send")
    if bad:
        return bad
    r, problems = rq.clean_rfq(request.get_json(silent=True) or {})
    if problems:
        return _fail(conn, cur, problems[0])
    if r["profile_id"] is not None:
        _, why = _sup_profiles(cur, team, [r["profile_id"]])
        if why:
            return _fail(conn, cur, why)
    why = _rfq_tender(cur, team, username, r)
    if why:
        return _fail(conn, cur, why)
    if rq.count(cur, team["id"]) >= rq.MAX_RFQS:
        return _fail(conn, cur, f"Your team has {rq.MAX_RFQS} requests for quote, the most allowed. Delete old drafts first.", 409)
    rid = rq.create(cur, team["id"], username, r)
    _sup_audit(cur, team, username, "rfq.created", r["title"])
    return _rfq_out(conn, cur, team, rid, {"id": rid})


@team_bp.get("/api/team/rfqs/<int:rfq_id>")
def api_team_rfq_get(rfq_id):
    conn, cur, username, team, bad = _rfq_team("view")
    if bad:
        return bad
    rfq = _rfq_get(cur, team, rfq_id)
    if not rfq:
        return _fail(conn, cur, "That request for quote was not found.", 404)
    out = _rfq_detail(cur, team, rfq)
    conn.commit(); cur.close(); conn.close()
    return jsonify(out)


@team_bp.patch("/api/team/rfqs/<int:rfq_id>")
@csrf_required
@rate_limit(60, 60)
def api_team_rfq_update(rfq_id):
    conn, cur, username, team, bad = _rfq_team("send")
    if bad:
        return bad
    rfq = _rfq_get(cur, team, rfq_id, lock=True)
    if not rfq:
        return _fail(conn, cur, "That request for quote was not found.", 404)
    body = request.get_json(silent=True) or {}
    # linking the request to a tender is allowed at any time (a chosen price can still be taken into the bid)
    why = "" if body and set(body) <= {"tender_key", "tender_ref"} else _rfq_closed(rfq)
    if why:
        return _fail(conn, cur, why, 409)
    r, problems = rq.clean_rfq(body, partial=True)
    if problems:
        return _fail(conn, cur, problems[0])
    if r.get("profile_id") is not None:
        _, why = _sup_profiles(cur, team, [r["profile_id"]])
        if why:
            return _fail(conn, cur, why)
    why = _rfq_tender(cur, team, username, r)
    if why:
        return _fail(conn, cur, why)
    rq.update(cur, rfq_id, r)
    _rfq_sync(cur, team, rfq_id, username)
    return _rfq_out(conn, cur, team, rfq_id)


@team_bp.delete("/api/team/rfqs/<int:rfq_id>")
@csrf_required
def api_team_rfq_delete(rfq_id):
    """A draft: anyone who may send requests. One already sent (its quotes go too): suppliers.manage only."""
    conn, cur, username, team, bad = _rfq_team("send")
    if bad:
        return bad
    rfq = _rfq_get(cur, team, rfq_id, lock=True)
    if not rfq:
        return _fail(conn, cur, "That request for quote was not found.", 404)
    if rfq["status"] != "draft" and not _can(team, "suppliers.manage", tm.is_admin(team["role"])):
        return _fail(conn, cur, "Only a draft can be deleted. Close the request instead, or ask an admin.", 403)
    cur.execute("DELETE FROM team_tasks WHERE rfq_id = %s AND team_id = %s", (rfq_id, team["id"]))
    cur.execute("DELETE FROM team_rfqs WHERE id = %s", (rfq_id,))
    _sup_audit(cur, team, username, "rfq.deleted", rfq["title"])
    return _done(conn, cur, {"ok": True})


@team_bp.post("/api/team/rfqs/<int:rfq_id>/files")
@csrf_required
@rate_limit(30, 60)
def api_team_rfq_files_add(rfq_id):
    """Add requirement documents (form field "file", one or more). Each is checked on its own; the good ones are kept."""
    conn, cur, username, team, bad = _rfq_team("send")
    if bad:
        return bad
    rfq = _rfq_get(cur, team, rfq_id, lock=True)
    if not rfq:
        return _fail(conn, cur, "That request for quote was not found.", 404)
    why = _rfq_closed(rfq)
    if why:
        return _fail(conn, cur, why, 409)
    ups = [u for u in request.files.getlist("file") if u and u.filename]
    if not ups:
        return _fail(conn, cur, "Choose a file to add.")
    n, total = rq.files_used(cur, rfq_id)
    added, problems = [], []
    for up in ups:
        name, ctype, why = rq.clean_filename(up.filename)
        if why:
            problems.append(f"{up.filename}: {why}")
            continue
        data = up.read(rq.MAX_FILE_BYTES + 1)
        if not data:
            problems.append(f"{name}: the file is empty.")
            continue
        if len(data) > rq.MAX_FILE_BYTES:
            problems.append(f"{name}: it is over {rq.MAX_FILE_BYTES // (1024 * 1024)} MB. Split it, or add a ZIP of smaller parts.")
            continue
        if n >= rq.MAX_FILES:
            problems.append(f"{name}: a request can have up to {rq.MAX_FILES} documents.")
            continue
        if total + len(data) > rq.MAX_TOTAL_BYTES:
            problems.append(f"{name}: the documents together would be over {rq.MAX_TOTAL_BYTES // (1024 * 1024)} MB.")
            continue
        rq.add_file(cur, rfq_id, name, ctype, data, username)
        n += 1
        total += len(data)
        added.append(name)
    if not added:
        return _fail(conn, cur, problems[0] if problems else "No file was added.")
    cur.execute("UPDATE team_rfqs SET updated_at = NOW() AT TIME ZONE 'utc' WHERE id = %s", (rfq_id,))
    return _rfq_out(conn, cur, team, rfq_id, {"added": added, "problems": problems})


@team_bp.delete("/api/team/rfqs/<int:rfq_id>/files/<int:fid>")
@csrf_required
def api_team_rfq_file_delete(rfq_id, fid):
    conn, cur, username, team, bad = _rfq_team("send")
    if bad:
        return bad
    rfq = _rfq_get(cur, team, rfq_id, lock=True)
    if not rfq:
        return _fail(conn, cur, "That request for quote was not found.", 404)
    why = _rfq_closed(rfq)
    if why:
        return _fail(conn, cur, why, 409)
    cur.execute("DELETE FROM team_rfq_files WHERE id = %s AND rfq_id = %s AND recipient_id IS NULL", (fid, rfq_id))
    if not cur.rowcount:
        return _fail(conn, cur, "That document was not found. A supplier's own files can't be removed.", 404)
    return _rfq_out(conn, cur, team, rfq_id)


def _file_response(f):
    from io import BytesIO
    from flask import send_file
    resp = send_file(BytesIO(f["data"]), as_attachment=True, download_name=f["name"], mimetype=f["type"] or "application/octet-stream")
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["Cache-Control"] = "private, no-store"
    return resp


@team_bp.get("/api/team/rfqs/<int:rfq_id>/files/<int:fid>")
def api_team_rfq_file_get(rfq_id, fid):
    conn, cur, username, team, bad = _rfq_team("view")
    if bad:
        return bad
    rfq = _rfq_get(cur, team, rfq_id)
    f = rq.file_data(cur, rfq_id, fid) if rfq else None
    conn.commit(); cur.close(); conn.close()
    if not f:
        return _err("That file was not found.", 404)
    return _file_response(f)


def _mailbox(conn, cur, username, account_id):
    """(account, password, None) or (None, None, response)."""
    if not _mail_on():
        return None, None, _fail(conn, cur, "Sending email is not switched on for this server. Ask your administrator to set MAIL_CRED_KEY.", 409)
    account = ma.get(conn, username, account_id)
    if not account or not account["verified_at"]:
        return None, None, _fail(conn, cur, "Set up your email account in Connections first, then send again.", 409)
    try:
        return account, ma.password_for(account, MAIL_CRED_KEY), None
    except um.MailError as exc:
        return None, None, _fail(conn, cur, exc.message, 409)


def _room(conn, cur, username, account):
    """(how many emails may go now, message when none)."""
    room_box = int(account["daily_cap"]) - ma.sent_last_day(conn, username, account["id"])
    room_me = ts.PER_USER_DAILY - ts.sent_last_day(cur, username)
    room = min(room_box, room_me)
    msg = ""
    if room <= 0:
        msg = (f"Your limit of {account['daily_cap']} emails a day from {account['from_email']} is used up." if room_box <= 0
               else f"You've sent {ts.PER_USER_DAILY} supplier emails in the last 24 hours, the most allowed.") + " Try again tomorrow."
    return room, msg


def _rfq_values(rfq, s, c, company, my_name):
    vals = ts.merge_values(s, c, company, my_name, rfq["title"], rq.long_date(rfq["deadline"]))
    vals["contact_name"] = vals["contact_name"] or s["name"]
    return vals


def _rfq_mail(conn, cur, username, team, rfq, account, password, items, reminder=False):
    """Send prepared items ({rid, sid, name, contact_id, to, subject, body}); record each on the request and the supplier's
    timeline. Returns (sent, failed, stopped)."""
    sent, failed = [], []
    stopped = None

    def record(item, res):
        nonlocal stopped
        if res["error"] == "not attempted":
            failed.append({"supplier_id": item["sid"], "name": item["name"], "reason": "not sent because an earlier email failed"})
            return
        if reminder:
            if res["ok"]:
                cur.execute("UPDATE team_rfq_recipients SET reminded_at = NOW() AT TIME ZONE 'utc' WHERE id = %s", (item["rid"],))
        else:
            rq.mark_sent(cur, item["rid"], res["ok"], res["error"] or "", username, item["contact_id"], item["to"])
        ts.add_activity(cur, item["sid"], username, "email", contact_id=item["contact_id"], subject=item["subject"],
                        body=item["body"], to_address=item["to"], status="sent" if res["ok"] else "failed",
                        error=res["error"] or "", ref=res["message_id"] or "", mail_account_id=account["id"])
        if res["ok"]:
            sent.append({"supplier_id": item["sid"], "name": item["name"], "to": item["to"]})
        else:
            failed.append({"supplier_id": item["sid"], "name": item["name"], "reason": res["error"]})
            if res.get("fatal") and not stopped:
                stopped = res["error"]
        conn.commit()

    um.send_batch(ma.smtp_settings(account), password,
                  [{"key": it["rid"], "to": it["to"], "subject": it["subject"], "body": it["body"], **it} for it in items],
                  on_result=record, factory=_SMTP_FACTORY, pause=_SMTP_PAUSE)
    try:
        ma.note_error(conn, username, stopped, account["id"])
    except Exception:   # noqa: BLE001 - the emails are already recorded
        conn.rollback()
    return sent, failed, stopped


def _today():
    return datetime.utcnow().date()


@team_bp.post("/api/team/rfqs/<int:rfq_id>/send")
@csrf_required
@rate_limit(10, 60)
def api_team_rfq_send(rfq_id):
    """Email the request to suppliers: one email each, from the person's own mailbox, each with its own private link."""
    conn, cur, username, team, bad = _rfq_team("send")
    if bad:
        return bad
    rfq = _rfq_get(cur, team, rfq_id, lock=True)
    if not rfq:
        return _fail(conn, cur, "That request for quote was not found.", 404)
    why = _rfq_closed(rfq)
    if why:
        return _fail(conn, cur, why, 409)
    if rfq["deadline"] and rfq["deadline"] < _today():
        return _fail(conn, cur, "The reply-by date has passed. Change it before sending.")
    if not (rfq["scope"].strip() or rfq["lines"] or rq.files_used(cur, rfq_id)[0]):
        return _fail(conn, cur, "Describe the work, add price lines or attach a document before sending, so suppliers know what to price.")
    req, problems = rq.clean_send(request.get_json(silent=True) or {}, ts.MAX_BULK)
    if problems:
        return _fail(conn, cur, problems[0])
    account, password, bad = _mailbox(conn, cur, username, req["account_id"])
    if bad:
        return bad
    company = rq.profile_name(cur, rfq["profile_id"])
    my_name = account.get("from_name") or ""
    items, skipped = [], []
    for r in req["recipients"]:
        s = ts.get_supplier(cur, team["id"], r["supplier_id"])
        if not s:
            skipped.append({"supplier_id": r["supplier_id"], "name": "", "reason": "it is not in your team's list"})
            continue
        have = rq.recipient_for_supplier(cur, rfq_id, s["id"])
        if have and have["status"] not in ("pending", "failed", "manual") and not have["revoked"]:
            skipped.append({"supplier_id": s["id"], "name": s["name"], "reason": "already asked (use Remind to send it again)"})
            continue
        c, why = ts.pick_contact(s, r["contact_id"])
        if not c:
            skipped.append({"supplier_id": s["id"], "name": s["name"], "reason": why})
            continue
        vals = _rfq_values(rfq, s, c, company, my_name)
        subject, m1 = ts.fill(req["subject"], vals)
        body, m2 = ts.fill(req["message"], vals)
        missing = [m for m in m1 + m2 if m]
        if missing:
            return _fail(conn, cur, "Fill in " + ", ".join(dict.fromkeys(ts.FIELD_LABEL[m] for m in missing)) +
                         ", or take it out of the email.")
        items.append({"sid": s["id"], "name": s["name"], "contact_id": c["id"], "to": c["email"], "have": have,
                      "subject": subject[: ts.MAX_SUBJECT], "body": body})
    if not items:
        return _fail(conn, cur, "Nobody could be asked. " + "; ".join(f"{x['name'] or 'a supplier'}: {x['reason']}" for x in skipped) + ".")
    room, msg = _room(conn, cur, username, account)
    if room <= 0:
        return _fail(conn, cur, msg, 429)
    warnings = []
    if len(items) > room:
        warnings.append(f"Only {room} could be sent now because of the daily limit. Send again tomorrow for the rest.")
        skipped += [{"supplier_id": it["sid"], "name": it["name"], "reason": "the daily limit was reached"} for it in items[room:]]
        items = items[:room]
    for it in items:
        rc = it.pop("have") or rq.add_recipient(cur, rfq_id, it["sid"], it["contact_id"], it["to"])
        it["rid"] = rc["id"]
        it["body"] = rq.put_link(it["body"], _quote_link(rc["token"])) + ts.opt_out_line(company)
    conn.commit()
    sent, failed, stopped = _rfq_mail(conn, cur, username, team, rfq, account, password, items)
    if sent:
        if rfq["status"] == "draft":
            rq.set_status(cur, rfq_id, "sent")
        _rfq_sync(cur, team, rfq_id, username)
        _sup_audit(cur, team, username, "rfq.sent", rfq["title"], ", ".join(s["name"] for s in sent)[:300])
    extra = {"sent": sent, "failed": failed, "skipped": skipped, "warnings": warnings, "stopped": stopped,
             "from": account["from_email"]}
    if not sent:
        extra["ok"] = False
        extra["error"] = stopped or (failed[0]["reason"] if failed else "Nothing was sent.")
    return _rfq_out(conn, cur, team, rfq_id, extra)


def _remind_items(cur, team, rfq, targets, account, subject_t, message_t, link_for):
    """The reminder emails for these recipients: (items, skipped, problem). Used by Remind and the automatic reminder."""
    company = rq.profile_name(cur, rfq["profile_id"])
    items, skipped = [], []
    for r in targets[: ts.MAX_BULK]:
        s = ts.get_supplier(cur, team["id"], r["team_supplier_id"])
        c, why = ts.pick_contact(s, r["contact_id"]) if s else (None, "it is not in your team's list")
        if not c and s and r["contact_id"] is not None:
            c, why = ts.pick_contact(s, None)
        if not c:
            skipped.append({"supplier_id": r["team_supplier_id"], "name": r["supplier_name"], "reason": why})
            continue
        vals = _rfq_values(rfq, s, c, company, account.get("from_name") or "")
        subject, m1 = ts.fill(subject_t, vals)
        text, m2 = ts.fill(message_t, vals)
        missing = [m for m in m1 + m2 if m]
        if missing:
            return [], skipped, ("Fill in " + ", ".join(dict.fromkeys(ts.FIELD_LABEL[m] for m in missing)) +
                                 ", or take it out of the email.")
        items.append({"rid": r["id"], "sid": s["id"], "name": s["name"], "contact_id": c["id"], "to": c["email"],
                      "subject": subject[: ts.MAX_SUBJECT],
                      "body": rq.put_link(text, link_for(r["token"])) + ts.opt_out_line(company)})
    return items, skipped, ""


@team_bp.post("/api/team/rfqs/<int:rfq_id>/remind")
@csrf_required
@rate_limit(10, 60)
def api_team_rfq_remind(rfq_id):
    """Send the link again to suppliers that were asked and have not answered (all of them, or recipient_ids)."""
    conn, cur, username, team, bad = _rfq_team("send")
    if bad:
        return bad
    rfq = _rfq_get(cur, team, rfq_id, lock=True)
    if not rfq:
        return _fail(conn, cur, "That request for quote was not found.", 404)
    why = _rfq_closed(rfq) or ("" if rfq["status"] == "sent" else "Send the request first.")
    if why:
        return _fail(conn, cur, why, 409)
    if rfq["deadline"] and rfq["deadline"] < _today():
        return _fail(conn, cur, "The reply-by date has passed. Move it later first if you still want prices.")
    body = request.get_json(silent=True) or {}
    acc, ok = rq._int_or_none(body.get("account_id"))
    if not ok:
        return _fail(conn, cur, "Choose the email account to send from.")
    only = {int(x) for x in body.get("recipient_ids") or [] if str(x).isdigit()} if isinstance(body.get("recipient_ids"), list) else set()
    subject_t = rq._one_line(body.get("subject"), 200) or rq.REMINDER_SUBJECT
    message_t = rq._text(body.get("message"), rq.MAX_MESSAGE) or rq.REMINDER_MESSAGE
    targets = [r for r in rq.recipients(cur, rfq_id, with_token=True)
               if r["status"] in ("sent", "opened") and not r["revoked"] and (not only or r["id"] in only)]
    if not targets:
        return _fail(conn, cur, "Everyone asked has answered, so there is nobody to remind.")
    account, password, bad = _mailbox(conn, cur, username, acc)
    if bad:
        return bad
    items, skipped, why = _remind_items(cur, team, rfq, targets, account, subject_t, message_t, _quote_link)
    if why:
        return _fail(conn, cur, why)
    if not items:
        return _fail(conn, cur, "Nobody could be reminded. " + "; ".join(f"{x['name']}: {x['reason']}" for x in skipped) + ".")
    room, msg = _room(conn, cur, username, account)
    if room <= 0:
        return _fail(conn, cur, msg, 429)
    warnings = []
    if len(items) > room:
        warnings.append(f"Only {room} could be sent now because of the daily limit.")
        skipped += [{"supplier_id": it["sid"], "name": it["name"], "reason": "the daily limit was reached"} for it in items[room:]]
        items = items[:room]
    sent, failed, stopped = _rfq_mail(conn, cur, username, team, rfq, account, password, items, reminder=True)
    extra = {"sent": sent, "failed": failed, "skipped": skipped, "warnings": warnings, "stopped": stopped}
    if not sent:
        extra["ok"] = False
        extra["error"] = stopped or (failed[0]["reason"] if failed else "Nothing was sent.")
    return _rfq_out(conn, cur, team, rfq_id, extra)


@team_bp.post("/api/team/rfqs/<int:rfq_id>/auto-remind")
@csrf_required
@rate_limit(30, 60)
def api_team_rfq_auto_remind(rfq_id):
    """Switch the automatic reminder on ({days, account_id}: that many days before the reply-by date, from the person's own
    mailbox, to suppliers who have not answered) or off ({days: 0})."""
    conn, cur, username, team, bad = _rfq_team("send")
    if bad:
        return bad
    rfq = _rfq_get(cur, team, rfq_id, lock=True)
    if not rfq:
        return _fail(conn, cur, "That request for quote was not found.", 404)
    days, acc, why = rq.clean_auto_remind(request.get_json(silent=True) or {})
    if why:
        return _fail(conn, cur, why)
    if days:
        why = _rfq_closed(rfq)
        if why:
            return _fail(conn, cur, why, 409)
        if not rfq["deadline"]:
            return _fail(conn, cur, "Set a reply-by date first: the reminder goes a few days before it.")
        if rfq["deadline"] < _today():
            return _fail(conn, cur, "The reply-by date has passed. Move it later first.")
        if not _mail_on():
            return _fail(conn, cur, "Sending email is not switched on for this server. Ask your administrator to set MAIL_CRED_KEY.", 409)
        account = ma.get(conn, username, acc)
        if not account or not account["verified_at"]:
            return _fail(conn, cur, "Choose one of your own email accounts that is set up in Connections.", 409)
    rq.set_auto_remind(cur, rfq_id, days, username, acc, _base_url() if days else "")
    _sup_audit(cur, team, username, "rfq.auto_remind", rfq["title"], f"{days} days before" if days else "off")
    return _rfq_out(conn, cur, team, rfq_id)


@require_credits(CREDIT_COST_RFQ_SCOPE, "rfq_scope_draft", lambda: _get_db())
def _charged_scope_draft(system, user):
    """The only place the scope draft costs credits. Raising makes require_credits refund them."""
    from server import AIServiceError, call_chat_json
    try:
        return rq.clean_ai_scope(call_chat_json(system, user, max_tokens=1800, temperature=0.3))
    except AIServiceError as exc:
        status = exc.status_code if isinstance(exc.status_code, int) and 400 <= exc.status_code < 600 else 502
        raise _ScopeFailed(str(exc), status) from exc
    except ValueError as exc:  # no API key, or a reply with no scope in it
        raise _ScopeFailed(str(exc), 502) from exc


class _ScopeFailed(Exception):
    def __init__(self, message, status):
        super().__init__(message)
        self.message = message
        self.status = status


@team_bp.post("/api/team/rfqs/ai-scope")
@csrf_required
@rate_limit(10, 60)
def api_team_rfq_ai_scope():
    """A first draft of the scope and price lines for one package of work, from the linked tender's saved Summary.
    {tender_key, title, site, notes} -> {scope, lines, check}. Returned, not saved: the person reads it, edits it, saves.
    Charged CREDIT_COST_RFQ_SCOPE only when a draft comes back."""
    conn, cur, username, team, bad = _rfq_team("send")
    if bad:
        return bad
    body = request.get_json(silent=True) or {}
    title = rq._one_line(body.get("title"), rq.MAX_TITLE)
    key = rq._one_line(body.get("tender_key"), 200)
    if not title:
        return _fail(conn, cur, "Give the request a title first, for example \"Scaffolding for the school roof\": the draft is for that package.")
    options = {o["key"]: o["title"] for o in rq.tender_options(cur, team["id"], username)}
    if not key or key not in options:
        return _fail(conn, cur, "Choose the tender from your pipeline first: the draft is written from its Summary.")
    summary = rq.summary_for(cur, team["id"], username, key, options[key])
    conn.commit(); cur.close(); conn.close()
    if not summary:
        return _err("This tender has no Summary yet. Open the tender, run its Summary, then draft the scope again. "
                    "You have not been charged.", 409)
    system, user = rq.scope_prompt(title, rq._one_line(body.get("site"), rq.MAX_SITE), options[key], summary,
                                   rq._text(body.get("notes"), 800))
    try:
        out = _charged_scope_draft(system, user)
    except _ScopeFailed as exc:
        return _err(f"The AI draft failed and you have not been charged: {exc.message}", exc.status)
    if isinstance(out, tuple):  # require_credits answered itself: not enough credits, or a viewer account
        return out
    return jsonify({"ok": True, **out, "cost": CREDIT_COST_RFQ_SCOPE})


# ---- the automatic reminder job -------------------------------------------------------------------------------------

AUTO_REMIND_EVERY = 3600          # seconds between runs
AUTO_REMIND_GAP = timedelta(hours=20)   # a supplier reminded by hand this recently is not reminded again


def _team_for(cur, username, team_id):
    """The person's team with their permissions, as _with_team builds it, or None if they left this team."""
    team = tm.membership(cur, username) if username else None
    if not team or team["id"] != team_id:
        return None
    if tp.enabled():
        access = tp.member_access(cur, username)
        team["perms"] = access["perms"] if access else set()
        team["role_name"] = access["role_name"] if access else team["role"]
    return team


def _auto_remind_one(conn, cur, rfq_id, claim, now):
    """Send one request's automatic reminder. Returns the note shown on the request."""
    username = claim["username"]
    team = _team_for(cur, username, claim["team_id"])
    if not team:
        return rq.auto_remind_text(0, 0, 0, f"{username} is no longer in the team.")
    if not _sup_can(team)["rfq"]:
        return rq.auto_remind_text(0, 0, 0, f"{username} may no longer send requests for quote.")
    rfq = rq.get(cur, team["id"], rfq_id)
    if not _mail_on():
        return rq.auto_remind_text(0, 0, 0, "sending email is not switched on for this server.")
    account = ma.get(conn, username, claim["account_id"])
    if not account or not account["verified_at"]:
        return rq.auto_remind_text(0, 0, 0, "the email account it was to go from is no longer set up.")
    try:
        password = ma.password_for(account, MAIL_CRED_KEY)
    except um.MailError as exc:
        return rq.auto_remind_text(0, 0, 0, exc.message)
    recent = now - AUTO_REMIND_GAP
    targets = []
    for r in rq.recipients(cur, rfq_id, with_token=True):
        if r["status"] not in ("sent", "opened") or r["revoked"]:
            continue
        if r["reminded_at"] and datetime.fromisoformat(r["reminded_at"]) > recent:
            continue
        targets.append(r)
    if not targets:
        return "Not needed: everyone asked had answered or was just reminded."
    base = (claim["base"] or "").rstrip("/")
    if not base:
        try:
            from tender_app.config import APP_BASE_URL
            base = (APP_BASE_URL or "").rstrip("/")
        except Exception:  # noqa: BLE001
            base = ""
    if not base:
        return rq.auto_remind_text(0, 0, 0, "the site address for the suppliers' links is not known.")
    items, skipped, why = _remind_items(cur, team, rfq, targets, account, rq.REMINDER_SUBJECT, rq.REMINDER_MESSAGE,
                                        lambda token: f"{base}/quote.html?t={token}")
    if why:
        return rq.auto_remind_text(0, 0, 0, why)
    if not items:
        return rq.auto_remind_text(0, len(skipped), 0, "nobody could be reminded (" +
                                   "; ".join(f"{x['name']}: {x['reason']}" for x in skipped)[:200] + ").")
    room, msg = _room(conn, cur, username, account)
    if room <= 0:
        return rq.auto_remind_text(0, 0, 0, msg)
    if len(items) > room:
        skipped += items[room:]
        items = items[:room]
    sent, failed, stopped = _rfq_mail(conn, cur, username, team, rfq, account, password, items, reminder=True)
    if sent:
        _sup_audit(cur, team, username, "rfq.auto_reminded", rfq["title"], ", ".join(s["name"] for s in sent)[:300])
    why = "" if sent else (stopped or (failed[0]["reason"] if failed else "nothing was sent."))
    return rq.auto_remind_text(len(sent), len(skipped), len(failed), why)


def run_auto_reminders(today=None, now=None):
    """One run: every request whose reminder day has come. Each is claimed before sending, so no supplier is reminded
    twice by two workers or two runs; a failure is noted on the request instead of retried."""
    now = now or datetime.utcnow()
    today = today or now.date()
    conn = _db()
    cur = conn.cursor()
    done = 0
    try:
        for rfq_id in rq.due_auto_reminders(cur, today):
            claim = rq.claim_auto_reminder(cur, rfq_id, today)
            conn.commit()
            if not claim:
                continue
            try:
                note = _auto_remind_one(conn, cur, rfq_id, claim, now)
            except Exception as exc:  # noqa: BLE001 - one bad request never stops the others
                conn.rollback()
                note = rq.auto_remind_text(0, 0, 0, f"an error happened ({type(exc).__name__}). Use Remind to send it.")
                print(f"[RFQ reminders] request {rfq_id}: {exc}")
            rq.note_auto_reminder(cur, rfq_id, note)
            conn.commit()
            done += 1
    finally:
        cur.close()
        conn.close()
    return done


def start_auto_reminders(first_wait=120):
    """A background thread that runs run_auto_reminders every AUTO_REMIND_EVERY seconds."""
    def _loop():
        threading.Event().wait(first_wait)
        while True:
            try:
                n = run_auto_reminders()
                if n:
                    print(f"[RFQ reminders] {n} request(s) handled")
            except Exception as exc:  # noqa: BLE001
                print(f"[RFQ reminders] run failed: {exc}")
            threading.Event().wait(AUTO_REMIND_EVERY)

    threading.Thread(target=_loop, daemon=True, name="RfqAutoReminders").start()
    print("[RFQ reminders] Started - checks every hour for requests whose automatic reminder is due.")


@team_bp.post("/api/team/rfqs/<int:rfq_id>/recipients/<int:rid>/revoke")
@csrf_required
def api_team_rfq_revoke(rfq_id, rid):
    """Withdraw one supplier's link (it stops opening). Sending the request to them again gives it back."""
    conn, cur, username, team, bad = _rfq_team("send")
    if bad:
        return bad
    if not _rfq_get(cur, team, rfq_id):
        return _fail(conn, cur, "That request for quote was not found.", 404)
    cur.execute("UPDATE team_rfq_recipients SET revoked = TRUE WHERE id = %s AND rfq_id = %s", (rid, rfq_id))
    if not cur.rowcount:
        return _fail(conn, cur, "That supplier is not on this request.", 404)
    return _rfq_out(conn, cur, team, rfq_id)


@team_bp.post("/api/team/rfqs/<int:rfq_id>/quotes")
@csrf_required
@rate_limit(30, 60)
def api_team_rfq_quote_add(rfq_id):
    """Enter a quote that came by email, post or phone: for a supplier on the request, or one from the list (added)."""
    conn, cur, username, team, bad = _rfq_team("send")
    if bad:
        return bad
    rfq = _rfq_get(cur, team, rfq_id, lock=True)
    if not rfq:
        return _fail(conn, cur, "That request for quote was not found.", 404)
    if rfq["status"] == "awarded":
        return _fail(conn, cur, _rfq_closed(rfq), 409)
    body = request.get_json(silent=True) or {}
    sid, ok = rq._int_or_none(body.get("supplier_id"))
    if not ok or sid is None:
        return _fail(conn, cur, "Choose the supplier the quote is from.")
    s = ts.get_supplier(cur, team["id"], sid)
    if not s:
        return _fail(conn, cur, "That supplier is not in your team's list.", 404)
    q, problems = rq.clean_quote(body, rfq["lines"])
    if problems:
        return _fail(conn, cur, problems[0])
    rc = rq.recipient_for_supplier(cur, rfq_id, sid) or rq.add_recipient(cur, rfq_id, sid, None, "", "manual")
    saved = rq.add_quote(cur, rc["id"], q, entered_by=username)
    ts.add_activity(cur, sid, username, "quote", direction="in", subject=f"Quote {saved['total_text']} for {rfq['title']}"[:200],
                    body=(q["notes"] or "") + "\n(Entered by hand.)")
    return _rfq_out(conn, cur, team, rfq_id, {"quote": saved})


@team_bp.post("/api/team/rfqs/<int:rfq_id>/choose")
@csrf_required
def api_team_rfq_choose(rfq_id):
    """{quote_id}: choose it (the request is finished); {quote_id: null}: take the choice back (the request is closed)."""
    conn, cur, username, team, bad = _rfq_team("award")
    if bad:
        return bad
    rfq = _rfq_get(cur, team, rfq_id, lock=True)
    if not rfq:
        return _fail(conn, cur, "That request for quote was not found.", 404)
    body = request.get_json(silent=True) or {}
    qid, ok = rq._int_or_none(body.get("quote_id"))
    if not ok:
        return _fail(conn, cur, "Choose a quote.")
    if qid is None:
        if rfq["status"] != "awarded":
            return _fail(conn, cur, "No quote is chosen yet.", 409)
        rq.set_status(cur, rfq_id, "closed")
        cur.execute("UPDATE team_rfqs SET used_in_bid_at = NULL, used_in_bid_by = NULL WHERE id = %s", (rfq_id,))
        _rfq_sync(cur, team, rfq_id, username)
        _sup_audit(cur, team, username, "rfq.unchosen", rfq["title"])
        return _rfq_out(conn, cur, team, rfq_id)
    q = rq.quote_owner(cur, rfq_id, qid)
    if not q:
        return _fail(conn, cur, "That quote is not on this request.", 404)
    rq.set_status(cur, rfq_id, "awarded", qid)
    _rfq_sync(cur, team, rfq_id, username)
    ts.add_activity(cur, q["team_supplier_id"], username, "quote", subject=f"Quote chosen: {q['total_text']} for {rfq['title']}"[:200])
    _sup_audit(cur, team, username, "rfq.chosen", rfq["title"], f"{q['supplier_name']} {q['total_text']}")
    return _rfq_out(conn, cur, team, rfq_id)


@team_bp.post("/api/team/rfqs/<int:rfq_id>/status")
@csrf_required
def api_team_rfq_status(rfq_id):
    """{status: "closed"} stops new prices; {status: "open"} reopens a closed request."""
    conn, cur, username, team, bad = _rfq_team("send")
    if bad:
        return bad
    rfq = _rfq_get(cur, team, rfq_id, lock=True)
    if not rfq:
        return _fail(conn, cur, "That request for quote was not found.", 404)
    want = str((request.get_json(silent=True) or {}).get("status") or "")
    if want == "closed":
        if rfq["status"] in ("closed", "awarded"):
            return _fail(conn, cur, "The request is already closed.", 409)
        rq.set_status(cur, rfq_id, "closed")
    elif want == "open":
        if rfq["status"] != "closed":
            return _fail(conn, cur, "Only a closed request can be reopened." if rfq["status"] != "awarded"
                         else "Take back the chosen quote first.", 409)
        cur.execute("SELECT 1 FROM team_rfq_recipients WHERE rfq_id = %s AND sent_at IS NOT NULL LIMIT 1", (rfq_id,))
        rq.set_status(cur, rfq_id, "sent" if cur.fetchone() else "draft")
    else:
        return _fail(conn, cur, "Say whether to close or reopen the request.")
    _rfq_sync(cur, team, rfq_id, username)
    _sup_audit(cur, team, username, "rfq." + want, rfq["title"])
    return _rfq_out(conn, cur, team, rfq_id)


# ── Phase 4: "Use in bid" ─────────────────────────────────────────────────────────────────────────────────────────
@team_bp.get("/api/bid-supplier-quotes")
@rate_limit(120, 60)
def api_bid_supplier_quotes():
    """For a tender's bid page: the quotes the person's team chose on requests linked to this tender, with the words
    "Use in bid" puts in the draft, and requests for it still waiting. Someone not in a team, or who may not see the
    supplier list, gets an empty answer (the bid page then shows nothing)."""
    key = str(request.args.get("tender_key") or "").strip()
    if not _user():
        return jsonify({"error": "Unauthorized"}), 401
    if not key:
        return jsonify({"ok": True, "chosen": [], "open": []})
    conn, cur, username, team, bad = _rfq_team("view")
    if bad:
        return jsonify({"ok": True, "chosen": [], "open": []})
    out = rq.for_tender(cur, team["id"], key, str(request.args.get("title") or ""))
    out.update(ok=True, can_record=_sup_can(team)["rfq"])
    conn.commit(); cur.close(); conn.close()
    return jsonify(out)


@team_bp.post("/api/team/rfqs/<int:rfq_id>/used-in-bid")
@csrf_required
@rate_limit(30, 60)
def api_team_rfq_used_in_bid(rfq_id):
    """The bid page put the chosen price in a draft: note it on the request and on the supplier's history."""
    conn, cur, username, team, bad = _rfq_team("view")
    if bad:
        return bad
    rfq = _rfq_get(cur, team, rfq_id, lock=True)
    if not rfq:
        return _fail(conn, cur, "That request for quote was not found.", 404)
    if rfq["status"] != "awarded" or not rfq["chosen_quote_id"]:
        return _fail(conn, cur, "No quote is chosen on this request.", 409)
    q = rq.quote_owner(cur, rfq_id, rfq["chosen_quote_id"])
    first = not rfq.get("used_in_bid_at")
    rq.mark_used_in_bid(cur, rfq_id, username)
    if q and first:
        ts.add_activity(cur, q["team_supplier_id"], username, "note",
                        subject=f"Price used in the bid: {q['total_text']} for {rfq['title']}"[:200])
    _sup_audit(cur, team, username, "rfq.used_in_bid", rfq["title"])
    return _done(conn, cur, {"ok": True})


# ── The supplier's link (no sign-in) ──────────────────────────────────────────────────────────────────────────────
def _link(token):
    """(conn, cur, recipient, rfq, None) or (None, None, None, None, response)."""
    conn = _db()
    cur = conn.cursor()
    found = rq.by_token(cur, token)
    why = "This link is not valid. Open it again from the email you were sent." if not found else rq.link_problem(found[1], found[0], _today())
    if why:
        conn.rollback(); cur.close(); conn.close()
        return None, None, None, None, _err(why, 404)
    return conn, cur, found[0], found[1], None


def _link_view(cur, rc, rfq):
    cur.execute("SELECT s.name, t.name FROM team_suppliers s JOIN teams t ON t.id = s.team_id WHERE s.id = %s", (rc["team_supplier_id"],))
    row = cur.fetchone() or ("", "")
    company = rq.profile_name(cur, rfq["profile_id"]) or row[1] or ""
    return rq.for_link(rfq, rc, company, row[0] or "", rq.files(cur, rfq["id"]), rq.files(cur, rfq["id"], rc["id"]),
                       rq.quotes_for(cur, [rc["id"]]).get(rc["id"], []), _today()), row[0] or "the supplier"


def _tell_team(conn, rc, rfq, title, body, dedupe):
    for who in dict.fromkeys(x for x in (rc.get("sent_by"), rfq.get("created_by")) if x):
        _notify(conn, who, title, body, dedupe)


@team_bp.get("/api/quote/<token>")
@rate_limit(60, 60)
def api_quote_get(token):
    conn, cur, rc, rfq, bad = _link(token)
    if bad:
        return bad
    try:
        out, name = _link_view(cur, rc, rfq)
        if not rc["opened_at"]:
            cur.execute("""UPDATE team_rfq_recipients SET opened_at = NOW() AT TIME ZONE 'utc',
                              status = CASE WHEN status = 'sent' THEN 'opened' ELSE status END WHERE id = %s""", (rc["id"],))
            _tell_team(conn, rc, rfq, f"{name} opened your request for quote", rfq["title"], f"rfqopen:{rc['id']}")
        conn.commit()
    finally:
        cur.close(); conn.close()
    resp = jsonify(out)
    resp.headers["Cache-Control"] = "no-store"
    return resp


@team_bp.get("/api/quote/<token>/files/<int:fid>")
@rate_limit(60, 60)
def api_quote_file(token, fid):
    conn, cur, rc, rfq, bad = _link(token)
    if bad:
        return bad
    try:
        f = rq.file_data(cur, rfq["id"], fid)
        conn.commit()
    finally:
        cur.close(); conn.close()
    if not f or (f["recipient_id"] is not None and f["recipient_id"] != rc["id"]):
        return _err("That file was not found.", 404)
    return _file_response(f)


@team_bp.post("/api/quote/<token>")
@rate_limit(20, 60)
def api_quote_submit(token):
    """The supplier's price, as a form (with files in "file") or JSON. A new price before the reply-by date is a new version."""
    conn, cur, rc, rfq, bad = _link(token)
    if bad:
        return bad
    why = rq.submit_problem(rfq, rc, _today())
    if why:
        return _fail(conn, cur, why, 409)
    body = request.form.to_dict() if request.form else (request.get_json(silent=True) or {})
    q, problems = rq.clean_quote(body, rfq["lines"])
    if problems:
        return _fail(conn, cur, problems[0])
    ups = [u for u in request.files.getlist("file") if u and u.filename]
    n, _ = rq.files_used(cur, rfq["id"], rc["id"])
    if n + len(ups) > rq.MAX_QUOTE_FILES:
        return _fail(conn, cur, f"You can add up to {rq.MAX_QUOTE_FILES} files to this request in all.")
    files = []
    for up in ups:
        name, ctype, why = rq.clean_filename(up.filename)
        if why:
            return _fail(conn, cur, f"{up.filename}: {why}")
        data = up.read(rq.MAX_FILE_BYTES + 1)
        if not data:
            return _fail(conn, cur, f"{name}: the file is empty.")
        if len(data) > rq.MAX_FILE_BYTES:
            return _fail(conn, cur, f"{name}: it is over {rq.MAX_FILE_BYTES // (1024 * 1024)} MB.")
        files.append((name, ctype, data))
    saved = rq.add_quote(cur, rc["id"], q)
    for name, ctype, data in files:
        rq.add_file(cur, rfq["id"], name, ctype, data, None, rc["id"])
    cur.execute("SELECT name FROM team_suppliers WHERE id = %s", (rc["team_supplier_id"],))
    sname = (cur.fetchone() or ("A supplier",))[0]
    ts.add_activity(cur, rc["team_supplier_id"], q["name"] or sname, "quote", direction="in", contact_id=rc["contact_id"],
                    subject=f"Quote {saved['total_text']} for {rfq['title']}"[:200],
                    body=(q["notes"] or "") + (f"\n{len(files)} file(s) attached." if files else ""))
    _tell_team(conn, rc, rfq, f"Quote received from {sname}: {saved['total_text']}",
               f"{rfq['title']} (version {saved['version']})", f"rfqquote:{rc['id']}:{saved['version']}")
    out, _ = _link_view(cur, dict(rc, status="quoted"), rfq)
    out["saved"] = True
    return _done(conn, cur, out)


@team_bp.post("/api/quote/<token>/decline")
@rate_limit(20, 60)
def api_quote_decline(token):
    conn, cur, rc, rfq, bad = _link(token)
    if bad:
        return bad
    why = rq.submit_problem(rfq, rc, _today())
    if why:
        return _fail(conn, cur, why, 409)
    reason = rq._text((request.get_json(silent=True) or {}).get("reason"), rq.MAX_DECLINE)
    cur.execute("""UPDATE team_rfq_recipients SET status = 'declined', decline_reason = %s,
                      answered_at = NOW() AT TIME ZONE 'utc' WHERE id = %s""", (reason, rc["id"]))
    cur.execute("SELECT name FROM team_suppliers WHERE id = %s", (rc["team_supplier_id"],))
    sname = (cur.fetchone() or ("A supplier",))[0]
    ts.add_activity(cur, rc["team_supplier_id"], sname, "quote", direction="in", contact_id=rc["contact_id"],
                    subject=f"Declined to quote for {rfq['title']}"[:200], body=reason)
    _tell_team(conn, rc, rfq, f"{sname} can't quote this time", (rfq["title"] + (": " + reason if reason else ""))[:300],
               f"rfqdecline:{rc['id']}")
    out, _ = _link_view(cur, dict(rc, status="declined", decline_reason=reason), rfq)
    return _done(conn, cur, out)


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


def _calendar_rows(cur, username):
    """The calendar: the person's pipeline deadlines, then the reply-by dates of their team's open requests for quote
    (phase 4) when they may see the supplier list."""
    rows = _pipeline_rows(cur, username)
    team = tm.membership(cur, username)
    if team:
        allowed = True
        if tp.enabled():
            access = tp.member_access(cur, username)
            allowed = bool(access and "suppliers.view" in access["perms"])
        if allowed:
            rows += rq.calendar_rows(cur, team["id"])
    return rows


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
    rows = _calendar_rows(cur, username)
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
    rows = _calendar_rows(cur, row[0]) if row else None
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
