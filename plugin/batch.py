"""A selection's batch, finished on the host whether the app stays open or not (ADR 0245).

This module is the batch's shape: what a request may name, and the record a device reads back while
it is still open. The work itself is the route's (`__init__.py`), since every row goes through the
write its single-row route already makes. The record lives in memory: each row's acts are local
writes bounded by ``ROW_TIMEOUT_S``, and a code session's close — the one part that takes minutes —
is its own recorded close (closes.py), which a restart resumes.
"""

from __future__ import annotations

import threading
from typing import Any, Dict, List, Optional, Tuple

from .store import now_ms

FEATURE = "batch"

VERBS = ("archive", "delete")
KINDS = ("chat", "session", "room")

# One request's most rows: a pick is what a reader can see and tap, and a body past this is not one.
MAX_ROWS = 500
KEEP_MS = 15 * 60 * 1000
KEEP_MAX = 50
# A record still `running` this long after it started belongs to a task that died without ending it.
STALE_MS = 60 * 60 * 1000
# The longest one row may take: a row's acts are local writes and a close that runs on its own thread.
ROW_TIMEOUT_S = 120

_lock = threading.Lock()
_batches: Dict[Tuple[str, str], Dict[str, Any]] = {}


class BatchError(ValueError):
    """A body that names no batch this module can run."""


def parse(body: Any) -> Tuple[str, str, List[Dict[str, str]]]:
    """The batch's id, its verb and its rows, or a ``BatchError`` saying what was wrong.

    The id is the app's own, minted once per press, so a request sent twice — an answer lost as the
    app closed — reads back the batch already running rather than starting a second one.
    """
    if not isinstance(body, dict):
        raise BatchError("Body must be JSON")
    batch_id = body.get("id")
    if not isinstance(batch_id, str) or not batch_id.strip() or len(batch_id) > 128:
        raise BatchError("The id must be the batch's own id.")
    verb = body.get("verb")
    if verb not in VERBS:
        raise BatchError("The verb must be archive or delete.")
    raw = body.get("rows")
    if not isinstance(raw, list) or not raw:
        raise BatchError("The rows must name at least one chat.")
    if len(raw) > MAX_ROWS:
        raise BatchError(f"A batch takes at most {MAX_ROWS} rows.")
    rows: List[Dict[str, str]] = []
    seen = set()
    for row in raw:
        if not isinstance(row, dict):
            raise BatchError("Each row must name its chat and its kind.")
        chat_id = row.get("id")
        kind = row.get("kind")
        session = row.get("session")
        if not isinstance(chat_id, str) or not chat_id.strip():
            raise BatchError("Each row must name its chat.")
        if kind not in KINDS:
            raise BatchError("A row's kind must be chat, session or room.")
        if session is not None and (not isinstance(session, str) or not session.strip()):
            raise BatchError("A row's session must be its Hermes session id.")
        if kind == "session" and session is None:
            raise BatchError("A session's row must name its Hermes session.")
        chat_id = chat_id.strip()
        if chat_id in seen:
            continue
        seen.add(chat_id)
        parsed = {"id": chat_id, "kind": kind}
        if session:
            parsed["session"] = session.strip()
        rows.append(parsed)
    return batch_id.strip(), verb, rows


def _prune(now: int) -> None:
    """Drops what no device needs to read back: a finished batch past ``KEEP_MS``, a record a dead
    task left running past ``STALE_MS``, and then the oldest finished ones past ``KEEP_MAX``."""
    for key, record in list(_batches.items()):
        if record["state"] == "done" and now - (record["ended_at"] or now) > KEEP_MS:
            del _batches[key]
        elif record["state"] == "running" and now - record["started_at"] > STALE_MS:
            del _batches[key]
    done = sorted(
        (record["ended_at"] or 0, key) for key, record in _batches.items() if record["state"] == "done"
    )
    while len(_batches) > KEEP_MAX and done:
        _batches.pop(done.pop(0)[1], None)


def begin(store: str, batch_id: str, verb: str, total: int) -> Tuple[Dict[str, Any], bool]:
    """The batch's record, and whether this request is the one that started it."""
    with _lock:
        now = now_ms()
        _prune(now)
        held = _batches.get((store, batch_id))
        if held is not None:
            return public(held), False
        record = {
            "id": batch_id,
            "verb": verb,
            "state": "running",
            "total": total,
            "done": 0,
            "refused": [],
            "started_at": now,
            "ended_at": None,
        }
        _batches[(store, batch_id)] = record
        return public(record), True


def settle(store: str, batch_id: str, chat_id: str, refusal: Optional[str]) -> None:
    """One row answered: done, or refused in the host's own words."""
    with _lock:
        record = _batches.get((store, batch_id))
        if record is None:
            return
        record["done"] += 1
        if refusal is not None:
            record["refused"].append({"id": chat_id, "error": refusal})


def finish(store: str, batch_id: str) -> None:
    with _lock:
        record = _batches.get((store, batch_id))
        if record is not None:
            record["state"] = "done"
            record["ended_at"] = now_ms()


def read(store: str, batch_id: str) -> Optional[Dict[str, Any]]:
    with _lock:
        record = _batches.get((store, batch_id))
        return public(record) if record is not None else None


def public(record: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "object": "gots.batch",
        "id": record["id"],
        "verb": record["verb"],
        "state": record["state"],
        "total": record["total"],
        "done": record["done"],
        "refused": [dict(row) for row in record["refused"]],
        "started_at": record["started_at"],
        "ended_at": record["ended_at"],
    }


def _reset() -> None:
    """Forgets every batch: the tests' own clean slate."""
    with _lock:
        _batches.clear()
