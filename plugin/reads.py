"""The read status of every item, kept on the host that owns the item.

A chat, a session, a mission, a meeting and a canvas each live on exactly one host, so the moment
one was read belongs beside it rather than in the account's documents: reading something was the
account's most frequent sync trigger, and every one of those triggers cost a Netlify request that
checked the sign-in again. Here it costs nothing, works while Netlify is away, and reaches the
account's other devices through the plugin's own event stream (``events.note``) instead of waiting
for the next account sync.

The store is the map the account's retired ``reads`` document held — ``{id: at}``, one status per
item — so a device that wrote that document writes this one instead, and a device that reads it
adopts what it finds the same way. Two rules are the whole of it:

* **A status only moves forward.** The merge keeps the later moment of two, so two devices reading
  the same item keep the later read rather than fighting over it, and a device whose clock runs
  behind can never un-read something the other device read.
* **A batch is a batch, never a diff.** A device sends the statuses it has for this host's items;
  the answer is every status this host holds, which is what lets one request both write and learn.

The id is the only thing that names an item. Nothing here reads a kind, because nothing yet needs to
tell a chat's read from a canvas's: the app looks an id up in the store its item lives in.
"""

from __future__ import annotations

import logging
import sqlite3
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional

from . import events
from .store import connect

logger = logging.getLogger(__name__)

# What this host answers in `info`'s `features` once it keeps read statuses. An app asks before it
# sends a read, so a host on an older plugin is sent nothing rather than a route it doesn't serve:
# its dots clear on the device that read the item and nowhere else (ADR 0254).
FEATURE = "read_sync"

# The longest id the store keeps: an item id is a chat's, a canvas's, a mission's or a meeting's,
# and the app's own ids are well inside this.
MAX_ID_LENGTH = 256


class InvalidReads(ValueError):
    pass


def _validate(batch: Any) -> List[tuple[str, int]]:
    """The rows a batch asks for, or a refusal: `{id: at}` and nothing else."""
    if not isinstance(batch, dict):
        raise InvalidReads("reads must be an object")
    rows: List[tuple[str, int]] = []
    for item, at in batch.items():
        if not isinstance(item, str) or not item or len(item) > MAX_ID_LENGTH:
            raise InvalidReads("Invalid item id")
        if isinstance(at, bool) or not isinstance(at, int) or at <= 0:
            raise InvalidReads(f"Read {item} needs a moment")
        rows.append((item, at))
    return rows


def _statuses(conn: sqlite3.Connection, since: Optional[int] = None) -> Dict[str, int]:
    rows = conn.execute(
        "SELECT id, at FROM reads WHERE at > ? ORDER BY at" if since is not None
        else "SELECT id, at FROM reads ORDER BY at",
        (since,) if since is not None else (),
    )
    return {item: at for item, at in rows}


def read(path: Path, since: Optional[int] = None) -> Dict[str, int]:
    """Every status this host holds, or only those that moved after ``since``.

    A store that doesn't exist yet holds none, and reading one never makes it.
    """
    if not path.exists():
        return {}
    conn = connect(path)
    try:
        return _statuses(conn, since)
    finally:
        conn.close()


def merge(path: Path, batch: Any) -> Dict[str, int]:
    """Keeps the later moment of each, then answers every status this host holds.

    Only a merge that moved something is news: two devices merging the same statuses would otherwise
    wake each other's streams for ever, which is why a batch that changes nothing notes no event.
    """
    rows = _validate(batch)
    conn = connect(path)
    try:
        conn.execute("BEGIN IMMEDIATE")
        before = conn.total_changes
        conn.executemany(
            """INSERT INTO reads (id, at) VALUES (?, ?)
               ON CONFLICT(id) DO UPDATE SET at = excluded.at
               WHERE excluded.at > reads.at""",
            rows,
        )
        changed = conn.total_changes > before
        held = _statuses(conn)
        conn.execute("COMMIT")
        if changed:
            events.note("reads", None, path, True)
        return held
    except BaseException:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise
    finally:
        conn.close()
