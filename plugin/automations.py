"""Automations: steps that run on this host, one after another, started by hand or on a timer.

They belong to the host rather than to a bot, so they live in the main profile's store and only that
profile's key opens them; each step still runs as the bot that owns its tool (``automation_calls``).

Turning one on is the permission. It lets this plugin call the MCP servers its steps name, in the bots
that own them, and an edit that names anything new turns it off again. What was allowed here is noted in
``automation_grants``, so turning the last automation off that needs a server takes back exactly that and
leaves whatever the user allowed by hand.
"""

from __future__ import annotations

import asyncio
import json
import logging
import threading
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any, Callable, Collection, Dict, List, Mapping, Optional, Set, Tuple

from . import automation_ask, automation_calls, automation_code, store
from .automation_calls import StepFailed
from .profile_scope import scoped

logger = logging.getLogger(__name__)

FEATURE = "automations"
OBJECT = "gots.automation"

HAND, CLOCK = "hand", "clock"
TOOL, ASK, CODE, IF, EACH, REPEAT = "tool", "ask", "code", "if", "each", "repeat"
KINDS = (TOOL, ASK, CODE, IF, EACH, REPEAT)
# The way out a loop's body begins at. The body goes back by a way out to the loop itself.
BODY = {EACH: "each", REPEAT: "again"}
LONE = ("empty", "not_empty")
OPS = ("is", "is_not", "contains", "more", "less", *LONE)
SOURCES = ("mcp", "builtin")
INPUTS = ("value", "step", "item")
MAX_NAME = 200
MAX_STEPS = 100
MAX_BODY = 500_000
MAX_RESULT = 200_000
KEEP_RUNS = 50
# How much of a long result a run is read with. The app reads an open run every second or two.
PREVIEW = 1_000
# The refusal of a write made from a copy that is no longer the host's.
CHANGED = "changed"
MAX_ITEMS = 100
MAX_TIMES = 50
# Loops hold loops, so their own bounds multiply.
MAX_STEP_RUNS = 2_000
TICK_S = 15
# A timer this late was missed while the host was away: a step that writes shouldn't run at a time nobody chose.
MISSED_MS = 5 * 60_000

Bots = Mapping[str, Path]
Need = Tuple[str, str, str]

_permissions = threading.Lock()


# Which automation each run at work belongs to, by run. A stopped run stays here until its last step ends.
_at_work: Dict[str, Tuple[str, str]] = {}


class Refused(Exception):
    def __init__(self, message: str, status: int = 400, code: Optional[str] = None) -> None:
        super().__init__(message)
        self.status = status
        self.code = code


# --- what an automation is ---------------------------------------------------------------------


def _checked(body: Any) -> Dict[str, Any]:
    """The automation a body describes. Unfinished steps are kept; a shape nothing can draw is not."""
    if not isinstance(body, dict):
        raise Refused("An automation must be an object.")
    name = body.get("name")
    if not isinstance(name, str) or not name.strip() or len(name.strip()) > MAX_NAME:
        raise Refused(f"Name the automation in {MAX_NAME} characters or fewer.")
    steps = body.get("steps")
    if not isinstance(steps, list) or len(steps) > MAX_STEPS:
        raise Refused(f"An automation holds up to {MAX_STEPS} steps.")
    ids = [step.get("id") if isinstance(step, dict) else None for step in steps]
    if not all(isinstance(one, str) and one for one in ids) or len(set(ids)) != len(ids):
        raise Refused("Every step needs an id of its own.")
    first = body.get("first") or ""
    if first and first not in ids:
        raise Refused("The first step isn't one of its steps.")
    checked = {
        "name": name.strip(),
        "when": _when(body.get("when")),
        "first": first,
        "steps": [_step(step, ids) for step in steps],
    }
    if _circles(checked["steps"], first):
        raise Refused("Only a For each or a Repeat can be gone back to.")
    if len(json.dumps(checked)) > MAX_BODY:
        raise Refused("This automation is too big to keep.")
    return checked


def _when(when: Any) -> Dict[str, Any]:
    if isinstance(when, dict) and when.get("kind") == HAND:
        return {"kind": HAND}
    if isinstance(when, dict) and when.get("kind") == CLOCK and isinstance(when.get("schedule"), str):
        schedule = when["schedule"].strip()
        try:
            _next({"kind": CLOCK, "schedule": schedule})
        except ValueError as error:
            raise Refused(str(error)) from error
        except ImportError as error:
            raise Refused("This host can't run a timer.", 501) from error
        return {"kind": CLOCK, "schedule": schedule}
    raise Refused("Say what starts it.")


def _next(when: Dict[str, Any], fired: bool = False) -> Optional[int]:
    """When a timer goes off next, by the main profile's own clock, or None for one that never does again.

    ``fired`` is a timer that just went off: "in 30m" is read from now every time, so one set for once
    would otherwise start over.
    """
    if when["kind"] != CLOCK:
        return None
    from cron.jobs import compute_next_run, parse_schedule

    schedule = parse_schedule(when["schedule"])
    if fired and schedule.get("kind") == "once":
        return None
    at = compute_next_run(schedule)
    return int(datetime.fromisoformat(at).timestamp() * 1000) if at else None


def _step(step: Dict[str, Any], ids: List[Any]) -> Dict[str, Any]:
    if step.get("kind") not in KINDS:
        raise Refused("This host doesn't know one of the steps. Update Gots on it.")
    if not all(_is_text(step.get(key)) for key in ("title", "bot", "server", "tool")):
        raise Refused("A step's title, bot, server and tool must be text.")
    required = step.get("required") or []
    if not isinstance(required, list) or not all(isinstance(name, str) for name in required):
        raise Refused("A step's required inputs must be a list of names.")
    paths = step.get("paths")
    if not isinstance(paths, list) or not all(_is_path(path) for path in paths):
        raise Refused("A step needs its ways out.")
    step = {**step, "paths": [{**path, "to": path.get("to")} for path in paths]}
    if any(path.get("to") is not None and path.get("to") not in ids for path in paths):
        raise Refused("A step leads to one that isn't there.")
    inputs = step.get("inputs", {})
    if not isinstance(inputs, dict) or not all(_is_input(one) for one in inputs.values()):
        raise Refused("A step's input is a value, or what an earlier step returned.")
    if step["kind"] in (IF, REPEAT) and step.get("test") is not None and not _is_test(step["test"]):
        raise Refused("A test compares two values.")
    if step["kind"] == EACH and step.get("list") is not None and not _is_input(step["list"]):
        raise Refused("A For each goes through a value, or what an earlier step returned.")
    if step["kind"] == REPEAT and not (type(step.get("times")) is int and 1 <= step["times"] <= MAX_TIMES):
        raise Refused(f"A Repeat goes round 1 to {MAX_TIMES} times.")
    if step["kind"] == ASK and not isinstance(step.get("words", ""), str):
        raise Refused("What a bot is asked must be text.")
    if step["kind"] == CODE and not isinstance(step.get("code", ""), str):
        raise Refused("A step's code must be text.")
    if step["kind"] == TOOL and step.get("source") not in SOURCES:
        raise Refused("A tool is an MCP server's or a built-in one.")
    return {**step, "inputs": step.get("inputs", {})}


def _circles(steps: List[Dict[str, Any]], first: str) -> bool:
    """Whether a run could go round without a loop counting it.

    A way back to a loop is counted when the step it leaves can only be reached through that loop's own
    body. One that can be reached past the loop as well would start it over, for good.
    """
    kinds = {step["id"]: step["kind"] for step in steps}
    leads = {step["id"]: {path["id"]: path["to"] for path in step["paths"] if path["to"] is not None} for step in steps}

    def reached(shut: Optional[str] = None) -> Set[str]:
        """The steps a run could get to, with the body of the loop ``shut`` closed."""
        seen: Set[str] = set()
        ahead = [first] if first else []
        while ahead:
            at = ahead.pop()
            if at not in seen:
                seen.add(at)
                ahead.extend(to for way, to in leads[at].items() if at != shut or way != BODY[kinds[at]])
        return seen

    reachable = reached()
    left = {at: set(leads[at].values()) for at in reachable}
    for loop in reachable:
        if kinds[loop] in BODY:
            for inside in reachable - reached(shut=loop):
                left[inside].discard(loop)
    while free := [at for at, ahead in left.items() if not any(one in left for one in ahead)]:
        for at in free:
            del left[at]
    return bool(left)


def _way(step: Dict[str, Any], way: str) -> Optional[str]:
    return next((path["to"] for path in step["paths"] if path["id"] == way), None)


def _is_text(one: Any) -> bool:
    return one is None or isinstance(one, str)


def _is_path(path: Any) -> bool:
    return isinstance(path, dict) and isinstance(path.get("id"), str) and bool(path["id"])


def _is_input(one: Any) -> bool:
    return (
        isinstance(one, dict)
        and one.get("from") in INPUTS
        and _is_text(one.get("field"))
        and _is_text(one.get("step"))
    )


def _is_test(test: Any) -> bool:
    return (
        isinstance(test, dict)
        and test.get("op") in OPS
        and all(test.get(side) is None or _is_input(test[side]) for side in ("left", "right"))
    )


def _needs(body: Dict[str, Any], bots: Bots) -> Dict[str, str]:
    """What each unfinished step still wants, by its id."""
    wants: Dict[str, str] = {}
    ids = {step["id"] for step in body["steps"]}
    for step in body["steps"]:
        want = _own_need(step, bots, ids)
        if want is None and (missing := _missing(step, ids)):
            want = f"Needs {', '.join(missing)}"
        if want is not None:
            wants[step["id"]] = want
    return wants


def _own_need(step: Dict[str, Any], bots: Bots, ids: Set[str]) -> Optional[str]:
    if step["kind"] in BODY and _way(step, BODY[step["kind"]]) in (None, step["id"]):
        inside = "Add a step inside it"
    else:
        inside = None
    if step["kind"] == EACH:
        return inside if step.get("list") and _known(step["list"], ids) else "Pick a list"
    if step["kind"] in (IF, REPEAT):
        test = step.get("test") or {}
        sides = ("left",) if test.get("op") in LONE else ("left", "right")
        known = all(test.get(side) and _known(test[side], ids) for side in sides)
        return inside if known else "Say what to check"
    if step["kind"] == CODE:
        if automation_code.engine() is None:
            return "This host can't run code"
        return None if step.get("code", "").strip() else "Write the code"
    if step.get("bot") not in bots:
        return "Pick a bot"
    if step["kind"] == ASK:
        return None if step.get("words", "").strip() else "Say what to ask"
    if not step.get("tool") or (step["source"] == "mcp" and not step.get("server")):
        return "Pick a tool"
    return None


def _missing(step: Dict[str, Any], ids: Set[str]) -> List[str]:
    """The inputs a step can't start without: a required one left out, or one that names no step."""
    given = step["inputs"]
    left_out = [name for name in step.get("required") or [] if name not in given or given[name].get("value", 0) in (None, "")]
    return left_out + [name for name, one in given.items() if not _known(one, ids)]


def _known(one: Dict[str, Any], ids: Set[str]) -> bool:
    return one["from"] == "value" or one.get("step") in ids


def _reaches(body: Dict[str, Any]) -> Set[Need]:
    """Everything turning this on allows: a bot's server, one of its built-in tools, or a turn of the bot."""
    reached: Set[Need] = set()
    for step in body["steps"]:
        bot = step.get("bot") or ""
        if step["kind"] == ASK:
            reached.add((bot, ASK, ""))
        elif step["kind"] == TOOL:
            reached.add((bot, step["source"], step.get("server" if step["source"] == "mcp" else "tool") or ""))
    return reached


# --- keeping them ------------------------------------------------------------------------------


def _view(row: Any, bots: Optional[Bots] = None, last: Any = None) -> Dict[str, Any]:
    body = json.loads(row["body"])
    return {
        "id": row["id"],
        "on": bool(row["is_on"]),
        **body,
        "needs": _needs(body, bots) if bots is not None else {},
        "next_at": row["next_at"],
        "last_run": _run_row(last) if last is not None else None,
        "updated_at": row["updated_at"],
    }


def _row(conn: Any, automation_id: str) -> Any:
    row = conn.execute("SELECT * FROM automations WHERE id = ?", (automation_id,)).fetchone()
    if row is None:
        raise Refused("This automation is gone.", 404)
    return row


def _last(conn: Any, automation_id: str) -> Any:
    return conn.execute(
        "SELECT * FROM automation_runs WHERE automation_id = ? ORDER BY started_at DESC, rowid DESC LIMIT 1",
        (automation_id,),
    ).fetchone()


def every(path: Path, bots: Bots) -> List[Dict[str, Any]]:
    conn = store.open_rows(path)
    try:
        rows = conn.execute("SELECT * FROM automations ORDER BY created_at DESC, rowid DESC").fetchall()
        return [_view(row, bots, _last(conn, row["id"])) for row in rows]
    finally:
        conn.close()


def one(path: Path, bots: Bots, automation_id: str) -> Dict[str, Any]:
    conn = store.open_rows(path)
    try:
        return _view(_row(conn, automation_id), bots, _last(conn, automation_id))
    finally:
        conn.close()


def create(path: Path, body: Any, bots: Optional[Bots] = None) -> Dict[str, Any]:
    checked, automation_id, now = _checked(body), uuid.uuid4().hex, store.now_ms()
    conn = store.open_rows(path)
    try:
        conn.execute(
            "INSERT INTO automations (id, body, is_on, created_at, updated_at) VALUES (?, ?, 0, ?, ?)",
            (automation_id, json.dumps(checked), now, now),
        )
        return _view(_row(conn, automation_id), bots)
    finally:
        conn.close()


def _same_copy(held: Any, base: Optional[int]) -> None:
    """Refuses a write made from an older copy: it would undo the change it never saw, or turn on steps
    nobody was shown."""
    if base is not None and base != held["updated_at"]:
        raise Refused("It was changed somewhere else.", 409, CHANGED)


def update(path: Path, bots: Bots, automation_id: str, body: Any, base: Optional[int] = None) -> Dict[str, Any]:
    """Saves the steps, and turns it off where they reach anything it wasn't turned on for. ``base`` is
    the ``updated_at`` of the copy that was edited."""
    checked = _checked(body)
    with _permissions:
        conn = store.open_rows(path)
        try:
            held = _row(conn, automation_id)
            _same_copy(held, base)
            stays = (
                bool(held["is_on"])
                and _reaches(checked) <= _reaches(json.loads(held["body"]))
                and not _needs(checked, bots)
                and bool(checked["first"])
            )
            # A timer that stays as it was keeps the time the row has now, which one going off may have moved.
            same_time = stays and checked["when"] == json.loads(held["body"])["when"]
            conn.execute(
                "UPDATE automations SET body = ?, is_on = ?, next_at = CASE WHEN ? THEN next_at ELSE ? END,"
                " updated_at = ? WHERE id = ?",
                (
                    json.dumps(checked),
                    int(stays),
                    same_time,
                    _next(checked["when"]) if stays and not same_time else None,
                    max(store.now_ms(), held["updated_at"] + 1),
                    automation_id,
                ),
            )
            if not stays:
                _halt(conn, automation_id)
            _settle_servers(conn, bots)
            return _view(_row(conn, automation_id), bots, _last(conn, automation_id))
        finally:
            conn.close()


def set_on(path: Path, bots: Bots, automation_id: str, on: bool, base: Optional[int] = None) -> Dict[str, Any]:
    with _permissions:
        conn = store.open_rows(path)
        try:
            held = _row(conn, automation_id)
            _same_copy(held, base)
            body = json.loads(held["body"])
            if on and not body["first"]:
                raise Refused("Add a step first.", 409)
            if on and _needs(body, bots):
                raise Refused("Finish its steps first.", 409)
            conn.execute(
                "UPDATE automations SET is_on = ?, next_at = ? WHERE id = ?",
                (int(on), _next(body["when"]) if on else None, automation_id),
            )
            if not on:
                _halt(conn, automation_id)
            try:
                _settle_servers(conn, bots, {bot for bot, source, _ in _reaches(body) if source == "mcp"} if on else set())
            except Exception:
                conn.execute("UPDATE automations SET is_on = 0, next_at = NULL WHERE id = ?", (automation_id,))
                _settle_servers(conn, bots)
                raise
            return _view(_row(conn, automation_id), bots, _last(conn, automation_id))
        finally:
            conn.close()


def remove(path: Path, bots: Bots, automation_id: str) -> None:
    with _permissions:
        conn = store.open_rows(path)
        try:
            _row(conn, automation_id)
            conn.execute("BEGIN IMMEDIATE")
            conn.execute(
                "DELETE FROM automation_steps WHERE run_id IN (SELECT id FROM automation_runs WHERE automation_id = ?)",
                (automation_id,),
            )
            conn.execute("DELETE FROM automation_runs WHERE automation_id = ?", (automation_id,))
            conn.execute("DELETE FROM automations WHERE id = ?", (automation_id,))
            conn.execute("COMMIT")
            _settle_servers(conn, bots)
        finally:
            conn.close()


def _servers(conn: Any) -> Tuple[Set[Tuple[str, str]], Set[Tuple[str, str]]]:
    """The bots' servers that automations which are on need, and the ones that were allowed here."""
    needed: Set[Tuple[str, str]] = set()
    for row in conn.execute("SELECT body FROM automations WHERE is_on = 1").fetchall():
        needed |= {(bot, name) for bot, source, name in _reaches(json.loads(row["body"])) if source == "mcp"}
    return needed, {(row["bot"], row["server"]) for row in conn.execute("SELECT * FROM automation_grants").fetchall()}


def _settle_servers(conn: Any, bots: Bots, must: Collection[str] = ()) -> None:
    """Makes each bot's allow list hold every server an automation that is on needs, and drops the
    ones added here that none needs any more.

    A bot in ``must`` whose list can't be written raises. Any other keeps its grant on record, and
    ``tick`` tries again: turning one off holds even while a bot's ``config.yaml`` is broken.
    """
    needed, added = _servers(conn)
    for bot in sorted({bot for bot, _ in needed | added}):
        if bot not in bots:
            continue
        try:
            _settle_bot(
                conn, bot, bots[bot], {name for one, name in needed if one == bot}, {name for one, name in added if one == bot}
            )
        except Exception:
            if bot in must:
                raise
            logger.warning("gots: couldn't settle which MCP servers %s allows; it is tried again", bot, exc_info=True)


def _settle_bot(conn: Any, bot: str, home: Path, needed: Set[str], added: Set[str]) -> None:
    held = automation_calls.allowed_servers(home)
    dropped = added - needed
    missing = sorted(needed - set(held))
    # Noted before it is written: a grant this process lost track of would never be taken back.
    for name in missing:
        conn.execute("INSERT OR IGNORE INTO automation_grants (bot, server) VALUES (?, ?)", (bot, name))
    wanted = [name for name in held if name not in dropped] + missing
    if wanted != held:
        automation_calls.allow_servers(home, wanted)
        if dropped & set(automation_calls.allowed_servers(home)):
            raise RuntimeError("the allow list still holds a server that was taken out")
    for name in dropped:
        conn.execute("DELETE FROM automation_grants WHERE bot = ? AND server = ?", (bot, name))


# --- running one -------------------------------------------------------------------------------


def begin(path: Path, automation_id: str, set_off: str) -> str:
    """Opens a run on the steps as they stand now, and answers its id. ``work`` does it."""
    run_id, now = uuid.uuid4().hex, store.now_ms()
    conn = store.open_rows(path)
    try:
        conn.execute("BEGIN IMMEDIATE")
        try:
            row = _row(conn, automation_id)
            if not row["is_on"]:
                raise Refused("Turn it on first.", 409)
            if conn.execute(
                "SELECT 1 FROM automation_runs WHERE automation_id = ? AND state = 'running'", (automation_id,)
            ).fetchone():
                raise Refused("It is already running.", 409)
            if (str(path), automation_id) in list(_at_work.values()):
                raise Refused("The run you stopped is still finishing a step. Try again in a moment.", 409)
            conn.execute(
                "INSERT INTO automation_runs (id, automation_id, body, set_off, state, started_at)"
                " VALUES (?, ?, ?, ?, 'running', ?)",
                (run_id, automation_id, row["body"], set_off, now),
            )
            old = [
                one["id"]
                for one in conn.execute(
                    "SELECT id FROM automation_runs WHERE automation_id = ? ORDER BY started_at DESC, rowid DESC"
                    " LIMIT -1 OFFSET ?",
                    (automation_id, KEEP_RUNS),
                ).fetchall()
            ]
            for gone in old:
                conn.execute("DELETE FROM automation_steps WHERE run_id = ?", (gone,))
                conn.execute("DELETE FROM automation_runs WHERE id = ?", (gone,))
            conn.execute("COMMIT")
        except BaseException:
            conn.execute("ROLLBACK")
            raise
        return run_id
    finally:
        conn.close()


def work(path: Path, bots: Bots, run_id: str) -> None:
    """Does a run's steps until one leads nowhere, one fails or the run is stopped. Blocking."""
    conn = store.open_rows(path)
    try:
        run = conn.execute("SELECT * FROM automation_runs WHERE id = ?", (run_id,)).fetchone()
        if run is None:
            return
        # Before the first look at whether the run was stopped, so one begun since then can't miss it.
        _at_work[run_id] = (str(path), run["automation_id"])
        try:
            _Walk(path, conn, bots, run_id, json.loads(run["body"])).go()
        except StepFailed as failed:
            _end(conn, run_id, "failed", str(failed))
        except Exception:
            logger.warning("gots: an automation's run broke", exc_info=True)
            _end(conn, run_id, "failed", "Something went wrong on the host.")
        else:
            _end(conn, run_id, "done")
        # A loop is kept as running until it is through, so one the run left early is still open.
        conn.execute(
            "UPDATE automation_steps SET state = 'failed', ended_at = ? WHERE run_id = ? AND state = 'running'",
            (store.now_ms(), run_id),
        )
    finally:
        _at_work.pop(run_id, None)
        conn.close()


class _Loop:
    """A loop a run is inside: where it has got to, and what its body returned each time."""

    def __init__(self, step_id: str, seq: int, items: Optional[List[Any]] = None) -> None:
        self.step_id = step_id
        self.seq = seq
        self.items = items
        self.round = 0
        self.returned: List[Any] = []


class _Walk:
    """One run on its way through the steps, with what each returned last."""

    def __init__(self, path: Path, conn: Any, bots: Bots, run_id: str, body: Dict[str, Any]) -> None:
        self.path = path
        self.conn = conn
        self.bots = bots
        self.run_id = run_id
        self.steps = {step["id"]: step for step in body["steps"]}
        self.at: Optional[str] = body["first"]
        self.results: Dict[str, Any] = {}
        self.last: Any = None
        self.loops: List[_Loop] = []
        self.rounds: Dict[str, int] = {}

    def go(self) -> None:
        while self.at is not None and not _stopped(self.conn, self.run_id):
            step = self.steps[self.at]
            if sum(self.rounds.values()) >= MAX_STEP_RUNS:
                raise StepFailed(f"It ran {MAX_STEP_RUNS:,} steps and was stopped.")
            self.at = self._turn(step) if step["kind"] in BODY else self._do(step)
        if self.at is None:
            self._leave_loops(0)

    def _leave_loops(self, at: int) -> None:
        """Ends the loops from ``at`` inwards, which the run went out of by another way than their own."""
        for left in self.loops[at:]:
            self._close(left.seq, "done", result=left.returned)
        del self.loops[at:]

    def _turn(self, step: Dict[str, Any]) -> Optional[str]:
        """A loop, reached from outside or gone back to by its body. Answers where the run goes next."""
        loop = self._back_in(step)
        if loop is None:
            loop = _Loop(step["id"], self._open(step))
            try:
                loop.items = self._items(step) if step["kind"] == EACH else None
            except StepFailed as failed:
                self._close(loop.seq, "failed", error=str(failed))
                raise
            self.loops.append(loop)
        else:
            loop.returned.append(self.last)
            loop.round += 1
        try:
            through = self._through(step, loop)
        except StepFailed as failed:
            self._close(loop.seq, "failed", error=str(failed))
            raise
        if not through:
            return _way(step, BODY[step["kind"]])
        self.loops.pop()
        result = loop.returned if step["kind"] == EACH else self.last
        self._keep(step, result)
        return self._leave(step, loop.seq, result, "done")

    def _back_in(self, step: Dict[str, Any]) -> Optional[_Loop]:
        """The loop this step already stands for, dropping any inside it that the run jumped out of."""
        at = next((n for n, loop in enumerate(self.loops) if loop.step_id == step["id"]), None)
        if at is None:
            return None
        self._leave_loops(at + 1)
        return self.loops[at]

    def _through(self, step: Dict[str, Any], loop: _Loop) -> bool:
        if loop.items is not None:
            return loop.round >= len(loop.items)
        if loop.round == 0:
            return False
        if self._test(step["test"]):
            return True
        if loop.round >= step["times"]:
            raise StepFailed(f"It went round {step['times']} times and the test never held.")
        return False

    def _items(self, step: Dict[str, Any]) -> List[Any]:
        items = _read_json(self._value(step["list"]))
        if not isinstance(items, list):
            raise StepFailed("A For each needs a list to go through.")
        if len(items) > MAX_ITEMS:
            raise StepFailed(f"A For each goes through up to {MAX_ITEMS} items, and this list has {len(items):,}.")
        return items

    def _test(self, test: Dict[str, Any]) -> bool:
        right = self._value(test["right"]) if test["op"] not in LONE else None
        return _holds(test["op"], self._value(test["left"]), right)

    def _keep(self, step: Dict[str, Any], result: Any) -> None:
        self.results[step["id"]] = self.last = result

    def _do(self, step: Dict[str, Any]) -> Optional[str]:
        """One step, kept as it starts and as it ends. Answers the step it leads to."""
        seq = self._open(step)
        try:
            result = self._result(step, f"{self.run_id}-{seq}")
        except StepFailed as failed:
            self._close(seq, "failed", error=str(failed))
            raise
        if step["kind"] == IF:
            return self._leave(step, seq, result, "yes" if result else "no")
        self._keep(step, result)
        return self._leave(step, seq, result, "on")

    def _result(self, step: Dict[str, Any], call_id: str) -> Any:
        if step["kind"] == IF:
            return self._test(step["test"])
        if step["kind"] == CODE:
            try:
                return automation_code.run(step["code"], self._inputs(step))
            except automation_code.CodeFailed as failed:
                raise StepFailed(str(failed)) from failed
        home = self.bots.get(step["bot"])
        if home is None:
            raise StepFailed("This bot isn't on the host any more.")
        if step["kind"] == ASK:
            return automation_ask.ask(home, step["words"], self._inputs(step), self._stopped)
        return automation_calls.call(home, step, self._inputs(step), call_id)

    def _stopped(self) -> bool:
        # Asked from the server's loop's own threads, which this walk's connection doesn't belong to.
        conn = store.open_rows(self.path)
        try:
            return _stopped(conn, self.run_id)
        finally:
            conn.close()

    def _inputs(self, step: Dict[str, Any]) -> Dict[str, Any]:
        return {name: self._value(one) for name, one in step["inputs"].items()}

    def _value(self, wanted: Dict[str, Any]) -> Any:
        if wanted["from"] == "value":
            return wanted.get("value")
        source = wanted["step"]
        if wanted["from"] == "item":
            loop = next((loop for loop in self.loops if loop.step_id == source), None)
            if loop is None or loop.items is None:
                raise StepFailed(f"It uses an item of “{self._title(source)}”, and it isn't inside it.")
            return _field(loop.items[loop.round], wanted.get("field") or "")
        if source not in self.results:
            raise StepFailed(f"It uses what “{self._title(source)}” returned, and that step didn't run.")
        return _field(self.results[source], wanted.get("field") or "")

    def _title(self, step_id: str) -> str:
        return self.steps.get(step_id, {}).get("title") or step_id

    def _open(self, step: Dict[str, Any]) -> int:
        self.rounds[step["id"]] = self.rounds.get(step["id"], 0) + 1
        inside = next((loop for loop in reversed(self.loops) if loop.items is not None), None)
        item = None
        if inside is not None:
            value = inside.items[inside.round]
            item = json.dumps(_preview(value) or value, default=str)
        return self.conn.execute(
            "INSERT INTO automation_steps (run_id, step_id, round, item, state, started_at)"
            " VALUES (?, ?, ?, ?, 'running', ?)",
            (self.run_id, step["id"], self.rounds[step["id"]], item, store.now_ms()),
        ).lastrowid

    def _leave(self, step: Dict[str, Any], seq: int, result: Any, way: str) -> Optional[str]:
        self._close(seq, "done", result=result, went=way)
        return _way(step, way)

    def _close(self, seq: int, state: str, result: Any = None, error: Optional[str] = None, went: Optional[str] = None) -> None:
        kept, cut = _kept(result) if state == "done" else (None, False)
        count = len(result) if isinstance(result, list) else None
        self.conn.execute(
            "UPDATE automation_steps SET state = ?, result = ?, preview = ?, count = ?, cut = ?, error = ?, went = ?,"
            " ended_at = ? WHERE seq = ?",
            (state, kept, _preview(result), count, int(cut), error, went, store.now_ms(), seq),
        )


def _holds(op: str, left: Any, right: Any) -> bool:
    if op in LONE:
        return (left is None or left == "" or left == [] or left == {}) is (op == "empty")
    if op in ("more", "less"):
        try:
            return float(left) > float(right) if op == "more" else float(left) < float(right)
        except (TypeError, ValueError) as error:
            raise StepFailed("The test compares numbers, and one of the two isn't one.") from error
    if op == "contains":
        if isinstance(left, (list, dict)):
            return any(_same(one, right) for one in left)
        return _plain(right) in _plain(left)
    return _same(left, right) is (op == "is")


def _same(left: Any, right: Any) -> bool:
    """Equal, or written the same: a value typed into a form is text, whatever it is compared with."""
    return left == right or _plain(left) == _plain(right)


def _plain(value: Any) -> str:
    return value if isinstance(value, str) else json.dumps(value)


def _read_json(value: Any) -> Any:
    """Text that holds JSON, as what it holds: many tools answer with their object written out."""
    if not isinstance(value, str) or not value.lstrip().startswith(("{", "[")):
        return value
    try:
        return json.loads(value)
    except ValueError:
        return value


def _field(value: Any, field: str) -> Any:
    """One part of a result, by a path of names and positions: ``files.0.name``."""
    for part in field.split(".") if field else ():
        value = _read_json(value)
        if isinstance(value, dict) and part in value:
            value = value[part]
        elif isinstance(value, list) and part.isdigit() and int(part) < len(value):
            value = value[int(part)]
        else:
            raise StepFailed(f"There is no {field} in what the earlier step returned.")
    return value


def _kept(result: Any) -> Tuple[str, bool]:
    """A result as the store holds it. One past the bound is kept as the start of its text."""
    text = json.dumps(result, default=str)
    if len(text) <= MAX_RESULT:
        return text, False
    return json.dumps((result if isinstance(result, str) else text)[:MAX_RESULT]), True


def _preview(result: Any) -> Optional[str]:
    """The start of a long result as text, or None for one short enough to send whole."""
    text = result if isinstance(result, str) else json.dumps(result, default=str, ensure_ascii=False)
    return text[:PREVIEW] if len(text) > PREVIEW else None


def _stopped(conn: Any, run_id: str) -> bool:
    row = conn.execute("SELECT state FROM automation_runs WHERE id = ?", (run_id,)).fetchone()
    return row is None or row["state"] != "running"


def _end(conn: Any, run_id: str, state: str, error: Optional[str] = None) -> None:
    conn.execute(
        "UPDATE automation_runs SET state = ?, error = ?, ended_at = ? WHERE id = ? AND state = 'running'",
        (state, error, store.now_ms(), run_id),
    )


def _halt(conn: Any, automation_id: str) -> None:
    """Ends whatever run it has going: what its steps may do has just been taken away."""
    conn.execute(
        "UPDATE automation_runs SET state = 'stopped', ended_at = ? WHERE automation_id = ? AND state = 'running'",
        (store.now_ms(), automation_id),
    )


def spawn(path: Path, bots: Bots, run_id: str) -> None:
    """``work`` on a thread of its own: a tool can take minutes, and the server's pool answers routes."""
    threading.Thread(target=work, args=(path, bots, run_id), name=f"gots-{run_id}", daemon=True).start()


def tick(path: Path, bots: Bots) -> None:
    """Starts every automation whose timer is due, and takes back any server left allowed. The next time is written before the run starts, so a
    host that stops in between skips a run rather than doing it twice."""
    now = store.now_ms()
    conn = store.open_rows(path)
    try:
        due = conn.execute(
            "SELECT id, body, next_at FROM automations WHERE is_on = 1 AND next_at IS NOT NULL AND next_at <= ?", (now,)
        ).fetchall()
        for row in due:
            try:
                next_at = _next(json.loads(row["body"])["when"], fired=True)
            except Exception:
                logger.warning("gots: couldn't work out when an automation goes off next", exc_info=True)
                continue
            claimed = conn.execute(
                "UPDATE automations SET next_at = ? WHERE id = ? AND next_at = ? AND is_on = 1",
                (next_at, row["id"], row["next_at"]),
            ).rowcount
            if not claimed or now - row["next_at"] > MISSED_MS:
                continue
            try:
                run_id = begin(path, row["id"], CLOCK)
            except Refused:
                logger.info("gots: a timer passed over an automation that was still running or just turned off")
                continue
            spawn(path, bots, run_id)
        needed, added = _servers(conn)
        if added - needed:
            with _permissions:
                _settle_servers(conn, bots)
    finally:
        conn.close()


def recover(path: Path) -> None:
    """Ends the runs a restart cut short. They aren't picked up: the step at work may have done its part."""
    conn = store.open_rows(path)
    try:
        now = store.now_ms()
        conn.execute(
            "UPDATE automation_steps SET state = 'failed', ended_at = ? WHERE state = 'running'", (now,)
        )
        conn.execute(
            "UPDATE automation_runs SET state = 'failed', error = ?, ended_at = ? WHERE state = 'running'",
            ("The host restarted while it was running.", now),
        )
    finally:
        conn.close()


async def run(adapter: Any, home: Path, bots: Callable[[], Bots]) -> None:
    """The timers of the host's main profile, for as long as the server runs."""
    automation_ask.serve(adapter)
    path = store.db_path(home)
    await asyncio.to_thread(recover, path)
    while True:
        try:
            await asyncio.to_thread(scoped, home, tick, path, bots())
        except Exception:
            logger.warning("gots: couldn't look for automations that are due", exc_info=True)
        await asyncio.sleep(TICK_S)


def stop(path: Path, run_id: str) -> Dict[str, Any]:
    """No step after the one at work starts. That one can't be called back, so it is left to end."""
    conn = store.open_rows(path)
    try:
        _end(conn, run_id, "stopped")
    finally:
        conn.close()
    return read_run(path, run_id)


def _run_row(row: Any) -> Dict[str, Any]:
    return {key: row[key] for key in ("id", "automation_id", "set_off", "state", "error", "started_at", "ended_at")}


def runs(path: Path, automation_id: str) -> List[Dict[str, Any]]:
    conn = store.open_rows(path)
    try:
        _row(conn, automation_id)
        return [
            _run_row(row)
            for row in conn.execute(
                "SELECT * FROM automation_runs WHERE automation_id = ? ORDER BY started_at DESC, rowid DESC",
                (automation_id,),
            ).fetchall()
        ]
    finally:
        conn.close()


def read_run(path: Path, run_id: str) -> Dict[str, Any]:
    """A run and its steps, with the start of each long result. ``read_step`` has the whole of one."""
    conn = store.open_rows(path)
    try:
        run = conn.execute("SELECT * FROM automation_runs WHERE id = ?", (run_id,)).fetchone()
        if run is None:
            raise Refused("This run is gone.", 404)
        rows = conn.execute(
            "SELECT seq, step_id, round, item, state, CASE WHEN preview IS NULL THEN result END AS result, preview,"
            " count, cut, error, went, started_at, ended_at FROM automation_steps WHERE run_id = ? ORDER BY seq",
            (run_id,),
        ).fetchall()
        return {
            **_run_row(run),
            "automation": {"id": run["automation_id"], **json.loads(run["body"])},
            "steps": [_step_row(row, row["preview"]) for row in rows],
        }
    finally:
        conn.close()


def read_step(path: Path, run_id: str, seq: str) -> Dict[str, Any]:
    """One step of a run with all that was kept of its result."""
    conn = store.open_rows(path)
    try:
        row = conn.execute("SELECT * FROM automation_steps WHERE run_id = ? AND seq = ?", (run_id, seq)).fetchone()
        if row is None:
            raise Refused("This run is gone.", 404)
        return _step_row(row)
    finally:
        conn.close()


def _step_row(row: Any, preview: Optional[str] = None) -> Dict[str, Any]:
    keys = ("seq", "step_id", "round", "state", "count", "error", "went", "started_at", "ended_at")
    if preview is None:
        said = {"result": json.loads(row["result"]) if row["result"] is not None else None}
    else:
        said = {"result": preview, "more": True}
    return {
        **{key: row[key] for key in keys},
        **said,
        "cut": bool(row["cut"]),
        **({"item": json.loads(row["item"])} if row["item"] is not None else {}),
    }
