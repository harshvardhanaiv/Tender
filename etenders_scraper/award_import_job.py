"""One round of the award import (Contracts Finder, Find a Tender, Sell2Wales, Public Contracts Scotland), in a process of its own.

The import reads several hundred pages every six hours. Inside the web process each page being read held up every request:
measured on 29 Dec 2026, a request that takes 21 ms alone took 305 ms beside the import, and 19 ms beside it in another process.

    python -m etenders_scraper.award_import_job
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from typing import Any, Callable

RESULT = "AWARD_IMPORT_RESULT "
MAX_SECONDS = 4 * 3600   # the next round is due after six hours


def run_in_child(run: Callable[..., Any] = subprocess.Popen) -> dict[str, Any]:
    """Runs one round in another process and waits for it: {"count", "errors", "jobs"}. Its log lines come out as they are."""
    import threading

    child = run([sys.executable, "-u", "-m", "etenders_scraper.award_import_job"], stdout=subprocess.PIPE, text=True,
                encoding="utf-8", errors="replace", cwd=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    limit = threading.Timer(MAX_SECONDS, child.kill)
    limit.daemon = True
    limit.start()
    result = None
    try:
        for line in child.stdout:
            if line.startswith(RESULT):
                result = json.loads(line[len(RESULT):])
            else:
                print(line, end="", flush=True)
        code = child.wait()
    finally:
        limit.cancel()
        if child.poll() is None:
            child.kill()
    if result is None:
        return {"count": 0, "errors": [f"the import stopped early (code {code})"], "jobs": 1}
    return result


def main() -> None:
    try:
        os.nice(10)   # people using the site come first
    except (AttributeError, OSError):
        pass
    from etenders_scraper.awards import run_award_jobs
    from tender_app.db import get_db_connection

    count, errors, jobs = run_award_jobs(get_db_connection)
    print(RESULT + json.dumps({"count": count, "errors": errors, "jobs": jobs}), flush=True)


if __name__ == "__main__":
    main()
