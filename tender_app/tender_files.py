"""What the user gave TenderFlow for one tender, kept with the tender on the server so every run reads it again.

Clarification spec, release plan 7 Dec 2026, N1: "save pasted text and uploads with the tender and reuse them on every
re-run". The files are the bid assistant's own store (bid_uploads, keyed by the tender's row key "source:resource_id"),
so a pack uploaded on Clarifications is there on Bid response and the other way round. The buyer's clarification log
that the user pasted from the portal (the questions other bidders asked, with the answers) is kept in tender_qa_logs
and read as a file of its own.
"""
from __future__ import annotations

import base64
from typing import Any, Callable

QA_FILENAME = "Clarification log pasted from the portal.txt"
MAX_FILES = 15
MAX_FILE_CHARS = 28_000_000      # base64 text of one file (about 20 MB)
MAX_TOTAL_CHARS = 80_000_000     # all files of one tender
MAX_QA_CHARS = 2_000_000

CREATE_SQL = """
    CREATE TABLE IF NOT EXISTS tender_qa_logs (
        username VARCHAR(100) NOT NULL,
        tender_key VARCHAR(300) NOT NULL,
        qa_text TEXT NOT NULL DEFAULT '',
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (username, tender_key)
    );
"""


def tender_key(tender: dict[str, Any]) -> str:
    """The row key the page uses for a tender (app.js rowKey): "source:resource_id"."""
    rid = str((tender or {}).get("resource_id") or "").strip()
    return f"{(tender or {}).get('source') or 'etenders_ie'}:{rid}"[:300] if rid else ""


def _run(connect: Callable, sql: str, params: tuple, fetch: bool = False):
    conn = connect()
    try:
        cur = conn.cursor()
        cur.execute(sql, params)
        rows = cur.fetchall() if fetch else None
        if not fetch:
            conn.commit()
        cur.close()
        return rows
    finally:
        conn.close()


def load_files(connect: Callable, username: str, key: str) -> list[dict[str, str]]:
    """The files kept for this tender, as the page sends them: [{"filename", "content" (base64)}]."""
    if not username or not key:
        return []
    rows = _run(connect, "SELECT filename, content FROM bid_uploads WHERE username = %s AND tender_key = %s "
                         "ORDER BY uploaded_at, filename", (username, key), fetch=True) or []
    return [{"filename": r[0], "content": r[1]} for r in rows if r[0] != QA_FILENAME and r[1]]


def keep_files(connect: Callable, username: str, key: str, files: list[dict], replace: bool = False) -> int:
    """Keep the files sent with a run. ``replace``: the page showed the kept set and sends all of it, so files the
    user removed go too; otherwise files are only added or updated. Files over the limits are not kept (the run still
    reads them). Returns how many were kept."""
    if not username or not key:
        return 0
    clean: dict[str, str] = {}
    total = 0
    for f in files or []:
        name = str((f or {}).get("filename") or "").strip()[:300]
        content = str((f or {}).get("content") or "")
        if not name or not content or name == QA_FILENAME or len(content) > MAX_FILE_CHARS:
            continue
        if total + len(content) > MAX_TOTAL_CHARS or len(clean) >= MAX_FILES:
            break
        total += len(content)
        clean[name] = content
    conn = connect()
    try:
        cur = conn.cursor()
        if replace:
            cur.execute("DELETE FROM bid_uploads WHERE username = %s AND tender_key = %s", (username, key))
        for name, content in clean.items():
            if not replace:
                cur.execute("DELETE FROM bid_uploads WHERE username = %s AND tender_key = %s AND filename = %s",
                            (username, key, name))
            # 16 Dec local re-test: two saves of the same list can run at once (the page's debounced sync and its
            # load-from-server sync); both delete, then both insert, and the second failed on bid_uploads_pkey with a 500.
            cur.execute("INSERT INTO bid_uploads (username, tender_key, filename, content, size_bytes) VALUES (%s,%s,%s,%s,%s) "
                        "ON CONFLICT (username, tender_key, filename) DO UPDATE SET content = EXCLUDED.content, "
                        "size_bytes = EXCLUDED.size_bytes, uploaded_at = CURRENT_TIMESTAMP",
                        (username, key, name, content, len(content) * 3 // 4))
        conn.commit()
        cur.close()
    finally:
        conn.close()
    return len(clean)


def load_qa(connect: Callable, username: str, key: str) -> str:
    if not username or not key:
        return ""
    rows = _run(connect, "SELECT qa_text FROM tender_qa_logs WHERE username = %s AND tender_key = %s",
                (username, key), fetch=True) or []
    return (rows[0][0] or "") if rows else ""


def save_qa(connect: Callable, username: str, key: str, text: str) -> None:
    """Keep the pasted clarification log; an empty text removes it."""
    if not username or not key:
        return
    text = (text or "").strip()[:MAX_QA_CHARS]
    if not text:
        _run(connect, "DELETE FROM tender_qa_logs WHERE username = %s AND tender_key = %s", (username, key))
        return
    _run(connect, "INSERT INTO tender_qa_logs (username, tender_key, qa_text, updated_at) VALUES (%s, %s, %s, CURRENT_TIMESTAMP) "
                  "ON CONFLICT (username, tender_key) DO UPDATE SET qa_text = EXCLUDED.qa_text, updated_at = CURRENT_TIMESTAMP",
         (username, key, text))


def qa_file(text: str) -> dict[str, str] | None:
    """The pasted log as a file of the run (read like an upload; its name marks it as a clarification log)."""
    text = (text or "").strip()
    if not text:
        return None
    return {"filename": QA_FILENAME, "content": base64.b64encode(text.encode("utf-8")).decode("ascii")}
