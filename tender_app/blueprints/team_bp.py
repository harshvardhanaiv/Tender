"""Team workspace and integrations routes: /api/team*, /api/integrations*, /api/export/*, /api/calendar/*."""
from __future__ import annotations

from datetime import datetime

from flask import Blueprint, Response, jsonify, request, session

from tender_app import integrations as ig
from tender_app import teams as tm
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


def _with_team(write=False, admin=False):
    """(conn, cur, username, team, None) or (None, None, None, None, response) when not allowed."""
    username = _user()
    if not username:
        return None, None, None, None, (jsonify({"error": "Unauthorized"}), 401)
    conn = _db()
    cur = conn.cursor()
    team = tm.membership(cur, username)
    if not team:
        cur.close(); conn.close()
        return None, None, None, None, _err("You are not in a team yet.", 404)
    if admin and not tm.is_admin(team["role"]):
        cur.close(); conn.close()
        return None, None, None, None, _err("Only a team owner or admin can do that.", 403)
    if write and not tm.can_write(team["role"]):
        cur.close(); conn.close()
        return None, None, None, None, _err("Your role is read only.", 403)
    return conn, cur, username, team, None


def _done(conn, cur, payload=None):
    conn.commit()
    cur.close()
    conn.close()
    return jsonify(payload if payload is not None else {"ok": True})


# ── Team ────────────────────────────────────────────────────────────────────────────────────────────────────────
@team_bp.get("/api/team")
def api_team():
    username = _user()
    if not username:
        return jsonify({"error": "Unauthorized"}), 401
    conn = _db()
    cur = conn.cursor()
    team = tm.membership(cur, username)
    out = {"ok": True, "me": username, "team": None}
    if team:
        out.update(team=team, members=tm.members(cur, team["id"]), items=tm.items(cur, team["id"]),
                   tasks=tm.tasks(cur, team["id"]))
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
    return _done(conn, cur, {"ok": True, "id": team_id})


@team_bp.delete("/api/team")
@csrf_required
def api_team_delete():
    conn, cur, username, team, bad = _with_team()
    if bad:
        return bad
    if team["role"] != "owner":
        cur.close(); conn.close()
        return _err("Only the owner can delete the team.", 403)
    cur.execute("DELETE FROM teams WHERE id = %s", (team["id"],))  # members, items, comments and tasks go with it
    return _done(conn, cur)


@team_bp.post("/api/team/members")
@csrf_required
@rate_limit(30, 60)
def api_team_member_add():
    conn, cur, username, team, bad = _with_team(admin=True)
    if bad:
        return bad
    body = request.get_json(silent=True) or {}
    who = str(body.get("username") or "").strip()
    role = tm.clean_role(body.get("role") or "member")
    if not who or not role:
        cur.close(); conn.close()
        return _err("Enter their sign-in email and pick a role.")
    cur.execute("SELECT username FROM users WHERE LOWER(username) = LOWER(%s)", (who,))
    row = cur.fetchone()
    if not row:
        cur.close(); conn.close()
        return _err("No account with that email. Ask them to sign up first, then add them.", 404)
    who = row[0]
    if tm.membership(cur, who):
        cur.close(); conn.close()
        return _err("That person is already in a team.", 409)
    cur.execute("INSERT INTO team_members (username, team_id, role) VALUES (%s, %s, %s)", (who, team["id"], role))
    return _done(conn, cur)


@team_bp.patch("/api/team/members/<path:member>")
@csrf_required
def api_team_member_role(member):
    conn, cur, username, team, bad = _with_team(admin=True)
    if bad:
        return bad
    role = tm.clean_role((request.get_json(silent=True) or {}).get("role"))
    if not role:
        cur.close(); conn.close()
        return _err("Pick a role: admin, member or viewer.")
    cur.execute("SELECT role FROM team_members WHERE team_id = %s AND username = %s", (team["id"], member))
    row = cur.fetchone()
    if not row:
        cur.close(); conn.close()
        return _err("That person is not in this team.", 404)
    if row[0] == "owner":
        cur.close(); conn.close()
        return _err("The owner's role cannot be changed.", 403)
    cur.execute("UPDATE team_members SET role = %s WHERE team_id = %s AND username = %s", (role, team["id"], member))
    return _done(conn, cur)


@team_bp.delete("/api/team/members/<path:member>")
@csrf_required
def api_team_member_remove(member):
    conn, cur, username, team, bad = _with_team()
    if bad:
        return bad
    if member != username and not tm.is_admin(team["role"]):
        cur.close(); conn.close()
        return _err("Only a team owner or admin can remove someone else.", 403)
    cur.execute("SELECT role FROM team_members WHERE team_id = %s AND username = %s", (team["id"], member))
    row = cur.fetchone()
    if not row:
        cur.close(); conn.close()
        return _err("That person is not in this team.", 404)
    if row[0] == "owner":
        cur.close(); conn.close()
        return _err("The owner cannot leave. Delete the team instead.", 403)
    cur.execute("DELETE FROM team_members WHERE team_id = %s AND username = %s", (team["id"], member))
    cur.execute("UPDATE team_items SET assignee = NULL WHERE team_id = %s AND assignee = %s", (team["id"], member))
    cur.execute("UPDATE team_tasks SET assignee = NULL WHERE team_id = %s AND assignee = %s", (team["id"], member))
    return _done(conn, cur)


# ── Shared pipeline ─────────────────────────────────────────────────────────────────────────────────────────────
@team_bp.post("/api/team/items")
@csrf_required
def api_team_item_share():
    conn, cur, username, team, bad = _with_team(write=True)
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
        cur.close(); conn.close()
        return _err("That tender is not in your pipeline.", 404)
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
    conn, cur, username, team, bad = _with_team(write=True)
    if bad:
        return bad
    body = request.get_json(silent=True) or {}
    if not tm.has_item(cur, team["id"], tender_key):
        cur.close(); conn.close()
        return _err("That tender is not in the team pipeline.", 404)
    if "stage" in body:
        if body["stage"] not in tm.STAGES:
            cur.close(); conn.close()
            return _err("Unknown stage.")
        cur.execute("UPDATE team_items SET stage = %s, updated_at = NOW() AT TIME ZONE 'utc' WHERE team_id = %s AND tender_key = %s",
                    (body["stage"], team["id"], tender_key))
    if "assignee" in body:
        who = str(body["assignee"] or "").strip()
        if who and not tm.is_member(cur, team["id"], who):
            cur.close(); conn.close()
            return _err("You can only assign to a team member.")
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
        cur.close(); conn.close()
        return _err("That tender is not in the team pipeline.", 404)
    if row[0] != username and not tm.is_admin(team["role"]):
        cur.close(); conn.close()
        return _err("Only the person who shared it, or an admin, can remove it.", 403)
    cur.execute("DELETE FROM team_items WHERE team_id = %s AND tender_key = %s", (team["id"], tender_key))
    cur.execute("DELETE FROM team_comments WHERE team_id = %s AND tender_key = %s", (team["id"], tender_key))
    cur.execute("UPDATE team_tasks SET tender_key = NULL WHERE team_id = %s AND tender_key = %s", (team["id"], tender_key))
    return _done(conn, cur)


@team_bp.get("/api/team/comments")
def api_team_comments():
    conn, cur, username, team, bad = _with_team()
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
    conn, cur, username, team, bad = _with_team(write=True)
    if bad:
        return bad
    body = request.get_json(silent=True) or {}
    key = str(body.get("tender_key") or "")
    text = tm.clean_text(body.get("body"), tm.MAX_COMMENT)
    if not text:
        cur.close(); conn.close()
        return _err("Write a comment first.")
    if not tm.has_item(cur, team["id"], key):
        cur.close(); conn.close()
        return _err("That tender is not in the team pipeline.", 404)
    cur.execute("INSERT INTO team_comments (team_id, tender_key, username, body) VALUES (%s,%s,%s,%s)",
                (team["id"], key, username, text))
    return _done(conn, cur)


# ── Tasks ───────────────────────────────────────────────────────────────────────────────────────────────────────
@team_bp.post("/api/team/tasks")
@csrf_required
@rate_limit(60, 60)
def api_team_task_add():
    conn, cur, username, team, bad = _with_team(write=True)
    if bad:
        return bad
    body = request.get_json(silent=True) or {}
    title = tm.clean_text(body.get("title"), tm.MAX_TASK)
    who = str(body.get("assignee") or "").strip()
    key = str(body.get("tender_key") or "").strip()
    if not title:
        cur.close(); conn.close()
        return _err("Describe the task.")
    if who and not tm.is_member(cur, team["id"], who):
        cur.close(); conn.close()
        return _err("You can only assign to a team member.")
    if key and not tm.has_item(cur, team["id"], key):
        cur.close(); conn.close()
        return _err("That tender is not in the team pipeline.", 404)
    cur.execute(
        "INSERT INTO team_tasks (team_id, tender_key, title, assignee, due, created_by) VALUES (%s,%s,%s,%s,%s,%s) RETURNING id",
        (team["id"], key or None, title, who or None, tm.clean_due(body.get("due")), username),
    )
    return _done(conn, cur, {"ok": True, "id": cur.fetchone()[0]})


@team_bp.patch("/api/team/tasks/<int:task_id>")
@csrf_required
def api_team_task_update(task_id):
    conn, cur, username, team, bad = _with_team(write=True)
    if bad:
        return bad
    body = request.get_json(silent=True) or {}
    cur.execute("SELECT 1 FROM team_tasks WHERE id = %s AND team_id = %s", (task_id, team["id"]))
    if not cur.fetchone():
        cur.close(); conn.close()
        return _err("Task not found.", 404)
    if "done" in body:
        cur.execute("UPDATE team_tasks SET done = %s WHERE id = %s", (bool(body["done"]), task_id))
    if "title" in body:
        title = tm.clean_text(body["title"], tm.MAX_TASK)
        if title:
            cur.execute("UPDATE team_tasks SET title = %s WHERE id = %s", (title, task_id))
    if "assignee" in body:
        who = str(body["assignee"] or "").strip()
        if who and not tm.is_member(cur, team["id"], who):
            cur.close(); conn.close()
            return _err("You can only assign to a team member.")
        cur.execute("UPDATE team_tasks SET assignee = %s WHERE id = %s", (who or None, task_id))
    if "due" in body:
        cur.execute("UPDATE team_tasks SET due = %s WHERE id = %s", (tm.clean_due(body["due"]), task_id))
    return _done(conn, cur)


@team_bp.delete("/api/team/tasks/<int:task_id>")
@csrf_required
def api_team_task_delete(task_id):
    conn, cur, username, team, bad = _with_team(write=True)
    if bad:
        return bad
    cur.execute("DELETE FROM team_tasks WHERE id = %s AND team_id = %s", (task_id, team["id"]))
    if cur.rowcount == 0:
        conn.close()
        return jsonify({"ok": False, "error": "Task not found"}), 404
    return _done(conn, cur)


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
    conn, cur, username, team, bad = _with_team()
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
