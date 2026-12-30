"""A clarify call's answers, held by the plugin and given to Hermes one question at a time.

Hermes asks a ``clarify`` call's questions one prompt at a time on a ``/v1/runs`` turn
(``_clarify_callback_sync`` in ``gateway/run_turn_runner.py``): the next prompt opens only once the
previous one is answered, and the whole-form answer (``clarify_batch``) is offered to its local
viewers alone. The app shows the whole call as one form, so the answers a reader gives ahead have to
wait for their prompt. Held on the phone, they waited for an open chat to notice each prompt, and a
reader who stepped away saw one answer go per visit. Held here, each one is given the moment its
prompt opens, whether or not any app is open.

The app hands over the answers once (``hold``), in question order, from the question Hermes is
asking. A watcher per run then reads the run's own projection (``run_projection``, the account
``GET /v1/runs/{id}`` serves) and answers the open prompt through Hermes's own route,
``POST /v1/runs/{id}/clarify``, on loopback with the key the app's request came with. Hermes's
``on_session_prompt`` hook wakes the watcher the moment a prompt opens; a host without that hook
is read on a short timer instead, so the hook is speed and never correctness.

The plugin never guesses: a prompt whose question is not the next held answer's, a refusal, or a run
that ended stops the hold, and the question is the reader's again (``state`` says why). Nothing is
written to disk — a hold is only ever good for its run, and a gateway restart ends the run.
"""

from __future__ import annotations

import asyncio
import logging
import threading
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional

from . import clarify, events

logger = logging.getLogger(__name__)

# How often a watcher reads its run when no hook has woken it: the fallback for a Hermes without
# ``on_session_prompt``, and the backstop for a hook that fired before the hold landed.
TICK_SECONDS = 2.0
# The longest a watcher waits between reads when its reads keep failing.
BACKOFF_SECONDS = 30.0
# A hold outlives no question: Hermes's own clarify timeout is an hour by default, and a run that
# waits longer than this has ended the call already.
HOLD_SECONDS = 2 * 3600
# How long an ended hold's account is kept, so an app that opens later reads why it ended.
KEPT_SECONDS = 15 * 60
POST_TIMEOUT_SECONDS = 15
# The run states a watcher waits through; anything else has ended the call.
LIVE = frozenset({"running", clarify.WAITING})
# Hermes's own skip value (``approval/clarify_gateway.py``), which an empty answer also maps to. Kept
# here rather than imported, since the module has moved between Hermes versions; the internals check
# (`.github/scripts/check-hermes-internals.py`) pins it to Hermes's.
SKIPPED = "\x00skipped"
MAX_ANSWERS = 20
MAX_ANSWER_CHARS = 16384

SENDING = "sending"
DONE = "done"
STOPPED = "stopped"


class HoldError(Exception):
    """A hold the app asked for can't be taken, in words it can show."""

    def __init__(self, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.status = status


@dataclass
class Hold:
    run_id: str
    profile: Optional[str]
    authorization: Optional[str]
    store: Optional[Path]
    answers: List[Dict[str, str]]
    sent: int = 0
    state: str = SENDING
    reason: Optional[str] = None
    session_id: Optional[str] = None
    started: float = field(default_factory=time.monotonic)
    ended: Optional[float] = None
    wake: Optional[asyncio.Event] = None
    task: Optional["asyncio.Task[None]"] = None
    # One HTTP session for every answer the hold gives, closed when its watcher ends.
    client: Any = None
    # The hold's own name: a run that asks a second call is handed a second hold, and the app writes
    # an account onto the call only under the name it was handed.
    id: str = field(default_factory=lambda: uuid.uuid4().hex)

    def view(self) -> Dict[str, Any]:
        out: Dict[str, Any] = {
            "object": "gots.clarify_answers",
            "run_id": self.run_id,
            "hold": self.id,
            "state": self.state,
            "sent": self.sent,
            "total": len(self.answers),
            # What Hermes took, as the app sent it: the thread writes these onto the call, since the
            # run's own stream completes a clarify with no result and says nothing of the answer.
            "given": [
                {"question": one["question"], "answer": "" if one["answer"] == SKIPPED else one["answer"]}
                for one in self.answers[: self.sent]
            ],
        }
        if self.reason:
            out["reason"] = self.reason
        return out


_lock = threading.Lock()
_holds: Dict[str, Hold] = {}
# The API server's adapter and loop, kept by the plugin's wiring: the hook runs on Hermes's own
# worker thread, and a watcher lives on the loop.
adapter: Any = None
loop: Optional[asyncio.AbstractEventLoop] = None


def available() -> Optional[str]:
    """Why this Hermes can't hold answers, or ``None`` where it can: the run projection is the one
    account of which prompt a run holds."""
    try:
        from gateway.platforms.api_server_authority_runs import run_projection  # noqa: F401
    except Exception:
        return "This Hermes doesn't say which question a run is asking."
    return None


def clean(raw: Any) -> List[Dict[str, str]]:
    """The answers as the app sent them: ``[{question, answer}]`` in question order, each a string.
    An empty answer is a skip, sent as Hermes's own skip value."""
    if not isinstance(raw, list) or not raw:
        raise HoldError("answers must be a non-empty list")
    if len(raw) > MAX_ANSWERS:
        raise HoldError(f"A call holds at most {MAX_ANSWERS} answers.")
    out: List[Dict[str, str]] = []
    for item in raw:
        if not isinstance(item, dict):
            raise HoldError("each answer must be an object")
        question, answer = item.get("question"), item.get("answer")
        if not isinstance(question, str) or not question.strip():
            raise HoldError("each answer must name its question")
        if not isinstance(answer, str) or len(answer) > MAX_ANSWER_CHARS:
            raise HoldError("each answer must be a string")
        out.append({"question": question.strip(), "answer": answer if answer.strip() else SKIPPED})
    return out


def same_question(held: str, asked: Any) -> bool:
    """Whether the prompt asks the held question: its words exactly, or the words followed by the
    localized hint Hermes puts on the lines after a question it asks off its local viewers. The same
    rule the app reads a prompt by (``questionAt`` in ``app/src/lib/clarify.ts``)."""
    if not isinstance(asked, str):
        return False
    text = asked.strip()
    return bool(text) and (text == held or text.startswith(f"{held}\n"))


def open_prompt(projection: Any) -> Optional[Dict[str, Any]]:
    """The clarify prompt a run's projection says it holds, if any."""
    controls = projection.get("pending_controls") if isinstance(projection, dict) else None
    for prompt in controls if isinstance(controls, list) else []:
        if isinstance(prompt, dict) and prompt.get("kind") == "clarify" and prompt.get("prompt_id"):
            return prompt
    return None


def hold(
    run_id: str,
    answers: List[Dict[str, str]],
    profile: Optional[str],
    authorization: Optional[str],
    store: Optional[Path] = None,
) -> Dict[str, Any]:
    """Takes the answers for a run, replacing any it already held, and starts its watcher. Must be
    called on the loop."""
    if loop is None or adapter is None:
        raise HoldError("The plugin isn't wired to the API server yet.", 503)
    held = Hold(run_id, profile, authorization, store, answers, wake=asyncio.Event())
    with _lock:
        _prune()
        old = _holds.get(run_id)
        _holds[run_id] = held
    if old is not None and old.task is not None:
        old.task.cancel()
    held.task = loop.create_task(_watch(held))
    return held.view()


def state(run_id: str) -> Dict[str, Any]:
    """What became of a run's held answers; ``state: "none"`` where nothing is held."""
    with _lock:
        _prune()
        held = _holds.get(run_id)
    if held is None:
        return {"object": "gots.clarify_answers", "run_id": run_id, "state": "none"}
    return held.view()


def on_prompt(**kwargs: Any) -> None:
    """The ``on_session_prompt`` hook: a question opened, so the watchers of its session read their
    run now — every sending watcher where the hook or a watcher has yet to name the session. Never
    raises; it runs on Hermes's own observer thread."""
    try:
        if kwargs.get("kind") != "clarify" or loop is None:
            return
        session = kwargs.get("session_id")
        with _lock:
            waiting = [
                held
                for held in _holds.values()
                if held.state == SENDING
                and held.wake
                and (not session or not held.session_id or held.session_id == session)
            ]
        for held in waiting:
            try:
                loop.call_soon_threadsafe(held.wake.set)  # type: ignore[union-attr]
            except RuntimeError:
                return
    except Exception:
        logger.debug("gots: couldn't wake the held answers", exc_info=True)


def _prune() -> None:
    now = time.monotonic()
    for run_id, held in list(_holds.items()):
        if held.ended is not None and now - held.ended > KEPT_SECONDS:
            del _holds[run_id]


async def _end(held: Hold, state_: str, reason: Optional[str] = None) -> None:
    held.state = state_
    held.reason = reason
    held.ended = time.monotonic()
    await _tell(held)


async def _tell(held: Hold) -> None:
    """Notes the run moved, off the loop: the note writes ``gots.db``."""
    try:
        await asyncio.to_thread(events.note, "runs", held.session_id, held.store, True)
    except Exception:
        logger.debug("gots: couldn't note a held answer", exc_info=True)


async def _projection(run_id: str) -> Any:
    from gateway.platforms.api_server_authority_runs import run_projection

    return await asyncio.to_thread(run_projection, adapter, run_id)


# What one look at a run came to: keep watching, keep watching after a failure, or stop.
WATCH = "watch"
RETRY = "retry"
STOP = "stop"


async def step(held: Hold) -> str:
    """One look at the run: answers the open prompt where it is the next held question. Answers
    whether the watcher keeps watching (``WATCH``), keeps watching after a read or an answer that
    didn't land (``RETRY``), or stops (``STOP``)."""
    try:
        projection = await _projection(held.run_id)
    except Exception:
        logger.debug("gots: couldn't read run %s", held.run_id, exc_info=True)
        return RETRY
    if not isinstance(projection, dict):
        # A turn the Bot Chat's owner runs has no admission of its own, so the store answers nothing
        # for it; the plugin's own projection of that turn is where its prompt is (bot_chat.py).
        from . import bot_chat

        projection = bot_chat.projection_of(held.run_id)
    if not isinstance(projection, dict):
        await _end(held, STOPPED, "The run is gone.")
        return STOP
    held.session_id = projection.get("session_id") or held.session_id
    if projection.get("status") not in LIVE:
        await _end(held, STOPPED, "The run ended before every answer went in.")
        return STOP
    prompt = open_prompt(projection)
    if prompt is None:
        return WATCH
    nxt = held.answers[held.sent]
    if not same_question(nxt["question"], prompt.get("question")):
        await _end(held, STOPPED, "The agent asked a question the form didn't have.")
        return STOP
    status, code, message = await _answer(held, prompt, nxt["answer"])
    if 200 <= status < 300 and code != "already_resolved":
        held.sent += 1
        if held.sent >= len(held.answers):
            await _end(held, DONE)
            return STOP
        await _tell(held)
        return WATCH
    if status in (408, 429) or status >= 500 or status == 0:
        return RETRY
    if code == "already_resolved":
        await _end(held, STOPPED, "That question was answered somewhere else.")
    else:
        await _end(held, STOPPED, message or f"Hermes refused the answer ({code or status}).")
    return STOP


async def _answer(held: Hold, prompt: Dict[str, Any], answer: str) -> "tuple[int, Optional[str], Optional[str]]":
    """Hermes's own answer route, on loopback: the HTTP status, the refusal's code (or the body's
    ``status`` for an answer taken), and its words. Status 0 is a request that never landed."""
    import aiohttp

    from . import bot_chat, outbox

    # A turn the Bot Chat's owner runs has no route of its own to answer on: the plugin settles its
    # prompt in this process, where the session lives (bot_chat.py).
    if adapter is not None and await bot_chat.answer(
        adapter, held.run_id, str(prompt["prompt_id"]), answer
    ):
        return 200, None, None

    authorization = held.authorization
    if not authorization:
        key = outbox._key(adapter, held.profile)
        if not key:
            return 401, "no_key", "The plugin doesn't have this bot's API key yet."
        authorization = f"Bearer {key}"
    body = {
        "request_id": prompt["prompt_id"],
        "execution_generation": prompt.get("execution_generation"),
        "answer": answer,
    }
    url = f"{outbox.loopback(adapter, held.profile)}/v1/runs/{held.run_id}/clarify"
    try:
        if held.client is None or held.client.closed:
            held.client = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=POST_TIMEOUT_SECONDS))
        async with held.client.post(
            url, json=body, headers={"Authorization": authorization, "Content-Type": "application/json"}
        ) as resp:
            try:
                data = await resp.json(content_type=None)
            except Exception:
                data = {}
    except Exception as error:
        logger.debug("gots: couldn't post a held answer", exc_info=True)
        return 0, None, str(error)
    if not isinstance(data, dict):
        data = {}
    if resp.status < 300:
        taken = data.get("status")
        return resp.status, taken if isinstance(taken, str) else None, None
    error = data.get("error") if isinstance(data.get("error"), dict) else {}
    code = error.get("code")
    message = error.get("message")
    return resp.status, code if isinstance(code, str) else None, message if isinstance(message, str) else None


def next_wait(failures: int) -> float:
    """How long a watcher waits for a hook before it reads again: the tick, doubled for each look
    in a row that failed, up to ``BACKOFF_SECONDS``."""
    return min(TICK_SECONDS * 2 ** min(failures, 8), BACKOFF_SECONDS)


async def _watch(held: Hold) -> None:
    failures = 0
    try:
        while held.state == SENDING:
            if time.monotonic() - held.started > HOLD_SECONDS:
                await _end(held, STOPPED, "The questions stopped waiting.")
                return
            look = await step(held)
            if look == STOP:
                return
            failures = failures + 1 if look == RETRY else 0
            assert held.wake is not None
            try:
                await asyncio.wait_for(held.wake.wait(), next_wait(failures))
            except asyncio.TimeoutError:
                pass
            held.wake.clear()
    except asyncio.CancelledError:
        raise
    except Exception:
        logger.warning("gots: held answers for run %s stopped", held.run_id, exc_info=True)
        if held.state == SENDING:
            await _end(held, STOPPED, "The plugin couldn't keep answering.")
    finally:
        if held.client is not None and not held.client.closed:
            await held.client.close()
