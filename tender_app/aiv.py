"""Address of the embedded AIV dashboard.

The embed address carries an AIV access token, so it is server configuration only (AIV_EMBED_URL).
It must never be written into web/ files or committed: every browser downloads those,
and the repository is readable by others. Only the signed-in endpoint hands it out, to every user,
so the token should be view-only.
"""

from __future__ import annotations

import os
from urllib.parse import quote

USER_PLACEHOLDER = "{user}"


def embed_url(username: str, environ=None) -> str:
    """The dashboard address for `username`, or "" when it is not configured (or not https)."""
    env = os.environ if environ is None else environ
    template = (env.get("AIV_EMBED_URL") or "").strip()
    if not template.lower().startswith("https://"):
        return ""
    return template.replace(USER_PLACEHOLDER, quote(username or "", safe=""))
