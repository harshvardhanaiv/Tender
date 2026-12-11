"""Files the browser loads as one file but that are kept as numbered parts in web/ (frontend Phase 1, 11 Dec 2026).

web/joined-files.json maps a served name ("app.js") to the folder of its parts ("js/app"). The parts are joined in name
order with nothing added. frontend/build.mjs does the same for production (frontend/joined-files.cjs), so development,
production and the tests all see the same text.
"""
from __future__ import annotations

import json
from pathlib import Path

WEB_DIR = Path(__file__).resolve().parent.parent / "web"


def joined_map(web_dir: Path = WEB_DIR) -> dict[str, str]:
    data = json.loads((Path(web_dir) / "joined-files.json").read_text(encoding="utf-8"))
    return {k: v for k, v in data.items() if not k.startswith("_")}


def part_files(name: str, web_dir: Path = WEB_DIR) -> list[Path]:
    folder = Path(web_dir) / joined_map(web_dir)[name]
    ext = Path(name).suffix
    return sorted(p for p in folder.iterdir() if p.is_file() and p.suffix == ext)


def joined_text(name: str, web_dir: Path = WEB_DIR) -> str:
    """The file as the browser gets it: its parts joined in name order."""
    return "".join(p.read_text(encoding="utf-8") for p in part_files(name, web_dir))
