"""How long a prompt still waits, and which ones ran out with nobody answering.

Hermes gives every approval and question a time limit (``approvals.timeout``,
``agent.clarify_timeout``). Past it, the prompt is gone: a command is blocked, and a question lets the
agent go on with its own choice. Either way the reader who was away sees nothing of it in a list, so
``runs/live`` carries both halves: ``ends_at`` on a wait, and ``ran_out`` for one that ended unanswered.

The end comes from Hermes's own hook (``on_human_input_resolved``), whose ``outcome`` says how the wait
ended, so nothing here reads a sentence or guesses from a prompt that disappeared. Kept in memory and
bounded, like a run's end (``alerts.ended_runs``): a gateway restart forgets both.
"""

from __future__ import annotations

import logging
import threading
import time
from pathlib import Path
from typing import Any, Dict, Optional

from .profile_scope import current_home_key, home_key
from . import clarify, sessions

logger = logging.getLogger(__name__)

# What a list calls each prompt, by the hook's own kind. The other kinds (a sudo password, a secret)
# are no row's reason.
KINDS = {"clarify": "question", "approval": "approval"}
# How each kind's wait says nobody answered: ``tools/clarify_tool.py`` and ``approval/gateway_wait.py``.
RAN_OUT = frozenset({"timed_out", "timeout"})
# The endings that are the reader's own answer, which clears what ran out before it.
ANSWERED = frozenset({"submitted", "once", "session", "always", "deny"})
KEEP_MS = 24 * 3600 * 1000
MAX_KEPT = 256

_lock = threading.Lock()
# Each open question's end in ms, by prompt id, for the prompts Hermes doesn't stamp itself.
_ends: Dict[str, int] = {}
# The last prompt that ran out in each chat, by the session the chat began as.
_ran_out: Dict[str, Dict[str, Any]] = {}


def _bound(kept: Dict[str, Any]) -> None:
    """Drops the oldest entries past the cap; both maps are written in time order."""
    while len(kept) > MAX_KEPT:
        kept.pop(next(iter(kept)))


def opened(**kwargs: Any) -> None:
    """``on_session_prompt``: a question opened, so its limit starts now.

    Hermes stamps ``deadline_at`` on an approval, and on a question only for its local viewers, so a
    question asked over the API has its end worked out here. The hook runs in the owning profile's
    scope, which is whose limit applies.
    """
    try:
        prompt_id = kwargs.get("prompt_id")
        if kwargs.get("kind") != "clarify" or not isinstance(prompt_id, str) or not prompt_id:
            return
        seconds = clarify._timeout()
        if seconds is None:
            return
        with _lock:
            _ends[prompt_id] = int((time.time() + seconds) * 1000)
            _bound(_ends)
    except Exception:
        logger.debug("gots: couldn't note a question's limit", exc_info=True)


def closed(**kwargs: Any) -> None:
    """``on_session_prompt_settled``: the prompt no longer waits."""
    with _lock:
        _ends.pop(kwargs.get("prompt_id"), None)


def ends_at(prompt: Dict[str, Any]) -> Optional[int]:
    """When a pending prompt runs out, in ms, or None where it waits without limit or can't be told."""
    stamped = prompt.get("deadline_at")
    if isinstance(stamped, (int, float)) and not isinstance(stamped, bool):
        return int(stamped * 1000)
    with _lock:
        return _ends.get(prompt.get("prompt_id"))


def resolved(**kwargs: Any) -> None:
    """``on_human_input_resolved``: a wait on a person ended. Never raises: it runs in the wait."""
    try:
        kind = KINDS.get(kwargs.get("kind"))
        outcome = kwargs.get("outcome")
        session_id = kwargs.get("session_id")
        if kind is None or not isinstance(session_id, str) or not session_id:
            return
        if outcome in RAN_OUT:
            key = _chat(session_id)
            with _lock:
                _ran_out.pop(key, None)
                _ran_out[key] = {"kind": kind, "at": int(time.time() * 1000), "home": current_home_key()}
                _bound(_ran_out)
        elif outcome in ANSWERED:
            key = _chat(session_id)
            with _lock:
                _ran_out.pop(key, None)
    except Exception:
        logger.debug("gots: couldn't note how a prompt ended", exc_info=True)


def _chat(session_id: str) -> str:
    """The session the chat began as, which is the one the app knows (``alerts._note_end``)."""
    from hermes_constants import get_hermes_home

    return sessions.chat_root(Path(get_hermes_home()), session_id)


def ran_out(home: Path, now: Optional[int] = None) -> Dict[str, Dict[str, Any]]:
    """Each of this profile's chats' last unanswered prompt, for ``runs/live``; one a day old is let go."""
    at = int(time.time() * 1000) if now is None else now
    mine = home_key(home)
    with _lock:
        for gone in [key for key, one in _ran_out.items() if at - one["at"] > KEEP_MS]:
            _ran_out.pop(gone, None)
        return {
            key: {"kind": one["kind"], "at": one["at"]}
            for key, one in _ran_out.items()
            if one["home"] == mine
        }
