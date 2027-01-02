"""The chat a routine's answer lands in, when it names one.

A routine names where its answer goes in the target half of its ``deliver`` ref, which is what Hermes
hands the adapter: ``gots`` or ``main`` is the bot's inbox, and anything else names one of the bot's
chats by the id its own screens open. A ref naming no chat this store holds goes to the inbox too
(``inbox.py``), never silently to the main chat.

The answer is the Hermes **session** the chat's transcript is written in, never the chat's own id: the
app keys its records by an id of its making and names the session inside them.
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any, Optional

from . import chats, sessions
from .store import home_of

logger = logging.getLogger(__name__)

# What a ref says when it means the main chat: a bare channel, the home channel's own value, or the
# address ADR 0081 wrote into stored jobs. Such a ref goes to the inbox now.
MAIN_REFS = frozenset({"", "gots", chats.MAIN})


def session_for(ref: str, path: Path) -> Optional[str]:
    """The session the ref addresses, or None when it names no chat this store holds.

    A ref is a chat's own id, or a Hermes session id for a chat (what a bot running inside one can
    read from its own context). A bare or main ref, or a ref this store can find no chat for, is
    None: the delivery belongs in the inbox rather than in some other conversation.
    """
    named = (ref or "").strip()
    if not named or named in MAIN_REFS:
        return None
    session = _session_of(chats.one(path, named))
    if session:
        return session
    if _is_chat(home_of(path), named):
        return named
    logger.debug("gots: no chat of this bot holds '%s'; the answer goes to the inbox", named)
    return None


def _is_chat(home: Path, session_id: str) -> bool:
    """Whether that id is a session one of this app's chats runs in."""
    try:
        return bool(sessions.is_chat(home, session_id))
    except Exception:
        logger.debug("gots: couldn't ask whether %s is a chat's session", session_id, exc_info=True)
        return False


def _session_of(entry: Any) -> Optional[str]:
    """The Hermes session a chat record names, or None for a record that names none."""
    value = entry.get("value") if isinstance(entry, dict) else None
    session = value.get("hermesSessionId") if isinstance(value, dict) else None
    return session if isinstance(session, str) and session else None
