"""Plain-English messages for a failed paid run (Clarification spec, batch C5): what happened, that no credits were used,
and what to do. The raw error stays in the server log and the response's "detail"."""
from __future__ import annotations

import re

NOT_CHARGED = "No credits were used."


def friendly(exc: BaseException, what: str = "The analysis") -> tuple[str, str]:
    """(message, hint) for the screen."""
    code = getattr(exc, "status_code", None)
    text = str(exc or "")
    low = text.lower()
    if code in (401, 403) or re.search(r"api key|unauthori[sz]ed|authentication", low):
        hint = "The AI service did not accept the API key. Check the key under Settings, or switch back to the built-in AI."
    elif code == 402 or re.search(r"insufficient (balance|quota|credit)|quota|billing", low):
        hint = "The AI service account has run out of credit. Top it up, or use the built-in AI."
    elif code == 429 or "rate limit" in low or "too many requests" in low:
        hint = "The AI service is busy. Please try again in a minute."
    elif re.search(r"time(d)? ?out|timed out", low):
        hint = "The AI service took too long to answer. Please try again."
    elif code in (502, 503, 504) or re.search(r"did not answer|unusable response|unavailable|connection", low):
        hint = "The AI service did not answer properly. Please try again in a minute."
    else:
        hint = "Something went wrong while reading the tender. Please try again; if it keeps happening, tell us the tender's name."
    return f"{what} couldn't finish. {NOT_CHARGED}", hint


def status_for(exc: BaseException) -> int:
    """Always a 5xx, so the credit charge is refunded (the metering refunds 5xx answers only)."""
    code = getattr(exc, "status_code", None)
    return code if isinstance(code, int) and code >= 500 else 502 if code else 500
