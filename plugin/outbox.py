"""Messages the user sent while a session's run was going (``sessions/{id}/queue``).

They wait here, on the host, rather than on the phone: when the run ends, the plugin starts the next
one itself, so a queue the user leaves behind still goes with the app closed. Each item carries the
``POST /v1/runs`` body the app would have sent (model, provider, instructions and the message), and
the plugin posts it to its own API server, as Hermes's wake does, so the run is an ordinary one that
every device can follow. A run that was stopped or failed pauses the queue until the user sends an
item again.

A canvas chat's items go somewhere else again: a canvas's requests are builds on sessions of their
own, so the queue hands each one to the canvas's open build, or opens one (``builds.py``, ADR 0170).
The item stays filed under the canvas's chat — that record is the request inbox — while the run it
starts is the build's.

An item can also steer the run that's going (``POST /v1/runs/{id}/steer``). Hermes hands back a
steer the agent never read (``pending_steer``, when it came during the last reply), and the plugin
puts it first in the queue, as Hermes's own messaging gateway does.
"""

from __future__ import annotations

import asyncio
import json
import logging
import sqlite3
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from . import bot_chat, builds, chats, events, link, ticker
from .profile_scope import same_home
from .store import connect, db_path, home_of

logger = logging.getLogger(__name__)

ACTIVE = {"queued", "running", "waiting_for_approval", "stopping"}
STOPPED = {"cancelled", "failed", "interrupted"}
# Sent items stay listed this long, so a device that opens the chat can follow the run they started.
KEEP_SENT_MS = 60 * 60 * 1000
FORGET_SENT_MS = 24 * 60 * 60 * 1000
TICK_SECONDS = 1.0
# How often the dispatcher reads every served profile's queue for a session no watch named. Every
# profile's hooks reach this copy's watch (process.py, ADR 0341), so this is the safety net: a turn
# a restart left, a profile whose copy runs on its own (another version), a watch that was lost.
RECONCILE_SECONDS = 5.0
MAX_TEXT = 100_000
# What one queued message carries. A canvas's start is held to the same number, since a longer list
# would be trimmed here without a word.
MAX_FILES = 20
POST_TIMEOUT_SECONDS = 30

_lock = threading.Lock()
# Sessions with something to send, or a steer whose leftover may come back: profile and database.
_watched: Dict[str, Tuple[Optional[str], Path]] = {}
# The key each profile's requests came with, for posting its runs ("" is the default profile).
_keys: Dict[str, str] = {}
_ticker = ticker.Ticker("queue")
# What was last logged for a session whose turn couldn't start, as (item, reason), so a retry each
# tick warns once. Kept only while that turn is still being retried.
_warned: Dict[str, Tuple[str, str]] = {}


class StartError(Exception):
    def __init__(self, message: str, permanent: bool) -> None:
        super().__init__(message)
        self.permanent = permanent


def watch(session_id: str, profile: Optional[str], path: Path, authorization: Optional[str] = None) -> None:
    with _lock:
        _watched[session_id] = (profile, path)
        if authorization and authorization.startswith("Bearer "):
            _keys[profile or ""] = authorization[len("Bearer ") :]
    wake()


def wake() -> None:
    """Has the dispatcher look again now; safe from any thread (Hermes's hooks run in others)."""
    _ticker.wake()


def _item(row: Any) -> Dict[str, Any]:
    return {
        "id": row["id"],
        "text": row["text"],
        "attachments": _files(row["attachments"]),
        "created_at": row["created_at"],
        "run_id": row["run_id"],
        "sent_at": row["sent_at"],
        "error": row["error"],
    }


def _open(path: Path):
    conn = connect(path)
    conn.row_factory = sqlite3.Row
    return conn


def clean_body(session_id: str, body: Any) -> Dict[str, Any]:
    """The run request an item starts: the app's own ``POST /v1/runs`` body, for this session."""
    if not isinstance(body, dict):
        raise ValueError("body must be the run request")
    run = {key: body[key] for key in ("model", "provider", "instructions", "input") if key in body}
    run["session_id"] = session_id
    return run


def turn_body(
    session_id: str,
    text: str,
    pinned: Optional[Dict[str, str]],
    instructions: Optional[str] = None,
) -> Dict[str, Any]:
    """A run the plugin itself builds for a session: the text as the message, on the model the
    session is pinned to, told ``instructions`` where there are any."""
    run: Dict[str, Any] = {
        "input": [{"role": "user", "content": text}],
        **chats.pin_fields(pinned),
    }
    if instructions:
        run["instructions"] = instructions
    return clean_body(session_id, run)


def clean_files(files: Any) -> List[Dict[str, Any]]:
    """The attachment fields a queued item keeps, for at most ``MAX_FILES`` files."""
    return [
        {key: file[key] for key in ("name", "type", "size", "path") if key in file}
        for file in _objects(files)[:MAX_FILES]
    ]


def _remember_body(conn: Any, session_id: str, profile: Optional[str], body: Dict[str, Any]) -> None:
    # What a steer handed back needs to start a run of its own: everything but the message.
    template = {key: value for key, value in body.items() if key != "input"}
    conn.execute(
        """INSERT INTO outbox_sessions (session_id, profile, body) VALUES (?, ?, ?)
           ON CONFLICT(session_id) DO UPDATE SET profile = excluded.profile, body = excluded.body""",
        (session_id, profile, json.dumps(template)),
    )


def add(
    path: Path,
    session_id: str,
    profile: Optional[str],
    text: str,
    attachments: List[Dict[str, Any]],
    body: Dict[str, Any],
    resumed: bool = False,
) -> Dict[str, Any]:
    """Queues one turn. ``resumed`` is the user sending again, as ``promote`` is: a queue a stopped
    or failed run paused goes once this item is in."""
    if not isinstance(body.get("input"), list) or not body["input"]:
        raise ValueError("body.input must hold the message")
    if not isinstance(text, str) or len(text) > MAX_TEXT:
        raise ValueError("text must be a string")
    now = int(time.time() * 1000)
    item_id = f"q_{uuid.uuid4().hex[:20]}"
    conn = _open(path)
    try:
        conn.execute("BEGIN IMMEDIATE")
        last = conn.execute(
            "SELECT MAX(position) FROM outbox WHERE session_id = ?", (session_id,)
        ).fetchone()[0]
        conn.execute(
            """INSERT INTO outbox (id, session_id, position, text, attachments, body, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (
                item_id,
                session_id,
                (last or 0) + 1,
                text,
                json.dumps(attachments) if attachments else None,
                json.dumps(body),
                now,
            ),
        )
        _remember_body(conn, session_id, profile, body)
        if resumed:
            conn.execute(
                "UPDATE outbox_sessions SET resumed_at = ? WHERE session_id = ?", (now, session_id)
            )
        conn.execute("COMMIT")
        return _item(conn.execute("SELECT * FROM outbox WHERE id = ?", (item_id,)).fetchone())
    finally:
        conn.close()


def remember_body(path: Path, session_id: str, profile: Optional[str], body: Dict[str, Any]) -> None:
    conn = _open(path)
    try:
        _remember_body(conn, session_id, profile, body)
    finally:
        conn.close()


def read(path: Path, session_id: str) -> Dict[str, Any]:
    if not path.exists():
        return {"items": [], "sent": [], "resumed_at": 0}
    since = int(time.time() * 1000) - KEEP_SENT_MS
    conn = _open(path)
    try:
        waiting = conn.execute(
            "SELECT * FROM outbox WHERE session_id = ? AND run_id IS NULL ORDER BY position",
            (session_id,),
        ).fetchall()
        sent = conn.execute(
            """SELECT * FROM outbox WHERE session_id = ? AND run_id IS NOT NULL AND sent_at >= ?
               ORDER BY sent_at""",
            (session_id, since),
        ).fetchall()
        meta = conn.execute(
            "SELECT resumed_at FROM outbox_sessions WHERE session_id = ?", (session_id,)
        ).fetchone()
    finally:
        conn.close()
    return {
        "items": [_item(row) for row in waiting],
        "sent": [_item(row) for row in sent],
        "resumed_at": meta["resumed_at"] if meta else 0,
    }


def remove(path: Path, session_id: str, item_id: str) -> bool:
    conn = _open(path)
    try:
        cursor = conn.execute(
            "DELETE FROM outbox WHERE id = ? AND session_id = ? AND run_id IS NULL",
            (item_id, session_id),
        )
        return cursor.rowcount > 0
    finally:
        conn.close()


def remove_sent(path: Path, session_id: str, item_id: str) -> bool:
    """Forgets a sent item, so the thread no longer lists the message as one it sent."""
    conn = _open(path)
    try:
        cursor = conn.execute(
            "DELETE FROM outbox WHERE id = ? AND session_id = ? AND run_id IS NOT NULL",
            (item_id, session_id),
        )
        return cursor.rowcount > 0
    finally:
        conn.close()


def drop(path: Path, session_id: str) -> int:
    """Takes every queued message of a session away, and the body a run would have used.

    For a session that is gone: a canvas deleted mid-build leaves its first turn queued, and a row
    nothing can run would be posted later to a session Hermes no longer has.
    """
    if not path.exists():
        return 0
    conn = _open(path)
    try:
        removed = conn.execute(
            "DELETE FROM outbox WHERE session_id = ?", (session_id,)
        ).rowcount
        conn.execute("DELETE FROM outbox_sessions WHERE session_id = ?", (session_id,))
        return int(removed or 0)
    finally:
        conn.close()


def promote(path: Path, session_id: str, item_id: str) -> bool:
    """Puts an item first and lets a paused queue go again."""
    conn = _open(path)
    try:
        conn.execute("BEGIN IMMEDIATE")
        first = conn.execute(
            "SELECT MIN(position) FROM outbox WHERE session_id = ?", (session_id,)
        ).fetchone()[0]
        cursor = conn.execute(
            """UPDATE outbox SET position = ?, error = NULL
               WHERE id = ? AND session_id = ? AND run_id IS NULL""",
            ((first or 0) - 1, item_id, session_id),
        )
        if cursor.rowcount:
            conn.execute(
                """INSERT INTO outbox_sessions (session_id, resumed_at) VALUES (?, ?)
                   ON CONFLICT(session_id) DO UPDATE SET resumed_at = excluded.resumed_at""",
                (session_id, int(time.time() * 1000)),
            )
        conn.execute("COMMIT")
        return cursor.rowcount > 0
    finally:
        conn.close()


def take(path: Path, session_id: str, item_id: str) -> Optional[Dict[str, Any]]:
    """Removes a waiting item and hands back the whole row, to steer with it."""
    conn = _open(path)
    try:
        row = conn.execute(
            "SELECT * FROM outbox WHERE id = ? AND session_id = ? AND run_id IS NULL",
            (item_id, session_id),
        ).fetchone()
        if row is None:
            return None
        conn.execute("DELETE FROM outbox WHERE id = ?", (item_id,))
        return dict(row)
    finally:
        conn.close()


def put_back(path: Path, row: Dict[str, Any]) -> None:
    conn = _open(path)
    try:
        conn.execute(
            """INSERT OR IGNORE INTO outbox
               (id, session_id, position, text, attachments, body, created_at, run_id, sent_at, error)
               VALUES (:id, :session_id, :position, :text, :attachments, :body, :created_at, :run_id,
                       :sent_at, :error)""",
            row,
        )
    finally:
        conn.close()


def requeue_steer(path: Path, session_id: str, run_id: str, text: str) -> bool:
    """Puts a steer the run handed back unread first in the queue, once per run."""
    conn = _open(path)
    try:
        conn.execute("BEGIN IMMEDIATE")
        meta = conn.execute(
            "SELECT body FROM outbox_sessions WHERE session_id = ?", (session_id,)
        ).fetchone()
        if not meta or not meta["body"]:
            conn.execute("COMMIT")
            return False
        body = json.loads(meta["body"])
        body["input"] = [{"role": "user", "content": text.strip()}]
        first = conn.execute(
            "SELECT MIN(position) FROM outbox WHERE session_id = ?", (session_id,)
        ).fetchone()[0]
        cursor = conn.execute(
            """INSERT OR IGNORE INTO outbox (id, session_id, position, text, body, created_at)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (
                f"s_{run_id}",
                session_id,
                (first or 0) - 1,
                text.strip(),
                json.dumps(body),
                int(time.time() * 1000),
            ),
        )
        conn.execute("COMMIT")
        return cursor.rowcount > 0
    finally:
        conn.close()


def head(path: Path, session_id: str) -> Tuple[Optional[Dict[str, Any]], int]:
    conn = _open(path)
    try:
        row = conn.execute(
            """SELECT * FROM outbox WHERE session_id = ? AND run_id IS NULL
               ORDER BY position LIMIT 1""",
            (session_id,),
        ).fetchone()
        meta = conn.execute(
            "SELECT resumed_at FROM outbox_sessions WHERE session_id = ?", (session_id,)
        ).fetchone()
        return (dict(row) if row else None), (meta["resumed_at"] if meta else 0)
    finally:
        conn.close()


def mark(path: Path, item_id: str, run_id: Optional[str] = None, error: Optional[str] = None) -> None:
    conn = _open(path)
    try:
        if run_id:
            conn.execute(
                "UPDATE outbox SET run_id = ?, sent_at = ?, error = NULL WHERE id = ?",
                (run_id, int(time.time() * 1000), item_id),
            )
        else:
            conn.execute("UPDATE outbox SET error = ? WHERE id = ?", (error, item_id))
        conn.execute(
            "DELETE FROM outbox WHERE run_id IS NOT NULL AND sent_at < ?",
            (int(time.time() * 1000) - FORGET_SENT_MS,),
        )
    finally:
        conn.close()


def waiting_sessions(path: Path) -> List[Tuple[str, Optional[str]]]:
    if not path.exists():
        return []
    conn = _open(path)
    try:
        rows = conn.execute(
            """SELECT DISTINCT o.session_id, s.profile FROM outbox o
               LEFT JOIN outbox_sessions s ON s.session_id = o.session_id
               WHERE o.run_id IS NULL"""
        ).fetchall()
        return [(row[0], row[1]) for row in rows]
    finally:
        conn.close()


def _served_profile(home: Path) -> Optional[str]:
    """The profile a home's runs are posted under: None for the default profile's."""
    name = link.profile_name(home)
    return None if name == "default" else name


def reconcile(homes: List[Path]) -> List[str]:
    """Watches every session that has a turn waiting in any of ``homes``; answers the ones it added.

    A turn goes to the profile it was filed under, and one filed under none, or the default, goes to
    the home's own: a home's store holds that profile's sessions. A session already watched keeps
    its entry: the dispatcher ticks it once either way, and a turn is posted with its own id as the
    idempotency key, so a watch and this read finding the same row never start it twice.
    """
    added: List[str] = []
    for home in homes:
        path = db_path(home)
        try:
            waiting = waiting_sessions(path)
        except Exception:
            logger.debug("gots: couldn't read the queue in %s", path, exc_info=True)
            continue
        own = _served_profile(home)
        with _lock:
            for session_id, filed in waiting:
                if session_id not in _watched:
                    _watched[session_id] = (filed if filed and filed != "default" else own, path)
                    added.append(session_id)
    return added


def _warn(profile: Optional[str], session_id: str, item_id: str, reason: str) -> None:
    """Says why a queued turn couldn't start, once per item and reason rather than every tick."""
    with _lock:
        if _warned.get(session_id) == (item_id, reason):
            return
        _warned[session_id] = (item_id, reason)
    logger.warning(
        "gots: couldn't start queued turn %s for session %s on profile %s: %s",
        item_id,
        session_id,
        profile or "default",
        reason,
    )


def _forget_warning(session_id: str) -> None:
    with _lock:
        _warned.pop(session_id, None)


def session_runs(adapter: Any, ids: set) -> List[Dict[str, Any]]:
    statuses = getattr(adapter, "_run_statuses", None)
    if not isinstance(statuses, dict):
        return []
    return [
        status
        for status in list(statuses.values())
        if isinstance(status, dict) and status.get("session_id") in ids
    ]


def state(runs: List[Dict[str, Any]], resumed_at: int) -> str:
    """``active`` while a run is going, ``paused`` after one was stopped or failed (until the user
    sends again), else ``idle``."""
    if any(run.get("status") in ACTIVE for run in runs):
        return "active"
    latest = max(runs, key=lambda run: float(run.get("created_at") or 0), default=None)
    if latest and latest.get("status") in STOPPED:
        if float(latest.get("updated_at") or 0) * 1000 > resumed_at:
            return "paused"
    return "idle"


async def session_ids(adapter: Any, session_id: str) -> set:
    """The session and the live one compression moved it to: a run's status names the latter."""
    ids = {session_id}
    open_db = getattr(adapter, "_ensure_session_db_async", None)
    try:
        db = await open_db() if callable(open_db) else None
        resolve = getattr(db, "resolve_resume_session_id", None)
        if callable(resolve):
            tip = await asyncio.to_thread(resolve, session_id)
            if tip:
                ids.add(tip)
    except Exception:
        logger.debug("gots: couldn't resolve session %s", session_id, exc_info=True)
    return ids


def loopback(adapter: Any, profile: Optional[str]) -> str:
    """The API server's own address, as Hermes's wake reaches it."""
    host = str(getattr(adapter, "_host", "") or "127.0.0.1")
    if host in ("0.0.0.0", "::", "*"):
        host = "127.0.0.1"
    if ":" in host and not host.startswith("["):
        host = f"[{host}]"
    port = int(getattr(adapter, "_port", 0) or 8642)
    prefix = f"/p/{profile}" if profile and profile != "default" else ""
    return f"http://{host}:{port}{prefix}"


def _key(adapter: Any, profile: Optional[str]) -> str:
    with _lock:
        known = _keys.get(profile or "")
    if known:
        return known
    if not profile or profile == "default":
        return str(getattr(adapter, "_api_key", "") or "")
    return ""


def _dispatch_authorization(adapter: Any, profile: Optional[str], path: Path) -> Optional[str]:
    # A profile no app request has reached yet has no key here, and the adapter's own is the launch
    # profile's: the home's own .env is this bot's key, as a wake posts with.
    if _key(adapter, profile):
        return None
    return link.authorization(home_of(path))


async def post(adapter: Any, profile: Optional[str], path: str, body: Dict[str, Any],
               authorization: Optional[str] = None, idempotency_key: Optional[str] = None) -> Dict[str, Any]:
    """POSTs to this API server as the profile's own client would."""
    import aiohttp

    if not authorization:
        key = _key(adapter, profile)
        if not key:
            raise StartError("The plugin doesn't have this bot's API key yet.", False)
        authorization = f"Bearer {key}"
    headers = {"Authorization": authorization, "Content-Type": "application/json"}
    if idempotency_key:
        headers["Idempotency-Key"] = idempotency_key
    timeout = aiohttp.ClientTimeout(total=POST_TIMEOUT_SECONDS)
    try:
        async with aiohttp.ClientSession(timeout=timeout) as client:
            async with client.post(f"{loopback(adapter, profile)}{path}", json=body, headers=headers) as resp:
                try:
                    answer = await resp.json(content_type=None)
                except Exception:
                    answer = {}
                if resp.status < 300:
                    return answer if isinstance(answer, dict) else {}
                error = answer.get("error") if isinstance(answer, dict) else None
                message = error.get("message") if isinstance(error, dict) else None
                raise StartError(
                    str(message or f"Hermes answered {resp.status}"),
                    400 <= resp.status < 500 and resp.status not in (408, 429),
                )
    except StartError:
        raise
    except Exception as error:
        raise StartError(f"Couldn't reach the API server: {error}", False) from error


def _objects(raw: Any) -> List[Dict[str, Any]]:
    """The file objects a list holds; anything else in it is not a file."""
    return [file for file in raw if isinstance(file, dict)] if isinstance(raw, list) else []


def _files(raw: Any) -> List[Dict[str, Any]]:
    """The files a row carries, as its own JSON column keeps them (or a list, already decoded)."""
    if isinstance(raw, str):
        try:
            raw = json.loads(raw) if raw else []
        except ValueError:
            return []
    return _objects(raw)


def _body_text(body: Any) -> Optional[str]:
    """The text a run body carries, or None when the body holds more than text."""
    try:
        run = json.loads(body) if isinstance(body, str) else body
    except (TypeError, ValueError):
        return ""
    if not isinstance(run, dict):
        return ""
    messages = run.get("input")
    if not isinstance(messages, list) or not messages or not isinstance(messages[-1], dict):
        return ""
    content = messages[-1].get("content")
    if isinstance(content, str):
        return content
    if not isinstance(content, list):
        return ""
    texts = []
    for part in content:
        if not isinstance(part, dict):
            continue
        if part.get("type") != "text":
            return None
        texts.append(str(part.get("text") or ""))
    return "\n".join(texts)


def steer_text(row: Any) -> Optional[str]:
    """What a waiting item says when it steers the run that's going, or None when it can't steer."""
    item = _item(row)
    said = _body_text(row["body"]) if item["attachments"] else (row["text"] or "")
    return (said or "").strip() or None


async def steer(
    adapter: Any,
    profile: Optional[str],
    path: Path,
    session_id: str,
    item_id: str,
    authorization: Optional[str] = None,
) -> Tuple[Optional[Dict[str, Any]], Optional[Tuple[str, int]]]:
    """Hands a waiting item to the session's running reply: ``(steered, None)``, else
    ``(None, (reason, status))`` with the item still waiting where it was."""
    runs = session_runs(adapter, await session_ids(adapter, session_id))
    running = [run for run in runs if run.get("status") == "running" and run.get("run_id")]
    if not running:
        return None, ("The reply isn't running, so it can't be steered.", 409)
    run = max(running, key=lambda run: float(run.get("created_at") or 0))
    run_id = run["run_id"]
    row = await asyncio.to_thread(take, path, session_id, item_id)
    if row is None:
        return None, ("That message isn't waiting any more.", 404)
    said = steer_text(row)
    if said is None:
        await asyncio.to_thread(put_back, path, row)
        return None, ("Only text can steer a reply.", 409)
    try:
        if run.get("delivery_id"):
            # Main's turn is the session's rather than the run's, so the run's route refuses it.
            refused = await bot_chat.steer(adapter, run, said)
            if refused is not None:
                raise StartError(refused, True)
        else:
            await post(
                adapter, profile, f"/v1/runs/{run_id}/steer", {"input": said},
                authorization=authorization,
            )
    except StartError as error:
        await asyncio.to_thread(put_back, path, row)
        return None, (str(error), 409 if error.permanent else 502)
    # A steer the agent never reads comes back when the run ends; see tick.
    return {"object": "gots.queue.steered", "id": row["id"], "run_id": run_id, "text": said}, None


async def tick(adapter: Any, session_id: str, profile: Optional[str], path: Path) -> None:
    ids = await session_ids(adapter, session_id)
    runs = session_runs(adapter, ids)
    if any(run.get("status") in ACTIVE for run in runs):
        return
    latest = max(runs, key=lambda run: float(run.get("created_at") or 0), default=None)
    leftover = latest.get("pending_steer") if latest else None
    if isinstance(leftover, str) and leftover.strip() and latest.get("run_id"):
        if await asyncio.to_thread(requeue_steer, path, session_id, latest["run_id"], leftover):
            events.note("session", session_id, path, True)
    row, resumed_at = await asyncio.to_thread(head, path, session_id)
    if row is None:
        with _lock:
            _watched.pop(session_id, None)
            _warned.pop(session_id, None)
        return
    if row["error"] or state(runs, resumed_at) == "paused":
        return
    if await asyncio.to_thread(builds.stopped_session, path, session_id):
        # A check's report or an approval queued as the reader pressed Stop would start the bot again.
        await asyncio.to_thread(drop, path, session_id)
        return
    # A canvas chat's item goes to the canvas's build rather than to the canvas's own session: a
    # build is a session of its own, seeded once, that publishes one version at its end (ADR 0170).
    canvas_id = _canvas_of(path, session_id)
    build = None
    if canvas_id:
        if session_id.startswith(builds.SESSION_PREFIX):
            # A turn the plugin queued on the build's own session — the approve route's approval,
            # or a check's report — is the build's next turn, not one of the canvas chat's
            # requests, so it is posted without being taken.
            build = await asyncio.to_thread(builds.of_session, path, session_id)
        else:
            build = await asyncio.to_thread(builds.enter, path, canvas_id, row["text"] or "")
    if build is not None:
        working = session_runs(adapter, await session_ids(adapter, build["session_id"]))
        if any(run.get("status") in ACTIVE for run in working):
            # The build is still working, so this request is its next turn rather than a second run
            # beside it: it waits where it is until the build's run is over.
            return
    target = build["session_id"] if build else session_id
    try:
        started = await post(
            adapter,
            profile,
            "/v1/runs",
            _run_body(row, target, build, path),
            authorization=_dispatch_authorization(adapter, profile, path),
            idempotency_key=row["id"],
        )
    except StartError as error:
        _warn(profile, session_id, row["id"], str(error))
        if error.permanent:
            _forget_warning(session_id)
            await asyncio.to_thread(mark, path, row["id"], None, str(error))
            events.note("session", session_id, path, True)
        return
    run_id = started.get("run_id")
    if not isinstance(run_id, str) or not run_id:
        _warn(profile, session_id, row["id"], "Hermes didn't start the run.")
        _forget_warning(session_id)
        await asyncio.to_thread(mark, path, row["id"], None, "Hermes didn't start the run.")
        return
    _forget_warning(session_id)
    logger.info(
        "gots: started queued turn %s for session %s on profile %s as run %s",
        row["id"],
        target,
        profile or "default",
        run_id,
    )
    if build is not None:
        await asyncio.to_thread(builds.note_run, path, build["id"], run_id)
        if await asyncio.to_thread(builds.stopped_session, path, target):
            # Stopped while this run was starting, before the build could name it to the Stop.
            try:
                await post(
                    adapter,
                    profile,
                    f"/v1/runs/{run_id}/stop",
                    {},
                    authorization=_dispatch_authorization(adapter, profile, path),
                )
            except StartError:
                logger.debug("gots: couldn't stop run %s", run_id, exc_info=True)
    await asyncio.to_thread(mark, path, row["id"], run_id)
    events.note("session", session_id, path, True)
    events.note("runs", session_id, path, True)


def _canvas_of(path: Path, session_id: str) -> Optional[str]:
    """The canvas a queued session belongs to, where it is one whose requests are builds.

    A session that is no canvas's, and a canvas made before builds, answer None: their turns go to
    their own session exactly as they always did. The flag is read on its own rather than with the
    record, which carries the tile's picture: the dispatcher asks this of every watched session every
    second, and a picture is up to 192 KB nobody needs here.
    """
    try:
        from . import canvases

        canvas_id = canvases.canvas_of_session(path, home_of(path), session_id)
        if canvas_id is None:
            return None
        return canvas_id if canvases.building(path, canvas_id) else None
    except Exception:
        logger.debug("gots: couldn't tell whether %s is a canvas chat's", session_id, exc_info=True)
        return None


def _run_body(row: Any, target: str, build: Optional[Dict[str, Any]], path: Path) -> Dict[str, Any]:
    """The run a queued item starts: its own body, on the session it is going to.

    A build's first turn carries the build's seed as its ``instructions`` — the page, the canvas's
    memory and its newest summaries — so the method and the page are told once per build rather
    than once per turn (ADR 0170). A later turn of the same build carries its own body as it came.
    An approval turn's marker is taken out: it is the dispatcher's, and a run is posted with the
    words alone.
    """
    run = json.loads(row["body"])
    run.pop("approval", None)
    run["session_id"] = target
    if build is not None and not build["requests"][1:]:
        from . import builds

        try:
            run["instructions"] = builds.seed(path, build["canvas_id"])
        except Exception:
            # A canvas that went while its item was being dispatched: the turn still goes, told
            # nothing rather than the dispatcher losing the session's queue over it.
            logger.debug("gots: couldn't seed %s's build", build["canvas_id"], exc_info=True)
    return run


async def run(adapter: Any, home: Path) -> None:
    """Starts each session's next queued turn once its run is over, for as long as the server runs.

    One dispatcher serves every profile the process serves: it starts by reading each one's queue,
    so a restart picks up what every profile left waiting, and reads them again every
    ``RECONCILE_SECONDS`` for turns a hook in another profile's copy of the plugin queued.
    """
    swept = 0.0

    async def sweep() -> List[str]:
        nonlocal swept
        swept = time.monotonic()
        homes = await asyncio.to_thread(link.served_homes, adapter)
        # The launch profile's own store is read whatever the listing answers.
        if not any(same_home(served, home) for served in homes):
            homes = [*homes, home]
        return await asyncio.to_thread(reconcile, homes)

    async def watched() -> None:
        if time.monotonic() - swept >= RECONCILE_SECONDS:
            try:
                await sweep()
            except Exception:
                logger.debug("gots: couldn't read the served profiles' queues", exc_info=True)
        for session_id, (profile, path) in list(_watched.items()):
            try:
                await tick(adapter, session_id, profile, path)
            except Exception:
                logger.debug("gots: queue tick failed for %s", session_id, exc_info=True)

    async def resume() -> None:
        try:
            found = await sweep()
        except Exception:
            logger.debug("gots: couldn't read the queue", exc_info=True)
            return
        if found:
            logger.info("gots: resuming %d queued session(s) after a restart", len(found))

    await _ticker.run(TICK_SECONDS, watched, before=resume)
