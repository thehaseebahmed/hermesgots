"""The Gots sessions nothing was ever sent in: the daily sweep's, and a removed repository's.

A session counts as empty when its chat record shows no activity (``updatedAt`` never moved past
``createdAt``, the app's own test), it is a day old, and Hermes holds no message for it. Anything
that can't be checked is left alone.

A repository leaving a project ends that project's drafts at once, with no grace (``end_project_drafts``):
a draft's first send names folders the project no longer has, so what the reader picked is gone
whether the row is or not.
"""

from __future__ import annotations

import asyncio
import logging
import sqlite3
import time
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Dict, Optional

from . import attachments, chats, host_sessions, sessions
from .store import connect, db_path

logger = logging.getLogger(__name__)

GRACE_MS = 24 * 3_600_000


def _has_messages(hermes_home: Path, session_id: str) -> Optional[bool]:
    """Whether Hermes holds a message for the session or a compression child; None if it can't tell."""
    state = hermes_home / "state.db"
    if not state.exists():
        return None
    try:
        with sqlite3.connect(f"{state.as_uri()}?mode=ro", uri=True, timeout=2) as conn:
            row = conn.execute(
                """SELECT COUNT(*) FROM messages WHERE session_id = ?
                   OR session_id IN (SELECT id FROM sessions WHERE parent_session_id = ?)""",
                (session_id, session_id),
            ).fetchone()
    except sqlite3.Error:
        return None
    return bool(row and row[0])


def _empty_chats(records: Dict[str, Dict[str, Any]], hermes_home: Path, now: int) -> Dict[str, str]:
    """Chat id → Hermes session id, for each chat nothing happened in."""
    found = {}
    for chat_id, record in records.items():
        value = record.get("value")
        if record.get("deleted") or not isinstance(value, dict):
            continue
        session_id, created, updated = (
            value.get("hermesSessionId"),
            value.get("createdAt"),
            value.get("updatedAt"),
        )
        if not isinstance(session_id, str) or not isinstance(created, (int, float)):
            continue
        if isinstance(updated, (int, float)) and updated > created:
            continue
        if value.get("draftAt"):
            # Saved on purpose: the sweep leaves a session the user kept.
            continue
        if value.get("main"):
            # A bot's Main thread is permanent, empty or not.
            continue
        if now - created < GRACE_MS:
            continue
        if _has_messages(hermes_home, session_id) is False:
            found[chat_id] = session_id
    return found


def _draft_chats(
    records: Dict[str, Dict[str, Any]], project_id: str, hermes_home: Path
) -> Dict[str, str]:
    """Chat id → Hermes session id, for each session of the project nothing was ever sent in.

    A draft is the app's own reading of one: a record of this project's whose clock never moved past
    the one it was made at, and no message in Hermes for its session. A saved draft is one too — the
    daily sweep spares it because its user kept it, while a project that lost a repository is not that
    sweep. Anything that can't be checked is left alone, as the sweep leaves it.
    """
    found: Dict[str, str] = {}
    for chat_id, record in records.items():
        value = record.get("value")
        if record.get("deleted") or not isinstance(value, dict):
            continue
        if value.get("projectId") != project_id or value.get("main") or value.get("room"):
            continue
        session_id, created, updated = (
            value.get("hermesSessionId"),
            value.get("createdAt"),
            value.get("updatedAt"),
        )
        if not isinstance(session_id, str) or not isinstance(created, (int, float)):
            continue
        if isinstance(updated, (int, float)) and updated > created:
            continue
        if _has_messages(hermes_home, session_id) is False:
            found[chat_id] = session_id
    return found


def _project_session_ids(path: Path) -> Dict[str, int]:
    conn = connect(path)
    try:
        return dict(conn.execute("SELECT session_id, created_at FROM project_sessions"))
    finally:
        conn.close()


def end_session(
    path: Path,
    chat_id: Optional[str],
    session_id: str,
    hermes_home: Path,
    db: Any = None,
    now: Optional[int] = None,
) -> None:
    """Ends a Gots session: its chat as a tombstone every device keeps, Hermes's own session gone,
    and the attachments folder with it.

    The one order a canvas's delete and the daily sweep both use, so a session ended either way
    leaves the same record behind. The session store and the folder are best effort: a chat's mark
    is the row a user sees, and a store this can't reach is a session left behind rather than a
    delete that fails.
    """
    if chat_id:
        chats.tombstone(path, chat_id, now=now)
    if db is not None and callable(getattr(db, "delete_session", None)):
        try:
            db.delete_session(session_id)
        except Exception:
            logger.debug("gots: couldn't delete Hermes session %s", session_id, exc_info=True)
    attachments.remove(hermes_home, session_id)


def end_project_drafts(
    path: Path,
    project_id: str,
    hermes_home: Path,
    db: Any = None,
    now: Optional[int] = None,
) -> Dict[str, int]:
    """Ends every session of ``project_id`` nothing was ever sent in. Returns what it did.

    Runs when a repository leaves the project (``repos.remove``), so the drafts it leaves behind go
    from every device and from the host at once, with the app closed. A draft the host has a session
    for loses its worktrees first, and one whose tree it can't remove had work in it and is kept —
    that is no draft, and ``sessions.blocked`` makes it read-only instead.
    """
    result = {"deleted": 0, "kept": 0}
    if not path.exists():
        return result
    for chat_id, session_id in _draft_chats(chats.read(path), project_id, hermes_home).items():
        if sessions.read(path, session_id):
            try:
                dropped = sessions.remove(path, session_id)["removed"]
            except Exception:
                logger.debug("gots: couldn't remove the worktrees of %s", session_id, exc_info=True)
                dropped = False
            if not dropped:
                result["kept"] += 1
                continue
        end_session(path, chat_id, session_id, hermes_home, db, now)
        result["deleted"] += 1
    return result


def sweep(hermes_home: Path, db: Any = None, now: Optional[int] = None) -> Dict[str, int]:
    """One pass: deletes empty sessions. Returns what it did."""
    now = int(time.time() * 1000) if now is None else now
    path = db_path(hermes_home)
    result = {"deleted": 0, "kept": 0}
    if not path.exists():
        return result

    records = chats.read(path)
    empty = _empty_chats(records, hermes_home, now)
    projects = _project_session_ids(path)
    in_chats = {
        (record.get("value") or {}).get("hermesSessionId") for record in records.values()
    }
    # A project session that never reached the chat list is judged by its own age.
    orphans = [
        sid
        for sid, created in projects.items()
        if sid not in in_chats and now - created >= GRACE_MS and _has_messages(hermes_home, sid) is False
    ]

    gone = 0
    for chat_id, sid in [*empty.items(), *((None, sid) for sid in orphans)]:
        if sid in projects:
            try:
                dropped = sessions.remove(path, sid)["removed"]
            except Exception:
                logger.debug("gots: couldn't remove the worktrees of %s", sid, exc_info=True)
                dropped = False
            if not dropped:
                result["kept"] += 1
                continue
        end_session(path, chat_id, sid, hermes_home, db, now)
        gone += 1
    result["deleted"] = gone

    return result


def _seconds_until_midnight() -> float:
    now = datetime.now()
    midnight = (now + timedelta(days=1)).replace(hour=0, minute=0, second=5, microsecond=0)
    return (midnight - now).total_seconds()


async def run_daily(adapter: Any, hermes_home: Path) -> None:
    """At the end of each day (the server's local midnight). Covers this profile's home; profiles
    served at ``/p/<profile>`` keep their own, which this doesn't reach."""
    while True:
        await asyncio.sleep(_seconds_until_midnight())
        try:
            db = host_sessions.open_sync(adapter)
            done = await asyncio.to_thread(sweep, hermes_home, db)
            logger.info("gots: daily cleanup %s", done)
        except Exception:
            logger.warning("gots: daily cleanup failed", exc_info=True)
