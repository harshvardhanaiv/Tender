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


# 9 Dec re-test (B2): Manwood's first run failed after about 2.5 minutes and the retry worked. A busy or slow AI answer
# is now tried again (twice, after a short wait) for that one step, instead of failing the whole run.
def transient(exc: BaseException) -> bool:
    code = getattr(exc, "status_code", None)
    low = str(exc or "").lower()
    if code in (401, 402, 403) or re.search(r"api key|unauthori[sz]ed|authentication|insufficient (balance|quota|credit)|billing", low):
        return False
    return (code in (408, 409, 425, 429, 500, 502, 503, 504) or "rate limit" in low or "too many requests" in low
            or bool(re.search(r"time(d)? ?out|did not answer|unusable response|unavailable|connection|reset|temporar|overload", low)))


def retrying(fn, tries: int = 3, waits: tuple = (3, 8), sleep=None):
    import time as _time
    pause = sleep or _time.sleep

    def wrapped(*args, **kwargs):
        for attempt in range(tries):
            try:
                return fn(*args, **kwargs)
            except Exception as exc:  # noqa: BLE001
                if attempt == tries - 1 or not transient(exc):
                    raise
                print(f"[retry] {getattr(fn, '__name__', 'AI call')} failed ({type(exc).__name__}: {str(exc)[:160]}); "
                      f"trying again ({attempt + 2}/{tries})", flush=True)
                pause(waits[min(attempt, len(waits) - 1)])
    return wrapped
