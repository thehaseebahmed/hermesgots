"""The chat a routine's answer lands in.

A routine names where its answer goes in the target half of its ``deliver`` ref, which is what Hermes
hands the adapter: ``gots`` or ``main`` is the bot's main chat, and anything else names one of the
bot's chats by the id its own screens open. A ref naming nothing this store holds delivers to the main
chat, because a lost answer is worse than a wrong chat.

The answer is the Hermes **session** the chat's transcript is written in, never the chat's own id: the
app keys its records by an id of its making and names the session inside them. A main chat no record
and no canonical Bot Chat can name is no target at all, and the delivery writes nothing.
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any, Optional

from . import chats, sessions
from .store import home_of

logger = logging.getLogger(__name__)

# What a ref says when it means the main chat: a bare channel, the home channel's own value, or the
# address ADR 0081 wrote into stored jobs.
MAIN_REFS = frozenset({"", "gots", chats.MAIN})


def session_for(ref: str, path: Path) -> Optional[str]:
    """The session the ref addresses, read out of this store's chat records.

    A ref is a chat's own id, or a Hermes session id for a chat (what a bot running inside one can
    read from its own context); anything else this store can't name lands in Main.
    """
    named = (ref or "").strip()
    if named and named not in MAIN_REFS:
        session = _session_of(chats.one(path, named))
        if session:
            return session
        if _is_chat(home_of(path), named):
            return named
        logger.warning("gots: no chat of this bot holds '%s', so its answer lands in Main", named)
    return main_session(path)


def _is_chat(home: Path, session_id: str) -> bool:
    """Whether that id is a session one of this app's chats runs in."""
    try:
        return bool(sessions.is_chat(home, session_id))
    except Exception:
        logger.debug("gots: couldn't ask whether %s is a chat's session", session_id, exc_info=True)
        return False


def main_session(path: Path) -> Optional[str]:
    """The bot's main chat: the session its Main record names, else the canonical Bot Chat's."""
    for entry in chats.read(path).values():
        value = entry.get("value")
        if isinstance(value, dict) and value.get(chats.MAIN):
            session = _session_of(entry)
            if session:
                return session
    found = sessions.bot_chat(home_of(path))
    session = found.get("id") if isinstance(found, dict) else None
    return session if isinstance(session, str) and session else None


def _session_of(entry: Any) -> Optional[str]:
    """The Hermes session a chat record names, or None for a record that names none."""
    value = entry.get("value") if isinstance(entry, dict) else None
    session = value.get("hermesSessionId") if isinstance(value, dict) else None
    return session if isinstance(session, str) and session else None
