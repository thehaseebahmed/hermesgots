"""One profile's ``runs/live`` answer: the run maps and the work each one waits on.

The route and a host batch read ask the same question for one profile, so it lives here once.
Everything read is that profile's own: its runs (filtered by ``owned``), its store, its home and
the moments kept against that home.
"""

from __future__ import annotations

import asyncio
import logging
import time
from pathlib import Path
from typing import Any, Callable, Dict, Optional

from . import alerts, builds, delegation, sessions, waits

logger = logging.getLogger(__name__)


def owned_runs(adapter: Any, request: Any) -> Optional[Callable[[str], bool]]:
    """This request's ownership filter for one profile's runs, or None where the seam is absent."""
    owners = getattr(adapter, "_run_owners", None)
    scope = getattr(adapter, "_run_idempotency_scope", None)
    if not isinstance(owners, dict) or not callable(scope):
        return None
    try:
        mine = scope(request)
    except Exception:
        return None
    return lambda run_id: owners.get(run_id) == mine


async def answer(
    adapter: Any,
    path: Path,
    home: Path,
    owned: Optional[Callable[[str], bool]] = None,
) -> Dict[str, Any]:
    """What this profile's chats are running, waiting on and ended at, as ``runs/live`` answers it."""
    roots: Dict[str, str] = {}
    live, run_ids = await asyncio.to_thread(
        sessions.live_runs, adapter, owned=owned, home=home, roots=roots
    )
    # A run held on a prompt is the host's own per-run projection: a question never lands on the
    # run's status, and an approval only on one of the two paths a run takes. On the loop, like
    # `home`: the projection resolves the profile's authority, which a thread doesn't see.
    asked = sessions.prompts(adapter, run_ids)
    held = sessions.held_runs(live, asked)
    try:
        waiting = await asyncio.to_thread(
            sessions.waiting,
            adapter,
            path,
            home,
            owned=owned,
            roots=roots,
            asked=asked,
        )
    except Exception:
        logger.debug("gots: reading waiting sessions failed", exc_info=True)
        waiting = {}
    try:
        # A canvas chat whose build waits on a plan: a build session is outside the chat lists,
        # so the read the app draws Waiting for input from is told from the canvas side.
        building = await asyncio.to_thread(builds.waiting, path)
    except Exception:
        logger.debug("gots: reading waiting canvas builds failed", exc_info=True)
        building = {}
    for session_id, reason in building.items():
        waiting.setdefault(session_id, reason)
    try:
        subagents = await asyncio.to_thread(delegation.live_sessions, home)
    except Exception:
        logger.debug("gots: reading live subagents failed", exc_info=True)
        subagents = {}
    try:
        # The wakes still owed, so a session never reads at rest between its last subagent
        # ending and the wake turn starting; see delegation.waking_sessions.
        wakes = await asyncio.to_thread(delegation.waking_sessions, home)
    except Exception:
        logger.debug("gots: reading owed wakes failed", exc_info=True)
        wakes = {}
    return {
        "object": "gots.runs",
        "sessions": held,
        "run_ids": run_ids,
        "waiting": waiting,
        "subagents": subagents,
        "waking": wakes,
        # When each chat's run last really finished: the dot the app's unread marker wears
        # for a run's end, answered here so a gap in this route's answers can't fake one.
        "ended": alerts.ended_runs(home),
        # The prompts nobody answered in time, and this host's clock, which a wait's
        # `ends_at` is read against.
        "ran_out": waits.ran_out(home),
        "now": int(time.time() * 1000),
    }
