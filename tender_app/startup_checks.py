"""Start-up safety checks: say loudly, once, when the app is running with settings that are unsafe for a real deployment.

A deployment counts as production only when APP_ENV=production (docker-compose.prod.yml sets it). APP_HOST is not a signal: the dev
.env sets it too. Local development is never checked or blocked. In production the problems are printed at start-up and, when STRICT_STARTUP=1, a critical one
stops the app from starting (so a missing secret fails a deploy instead of silently logging everyone out on every restart).

STRICT_STARTUP is off by default so this change cannot take a working site down: turn it on after one deploy shows a clean report.
"""
from __future__ import annotations

from typing import Any, Mapping

CRITICAL = "critical"
WARNING = "warning"


def is_production(env: Mapping[str, Any]) -> bool:
    return str(env.get("APP_ENV", "")).strip().lower() == "production"


def _on(env: Mapping[str, Any], key: str, default: str = "0") -> bool:
    return str(env.get(key, default)).strip() == "1"


def problems(env: Mapping[str, Any]) -> list[dict[str, str]]:
    """Every unsafe production setting as {level, key, message}. Empty outside production or when everything is set."""
    if not is_production(env):
        return []
    out: list[dict[str, str]] = []

    def add(level: str, key: str, message: str) -> None:
        out.append({"level": level, "key": key, "message": message})

    if not str(env.get("FLASK_SECRET_KEY", "")).strip():
        add(CRITICAL, "FLASK_SECRET_KEY", "Not set: a random key is made at every start, so every user is signed out on each restart and "
                                          "sessions differ between workers.")
    if not _on(env, "SESSION_COOKIE_SECURE"):
        add(CRITICAL, "SESSION_COOKIE_SECURE", "Not 1: the sign-in cookie can travel over plain http. Set SESSION_COOKIE_SECURE=1 behind https.")
    if str(env.get("DB_PASSWORD", env.get("POSTGRES_PASSWORD", ""))).strip().lower() in ("", "postgres", "password", "changeme"):
        add(CRITICAL, "DB_PASSWORD", "Empty or a well-known default database password.")
    if not str(env.get("SENTRY_DSN", "")).strip():
        add(WARNING, "SENTRY_DSN", "Not set: errors in production are not reported anywhere.")
    if not _on(env, "ENABLE_SCHEDULERS", "1"):
        add(WARNING, "ENABLE_SCHEDULERS", "Off: no nightly planning, funding, awards or index jobs run, so data goes stale.")
    stripe_key = str(env.get("STRIPE_SECRET_KEY", "")).strip()
    if stripe_key.startswith("sk_test_"):
        add(WARNING, "STRIPE_SECRET_KEY", "A Stripe test key is in use: no real payments will be taken.")
    elif not stripe_key:
        add(WARNING, "STRIPE_SECRET_KEY", "Not set: billing is switched off.")
    return out


def report(env: Mapping[str, Any]) -> tuple[list[dict[str, str]], bool]:
    """(problems, must_stop). must_stop is true only when STRICT_STARTUP=1 and a critical problem exists."""
    found = problems(env)
    return found, _on(env, "STRICT_STARTUP") and any(p["level"] == CRITICAL for p in found)


def run(env: Mapping[str, Any], log=print) -> None:
    """Print the report; raise SystemExit when it must stop. Never prints a secret's value."""
    found, stop = report(env)
    for p in found:
        log(f"[Startup check] {p['level'].upper()} {p['key']}: {p['message']}")
    if not found and is_production(env):
        log("[Startup check] production settings look right")
    if stop:
        raise SystemExit("Refusing to start: critical production settings are missing (STRICT_STARTUP=1). See the lines above.")
