"""Automations: steps that run on this host, one after another, started by hand or on a timer.

They belong to the host rather than to a bot, so they live in the main profile's store and only that
profile's key opens them; each step still runs as the bot that owns its tool (``automation_calls``).

Turning one on is the permission. It lets this plugin call the MCP servers its steps name, in the bots
that own them, and an edit that names anything new turns it off again. What was allowed here is noted in
``automation_grants``, so turning the last automation off that needs a server takes back exactly that and
leaves whatever the user allowed by hand.
"""

from __future__ import annotations

import json
import logging
import threading
import uuid
from pathlib import Path
from typing import Any, Dict, List, Mapping, Optional, Set, Tuple

from . import automation_calls, store
from .automation_calls import StepFailed

logger = logging.getLogger(__name__)

FEATURE = "automations"
OBJECT = "gots.automation"

HAND, CLOCK = "hand", "clock"
KINDS = ("tool",)
SOURCES = ("mcp", "builtin")
INPUTS = ("value", "step")
MAX_NAME = 200
MAX_STEPS = 100
MAX_BODY = 500_000
MAX_RESULT = 200_000
KEEP_RUNS = 50

Bots = Mapping[str, Path]
Need = Tuple[str, str, str]

_permissions = threading.Lock()


class Refused(Exception):
    def __init__(self, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.status = status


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
    if len(json.dumps(checked)) > MAX_BODY:
        raise Refused("This automation is too big to keep.")
    return checked


def _when(when: Any) -> Dict[str, Any]:
    if isinstance(when, dict) and when.get("kind") == HAND:
        return {"kind": HAND}
    raise Refused("Say what starts it.")


def _step(step: Dict[str, Any], ids: List[Any]) -> Dict[str, Any]:
    if step.get("kind") not in KINDS:
        raise Refused("This host doesn't know one of the steps. Update Gots on it.")
    paths = step.get("paths")
    if not isinstance(paths, list) or not all(isinstance(path, dict) and path.get("id") for path in paths):
        raise Refused("A step needs its ways out.")
    if any(path.get("to") is not None and path.get("to") not in ids for path in paths):
        raise Refused("A step leads to one that isn't there.")
    inputs = step.get("inputs", {})
    if not isinstance(inputs, dict) or not all(_is_input(one) for one in inputs.values()):
        raise Refused("A step's input is a value, or what an earlier step returned.")
    if step.get("source") not in SOURCES:
        raise Refused("A tool is an MCP server's or a built-in one.")
    return {**step, "inputs": step.get("inputs", {})}


def _is_input(one: Any) -> bool:
    return isinstance(one, dict) and one.get("from") in INPUTS and isinstance(one.get("field", ""), str)


def _needs(body: Dict[str, Any], bots: Bots) -> Dict[str, str]:
    """What each unfinished step still wants, by its id."""
    wants: Dict[str, str] = {}
    ids = {step["id"] for step in body["steps"]}
    for step in body["steps"]:
        if step.get("bot") not in bots:
            wants[step["id"]] = "Pick a bot"
        elif not step.get("tool") or (step["source"] == "mcp" and not step.get("server")):
            wants[step["id"]] = "Pick a tool"
        elif missing := _missing(step, ids):
            wants[step["id"]] = f"Needs {', '.join(missing)}"
    return wants


def _missing(step: Dict[str, Any], ids: Set[str]) -> List[str]:
    """The inputs a step can't start without: a required one left out, or one that names no step."""
    given = step["inputs"]
    left_out = [name for name in step.get("required") or [] if name not in given or given[name].get("value", 0) in (None, "")]
    return left_out + [name for name, one in given.items() if one["from"] != "value" and one.get("step") not in ids]


def _reaches(body: Dict[str, Any]) -> Set[Need]:
    """Everything turning this on allows: a bot's server, or one of its built-in tools."""
    return {
        (step.get("bot") or "", step["source"], (step.get("server") if step["source"] == "mcp" else step.get("tool")) or "")
        for step in body["steps"]
    }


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


def update(path: Path, bots: Bots, automation_id: str, body: Any) -> Dict[str, Any]:
    """Saves the steps, and turns it off where they reach anything it wasn't turned on for."""
    checked = _checked(body)
    with _permissions:
        conn = store.open_rows(path)
        try:
            held = _row(conn, automation_id)
            stays = (
                bool(held["is_on"])
                and _reaches(checked) <= _reaches(json.loads(held["body"]))
                and not _needs(checked, bots)
                and bool(checked["first"])
            )
            conn.execute(
                "UPDATE automations SET body = ?, is_on = ?, updated_at = ? WHERE id = ?",
                (json.dumps(checked), int(stays), store.now_ms(), automation_id),
            )
            if not stays:
                _halt(conn, automation_id)
            _settle_servers(conn, bots)
            return _view(_row(conn, automation_id), bots, _last(conn, automation_id))
        finally:
            conn.close()


def set_on(path: Path, bots: Bots, automation_id: str, on: bool) -> Dict[str, Any]:
    with _permissions:
        conn = store.open_rows(path)
        try:
            body = json.loads(_row(conn, automation_id)["body"])
            if on and not body["first"]:
                raise Refused("Add a step first.", 409)
            if on and _needs(body, bots):
                raise Refused("Finish its steps first.", 409)
            conn.execute(
                "UPDATE automations SET is_on = ?, updated_at = ? WHERE id = ?",
                (int(on), store.now_ms(), automation_id),
            )
            if not on:
                _halt(conn, automation_id)
            try:
                _settle_servers(conn, bots)
            except Exception:
                if on:
                    conn.execute("UPDATE automations SET is_on = 0 WHERE id = ?", (automation_id,))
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


def _settle_servers(conn: Any, bots: Bots) -> None:
    """Makes each bot's allow list hold every server an automation that is on needs, and drops the
    ones added here that none needs any more."""
    needed: Set[Tuple[str, str]] = set()
    for row in conn.execute("SELECT body FROM automations WHERE is_on = 1").fetchall():
        needed |= {(bot, name) for bot, source, name in _reaches(json.loads(row["body"])) if source == "mcp"}
    added = {(row["bot"], row["server"]) for row in conn.execute("SELECT * FROM automation_grants").fetchall()}
    for bot in sorted({bot for bot, _ in needed | added}):
        home = bots.get(bot)
        if home is None:
            continue
        held = automation_calls.allowed_servers(home)
        dropped = [name for owner, name in sorted(added - needed) if owner == bot]
        missing = [name for owner, name in sorted(needed) if owner == bot and name not in held]
        # Noted before it is written: a grant this process lost track of would never be taken back.
        for name in missing:
            conn.execute("INSERT OR IGNORE INTO automation_grants (bot, server) VALUES (?, ?)", (bot, name))
        wanted = [name for name in held if name not in dropped] + missing
        if wanted != held:
            automation_calls.allow_servers(home, wanted)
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
        try:
            _Walk(conn, bots, run_id, json.loads(run["body"])).go()
        except StepFailed as failed:
            _end(conn, run_id, "failed", str(failed))
        except Exception:
            logger.warning("gots: an automation's run broke", exc_info=True)
            _end(conn, run_id, "failed", "Something went wrong on the host.")
        else:
            _end(conn, run_id, "done")
    finally:
        conn.close()


class _Walk:
    """One run on its way through the steps, with what each returned last."""

    def __init__(self, conn: Any, bots: Bots, run_id: str, body: Dict[str, Any]) -> None:
        self.conn = conn
        self.bots = bots
        self.run_id = run_id
        self.steps = {step["id"]: step for step in body["steps"]}
        self.at: Optional[str] = body["first"]
        self.results: Dict[str, Any] = {}

    def go(self) -> None:
        while self.at is not None and not _stopped(self.conn, self.run_id):
            self.at = self._do(self.steps[self.at])

    def _do(self, step: Dict[str, Any]) -> Optional[str]:
        """One step, kept as it starts and as it ends. Answers the step it leads to."""
        seq = self._open(step)
        try:
            result = self._result(step, f"{self.run_id}-{seq}")
        except StepFailed as failed:
            self._close(seq, "failed", error=str(failed))
            raise
        self.results[step["id"]] = result
        return self._leave(step, seq, result, "on")

    def _result(self, step: Dict[str, Any], call_id: str) -> Any:
        home = self.bots.get(step["bot"])
        if home is None:
            raise StepFailed("This bot isn't on the host any more.")
        return automation_calls.call(home, step, self._inputs(step), call_id)

    def _inputs(self, step: Dict[str, Any]) -> Dict[str, Any]:
        return {name: self._value(one) for name, one in step["inputs"].items()}

    def _value(self, wanted: Dict[str, Any]) -> Any:
        if wanted["from"] == "value":
            return wanted.get("value")
        source = wanted["step"]
        if source not in self.results:
            raise StepFailed(f"It uses what “{self._title(source)}” returned, and that step didn't run.")
        return _field(self.results[source], wanted.get("field") or "")

    def _title(self, step_id: str) -> str:
        return self.steps.get(step_id, {}).get("title") or step_id

    def _open(self, step: Dict[str, Any]) -> int:
        return self.conn.execute(
            "INSERT INTO automation_steps (run_id, step_id, state, started_at) VALUES (?, ?, 'running', ?)",
            (self.run_id, step["id"], store.now_ms()),
        ).lastrowid

    def _leave(self, step: Dict[str, Any], seq: int, result: Any, way: str) -> Optional[str]:
        self._close(seq, "done", result=result, went=way)
        return next((path["to"] for path in step["paths"] if path["id"] == way), None)

    def _close(self, seq: int, state: str, result: Any = None, error: Optional[str] = None, went: Optional[str] = None) -> None:
        kept, cut = _kept(result) if state == "done" else (None, False)
        self.conn.execute(
            "UPDATE automation_steps SET state = ?, result = ?, cut = ?, error = ?, went = ?, ended_at = ? WHERE seq = ?",
            (state, kept, int(cut), error, went, store.now_ms(), seq),
        )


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
    conn = store.open_rows(path)
    try:
        run = conn.execute("SELECT * FROM automation_runs WHERE id = ?", (run_id,)).fetchone()
        if run is None:
            raise Refused("This run is gone.", 404)
        rows = conn.execute("SELECT * FROM automation_steps WHERE run_id = ? ORDER BY seq", (run_id,)).fetchall()
        return {
            **_run_row(run),
            "automation": {"id": run["automation_id"], **json.loads(run["body"])},
            "steps": [
                {
                    **{key: row[key] for key in ("step_id", "round", "item", "state", "error", "went", "started_at", "ended_at")},
                    "result": json.loads(row["result"]) if row["result"] is not None else None,
                    "cut": bool(row["cut"]),
                }
                for row in rows
            ],
        }
    finally:
        conn.close()
