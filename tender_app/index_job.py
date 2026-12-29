"""One refresh of a stored tender list, in a process of its own (why: etenders_scraper/award_import_job.py).

    python -m tender_app.index_job PCS
"""
from __future__ import annotations

import os
import subprocess
import sys

MAX_SECONDS = 3600


def run_in_child(name: str) -> str:
    """Runs one refresh in another process; its report line. RuntimeError with the reason when it fails."""
    done = subprocess.run([sys.executable, "-m", "tender_app.index_job", name], stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                          text=True, encoding="utf-8", errors="replace", timeout=MAX_SECONDS,
                          cwd=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    lines = (done.stdout or "").strip().splitlines()
    if done.returncode:
        raise RuntimeError(lines[-1] if lines else f"stopped with code {done.returncode}")
    for line in lines[:-1]:
        print(line, flush=True)
    return lines[-1] if lines else "done"


def main() -> None:
    try:
        os.nice(10)   # people using the site come first
    except (AttributeError, OSError):
        pass
    from tender_app.db import get_db_connection
    from tender_app.tender_index import REFRESHES

    print(REFRESHES[sys.argv[1]](get_db_connection))


if __name__ == "__main__":
    main()
