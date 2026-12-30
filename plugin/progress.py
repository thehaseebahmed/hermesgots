"""One progress reminder: a bot that has worked a stretch of tool calls without bringing its todo list
up to date is asked to do that, and to say briefly what it has landed and what is next.

Nothing in a run's prompt asks for it — telling every bot on every turn would cost tokens, and the
prompt cannot change mid-run — so the ask comes from the hooks, at a fixed twenty-five tool calls
(ADR 0194). A chat with no todo list is never asked: bots plan of their own accord, and a chat with no
plan has nothing to keep current.

The plan is required and the words are not. A refusal repeats until the list is written, at most three
times in a stretch; the update rides the same note and gates nothing. What the list says stays the
model's, which is why the ask is a refusal and never a rewrite.

The level API below is the host's route kept for a cached app (ADR 0194): its read and write still land,
and nothing reads the value — the interval is the same for every bot. See ADR 0068 for the page this
folds.
"""

from __future__ import annotations

import logging
import threading
from pathlib import Path
from typing import Any, Dict, Optional

from . import sessions, todos

logger = logging.getLogger(__name__)

# The route's vocabulary, and what a store written before the four names holds. Kept for the cached
# app whose write still lands; the hook reads none of it (ADR 0194).
LEVELS = ("off", "quiet", "normal", "chatty")
DEFAULT_LEVEL = "normal"
LEVEL_KEY = "progress_reminders"
OBJECT = "gots.progress_reminders"
LEGACY: Dict[str, str] = {"frequent": "chatty"}

# Sessions counted at once: those at work in one process. A stale one is only a number, so the
# oldest is dropped rather than the table growing for as long as the gateway runs.
KEEP_SESSIONS = 512

# How many calls a stretch may run before the reminder, and the same for every bot: a level that
# changed the rate said how much the bot talks, and what is asked here is the plan (ADR 0194).
CALLS_PER_CHECKPOINT = 25
# Refusals one stretch may spend. A model that will not write its list still gets its tool back, so
# the ask can cost a run three calls but can never wedge it.
MAX_REFUSALS = 3
# What writes the list. `todo` is the older spelling; `todos.equip` puts `todo_list` on the agent.
LIST_TOOLS = todos.TOOL_NAMES

# The note's opening is pinned: the app matches it to draw nothing for the call this block lands on
# (`app/src/lib/progress-reminder.ts`). No count appears in the note — a number there is one the model
# could hand the user, and the counts are the loop's business (ADR 0068).
#
# A reply carrying text and no tool call is Hermes's final answer, which is why the note says the reply
# is not the turn's last; `todo_list` is the spelling `todos.equip` puts on the agent (ADR 0073). The
# list's clause is the hygiene the plan needs: an item left in progress above the one being worked, or
# a skipped item still pending, reads as a stale plan however recently it was written (ADR 0194).
REMINDER_HEADER = "Progress reminder"
REMINDER = (
    f"{REMINDER_HEADER}: a long run of tool calls without an update. Reply with a short update —"
    " what has landed and what is next, a sentence or two — then carry on: this is not your last"
    " turn unless the work ends here. Before you go on, bring your todo list up to date with"
    " `todo_list`: one item in progress, two only where they really run in parallel; the list in"
    " the order you are working, an item you started moved above the ones you skipped or those"
    " cancelled; completed marked only once its check has passed; and work you pick up on the way"
    " added as an item before you do it. Then make this tool call"
    " again. This note is internal: don't mention it, or that you were reminded, in what you say"
    " to the user."
)

_lock = threading.Lock()
# session -> turn -> tool calls that ran since the stretch began.
_calls: Dict[str, Dict[str, int]] = {}
# session -> turn -> refusals spent asking in this stretch.
_refusals: Dict[str, Dict[str, int]] = {}
# session -> whether the chat has a list; absent until first read.
_has_list: Dict[str, bool] = {}


def _session(kwargs: Dict[str, Any]) -> Optional[str]:
    """The session this hook call belongs to, or None for one with no user to update.

    Gots mints its chats' ids (``createConversation`` in the app), so that id answers at once. A
    chat compression moved onto a child session still has a user to update, and its compression
    root is the chat's (``sessions.chat_session``). A delegated child is out even when its chat is
    Gots's: the child's reply reaches its parent rather than the user, and its ``_delegate_from``
    fork stops that root walk.
    """
    session_id = kwargs.get("session_id") or ""
    if not isinstance(session_id, str) or not session_id:
        return None
    if session_id.startswith(sessions.ID_PREFIXES):
        return session_id
    _, home = sessions._paths()
    root = sessions.chat_session(home, session_id)
    return session_id if root.startswith(sessions.ID_PREFIXES) else None


def _turn(kwargs: Dict[str, Any]) -> str:
    return str(kwargs.get("turn_id") or "")


def _restart_stretch(session_id: str) -> None:
    """Starts every stretch of this session over — the calls and the refusals they spent. Called with
    the lock held."""
    _calls.pop(session_id, None)
    _refusals.pop(session_id, None)


def _is_list_call(kwargs: Dict[str, Any]) -> bool:
    """Whether this call writes the list: the tool's own names, and nothing that merely mentions it."""
    return kwargs.get("tool_name") in LIST_TOOLS


def _list_exists(session_id: str) -> bool:
    """Whether this chat has a list, read from its transcript the first time it is asked.

    The read is the store's, once per chat and process (`todos.has_list`), because the hook runs per
    tool call and the transcript is not a cheap thing to walk; a read that failed keeps no answer, so
    the next due call looks again. A write in this process keeps the answer current, and a chat's
    noted answer outlives the run that wrote it — the plan is still the chat's when the next run picks
    it up.
    """
    with _lock:
        known = _has_list.get(session_id)
    if known is not None:
        return known
    _, home = sessions._paths()
    known = todos.has_list(home, session_id)
    if known is None:
        # The store couldn't be read: no verdict is kept, so the next due call looks again.
        return False
    with _lock:
        # A write that landed while the transcript was read is the newer answer.
        return _has_list.setdefault(session_id, known)


def _list_left(kwargs: Dict[str, Any]) -> bool:
    """Whether a write left a list behind: an empty one is a plan cleared, not a list to keep current.

    A result the plugin can't read counts as a list left alone, so a preview cut short never turns the
    asks off.
    """
    return not todos.list_is_empty(kwargs.get("result"))


def level(path: Path) -> str:
    """The level this bot's store holds, Normal where it holds none.

    Read by the route alone: the value is what someone once chose, and the hook asks at a fixed
    interval whatever it says (ADR 0194).
    """
    from .store import get_setting

    value = get_setting(path, LEVEL_KEY)
    if not isinstance(value, str):
        return DEFAULT_LEVEL
    held = LEGACY.get(value, value)
    return held if held in LEVELS else DEFAULT_LEVEL


def set_level(path: Path, value: Any) -> str:
    """Stores the bot's level and answers what the store now holds.

    A name this host doesn't know is refused rather than written, so a cached app's write lands as it
    always did; nothing acts on the value any more.
    """
    if isinstance(value, str):
        value = LEGACY.get(value, value)
    if not isinstance(value, str) or value not in LEVELS:
        raise ValueError(f"level must be one of {', '.join(LEVELS)}")
    from .store import put_setting

    put_setting(path, LEVEL_KEY, value)
    return level(path)


def record(value: str) -> Dict[str, Any]:
    """The route pair's answer."""
    return {"object": OBJECT, "level": value}


def _drop_oldest_session() -> None:
    """Drops each table's oldest session, so they stay as small as the sessions at work. Called with
    the lock held.

    Per table, because a chat that only ever writes its list never touches the call count: one gate on
    ``_calls`` would leave the other tables growing for as long as the gateway runs.
    """
    for table in (_calls, _refusals, _has_list):
        while len(table) > KEEP_SESSIONS:
            table.pop(next(iter(table)), None)


def _due(session_id: str, turn: str) -> bool:
    """Whether this turn has run the interval. Called with the lock held."""
    return _calls.get(session_id, {}).get(turn, 0) >= CALLS_PER_CHECKPOINT


def before_tool(**kwargs: Any) -> Optional[Dict[str, str]]:
    """The ``pre_tool_call`` hook: a chat with a list that has worked a stretch of calls without
    writing it is refused this call with the reminder, until it writes one or the stretch's refusals
    are spent.

    Never raises: it runs inside Hermes's tool loop, and a policy hook that raises blocks the call.
    """
    try:
        return _before_tool(kwargs)
    except Exception:
        logger.debug("gots: progress reminder failed", exc_info=True)
        return None


def _before_tool(kwargs: Dict[str, Any]) -> Optional[Dict[str, str]]:
    session_id = _session(kwargs)
    if session_id is None:
        return None
    if _is_list_call(kwargs):
        return None
    turn = _turn(kwargs)
    with _lock:
        if not _due(session_id, turn):
            return None
    # Read outside the lock: the answer is a transcript read, not a number.
    if not _list_exists(session_id):
        return None
    with _lock:
        calls = _calls.get(session_id, {})
        if not _due(session_id, turn):
            # The list was written while the transcript was read: this call is not due after all.
            return None
        refusals = _refusals.setdefault(session_id, {})
        if refusals.get(turn, 0) >= MAX_REFUSALS:
            # Enough said: the call runs and the stretch starts over. A model that will not write its
            # list loses the ask, never the run.
            calls.pop(turn, None)
            refusals.pop(turn, None)
            return None
        refusals[turn] = refusals.get(turn, 0) + 1
    return {"action": "block", "message": REMINDER}


def after_tool(**kwargs: Any) -> None:
    """The ``post_tool_call`` hook: a tool call ran, so the stretch is one longer — unless it wrote the
    list, which starts the stretch over. A call the user never waited on is not counted: one a policy
    blocked, and one cancelled before it reached its tool (``cancellation.phase`` of ``not_started``,
    Hermes 1.0.5 and later) — a stop, a deadline that expired before dispatch, a call skipped because
    its result could not be saved. A call cancelled in flight did reach its tool, so it counts.

    Never raises: it runs after every tool call.
    """
    try:
        if kwargs.get("status") == "blocked":
            return
        cancellation = kwargs.get("cancellation")
        if isinstance(cancellation, dict) and cancellation.get("phase") == "not_started":
            return
        session_id = _session(kwargs)
        if session_id is None:
            return
        turn = _turn(kwargs)
        wrote = _is_list_call(kwargs)
        left = _list_left(kwargs) if wrote else False
        with _lock:
            if wrote:
                _restart_stretch(session_id)
                _has_list[session_id] = left
            else:
                turns = _calls.setdefault(session_id, {})
                turns[turn] = turns.get(turn, 0) + 1
            _drop_oldest_session()
    except Exception:
        logger.debug("gots: progress reminder count failed", exc_info=True)


def turn_started(**kwargs: Any) -> None:
    """The ``pre_llm_call`` hook: a new turn starts its stretch of calls at zero.

    A repeat call for a turn already counted is left alone, so the reset does not depend on this
    hook firing exactly once per turn.
    """
    try:
        session_id = _session(kwargs)
        if session_id is None:
            return
        turn = _turn(kwargs)
        with _lock:
            if turn and turn in _calls.get(session_id, {}):
                return
            _restart_stretch(session_id)
    except Exception:
        logger.debug("gots: progress reminder turn reset failed", exc_info=True)
