"""``GET .../events``: what changed on this server, as Server-Sent Events.

The app keeps one of these open per bot while it is on screen and fetches whatever an event names;
events never carry message text. ``events.py`` writes the rows this reads. Routine changes have no
hook (the cron ledger is written by Hermes's scheduler), so the stream looks at them itself; so does
the profile's settings file, which the CLI and another Hermes write without asking anyone here.
"""

from __future__ import annotations

import asyncio
import base64
import binascii
import json
import logging
import time
from pathlib import Path
from typing import Any, Dict, List, NamedTuple, Optional, Tuple

from . import events, host_sessions, push
from .profile_scope import profile_scope
from .sessions import chat_session
from .store import db_path

logger = logging.getLogger(__name__)

# How often a stream looks for changes made in other processes, how often it pings so proxies and
# tunnels keep it open (Cloudflare cuts a quiet one at 100 s, nginx at 60 s), how often it looks at
# cron, how often a watched session's title is read, and how long after a session moves it is
# watched: Hermes titles a chat in the background, at its own pace.
TICK_SECONDS = 2
PING_SECONDS = 20
CRON_SECONDS = 4
TITLE_WATCH_SECONDS = 90
TITLE_TICK_SECONDS = 2
# How often the profile's settings file is looked at. A setting written by the CLI or another Hermes
# has no hook here at all, so the settings reader below watches the file's stamp instead; a stat on a
# tick costs nothing beside the write it notices (ADR 0164).
CONFIG_TICK_SECONDS = 2
CRON_JOB_FIELDS = (
    "id",
    "name",
    "schedule",
    "enabled",
    "state",
    "next_run_at",
    "last_run_at",
    "last_status",
    "last_error",
)

# One fingerprint per profile, shared by every stream open on it: [read at, fingerprint].
_cron: Dict[str, List[Any]] = {}

# The feature `/info` advertises on the default profile alone, so an app knows the host has a stream
# that covers every profile it serves (ADR 0369).
HOST_FEATURE = "host_events"

# The title and settings readers already started for a served home, kept for the plugin's life:
# {store path: tasks}. One reader covers every stream open on this host.
_profile_watchers: Dict[str, List["asyncio.Task[None]"]] = {}

# The titles watched per store, for the plugin's life: {path: {"sessions": {id: {title, until}}}}.
# It arms itself off the events ledger, not off a connection: Hermes titles a chat in the background,
# after the device that sent the turn has put the app away as often as not, so a watcher that lived
# inside a stream lost that case. Noted into the ledger, every open stream sends the title within a
# tick, and a device that was away reads it from its own cursor when it returns.
_title_watchers: Dict[str, Dict[str, Any]] = {}


def _cron_mark() -> Any:
    """Changes whenever a job or one of its recent runs does. None without cron."""
    try:
        from cron.executions import list_executions
        from cron.jobs import list_jobs
    except ImportError:
        return None
    jobs = [{field: job.get(field) for field in CRON_JOB_FIELDS} for job in list_jobs(include_disabled=True)]
    runs = [
        (row.get("id"), row.get("status"), row.get("delivery_outcome"))
        for row in list_executions(limit=20)
    ]
    return json.dumps([jobs, runs], sort_keys=True, default=str)


async def cron_mark(profile: str) -> Any:
    """The profile's fingerprint, read at most once per interval however many streams ask."""
    now = time.monotonic()
    cached = _cron.get(profile)
    if cached and now - cached[0] < CRON_SECONDS / 2:
        return cached[1]
    mark = await asyncio.to_thread(_cron_mark)
    _cron[profile] = [now, mark]
    return mark


async def _title_of(db: Any, session_id: str) -> Optional[str]:
    """The session's title, or None when it couldn't be read — which is not a title change."""
    get = getattr(db, "get_session_title", None)
    if not callable(get):
        return None
    try:
        return await asyncio.to_thread(get, session_id)
    except Exception:
        logger.debug("gots: couldn't read a session's title", exc_info=True)
        return None


def watch_titles(path: Path, db: Any, home: Path) -> "asyncio.Task[None]":
    """Starts this store's title reader; the plugin keeps one running for its life.

    The start is stamped here, not in the reader, so a session that moves the moment the plugin
    comes up is watched: only the rows written from now on are armed, and the ledger's history —
    a restart's hour of rows, whose titles landed long ago — is left alone.
    """
    return asyncio.ensure_future(_read_titles(path, db, home, int(time.time() * 1000)))


async def _read_titles(path: Path, db: Any, home: Path, since: int) -> None:
    """Notes the title of every session that moves on this store after ``since``."""
    record = _title_watchers.setdefault(str(path), {"sessions": {}})
    sessions: Dict[str, Dict[str, Any]] = record["sessions"]
    # Session -> the chat it started as, which is the id the app knows a chat by.
    roots: Dict[str, str] = {}
    cursor = await asyncio.to_thread(events.tail_before, path, since)
    while True:
        try:
            rows, _gap = await asyncio.to_thread(events.read_since, path, cursor)
            if rows:
                cursor = rows[-1]["id"]
            for row in rows:
                if row["kind"] == "session" and row["session_id"]:
                    # Compression moves a chat on to a child session, and the title follows the
                    # chat: the event has to name the session the app knows it by, or its
                    # `title` frame matches no chat at all.
                    chat = await asyncio.to_thread(chat_session, home, row["session_id"], roots)
                    until = time.monotonic() + TITLE_WATCH_SECONDS
                    sessions.setdefault(chat, {"title": None, "until": until})
                    sessions[chat]["until"] = until
            now = time.monotonic()
            for session_id in [one for one, watch in sessions.items() if now > watch["until"]]:
                del sessions[session_id]
            titles = await asyncio.gather(*(_title_of(db, one) for one in sessions))
            for session_id, title in zip(list(sessions), titles):
                if title is None:
                    continue
                watch = sessions[session_id]
                if watch["title"] is None:
                    watch["title"] = title
                elif title != watch["title"]:
                    events.note("title", session_id, path, True)
                    # A later title comes with the turn that caused it, which arms a new watch.
                    del sessions[session_id]
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.debug("gots: a title watch failed a pass", exc_info=True)
        await asyncio.sleep(TITLE_TICK_SECONDS)


def config_mark(home: Path) -> Optional[Tuple[int, int]]:
    """The profile's ``config.yaml`` as a stamp: its size, and the moment its contents last changed.

    Nothing more is read. A settings file is written by processes with no hook into this one — the
    CLI, another Hermes — so a stat is all the answer there is, and a stamp that moves is a change.
    """
    try:
        stat = (home / "config.yaml").stat()
    except OSError:
        return None
    return (stat.st_size, stat.st_mtime_ns)


def watch_config(path: Path, home: Path) -> "asyncio.Task[None]":
    """Starts this store's settings reader; the plugin keeps one running for its life.

    A speech setting decides whether the app's composer offers a mic, and the plugin's own routes
    note their writes as they make them. This is the other writer — the CLI, another process — which
    no hook sees: the file is stamped on a tick, and a moved stamp becomes a row like any other, so a
    device that was away reads it back from its cursor (ADR 0164).
    """
    return asyncio.ensure_future(_read_config(path, home))


async def _read_config(path: Path, home: Path) -> None:
    """Notes a settings change whenever the profile's file is written by something else."""
    mark = await asyncio.to_thread(config_mark, home)
    while True:
        await asyncio.sleep(CONFIG_TICK_SECONDS)
        try:
            latest = await asyncio.to_thread(config_mark, home)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.debug("gots: a settings read failed a pass", exc_info=True)
            continue
        if latest == mark:
            continue
        mark = latest
        # Not throttled: two writes inside the ledger's quarter-second would otherwise be one event,
        # and the app would read the state between them and hear nothing of the second.
        events.note("settings", path=path, force=True)


class PassRead(NamedTuple):
    """One read of a profile's ledger: its cursor now, whether it reset, and what changed."""

    cursor: int
    reset: bool
    changed: List[Tuple[str, Optional[str]]]


class ProfilePass:
    """One profile's change pass: its ledger read, session walk, cron stamp and its watchers.

    The per-profile stream runs one of these; the host stream runs one for each profile it serves
    (ADR 0369).
    """

    def __init__(self, path: Path, profile: str, home: Path) -> None:
        self.path = path
        self.profile = profile
        self.home = home
        self.cursor: Optional[int] = None
        # Session -> the chat it started as, which is the id the app knows a chat by.
        self.chat_sessions: Dict[str, str] = {}
        self.cron: Any = None
        self.cron_checked = 0.0

    def start_watchers(self, db: Any = None) -> List["asyncio.Task[None]"]:
        """Starts this profile's title and settings readers and hands back their tasks."""
        tasks: List["asyncio.Task[None]"] = []
        if db is not None:
            tasks.append(watch_titles(self.path, db, self.home))
        tasks.append(watch_config(self.path, self.home))
        return tasks

    def start_once(self, db: Any = None) -> List["asyncio.Task[None]"]:
        """Starts this profile's readers once for the plugin, in its home's scope."""
        key = str(self.path)
        if key in _profile_watchers:
            return []
        with profile_scope(self.home):
            tasks = self.start_watchers(db)
        _profile_watchers[key] = tasks
        return tasks

    async def open(self) -> int:
        """Opens this pass at the ledger's newest row."""
        if self.cursor is None:
            self.cursor = await asyncio.to_thread(events.latest, self.path)
        return self.cursor

    async def stamp_cron(self) -> None:
        """Reads the cron fingerprint this pass compares its later checks against."""
        try:
            with profile_scope(self.home):
                self.cron = await cron_mark(self.profile)
        except Exception:
            self.cron = None
        self.cron_checked = asyncio.get_running_loop().time()

    async def read(self) -> PassRead:
        """Reads the ledger after its cursor and walks each changed session to its chat."""
        if self.cursor is None:
            self.cursor = await asyncio.to_thread(events.latest, self.path)
        rows, gap = await asyncio.to_thread(events.read_since, self.path, self.cursor)
        if gap:
            self.cursor = await asyncio.to_thread(events.latest, self.path)
            return PassRead(self.cursor, True, [])
        if not rows:
            return PassRead(self.cursor, False, [])
        self.cursor = rows[-1]["id"]
        changed: List[Tuple[str, Optional[str]]] = []
        for row in rows:
            session_id = row["session_id"]
            # Runs name the Hermes session of the run, which the app matches itself.
            if session_id and row["kind"] == "session":
                session_id = await self.session_root(session_id)
            if (row["kind"], session_id) not in changed:
                changed.append((row["kind"], session_id))
        return PassRead(self.cursor, False, changed)

    async def session_root(self, session_id: str) -> str:
        """The chat a session started as, cached for this pass; a failed walk keeps its id."""
        if session_id not in self.chat_sessions:
            try:
                self.chat_sessions[session_id] = await asyncio.to_thread(
                    chat_session, self.home, session_id
                )
            except Exception:
                logger.debug("gots: couldn't follow session %s", session_id, exc_info=True)
                return session_id
        return self.chat_sessions[session_id]

    async def cron_changed(self, now: float) -> bool:
        """Whether the cron fingerprint moved since the last check, at most once an interval."""
        if now - self.cron_checked < CRON_SECONDS:
            return False
        self.cron_checked = now
        try:
            with profile_scope(self.home):
                latest = await cron_mark(self.profile)
        except Exception:
            latest = self.cron
        if latest == self.cron:
            return False
        self.cron = latest
        return True


def sse_headers(adapter: Any, request: Any) -> Dict[str, str]:
    # The CORS middleware only touches a response after its handler returns, by which time a stream
    # has long sent its head, so CORS goes in up front.
    own = getattr(adapter, "_sse_headers", None)
    if callable(own):
        return own(request)
    headers = {"Content-Type": "text/event-stream", "Cache-Control": "no-cache", "X-Accel-Buffering": "no"}
    cors = getattr(adapter, "_cors_headers_for_origin", None)
    if callable(cors):
        headers.update(cors(request.headers.get("Origin", "")) or {})
    return headers


async def serve(
    web: Any,
    request: Any,
    headers: Dict[str, str],
    path: Path,
    profile: str,
    home: Path,
    cursor: Optional[int],
    version: str,
    device: Optional[str] = None,
) -> Any:
    response = web.StreamResponse(status=200, headers=headers)
    await response.prepare(request)
    loop = asyncio.get_running_loop()
    wake = asyncio.Event()
    events.subscribe(loop, wake)
    profile_pass = ProfilePass(path, profile, home)
    profile_pass.cursor = cursor

    async def send(kind: str, data: Dict[str, Any]) -> None:
        await response.write(f"event: {kind}\ndata: {json.dumps(data)}\n\n".encode())

    # A device with a stream open has the app on screen, so it isn't sent pushes.
    presence = push.watching(path, device) if device else None
    if presence:
        presence.__enter__()
    try:
        cursor = await profile_pass.open()
        await send("hello", {"cursor": cursor, "version": version})
        await profile_pass.stamp_cron()
        pinged = loop.time()
        while True:
            # A client that hung up is found out here rather than at the next ping, so a device
            # that closed the app is sent pushes again within a tick.
            transport = request.transport
            if transport is None or transport.is_closing():
                break
            # Cleared before reading, so a change noted while this pass runs wakes the next.
            wake.clear()
            read = await profile_pass.read()
            if read.reset:
                await send("reset", {"cursor": read.cursor})
            for kind, session_id in read.changed:
                await send(
                    kind,
                    {"cursor": read.cursor, **({"session_id": session_id} if session_id else {})},
                )
            if await profile_pass.cron_changed(loop.time()):
                await send("cron", {})
            if loop.time() - pinged >= PING_SECONDS:
                pinged = loop.time()
                await response.write(b": ping\n\n")
            try:
                await asyncio.wait_for(wake.wait(), timeout=TICK_SECONDS)
            except asyncio.TimeoutError:
                pass
    except (ConnectionResetError, ConnectionError):
        # The app went away (backgrounded, offline); it resumes from its cursor.
        pass
    finally:
        events.unsubscribe(loop, wake)
        if presence:
            presence.__exit__(None, None, None)
    return response


def encode_host_since(cursors: Dict[str, int]) -> str:
    """One opaque token holding one cursor per profile, for the host stream's ``since``."""
    payload = {str(name): int(cursor) for name, cursor in cursors.items()}
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def decode_host_since(token: Optional[Any]) -> Dict[str, int]:
    """The cursor map a host stream's ``since`` token carries; ValueError for anything else."""
    if token is None or token == "":
        return {}
    if not isinstance(token, str):
        raise ValueError("since must be a host cursor token")
    padded = token + "=" * (-len(token) % 4)
    try:
        raw = base64.urlsafe_b64decode(padded.encode("ascii"))
        parsed = json.loads(raw.decode("utf-8"))
    except (binascii.Error, ValueError, UnicodeError):
        raise ValueError("since must be a host cursor token") from None
    if not isinstance(parsed, dict):
        raise ValueError("since must be a host cursor token")
    cursors: Dict[str, int] = {}
    for name, cursor in parsed.items():
        if (
            not isinstance(name, str)
            or not name
            or isinstance(cursor, bool)
            or not isinstance(cursor, int)
            or cursor < 0
        ):
            raise ValueError("since must be a host cursor token")
        cursors[name] = cursor
    return cursors


async def serve_host(
    web: Any,
    request: Any,
    headers: Dict[str, str],
    profiles: List[Tuple[str, Path]],
    since: Optional[Dict[str, int]],
    version: str,
    adapter: Any = None,
    device: Optional[str] = None,
) -> Any:
    """Serves one change stream for every profile this host runs (ADR 0369).

    Each served home's own ledger is read after its own cursor; a frame names its profile slug, the
    cursor and an optional session id. One opaque token carries every profile's cursor, and a gap
    resets only the profile whose rows fell out of its table.
    """
    response = web.StreamResponse(status=200, headers=headers)
    await response.prepare(request)
    loop = asyncio.get_running_loop()
    wake = asyncio.Event()
    events.subscribe(loop, wake)

    passes: List[Tuple[str, Path, ProfilePass]] = []
    for slug, home in profiles:
        path = db_path(home)
        profile_pass = ProfilePass(path, slug, home)
        if since and slug in since:
            profile_pass.cursor = since[slug]
        passes.append((slug, path, profile_pass))

    cursors: Dict[str, int] = {}
    watches = [push.watching(path, device) for _, path, _ in passes] if device else []
    for watch in watches:
        watch.__enter__()

    async def send(kind: str, data: Dict[str, Any]) -> None:
        await response.write(f"event: {kind}\ndata: {json.dumps(data)}\n\n".encode())

    try:
        for _slug, _path, profile_pass in passes:
            with profile_scope(profile_pass.home):
                db = await host_sessions.open_async(adapter) if adapter is not None else None
            profile_pass.start_once(db)
        for slug, _path, profile_pass in passes:
            cursors[slug] = await profile_pass.open()
        await send(
            "hello",
            {
                "version": version,
                "profiles": [slug for slug, _, _ in passes],
                "cursors": cursors,
                "since": encode_host_since(cursors),
            },
        )
        for _slug, _path, profile_pass in passes:
            await profile_pass.stamp_cron()
        pinged = loop.time()
        while True:
            # A client that hung up is found out here rather than at the next ping, so a device
            # that closed the app is sent pushes again within a tick.
            transport = request.transport
            if transport is None or transport.is_closing():
                break
            # Cleared before reading, so a change noted while this pass runs wakes the next.
            wake.clear()
            for slug, _path, profile_pass in passes:
                try:
                    read = await profile_pass.read()
                except Exception:
                    logger.debug("gots: host stream couldn't read %s", slug, exc_info=True)
                    continue
                if read.reset:
                    cursors[slug] = read.cursor
                    await send(
                        "reset",
                        {
                            "profile": slug,
                            "cursor": read.cursor,
                            "since": encode_host_since(cursors),
                        },
                    )
                for kind, session_id in read.changed:
                    cursors[slug] = read.cursor
                    await send(
                        kind,
                        {
                            "profile": slug,
                            "cursor": read.cursor,
                            **({"session_id": session_id} if session_id else {}),
                            "since": encode_host_since(cursors),
                        },
                    )
            for slug, _path, profile_pass in passes:
                try:
                    changed = await profile_pass.cron_changed(loop.time())
                except Exception:
                    logger.debug("gots: host stream couldn't check cron for %s", slug, exc_info=True)
                    changed = False
                if changed:
                    cursors[slug] = (
                        profile_pass.cursor
                        if profile_pass.cursor is not None
                        else cursors.get(slug, 0)
                    )
                    await send(
                        "cron",
                        {
                            "profile": slug,
                            "cursor": cursors[slug],
                            "since": encode_host_since(cursors),
                        },
                    )
            if loop.time() - pinged >= PING_SECONDS:
                pinged = loop.time()
                await response.write(b": ping\n\n")
            try:
                await asyncio.wait_for(wake.wait(), timeout=TICK_SECONDS)
            except asyncio.TimeoutError:
                pass
    except (ConnectionResetError, ConnectionError):
        # The app went away (backgrounded, offline); it resumes from its cursor.
        pass
    finally:
        events.unsubscribe(loop, wake)
        for watch in watches:
            watch.__exit__(None, None, None)
    return response
