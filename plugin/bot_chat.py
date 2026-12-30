"""A Bot Chat's turn, published onto the run the app follows.

A bot's Main is its host's Bot Chat (ADR 0160): a local session the gateway's session authority
owns, so a ``POST /v1/runs`` bound to it is **delivered** to that session's FIFO instead of run on
the request (``gateway/platforms/api_server_bot_chat.py``). The run keeps its id, its stop route and
its receipt, and the API server drives it from that receipt alone
(``api_server_runs._execute_run_via_live_owner``): no deltas, no tool frames, and — the part a reader
cannot work around — no ``approval.request`` and no ``clarify.request``. A Main therefore never shows
what its turn waits on, and its prompts are answerable from the Desktop and the TUI only.

The owner runs that turn in this same process, so this module reads it where it lives: the live
session's pending controls for its prompts, and its event stream for the writing and the calls. What
it reads, it publishes onto the run the app is following, in the shapes the app already reads from
any other run (``app/src/lib/hermes.ts``), so a Main's thread draws as every other chat's does.

Hermes's own run routes cannot take the answers: ``POST /v1/runs/{id}/approval`` and ``.../clarify``
answer the run's *admission*, and a delivered turn is the one path that binds none. So both are
settled here, through the session authority and as the session's owner — a Bot Chat is a local
session, which refuses any other writer — on the plugin's own routes (``runs/{id}/approval`` and
``runs/{id}/clarify``). The app posts an approval to Hermes's route as it always has and falls through
to the plugin on the refusal that means nothing waits there; a notification's button reaches the same
answer through ``approvals.resolve``.

Reading is not enough for a prompt to be asked at all. Hermes declines a question, and a scheduled
job's card, the moment a delivered turn raises it while no attached viewer could answer
(``LocalSessionAdapter._unanswerable_clarify``, ``approval/context.is_unwatched_local_turn``). The app
is that viewer, so a projection attaches one while its turn runs and nobody else can answer.

A steer has the same gap as an answer: ``POST /v1/runs/{id}/steer`` looks for an agent on the request,
and a delivered turn's agent is the session's. ``steer`` hands the words to the session instead.
"""

from __future__ import annotations

import asyncio
import copy
import logging
import threading
import time
import uuid
from types import SimpleNamespace
from typing import Any, Dict, FrozenSet, List, Optional, Tuple

logger = logging.getLogger(__name__)

# How often the sweep looks for a delivered run it does not project yet, and for a prompt that
# opened or closed since its last look. A prompt's own hook wakes it sooner where the host has one
# (``on_session_prompt``), so this is the floor a host without it still lands on.
TICK_SECONDS = 1.0

# The states a delivered run is still under way in. Anything else ends its projection.
LIVE = frozenset({"queued", "running", "waiting_for_approval", "stopping"})
ENDED = frozenset({"completed", "failed", "cancelled", "interrupted", "stopped"})

# How many prompts one run remembers, so a prompt id is published once and a settled one is
# announced once. A turn holds one prompt at a time in practice.
SEEN_MAX = 32

# A prompt nothing answered: the settlement says so rather than naming a choice nobody made.
_MISSING = object()

PROMPTS = frozenset({"approval", "clarify"})
# The choices an approval answer may carry (``approval/gate.canonical_approval_choice``'s four).
CHOICES = frozenset({"once", "session", "always", "deny"})

# What an answering viewer holds: Hermes asks a delivered turn's question only while someone attached
# holds ``session:respond``, and raises its job card only while someone holds ``session:approve``.
ANSWERS = frozenset({"session:read", "session:approve", "session:respond"})
STEERS = frozenset({"session:read", "session:control"})
# The transport each of this module's actors names itself by: the viewer a turn is asked in front of,
# and the momentary ones that post an answer or a steer.
VIEWER = "gots-viewer:"
CONTROL = "gots-control:"


class Projection:
    """One delivered run: the live session behind it, and what was published onto it."""

    __slots__ = ("adapter", "run_id", "session_id", "authority", "live", "loop", "generation",
                 "seen", "open", "given", "observer", "viewer", "stopped")

    def __init__(self, adapter: Any, run_id: str, session_id: str, authority: Any, live: Any,
                 loop: Any, generation: Optional[int] = None) -> None:
        self.adapter = adapter
        self.run_id = run_id
        self.session_id = session_id
        self.authority = authority
        self.live = live
        self.loop = loop
        self.generation = generation
        # Prompt ids this run has published, oldest first.
        self.seen: List[str] = []
        # Each prompt still open on the run, by id, as the session's controls read it.
        self.open: Dict[str, Dict[str, Any]] = {}
        # What this app answered each prompt with, so the settlement it publishes says what happened
        # (another device's card reads "Approved once", not "No longer waiting").
        self.given: Dict[str, Any] = {}
        self.observer = None
        # The viewer attached for this run, as ``(actor, subscription id, how its detach ends the
        # session)``; see ``_attend``.
        self.viewer: Optional[Tuple[Any, str, Dict[str, Any]]] = None
        self.stopped = False

    def adapter_status(self) -> Optional[str]:
        """The run's own status as the host holds it now."""
        status = statuses(self.adapter).get(self.run_id)
        return status.get("status") if isinstance(status, dict) else None


_lock = threading.Lock()
# Every projection this process holds, by run id.
_live: Dict[str, Projection] = {}
# Why a run could not be projected, by run id, so a host this module cannot read is logged once.
_failed: Dict[str, str] = {}
# Projections let go of while their viewer was still attached. Letting go is synchronous and a
# detach is not, so the loop finishes it.
_leaving: List[Projection] = []

_loop: Optional[asyncio.AbstractEventLoop] = None
_wake: Optional[asyncio.Event] = None


def wake() -> None:
    """Asks the loop to sweep now rather than at its next tick (a prompt's hook calls this)."""
    loop, event = _loop, _wake
    if loop is None or event is None:
        return
    try:
        loop.call_soon_threadsafe(event.set)
    except RuntimeError:
        # The loop has closed; its sweep is gone.
        pass


def on_prompt(**_kwargs: Any) -> None:
    """``on_session_prompt`` / ``on_session_prompt_settled``: a prompt opened or closed, on some
    session's viewers — which may be one of this module's runs."""
    wake()


def on_turn(**_kwargs: Any) -> None:
    """``pre_llm_call``: a turn is starting, and it may be a delivered one. Swept now, so its viewer is
    attached before the model's first call can end in a question."""
    wake()


async def run(adapter: Any) -> None:
    """Sweeps until the process stops: the loop beside the plugin's others (``__init__``)."""
    global _loop, _wake
    _loop = asyncio.get_running_loop()
    _wake = asyncio.Event()
    while True:
        try:
            # On the loop: the session authority is the loop's own, which a worker thread does not
            # see (the same reason `runs/live` reads its prompts here). A sweep touches no store.
            sweep(adapter)
            await _attend()
        except Exception:
            logger.debug("gots: the Bot Chat projection's sweep failed", exc_info=True)
        try:
            await asyncio.wait_for(_wake.wait(), timeout=TICK_SECONDS)
        except asyncio.TimeoutError:
            pass
        _wake.clear()


def statuses(adapter: Any) -> Dict[str, Dict[str, Any]]:
    """The adapter's run table, or an empty one on a host that keeps none."""
    found = getattr(adapter, "_run_statuses", None)
    return found if isinstance(found, dict) else {}


def delivered(adapter: Any, run_id: str) -> Optional[Dict[str, Any]]:
    """The run's status where this module projects it, else None.

    Only a run the Bot Chat's owner turns is delivered, and the delivery is what marks it: an
    ordinary API session's turn runs on the request and streams to the app already.
    """
    status = statuses(adapter).get(run_id)
    if not isinstance(status, dict) or not status.get("delivery_id"):
        return None
    return status


def sweep(adapter: Any) -> None:
    """Projects every delivered run in flight, and lets go of the ones that ended."""
    table = statuses(adapter)
    with _lock:
        held = dict(_live)
    for run_id, projection in held.items():
        status = table.get(run_id)
        if not isinstance(status, dict) or status.get("status") in ENDED:
            _release(projection)
            continue
        try:
            _advance(projection)
        except Exception:
            logger.debug("gots: couldn't project run %s", run_id, exc_info=True)
    for run_id in list(table):
        if run_id in held:
            continue
        status = delivered(adapter, run_id)
        if status is None or status.get("status") not in LIVE:
            continue
        try:
            _start(adapter, run_id, status)
        except Exception as error:
            _note_failure(run_id, error)


def _note_failure(run_id: str, error: Exception) -> None:
    """Logs a host this module cannot read once per run, not on every tick."""
    reason = f"{type(error).__name__}: {error}"
    if _failed.get(run_id) == reason:
        return
    _failed[run_id] = reason
    logger.debug("gots: couldn't project the Bot Chat's run %s (%s)", run_id, reason, exc_info=True)


def _start(adapter: Any, run_id: str, status: Dict[str, Any]) -> None:
    """Finds the live session behind a delivered run and begins projecting it."""
    session_id = status.get("session_id")
    if not isinstance(session_id, str) or not session_id:
        return
    found = serving(adapter, session_id)
    if found is None:
        # No live owner in this process (a Desktop holds the chat, or nothing has resumed it yet):
        # that surface serves the prompts, and there is no stream here to read.
        return
    authority, live = found
    loop = getattr(adapter, "_loop", None) or _loop
    if loop is None:
        return
    projection = Projection(adapter, run_id, session_id, authority, live, loop,
                            executing(authority, session_id))
    projection.observer = _observer(projection)
    with live.event_stream.lock:
        live.event_stream.observers.add(projection.observer)
    with _lock:
        _live[run_id] = projection
    _advance(projection)


def executing(authority: Any, session_id: str) -> Optional[int]:
    """The generation of the turn this session is running, or None where it runs none.

    It is the authority's own fence (``SessionAuthority.executing``). The live entry carries no such
    field on any release: the handle a store read answers with does, and the two are easy to mistake.
    """
    table = getattr(authority, "executing", None)
    generation = table.get(session_id) if isinstance(table, dict) else None
    return generation if isinstance(generation, int) else None


async def _attend() -> None:
    """Keeps an answering viewer on each session whose projected turn has nobody else to answer it.

    Only while a turn runs, and never beside a viewer who can answer already: Hermes ends a chat when
    its last viewer closes it, and a viewer of the plugin's own left in the way would lose that.
    """
    with _lock:
        held = list(_live.values())
        leaving, _leaving[:] = list(_leaving), []
    for projection in leaving:
        await _leave(projection)
    for projection in held:
        if projection.viewer is not None and projection.viewer[1] not in _subscribers(projection):
            # Hermes ended the subscription itself, so there is none to give back.
            projection.viewer = None
        needed = (executing(projection.authority, projection.session_id) is not None
                  and not _watched_by_another(projection))
        if needed and projection.viewer is None:
            try:
                await _join(projection)
            except Exception as error:
                _note_failure(projection.run_id, error)
        elif not needed and projection.viewer is not None:
            await _leave(projection)


def _subscribers(projection: Projection) -> Dict[str, Any]:
    found = getattr(projection.live, "subscribers", None)
    return dict(found) if isinstance(found, dict) else {}


def _watched_by_another(projection: Projection) -> bool:
    """Whether someone else attached can answer: a Desktop, a TUI, or another run's viewer here. The
    plugin's own momentary attach to post an answer (``_respond``) is nobody watching."""
    mine = projection.viewer[1] if projection.viewer is not None else None
    return any(ANSWERS <= actor.capabilities and not str(actor.transport_id).startswith(CONTROL)
               for subscription, actor in _subscribers(projection).items() if subscription != mine)


async def _join(projection: Projection) -> None:
    """Attaches the viewer, keeping hold of what attaching undoes.

    Any attach calls off a close waiting for the turn to end, and the timer that ends a chat whose
    viewer vanished. This viewer is nobody coming back, so ``_leave`` puts either one back.
    """
    authority, session_id = projection.authority, projection.session_id
    actor, ref = _acting(authority, projection.live, session_id, ANSWERS, VIEWER)
    close = getattr(authority, "pending_closes", {}).get(session_id)
    ending: Dict[str, Any] = {}
    if close is not None:
        ending["end_reason"] = close.reason
        if getattr(close, "reset_to", None):
            ending["reset_to"] = close.reset_to
    elif session_id in getattr(authority, "orphan_closes", {}):
        ending["orphaned"] = True
    snapshot = await authority.attach(actor, ref, history=False)
    projection.viewer = (actor, snapshot.subscription_id, ending)
    parked = getattr(projection.live, "parked", None)
    if isinstance(parked, set):
        # Hermes's own mark for a client attached but not watching: a background result in a chat the
        # reader archived stays a note rather than a turn they pay for.
        parked.add(snapshot.subscription_id)


async def _leave(projection: Projection) -> None:
    viewer, projection.viewer = projection.viewer, None
    if viewer is not None:
        actor, subscription_id, ending = viewer
        await _detach(projection.authority, projection.session_id, actor, subscription_id, **ending)


async def _detach(authority: Any, session_id: str, actor: Any, subscription_id: str,
                  **ending: Any) -> None:
    try:
        await authority.detach(actor, subscription_id, **ending)
    except Exception:
        logger.debug("gots: couldn't detach from %s", session_id, exc_info=True)


def serving(adapter: Any, session_id: str) -> Optional[Tuple[Any, Any]]:
    """The authority that serves this session and its live entry, or None where none does."""
    try:
        from gateway.session_authorities import authority_for_home
    except ImportError:
        return None
    runner = getattr(adapter, "gateway_runner", None)
    if runner is None:
        return None
    from . import link

    for home in link.served_homes(adapter):
        try:
            authority = authority_for_home(runner, home)
        except Exception:
            continue
        live = getattr(authority, "sessions", {}).get(session_id) if authority is not None else None
        if live is not None:
            return authority, live
    return None


def _observer(projection: Projection):
    """The frame sink this projection puts on its session's stream.

    It runs under the publisher's lock on the publishing thread (``SessionEvents.publish``), so it
    does one thing only: hands the frame to the loop, which publishes what the app reads.

    The generation is the turn the session is running: the one the projection found on the session
    when it attached, and the one a later ``message.start`` names, since a claim is what opens a
    turn. The sink attaches a beat after the run was delivered (on the sweep), so it must not depend
    on having heard the claim itself. A frame of an older generation — a turn the chat has already
    drawn — is dropped here, before anything is scheduled.
    """
    run_id = projection.run_id
    loop = projection.loop
    generation: List[Optional[int]] = [projection.generation]

    def observe(frame: Any) -> None:
        params = frame.get("params") if isinstance(frame, dict) else None
        if not isinstance(params, dict):
            return
        mine = params.get("execution_generation")
        if not isinstance(mine, int):
            return
        if params.get("type") == "message.start":
            generation[0] = mine
            return
        if generation[0] is None:
            generation[0] = mine
        published = RELAYED.get(params.get("type") if isinstance(params.get("type"), str) else "")
        if published is None or mine != generation[0]:
            return
        event = published(params.get("payload") or {}, run_id)
        if event is None:
            return
        try:
            loop.call_soon_threadsafe(_put, projection, event)
        except RuntimeError:
            # The loop has closed; nobody is listening.
            pass

    return observe


def _put(projection: Projection, event: Dict[str, Any]) -> None:
    """Puts one run event on the stream the app follows."""
    if projection.stopped:
        return
    streams = getattr(projection.adapter, "_run_streams", None)
    stream = streams.get(projection.run_id) if isinstance(streams, dict) else None
    if stream is None:
        return
    try:
        stream.put_nowait(event)
    except Exception:
        logger.debug("gots: couldn't publish to run %s", projection.run_id, exc_info=True)


def _delta(payload: Dict[str, Any], run_id: str) -> Optional[Dict[str, Any]]:
    text = payload.get("text")
    return _event(run_id, "message.delta", delta=text) if isinstance(text, str) and text else None


def _interim(payload: Dict[str, Any], run_id: str) -> Optional[Dict[str, Any]]:
    text = payload.get("text")
    if not isinstance(text, str) or not text.strip():
        return None
    return _event(run_id, "message.interim", text=text,
                  already_streamed=bool(payload.get("already_streamed")))


def _tool_start(payload: Dict[str, Any], run_id: str) -> Optional[Dict[str, Any]]:
    tool = payload.get("name") or payload.get("tool_name") or "tool"
    preview = payload.get("context")
    return _event(run_id, "tool.started", tool=str(tool),
                  **({"preview": str(preview)} if preview else {}))


def _tool_complete(payload: Dict[str, Any], run_id: str) -> Optional[Dict[str, Any]]:
    tool = payload.get("name") or payload.get("tool_name") or "tool"
    fields: Dict[str, Any] = {"tool": str(tool)}
    result = payload.get("result")
    if isinstance(result, str) and result:
        # A run's own stream previews a finished call to 500 characters, and so does this one.
        fields["preview"] = result[:500]
    if payload.get("is_error"):
        fields["error"] = True
    return _event(run_id, "tool.completed", **fields)


def _event(run_id: str, name: str, **fields: Any) -> Dict[str, Any]:
    """One run event, in the shape every run's stream carries (key order is the wire format)."""
    return {"event": name, "run_id": run_id, "timestamp": time.time(), **fields}


# The session frames a run relays, and the run event each one becomes. A frame not named here is the
# session's own (its notice chrome, its usage, its todos, its thinking) and reaches no run.
RELAYED = {
    "message.delta": _delta,
    "message.interim": _interim,
    "tool.start": _tool_start,
    "tool.complete": _tool_complete,
}


def _advance(projection: Projection) -> None:
    """Publishes the prompts this run has opened or closed since the last look."""
    live = projection.live
    generation = executing(projection.authority, projection.session_id)
    if generation is None:
        _settle(projection, list(projection.open))
        return
    found: Dict[str, Dict[str, Any]] = {}
    for prompt in live.controls.snapshot(projection.session_id, generation):
        if not isinstance(prompt, dict):
            continue
        prompt_id, kind = prompt.get("prompt_id"), prompt.get("kind")
        if isinstance(prompt_id, str) and prompt_id and kind in PROMPTS:
            found[prompt_id] = prompt
    _settle(projection, [prompt_id for prompt_id in projection.open if prompt_id not in found])
    for prompt_id, prompt in found.items():
        if prompt_id not in projection.open:
            _raise(projection, prompt_id, prompt)


def _raise(projection: Projection, prompt_id: str, prompt: Dict[str, Any]) -> None:
    """Publishes one open prompt onto its run, and points the run's answer route at its queue."""
    adapter = projection.adapter
    if prompt["kind"] == "approval":
        event = _approval_event(projection.run_id, prompt_id, prompt)
        _set_status(adapter, projection.run_id, "waiting_for_approval",
                    last_event="approval.request", approval=event)
    else:
        event = _clarify_event(projection.run_id, prompt_id, prompt)
        # A question never lands on Hermes's own run status. Here the run has no other account of
        # it, so the status carries the field the app reads off a waiting run anyway.
        _set_status(adapter, projection.run_id, "waiting_for_approval",
                    last_event="clarify.request", clarify=event)
    projection.open[prompt_id] = prompt
    if prompt_id not in projection.seen:
        projection.seen.append(prompt_id)
        del projection.seen[:-SEEN_MAX]
    _put(projection, event)


def _generation(prompt: Dict[str, Any]) -> int:
    """The execution a prompt belongs to, as Hermes's pending controls name it."""
    generation = prompt.get("execution_generation")
    return generation if isinstance(generation, int) else 0


def _approval_event(run_id: str, prompt_id: str, prompt: Dict[str, Any]) -> Dict[str, Any]:
    """One approval, as the app's card reads it: the command, what it is, the host's context and
    the choices.

    The context fields are optional and forwarded only where the host put them on its prompt:
    ``why`` (the policy layer's sentence), ``runs_on`` and ``boundary`` (where the command runs and
    what it can reach) and ``effect`` (what a connector call will do). ``allow_permanent`` and
    ``allow_session`` keep Hermes's legacy field names beside ``choices``, derived from the choices
    the prompt offers.
    """
    fields: Dict[str, Any] = {}
    for name in ("command", "description", "why", "runs_on"):
        value = prompt.get(name)
        if isinstance(value, str) and value:
            fields[name] = value
    for name in ("boundary", "effect"):
        value = prompt.get(name)
        if isinstance(value, dict) and value:
            fields[name] = copy.deepcopy(value)
    choices = [choice for choice in (prompt.get("choices") or []) if isinstance(choice, str)]
    emitted = choices or ["once", "deny"]
    return _event(run_id, "approval.request", kind="approval", prompt_id=prompt_id,
                  execution_generation=_generation(prompt), request_id=prompt_id,
                  choices=emitted, allow_permanent="always" in emitted,
                  allow_session="session" in emitted, **fields)


def _clarify_event(run_id: str, prompt_id: str, prompt: Dict[str, Any]) -> Dict[str, Any]:
    """One question of a call, as the app's form reads it.

    Hermes asks a call's questions one prompt at a time (``clarify_answers``'s own account of it),
    and the app draws a set, so a prompt is published as the one-question set it is.
    """
    question: Dict[str, Any] = {"id": prompt_id}
    for name in ("question", "choices"):
        value = prompt.get(name)
        if value:
            question[name] = value
    if prompt.get("multi_select"):
        question["multi_select"] = True
    fields: Dict[str, Any] = {
        "kind": "clarify",
        "prompt_id": prompt_id,
        "execution_generation": _generation(prompt),
        "clarify_id": prompt_id,
        "questions": [question],
        "multi_select": bool(prompt.get("multi_select")),
    }
    for name in ("question", "choices"):
        value = prompt.get(name)
        if value:
            fields[name] = value
    return _event(run_id, "clarify.request", **fields)


def _settle(projection: Projection, gone: List[str]) -> None:
    """Publishes what each closed prompt became, and lets the run read as working again."""
    closed = [prompt_id for prompt_id in gone if prompt_id in projection.open]
    if not closed:
        return
    for prompt_id in closed:
        prompt = projection.open.pop(prompt_id)
        kind = prompt.get("kind")
        generation = _generation(prompt)
        given = projection.given.pop(prompt_id, _MISSING)
        if kind == "approval":
            choice = given if isinstance(given, str) and given != _MISSING else "expired"
            _put(projection, _event(projection.run_id, "approval.settled", prompt_id=prompt_id,
                                    execution_generation=generation))
            _put(projection, _event(projection.run_id, "approval.responded", choice=choice))
        else:
            answered = {prompt_id: given} if given is not _MISSING else {}
            _put(projection, _event(projection.run_id, "clarify.settled", prompt_id=prompt_id,
                                    execution_generation=generation))
            _put(projection, _event(projection.run_id, "clarify.responded", clarify_id=prompt_id,
                                    outcome="submitted" if answered else "settled", answers=answered))
    if not projection.open and projection.adapter_status() == "waiting_for_approval":
        # Back to running, with neither of the two fields a status uses to name a wait left behind.
        _set_status(projection.adapter, projection.run_id, "running",
                    last_event="approval.settled", clarify=None)


def _set_status(adapter: Any, run_id: str, status: str, **fields: Any) -> None:
    """The run's own status, as Hermes sets it: the app reads a wait from here as well.

    A run that has ended keeps its ending: the terminal status is the host's, and a projection that
    finished a moment after it must never put a finished run back to work.
    """
    current = statuses(adapter).get(run_id)
    if isinstance(current, dict) and current.get("status") in ENDED:
        return
    setter = getattr(adapter, "_set_run_status", None)
    if not callable(setter):
        return
    try:
        setter(run_id, status, **fields)
    except Exception:
        logger.debug("gots: couldn't set run %s to %s", run_id, status, exc_info=True)


def _release(projection: Projection) -> None:
    """Stops projecting a run, and takes the frame sink off its session's stream."""
    projection.stopped = True
    event_stream = getattr(projection.live, "event_stream", None)
    if event_stream is not None and projection.observer is not None:
        try:
            with event_stream.lock:
                event_stream.observers.discard(projection.observer)
        except Exception:
            logger.debug("gots: couldn't detach a projection", exc_info=True)
    with _lock:
        _live.pop(projection.run_id, None)
        if projection.viewer is not None:
            _leaving.append(projection)
    _failed.pop(projection.run_id, None)


def _on_loop(loop: Any) -> bool:
    """Whether the caller runs on *loop*, the one every projection is advanced on."""
    try:
        return asyncio.get_running_loop() is loop
    except RuntimeError:
        return False


def projection_of(run_id: str) -> Optional[Dict[str, Any]]:
    """A delivered run, in the shape ``run_projection`` answers with.

    That function reads a run's admission through the store, which a delivered turn has none of, so
    the two callers that ask a run what it holds (``sessions.prompts``, ``clarify_answers``) read
    this instead where nothing else answers. ``None`` where this module projects no such run.

    Read afresh rather than off the last sweep: a held form answers its questions one by one, and the
    prompt it has just answered would otherwise still read as the open one. Only on the loop, though:
    reading afresh publishes what it finds, which is the loop's alone to do, and some callers read off
    it (``continuous_talk.work``, ``takes.day_entries``). They get the last sweep's word, and wake one.
    """
    with _lock:
        held = _live.get(run_id)
    if held is None:
        return None
    if _on_loop(held.loop):
        try:
            _advance(held)
        except Exception:
            logger.debug("gots: couldn't read run %s afresh", run_id, exc_info=True)
    else:
        wake()
    with _lock:
        controls = [dict(prompt) for prompt in held.open.values()]
        session_id = held.session_id
    return {
        "run_id": run_id,
        "session_id": session_id,
        "status": "waiting_for_approval" if controls else "running",
        "pending_controls": controls,
    }


def prompts(session_id: str) -> Optional[Dict[str, Any]]:
    """What this module's runs of *session_id* hold open, in ``sessions.prompts``' reason shape.

    ``None`` where this module projects no run of that session, so a caller can tell "nothing open"
    from "not this module's to answer".
    """
    with _lock:
        held = [one for one in _live.values() if one.session_id == session_id]
        prompts = [dict(prompt) for one in held for prompt in one.open.values()]
    if not held:
        return None
    asked = sum(1 for prompt in prompts if prompt.get("kind") == "clarify")
    command = next((prompt["command"] for prompt in prompts
                    if prompt.get("kind") == "approval" and isinstance(prompt.get("command"), str)
                    and prompt["command"].strip()), None)
    if command:
        return {"kind": "approval", "command": command.strip()}
    if asked:
        return {"kind": "question", "count": asked}
    return None


async def answer(adapter: Any, run_id: str, prompt_id: str, value: Any, kind: str = "clarify") -> bool:
    """Answers a delivered turn's prompt in this process, as its owner's viewers do.

    False where this module holds no such prompt, so a caller can fall through to the routes it
    knew before (the plugin's own holds, Hermes's own run routes).
    """
    with _lock:
        projection = _live.get(run_id)
    if projection is None or prompt_id not in projection.open:
        return False
    return await _respond(projection, prompt_id, value, kind)


async def answer_body(
    adapter: Any, run_id: str, clarify_id: Any, answers: Any, outcome: Any
) -> Optional[str]:
    """Answers a delivered run's open question from the body the app's form posts.

    The app answers a call's whole form at once, keyed by each question's id (``clarify_answers``),
    and Hermes asks one prompt at a time, so the answer taken is the open prompt's own. Answers the
    id of the question it answered, or None where nothing here waits on it.
    """
    with _lock:
        projection = _live.get(run_id)
        if projection is None:
            return None
        open_now = [(prompt_id, prompt) for prompt_id, prompt in projection.open.items()
                    if prompt.get("kind") == "clarify"]
    if not open_now:
        return None
    if isinstance(clarify_id, str) and clarify_id:
        open_now = [(prompt_id, prompt) for prompt_id, prompt in open_now if prompt_id == clarify_id]
        if not open_now:
            return None
    prompt_id = open_now[0][0]
    given = answers if isinstance(answers, dict) else {}
    if outcome == "cancelled":
        value: Any = SKIPPED
    else:
        value = given.get(prompt_id)
        if value is None and len(open_now) == 1:
            # A form answered by question order rather than by id still lands on its one question.
            value = next(iter(given.values()), None)
    if isinstance(value, list):
        # A multi-select answer is one string to Hermes: the labels it selected, comma-separated
        # (`approval/clarify_gateway._split_tokens` reads them back into the set the tool gets).
        value = ", ".join(str(one).strip() for one in value if str(one).strip())
    elif value is not None:
        value = str(value).strip()
    if value in (None, "", []):
        value = SKIPPED
    return prompt_id if await _respond(projection, prompt_id, value, "clarify") else None


def _owner(authority: Any, live: Any, session_id: str) -> Optional[str]:
    """The subject the session belongs to, or None where this host does not name one."""
    source = getattr(live, "source", None)
    subject = getattr(source, "user_id", None)
    if isinstance(subject, str) and subject:
        return subject
    try:
        from gateway.platforms.api_server_store import authority_store
    except ImportError:
        return None
    try:
        row = authority_store(authority).sessions.get(session_id)
    except Exception:
        logger.debug("gots: couldn't read %s's owner", session_id, exc_info=True)
        return None
    subject = getattr(row, "user_id", None)
    return subject if isinstance(subject, str) and subject else None


async def answer_approval(run_id: str, choice: Any) -> bool:
    """Answers the approval a delivered run holds, as its card's choice.

    Hermes's own ``POST /v1/runs/{id}/approval`` cannot serve a delivered turn: on a session-authority
    host it answers the run's *admission*, and a delivered turn has none (``api_server_runs`` skips
    binding one), so the app's answer would be refused ``not_found``. The plugin settles the prompt
    where it lives instead, and answers whether it held one.
    """
    with _lock:
        projection = _live.get(run_id)
        if projection is None:
            return False
        open_now = [(prompt_id, prompt) for prompt_id, prompt in projection.open.items()
                    if prompt.get("kind") == "approval"]
    if not open_now:
        return False
    if choice not in CHOICES:
        return False
    prompt_id, prompt = open_now[0]
    offered = prompt.get("choices")
    if isinstance(offered, list) and offered and choice not in offered:
        return False
    return await _respond(projection, prompt_id, choice, "approval")


def answer_soon(run_id: str, choice: Any) -> bool:
    """Schedules an approval's answer from a worker thread (a notification's button), False if none.

    The caller is Hermes's own answer path, which resolves an approval key no delivered turn holds;
    the press is the user's either way, so it goes to the prompt this module holds instead.
    """
    loop = _loop
    if choice not in CHOICES:
        return False
    with _lock:
        projection = _live.get(run_id)
        held = projection is not None and any(
            prompt.get("kind") == "approval" for prompt in projection.open.values())
    if not held or loop is None:
        return False
    try:
        loop.call_soon_threadsafe(lambda: loop.create_task(answer_approval(run_id, choice)))
    except RuntimeError:
        return False
    return True


# Hermes's own value for a question the reader skipped (``approval/clarify_gateway.py``); kept here
# rather than imported, since that module has moved between Hermes versions.
SKIPPED = "\x00skipped"


def _acting(authority: Any, live: Any, session_id: str,
            capabilities: FrozenSet[str], transport: str = CONTROL) -> Tuple[Any, Any]:
    """The session's own owner, holding *capabilities*, and the session's reference.

    A Bot Chat is a **local** session, and the authority refuses every write into one from a subject
    that is not its owner (``session_authority.authorize``, ``same_owner``). So the actor is the
    owner the session carries — the subject Hermes's own delivery acts as (``api_server_bot_chat``)
    and the one this plugin mints a Main as (ADR 0252). A host that can name none acts as ``api``
    with ``session:operator``, which is the capability an owner-less write is let through by.
    """
    from gateway.session_contract import SessionActor, SessionRef

    owner = _owner(authority, live, session_id)
    if owner is None:
        capabilities = capabilities | {"session:operator"}
    actor = SessionActor(owner or "api", authority.profile_id, frozenset(capabilities),
                         transport + uuid.uuid4().hex)
    return actor, SessionRef(authority.profile_id, session_id)


async def _respond(projection: Projection, prompt_id: str, value: Any, kind: str) -> bool:
    """Settles one prompt through the session authority, as the chat's own owner answers it."""
    authority, session_id = projection.authority, projection.session_id
    generation = executing(authority, session_id)
    if generation is None:
        return False
    try:
        actor, ref = _acting(authority, projection.live, session_id, ANSWERS)
    except ImportError:
        return False
    response: Dict[str, Any] = {"choice" if kind == "approval" else "answer": value}
    jobs = (projection.open.get(prompt_id) or {}).get("jobs")
    if kind == "approval" and value != "deny" and isinstance(jobs, list) and jobs:
        # One card for several jobs: Hermes takes an allow only with the jobs it keeps, and the card
        # the app draws lists every one of them above a single Allow.
        response["include"] = [job["index"] for job in jobs if isinstance(job, dict) and "index" in job]
    snapshot = await authority.attach(actor, ref, history=False)
    try:
        await authority.respond(actor, ref, generation, prompt_id, response, kind=kind)
        with _lock:
            projection.given[prompt_id] = value
    finally:
        await _detach(authority, session_id, actor, snapshot.subscription_id)
    try:
        # The prompt is settled on the host now, so the app hears it now rather than a tick later.
        _advance(projection)
    except Exception:
        logger.debug("gots: couldn't settle a prompt of run %s", projection.run_id, exc_info=True)
    return True


async def steer(adapter: Any, run: Dict[str, Any], text: str) -> Optional[str]:
    """Hands *text* to the turn a delivered run waits on: None where the turn took it, else why not.

    Hermes's own ``POST /v1/runs/{id}/steer`` can't: it steers the agent the request holds, and a
    delivered turn's agent belongs to the session. ``session_busy_controls.correct`` is the step the
    Desktop's and the TUI's own steer takes. Words the turn ends without reading are the session's
    next turn, which Hermes sees to itself, so nothing comes back here to be queued again.
    """
    session_id = run.get("session_id")
    found = serving(adapter, session_id) if isinstance(session_id, str) and session_id else None
    if found is None:
        return "This chat's reply is running somewhere this app can't steer."
    authority, live = found
    generation = executing(authority, session_id)
    if generation is None:
        return "The reply isn't running, so it can't be steered."
    try:
        from gateway.session_busy_controls import correct

        actor, ref = _acting(authority, live, session_id, STEERS)
        result = await correct(SimpleNamespace(authority=authority, actor=actor), ref,
                               {"text": text, "execution_generation": generation}, verb="steer")
    except Exception as error:
        logger.debug("gots: couldn't steer %s", session_id, exc_info=True)
        return f"Hermes didn't take the steer ({getattr(error, 'reason', None) or error})."
    if isinstance(result, dict) and result.get("status") == "queued":
        return None
    return "The reply couldn't take that message."
