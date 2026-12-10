"""Key people routes (each person belongs to one company profile of the signed-in user).

GET    /api/company-profiles/<pid>/people         -> {people}
POST   /api/company-profiles/<pid>/people         {name, role, years_experience, summary, qualifications} -> {person}
PUT    /api/people/<id>                           same fields -> {person}
DELETE /api/people/<id>
POST   /api/people/<id>/cv                        multipart "file" (PDF, Word, text) -> {person, suggested}
GET    /api/people/<id>/cv                        the CV file
DELETE /api/people/<id>/cv
"""
from __future__ import annotations

import io
import json
import os
import tempfile

from flask import Blueprint, jsonify, request, send_file, session

from tender_app import key_people as kp
from tender_app.security import rate_limit

people_bp = Blueprint("people", __name__)

_get_db = None
_ai_json = None
_ready = False

_CV_TYPES = {".pdf": "application/pdf", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
             ".doc": "application/msword", ".txt": "text/plain", ".rtf": "application/rtf"}


def init_people_blueprint(get_db_connection, ai_json=None):
    """ai_json(system, user, max_tokens) -> dict | None reads a CV into suggested fields (optional)."""
    global _get_db, _ai_json
    _get_db = get_db_connection
    _ai_json = ai_json
    return people_bp


def _db():
    global _ready
    conn = _get_db()
    if not _ready:
        cur = conn.cursor()
        kp.ensure_schema(cur)
        conn.commit()
        cur.close()
        _ready = True
    return conn


def _user() -> str:
    return session.get("username") or ""


def _own_profile(cur, username: str, pid) -> bool:
    try:
        cur.execute("SELECT 1 FROM company_profiles WHERE id = %s AND username = %s", (int(pid), username))
    except (TypeError, ValueError):
        return False
    return cur.fetchone() is not None


def _get(cur, username: str, person_id):
    cur.execute(f"SELECT {kp.COLUMNS} FROM company_people WHERE id = %s AND username = %s", (int(person_id), username))
    return cur.fetchone()


def people_for(get_db_connection, username: str, profile_id, with_cv_text: bool = True) -> list[dict]:
    """The company's key people (for the bid writer); [] on any error."""
    if not username or not str(profile_id or "").isdigit():
        return []
    try:
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            kp.ensure_schema(cur)
            conn.commit()
            cur.execute(f"SELECT {kp.COLUMNS} FROM company_people WHERE username = %s AND profile_id = %s "
                        "ORDER BY sort_order, id", (username, int(profile_id)))
            rows = cur.fetchall()
            cur.close()
        finally:
            conn.close()
    except Exception as e:
        print("Could not read key people:", e)
        return []
    return [kp.row_to_dict(r, with_cv_text) for r in rows]


def people_by_profile(get_db_connection, username: str) -> dict:
    """{profile_id: [person, ...]} for every company of the user (for the company check)."""
    out: dict = {}
    try:
        conn = get_db_connection()
        try:
            cur = conn.cursor()
            kp.ensure_schema(cur)
            conn.commit()
            cur.execute("SELECT profile_id, name, role FROM company_people WHERE username = %s", (username,))
            for pid, name, role in cur.fetchall():
                out.setdefault(pid, []).append({"name": name, "role": role or ""})
            cur.close()
        finally:
            conn.close()
    except Exception as e:
        print("Could not read key people for the company check:", e)
    return out


@people_bp.get("/api/company-profiles/<int:pid>/people")
def list_people(pid):
    username = _user()
    if not username:
        return jsonify({"error": "Sign in first."}), 401
    conn = _db()
    try:
        cur = conn.cursor()
        if not _own_profile(cur, username, pid):
            return jsonify({"error": "Company not found."}), 404
        cur.execute(f"SELECT {kp.COLUMNS} FROM company_people WHERE username = %s AND profile_id = %s ORDER BY sort_order, id",
                    (username, pid))
        people = [kp.row_to_dict(r) for r in cur.fetchall()]
        for p in people:
            for q in p["qualifications"]:
                q["status"] = kp.status(q.get("expires", ""))
        return jsonify({"people": people})
    finally:
        conn.close()


@people_bp.post("/api/company-profiles/<int:pid>/people")
@rate_limit(120, 3600)
def add_person(pid):
    username = _user()
    if not username:
        return jsonify({"error": "Sign in first."}), 401
    try:
        f = kp.clean(request.get_json(silent=True) or {})
    except ValueError as e:
        return jsonify({"error": str(e)}), 400
    conn = _db()
    try:
        cur = conn.cursor()
        if not _own_profile(cur, username, pid):
            return jsonify({"error": "Company not found."}), 404
        cur.execute("SELECT COUNT(*) FROM company_people WHERE username = %s AND profile_id = %s", (username, pid))
        if cur.fetchone()[0] >= kp.MAX_PEOPLE:
            return jsonify({"error": f"A company can have up to {kp.MAX_PEOPLE} key people."}), 400
        cur.execute("INSERT INTO company_people (username, profile_id, name, role, years_experience, summary, qualifications) "
                    f"VALUES (%s, %s, %s, %s, %s, %s, %s) RETURNING {kp.COLUMNS}",
                    (username, pid, f["name"], f["role"], f["years_experience"], f["summary"], json.dumps(f["qualifications"])))
        row = cur.fetchone()
        conn.commit()
        return jsonify({"person": kp.row_to_dict(row)}), 201
    finally:
        conn.close()


@people_bp.put("/api/people/<int:person_id>")
def update_person(person_id):
    username = _user()
    if not username:
        return jsonify({"error": "Sign in first."}), 401
    try:
        f = kp.clean(request.get_json(silent=True) or {})
    except ValueError as e:
        return jsonify({"error": str(e)}), 400
    conn = _db()
    try:
        cur = conn.cursor()
        cur.execute("UPDATE company_people SET name = %s, role = %s, years_experience = %s, summary = %s, qualifications = %s, "
                    f"updated_at = NOW() WHERE id = %s AND username = %s RETURNING {kp.COLUMNS}",
                    (f["name"], f["role"], f["years_experience"], f["summary"], json.dumps(f["qualifications"]), person_id, username))
        row = cur.fetchone()
        conn.commit()
        if not row:
            return jsonify({"error": "Person not found."}), 404
        return jsonify({"person": kp.row_to_dict(row)})
    finally:
        conn.close()


@people_bp.delete("/api/people/<int:person_id>")
def delete_person(person_id):
    username = _user()
    if not username:
        return jsonify({"error": "Sign in first."}), 401
    conn = _db()
    try:
        cur = conn.cursor()
        cur.execute("DELETE FROM company_people WHERE id = %s AND username = %s", (person_id, username))
        gone = cur.rowcount
        conn.commit()
        return (jsonify({"ok": True}) if gone else (jsonify({"error": "Person not found."}), 404))
    finally:
        conn.close()


def _read_cv(data: bytes, ext: str) -> str:
    if ext == ".txt":
        return data.decode("utf-8", "ignore")[:kp.CV_TEXT_CHARS]
    from tender_app.doc_date_extractor import extract_text_from_file
    fd, path = tempfile.mkstemp(suffix=ext)
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
        return (extract_text_from_file(path, max_chars=kp.CV_TEXT_CHARS) or "")[:kp.CV_TEXT_CHARS]
    except Exception as e:
        print("Could not read the CV:", e)
        return ""
    finally:
        try:
            os.remove(path)
        except OSError:
            pass


_CV_PROMPT = """Read this CV and return ONLY JSON:
{"name": "full name", "role": "current job title", "years_experience": number or null,
 "summary": "3-4 sentences on what this person has delivered, in the third person, facts from the CV only",
 "qualifications": [{"name": "qualification, licence, card or membership (e.g. 18th Edition BS 7671, CSCS Gold Card, SMSTS, NPORS 360 Excavator, IPAF, Gas Safe)", "number": "card or registration number if given, else \\"\\"", "expires": "expiry date YYYY-MM-DD if given, else \\"\\""}]}
Use only what the CV says. Do not guess numbers or dates."""


@people_bp.post("/api/people/<int:person_id>/cv")
@rate_limit(60, 3600)
def upload_cv(person_id):
    username = _user()
    if not username:
        return jsonify({"error": "Sign in first."}), 401
    up = request.files.get("file")
    if not up or not up.filename:
        return jsonify({"error": "Choose a CV file."}), 400
    ext = os.path.splitext(up.filename)[1].lower()
    if ext not in _CV_TYPES:
        return jsonify({"error": "Upload the CV as PDF, Word or text."}), 400
    data = up.read(kp.CV_MAX_BYTES + 1)
    if len(data) > kp.CV_MAX_BYTES:
        return jsonify({"error": "The CV is over 5 MB."}), 400
    text = _read_cv(data, ext)
    conn = _db()
    try:
        cur = conn.cursor()
        cur.execute("UPDATE company_people SET cv_filename = %s, cv_bytes = %s, cv_text = %s, updated_at = NOW() "
                    f"WHERE id = %s AND username = %s RETURNING {kp.COLUMNS}",
                    (os.path.basename(up.filename)[:200], data, text, person_id, username))
        row = cur.fetchone()
        conn.commit()
    finally:
        conn.close()
    if not row:
        return jsonify({"error": "Person not found."}), 404
    suggested = None
    if text.strip() and _ai_json and request.args.get("read") != "0":
        try:
            got = _ai_json("You read CVs for a bid team. Output JSON only.", _CV_PROMPT + "\n\nCV:\n" + text[:12000], 1500)
            if isinstance(got, dict):
                suggested = {k: v for k, v in kp.clean({**got, "name": got.get("name") or row[2]}).items()}
        except Exception as e:
            print("Could not read the CV with AI:", e)
    return jsonify({"person": kp.row_to_dict(row), "suggested": suggested, "cv_read": bool(text.strip())})


@people_bp.get("/api/people/<int:person_id>/cv")
def download_cv(person_id):
    username = _user()
    if not username:
        return jsonify({"error": "Sign in first."}), 401
    conn = _db()
    try:
        cur = conn.cursor()
        cur.execute("SELECT cv_filename, cv_bytes FROM company_people WHERE id = %s AND username = %s", (person_id, username))
        row = cur.fetchone()
    finally:
        conn.close()
    if not row or not row[1]:
        return jsonify({"error": "No CV for this person."}), 404
    name = row[0] or "cv"
    return send_file(io.BytesIO(bytes(row[1])), as_attachment=True, download_name=name,
                     mimetype=_CV_TYPES.get(os.path.splitext(name)[1].lower(), "application/octet-stream"))


@people_bp.delete("/api/people/<int:person_id>/cv")
def delete_cv(person_id):
    username = _user()
    if not username:
        return jsonify({"error": "Sign in first."}), 401
    conn = _db()
    try:
        cur = conn.cursor()
        cur.execute("UPDATE company_people SET cv_filename = NULL, cv_bytes = NULL, cv_text = NULL, updated_at = NOW() "
                    f"WHERE id = %s AND username = %s RETURNING {kp.COLUMNS}", (person_id, username))
        row = cur.fetchone()
        conn.commit()
    finally:
        conn.close()
    if not row:
        return jsonify({"error": "Person not found."}), 404
    return jsonify({"person": kp.row_to_dict(row)})
