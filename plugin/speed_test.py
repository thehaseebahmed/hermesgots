"""The provider speed test: one job, given to the same model on several providers, timed and checked.

Settings › Developer › Speed test starts it (``POST speed-tests``) and reads it back; everything else
happens here, on the host, so a test keeps going with the app closed (ADR 0330).

- **The job** is ``speed_task/workspace``: ``ledger.py``'s four functions to write so that
  ``test_ledger.py`` passes. Each session gets a fresh copy of it in a folder of its own, its
  terminal and file tools pointed there, and is posted as an ordinary ``/v1/runs`` run naming the
  contestant's ``provider`` and ``model``.
- **The check** is ``speed_task/check.py``, which the agent never sees: it imports the session's
  ``ledger.py`` and runs cases the visible tests don't hold. A session passes only when every one
  of them does, so a reply that says DONE over a broken module still fails.
- **The timings** come from Hermes's ``post_api_request`` hook, one row per model call: when the
  request went, its first streamed chunk, its end, its tokens (cache reads and writes apart) and the
  provider, model and response model that actually served it. A session served by any other
  provider or model than the one asked for — a fallback — is marked and left out of the figures.
  The job's own time is the run's: created to its terminal status, tools included.
- **Order.** *One at a time* runs every session in turn, round-robin over the contestants (A1, B1,
  A2, B2 …), so no two sessions share the host or a rate limit and a slow hour lands on everyone.
  *Side by side* gives each contestant a lane of its own: its sessions still go one after another,
  but the lanes run together, which is quicker and shares the host's CPU between the tools.
- **Concurrent requests.** After the sessions, where the test asked for it, ``speed_probe.py`` finds
  how many requests each contestant's provider answers at once, one contestant after another. It goes
  last so that a rate limit it runs into slows no session.
- **The score** (``scores``) is worked out on every read from the figures, never stored.
- **Cleanup.** A session's folder and its Hermes session are deleted once it is checked; what is
  kept is its record here (timings, tokens, cost, the check's lines and the reply's start).

Tests live as one JSON file each under ``plugin-data/gots/speed-tests/`` beside the profile's store,
newest ``KEEP`` kept. One test runs per profile at a time. A test the host was restarted under is
marked interrupted the next time it is read.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import shutil
import sqlite3
import statistics
import subprocess
import sys
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Callable, Dict, Iterable, List, Optional, Tuple

from . import outbox, sessions, speed_probe
from .store import home_of

logger = logging.getLogger(__name__)

FEATURE = "speed_test"
OBJECT = "gots.speed_test"
TASK = "ledger-v1"
TASK_DIR = Path(__file__).parent / "speed_task"

MODES = ("one", "side")
DEFAULT_RUNS = 5
MAX_RUNS = 10
MAX_CONTESTANTS = 6
KEEP = 20
SESSION_TIMEOUT_S = 600
CHECK_TIMEOUT_S = 60
POLL_S = 0.5
ID_PREFIX = "speedtest-"

# What a round is scored on, by weight: each figure against the round's best, "low" or "high".
ROUND_WEIGHTS = (
    ("job_s", "low", 40),
    ("first_token_s", "low", 20),
    ("tokens_per_s", "high", 20),
    ("cache", "high", 20),
)
# The concurrent requests' share of the final score, in percent; the rounds are the rest.
CONCURRENCY_SHARE = 15

ACTIVE = ("queued", "running", "checking")
TERMINAL_RUN = ("completed", "failed", "cancelled", "interrupted")

INSTRUCTIONS = (
    "You are being timed on a small coding job. Work only in the current folder, use only the "
    "Python standard library, and don't ask questions: everything you need is in the files."
)
INPUT = (
    "ledger.py in the current folder has four functions that raise NotImplementedError. Implement "
    "them as their docstrings say, so that `python3 test_ledger.py` passes. Don't change the "
    "tests. When the tests pass, reply with the single word DONE."
)

_lock = threading.Lock()
# A running session's model calls, filled by the hook: session id -> calls.
_calls: Dict[str, List[Dict[str, Any]]] = {}
# The test each running engine works: "<store>|<id>" -> its task. Strong refs, or the loop drops it.
_engines: Dict[str, Optional["asyncio.Task[None]"]] = {}
_stopping: set = set()


class Refused(Exception):
    def __init__(self, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.status = status


# --- the hook ----------------------------------------------------------------------------------


def _num(value: Any) -> Optional[float]:
    return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else None


def _int(value: Any) -> int:
    return int(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else 0


def record(**kwargs: Any) -> None:
    """``post_api_request``: keeps a speed-test session's model call. Never raises."""
    try:
        session_id = kwargs.get("session_id")
        if not isinstance(session_id, str) or not session_id.startswith(ID_PREFIX):
            return
        usage = kwargs.get("usage") if isinstance(kwargs.get("usage"), dict) else {}
        started = _num(kwargs.get("started_at"))
        ended = _num(kwargs.get("ended_at"))
        if ended is None and started is not None:
            ended = started + (_num(kwargs.get("api_duration")) or 0)
        call = {
            "started": started,
            "first": _num(kwargs.get("first_chunk_at")),
            "ended": ended,
            "input": _int(usage.get("input_tokens")),
            "output": _int(usage.get("output_tokens")),
            "cache_read": _int(usage.get("cache_read_tokens")),
            "cache_write": _int(usage.get("cache_write_tokens")),
            "reasoning": _int(usage.get("reasoning_tokens")),
            "cache_reported": bool(usage.get("cache_reported")) or _int(usage.get("cache_read_tokens")) > 0,
            "provider": str(kwargs.get("provider") or ""),
            "model": str(kwargs.get("model") or ""),
            "response_model": str(kwargs.get("response_model") or ""),
            "base_url": str(kwargs.get("base_url") or ""),
        }
        with _lock:
            held = _calls.get(session_id)
            if held is not None:
                held.append(call)
    except Exception:
        logger.debug("gots: couldn't keep a speed-test call", exc_info=True)


# --- figures -----------------------------------------------------------------------------------


def _session_figures(calls: List[Dict[str, Any]]) -> Dict[str, Optional[float]]:
    """One session's own numbers, from its calls: each is None where no call could say it."""
    firsts = [
        c["first"] - c["started"]
        for c in calls
        if c.get("first") is not None and c.get("started") is not None and c["first"] >= c["started"]
    ]
    out = sum(c["output"] for c in calls)
    # Generation time runs from the first chunk to the end; a call that streamed nothing counts
    # from its start, so a provider that doesn't stream is still measured, if more slowly.
    spent = 0.0
    for c in calls:
        if c.get("ended") is None:
            continue
        begin = c.get("first") if c.get("first") is not None else c.get("started")
        if begin is not None and c["ended"] > begin:
            spent += c["ended"] - begin
    prompt = sum(c["input"] + c["cache_read"] + c["cache_write"] for c in calls)
    read = sum(c["cache_read"] for c in calls)
    reported = any(c.get("cache_reported") for c in calls)
    return {
        "first_token_s": statistics.median(firsts) if firsts else None,
        "tokens_per_s": out / spent if out and spent > 0 else None,
        "cache": read / prompt if reported and prompt else None,
    }


def _spread(values: Iterable[Optional[float]]) -> Optional[Dict[str, float]]:
    known = [v for v in values if v is not None]
    if not known:
        return None
    return {"median": statistics.median(known), "min": min(known), "max": max(known), "n": len(known)}


def _same_provider(asked: str, served: str) -> bool:
    """Whether a call's provider is the one asked for. Hermes names every endpoint of the profile's
    own ``providers:`` as ``custom`` on the call, whatever its key, so ``custom`` matches any
    provider that isn't one of Hermes's built-ins by that name; the endpoint itself is checked by
    ``fell_back``'s address rule."""
    if not served or served == asked:
        return True
    if served == "custom":
        return asked.startswith("custom") or not _builtin(asked)
    return False


def _builtin(slug: str) -> bool:
    try:
        from hermes_cli.auth import resolve_provider

        return (resolve_provider(slug) or "").strip().lower() == slug.strip().lower()
    except Exception:
        return False


def fell_back(contestant: Dict[str, Any], calls: List[Dict[str, Any]]) -> bool:
    """Whether any call ran on another provider, model or endpoint than the session's first call
    and the contestant asked for: a fallback mid-session moves the address even where the provider
    is named ``custom`` throughout."""
    addresses = {c.get("base_url") for c in calls if c.get("base_url")}
    return len(addresses) > 1 or any(
        not _same_provider(contestant["provider"], c.get("provider") or "")
        or (c.get("model") and c["model"] != contestant["model"])
        for c in calls
    )


def summary(contestant: Dict[str, Any]) -> Dict[str, Any]:
    """What a contestant's finished sessions add up to: each figure the median of its sessions' own,
    with the lowest and highest beside it. Speed counts every session that ran on the contestant's
    own provider; the job's time counts only the ones that passed, since a failure can be quick."""
    runs = contestant.get("sessions") or []
    done = [s for s in runs if s.get("state") not in ACTIVE]
    ran = [s for s in done if s.get("state") in ("passed", "failed") and not s.get("fell_back")]
    figures = [_session_figures(s.get("calls") or []) for s in ran]
    passed = [s for s in ran if s.get("state") == "passed"]
    served = sorted(
        {
            c["response_model"]
            for s in ran
            for c in s.get("calls") or []
            if c.get("response_model") and c["response_model"] != contestant["model"]
        }
    )
    costs = [s["cost_usd"] for s in ran if _num(s.get("cost_usd")) is not None]
    return {
        "done": len(done),
        "passed": len(passed),
        "counted": len(ran),
        "fell_back": sum(1 for s in done if s.get("fell_back")),
        "job_s": _spread(
            s["ended_at"] - s["started_at"]
            for s in passed
            if _num(s.get("ended_at")) is not None and _num(s.get("started_at")) is not None
        ),
        "first_token_s": _spread(f["first_token_s"] for f in figures),
        "tokens_per_s": _spread(f["tokens_per_s"] for f in figures),
        "cache": _spread(f["cache"] for f in figures),
        "calls": _spread(float(len(s.get("calls") or [])) for s in ran),
        "tokens": sum(c["input"] + c["cache_read"] + c["cache_write"] + c["output"] for s in ran for c in s.get("calls") or []),
        "cost_usd": sum(costs) if costs else None,
        "served_as": served,
    }


# --- the score ---------------------------------------------------------------------------------


def _scored_figures(session: Dict[str, Any]) -> Optional[Dict[str, Optional[float]]]:
    """What a session is scored on, or None where it scores nothing: it failed, broke or fell back."""
    if session.get("state") != "passed" or session.get("fell_back"):
        return None
    began, ended = _num(session.get("started_at")), _num(session.get("ended_at"))
    took = ended - began if began is not None and ended is not None and ended > began else None
    return {"job_s": took, **_session_figures(session.get("calls") or [])}


def scores(test: Dict[str, Any]) -> Dict[str, Any]:
    """The test's scores, 0 to 100. A **round** is the nth session of every contestant, scored once
    all of them have ended: each figure is a share of the round's best (the best is 100), weighted by
    ``ROUND_WEIGHTS``; a session that didn't pass on its own provider scores 0. The **final** score is
    the mean of a contestant's rounds, with ``CONCURRENCY_SHARE`` percent of it its concurrent
    requests against the most any held.

    Everyone is scored on the same figures: one that some contestant with a pass has no value for (a
    provider that doesn't report its cache) is left out for all, and ``weights`` names what is left.
    There is nothing to score a lone contestant against, so it gets none."""
    contestants = test["contestants"]
    count = len(contestants)
    rows = [[_scored_figures(s) for s in c["sessions"]] for c in contestants]
    passing = [i for i in range(count) if any(rows[i])]
    figures = [
        (key, better, weight)
        for key, better, weight in ROUND_WEIGHTS
        if passing
        and all(any(f and f[key] is not None for f in rows[i]) for i in passing)
        and any(f and f[key] for i in passing for f in rows[i])
    ]
    exact: List[List[float]] = [[] for _ in contestants]
    rounds = []
    for n in range(test["runs"]):
        states = [c["sessions"][n]["state"] for c in contestants]
        if count < 2 or any(state in ACTIVE or state == "stopped" for state in states):
            rounds.append({"n": n + 1, "scores": [None] * count, "best": []})
            continue
        got = _round([rows[i][n] for i in range(count)], figures)
        for i, value in enumerate(got):
            exact[i].append(value)
        shown = [round(value) for value in got]
        top = max(shown)
        rounds.append({"n": n + 1, "scores": shown, "best": [i for i, v in enumerate(shown) if v == top and top > 0]})

    held = [(c.get("concurrency") or {}).get("held") for c in contestants]
    most = max((held[i] or 0 for i in passing), default=0)
    counted = count > 1 and most > 0 and all(held[i] for i in passing)
    part = CONCURRENCY_SHARE / 100 if counted else 0.0
    final: List[Optional[int]] = []
    for i, values in enumerate(exact):
        if not values:
            final.append(None)
        elif i not in passing:
            final.append(0)
        else:
            final.append(round(statistics.fmean(values) * (1 - part) + 100 * part * (held[i] or 0) / (most or 1)))
    whole = sum(weight for _key, _better, weight in figures) or 1
    weights = {key: round(100 * (1 - part) * weight / whole) for key, _better, weight in figures}
    if counted:
        weights["concurrency"] = CONCURRENCY_SHARE
    return {
        "rounds": rounds,
        "final": final,
        "won": [sum(1 for r in rounds if i in r["best"]) for i in range(count)],
        "weights": weights if count > 1 else {},
    }


def _round(row: List[Optional[Dict[str, Optional[float]]]], figures: List[Tuple[str, str, int]]) -> List[float]:
    """One round's scores, unrounded, in the contestants' order."""
    got = [0.0] * len(row)
    weighed = [0] * len(row)
    for key, better, weight in figures:
        values = [f[key] if f else None for f in row]
        known = [v for v in values if v is not None]
        best = (min if better == "low" else max)(known, default=0)
        if best <= 0:
            continue
        for i, value in enumerate(values):
            if value is not None:
                got[i] += weight * (best / value if better == "low" else value / best)
                weighed[i] += weight
    return [100 * g / w if w else 0.0 for g, w in zip(got, weighed)]


# --- the store ---------------------------------------------------------------------------------


def _dir(path: Path) -> Path:
    return path.parent / "speed-tests"


def _work(path: Path) -> Path:
    return path.parent / "speed-work"


def _file(path: Path, test_id: str) -> Path:
    if not test_id or not all(ch.isalnum() or ch == "-" for ch in test_id):
        raise Refused("No such test.", 404)
    return _dir(path) / f"{test_id}.json"


def _key(path: Path, test_id: str) -> str:
    return f"{path}|{test_id}"


def _read(path: Path, test_id: str) -> Dict[str, Any]:
    try:
        return json.loads(_file(path, test_id).read_text())
    except (FileNotFoundError, ValueError):
        raise Refused("No such test.", 404) from None


def _write(path: Path, test: Dict[str, Any]) -> None:
    target = _file(path, test["id"])
    target.parent.mkdir(parents=True, exist_ok=True)
    temp = target.with_suffix(".tmp")
    temp.write_text(json.dumps(test))
    os.replace(temp, target)


def _change(path: Path, test_id: str, change: Callable[[Dict[str, Any]], None]) -> Dict[str, Any]:
    with _lock:
        test = _read(path, test_id)
        change(test)
        _write(path, test)
        return test


def _settle(path: Path, test: Dict[str, Any]) -> Dict[str, Any]:
    """A test marked running that no engine works was left by a restart: it ends as interrupted."""
    if test.get("state") != "running":
        return test
    with _lock:
        if _key(path, test["id"]) in _engines:
            return test

    def interrupt(held: Dict[str, Any]) -> None:
        held["state"] = "interrupted"
        held["probing"] = None
        held["finished_at"] = held.get("finished_at") or time.time()
        for contestant in held["contestants"]:
            for one in contestant["sessions"]:
                if one["state"] in ACTIVE:
                    one["state"] = "error" if one["state"] != "queued" else "stopped"
                    if one["state"] == "error":
                        one["error"] = "The host restarted during this session."

    test = _change(path, test["id"], interrupt)
    shutil.rmtree(_work(path) / test["id"], ignore_errors=True)
    return test


def view(path: Path, test: Dict[str, Any], whole: bool = True) -> Dict[str, Any]:
    """A test as the app reads it: every contestant's summary, and with ``whole`` its sessions."""
    contestants = []
    for contestant in test["contestants"]:
        shown = {
            "provider": contestant["provider"],
            "model": contestant["model"],
            "summary": summary(contestant),
            "concurrency": contestant.get("concurrency"),
        }
        if whole:
            shown["sessions"] = [
                {k: v for k, v in one.items() if k != "calls"}
                | {"figures": _session_figures(one.get("calls") or []), "calls": len(one.get("calls") or [])}
                for one in contestant["sessions"]
            ]
        contestants.append(shown)
    total = sum(len(c["sessions"]) for c in test["contestants"])
    done = sum(1 for c in test["contestants"] for s in c["sessions"] if s["state"] not in ACTIVE)
    return {
        "id": test["id"],
        "task": test["task"],
        "mode": test["mode"],
        "runs": test["runs"],
        "state": test["state"],
        "created_at": test["created_at"],
        "finished_at": test.get("finished_at"),
        "probe": bool(test.get("probe")),
        "probing": test.get("probing"),
        "done": done,
        "total": total,
        "scores": scores(test),
        "contestants": contestants,
    }


def tests(path: Path) -> List[Dict[str, Any]]:
    """Every test this profile keeps, newest first, without their sessions."""
    found = []
    for file in sorted(_dir(path).glob("*.json")):
        try:
            found.append(json.loads(file.read_text()))
        except ValueError:
            continue
    found.sort(key=lambda t: t.get("created_at") or 0, reverse=True)
    return [view(path, _settle(path, t), whole=False) for t in found]


def test(path: Path, test_id: str) -> Dict[str, Any]:
    return view(path, _settle(path, _read(path, test_id)))


def _choice(raw: Any) -> Tuple[str, str]:
    if not isinstance(raw, dict):
        raise Refused("Each contestant is a provider and a model.")
    provider, model = raw.get("provider"), raw.get("model")
    if not (isinstance(provider, str) and provider.strip() and isinstance(model, str) and model.strip()):
        raise Refused("Each contestant is a provider and a model.")
    return provider.strip(), model.strip()


def create(path: Path, body: Any) -> Dict[str, Any]:
    """Writes a new test, every session queued, and answers it. Refuses a second running test."""
    if not isinstance(body, dict):
        raise Refused("Body must be a JSON object.")
    raw = body.get("contestants")
    if not isinstance(raw, list) or not raw:
        raise Refused("Pick at least one provider.")
    picked = [_choice(one) for one in raw]
    if len(set(picked)) != len(picked):
        raise Refused("A provider and model is picked twice.")
    if len(picked) > MAX_CONTESTANTS:
        raise Refused(f"Pick at most {MAX_CONTESTANTS}.")
    runs = body.get("runs", DEFAULT_RUNS)
    if not isinstance(runs, int) or isinstance(runs, bool) or not 1 <= runs <= MAX_RUNS:
        raise Refused(f"Sessions must be a whole number from 1 to {MAX_RUNS}.")
    mode = body.get("mode", "one")
    if mode not in MODES:
        raise Refused("Order must be one or side.")
    probe = body.get("probe", True)
    if not isinstance(probe, bool):
        raise Refused("Concurrent requests must be on or off.")
    if any(t["state"] == "running" for t in tests(path)):
        raise Refused("A test is already running.", 409)
    now = time.time()
    held = {
        "id": f"{time.strftime('%Y%m%d-%H%M%S', time.gmtime(now))}-{uuid.uuid4().hex[:6]}",
        "task": TASK,
        "mode": mode,
        "runs": runs,
        "probe": probe,
        "state": "running",
        "created_at": now,
        "finished_at": None,
        "contestants": [
            {
                "provider": provider,
                "model": model,
                "sessions": [{"n": n + 1, "state": "queued"} for n in range(runs)],
            }
            for provider, model in picked
        ],
    }
    with _lock:
        _write(path, held)
        # Held until spawn hands it its engine, so a read in between doesn't call it interrupted.
        _engines[_key(path, held["id"])] = None
    _trim(path)
    return held


def _trim(path: Path) -> None:
    files = sorted(_dir(path).glob("*.json"))
    for file in files[: max(0, len(files) - KEEP)]:
        file.unlink(missing_ok=True)


def remove(path: Path, test_id: str) -> None:
    held = test(path, test_id)
    if held["state"] == "running":
        raise Refused("Stop the test first.", 409)
    _file(path, test_id).unlink(missing_ok=True)
    shutil.rmtree(_work(path) / test_id, ignore_errors=True)


def stop(path: Path, test_id: str) -> Dict[str, Any]:
    held = test(path, test_id)
    if held["state"] == "running":
        with _lock:
            _stopping.add(_key(path, test_id))
    return held


# --- the engine --------------------------------------------------------------------------------


def order(test: Dict[str, Any]) -> List[List[Tuple[int, int]]]:
    """The lanes a test's sessions run in, each a list of (contestant, session) indexes run in turn:
    one round-robin lane for one at a time, one lane per contestant side by side."""
    count = len(test["contestants"])
    if test["mode"] == "side":
        return [[(c, n) for n in range(test["runs"])] for c in range(count)]
    return [[(c, n) for n in range(test["runs"]) for c in range(count)]]


def spawn(adapter: Any, path: Path, test_id: str, profile: Optional[str], authorization: Optional[str]) -> None:
    """Starts the test's engine on the running loop; the request that asked has its answer already."""
    key = _key(path, test_id)
    task = asyncio.ensure_future(_run(adapter, path, test_id, profile, authorization))
    with _lock:
        _engines[key] = task

    def done(_task: Any) -> None:
        with _lock:
            _engines.pop(key, None)
            _stopping.discard(key)

    task.add_done_callback(done)


def _stopped(path: Path, test_id: str) -> bool:
    with _lock:
        return _key(path, test_id) in _stopping


async def _run(adapter: Any, path: Path, test_id: str, profile: Optional[str], authorization: Optional[str]) -> None:
    try:
        held = await asyncio.to_thread(_read, path, test_id)

        async def lane(slots: List[Tuple[int, int]]) -> None:
            for c, n in slots:
                if _stopped(path, test_id):
                    return
                await _session(adapter, path, test_id, held["contestants"][c], c, n, profile, authorization)

        await asyncio.gather(*(lane(slots) for slots in order(held)))
        if held.get("probe"):
            await _probe_all(path, test_id, held)
    except Exception:
        logger.exception("gots: the speed test %s broke", test_id)
    finally:
        stopped = _stopped(path, test_id)

        def end(test: Dict[str, Any]) -> None:
            test["state"] = "stopped" if stopped else "finished"
            test["finished_at"] = time.time()
            test["probing"] = None
            for contestant in test["contestants"]:
                for one in contestant["sessions"]:
                    if one["state"] in ACTIVE:
                        one["state"] = "stopped"

        try:
            await asyncio.to_thread(_change, path, test_id, end)
        except Refused:
            pass
        shutil.rmtree(_work(path) / test_id, ignore_errors=True)


async def _probe_all(path: Path, test_id: str, held: Dict[str, Any]) -> None:
    """Each contestant's concurrent requests, in turn: two may share an account and its limit."""
    for c, contestant in enumerate(held["contestants"]):
        if _stopped(path, test_id):
            return

        def begin(test: Dict[str, Any], c: int = c) -> None:
            test["probing"] = c

        await asyncio.to_thread(_change, path, test_id, begin)
        found = await speed_probe.probe(
            contestant["provider"], contestant["model"], lambda: _stopped(path, test_id)
        )

        def keep(test: Dict[str, Any], c: int = c, found: Optional[Dict[str, Any]] = found) -> None:
            test["contestants"][c]["concurrency"] = found

        await asyncio.to_thread(_change, path, test_id, keep)


def _status(adapter: Any, run_id: str) -> Optional[Dict[str, Any]]:
    statuses = getattr(adapter, "_run_statuses", None)
    if not isinstance(statuses, dict):
        return None
    status = statuses.get(run_id)
    return status if isinstance(status, dict) else None


async def _wait(adapter: Any, path: Path, test_id: str, run_id: str, began: float) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    """Follows a run in process until it ends: its last status, or why it was cut short."""
    while True:
        status = _status(adapter, run_id)
        state = status.get("status") if status else None
        if state in TERMINAL_RUN:
            return status, None
        why = None
        if _stopped(path, test_id):
            why = "stopped"
        elif state == "waiting_for_approval":
            why = "It asked for an approval."
        elif time.monotonic() - began > SESSION_TIMEOUT_S:
            why = f"It took longer than {SESSION_TIMEOUT_S // 60} minutes."
        if why:
            return status, why
        await asyncio.sleep(POLL_S)


async def _stop_run(adapter: Any, profile: Optional[str], run_id: str, authorization: Optional[str]) -> None:
    try:
        await outbox.post(adapter, profile, f"/v1/runs/{run_id}/stop", {}, authorization=authorization)
    except Exception:
        logger.debug("gots: couldn't stop speed-test run %s", run_id, exc_info=True)


def check(workspace: Path) -> Tuple[bool, str]:
    """Runs the hidden check over a session's folder: whether it passed, and its last lines."""
    try:
        done = subprocess.run(
            [sys.executable, "-I", str(TASK_DIR / "check.py"), str(workspace)],
            capture_output=True,
            text=True,
            timeout=CHECK_TIMEOUT_S,
            cwd=str(workspace),
        )
    except subprocess.TimeoutExpired:
        return False, f"The check ran past {CHECK_TIMEOUT_S} s."
    lines = (done.stdout or done.stderr or "").strip().splitlines()
    return done.returncode == 0, "\n".join(lines[-12:])[:1500]


def _cost(home: Path, session_id: str) -> Optional[float]:
    state = home / "state.db"
    if not state.exists():
        return None
    try:
        with sqlite3.connect(f"{state.as_uri()}?mode=ro", uri=True, timeout=2) as conn:
            columns = {row[1] for row in conn.execute("PRAGMA table_info(sessions)")}
            picked = [c for c in ("actual_cost_usd", "estimated_cost_usd") if c in columns]
            if not picked:
                return None
            # A model Hermes has no price for is costed 0 with the status ``unknown``: no figure.
            status = "cost_status" if "cost_status" in columns else "NULL"
            row = conn.execute(
                f"SELECT {status}, {', '.join(picked)} FROM sessions WHERE id = ?", (session_id,)
            ).fetchone()
            if row and row[0] == "unknown":
                return None
            row = row[1:] if row else row
    except Exception:
        logger.debug("gots: couldn't read a speed-test session's cost", exc_info=True)
        return None
    for value in row or ():
        if _num(value) is not None:
            return float(value)
    return None


async def _forget_session(adapter: Any, profile: Optional[str], session_id: str, authorization: Optional[str]) -> None:
    """Deletes the session through Hermes's own ``DELETE /api/sessions/{id}``, best effort: the
    route scopes the profile, refuses a session mid-turn and drops its routing, so a test leaves no
    chats behind without this module knowing how Hermes keeps them."""
    import aiohttp

    if not authorization:
        return
    try:
        timeout = aiohttp.ClientTimeout(total=outbox.POST_TIMEOUT_SECONDS)
        async with aiohttp.ClientSession(timeout=timeout) as client:
            url = f"{outbox.loopback(adapter, profile)}/api/sessions/{session_id}"
            async with client.delete(url, headers={"Authorization": authorization}) as resp:
                if resp.status >= 300:
                    logger.debug("gots: Hermes kept speed-test session %s (%s)", session_id, resp.status)
    except Exception:
        logger.debug("gots: couldn't delete speed-test session %s", session_id, exc_info=True)


async def _session(
    adapter: Any,
    path: Path,
    test_id: str,
    contestant: Dict[str, Any],
    c: int,
    n: int,
    profile: Optional[str],
    authorization: Optional[str],
) -> None:
    session_id = f"{ID_PREFIX}{uuid.uuid4().hex[:16]}"
    workspace = _work(path) / test_id / f"{c + 1}-{n + 1}"

    def mark(**fields: Any) -> Callable[[Dict[str, Any]], None]:
        def change(test: Dict[str, Any]) -> None:
            test["contestants"][c]["sessions"][n].update(fields)

        return change

    shutil.rmtree(workspace, ignore_errors=True)
    await asyncio.to_thread(shutil.copytree, TASK_DIR / "workspace", workspace)
    with _lock:
        _calls[session_id] = []
    sessions.apply_cwd(session_id, str(workspace))
    await asyncio.to_thread(_change, path, test_id, mark(state="running", session_id=session_id, sent_at=time.time()))
    body = {
        "session_id": session_id,
        "instructions": INSTRUCTIONS,
        "input": [{"role": "user", "content": INPUT}],
        "model": contestant["model"],
        "provider": contestant["provider"],
    }
    result: Dict[str, Any] = {}
    try:
        try:
            started = await outbox.post(adapter, profile, "/v1/runs", body, authorization=authorization)
        except outbox.StartError as error:
            result = {"state": "error", "error": f"Couldn't start: {error}"}
            return
        run_id = started.get("run_id")
        if not (isinstance(run_id, str) and run_id):
            result = {"state": "error", "error": "Hermes didn't start the session."}
            return
        status, why = await _wait(adapter, path, test_id, run_id, time.monotonic())
        status = status or {}
        times = {
            "run_id": run_id,
            "started_at": _num(status.get("created_at")),
            "ended_at": _num(status.get("updated_at")),
            "reply": str(status.get("output") or "")[:600],
        }
        if why:
            await _stop_run(adapter, profile, run_id, authorization)
            result = {**times, "state": "stopped" if why == "stopped" else "error"}
            if why != "stopped":
                result["error"] = why
            return
        if status.get("status") != "completed":
            result = {**times, "state": "error", "error": str(status.get("error") or f"The run {status.get('status')}.")[:600]}
            return
        await asyncio.to_thread(_change, path, test_id, mark(state="checking"))
        passed, lines = await asyncio.to_thread(check, workspace)
        result = {**times, "state": "passed" if passed else "failed", "check": lines}
    finally:
        with _lock:
            calls = _calls.pop(session_id, [])
        sessions._clear_cwd(session_id)
        result["calls"] = calls
        result["fell_back"] = fell_back(contestant, calls)
        result["cost_usd"] = await asyncio.to_thread(_cost, home_of(path), session_id)
        try:
            await asyncio.to_thread(_change, path, test_id, mark(**result))
        except Refused:
            pass
        await asyncio.to_thread(shutil.rmtree, workspace, True)
        await _forget_session(adapter, profile, session_id, authorization)
