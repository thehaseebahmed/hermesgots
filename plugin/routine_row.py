"""A routine's answer written into a chat as the bot's own message.

This is ADR 0081's shape, back after ADR 0210's notification-only road: a routine delivered to a
named chat (``gots:<chat id>``) appends the run's answer as an **assistant** row carrying
``display_kind: routine_message``, which both chat screens fold as a message of the bot's own rather
than as the reply above it carrying on (ADR 0276). A routine delivered to the bot's inbox or a ref
naming no chat stays in ``inbox.py``; starting a chat from an inbox item seeds its new session here,
so the thread begins with that same row and the bot has the answer in context.

**The chat has to be idle, and Hermes's writer will not tell us.** ``append_message`` appends unfenced:
its lease guard runs only when the caller names a lease holder or asks to reject an active one, and the
public append does neither. So a row written during a turn lands between the user's message and the
reply being written, and a rewind or a compaction of that turn can drop or clone it. ``write`` asks
first — ``leased`` reads a live, non-stale turn lease on the chat's conversation out of ``state.db`` —
and holds the row whenever the chat is busy, or whenever that read cannot prove it is idle. The check
and the append are not one transaction, so a turn beginning between them is the narrow race this
cannot close; a row that lands just before a turn starts reads as ordered after the user's message,
which is what a routine's answer is.

A held row waits in this plugin's store (``routine_rows``, schema v100) and is written on the next
tick, at start, or at the next delivery. It is dropped for **age**, not for attempts: a chat legitimately
busy past a handful of ticks still owes its answer, while a row nothing has taken for a day belongs to
a chat nobody is coming back to.

One row per run: the row's ``display_metadata`` carries the job, the run and a key of the two, and a
delivery whose row already stands in the chat's lineage writes nothing more — a retried delivery, or a
replay after compression, is no second message.
"""

from __future__ import annotations

import asyncio
import logging
import sqlite3
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from . import sessions, ticker
from .store import connect, db_path, home_of

logger = logging.getLogger(__name__)

# The mark the app folds as a routine's own message (`isRoutineRow` on both screens, ADR 0081).
DISPLAY_KIND = "routine_message"

# What a write answered. ``WRITTEN`` and ``EXISTS`` are both settled: the answer stands in the chat.
WRITTEN = "written"
EXISTS = "exists"
HELD = "held"
FAILED = "failed"

# How often a held row is tried again, and how long one may wait: a day outlives any turn a chat can
# hold, and a row still waiting after it belongs to a chat nothing serves.
ROW_TICK_SECONDS = 20.0
MAX_HELD_MS = 24 * 60 * 60 * 1000

_ticker = ticker.Ticker("routine rows")


def key_of(job_id: str, run: str) -> str:
    """The one delivery a row stands for: a job's own id and the run that answered."""
    return f"{job_id}:{run}"


def leased(home: Path, session_id: str) -> bool:
    """Whether a turn is running in that chat's conversation, as far as its store can say."""
    return sessions.turn_leased(home, session_id)


def ensure_session(db: Any, session_id: str) -> None:
    """Creates the Hermes session for a new Gots chat, or leaves an existing one alone.

    ``POST /v1/runs`` only accepts a session whose source is Hermes's API surface, so the row this
    creates carries ``api_server``. Hermes's own ``create_session`` upserts, which makes a retried
    chat start safe; a row another surface owns is refused rather than adopted.
    """
    getter = getattr(db, "get_session", None)
    row = getter(session_id) if callable(getter) else None
    if row is not None:
        source = row.get("source") if isinstance(row, dict) else getattr(row, "source", None)
        if source in (sessions.API_SOURCE, "bot_room"):
            return
        if source not in (None, "", "unknown"):
            raise RuntimeError(f"The session {session_id} belongs to {source!r}.")
    try:
        db.create_session(session_id, source=sessions.API_SOURCE)
    except Exception:
        row = getter(session_id) if callable(getter) else None
        if row is None:
            raise


def write(
    path: Path,
    session_id: str,
    text: str,
    job_id: str,
    run: str,
    store: Any = None,
    busy: Optional[bool] = None,
    at: Optional[int] = None,
) -> str:
    """Append the answer to that chat's transcript as a routine's row, once.

    ``store`` is Hermes's session store, reached at call time because this module imports outside a
    host. ``busy`` overrides the lease read for a caller that already knows, and ``at`` (ms) dates the
    row at a delivery made earlier. ``HELD`` means the row
    was not written and belongs in ``hold``.
    """
    if not session_id or not text:
        return EXISTS
    home = home_of(path)
    if busy is None:
        busy = leased(home, session_id)
    if busy:
        return HELD
    key = key_of(job_id, run)
    db, let_go = _store(home, store)
    if db is None:
        return HELD
    try:
        if _standing(db, session_id, key):
            return EXISTS
        try:
            db.append_message(
                session_id,
                "assistant",
                text,
                display_kind=DISPLAY_KIND,
                display_metadata={"job_id": job_id, "run": run, "routine": key},
                **({"timestamp": at / 1000} if at is not None else {}),
            )
        except Exception as exc:
            logger.warning("gots: couldn't write a routine's answer into its chat (%s)", exc)
            return FAILED
        return WRITTEN
    finally:
        if let_go:
            let_go()


def _store(home: Path, store: Any = None) -> Tuple[Any, Optional[Any]]:
    """That profile's session store, and how to let it go: ``(None, None)`` when the host has none.

    The caller releases the handle. A delivery and a drained row each take one out of the registry, and
    a handle nobody releases is left to the reaper on every tick.
    """
    if store is not None:
        return store, None
    try:
        from hermes_state_registry import acquire, release_or_close
    except Exception:
        logger.debug("gots: couldn't reach Hermes's session store", exc_info=True)
        return None, None
    try:
        try:
            db = acquire(home / "state.db")
        except TypeError:  # a host whose acquire names no path: the launch profile's store
            db = acquire()
    except Exception:
        logger.debug("gots: couldn't open the session store of %s", home, exc_info=True)
        return None, None
    return db, lambda: release_or_close(db)


def _standing(db: Any, session_id: str, key: str) -> bool:
    """Whether this delivery's row already stands in the chat's lineage, archived rows included."""
    try:
        rows = db.get_messages(session_id, include_ancestors=True, include_compacted=True) or []
    except TypeError:  # a host whose read takes no `include_compacted`
        try:
            rows = db.get_messages(session_id, include_ancestors=True) or []
        except Exception:
            return False
    except Exception:
        return False
    for row in rows:
        metadata = row.get("display_metadata") if isinstance(row, dict) else None
        if isinstance(metadata, str):
            if f'"{key}"' in metadata:
                return True
        elif isinstance(metadata, dict) and metadata.get("routine") == key:
            return True
    return False


# -- What a busy chat holds ---------------------------------------------------


def hold(path: Path, session_id: str, text: str, job_id: str, run: str,
         at: Optional[int] = None) -> None:
    """Keep an answer a busy chat would not take, for the next tick."""
    now = int(time.time() * 1000) if at is None else int(at)
    conn = connect(path)
    try:
        conn.execute(
            """INSERT INTO routine_rows (key, session_id, job_id, run, text, attempts, at)
               VALUES (?, ?, ?, ?, ?, 0, ?)
               ON CONFLICT(key) DO UPDATE SET session_id = excluded.session_id,
                 text = excluded.text""",
            (key_of(job_id, run), session_id, job_id, run, text, now),
        )
        conn.commit()
    finally:
        conn.close()


def held(path: Path) -> List[Dict[str, Any]]:
    """Every answer still waiting for its chat, oldest first."""
    if not path.exists():
        return []
    conn = connect(path)
    try:
        rows = conn.execute(
            "SELECT key, session_id, job_id, run, text, at FROM routine_rows ORDER BY at"
        ).fetchall()
    except sqlite3.OperationalError:
        return []
    finally:
        conn.close()
    return [
        {"key": key, "session_id": session, "job_id": job, "run": run, "text": text, "at": at}
        for key, session, job, run, text, at in rows
    ]


def drop(path: Path, key: str) -> None:
    """Forget one held answer: it landed, or its chat will never take it."""
    conn = connect(path)
    try:
        conn.execute("DELETE FROM routine_rows WHERE key = ?", (key,))
        conn.commit()
    finally:
        conn.close()


def drain(path: Path, store: Any = None) -> int:
    """Write every held answer its chat is now free to take. Answers how many landed."""
    rows = held(path)
    if not rows:
        return 0
    db, let_go = _store(home_of(path), store)
    try:
        landed = 0
        now = int(time.time() * 1000)
        for row in rows:
            state = write(path, row["session_id"], row["text"], row["job_id"], row["run"], db)
            if state == HELD:
                if now - int(row["at"] or 0) > MAX_HELD_MS:
                    logger.warning(
                        "gots: the routine %s's answer waited a day for its chat; dropping it",
                        row["job_id"],
                    )
                    drop(path, row["key"])
                continue
            if state == FAILED:
                logger.warning(
                    "gots: the routine %s's answer could not be written into its chat; dropping it",
                    row["job_id"],
                )
            drop(path, row["key"])
            if state == WRITTEN:
                landed += 1
        return landed
    finally:
        if let_go:
            let_go()


async def run(homes: List[Path]) -> None:
    """Drains every served profile's held rows on one tick; ``platform_gots.resume`` drains once at
    start. One loop for all of them: a ticker is one loop's, and a loop per profile on the same one
    would each wait on whichever event the last of them made."""

    async def drain_all() -> None:
        for home in homes:
            try:
                await asyncio.to_thread(drain, db_path(home))
            except Exception:
                logger.debug("gots: couldn't drain the held routine rows in %s", home, exc_info=True)

    await _ticker.run(ROW_TICK_SECONDS, drain_all)
