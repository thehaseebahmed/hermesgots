"""News worth a push while the app is closed, beyond a session that waits on the user (``push.py``).

A run that finished or failed, and a routine that failed come from here (a merged pull request is
resolved by ``merges.py``, a project that couldn't be set up by ``clones.py`` and ``repos.py``). Each
is its own kind of push, so a device picks which it wants. Most come from hooks; the routines are
looked up every few minutes, because nothing in Hermes tells the plugin when the scheduler moves.
"""

from __future__ import annotations

import asyncio
import logging
import threading
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

from . import failures, notice, push, sessions
from .profile_scope import home_key, scoped
from .store import db_path

logger = logging.getLogger(__name__)

INTERVAL_S = 300
# A routine run that failed longer ago than this is history, not news (the first pass after an
# update would otherwise push every old failure).
ROUTINE_FRESH_S = 30 * 60

_lock = threading.Lock()
# The reply each session's run last gave, kept from `post_llm_call` until the run's news is told or
# held: the words a finished run's notification carries. In memory and bounded.
_replies: Dict[str, str] = {}
# A finished run whose session still had subagents at work, kept until they are gone: session id ->
# its profile's home, and the words its turn ended on, or None for a turn that ended without any. In memory, like
# `_replies`: a restart loses this, and the held news with it.
_held: Dict[str, Tuple[str, Optional[str]]] = {}
# When each chat's run last really finished, by the session a chat began as: what ``runs/live``
# answers so the app's unread dot can mean "the run ended" without guessing one. The app used to
# read an end off a session leaving its run map, which a single missing answer imitates and which it
# never sees at all when the app is closed; the run's real end is this, the moment nothing of it
# still works. In memory like `_replies`, and bounded: a day's ends, and no more.
_ended: Dict[Tuple[str, str], int] = {}
ENDED_KEEP_MS = 24 * 3600 * 1000
ENDED_MAX = 256


def _note_end(session_id: str, home: Path, now: Optional[int] = None) -> None:
    """Keeps the moment a run of this chat finished, under the session the chat began as.

    Keyed like every other run map (`sessions.chat_root`): a chat compression moved on to a child
    session is still the chat the device knows, and a subagent's own turn — a fork off the chat — is
    filed under the chat rather than under a session no chat has. A walk that fails keeps the id it
    was given, which is what `runs/live` does with an answer it can't resolve either.
    """
    at = int(time.time() * 1000) if now is None else now
    try:
        key = sessions.chat_root(home, session_id)
    except Exception:
        logger.debug("gots: couldn't key %s's end", session_id, exc_info=True)
        key = session_id
    with _lock:
        _ended[(home_key(home), key)] = at
        if len(_ended) > ENDED_MAX:
            for gone in sorted(_ended, key=lambda one: _ended[one])[: len(_ended) - ENDED_MAX]:
                _ended.pop(gone, None)


def ended_runs(home: Path, now: Optional[int] = None) -> Dict[str, int]:
    """Each of this profile's chats' last run end, for ``runs/live``: the moments a dot may be read from.

    An end older than the window is let go as it is read: a chat the reader left days ago is
    history, and dotting it would be a claim about a run nobody remembers.
    """
    at = int(time.time() * 1000) if now is None else now
    mine = home_key(home)
    with _lock:
        for gone in [key for key, when in _ended.items() if at - when > ENDED_KEEP_MS]:
            _ended.pop(gone, None)
        return {chat: when for (owner, chat), when in _ended.items() if owner == mine}



def _text(value: Any) -> Optional[str]:
    return value if isinstance(value, str) and value else None


def turn_started(**kwargs: Any) -> None:
    """``pre_llm_call``: when a session's turn began (the hook fires per model call, so the first).

    A turn that starts on a session whose news is still held is that run going on, not ending: a
    subagent's wake resumes the conversation, and a user who writes again is looking at the chat.
    The hold is dropped rather than told — the run that is now running will say what it did when it
    ends, however short that turn is.
    """
    session_id = _text(kwargs.get("session_id"))
    # Any surface's turn: only a chat's news is ever held, and Main's turns come from the gateway's
    # own surface rather than the API server (``turn_finished``).
    if not session_id:
        return
    with _lock:
        dropped = session_id in _held
        _held.pop(session_id, None)
    if dropped:
        logger.debug("gots: %s started again, so its held news is the turn before's", session_id)


def after_llm(**kwargs: Any) -> None:
    """``post_llm_call``: keeps the paragraph the run's notice will say, so its end has it.

    The words are the answer the user was shown, overwritten by each model call of the turn, so the
    run's own end reads the last one. They are kept as the notice carries them — the reply's last
    paragraph, on one line, cut at the body's bound — so a host that has run hundreds of turns holds
    a few kilobytes rather than every reply it ever gave. ``turn_finished`` takes them: a run told at
    once carries them into the notice, a run held over its subagents carries them with the hold.
    Nothing is read back from the transcript afterwards, which a compressed or restarted session
    would have moved on from.
    """
    try:
        session_id = _text(kwargs.get("session_id"))
        said = kwargs.get("assistant_response")
        if not session_id or not isinstance(said, str) or not said.strip():
            return
        words = notice.paragraph_of(said)
        if not words:
            return
        with _lock:
            if len(_replies) > 512:
                _replies.clear()
            _replies[session_id] = words
    except Exception:
        logger.debug("gots: couldn't keep a reply", exc_info=True)


def _busy(home: Path) -> Dict[str, int]:
    """Every session on this host that still has work, read once.

    ``delegation.live_sessions`` is what ``runs/live`` reports to the app, and
    ``delegation.waking_sessions`` is the map beside it: a finished subagent whose wake run is still
    owed. Between the one ending and its wake turn starting there is a moment with no live run and
    no running subagent, and that moment is not the conversation at rest — a notification then would
    say the run was over just as the bot resumes it. Both maps are keyed by the chat's root session
    and one read each answers every session the app draws, so a pass that asks about several holds
    reads them once. A read that fails says nothing, and holds nothing back.
    """
    from . import delegation

    busy: Dict[str, int] = {}
    try:
        busy.update(delegation.live_sessions(home))
    except Exception:
        logger.debug("gots: couldn't read the subagents still at work", exc_info=True)
    try:
        for root, count in delegation.waking_sessions(home).items():
            busy[root] = busy.get(root, 0) + count
    except Exception:
        logger.debug("gots: couldn't read the wake runs still owed", exc_info=True)
    return busy


def _own_turn(home: Path, session_id: str) -> bool:
    """Whether this turn is the chat's own rather than a subagent's, for the run's news.

    The chat answers at the session it began as and tells its news from that session, or from the
    child compression moved it on to — Hermes moves the chat itself, so that turn is still the chat's.
    A delegation forks a session off the chat and keeps its own id, and its turn's end is not the
    run's: the chat's own turn says that, and the fork's own news is a question or an approval it
    stops on, which every session may tell.

    Two reads, the ones `is_chat` and `_note_end` already make: a store that cannot answer tells, as
    it did before, since a missing notice is worse than a run announced by the fork that finished it.
    """
    try:
        root = sessions.chat_root(home, session_id)
        chain = sessions.chat_session(home, session_id)
    except Exception:
        logger.debug("gots: couldn't tell whose turn %s is", session_id, exc_info=True)
        return True
    # The chat's own session, or the continuation of it compression wrote: the walk `chat_session`
    # takes ends where `chat_root` finds the chat, so nothing forked between the two.
    return root == session_id or chain == root


def _working(home: Path, session_id: str, busy: Optional[Dict[str, int]] = None) -> bool:
    """Whether the session still has work of its own — the other half of a finished run."""
    try:
        root = sessions.chat_session(home, session_id)
    except Exception:
        logger.debug("gots: couldn't tell whether %s still works", session_id, exc_info=True)
        return False
    return (busy if busy is not None else _busy(home)).get(root, 0) > 0


def _hold(session_id: str, home: Path, body: Optional[str]) -> None:
    """Keeps a finished run's news — and its words — until its subagents are gone, bounded."""
    with _lock:
        if len(_held) > 512:
            _held.clear()
        _held[session_id] = (home_key(home), body)


def tell_finished(path: Path, home: Path) -> int:
    """Tells the runs held at their turn's end that have really finished; how many went.

    A run finishes when it has ended and no work it left still runs — no subagent, and no wake run
    still owed — so a turn that ended over live subagents parked its ``run_done`` here rather than
    telling the user the run was over while it still worked. The words the turn ended on were
    parked with it, since the reply is not read back later. Asked where a turn ends — a wake, or the
    user's own next turn — and from the every-few-minutes pass, which is the answer when nothing
    else ends a turn of that session: the conversation can be left waiting on the user with the
    subagents long since gone.
    """
    mine = home_key(home)
    with _lock:
        # This profile's alone: another's is told against its own store, devices and subagents.
        held = [session_id for session_id, (owner, _) in _held.items() if owner == mine]
    busy = _busy(home)
    told = 0
    for session_id in held:
        if _working(home, session_id, busy):
            continue
        with _lock:
            if session_id not in _held:
                # Another look told it between the two reads; one notice is the point.
                continue
            _, words = _held.pop(session_id)
        push.notify("run_done", session_id, path, body=words)
        _note_end(session_id, home)
        told += 1
    return told


def turn_finished(**kwargs: Any) -> None:
    """``on_session_end``: a turn of one of Gots's chats ended. Never raises."""
    try:
        session_id = _text(kwargs.get("session_id"))
        if not session_id:
            return
        # The app's chats run on the API server; Main runs on the gateway's own surface (a Bot Chat
        # is a local session), so a turn from anywhere else is let in only when it is Main's.
        api = kwargs.get("platform") in (None, "api_server")
        with _lock:
            # Released here whichever way the turn went: a reply is only ever news of the run it
            # was said in, and one kept past its own end would be the next turn's lie.
            words = _replies.pop(session_id, None)
        stopped = sessions.outcome(**kwargs)
        path, home = sessions._paths()
        # A compressed child's turn and a subagent's end here too, and both are the chat's own
        # work: this is the chat's news, told for them (``sessions.chat_kind`` follows the ancestry).
        kind = sessions.chat_kind(home, session_id)
        if kind is None or (not api and kind != "main"):
            return
        record = sessions.record_for(path, home, session_id) if path.exists() else None
        # A turn's end is where an earlier held run can have finished: its subagents may be gone.
        tell_finished(path, home)
        # The run's end, for the app's unread dot, whatever this turn is told as: a short turn and a
        # plan waiting on review say nothing, but the run is over all the same. A run that still has
        # subagents at work has not ended, and its end is noted when they are gone — and a run the
        # reader stopped is not news to anyone: what it said is where they left it, and the dot is
        # for work that came back unasked.
        working = _working(home, session_id)
        if not working and not stopped.interrupted:
            _note_end(session_id, home)
        if stopped.failed:
            # A subagent's failure is the chat's news however the fork is judged: a batch whose
            # member failed can end without the chat's own turn ever saying so.
            push.notify("run_failed", session_id, path, body=_failed_body(path, session_id))
        elif (
            stopped.finished
            # A subagent's own turn ends here too, and a finished fork is not the run's end: the
            # chat's own turn says that, and it is the one the news waits for.
            and _own_turn(home, session_id)
            # A plan waiting for review is told as such.
            and not (record and record["mode"] == "plan")
        ):
            # The turn ended, but the run may not have: subagents this turn left at work carry it
            # on, and the run finishes only when they are gone. Their absence is what the news
            # waits for, so it goes then rather than now — with the words this turn ended on, kept
            # beside it, since nothing reads a reply back once the turn is over.
            if working:
                _hold(session_id, home, words)
            else:
                push.notify("run_done", session_id, path, body=words)
    except Exception:
        logger.debug("gots: couldn't tell a turn's end", exc_info=True)


def _failed_body(path: Path, session_id: str) -> Optional[str]:
    """What a failed run ended with, as a notice says it: the error ``failures.after_run`` kept.

    That hook is registered before this one, so the row it wrote is this turn's failure. A run that
    failed with nothing worth saying — Hermes's own wordless notice — says None, and keeps the
    kind's line.
    """
    try:
        found = failures.read(path, session_id)
    except Exception:
        logger.debug("gots: couldn't read what %s failed of", session_id, exc_info=True)
        return None
    said = _text((found or {}).get("text"))
    if not said:
        return None
    return notice.flatten(said) or None


def _finished_recently(row: Dict[str, Any], now: float) -> bool:
    text = _text(row.get("finished_at"))
    if not text:
        return False
    try:
        # The ledger writes Hermes's clock; a time without an offset is the host's own.
        at = datetime.fromisoformat(text).astimezone().timestamp()
    except ValueError:
        return False
    return 0 <= now - at <= ROUTINE_FRESH_S


def check_routines(path: Path, now: Optional[float] = None) -> int:
    """Pushes the routine runs that failed since the last pass. Returns how many."""
    now = time.time() if now is None else now
    try:
        from cron.executions import list_executions
        from cron.jobs import list_jobs
    except ImportError:
        return 0
    told = 0
    for job in list_jobs(include_disabled=True):
        job_id = _text(job.get("id"))
        if not job_id:
            continue
        for row in list_executions(job_id=job_id, limit=3):
            # Like the Routines screen: a delivery that failed after a good run is a failure too.
            failed = row.get("status") == "failed" or row.get("delivery_outcome") == "failed"
            if not failed or not _finished_recently(row, now):
                continue
            if push.once(path, f"routine_failed:{job_id}:{row.get('id')}"):
                push.notify("routine_failed", job_id, path, title=_text(job.get("name")))
                told += 1
    return told


def check(hermes_home: Path, now: Optional[int] = None) -> None:
    """One pass: the runs that have finished with their subagents, then routines. Nothing is looked
    up when no device could be told."""
    path = db_path(hermes_home)
    if not path.exists() or not push.reachable(path):
        return
    now = int(time.time() * 1000) if now is None else now
    for look in (
        lambda: tell_finished(path, hermes_home),
        lambda: check_routines(path, now / 1000),
    ):
        try:
            look()
        except Exception:
            logger.warning("gots: looking for news to push failed", exc_info=True)


async def run(hermes_home: Path) -> None:
    """Every few minutes, for this profile's home, read in its own scope: its routines are its own."""
    while True:
        await asyncio.sleep(INTERVAL_S)
        await asyncio.to_thread(scoped, hermes_home, check, hermes_home)
