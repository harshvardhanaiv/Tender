"""Errors a reader can act on: a dropped connection is not "[Errno 32] Broken pipe"."""
from __future__ import annotations

import http.client
import urllib.error

_CONNECTION_WORDS = ("broken pipe", "errno", "urlopen error", "connection reset", "connection aborted",
                     "remote end closed", "timed out")


def is_connection_error(exc: BaseException) -> bool:
    """The line to a service dropped (an HTTP error answer is not that)."""
    if isinstance(exc, urllib.error.HTTPError):
        return False
    return isinstance(exc, (urllib.error.URLError, ConnectionError, TimeoutError, http.client.HTTPException))


def plain_error(exc: BaseException) -> str:
    text = str(exc)
    if is_connection_error(exc) or isinstance(exc, OSError) or any(w in text.lower() for w in _CONNECTION_WORDS):
        return "The connection was lost while writing. Please try again."
    return text
