"""Start-up checks and data freshness (pure logic plus a fake cursor; no database needed).  Run: python tests/test_freshness_startup.py"""
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from tender_app import freshness as fr  # noqa: E402
from tender_app import startup_checks as sc  # noqa: E402

failures = 0


def check(name, cond):
    global failures
    if cond:
        print("PASS", name)
    else:
        failures += 1
        print("FAIL", name)


GOOD = {"APP_ENV": "production", "FLASK_SECRET_KEY": "x" * 40, "SESSION_COOKIE_SECURE": "1", "DB_PASSWORD": "S3cure-pw!",
        "SENTRY_DSN": "https://k@sentry.io/1", "ENABLE_SCHEDULERS": "1", "STRIPE_SECRET_KEY": "sk_live_abc"}

# --- start-up checks
check("dev is never checked", sc.problems({"DB_PASSWORD": "postgres"}) == [])
check("clean production has no problems", sc.problems(GOOD) == [])
keys = {p["key"] for p in sc.problems({"APP_ENV": "production"})}
check("bare production reports the critical settings", {"FLASK_SECRET_KEY", "SESSION_COOKIE_SECURE", "DB_PASSWORD"} <= keys)
check("APP_ENV=production counts as production", bool(sc.problems({"APP_ENV": "Production"})))
check("APP_HOST alone is not production", sc.problems({"APP_HOST": "tender.example.com", "DB_PASSWORD": "postgres"}) == [])
bad = dict(GOOD, STRIPE_SECRET_KEY="sk_test_1", SENTRY_DSN="", ENABLE_SCHEDULERS="0")
levels = {p["key"]: p["level"] for p in sc.problems(bad)}
check("warnings are warnings", levels == {"SENTRY_DSN": "warning", "ENABLE_SCHEDULERS": "warning", "STRIPE_SECRET_KEY": "warning"})
check("default DB password is critical", {p["key"]: p["level"] for p in sc.problems(dict(GOOD, DB_PASSWORD="postgres"))} == {"DB_PASSWORD": "critical"})
found, stop = sc.report({"APP_ENV": "production"})
check("strict mode off: never stops", found and stop is False)
found, stop = sc.report({"APP_ENV": "production", "STRICT_STARTUP": "1"})
check("strict mode on: critical stops", stop is True)
found, stop = sc.report(dict(GOOD, STRICT_STARTUP="1", SENTRY_DSN=""))
check("strict mode on: warnings alone do not stop", found and stop is False)
lines = []
try:
    sc.run({"APP_ENV": "production", "STRICT_STARTUP": "1", "FLASK_SECRET_KEY": "TOPSECRETVALUE"}, log=lines.append)
    check("run raises when it must stop", False)
except SystemExit:
    check("run raises when it must stop", True)
check("secret values are never printed", not any("TOPSECRETVALUE" in l for l in lines))

# --- freshness
now = datetime.now(timezone.utc)  # the real clock: check_and_alert() reads it too, so a fixed date would go stale
check("recent is ok", fr.classify(now - timedelta(hours=1), 6, now) == ("ok", 1.0))
check("old is stale", fr.classify(now - timedelta(hours=10), 6, now) == ("stale", 10.0))
check("none is never", fr.classify(None, 6, now) == ("never", None))
check("naive timestamps are read as UTC", fr.classify((now - timedelta(hours=1)).replace(tzinfo=None), 6, now)[0] == "ok")


class FakeCursor:
    def __init__(self, answers, index_ok=None, index_latest=None, fail=()):
        self.answers, self.index_ok, self.index_latest, self.fail = answers, index_ok or [], index_latest or [], fail
        self.sql = ""
        self.connection = self

    def rollback(self):
        pass

    def execute(self, sql, params=None):
        self.sql = sql
        for f in self.fail:
            if f in sql:
                raise RuntimeError("no such table")

    def fetchone(self):
        for k, v in self.answers.items():
            if k in self.sql:
                return (v,)
        return (None,)

    def fetchall(self):
        return self.index_ok if "WHERE ok" in self.sql else self.index_latest


cur = FakeCursor({"planning_harvest_state": now - timedelta(days=55), "funding_opportunities": now - timedelta(hours=5),
                  "contract_awards": now - timedelta(hours=2)},
                 index_ok=[("pcs", now - timedelta(hours=1), True, ""), ("find_tender", now - timedelta(hours=8), True, "")],
                 index_latest=[("pcs", True, ""), ("find_tender", False, "HTTP 429")])
items = {i["key"]: i for i in fr.collect(cur, now)}
check("planning 55 days old is stale", items["planning"]["status"] == "stale")
check("funding 5 h old is ok", items["funding"]["status"] == "ok")
check("pcs index ok", items["index_pcs"]["status"] == "ok")
check("find_tender index stale and shows why", items["index_find_tender"]["status"] == "stale" and "429" in items["index_find_tender"]["detail"])
check("an index that never ran is never", items["index_contracts_finder"]["status"] == "never")
check("stale_items lists the three", {i["key"] for i in fr.stale_items(list(items.values()))} == {"planning", "index_find_tender", "index_contracts_finder"})
items2 = {i["key"]: i for i in fr.collect(FakeCursor({}, fail=("funding_opportunities", "index_runs")), now)}
check("a missing table is reported, not raised", items2["funding"]["status"] == "never" and "could not read" in items2["funding"]["detail"])


class FakeConn:
    def __init__(self, c):
        self.c = c

    def cursor(self):
        return self.c

    def close(self):
        pass


T0 = 10_000_000.0  # a realistic clock, far from the "never alerted" default of 0
sent, alerted = [], {}
bad = fr.check_and_alert(lambda: FakeConn(cur), alerted, now_ts=T0, report=sent.append)
check("first check reports each stale job once", len(sent) == len(bad) == 3)
fr.check_and_alert(lambda: FakeConn(cur), alerted, now_ts=T0 + 1000, report=sent.append)
check("no repeat within 24 hours", len(sent) == 3)
fr.check_and_alert(lambda: FakeConn(cur), alerted, now_ts=T0 + 25 * 3600, report=sent.append)
check("repeats after 24 hours", len(sent) == 6)

if __name__ == "__main__":
    print("failures:", failures)
    sys.exit(1 if failures else 0)
