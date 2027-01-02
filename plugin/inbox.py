"""Routine answers kept in the bot's inbox until read.

A routine delivered to ``gots`` or ``gots:main`` no longer lands in the bot's main chat: it lands
here, in an inbox the app draws in its sidebar, so a routine that ran while the reader was away is
one unread row rather than a message buried in a conversation. A ref naming one of the bot's chats
still writes into that chat through ``platform_gots.land``; only the inbox's own items live here.

An item is keyed by the job and the run it delivered, so Hermes retrying a delivery is one item and
never un-reads one the reader already opened. Items are bounded on insert: a read item older than a
month goes, and the store keeps at most the newest few hundred rows.

Starting a chat from an item creates the Hermes session the app named, appends the answer as its
first assistant row through ``routine_row`` (the same display kind a chat delivery uses), and only
then records the chat and the read on the item. A store failure leaves the item as it was, so the app
can retry the same call.
"""

from __future__ import annotations

import hashlib
import logging
import sqlite3
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

from . import events, routine_row
from .store import connect, home_of

logger = logging.getLogger(__name__)

# Advertised in `info`'s features; an app asks for it before offering the inbox.
FEATURE = "routine_inbox"

MAX_ID_LENGTH = 256
MAX_ITEMS = 100
MAX_BATCH = 1000
KEEP_ROWS = 500
READ_KEEP_MS = 30 * 24 * 60 * 60 * 1000

ITEM_FIELDS = ("id", "job_id", "run", "name", "text", "at", "read_at", "chat_id")
_SELECT = "SELECT id, job_id, run, name, text, at, read_at, chat_id FROM routine_inbox"


class InvalidInbox(ValueError):
    """A body or id the inbox refuses, which a route answers as a 400."""


class NotFound(LookupError):
    """An inbox item the store does not hold, which a route answers as a 404."""


class StoreUnavailable(RuntimeError):
    """A Hermes session store that would not take the row, which a route answers as a 502."""


def item_id(job_id: str, run: str) -> str:
    """The stable, URL-safe id of one job's run: the same delivery is always one item."""
    return hashlib.sha256(routine_row.key_of(job_id, run).encode("utf-8")).hexdigest()[:32]


def _now_ms() -> int:
    return int(time.time() * 1000)


def _item(row: Any) -> Dict[str, Any]:
    return dict(zip(ITEM_FIELDS, row))


def _validate_ids(ids: Any) -> List[str]:
    """The ids a read asks for, or a refusal: a list of non-empty bounded strings."""
    if not isinstance(ids, list) or len(ids) > MAX_BATCH:
        raise InvalidInbox("ids must be a list of item ids")
    found: List[str] = []
    for item in ids:
        if not isinstance(item, str) or not item or len(item) > MAX_ID_LENGTH:
            raise InvalidInbox("Invalid item id")
        found.append(item)
    return found


def _required_id(value: Any, name: str) -> str:
    if (
        not isinstance(value, str)
        or not value.strip()
        or len(value) > MAX_ID_LENGTH
        or any(char in value for char in "\r\n\x00")
    ):
        raise InvalidInbox(f"Invalid {name}")
    return value


def _prune(conn: sqlite3.Connection, now: int) -> None:
    """Bounds the store on insert: old read items go, then anything past the newest kept rows."""
    conn.execute(
        "DELETE FROM routine_inbox WHERE read_at IS NOT NULL AND at < ?",
        (now - READ_KEEP_MS,),
    )
    conn.execute(
        """DELETE FROM routine_inbox WHERE id NOT IN (
               SELECT id FROM routine_inbox ORDER BY at DESC, rowid DESC LIMIT ?
           )""",
        (KEEP_ROWS,),
    )


def add(path: Path, job_id: str, run: str, name: str, text: str, at: Optional[int] = None) -> bool:
    """Keeps one routine answer in the inbox, once per job and run; answers whether it was new."""
    now = _now_ms() if at is None else int(at)
    key = item_id(job_id, run)
    conn = connect(path)
    try:
        conn.execute("BEGIN IMMEDIATE")
        cursor = conn.execute(
            """INSERT INTO routine_inbox (id, job_id, run, name, text, at)
               VALUES (?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO NOTHING""",
            (key, job_id, run, name, text, now),
        )
        created = cursor.rowcount == 1
        if created:
            _prune(conn, now)
        conn.execute("COMMIT")
    except BaseException:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise
    finally:
        conn.close()
    if created:
        events.note("inbox", None, path, True)
    return created


def _unread(conn: sqlite3.Connection) -> List[Dict[str, Any]]:
    rows = conn.execute(
        f"{_SELECT} WHERE read_at IS NULL ORDER BY at DESC, rowid DESC LIMIT ?",
        (MAX_ITEMS,),
    ).fetchall()
    return [_item(row) for row in rows]


def items(path: Path, run: Optional[str] = None) -> List[Dict[str, Any]]:
    """Unread items newest first, or every item of one run, read or not."""
    if not path.exists():
        return []
    conn = connect(path)
    try:
        if run is not None:
            rows = conn.execute(
                f"{_SELECT} WHERE run = ? ORDER BY at DESC, rowid DESC", (run,)
            ).fetchall()
            return [_item(row) for row in rows]
        return _unread(conn)
    finally:
        conn.close()


def one(path: Path, item: str) -> Optional[Dict[str, Any]]:
    """One item by id, or None when this store doesn't hold it."""
    if not path.exists():
        return None
    conn = connect(path)
    try:
        row = conn.execute(f"{_SELECT} WHERE id = ?", (item,)).fetchone()
    finally:
        conn.close()
    return _item(row) if row is not None else None


def mark_read(path: Path, ids: Any) -> List[Dict[str, Any]]:
    """Marks the ids read, ignoring unknown ones, and answers the unread items left."""
    wanted = _validate_ids(ids)
    if not path.exists():
        return []
    now = _now_ms()
    conn = connect(path)
    try:
        conn.execute("BEGIN IMMEDIATE")
        before = conn.total_changes
        for item in wanted:
            conn.execute(
                "UPDATE routine_inbox SET read_at = ? WHERE id = ? AND read_at IS NULL",
                (now, item),
            )
        changed = conn.total_changes > before
        left = _unread(conn)
        conn.execute("COMMIT")
    except BaseException:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise
    finally:
        conn.close()
    if changed:
        events.note("inbox", None, path, True)
    return left


def _framed(item: Dict[str, Any]) -> str:
    """The answer under Hermes's own cron header. Its API sends a row's words without the metadata, so
    this is how the app names the routine above the answer (``routine-message.ts`` strips it), and how
    the bot knows which routine the reader is asking about."""
    name = " ".join(item["name"].split())
    return f"Cronjob Response: {name}\n(job_id: {item['job_id']})\n-------------\n\n{item['text']}"


def start_chat(
    path: Path,
    item: str,
    chat_id: Any,
    session_id: Any,
    store: Any = None,
) -> Dict[str, str]:
    """Creates the chat's Hermes session with the answer as its first row, then marks it read."""
    chat_id = _required_id(chat_id, "chat_id")
    session_id = _required_id(session_id, "session_id")
    found = one(path, item)
    if found is None:
        raise NotFound("No such inbox item.")
    db, let_go = routine_row._store(home_of(path), store)
    if db is None:
        raise StoreUnavailable("This host's session store isn't available.")
    try:
        try:
            routine_row.ensure_session(db, session_id)
            state = routine_row.write(
                path, session_id, _framed(found), found["job_id"], found["run"], db,
                busy=False, at=found["at"],
            )
        except Exception as exc:
            logger.warning("gots: couldn't start a chat from an inbox item (%s)", exc)
            raise StoreUnavailable("This host's session store refused the answer.") from exc
        if state not in (routine_row.WRITTEN, routine_row.EXISTS):
            raise StoreUnavailable("This host's session store refused the answer.")
    finally:
        if let_go:
            let_go()
    now = _now_ms()
    conn = connect(path)
    try:
        conn.execute("BEGIN IMMEDIATE")
        cursor = conn.execute(
            """UPDATE routine_inbox SET chat_id = ?, read_at = COALESCE(read_at, ?)
               WHERE id = ?""",
            (chat_id, now, item),
        )
        if cursor.rowcount != 1:
            raise NotFound("No such inbox item.")
        conn.execute("COMMIT")
    except BaseException:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise
    finally:
        conn.close()
    events.note("inbox", None, path, True)
    return {"chat_id": chat_id, "session_id": session_id}
