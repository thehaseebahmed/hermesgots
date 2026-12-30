"""How many requests a provider answers at once, for the speed test (``speed_test.py``, ADR 0330).

A few single requests set what one alone takes. Then the same short request goes out 2, 4, 8, 16
and 32 at a time, each lot released together, until a lot isn't **held**: one of its requests was
refused or failed, or its slowest quarter took more than ``SLOWED`` times as long as one alone, which
is a provider answering in turn rather than together: with room for four, half of eight wait a whole
turn, so they take twice as long while the middle one looks only half slower. A lot that isn't held is sent once more after
``PAUSE_S`` before it ends the climb, so one stray error doesn't. The answer is the largest lot held.

Requests go through the client Hermes itself resolves for the provider, so the address, key and wire
are the ones a bot's calls use, and not through ``/v1/runs``: Hermes caps its own runs at ten and
retries a refusal, and both would be measured in place of the provider. That client neither retries
nor falls back. Each lot has threads of its own, since the loop's default pool is smaller than a lot.
"""

from __future__ import annotations

import asyncio
import contextvars
import math
import statistics
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable, Dict, List, Optional, Tuple

LOTS = (2, 4, 8, 16, 32)
ALONE = 3
SLOWED = 1.75
# Below this much added wait a short reply's jitter is all there is to see.
SLOWED_MIN_S = 0.5
PAUSE_S = 5.0
REQUEST_TIMEOUT_S = 60.0
POLL_S = 0.2
PROMPT = "Count from 1 to 30, one number per line. Write nothing else."

Send = Callable[[], None]


def sender(provider: str, model: str) -> Send:
    """One request to the provider, start to finish, raising whatever refused it."""
    from agent import auxiliary_client

    client, resolved = auxiliary_client.resolve_provider_client(provider, model)
    if client is None:
        raise RuntimeError("Hermes has no client for this provider.")
    needs_stream = getattr(auxiliary_client, "_provider_requires_stream", None)
    streamed = bool(needs_stream and needs_stream(provider, str(getattr(client, "base_url", "") or "")))
    asked: Dict[str, Any] = {
        "model": resolved or model,
        "messages": [{"role": "user", "content": PROMPT}],
        "timeout": REQUEST_TIMEOUT_S,
    }

    def send() -> None:
        if streamed:
            for _chunk in client.chat.completions.create(**asked, stream=True):
                pass
        else:
            client.chat.completions.create(**asked)

    return send


def reason(error: BaseException) -> str:
    """Why a request failed, led by the provider's own status where it gave one."""
    status = getattr(error, "status_code", None)
    words = " ".join(str(error).split()) or type(error).__name__
    return (words if status is None or str(status) in words else f"{status} {words}")[:200]


async def _lot(send: Send, count: int, stopped: Callable[[], bool]) -> Optional[Tuple[List[float], List[str]]]:
    """Sends ``count`` requests together: how long each answered one took and why each other failed.
    None where the test was stopped first; what is already out is left to end on its own."""
    gate = threading.Barrier(count)

    def one() -> float:
        gate.wait(REQUEST_TIMEOUT_S)
        began = time.monotonic()
        send()
        return time.monotonic() - began

    pool = ThreadPoolExecutor(max_workers=count, thread_name_prefix="gots-speed-probe")
    try:
        # Each thread carries the engine's context, where Hermes keeps the profile's credentials.
        waiting = {asyncio.wrap_future(pool.submit(contextvars.copy_context().run, one)) for _ in range(count)}
        ended: set = set()
        while waiting:
            done, waiting = await asyncio.wait(waiting, timeout=POLL_S)
            ended |= done
            if waiting and stopped():
                for left in waiting:
                    left.add_done_callback(lambda task: task.cancelled() or task.exception())
                return None
    finally:
        pool.shutdown(wait=False)
    errors = [reason(e) for e in (task.exception() for task in ended) if e is not None]
    return [task.result() for task in ended if task.exception() is None], errors


def _why_not(alone: float, took: List[float], errors: List[str]) -> Optional[Dict[str, Any]]:
    """Why a lot wasn't held, or None where it was."""
    if errors:
        return {"ended": "refused", "error": errors[0], "failed": len(errors)}
    late = sorted(took)[math.ceil(len(took) * 0.75) - 1]
    if late > alone * SLOWED and late - alone > SLOWED_MIN_S:
        return {"ended": "slowed", "slowdown": round(late / alone, 1)}
    return None


async def climb(send: Send, stopped: Callable[[], bool]) -> Optional[Dict[str, Any]]:
    """``held``: the most requests answered at once, ``ended``: ``top`` where even the largest lot
    was, else ``refused`` or ``slowed`` with ``at``, the lot that was. ``held`` is None where a
    request alone already fails. The whole is None where the test was stopped."""
    singles: List[float] = []
    for _ in range(ALONE):
        found = None if stopped() else await _lot(send, 1, stopped)
        if found is None:
            return None
        took, errors = found
        if errors:
            return {"held": None, "ended": "refused", "at": 1, "error": errors[0], "failed": 1}
        singles += took
    alone = statistics.median(singles)
    held = 1
    for count in LOTS:
        for again in (True, False):
            found = None if stopped() else await _lot(send, count, stopped)
            if found is None:
                return None
            why = _why_not(alone, *found)
            if why is None:
                break
            if not again:
                return {"held": held, "at": count, **why}
            await asyncio.sleep(PAUSE_S)
        held = count
    return {"held": held, "at": held, "ended": "top"}


async def probe(provider: str, model: str, stopped: Callable[[], bool]) -> Optional[Dict[str, Any]]:
    """``climb`` for a provider and model. Never raises: what broke is the answer's ``error``."""
    try:
        return await climb(await asyncio.to_thread(sender, provider, model), stopped)
    except Exception as error:
        return {"held": None, "ended": "refused", "at": 1, "error": reason(error), "failed": 1}
