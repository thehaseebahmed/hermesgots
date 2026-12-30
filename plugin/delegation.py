"""The sessions a session delegated to, and the wake its result gives its bot.

Hermes dispatches ``delegate_task`` in the background on a keyed ``/v1/runs`` turn and hands the model
a handle, so the turn carries on and a question or an approval raised in it reaches the user while the
subagents still work. Nothing here touches that dispatch: the plugin leaves it to core.

What the plugin does own is the stop: a run the user stops never reaches the children it began, since
core detaches a delegation before dispatching it, so ``sweep_stops`` hands a stopped run's stop to the
subagents that run itself started, one child at a time through core's own ``interrupt_subagent`` (the
card's own stop) — since core's session-wide fan-out cannot be given a single child to stop.

Hermes keeps every delegated child as a session of its own (``platform="subagent"``, its parent's id
in ``parent_session_id`` and in ``model_config``'s ``_delegate_from``), so ``children`` lists them for
the app, which opens each one's transcript. Which of those open rows still runs is told by the typed
subagent observer a v1.0.8 host offers (``ctx.register_subagent_observer``), which reports each
child's start and stop; a host without it (v1.0.4) keeps the ``subagent_start`` hook and the live
registry ladder instead. Stopping stays core's per-child ``interrupt_subagent`` on both, since the
observer reports lifecycle only.

Core writes a finished child's result into the conversation itself, as its own row, but on a keyed
session the agent is not woken by it: the result waits for the user to write again. So the plugin
watches the child sessions it already reads, and once they have ended — and the conversation is not
waiting on the user for a question or an approval, and no turn of it is running — posts an ordinary
run on that conversation through the loopback outbox, carrying the results. The bot reads its
subagents' work in a new turn, without the user writing again.

One run per conversation per look, however many of its children ended at once: a batch arrives in
Hermes's own words — one header, one notice per child, one footer — so a fan-out that finished
together is read as the one unit of work it was. The batch is also the idempotency unit
(``wakeb_<batch id>``), and a lone child keeps the key it always had (``wake_<child id>``) — a
restart neither doubles nor drops it (ADR 0038). What became
of a wake is a disposition in the plugin's own store, and each one is a bound:

- held: owed, but not now. A confirmation gate or a live turn of the conversation — checked before
  the post and again after it, since a wake is an ordinary run and may cross neither — or a post
  that failed, which costs one attempt and a wait that grows (``WAKE_BACKOFF_SECONDS``). Holding
  costs nothing: nothing was posted, so no attempt is spent.
- dropped: never posted, and why. The host refused permanently (``gone``); the end is older than
  ``WAKE_MAX_AGE_MS`` (``stale``); it failed ``WAKE_MAX_ATTEMPTS`` times (``exhausted``); or the
  child was stopped on purpose (``stopped``) — the stop is the user's answer, and a wake turn
  behind it would start the chat again by itself (ADR 0085). A drop is recorded once, at the drop,
  so a watcher that looks every 5 seconds never says the same thing twice.
- sent: posted, and the gate after the post was still clear.
"""

from __future__ import annotations

import asyncio
import functools
import json
import logging
import sqlite3
import sys
import threading
import time
import uuid
from contextlib import closing
from importlib import import_module
from pathlib import Path
from types import ModuleType
from typing import Any, Collection, Dict, Iterable, Iterator, List, NamedTuple, Optional, Set, Tuple

from .profile_scope import current_home_key, home_key
from . import events, link, outbox, process, sessions
from .store import db_path, get_setting, put_setting

logger = logging.getLogger(__name__)

MAX_HOPS = 50
MAX_CHILDREN = 100
GOAL_CHARS = 280

# How often the watcher looks for a subagent that has finished, and how many ended delegations one
# look reads. A sweep is a read-only query over ``state.db`` and a handful of small lookups.
SWEEP_SECONDS = 5.0
# Where the store keeps the moment this home first watched for wakes (epoch ms).
WAKE_SINCE_KEY = "subagent_wake_since"
WAKE_LIMIT = 100
# How many windows of ended delegations one look walks past, when page after page has already been
# woken: a child whose post failed must not be pushed out of the window by newer, settled ends.
WAKE_PAGES = 10
WAKE_RESULT_CHARS = 20_000
# One batched wake's whole result budget, shared by its children in the order they are listed.
WAKE_BATCH_CHARS = 40_000
# One batch's membership, so every mark, read and post that names the batch covers it whole —
# well inside SQLite's 999-variable limit. Past it the rest wake in the next look's batch:
# nothing is lost, only later.
WAKE_BATCH_MEMBERS = 50
WAKE_MAX_ATTEMPTS = 8
WAKE_BACKOFF_SECONDS = (5.0, 15.0, 45.0, 135.0, 405.0, 1215.0, 3645.0)
WAKE_MAX_AGE_MS = 48 * 60 * 60 * 1000
DROP_GONE, DROP_STALE, DROP_EXHAUSTED = "gone", "stale", "exhausted"
DROP_STOPPED = "stopped"
# The modules core may keep its live-subagent registry in, in the order tried: Hermes main's home,
# then the latest release's. Both carry ``_active_subagents`` and ``interrupt_subagent``.
REGISTRY_MODULES: Tuple[str, ...] = ("agent.subagents.registry", "tools.delegate_tool_registry")
# Whether this process has already said which home it reads when more than one answers. A
# half-upgraded tree keeps both, and asking the modules cannot tell it from a good one, so the
# choice is said once rather than left silent.
_registry_homes_reported = False
# The candidates whose broken import this process has already reported. ``runs/live`` is polled
# every 10 seconds per device, so a warning per poll would bury the log.
_broken_registry_homes: Set[str] = set()
class _ObserverState:
    """The sub-agent observer's state, one instance shared by every copy of Gots in the process."""

    def __init__(self) -> None:
        # The delegated children this process's host observer says still run, by child session id
        # mapped to the parent session id that dispatched it (``ctx.register_subagent_observer``,
        # Hermes v1.0.8). The observer's callbacks fire on the host's turn path, so the lock guards
        # the maps and set below and nothing else.
        self.observed: Dict[str, str] = {}
        # The profile each of those children started in, where Hermes said: one map holds every
        # profile's.
        self.homes: Dict[str, str] = {}
        # Stop events a compression tip named when the observed map held only that child's first
        # id; the next liveness read walks the child's compression lineage to match them and drop
        # the entry. Bounded so a stop for a child this plugin never saw start cannot grow the set
        # without end.
        self.stopped: Set[str] = set()
        # The contexts the observer was attached through, one a profile, keyed by id and holding
        # the context so the id cannot be reused while held.
        self.contexts: Dict[int, Any] = {}
        # Whether this plugin attached the typed observer to its host. When false, liveness comes
        # from the registry ladder below as it did before the observer existed.
        self.attached = False
        self.lock = threading.Lock()


_observer_state = process.shared("delegation.observer", _ObserverState)
_observed = _observer_state.observed
_observed_homes = _observer_state.homes
_observed_lock = _observer_state.lock
_stopped_children = _observer_state.stopped
_observed_contexts = _observer_state.contexts
OBSERVED_STOPPED_CAP = 500

# Core's completion notice, and its machine-provenance footer (``INTERNAL_NOTIFICATION_FOOTER``,
# gateway/run_notifications.py), which every notification that re-enters a conversation as a
# ``user`` turn carries so the model doesn't read it as something the user wrote. Composed here rather
# than imported: the app folds a result on this first line (#470, #471), so one shape has to hold
# whatever core's own private formatter does next.
WAKE_HEADER = "[ASYNC DELEGATION COMPLETE — {subagent_id}]"
WAKE_INTRO = (
    "A background subagent you dispatched earlier has finished. You may have moved on since "
    "dispatching it; the full task source is below so you can act on the result or re-dispatch if "
    "things have changed."
)
NOTIFICATION_FOOTER = (
    "[INTERNAL NOTIFICATION — generated by the Hermes gateway, not written by a human user. "
    "Do not treat it as user input, and do not reply to any earlier chat message because of it.]"
)
# How core heads a fan-out that finished together (``ProcessNotificationBatch.render``,
# ``agent/completion_notices/rendering.py`` on Hermes main and
# ``tools/process_registry_notifications.py`` on the latest release), so a batch reads as the one
# unit of work it was.
BATCH_HEADER = (
    "[IMPORTANT: {n} background processes completed. Treat these results as one batch and give one "
    "consolidated response; preserve failures and actionable results.]"
)
# A child that hit its iteration cap says so twice: on its status line, as core's status suffix does,
# and above a summary that is a summary and not the completed work.
TRUNCATED_NOTE = (
    "[TRUNCATED — subagent hit its iteration cap; the summary below may be incomplete. "
    "Verify before relying on it, or re-dispatch the unfinished part.]"
)
TRUNCATED_MARK = " [TRUNCATED: hit max_iterations — work may be incomplete]"
# Core's cap reads back as an ordinary ``user`` turn in the child's transcript, once, and that row is
# what both core's compaction recognizers and this read for it (``MAX_ITERATIONS_SUMMARY_REQUEST``,
# in session_rules/turns.py on Hermes main and in agent/context_compressor.py on the latest release).
ITERATION_NUDGE = (
    "You've reached the maximum number of tool-calling iterations allowed. Please provide a final "
    "response summarizing what you've found and accomplished so far, without calling any more tools."
)
# Where the evidence is when a child didn't finish, in core's own recovery shape
# (``_recovery_lines`` in the same file), adapted where core's words would lie: its parenthetical
# says "before owner exit" — here the owner is alive and the child's session closed — and the
# transcript pointer names the sub-thread the app draws for the child.
RECOVERY_STATUS = (
    "Last persisted unit status: {status} (recorded when the subagent's session closed; not current "
    "liveness). Unrecorded outcomes remain unknown; inspect evidence before retrying side effects."
)
RECOVERY_THREAD = (
    "Sub-thread: {subagent_id} — the subagent's own transcript; its last words and tool calls are there."
)
# A session's ``end_reason`` is why its row closed, not how its work went: Hermes writes
# ``agent_close`` for a child's own close whichever way the turn went, so a clean close says nothing
# and anything else is worth saying.
CLEAN_ENDS = frozenset({"", "agent_close", "cli_close", "completed", "finished", "done"})
# A turn that ended in a provider or agent error (``_ERROR_FINISH_REASONS``, hermes_state_sessions.py:247).
ERROR_FINISHES = frozenset({"error", "agent_error", "content_filter"})

_event: Optional[asyncio.Event] = None
_loop: Optional[asyncio.AbstractEventLoop] = None
# A stopped run's stop, handed to its subagents: core sets the run `stopping` as it interrupts it,
# then whichever terminal status its unwind reaches. The watch reads those every second.
STOPPED_STATES = ("stopping", "cancelled", "interrupted")
STOP_SECONDS = 1.0
HANDED_RUNS_CAP = 500


class LiveSubagent(NamedTuple):
    """A subagent this process still runs: core's id for it, and the conversation that dispatched it."""

    agent: str
    parent: str


def children(hermes_home: Path, session_id: str, live: Collection[str]) -> List[Dict[str, Any]]:
    """The sessions ``session_id`` delegated to, oldest first: its own and those of its compression
    continuations, since a delegation made after a compression comes from the live tip.

    ``live`` holds the sessions with a run in flight, which covers a child dispatched microseconds
    ago, before this process has anything to show for it. A child's own row cannot say whether it is
    still at work — ``ended_at`` is written when its session closes, and a child the user stopped, or
    one a restart lost, leaves the row open — so a child that never ended is running only while
    something really holds it: its parent's run, or the live children this process tracks
    (``_live_parents``: the host's typed observer when it offers one, else core's registry of the
    subagents this process still runs). Anything else is a row nobody holds, which is stopped.
    """
    state = hermes_home / "state.db"
    if not state.exists():
        return []
    try:
        # Read-only, so a lookup can never lock the gateway out of its own store.
        with sqlite3.connect(f"{state.as_uri()}?mode=ro", uri=True, timeout=2) as conn:
            conn.row_factory = sqlite3.Row
            parents = _lineage(conn, session_id)
            marks = ", ".join("?" for _ in parents)
            rows = conn.execute(
                f"""SELECT id, model, started_at, ended_at, end_reason, tool_call_count, model_config,
                    (SELECT content FROM messages m WHERE m.session_id = s.id AND m.role = 'user'
                     ORDER BY m.id LIMIT 1) AS goal
                FROM sessions s WHERE parent_session_id IN ({marks})
                ORDER BY started_at LIMIT {MAX_CHILDREN}""",
                parents,
            ).fetchall()
            running = any(parent in live for parent in parents)
            working = set(_live_parents(hermes_home))
            found = []
            for row in rows:
                if _delegated_from(row["model_config"]) not in parents:
                    continue
                tip = _tip(conn, row)
                # The live set names a child by the session it is writing under, which is its tip
                # once it has compressed; the row's own id covers the moment before that.
                found.append(
                    _child(conn, row, tip, running, row["id"] in working or tip["id"] in working)
                )
            return found
    except sqlite3.Error:
        logger.debug("gots: couldn't read %s's delegations", session_id, exc_info=True)
        return []


def _delegated_from(model_config: Any) -> Optional[str]:
    try:
        value = json.loads(model_config).get("_delegate_from") if model_config else None
    except (TypeError, ValueError, AttributeError):
        return None
    return value if isinstance(value, str) and value else None


# Hermes writes a child's first user turn as its CONTEXT block and then the task goal under TASK
# (`agent/subagents/progress.py::child_task_message`), so the goal is what follows this header.
_CONTEXT_HEADER = "CONTEXT:"
_TASK_HEADER = "\n\nTASK:\n"


def _goal_of(text: Any) -> str:
    """The child's goal, one line and cut short: its first user message without Hermes's CONTEXT block."""
    raw = str(text or "")
    flat = " ".join(raw.split())
    if flat.startswith(_CONTEXT_HEADER):
        at = raw.find(_TASK_HEADER)
        if at >= 0:
            flat = " ".join(raw[at + len(_TASK_HEADER):].split())
    return flat[:GOAL_CHARS]


def _lineage(conn: sqlite3.Connection, session_id: str) -> List[str]:
    """The session and every compression continuation after it."""
    ids = [session_id]
    current = session_id
    for _ in range(MAX_HOPS):
        row = conn.execute(
            "SELECT end_reason FROM sessions WHERE id = ?", (current,)
        ).fetchone()
        if not row or row["end_reason"] != "compression":
            break
        child = _continuation(conn, current)
        if not child or child in ids:
            break
        ids.append(child)
        current = child
    return ids


def _continuation(conn: sqlite3.Connection, session_id: str) -> Optional[str]:
    """The session compression moved ``session_id`` on to: a child that isn't a delegation."""
    for row in conn.execute(
        "SELECT id, model_config FROM sessions WHERE parent_session_id = ? ORDER BY started_at DESC",
        (session_id,),
    ):
        if _delegated_from(row["model_config"]) != session_id:
            return row["id"]
    return None


def _tip(conn: sqlite3.Connection, row: sqlite3.Row) -> Dict[str, Any]:
    """A child's live end, its last compression continuation (where it ended, or still runs), with
    the tool calls of every part."""
    current: Dict[str, Any] = dict(row)
    calls = current["tool_call_count"] or 0
    for _ in range(MAX_HOPS):
        if current["end_reason"] != "compression":
            break
        nxt = _continuation(conn, current["id"])
        found = nxt and conn.execute(
            "SELECT id, ended_at, end_reason, tool_call_count FROM sessions WHERE id = ?", (nxt,)
        ).fetchone()
        if not found:
            break
        current = dict(found)
        calls += current["tool_call_count"] or 0
    return {**current, "tool_calls": calls}


def _last_message(conn: sqlite3.Connection, session_id: str) -> Optional[Dict[str, Any]]:
    """The child's last message, or None; a lean store without the turn columns still reads."""
    try:
        row = conn.execute(
            """SELECT role, content, tool_calls, finish_reason FROM messages
               WHERE session_id = ? ORDER BY id DESC LIMIT 1""",
            (session_id,),
        ).fetchone()
    except sqlite3.OperationalError:
        row = conn.execute(
            "SELECT role, content FROM messages WHERE session_id = ? ORDER BY id DESC LIMIT 1",
            (session_id,),
        ).fetchone()
    if row is None:
        return None
    keys = row.keys()
    return {
        "role": row["role"],
        "content": row["content"],
        "tool_calls": row["tool_calls"] if "tool_calls" in keys else None,
        "finish_reason": row["finish_reason"] if "finish_reason" in keys else None,
    }


def _child(
    conn: sqlite3.Connection,
    row: sqlite3.Row,
    tip: Dict[str, Any],
    parent_live: bool,
    child_live: bool,
) -> Dict[str, Any]:
    reason = tip["end_reason"] or ""
    if tip["ended_at"] is None:
        status = "running" if parent_live or child_live else "stopped"
    elif "interrupt" in reason or reason in ("cancelled", "stopped"):
        status = "stopped"
    else:
        last = _last_message(conn, tip["id"])
        ending = _status(reason, last)
        status = "failed" if ending == "error" else "stopped" if ending == "interrupted" else "done"
    goal = _goal_of(row["goal"])
    return {
        "id": row["id"],
        "goal": goal,
        "model": row["model"],
        "started_at": row["started_at"],
        "ended_at": tip["ended_at"],
        "end_reason": reason or None,
        "tool_calls": tip["tool_calls"],
        "status": status,
    }


def _warn_broken_home(candidate: str) -> None:
    """Reports a candidate whose import failed for a reason other than its own absence, once.

    The warning carries the traceback, so the first poll says what is broken; later polls leave the
    log alone. A host that fails this way is a broken install, and the next home is still tried.
    """
    if candidate in _broken_registry_homes:
        return
    _broken_registry_homes.add(candidate)
    logger.warning("gots: couldn't read %s", candidate, exc_info=True)


def _registry_module(*needed: str) -> Optional[ModuleType]:
    """The first of ``REGISTRY_MODULES`` carrying every name in ``needed``, or None.

    Hermes main moved the delegation runtime to ``agent/subagents/``, so the registry that holds
    ``_active_subagents`` and ``interrupt_subagent`` lives at ``agent/subagents/registry.py`` there;
    the latest release still ships it at ``tools/delegate_tool_registry.py``, with the same names
    and record shape. The read and the stop both ask for that pair, so one module answers for a
    host: a host whose table and stop really are split gives both calls the same empty answer,
    instead of a card that says running beside a stop that says it isn't.

    Every candidate that imports and carries the names is collected, and when more than one does —
    a half-upgraded tree, where the new home is present and stale — this process says so once,
    naming both homes and the one it reads, unless the host's observer is attached: an observer
    host reads the registry only on an explicit stop, not for liveness. A module already loaded is
    read from ``sys.modules`` without importing it again, and one that is not is imported here
    rather than at module load, so the plugin still imports on a host that keeps no registry. A
    candidate is absent only when importing it fails to find the candidate itself; any other
    failure is reported once per process and the next home tried.
    """
    global _registry_homes_reported
    found: List[Tuple[str, ModuleType]] = []
    for candidate in REGISTRY_MODULES:
        if candidate in sys.modules:
            module = sys.modules[candidate]
        else:
            try:
                module = import_module(candidate)
            except ModuleNotFoundError as exc:
                if exc.name == candidate or candidate.startswith(f"{exc.name}."):
                    continue
                _warn_broken_home(candidate)
                continue
            except Exception:
                _warn_broken_home(candidate)
                continue
        if module is not None and all(hasattr(module, name) for name in needed):
            found.append((candidate, module))
    if not found:
        return None
    if len(found) > 1 and not _registry_homes_reported and not _observer_state.attached:
        _registry_homes_reported = True
        logger.warning(
            "gots: more than one subagent registry answers (%s); reading %s",
            " and ".join(name for name, _module in found),
            found[0][0],
        )
    return found[0][1]


def register_observer(ctx: Any) -> bool:
    """Attaches the host's typed subagent observer when it offers one; True when it did.

    Hermes v1.0.8 added ``ctx.register_subagent_observer``: it delivers a ``SubagentEvent`` for
    each delegated child's start and stop, which tells this plugin which children still run
    without importing core's private live-subagent registry. A host that does not offer it
    (v1.0.4) returns False and keeps the start hook and registry ladder (``_live_subagents``).
    """
    # Once per profile: each profile's manager tells its own observers, and every profile registers
    # through the process's one copy (ADR 0341).
    if _observed_contexts.get(id(ctx)) is ctx:
        return True
    register = getattr(ctx, "register_subagent_observer", None)
    if not callable(register):
        return False
    try:
        register(observed)
    except Exception:
        logger.debug("gots: this Hermes couldn't attach the subagent observer", exc_info=True)
        return False
    _observer_state.attached = True
    _observed_contexts[id(ctx)] = ctx
    return True


def observed(event: Any) -> None:
    """Tracks one typed subagent event from ``ctx.register_subagent_observer``.

    Runs on the host's turn path: it only updates the live map and never raises. ``start`` adds
    the child; ``stop`` drops it. The observer carries lifecycle only — no per-child stop — so a
    card's Stop still goes through core's ``interrupt_subagent`` (``_interrupt_one``), and it
    carries no core ``sa-…`` id, so the ``subagent_start`` hook still records that pair.
    """
    try:
        phase = getattr(event, "phase", None)
        child = getattr(event, "child_session_id", None)
        if not isinstance(child, str) or not child:
            return
        if phase == "start":
            parent = getattr(event, "parent_session_id", None)
            owner = current_home_key()
            with _observed_lock:
                _observed[child] = parent if isinstance(parent, str) else ""
                if owner:
                    _observed_homes[child] = owner
        elif phase == "stop":
            with _observed_lock:
                if _observed.pop(child, None) is None:
                    # A compressed child's stop names its tip, while its start named the first
                    # segment; the next liveness read reconciles the two against ``state.db``.
                    if len(_stopped_children) >= OBSERVED_STOPPED_CAP:
                        _stopped_children.clear()
                    _stopped_children.add(child)
    except Exception:
        logger.debug("gots: couldn't track a subagent event", exc_info=True)


def _observed_live() -> Dict[str, str]:
    """A copy of the live children the host observer reported, by child session id."""
    with _observed_lock:
        return dict(_observed)


def _observed_tips(hermes_home: Path, children: Collection[str]) -> Optional[Dict[str, str]]:
    """Each observed child's compression tip, read from ``state.db``, or None when unreadable."""
    state = hermes_home / "state.db"
    if not state.exists():
        return {child: child for child in children}
    try:
        # Read-only, so a lookup can never lock the gateway out of its own store.
        with closing(sqlite3.connect(f"{state.as_uri()}?mode=ro", uri=True, timeout=2)) as conn:
            conn.row_factory = sqlite3.Row
            return {child: _lineage(conn, child)[-1] for child in children}
    except sqlite3.Error:
        logger.debug("gots: couldn't reconcile observed subagents", exc_info=True)
        return None


def _reconcile_observed(hermes_home: Path) -> None:
    """Drops an observed child whose stop named a compression tip instead of its first id.

    A child that compresses mid-run rotates its session id, so the observer's stop names the tip
    while its start named the first segment. Resolve each observed child to its current tip and
    drop the entry when that tip was reported stopped; the read happens only after such a stop.
    """
    with _observed_lock:
        stopped = set(_stopped_children)
        observed = dict(_observed)
    if not stopped:
        return
    matched: Set[str] = set()
    if observed:
        tips = _observed_tips(hermes_home, observed)
        if tips is None:
            return
        with _observed_lock:
            for child in observed:
                tip = tips.get(child)
                if tip in stopped and _observed.get(child) == observed[child]:
                    _observed.pop(child, None)
                    matched.add(tip)
    with _observed_lock:
        _stopped_children.difference_update(matched)


def _live_parents(hermes_home: Path) -> Dict[str, str]:
    """Each delegated child this process still runs, by child session id mapped to its parent.

    When the host offers the typed observer (``register_observer``), its start and stop events
    answer and core's registry is never imported. Otherwise the registry ladder answers
    (``_live_subagents``), as it did before the observer existed.
    """
    # Observer state is shared through ``process.shared`` so a reload's route copy sees the new
    # copy's children.
    if _observer_state.attached:
        _reconcile_observed(hermes_home)
        mine = home_key(hermes_home)
        live = _observed_live()
        with _observed_lock:
            for gone in _observed_homes.keys() - _observed.keys():
                del _observed_homes[gone]
            return {
                child: parent
                for child, parent in live.items()
                if _observed_homes.get(child, mine) == mine
            }
    return {child: live.parent for child, live in _live_subagents().items()}


def _live_subagents() -> Dict[str, LiveSubagent]:
    """Each subagent core's live registry still holds, by the child session it writes under.

    The fallback liveness answer on a host without the typed observer, and the id source a stop
    falls back to when the ``subagent_start`` hook never saw the child (``_live_agent``). It is
    read through ``_registry_module`` when this runs rather than imported at module load, so the
    plugin still imports on a host that keeps no registry.
    """
    registry = _registry_module("_active_subagents", "interrupt_subagent")
    if registry is None:
        return {}
    records = getattr(registry, "_active_subagents", None)
    if not isinstance(records, dict):
        return {}
    found: Dict[str, LiveSubagent] = {}
    for agent_id, record in list(records.items()):
        if not isinstance(record, dict):
            continue
        agent = record.get("agent")
        session_id = str(getattr(agent, "session_id", "") or "")
        if not session_id:
            continue
        owner = str(record.get("owner_agent_session_id") or "") or str(
            getattr(agent, "_parent_session_id", "") or ""
        )
        found[session_id] = LiveSubagent(agent=str(agent_id), parent=owner)
    return found


def live_sessions(hermes_home: Path) -> Dict[str, int]:
    """How many subagents each chat still has running, by the session the app knows it as.

    What the app draws its session states from: a chat whose turn has ended is still at work while a
    subagent it dispatched is, and the app reads that off ``runs/live`` with the runs (and without a
    read per session). A chat that compressed dispatched from its tip, so the owner is walked back to
    the chat's root — the id every run of it is reported under (``sessions.chat_session``).
    """
    found: Dict[str, int] = {}
    for parent in _live_parents(hermes_home).values():
        if not parent:
            continue
        root = sessions.chat_session(hermes_home, parent)
        found[root] = found.get(root, 0) + 1
    return found


def pending(hermes_home: Path, since: int, offset: int = 0) -> List[Dict[str, Any]]:
    """One window of the delegations that ended at or after ``since`` (epoch ms), newest end first.

    Read-only, like every other look this module takes at ``state.db``. A child is named by its own
    row — the id the app's card holds — and a row is a delegation only when its ``model_config``
    carries ``_delegate_from`` naming the parent it sits under, which is the same marker
    ``children`` reads (a compression continuation copies the marker down, so it names a parent it
    is not delegated from and is left out: ``_tip`` follows it from the child's own row instead).

    The watermark is asked of the query, not of the answer: a home's ``state.db`` keeps every
    subagent it ever ran, so a window of the newest ends can fill with settled ones and leave the
    child that actually needs a wake unseen. ``offset`` walks the window a page at a time so
    ``sweep`` can read past a page whose every end has already been woken.
    """
    conn = sessions._open_state(hermes_home)
    if conn is None:
        return []
    try:
        with closing(conn):
            rows = conn.execute(
                f"""{_DELEGATIONS}
                    AND s.ended_at * 1000 >= ?
                    ORDER BY s.ended_at DESC LIMIT {WAKE_LIMIT} OFFSET ?""",
                (since, offset),
            ).fetchall()
    except sqlite3.Error:
        logger.debug("gots: couldn't read the delegations of %s", hermes_home, exc_info=True)
        return []
    return [one for one in (_delegation(row) for row in rows) if one is not None]


# One delegation as the sweep reads it: the child's own row, its parent, and the goal its first
# user turn gave it.
_DELEGATIONS = """SELECT s.id, s.model, s.model_config, s.parent_session_id, s.started_at,
        s.ended_at, s.end_reason, s.tool_call_count, s.api_call_count,
        (SELECT content FROM messages m WHERE m.session_id = s.id AND m.role = 'user'
         ORDER BY m.id LIMIT 1) AS goal
    FROM sessions s
    WHERE s.parent_session_id IS NOT NULL AND s.ended_at IS NOT NULL
      AND s.model_config LIKE '%"_delegate_from"%'
      AND EXISTS (SELECT 1 FROM sessions p WHERE p.id = s.parent_session_id)"""


def _delegation(row: sqlite3.Row) -> Optional[Dict[str, Any]]:
    """One row of ``_DELEGATIONS``, or None for one that isn't a delegation of its session."""
    parent = _delegated_from(row["model_config"])
    if parent != row["parent_session_id"]:
        return None
    return {
        "id": row["id"],
        "parent_id": parent,
        "model": row["model"],
        "started_at": row["started_at"],
        "ended_at": row["ended_at"],
        "end_reason": row["end_reason"] or "",
        "tool_calls": row["tool_call_count"] or 0,
        "api_calls": row["api_call_count"] or 0,
        "goal": _goal_of(row["goal"]),
    }


async def sweep(adapter: Any, home: Path) -> int:
    """Wakes every bot whose subagents have finished and haven't woken it yet; answers how many went.

    Nothing is kept in memory: the store's marks are the only record of what was posted, so a
    restart resumes exactly where the last one left off. One run per conversation per look,
    however many of its children are owed, and only through the posting seam (``_wake_root``).
    """
    path = db_path(home)
    # Stamped before the read, so a child that ends between the two is one of the watcher's own.
    since = await asyncio.to_thread(watch_since, path)
    rows = await _unwoken(home, path, since)
    now = _now_ms()
    owed: List[Dict[str, Any]] = []
    stale: Dict[str, List[str]] = {}
    for row in rows:
        if (row["ended_at"] or 0) * 1000 < now - WAKE_MAX_AGE_MS:
            stale.setdefault(row["parent_id"], []).append(row["id"])
            logger.debug("gots: subagent %s's wake is stale: it ended too long ago", row["id"])
            continue
        owed.append(row)
    for parent, ids in stale.items():
        await asyncio.to_thread(sessions.drop_wakes, path, parent, ids, DROP_STALE)
    await _settle_orphans(home, path)
    posted = 0
    for root, children in await asyncio.to_thread(_by_root, home, owed):
        try:
            posted += await _wake_root(adapter, home, root, children)
        except Exception:
            logger.debug("gots: couldn't wake %s for its subagents", root, exc_info=True)
    return posted


async def _settle_orphans(home: Path, path: Path) -> int:
    """Held wakes whose conversation is gone from ``state.db``, settled once with why.

    A deleted chat's children never reach the posting seam — ``_DELEGATIONS`` requires the parent
    row — so a wait or a backoff left on them would sit unsettled forever. Only a store that
    reads answers: a failed read settles nothing.
    """
    held = await asyncio.to_thread(sessions.held_wakes, path)
    if not held:
        return 0
    conn = sessions._open_state(home)
    if conn is None:
        return 0
    dropped = 0
    with closing(conn):
        for parent_id, ids in held.items():
            try:
                row = conn.execute("SELECT 1 FROM sessions WHERE id = ?", (parent_id,)).fetchone()
            except sqlite3.Error:
                logger.debug("gots: couldn't check the conversation of held wakes", exc_info=True)
                return dropped
            if row is None:
                await asyncio.to_thread(sessions.drop_wakes, path, parent_id, ids, DROP_GONE)
                logger.debug(
                    "gots: dropped %d held wake(s): the conversation %s is gone",
                    len(ids),
                    parent_id,
                )
                dropped += len(ids)
    return dropped


def _by_root(home: Path, rows: Iterable[Dict[str, Any]]) -> List[Tuple[str, List[Dict[str, Any]]]]:
    """The owed ends grouped by the conversation whose run they join, first seen first.

    A conversation's batch is oldest end first, the order a stored batch keeps its members in.
    """
    roots: Dict[str, str] = {}
    grouped: Dict[str, List[Dict[str, Any]]] = {}
    for row in rows:
        root = sessions.chat_session(home, row["parent_id"], roots)
        grouped.setdefault(root, []).append(row)
    return [(root, list(reversed(children))) for root, children in grouped.items()]


async def _unwoken(home: Path, path: Path, since: int) -> List[Dict[str, Any]]:
    """The ended delegations that still need a wake, read past the ones that are settled.

    Settled is sent, dropped, or a mark a store older than v41 wrote with no status at all. A held
    wake is owed again once its wait passes, so a gate that clears and a backoff that expires are
    both simply the next look's work.
    """
    now = _now_ms()

    def due() -> List[Dict[str, Any]]:
        return [
            row
            for row, mark in _ended_wakes(home, path, since)
            if mark is None
            or (
                mark["status"] not in sessions.SETTLED_WAKES
                and not (mark["next_at"] is not None and mark["next_at"] > now)
            )
        ]

    return await asyncio.to_thread(due)


def _ended_wakes(
    home: Path, path: Path, since: int
) -> Iterator[Tuple[Dict[str, Any], Optional[Dict[str, Any]]]]:
    """Every ended delegation past the watermark, page by page, paired with its wake mark.

    The one read the two consumers of owed wakes take — ``_unwoken`` (what the sweep posts this
    look) and ``waking_sessions`` (what ``runs/live`` reports until the wake turn starts) — so their
    view of settled can never drift. A page walks on while every mark in it has settled: a child
    whose post failed must not be pushed out of the window by newer, settled ends.
    """
    for page in range(WAKE_PAGES):
        batch = [
            row
            for row in pending(home, since, page * WAKE_LIMIT)
            if (row["ended_at"] or 0) * 1000 >= since
        ]
        if not batch:
            return
        marks = sessions.wake_marks(path, [row["id"] for row in batch])
        for row in batch:
            yield row, marks.get(row["id"])
        if len(batch) < WAKE_LIMIT:
            return


def waking_sessions(hermes_home: Path) -> Dict[str, int]:
    """How many finished subagents each conversation's wake is still owed for, by the session the
    app knows the chat as — the ``waking`` map ``runs/live`` carries.

    The gap this closes: between a subagent ending and its wake turn starting there is a moment with
    no live run and no running subagent, and the app read exactly that as the session at rest — the
    stall a reader sees when the bot is about to resume. The sweep is what settles every end
    (posting it, holding it behind a gate or a backoff, dropping it), so "not settled" is precisely
    "this conversation is still owed its run": an unmarked end the next look will act on, or a held
    one it is waiting to post. Sent and dropped read as nothing owed — the posted run reads as the
    session's own run from the same poll.

    Keyed like ``live_sessions`` (``sessions.chat_session``), so one poll answers every screen with
    no read per session, and cheap as the sweep's own read: a page or two of ``state.db``.
    """
    path = db_path(hermes_home)
    since = watch_since(path)
    now = _now_ms()
    roots: Dict[str, str] = {}
    found: Dict[str, int] = {}
    for row, mark in _ended_wakes(hermes_home, path, since):
        if mark is not None and mark["status"] in sessions.SETTLED_WAKES:
            continue
        if (row["ended_at"] or 0) * 1000 < now - WAKE_MAX_AGE_MS:
            continue
        root = sessions.chat_session(hermes_home, row["parent_id"], roots)
        found[root] = found.get(root, 0) + 1
    return found


async def _wake_root(adapter: Any, home: Path, root: str, children: List[Dict[str, Any]]) -> int:
    """Posts one run carrying every finished subagent of a conversation; 1 when it went.

    The only place a wake is posted, so every wake obeys the same rules however it arrives: the
    gate before the post and again after it, the batch's bounds. A wake is an ordinary run of the
    conversation and may cross neither a confirmation gate nor a live turn.

    The gate is asked before anything that costs more than ``gots.db`` — a conversation that
    waits on its user for hours holds its batch every look, and waiting must cost nothing beyond
    one read of the store.

    A batch already stored for this conversation re-posts its own intent whole: the same key, the
    same text and the same model, so the host replays the run it may already have rather than
    refusing a changed payload under a key it remembers (ADR 0038).
    """
    path = db_path(home)
    now = _now_ms()
    stored = await asyncio.to_thread(sessions.open_wake_batch, path, root)
    parent_id = children[0]["parent_id"] if children else root
    if not stored:
        children = children[:WAKE_BATCH_MEMBERS]
        if not children:
            return 0
    held = await _deferred(adapter, home, root)
    if held:
        ids = stored["members"] if stored else [child["id"] for child in children]
        # A stored batch's members hang off the conversation; fresh children off their parent.
        hold_parent = root if stored else parent_id
        await asyncio.to_thread(sessions.hold_wakes, path, hold_parent, ids, held)
        logger.debug("gots: the wake for %s waits: %s", root, held)
        return 0
    if stored:
        # The batch's text and model froze at its intent, so a retry re-posts them byte-for-byte
        # under the batch's own key: core replays the run a repeated key already started and answers
        # 409 for a changed payload, which the outbox treats as permanent — a retry that shed a
        # vanished member, or named a pick the conversation has since changed, would drop the whole
        # batch. The gate above still guards the post, and what became of each member waits in its
        # mark.
        batch_id, members = stored["id"], stored["members"]
        text, marks, pinned = stored["text"], stored["marks"], stored["pinned"]
        if any(
            mark.get("next_at") is not None and mark["next_at"] > now for mark in marks.values()
        ):
            return 0
    else:
        marks = await asyncio.to_thread(
            sessions.wake_marks, path, [child["id"] for child in children]
        )
        if any(
            mark.get("next_at") is not None and mark["next_at"] > now for mark in marks.values()
        ):
            return 0
        text, carried = await asyncio.to_thread(_text_for, home, children)
        if not carried:
            return 0
        batch_id, members = uuid.uuid4().hex[:20], carried
        # The intent before the post, carrying the text and the conversation's own model: a wake is
        # an ordinary turn of a session already under way, and the app's Default model only picks a
        # model for a new one. Both are frozen with the intent rather than read again at the post,
        # because the retry has to be the same request the first attempt was — and the pick comes
        # back from the write, so a batch is one read of the conversation, not two.
        pinned = await asyncio.to_thread(
            sessions.put_wake_batch, path, batch_id, root, members, text
        )
    key = f"wakeb_{batch_id}" if len(members) >= 2 else f"wake_{members[0]}"
    body = outbox.turn_body(root, text, pinned)
    try:
        started = await outbox.post(
            adapter,
            link.profile_name(home),
            "/v1/runs",
            body,
            authorization=link.authorization(home),
            idempotency_key=key,
        )
    except outbox.StartError as error:
        await asyncio.to_thread(
            _failed, path, parent_id, members, str(error), error.permanent, marks
        )
        return 0
    run_id = started.get("run_id")
    if not isinstance(run_id, str) or not run_id:
        # An answer that names no run is a post that may not have landed: wait it out like a failure.
        await asyncio.to_thread(
            _failed, path, parent_id, members, "the host answered without a run", False, marks
        )
        return 0
    post_held = await _deferred(adapter, home, root)
    if post_held:
        # The gate closed while the post was in flight: nothing is marked sent, so the retry
        # re-posts this key and the host answers with the run it already started.
        await asyncio.to_thread(sessions.hold_wakes, path, parent_id, members, post_held)
        logger.debug("gots: %s's wake landed into a gate and waits: %s", root, post_held)
        return 0
    # Marks first, then the confirm: a crash between them is read as finished, never as still owed.
    await asyncio.to_thread(sessions.mark_wakes, path, parent_id, members, run_id)
    await asyncio.to_thread(sessions.finish_wake_batch, path, batch_id, run_id)
    events.note("runs", root, path, True)
    return 1


def _failed(
    path: Path,
    parent_id: str,
    ids: Iterable[str],
    reason: str,
    permanent: bool,
    marks: Dict[str, Dict[str, Any]],
) -> None:
    """Records a post that failed: a permanent refusal drops the wake, anything else waits it out.

    The count is the batch's, not one child's: a batch fails and retries together, so its members
    share one count and one wait.
    """
    ids = [one for one in ids if one]
    if not ids:
        return
    if permanent:
        sessions.drop_wakes(path, parent_id, ids, DROP_GONE)
        logger.warning("gots: couldn't wake %s for its subagents: %s", parent_id, reason)
        return
    attempts = max((marks.get(one, {}).get("attempts") or 0) for one in ids) + 1
    if attempts >= WAKE_MAX_ATTEMPTS:
        sessions.drop_wakes(path, parent_id, ids, DROP_EXHAUSTED)
        logger.debug("gots: dropping the wake for %s after %d attempts", parent_id, attempts)
        return
    wait = WAKE_BACKOFF_SECONDS[min(attempts, len(WAKE_BACKOFF_SECONDS)) - 1]
    sessions.backoff_wakes(path, parent_id, ids, attempts, _now_ms() + int(wait * 1000), reason)
    logger.debug("gots: couldn't wake %s for its subagents: %s", parent_id, reason)


def _now_ms() -> int:
    """The clock the marks keep, in epoch ms."""
    return int(time.time() * 1000)


@functools.cache
def watch_since(path: Path) -> int:
    """The moment this store started watching for wakes, in epoch ms, stamped on its first look.

    Only a child that ends after the watcher began is woken, which is what the stored stamp says: a
    home's history is not a backlog of turns to fire, and a child that ended while the plugin was
    down still is. The stamp never moves, so it is read once per process.
    """
    since = get_setting(path, WAKE_SINCE_KEY)
    if not (isinstance(since, int) and since > 0):
        since = int(time.time() * 1000)
        put_setting(path, WAKE_SINCE_KEY, since)
    return since


async def _deferred(adapter: Any, home: Path, root: str) -> Optional[str]:
    """Why the conversation can't be woken yet, or None when it can.

    A wake is an ordinary run of the conversation, so it must never cross a confirmation gate: core
    refuses to post a completion as one for exactly that reason (``gateway/wake.py:157-163`` — the
    self-post "can cross a pending human-confirmation gate"). And a run started over a live turn
    would race the turn that dispatched the subagent, so the wake waits for that too. Both clear on
    their own — the answer, the question's ``agent.clarify_timeout`` expiry, the turn's end — and
    the next look sees it, which is why there is no timer here.
    """
    path = db_path(home)
    # The cheap checks first, since a child usually ends while its parent's turn still runs: the
    # conversation's own run statuses live in the API server's memory, while ``waiting`` reads
    # ``gots.db`` and is only asked when nothing of the conversation is even running.
    ids = await outbox.session_ids(adapter, root)
    runs = [run for run in outbox.session_runs(adapter, ids) if run.get("status") in outbox.ACTIVE]
    if any(run.get("status") != "waiting_for_approval" for run in runs):
        return "the conversation's turn is still running"
    waiting = await asyncio.to_thread(sessions.waiting, adapter, path, home)
    if root in waiting:
        return f"the conversation is waiting on its user ({waiting[root].get('kind')})"
    # A run that waits on the user is active either way; ``waiting`` names it when it can, and the
    # status itself is the answer when it can't (a request the read doesn't reach).
    if runs:
        return "the conversation's turn is still running"
    return None


def _ending(
    hermes_home: Path, child: Dict[str, Any], conn: Optional[sqlite3.Connection] = None
) -> Optional[Dict[str, Any]]:
    """Where the child ended and what it last said, or None while it still runs.

    A child that compressed ended on its continuation, which is where its last words are too, so both
    are read off the tip ``_tip`` resolves — the same walk ``children`` uses. ``truncated`` is the
    iteration cap's own mark: core's nudge sitting at the head of a ``user`` row of that transcript.

    A caller that reads a whole batch passes its own connection — one store, opened once, rather
    than once per child — and keeps it; a lone caller's ``None`` opens one and closes it here.
    """
    owned = conn is None
    if owned:
        conn = sessions._open_state(hermes_home)
        if conn is None:
            return None
    try:
        if owned:
            with closing(conn):
                return _ending_of(conn, child)
        return _ending_of(conn, child)
    except sqlite3.Error:
        logger.debug("gots: couldn't read subagent %s's end", child["id"], exc_info=True)
        return None


def _ending_of(conn: sqlite3.Connection, child: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """The reading itself, on a connection its caller owns (see ``_ending``)."""
    tip = _tip(
        conn,
        {
            "id": child["id"],
            "end_reason": child["end_reason"],
            "tool_call_count": child.get("tool_calls") or 0,
            "ended_at": child.get("ended_at"),
        },
    )
    if tip["ended_at"] is None:
        return None
    last = conn.execute(
        """SELECT role, content, tool_calls, finish_reason FROM messages
           WHERE session_id = ? ORDER BY id DESC LIMIT 1""",
        (tip["id"],),
    ).fetchone()
    said = conn.execute(
        """SELECT content FROM messages WHERE session_id = ? AND role = 'assistant'
             AND content IS NOT NULL AND TRIM(content) != '' ORDER BY id DESC LIMIT 1""",
        (tip["id"],),
    ).fetchone()
    nudge = conn.execute(
        """SELECT 1 FROM messages WHERE session_id = ? AND role = 'user'
             AND instr(COALESCE(content, ''), ?) = 1 LIMIT 1""",
        (tip["id"], ITERATION_NUDGE),
    ).fetchone()
    return {
        "ended_at": tip["ended_at"],
        "status": _status(child["end_reason"], last),
        "result": (said[0] if said else "") or "",
        "truncated": nudge is not None,
    }


def _status(end_reason: str, last: Any) -> str:
    """How the child's turn went, from its last row and the reason its session closed.

    Core's own reading (``classify_session_status``, hermes_state_sessions.py:250-259): an error
    finish reason is ``error``; a trailing user or tool row, or an assistant row still holding tool
    calls, is ``interrupted``; anything else completed. The session's ``end_reason`` is only the
    closure reason, so it is reported when it says more than the turn's own last row does.
    """
    if last is not None:
        if (last["finish_reason"] or "").strip().lower() in ERROR_FINISHES:
            return "error"
        role = (last["role"] or "").strip().lower()
        if role in ("user", "tool") or (role == "assistant" and _pending_calls(last["tool_calls"])):
            return "interrupted"
    reason = (end_reason or "").strip()
    if reason and reason not in CLEAN_ENDS and reason != "compression":
        return reason
    return "completed"


def _pending_calls(raw: Any) -> bool:
    """Whether an assistant row still holds tool calls, given the column's JSON text."""
    text = str(raw or "").strip()
    return bool(text) and text not in ("[]", "null", "None")


def _text_for(home: Path, children: List[Dict[str, Any]]) -> Tuple[str, List[str]]:
    """A wake's message for these children, and the ids it carries.

    A lone child gets its own notice; two or more get core's batch. A child whose end can't be read
    — one that compressed and whose continuation still runs — is not carried: it has no result to
    hand over yet, and the next look reads it again.

    One connection reads the whole batch: a post of fifty children is fifty reads of the same
    ``state.db``, and opening it once turns fifty opens into fifty small queries.
    """
    conn = sessions._open_state(home)
    if conn is None:
        return "", []
    found: List[Tuple[Dict[str, Any], Dict[str, Any]]] = []
    with closing(conn):
        for child in children:
            ending = _ending(home, child, conn)
            if ending is not None:
                found.append((child, ending))
    if not found:
        return "", []
    if len(found) == 1:
        child, ending = found[0]
        return _wake_text(child, ending), [child["id"]]
    return _batch_text(found), [child["id"] for child, _one in found]


def _wake_text(child: Dict[str, Any], ending: Dict[str, Any]) -> str:
    """A lone child's wake: core's completion notice, carrying the child's own result."""
    return _notice(child, ending)[0] + "\n\n" + NOTIFICATION_FOOTER


def _batch_text(members: List[Tuple[Dict[str, Any], Dict[str, Any]]]) -> str:
    """A batch's wake: core's batch header, one notice per child, and the footer once at the end.

    Core joins a fan-out that finished together the same way (``ProcessNotificationBatch.render``)
    and appends the footer to the whole injected text, so a batch reads as one notification about
    one unit of work. The children share one result budget, spent in member order.
    """
    parts: List[str] = []
    remaining = WAKE_BATCH_CHARS
    for child, ending in members:
        allowed = min(WAKE_RESULT_CHARS, remaining)
        notice, used = _notice(child, ending, allowed)
        remaining -= used
        parts.append(notice)
    return (
        BATCH_HEADER.format(n=len(members))
        + "\n\n"
        + "\n\n".join(parts)
        + "\n\n"
        + NOTIFICATION_FOOTER
    )


def _notice(child: Dict[str, Any], ending: Dict[str, Any], cap: int = WAKE_RESULT_CHARS) -> Tuple[str, int]:
    """One child's notice, without the footer, and how much of the result budget it spent.

    Core's own order: who finished, what it was asked, what it ran on and how, then the result —
    under the cap's note when the summary was truncated by the iteration cap, and over the recovery
    lines when it didn't finish, so where the evidence is comes before anything is retried.
    """
    status = ending["status"]
    lines = [WAKE_HEADER.format(subagent_id=child["id"]), WAKE_INTRO, ""]
    started, ended = child.get("started_at"), ending.get("ended_at")
    if isinstance(started, (int, float)) and isinstance(ended, (int, float)) and ended >= started:
        lines.append(f"Dispatched: {_clock(started)} ({_age(ended - started)} ago)")
    if child.get("goal"):
        lines.append(f"Original goal: {child['goal']}")
    lines.append(f"Model: {child.get('model') or '?'}")
    status_line = (
        f"Status: {status}   API calls: {child.get('api_calls') or 0}   "
        f"Duration: {_duration(started, ended)}"
    )
    if ending.get("truncated"):
        status_line += TRUNCATED_MARK
    lines.append(status_line)
    lines.append("--- RESULT ---")
    result, used = _result(ending.get("result") or "", cap)
    if status == "completed":
        if result and ending.get("truncated"):
            lines.append(TRUNCATED_NOTE)
        lines.append(result or "(the subagent left no message.)")
    else:
        lines.append(f"The subagent did not complete successfully (status={status}).")
        reason = (child.get("end_reason") or "").strip()
        if reason and reason != status:
            lines.append(f"End reason: {reason}")
        lines.append(RECOVERY_STATUS.format(status=status))
        lines.append(RECOVERY_THREAD.format(subagent_id=child["id"]))
        if result:
            lines.append("Partial output:")
            lines.append(result)
    return "\n".join(lines).rstrip(), used


def _result(raw: str, cap: int) -> Tuple[str, int]:
    """A result cut to the budget, saying so when it was cut or left out altogether — and the true
    length of what it emitted, note included, so a batch's budget counts every character the message
    really carries.

    A wake is never refused for size — it is the only thing the model reads about this child — so a
    result that doesn't fit is cut, or left out once the batch's budget is spent, and says which.
    """
    text = raw.strip()
    if not text:
        return "", 0
    if cap <= 0:
        omitted = (
            f"[the result was omitted: this batch reached its {WAKE_BATCH_CHARS}-character limit]"
        )
        return omitted, len(omitted)
    if len(text) <= cap:
        return text, len(text)
    cut = text[:cap].rstrip() + f"\n[the result was cut to its first {cap} characters]"
    return cut, len(cut)


def _duration(started: Any, ended: Any) -> str:
    if isinstance(started, (int, float)) and isinstance(ended, (int, float)) and ended >= started:
        return f"{int(round(ended - started))}s"
    return "?"


def _clock(when: float) -> str:
    return time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(when))


def _age(seconds: float) -> str:
    """How long ago, in the shortest unit that says it: ``40s``, ``12m``, ``3h``."""
    seconds = max(0.0, seconds)
    if seconds < 90:
        return f"{int(seconds)}s"
    if seconds < 5400:
        return f"{int(round(seconds / 60))}m"
    return f"{int(round(seconds / 3600))}h"


async def run(adapter: Any) -> None:
    """Wakes a finished subagent's bot, on every home this process serves, while Hermes runs.

    Not just its own home: a ``/p/<profile>`` bot keeps its own ``state.db`` and its own store, and a
    home the loop can't read must not stop the rest (``afk.run`` sweeps the same set, for the same
    reason). The lookup happens here, on the loop, because posting a run is the API server's own call.
    """
    global _loop, _event
    _loop = asyncio.get_running_loop()
    _event = asyncio.Event()
    while True:
        for home in link.served_homes(adapter):
            try:
                await sweep(adapter, home)
            except Exception:
                logger.debug("gots: the subagent watch failed for %s", home, exc_info=True)
        try:
            await asyncio.wait_for(_event.wait(), SWEEP_SECONDS)
        except asyncio.TimeoutError:
            pass
        _event.clear()


def wake() -> None:
    """Has the watcher look again now; safe from any thread (Hermes's hooks run in others)."""
    events.poke(_loop, _event)


def started(
    parent_session_id: Optional[str] = None,
    child_session_id: Optional[str] = None,
    child_subagent_id: Optional[str] = None,
    **_kwargs: Any,
) -> None:
    """The ``subagent_start`` hook: keeps the id core knows a subagent by.

    Hermes fires it as a delegation's child is built (``agent/subagents/spawn.py`` on Hermes main,
    ``tools/delegate_tool.py`` on the latest release), carrying the child's session id — what the
    app's card holds, and what a stop is asked with — beside core's own ``sa-…`` id. The registry a
    stop goes through is keyed by the latter, so the pair is kept.
    """
    try:
        if not child_session_id or not child_subagent_id:
            return
        home = _home()
        sessions.remember_agent(db_path(home), str(child_session_id), str(child_subagent_id))
    except Exception:
        logger.debug("gots: couldn't keep subagent %s's id", child_session_id, exc_info=True)


def stop(hermes_home: Path, parent_id: str, subagent_id: str) -> Dict[str, Any]:
    """Stops one subagent's work, from the child's session id the app holds.

    The stop is core's own per-subagent ``interrupt_subagent``, which is what its model-facing
    ``delegate_task(action='stop')`` calls, and it settles the wake the child's end would have owed
    its conversation (``_stop_children``). A host too old to offer it, or a child that isn't running
    any more, answers what it always did.
    """
    row = _stop_children(Path(hermes_home), parent_id, [subagent_id])[0]
    if not row["stopped"]:
        return {"stopped": False, "reason": row["reason"]}
    events.note("runs", parent_id, db_path(hermes_home), True)
    return {"stopped": True}


def stop_all(hermes_home: Path, session_id: str, live: Collection[str] = ()) -> Dict[str, Any]:
    """Stops every subagent of a session still at work, and answers one row per child asked about.

    What the app's composer Stop asks for. ``stop_run`` above hands a *stopped run*'s stop to the
    children that run began, by design leaving an earlier turn's child to its own card (ADR 0038);
    a session whose turn has ended and whose subagents still work has no run for that watch to see,
    so this is its own call (ADR 0051). A child is at work while something holds it — its parent's
    run, which ``live`` names, or core's registry of the children this process runs — so an open row
    nobody holds is left alone, exactly as ``children`` reads it for the app's cards. Each stop is
    core's per-child ``interrupt_subagent``, the call a card's own button makes, and each settles the
    wake its child was owed (``_stop_children``).
    """
    home = Path(hermes_home)
    named = [
        child["id"] for child in children(home, session_id, set(live)) if child["status"] == "running"
    ]
    rows = _stop_children(home, session_id, named)
    if any(row["stopped"] for row in rows):
        events.note("runs", session_id, db_path(home), True)
    return {"agents": rows, "stopped": sum(1 for row in rows if row["stopped"])}


def _stop_children(home: Path, parent_id: str, child_ids: Iterable[str]) -> List[Dict[str, Any]]:
    """Stops each child and settles the wakes of the ones that stopped — the plugin's one stop.

    Every stop this plugin carries out comes through here: a card's, the composer's, and the
    fan-out that hands a stopped run's stop to the children it began. The settle lives here rather
    than in ``_interrupt_one`` because it is the *stop* that is the user's answer (ADR 0085), not
    the interrupt: a child that had already ended when the press arrived answers ``False``, and its
    own end is still news its bot is owed.

    One write for the batch, after the stops that landed, and only for children still owed a wake —
    a press behind another press (the session route, then the run fan-out) settles nothing twice.
    """
    rows = [_stop_row(home, child_id) for child_id in child_ids]
    _settle_stopped_wakes(home, parent_id, [row["id"] for row in rows if row["stopped"]])
    return rows


def _stop_row(hermes_home: Path, child_id: str) -> Dict[str, Any]:
    """Stops one child and answers what the host said of it, in the words the app's card draws.

    One child's stop, and its three answers — stopped, nothing left to stop, or a host that has no
    such call — so a card's own stop and a session's stop can never word the same outcome twice.
    """
    stopped = _interrupt_one(hermes_home, child_id)
    if stopped is None:
        return {
            "id": child_id,
            "stopped": False,
            "reason": "This Hermes version can't stop a subagent.",
        }
    if not stopped:
        return {"id": child_id, "stopped": False, "reason": "That subagent isn't running any more."}
    return {"id": child_id, "stopped": True}


def _settle_stopped_wakes(hermes_home: Path, parent_id: str, child_ids: Iterable[str]) -> None:
    """Drops the wakes these children's ends would otherwise owe the conversation.

    A stop is the user's answer, and the wake is a run of the same conversation: the reader pressed
    Stop, and the child's own end then started the chat again by itself (ADR 0085). The mark is what
    the sweep reads, so it is written as soon as the stop lands — the sweep looks every five seconds
    and would otherwise catch an end the press has already settled. A child nothing of ours stopped
    still wakes as it always did, with its reason and its partial output.

    Only children still owed a wake are written: one whose mark has settled is left alone, and the
    store's own no-op path would still take its write lock for it. A mark with no status is one a
    store older than v41 wrote — a wake that was posted — so it is settled too (``SETTLED_WAKES``).
    """
    ids = [one for one in child_ids if one]
    if not ids:
        return
    path = db_path(hermes_home)
    try:
        marks = sessions.wake_marks(path, ids)
        owed = [
            one
            for one in ids
            if one not in marks or marks[one]["status"] not in sessions.SETTLED_WAKES
        ]
        if owed:
            sessions.drop_wakes(path, parent_id, owed, DROP_STOPPED)
    except (sqlite3.Error, OSError):
        # A store that can't take the mark leaves the wakes owed, so the chat may still start a run
        # behind the press — the very symptom this settles — and only this line says so.
        logger.warning("gots: couldn't settle the wakes of %s", ", ".join(ids), exc_info=True)


def _interrupt_one(home: Path, subagent_id: str) -> Optional[bool]:
    """Stops one subagent through core's registry: whether it did, or None if core has no such call.

    Core's own per-child stop is ``interrupt_subagent`` (read through ``_registry_module``), the
    function its model-facing ``delegate_task(action='stop')`` calls: a cooperative hard interrupt
    at the child's next iteration boundary, asked of the same live agent a parent's own interrupt
    fans out to, so in-flight tools are told to cancel. The registry is keyed by core's own ``sa-…``
    id, so the pair ``subagent_start`` recorded is what names the child; one that started before
    this process loaded the plugin has no row, and the registry itself is then read for it. The
    registry is this process's, which is where an api_server session's child runs: a child some
    other process dispatched is not found.
    """
    agent_id = sessions.agent_for(db_path(home), subagent_id) or _live_agent(subagent_id)
    if not agent_id:
        return False
    registry = _registry_module("_active_subagents", "interrupt_subagent")
    if registry is None:
        logger.debug("gots: this Hermes has no subagent registry to stop %s", subagent_id)
        return None
    interrupt_subagent = getattr(registry, "interrupt_subagent", None)
    if not callable(interrupt_subagent):
        logger.warning(
            "gots: %s has no per-child stop to stop %s", registry.__name__, subagent_id
        )
        return None
    try:
        return bool(interrupt_subagent(agent_id))
    except Exception:
        logger.debug("gots: core couldn't stop %s", subagent_id, exc_info=True)
        return False


def _live_agent(subagent_id: str) -> Optional[str]:
    """Core's id for a subagent still running that this plugin never saw start, if it has one.

    The registry keeps one record per live child, keyed by that id, and each holds the live child
    agent (read through ``_registry_module``) — which carries its own session id, the only place the
    two are written side by side (``_live_subagents``). Read here rather than trusted from a store
    that may predate the child; a child that has finished is in neither, which is the answer a card
    is given anyway.
    """
    live = _live_subagents().get(subagent_id)
    return live.agent if live else None


def _home() -> Path:
    """This profile's home, as a hook in a session's own scope sees it (``sessions._paths``)."""
    from hermes_constants import get_hermes_home

    return Path(get_hermes_home())


def sweep_stops(
    adapter: Any, homes: Iterable[Path], handed: Optional[Dict[str, None]] = None
) -> List[str]:
    """Hand each stopped run's stop to the subagents it started, once, and name them.

    A run the user stops never reaches its own children: core detaches a delegation before it
    dispatches it, and the API server's stop interrupts the run's agent and reaps its processes and
    nothing more (``api_server_runs._handle_stop_run``). So the plugin watches the run statuses it
    already reads for the app and, for each run that is stopping or stopped, stops the children that
    run started — each one through core's own per-child ``interrupt_subagent``, which is the stop a
    card asks for (``stop_run``).

    ``handed`` is the watch's memory of the runs it has already done, kept across ticks so a status
    that lingers is not handed over again and again; it is bounded at ``HANDED_RUNS_CAP``.
    """
    handed = {} if handed is None else handed
    statuses = getattr(adapter, "_run_statuses", None)
    named: List[str] = []
    for run_id, status in list(statuses.items()) if isinstance(statuses, dict) else []:
        if not isinstance(run_id, str) or not _stopped(status) or run_id in handed:
            continue
        handed[run_id] = None
        while len(handed) > HANDED_RUNS_CAP:
            handed.pop(next(iter(handed)))
        for home in homes:
            named += stop_run(Path(home), status)
    return named


def stop_run(home: Path, run: Dict[str, Any]) -> List[str]:
    """Stop the subagents ``run`` started that are still at work; returns the ids it named.

    A child of the run is one begun after the run did (``started_at`` against the run's own
    ``created_at``): a turn that has ended leaves its subagents working, and those belong to their
    own cards, not to a later turn's stop (ADR 0038). Only live children are named — a child that has
    ended is left alone, its card and its result already where they belong. A run with no start time
    to compare names every live child of its session.

    Each named child is stopped on its own, through core's per-child ``interrupt_subagent``, the call
    a card makes, which settles the wake each stopped child's end would have owed the conversation
    (ADR 0085). Core's other stop, ``interrupt_for_session`` (``agent/subagents/background.py`` on
    Hermes main, ``tools/async_delegation.py`` on the latest release), is no use here: its only
    selectors are a session's — ``session_key``, ``origin_ui_session_id`` or ``parent_session_id``
    (``_session_records``, in the same module) — so it would stop every live delegation of the
    session, an earlier turn's child included, which is the one this filter just left to its own
    card.
    """
    session_id = run.get("session_id")
    if not isinstance(session_id, str) or not session_id:
        return []
    began = run.get("created_at")
    # Its run is the one that started them, so every open child row is a child still at work,
    # whatever the session's runs are doing now: `children` reads an open row as stopped once its
    # parent has no run in flight, which is exactly the state a stop leaves it in.
    named = [
        child["id"]
        for child in children(home, session_id, {session_id})
        if child["status"] == "running" and _since(child["started_at"], began)
    ]
    for row in _stop_children(home, session_id, named):
        if not row["stopped"]:
            logger.debug("gots: %s named no subagent core could stop", row["id"])
    return named


async def watch_stops(adapter: Any) -> None:
    """The stop fan-out's watch: a stopped turn takes the subagents it started with it.

    Every run's stop lands in the adapter's run statuses (``stopping``, then the terminal status its
    unwind reaches), which the plugin already reads for the app, so a watch over them sees a stop
    whichever client asked for it and whichever route core took. A tick a second, like the outbox's.
    """
    handed: Dict[str, None] = {}
    while True:
        try:
            await asyncio.to_thread(sweep_stops, adapter, link.served_homes(adapter), handed)
        except Exception:
            logger.debug("gots: couldn't stop a stopped run's subagents", exc_info=True)
        await asyncio.sleep(STOP_SECONDS)


def _stopped(status: Any) -> bool:
    """Whether a run's status is a stop: the one core sets as it interrupts, or the terminal one
    its unwind reaches — a turn that completed or failed is not a stop, and its children run on."""
    return isinstance(status, dict) and status.get("status") in STOPPED_STATES


def _since(started: Any, began: Any) -> bool:
    """Whether a child began while the run was live; a missing time is taken as the run's."""
    if not isinstance(began, (int, float)) or not isinstance(started, (int, float)):
        return True
    return started >= began
