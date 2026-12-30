"""The browser sessions this bot has opened, as its profile's Browser tab lists them.

Hermes asks the plugin for a browser once for every turn that browses (``browser_gots``), and the
browser outlives that turn by design. This is the record of those asks: the task, when it happened,
and the page the browser was on at that moment — the list a reader opens an old session from, beside
the browser itself, in ``$HERMES_HOME/plugin-data/gots/browser-sessions.json``.

It is written best-effort and read whole: a record nobody can write must never fail the turn that
browsed, and a list nobody can read is no list rather than an error.
"""

from __future__ import annotations

import json
import logging
import os
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

logger = logging.getLogger(__name__)

# How many sessions the file keeps: a reader opens a recent one, and a bot that browses every hour
# must not grow a file forever.
KEEP = 50

_lock = threading.Lock()


def path(home: Path) -> Path:
    """Where the record lives, under the profile's own home."""
    return Path(home) / "plugin-data" / "gots" / "browser-sessions.json"


def recent(home: Path, limit: int = 20, browser: Optional[str] = None) -> List[Dict[str, Any]]:
    """The sessions this bot opened, newest first: ``{id, at, url, title, browser?}`` a row, only
    those of ``browser`` where it is named (taken before the limit, so it counts that browser's rows)."""
    try:
        rows = json.loads(path(home).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    if not isinstance(rows, list):
        return []
    rows = [row for row in rows if isinstance(row, dict)]
    if browser is not None:
        rows = [row for row in rows if row.get("browser") == browser]
    return rows[: max(0, int(limit))]


def record(
    home: Path,
    session: str,
    url: str = "",
    title: str = "",
    at: Optional[float] = None,
    browser: str = "",
) -> bool:
    """Name the session Hermes just opened, with the page the browser is on. Never raises.

    ``browser`` names a browser other than the bot's own (``webbridge``, ``browse``), so the tab can tell a row
    whose page is in the user's Chrome from one it can open on the phone; the bot's own leaves it out.
    """
    row = {
        "id": str(session),
        "at": iso(at if at is not None else time.time()),
        "url": str(url or ""),
        "title": str(title or ""),
        # The page target the session opened, once the pump has seen it (`attach`): what its row
        # closes (ADR 0228). A turn that asks again is the same session, so it keeps the tab it found.
        "target": "",
    }
    if browser:
        row["browser"] = str(browser)
    try:
        with _lock:
            rows = recent(home, KEEP)
            # One row a session: a turn that asks again — a retry, a resumed run — moves its row up,
            # and it is the same session, so it keeps the tab the first ask's turn opened.
            kept = next((one for one in rows if one.get("id") == row["id"]), None)
            row["target"] = str((kept or {}).get("target") or "")
            rest = [one for one in rows if one.get("id") != row["id"]]
            write(home, [row, *rest][:KEEP])
    except OSError:
        logger.warning("gots: couldn't record a browser session", exc_info=True)
        return False
    return True


def attach(home: Path, session: str, target: str) -> bool:
    """Tie a page target the session opened to its row. Never raises; answers whether it landed.

    A target can appear before the turn that asked has a row — the browser's own start page does —
    so a session nothing holds is no record to make: the row a turn writes already names the page.
    """
    if not session or not target:
        return False
    try:
        with _lock:
            rows = recent(home, KEEP)
            where = next((i for i, one in enumerate(rows) if one.get("id") == str(session)), None)
            if where is None:
                return False
            rows[where] = {**rows[where], "target": str(target)}
            write(home, rows)
    except OSError:
        logger.warning("gots: couldn't tie a tab to its session", exc_info=True)
        return False
    return True


def find(home: Path, session: str) -> Optional[Dict[str, Any]]:
    """One session's row, or nothing where the record holds none."""
    return next((one for one in recent(home, KEEP) if one.get("id") == str(session)), None)


def forget(home: Path, session: str) -> bool:
    """Drop a session's row, as closing its tab does. Never raises; answers whether it was there."""
    try:
        with _lock:
            rows = recent(home, KEEP)
            kept = [one for one in rows if one.get("id") != str(session)]
            if len(kept) == len(rows):
                return False
            write(home, kept)
    except OSError:
        logger.warning("gots: couldn't forget a browser session", exc_info=True)
        return False
    return True


def write(home: Path, rows: List[Dict[str, Any]]) -> None:
    """Replace the file whole, through a sibling, so a reader never sees half of one."""
    where = path(home)
    where.parent.mkdir(parents=True, exist_ok=True)
    beside = where.with_name(f"{where.name}.tmp")
    beside.write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
    os.replace(beside, where)


def iso(when: float) -> str:
    """A moment as the app reads it: UTC, to the second."""
    return datetime.fromtimestamp(when, tz=timezone.utc).isoformat(timespec="seconds")
