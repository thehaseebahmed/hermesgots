"""What a session's last run failed of, kept where every device can read it.

Hermes closes a turn it gave up on with one notice in the transcript for every failure — a provider's
refusal, a usage window spent, a stream that died — and keeps the provider's own words out of it. The
words ride the run's ending instead, which only a device watching the run sees. So the turn's own end
keeps them here, under the chat that failed, and a second device, or one opened the next morning,
reads the reason rather than the notice.

Hermes 1.0.5+ names the classified provider failure on the same ``on_session_end`` hook beside the
notice: a closed reason, whether it can be retried, when the limit resets and how many attempts were
made. Those four typed fields are kept beside the words, so a failed chat can show a short reason
rather than the provider's notice; a host from before them leaves them None and the old text stands
alone, as it did.
"""

from __future__ import annotations

import logging
import re
import time
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

from .store import connect

logger = logging.getLogger(__name__)

# What Hermes calls a failure it has no words for: the notice says more than these do, so they are
# left behind and the app draws the notice (app/src/chat-next/state.ts guards them the same way).
WORDLESS = frozenset({"agent run failed", "run failed"})
# A provider's own answer, not a transcript: the app draws this on one line under the failed reply.
MAX_TEXT = 2000
# The classifier's closed reason names are lowercase identifiers; anything else — provider prose, an
# error body — is left out rather than stored or synced.
_CLASS_NAME = re.compile(r"^[a-z][a-z0-9_]{0,63}$")


def reason_of(adapter: Any, session_id: str) -> Optional[Tuple[str, int]]:
    """The newest run of the session, and the words it ended with where it failed, or None.

    Hermes keeps every run's pollable status on the adapter the API server serves, terminal ones
    kept for a while after they end — which is where a run's own `error` lives. Read at the turn's
    end, so the run it names is the one the turn was.
    """
    statuses = getattr(adapter, "_run_statuses", None)
    if not isinstance(statuses, dict) or not session_id:
        return None
    mine = [
        status
        for status in list(statuses.values())
        if isinstance(status, dict) and status.get("session_id") == session_id
    ]
    if not mine:
        return None
    latest = max(mine, key=lambda run: float(run.get("updated_at") or 0))
    if str(latest.get("status") or "") != "failed":
        return None
    said = latest.get("error")
    text = said.strip() if isinstance(said, str) else ""
    if not text or text.lower() in WORDLESS:
        return None
    return text[:MAX_TEXT], int(float(latest.get("updated_at") or 0))


def fields_of(kwargs: Any) -> Optional[Dict[str, Any]]:
    """The classifier's four typed fields from the ``on_session_end`` kwargs, or None where absent.

    A host before Hermes 1.0.5 sends none, and a non-provider failure, a success or an interruption
    sends them as None. Only a short identifier-shaped class is kept — never provider response text
    — and a value of the wrong type is dropped to None.
    """
    raw = kwargs.get("failure_class")
    cls = raw.strip() if isinstance(raw, str) else ""
    if not cls or not _CLASS_NAME.match(cls):
        return None
    retryable = kwargs.get("failure_retryable")
    resets_at = kwargs.get("failure_resets_at")
    attempts = kwargs.get("failure_attempts")
    return {
        "failure_class": cls,
        "failure_retryable": retryable if isinstance(retryable, bool) else None,
        "failure_resets_at": (
            resets_at
            if isinstance(resets_at, (int, float)) and not isinstance(resets_at, bool) and resets_at > 0
            else None
        ),
        "failure_attempts": (
            attempts
            if isinstance(attempts, int) and not isinstance(attempts, bool) and attempts >= 0
            else None
        ),
    }


def write(
    path: Path,
    session_id: str,
    text: str,
    at: int,
    fields: Optional[Dict[str, Any]] = None,
) -> None:
    """Keeps the session's newest failure, replacing an older one: a chat shows its last one.

    ``fields`` are the classifier's four typed fields when the host sent them, else None, which
    leaves those columns empty for a store or a host that knows none.
    """
    fields = fields or {}
    retryable = fields.get("failure_retryable")
    conn = connect(path)
    try:
        conn.execute(
            """INSERT OR REPLACE INTO session_failures (
                   session_id, text, at, failure_class, failure_retryable, failure_resets_at,
                   failure_attempts
               ) VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (
                session_id,
                text,
                at,
                fields.get("failure_class"),
                None if retryable is None else int(bool(retryable)),
                fields.get("failure_resets_at"),
                fields.get("failure_attempts"),
            ),
        )
    finally:
        conn.close()


def read(path: Path, session_id: str) -> Optional[Dict[str, Any]]:
    """What the session's last failed run ended with, or None where nothing is kept."""
    if not session_id or not path.exists():
        return None
    conn = connect(path)
    try:
        row = conn.execute(
            """SELECT text, at, failure_class, failure_retryable, failure_resets_at,
                      failure_attempts
               FROM session_failures WHERE session_id = ?""",
            (session_id,),
        ).fetchone()
    finally:
        conn.close()
    if not row:
        return None
    return {
        "text": row[0],
        "at": row[1],
        "failure_class": row[2],
        "failure_retryable": None if row[3] is None else bool(row[3]),
        "failure_resets_at": row[4],
        "failure_attempts": row[5],
    }


def clear(path: Path, session_id: str) -> None:
    """Forgets a session's failure: nothing reads a chat that is gone."""
    if not path.exists():
        return
    conn = connect(path)
    try:
        conn.execute("DELETE FROM session_failures WHERE session_id = ?", (session_id,))
    finally:
        conn.close()


def after_run(**kwargs: Any) -> None:
    """The ``on_session_end`` hook: a turn that failed keeps what its run ended with."""
    try:
        if not kwargs.get("failed") or kwargs.get("interrupted"):
            return
        session_id = kwargs.get("session_id") or ""
        if not session_id:
            return
        fields = fields_of(kwargs)
        from . import sessions

        path, home = sessions._paths()
        # Only one of the app's chats: another surface's session has no chat to draw it in, and its
        # store is not this one's to grow.
        if not path.exists() or not sessions.record_for(path, home, session_id):
            return
        found = reason_of(sessions.adapter, session_id)
        # A failed turn that kept neither words nor a provider class has nothing to say: Hermes's
        # own wordless notice, or a run this host can no longer read. The row the session's last
        # failure left is not this turn's, and a notice reading it would state an error this run
        # never ended with — so it goes, and the notice falls back to its kind's own line. The app
        # draws Hermes's notice for those failures itself, so nothing is lost from the thread.
        if found is None and fields is None:
            clear(path, session_id)
            return
        text, at = found if found is not None else ("", int(time.time()))
        write(path, session_id, text, at, fields)
    except Exception:
        logger.debug("gots: couldn't keep what a turn failed of", exc_info=True)
