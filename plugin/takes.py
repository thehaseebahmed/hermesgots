"""Takes (``take``): a capture the charm drained, heard into words on its bot's host.

One press on the charm's A is one take. The phone drains it over the charm's own link, muxes its
frames into one Ogg Opus file (``ogg-opus.ts``) and posts that file here with the instant it was
spoken, the phone's offset and its length. The host keeps the bytes under
``$HERMES_HOME/plugin-data/gots/takes/<id>/`` and hears them with the speech model ``dictation.py``
already uses — the take's own route, so a host hearing dictation on a cloud provider hears takes
there too — and the audio goes the moment its words land, since nothing reads it again (re-hearing a
take is a non-goal of the plan this was built for).

The entry is the row and the words are its own; the bot's reading of them is the row's too — one
call's answered shape (``take_reading.py``) — and a day note is the rows whose own clock and offset
put them on that day (``day_entries``), read by the app one day at a time. Nine rules hold here:

- **A take posted twice is one entry.** The audio's own digest names it, so the phone's one retry
  after an answer it never got finds the row the first post made rather than filing a second.
- **The file is a take's length.** A phone that says a length the audio doesn't have is refused, and
  a take posted with none is filed at the length its frames count.
- **No clock is no 1970, and the row says whose clock it was.** An instant of 0 is one the charm
  never stamped, and the phone stamps those at the drain, saying so in ``stamped`` (``takes.ts``).
  A take that carries the charm's own instant says the opposite, and one that reaches here with no
  instant at all is stamped on arrival — so ``stamped`` is always whether this row's ``at`` is a
  phone's clock rather than a charm's.
- **A take is read once.** The reading lands on the row as the words do, and a model that answered
  nothing still leaves the entry ``read``: asking again is a second call for an answer already given.
- **A user to-do is added by one run of the bot, and its act keeps what became of it.** As the
  reading lands, the act is written ``adding`` with the run it is about to post — on the bot's one
  ``charm-user-todos`` session, the take's id as its key — and only then is that run posted. The run
  adds the item with whatever to-do app the bot has and reports through ``charm_todo_add``, where it
  went or why it didn't; an act still ``adding`` past its deadline reads as failed at read time,
  since nothing retries.
- **A bot to-do waits for one tap, and the tap makes its session.** It is held ``waiting`` exactly
  as a mission is, and the one ``BEGIN IMMEDIATE`` claim spends whichever kind is waiting, so two
  taps cannot both start it. The tap that wins mints one chat titled with the act's words and posts
  one run on a session derived from the take and the act, with the request's own key, so a tap tried
  again is one session; the act keeps that session, and a post that failed un-spends it.
- **A bot to-do's card follows its session, and the word is read, never kept.** A run in flight
  reads ``working``, one held on the reader's answer ``waiting``, one that ended without completing
  ``stopped``, and a session behind a completed run ``done`` — asked of the host once for the whole
  day, so the day read stays one read of a screen opened often, and left without a word where the
  host cannot answer rather than failing the day.
- **A day is the entry's own, and never a stored key.** ``day_entries`` filters by ``day(at, offset)``
  over each row rather than by a column, so an entry cannot be listed on a day its own clock would not
  put it on — the rule the app keeps too, and the one that lets a reader move zone without moving a
  take.
- **A day's header is asked for, and held until the day changes.** ``header`` writes two sentences over
  a day's entries with one call, keeps them in ``take_days`` beside the newest ``updated_at`` of the
  entries they were written from, and answers those same sentences to a second ask inside an unchanged
  day — so asking again costs nothing until an entry on that day moves.

Every Hermes internal here is read the way ``meetings.py`` reads it, so one that moves costs a take
its hearing and nothing else.
"""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import json
import logging
import re
import shutil
import sqlite3
import threading
import urllib.parse
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional, Tuple

from . import chats, dictation, meetings, outbox, take_reading, tools_common
from .store import home_of, now_ms, open_rows

logger = logging.getLogger(__name__)

# The granule counts 48 kHz samples and a capture's frame is 20 ms of them, whichever rate it was
# encoded at; a phone's stated length is the frames' own unless it is out by more than one.
GRANULE_RATE = 48000
FRAME_MS = 20
# A take is at most two minutes of 16 kbps Opus — forty bytes a 20 ms frame, muxed a page of fifty
# frames with the page's own header and a lacing byte each. This is the file one can be; a body past
# it is no take this phone makes, and the refusal is this host's rather than the decoder's.
MAX_SECONDS = 120
MAX_FRAMES = MAX_SECONDS * 1000 // FRAME_MS
PAGE_FRAMES = 50
MAX_BYTES = MAX_FRAMES * 40 + (MAX_FRAMES // PAGE_FRAMES) * (27 + PAGE_FRAMES) + 4096
# The take's one file, named for what it is: the host hands the decoder a path, and the suffix is how
# the decoder knows what it is reading.
TAKE = "take.ogg"
# A body that isn't the file the phone muxed: one sentence, since there is one thing to send again.
NOT_OGG = "The body isn't an Ogg Opus file."
# The entry's states: hearing while the model works, heard once its words are on the row, read once
# the bot's one reading of those words has landed — whether it found something or nothing.
HEARING = "hearing"
HEARD = "heard"
READ = "read"

# The bot's one session a user to-do is added in, and the title its chat record carries: a take read
# on this host posts its add there, whether the take belongs to this session or not, and the report
# tool answers inside it and nowhere else.
SESSION = "charm-user-todos"
SESSION_TITLE = "Charm: User Todos"
# A user to-do's own states, kept on the act: `adding` while the run it posted works, `added` once
# the report says where the item went, and `failed` with the one line that says why it didn't.
ADDING = "adding"
ADDED = "added"
FAILED = "failed"
# The four words a bot to-do's card says about the session its tap made. They are derived on every
# read from the host's own run state: a run in flight is `working`, one held on the reader's answer
# is `waiting`, a run that ended without completing is `stopped` — never `done` over work that did
# not happen — and a session with nothing in flight behind a run that completed is `done`. A
# terminal word is the one thing kept (`ENDED` below), since a terminal run never changes.
WORKING = "working"
ON_HOLD = "waiting"
STOPPED = "stopped"
DONE = "done"
# A terminal word, kept on the act the first time a read derives it: the host's live run table
# forgets a finished run after an hour, but the work really did finish and a terminal run never
# changes. It is a field of its own, never `state`, because `state` is the session's word as the
# host answers it now — a later turn in the same session is still read live and wins over this.
ENDED = "ended"
KEPT = (DONE, STOPPED)
# The run statuses behind those words, as `/v1/runs` spells them: the queue's own two sets, with the
# one status only a take's card reads — a run that errored is lost, though nothing stops for it.
RUNNING = outbox.ACTIVE
LOST = outbox.STOPPED | {"error"}
COMPLETED = {"completed"}
# The status line is the card's, and 64 characters is what one holds. The title and description are
# drawn in full, so they are kept whole; an error's line is the card's too, and is cut the same way.
MAX_WHERE = 64
MAX_ERROR = 64
# TEN MINUTES for a take's add to report, and no timer anywhere: a read answers an act still `adding`
# past this as failed, so there is no clock to keep, no thread to watch, and an answer that lands
# late still lands, since the store still holds the act `adding`.
ADD_DEADLINE_MS = 10 * 60 * 1000
# What a card says when nothing answered in time: one short line, as a failure's is.
DEADLINE_LINE = "The bot didn't answer in time."
# The kinds of act a reading holds as a proposal until the reader's tap: a mission and a bot to-do,
# both rows of the reading's table that wait. The tap spends whichever one is waiting.
WAITING = tuple(kind for kind, row in take_reading.KINDS.items() if row.waits)

# The one tool an add's run carries: how it says where the item went, or why it didn't.
TOOL = "charm_todo_add"
SCHEMA = {
    "name": TOOL,
    "description": (
        "Adding a take's to-do only: reports where the item went in the reader's own to-do app, "
        "with its title, description, id and url — or one short line saying why it wasn't added. "
        "Call it once, at the end, and never answer in prose."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "take": {"type": "string", "description": "The take's id, as these instructions gave it."},
            "where": {
                "type": "string",
                "description": "The app the item went into, named as that app names itself, 64 characters or fewer.",
            },
            "title": {"type": "string", "description": "The item's title, as the app holds it."},
            "description": {"type": "string", "description": "The item's description, as the app holds it."},
            "id": {"type": "string", "description": "The id the app gave the item."},
            "url": {"type": "string", "description": "The item's http(s) address in the app, when it has one."},
            "error": {
                "type": "string",
                "description": "Why the item wasn't added, in one short line — instead of an answer.",
            },
        },
        "required": ["take"],
    },
}
# What the run is told: the item goes into the reader's own app with whatever the bot has, and the
# answer is the tool's call, never the run's last words.
ADD_INSTRUCTIONS = (
    "You are adding one item to the reader's own to-do app, not talking to them. Add the item with "
    "whatever to-do or task tool you have on this host, using the words below as they are. Then "
    "report where it went by calling charm_todo_add: take '{take}', where (the app's own name, 64 "
    "characters or fewer), title, description, the id the app gave the item, and its url when the "
    "app has one. If you have no to-do tool, or adding the item failed, call charm_todo_add with "
    "take '{take}' and error — one short line saying why. Never answer in prose: the reader reads "
    "the card, not this chat."
)

# The API server adapter, kept by wire() so a take can be heard inside the profile that owns it.
adapter: Any = None
# The hears in flight, so one entry's take is never decoded twice at once.
_lock = threading.Lock()
_running: set = set()
# The stores whose interrupted hearings have been picked up, so a start resumes each one once.
_resumed: set = set()


class TakeError(Exception):
    def __init__(self, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.status = status


def wire(api_adapter: Any) -> bool:
    """Keeps the adapter, and gives the report tool to the one chat a take's add runs in.

    The report is offered to the chat, not to one session id: compression moves a chat on to a child
    session, and the run Hermes builds for it is keyed on the tip (`sessions.chat_session`).
    """
    global adapter
    adapter = api_adapter
    return tools_common.wire_tool(
        api_adapter, TOOL, SCHEMA, TOOL, when=lambda session: _chat_root(session) == SESSION
    )


def _chat_root(session: Optional[str], home: Optional[Path] = None) -> Optional[str]:
    """The chat a session's turn belongs to: its compression root, or the id itself."""
    from . import sessions

    if not session:
        return None
    try:
        if home is None:
            _, home = sessions._paths()
        return sessions.chat_session(home, session, {})
    except Exception:
        logger.debug("gots: couldn't walk %s to its chat", session, exc_info=True)
        return session


def register(plugin_ctx: Any) -> bool:
    """Registers the report tool, which the plugin's own toolset carries as well as the wire above."""
    register_tool = getattr(plugin_ctx, "register_tool", None)
    if not callable(register_tool):
        return False
    try:
        return register_tool(
            name=TOOL, toolset="gots", schema=SCHEMA, handler=handle, emoji="✅"
        ) is not False
    except Exception:
        logger.warning("gots: couldn't register the charm_todo_add tool", exc_info=True)
        return False


def _scope(profile: Optional[str]):
    enter = getattr(adapter, "_profile_scope", None)
    if not callable(enter):
        return contextlib.nullcontext()
    try:
        return enter(profile)
    except Exception:
        logger.debug("gots: couldn't enter profile %s", profile, exc_info=True)
        return contextlib.nullcontext()


def folder(path: Path, take_id: str) -> Path:
    return path.parent / "takes" / take_id


def hearable() -> Optional[str]:
    """Why this host can't hear a take, else None: a take posted to it could not become words."""
    return meetings.available()


def available() -> Optional[str]:
    """Why this host can't hold a take, else None: it must hear one and write a reading of it.

    The hearing is the take's (``dictation.py``'s speech model) and the writing is the reading a later
    step makes of the words, with the profile's own model — the same pair ``meetings`` needs. A host
    missing either draws the day note's one refusal rather than an empty day.
    """
    return hearable() or meetings.no_notes()


def _outcome(act: Dict[str, Any], now: int) -> Dict[str, Any]:
    """One act as a read draws it: one still `adding` past its deadline is a failure, said here.

    The deadline is read and never written (`ADD_DEADLINE_MS`): a day read long after a run went
    quiet answers the true line, and the act it answers to is still `adding` in the store, so a
    report that lands late still lands.
    """
    if act.get("state") != ADDING:
        return act
    started = act.get("started_at")
    # An act with no clock is no act anything is still working on, so nothing is left saying
    # `adding` for ever.
    if not isinstance(started, int) or now - started >= ADD_DEADLINE_MS:
        return {**act, "state": FAILED, "error": DEADLINE_LINE}
    return act


def _view(row: sqlite3.Row) -> Dict[str, Any]:
    reading = json.loads(row["reading"]) if row["reading"] else None
    if isinstance(reading, dict):
        now = now_ms()
        reading = {
            **reading,
            "acts": [
                _outcome(act, now) if isinstance(act, dict) else act
                for act in reading.get("acts") or []
            ],
        }
    return {
        "id": row["id"],
        "at": row["at"],
        "offset": row["offset"],
        "ms": row["ms"],
        "stamped": bool(row["stamped"]),
        "state": row["state"],
        "transcript": row["transcript"],
        "reading": reading,
        "error": row["error"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def _acts_of(entry: Dict[str, Any]) -> List[Any]:
    """The acts one entry's reading named, or nothing where it has no reading to draw."""
    reading = entry.get("reading")
    acts = reading.get("acts") if isinstance(reading, dict) else None
    return acts if isinstance(acts, list) else []


def _bot_sessions(entries: List[Dict[str, Any]]) -> set:
    """Every session a day's bot to-dos made, for the one ask the read makes of the host."""
    return {
        act["session"]
        for entry in entries
        for act in _acts_of(entry)
        if isinstance(act, dict)
        and act.get("kind") == take_reading.BOT_TODO
        and isinstance(act.get("session"), str)
        and act["session"]
    }


def _run_started(run: Dict[str, Any]) -> float:
    """When a run began, as the host stamps it: the newest run of a session is the one to read.

    The conversion is inside the try, so a stamp the run doesn't carry — or carries as words — falls
    through to the one it does; outside it, a missing field would read as 0.0 and win nothing.
    """
    for field in ("created_at", "updated_at"):
        try:
            return float(run.get(field))
        except (TypeError, ValueError):
            continue
    return 0.0


def _ended(entries: List[Dict[str, Any]], session: str) -> Optional[str]:
    """The terminal word a day's act for this session already kept, or None where it kept none."""
    for entry in entries:
        for act in _acts_of(entry):
            if isinstance(act, dict) and act.get("session") == session and act.get(ENDED):
                return act[ENDED]
    return None


def _session_words(entries: List[Dict[str, Any]], path: Path) -> Dict[str, str]:
    """Each bot to-do's session as the host answers it now: one state word, derived and never kept.

    The day read is opened often — every visit to the Charm, every step of its stepper, the re-read
    after a tap — so the day's sessions are asked about once, in one read of the host's run table
    and one of its waits, rather than once per act; a day holding no tapped bot to-do asks nothing
    at all. The waits are asked the way `/runs/live` asks them: a question is a pending control on
    a run whose status is still `running`, so `sessions.prompts` is what finds it and `asked=` is
    what carries it into `sessions.waiting`.

    A host that can't answer any of it — no run table, no store, a read that raised — leaves every
    act without a word: the honest degradation, because the two reads are one answer (a run that
    looks in flight may be held on a question, which only the wait read knows), and a guessed word
    would claim work the day cannot see.

    A host that answers with no run at all is not the same case: the live table forgets a finished
    run after an hour, so the act's own terminal word (`ENDED`) is the last truth there is.
    """
    from . import outbox, sessions

    ids = _bot_sessions(entries)
    if not ids or adapter is None:
        return {}
    home = home_of(path)
    roots: Dict[str, str] = {}
    try:
        runs = [
            run
            for run in outbox.session_runs(adapter, ids)
            if isinstance(run, dict) and run.get("session_id") in ids
        ]
        # The runs each chat is held on, keyed by the chat rather than its compression tip, exactly
        # as `/runs/live` hands them to `waiting`.
        run_ids = {
            sessions.chat_session(home, str(run["session_id"]), roots): str(run["run_id"])
            for run in runs
            if isinstance(run.get("run_id"), str) and run.get("run_id")
            and isinstance(run.get("session_id"), str)
        }
        asked = sessions.prompts(adapter, run_ids)
        held = sessions.waiting(adapter, path, home, roots=roots, asked=asked)
    except Exception:
        logger.debug("gots: couldn't read a bot to-do's session", exc_info=True)
        return {}
    words: Dict[str, str] = {}
    for session in ids:
        # A hold is the host's own word for it, whichever status its run carries: Hermes never sets
        # a question on the run's status, so `waiting` is asked rather than read off the table.
        if session in held:
            words[session] = ON_HOLD
            continue
        theirs = [run for run in runs if run.get("session_id") == session]
        if any(run.get("status") in RUNNING for run in theirs):
            words[session] = WORKING
            continue
        # The newest run is the last the host lists where two share a stamp (or carry none): a
        # failed run after a completed one must not lose to the older run on that tie.
        newest = max(
            enumerate(theirs), key=lambda pair: (_run_started(pair[1]), pair[0]), default=None
        )
        if newest is None:
            # The host answered and knows no run for this session: the swept terminal word is the
            # only truth left, and it is the work's own.
            kept = _ended(entries, session)
            if kept:
                words[session] = kept
            continue
        last = newest[1]
        if last.get("status") in LOST:
            words[session] = STOPPED
        elif last.get("status") in COMPLETED:
            words[session] = DONE
    return words


def _with_words(entries: List[Dict[str, Any]], path: Path) -> List[Dict[str, Any]]:
    """The day's entries with each bot to-do carrying the state word its session answered.

    A terminal word is kept on the act the first time it is derived (`ENDED`), so the day answers
    it after the host's table has swept the run; a live word always wins over a kept one, since a
    later turn in the same session is work the card should follow.
    """
    words = _session_words(entries, path)
    if not words:
        return entries
    dressed = []
    for entry in entries:
        acts = _acts_of(entry)
        if acts:
            drawn = []
            for index, act in enumerate(acts):
                word = words.get(act.get("session")) if isinstance(act, dict) else None
                if word and act.get("kind") == take_reading.BOT_TODO:
                    act = {**act, "state": word}
                    if word in KEPT and act.get(ENDED) != word:
                        act[ENDED] = word
                        try:
                            _record(path, entry["id"], index, **{ENDED: word})
                        except Exception:
                            # A read never fails because the word couldn't be kept: the card still
                            # says what the host answered on this read.
                            logger.debug("gots: couldn't keep a terminal word", exc_info=True)
                drawn.append(act)
            entry = {**entry, "reading": {**entry["reading"], "acts": drawn}}
        dressed.append(entry)
    return dressed


# The only day key a note reads: a calendar date, which is what makes a day a day rather than a
# number of days since anything.
DAY_KEY = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def day_entries(
    path: Path, profile: Optional[str], key: Optional[str], *, words: bool = True
) -> List[Dict[str, Any]]:
    """One day note's takes, oldest above newest, each on the day its own clock puts it on.

    The day is not a column: it is ``day``'s answer over the row's instant and offset, so an entry
    can never be listed on a day its own clock would not put it on, and a phone that moves zone
    cannot move a take. A missing or malformed key is refused with the one shape a key has.

    Each bot to-do's session is asked about once for the whole day (``_session_words``), so the
    cards a day holds follow their runs without the read asking the host per act. ``words=False`` is
    that ask left out: a caller that reads the day's words and never its cards — the header — pays
    the host nothing.
    """
    if not key or not DAY_KEY.match(key):
        raise TakeError("day must be a date, as YYYY-MM-DD.")
    conn = open_rows(path)
    try:
        rows = conn.execute(
            "SELECT * FROM take WHERE profile = ? ORDER BY at", (str(profile or ""),)
        ).fetchall()
    finally:
        conn.close()
    entries = [_view(row) for row in rows if day(row["at"], row["offset"]) == key]
    return _with_words(entries, path) if words else entries


# How many of the bot's chats a reading is offered to draft into; a list longer than a reading needs.
CHAT_CHOICES = 24


def day(at: int, offset: int) -> str:
    """The day note an instant belongs to: its own clock in its own offset, midnight to midnight."""
    moment = datetime.fromtimestamp(at, timezone.utc) + timedelta(minutes=offset)
    return moment.strftime("%Y-%m-%d")


def clock(at: int, offset: int) -> str:
    """The wall-clock time a take was spoken, in its own offset: 09:12."""
    return (datetime.fromtimestamp(at, timezone.utc) + timedelta(minutes=offset)).strftime("%H:%M")


def entry(path: Path, take_id: str) -> Optional[Dict[str, Any]]:
    conn = open_rows(path)
    try:
        row = conn.execute("SELECT * FROM take WHERE id = ?", (take_id,)).fetchone()
        return _with_words([_view(row)], path)[0] if row is not None else None
    finally:
        conn.close()


def profile_of(path: Path, take_id: str) -> Optional[str]:
    conn = open_rows(path)
    try:
        row = conn.execute("SELECT profile FROM take WHERE id = ?", (take_id,)).fetchone()
        return row["profile"] if row is not None else None
    finally:
        conn.close()


def _need(path: Path, take_id: str) -> Dict[str, Any]:
    found = entry(path, take_id)
    if found is None:
        raise TakeError("No such take.", 404)
    return found


def _exists(path: Path, take_id: str) -> None:
    """Refuses a take this store doesn't hold, and derives nothing else about it.

    ``_need`` answers the take as a day read draws it — its words, its reading and each bot to-do's
    session state, which is a read of the host. A route that only has to know the take is here, or
    that reads the row it needs inside its own transaction, asks this instead.
    """
    conn = open_rows(path)
    try:
        found = conn.execute("SELECT 1 FROM take WHERE id = ?", (take_id,)).fetchone()
    finally:
        conn.close()
    if found is None:
        raise TakeError("No such take.", 404)


def _whole(value: Any, field: str) -> Optional[int]:
    """The whole number in the address: None where there is none, a refusal for a bool or words."""
    if value is None or (isinstance(value, str) and not value.strip()):
        return None
    if isinstance(value, bool):
        raise TakeError(f"{field} must be a whole number.")
    try:
        return int(str(value).strip())
    except ValueError:
        raise TakeError(f"{field} must be a whole number.") from None


def _pages(data: bytes) -> Iterator[Tuple[int, bytes]]:
    """One Ogg file's pages, each with the granule it ends on and the body it carries."""
    at = 0
    while at < len(data):
        if data[at : at + 4] != b"OggS" or at + 27 > len(data):
            raise TakeError(NOT_OGG)
        granule = int.from_bytes(data[at + 6 : at + 14], "little", signed=True)
        count = data[at + 26]
        table = data[at + 27 : at + 27 + count]
        if len(table) < count:
            raise TakeError(NOT_OGG)
        size = sum(table)
        body = data[at + 27 + count : at + 27 + count + size]
        if len(body) < size:
            raise TakeError(NOT_OGG)
        yield granule, body
        at += 27 + count + size


def _length(data: bytes) -> int:
    """How long a take is, in ms, as its own pages count it: the granules past the pre-skip.

    Read off the file rather than taken from the phone, so a stated length can be held to it. A body
    that isn't an Ogg Opus file is refused here, before anything is written down.
    """
    pre_skip = 0
    last = 0
    pages = 0
    for granule, body in _pages(data):
        if pages == 0:
            if not body.startswith(b"OpusHead") or len(body) < 12:
                raise TakeError(NOT_OGG)
            pre_skip = int.from_bytes(body[10:12], "little")
        if granule >= 0:
            last = granule
        pages += 1
    if pages == 0:
        raise TakeError(NOT_OGG)
    return int(round(max(0, last - pre_skip) * 1000 / GRANULE_RATE))


def post(
    path: Path,
    profile: Optional[str],
    data: bytes,
    at: Any = None,
    offset: Any = None,
    ms: Any = None,
    stamped: Any = None,
) -> Dict[str, Any]:
    """Keeps one take as an entry at ``hearing`` — a post of the same audio is the entry it made.

    The times come off the address as the phone wrote them: ``at`` is the instant the take was spoken
    (0 for a charm that never had a clock), ``offset`` is the phone's own minutes east of UTC, and
    ``ms`` is the length the phone says, held to the length the take's own frames count.
    ``stamped`` is the phone saying the instant is its clock rather than a charm's.
    """
    if len(data) > MAX_BYTES:
        raise TakeError("The recording is too long.", 413)
    length = _length(data)
    reason = hearable()
    if reason:
        raise TakeError(reason, 501)
    when = _whole(at, "at")
    if when is None:
        raise TakeError("A take needs the instant it was spoken.")
    if when < 0:
        raise TakeError("A take can't have been spoken before 1970.")
    stated = _whole(ms, "ms")
    if stated is not None and abs(stated - length) > FRAME_MS:
        raise TakeError(f"The take is {length} ms long, not {stated}.")
    here = _whole(offset, "offset") or 0
    if not -840 <= here <= 840:
        raise TakeError("offset must be a time zone's minutes east of UTC.")

    digest = hashlib.sha256(data).hexdigest()
    take_id = f"r_{uuid.uuid4().hex[:16]}"
    # The phone stamps the takes no charm's clock could and says so (``stamped=1``, ``takes.ts``);
    # a take carrying the charm's own instant says so the other way. A phone older than that word
    # sends none, and an instant of 0 from it is still stamped here rather than filed at 1970.
    phone_stamped = _whole(stamped, "stamped")
    if phone_stamped not in (None, 0, 1):
        raise TakeError("stamped must be 0 or 1.")
    stamp = when == 0 or phone_stamped == 1
    now = now_ms()
    # A stamp is when the take landed, since no charm's clock said when it was spoken; a stamped take
    # the phone gave a clock keeps it, and the row says whose clock that was.
    instant = now // 1000 if when == 0 else when
    conn = open_rows(path)
    try:
        row = conn.execute("SELECT * FROM take WHERE digest = ?", (digest,)).fetchone()
        if row is not None:
            found = _view(row)
        else:
            try:
                conn.execute(
                    """INSERT INTO take (id, profile, at, offset, ms, stamped, state, digest,
                           created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        take_id,
                        str(profile or ""),
                        instant,
                        here,
                        length,
                        1 if stamp else 0,
                        HEARING,
                        digest,
                        now,
                        now,
                    ),
                )
            except sqlite3.IntegrityError:
                # Two requests for one take at once: the digest's index kept the first, and that one
                # is the entry both are answered with.
                row = conn.execute("SELECT * FROM take WHERE digest = ?", (digest,)).fetchone()
                found = _view(row)
            else:
                found = _view(
                    conn.execute("SELECT * FROM take WHERE id = ?", (take_id,)).fetchone()
                )
    finally:
        conn.close()
    # A take whose hearing failed is the phone's retry heard again: the row goes back to `hearing`
    # with the old reason cleared, so `hear` takes it rather than returning on a state it can't use.
    if found["state"] == HEARD and found["error"]:
        found = _back_to_hearing(path, found)
    if found["state"] == HEARING:
        where = folder(path, found["id"])
        where.mkdir(parents=True, exist_ok=True)
        (where / TAKE).write_bytes(data)
        # The hearing starts here rather than in the route: a take the host holds is one it hears,
        # and a post that found an entry still hearing asks for that hearing again — `spawn` is
        # idempotent, so the thread already running is the one that answers it.
        spawn(path, found["id"])
    return found


def _back_to_hearing(path: Path, found: Dict[str, Any]) -> Dict[str, Any]:
    """A row whose hearing ended in an error, at `hearing` again: the retry is its second try."""
    conn = open_rows(path)
    try:
        conn.execute(
            "UPDATE take SET state = ?, error = NULL, updated_at = ? WHERE id = ?",
            (HEARING, now_ms(), found["id"]),
        )
    finally:
        conn.close()
    found["state"], found["error"] = HEARING, None
    return found


def _reading(conn: sqlite3.Connection, take_id: str) -> Dict[str, Any]:
    """The reading one row holds, as the act that changes it reads it: no reading is an empty one."""
    row = conn.execute("SELECT reading FROM take WHERE id = ?", (take_id,)).fetchone()
    return json.loads(row["reading"]) if row["reading"] else {}


def _write_reading(
    conn: sqlite3.Connection,
    take_id: str,
    reading: Optional[Dict[str, Any]],
    *,
    state: Optional[str] = None,
) -> None:
    """Writes one row's reading — and its state, where the caller has one — as it now stands.

    Every change a reading takes lands here: the reading the model answered, the proposal a tap
    spends, and the outcome a mission's start records. A caller inside the tap's claim passes the
    connection holding that transaction, so its change and its claim are one write.
    """
    if state is None:
        conn.execute(
            "UPDATE take SET reading = ?, updated_at = ? WHERE id = ?",
            (json.dumps(reading), now_ms(), take_id),
        )
    else:
        conn.execute(
            "UPDATE take SET state = ?, reading = ?, updated_at = ? WHERE id = ?",
            (state, json.dumps(reading) if reading is not None else None, now_ms(), take_id),
        )


def _write_act(
    conn: sqlite3.Connection, take_id: str, reading: Dict[str, Any], at: int, **fields: Any
) -> None:
    """Changes one act of the row's reading as its caller left it, and writes the reading back.

    An index past the acts is a refusal rather than a write that changed nothing: every caller has
    just found the act it means at that place, so one that isn't there any more is a reading that
    moved under it, and answering success would leave the caller believing a change landed.
    """
    acts = reading.get("acts") or []
    if not 0 <= at < len(acts):
        raise TakeError("This take's act is no longer in its reading.", 409)
    acts[at].update(fields)
    _write_reading(conn, take_id, reading)


def act(
    path: Path, take_id: str, doing: str, authorization: Optional[str] = None
) -> Dict[str, Any]:
    """The one tap a waiting proposal takes: start the work it named, or put it down.

    A reading proposes at most one act that waits, of either kind — a mission or a bot to-do — and
    the tap claims it in one transaction, the reading rewritten only while the proposal still
    waits, so two taps at once cannot both spend it: the one that lost the claim finds nothing
    waiting and is a conflict. A mission is started the research feature's way, over the entry's
    own words and on the profile the entry was filed under. A bot to-do is a session of its own,
    minted and posted on it — with the request's key, ``authorization``, which a mission's tap has
    no use for. Dismissing either says the reader does not want it. Either way the proposal is
    spent, so a second tap is a conflict, never a second start.
    """
    if doing not in ("start", "dismiss"):
        raise TakeError("do must be start or dismiss.")
    _exists(path, take_id)
    profile = profile_of(path, take_id) or ""
    conn = open_rows(path)
    try:
        conn.execute("BEGIN IMMEDIATE")
        try:
            reading = _reading(conn, take_id)
            acts = reading.get("acts") or []
            at = next(
                (
                    index
                    for index, held in enumerate(acts)
                    if held.get("waiting") and held.get("kind") in WAITING
                ),
                None,
            )
            if at is None:
                raise TakeError("This take has nothing waiting for you.", 409)
            spent: Dict[str, Any] = {"waiting": False}
            if doing == "dismiss":
                spent["dismissed"] = True
            _write_act(conn, take_id, reading, at, **spent)
            conn.execute("COMMIT")
        except BaseException:
            if conn.in_transaction:
                conn.execute("ROLLBACK")
            raise
    finally:
        conn.close()
    if doing == "dismiss":
        return _need(path, take_id)
    if acts[at]["kind"] == take_reading.MISSION:
        # The mission is the feature's own record, made and started here rather than by the reading:
        # one call validated a reading, and the claim above is what let this tap spend.
        from . import research

        try:
            mission = research.create(path, profile, acts[at]["text"])
        except Exception:
            # A mission that never landed is no spend: the proposal waits again for a later tap.
            _record(path, take_id, at, waiting=True)
            raise
        research.spawn(path, mission["id"], profile)
        _record(path, take_id, at, mission=mission["id"])
    else:
        try:
            session = _begin(path, profile, take_id, at, acts[at], authorization)
        except Exception:
            # A run that never started is no spend either: the act waits again for a later tap.
            _record(path, take_id, at, waiting=True)
            raise
        _record(path, take_id, at, session=session)
    return _need(path, take_id)


def _record(path: Path, take_id: str, at: int, **fields: Any) -> None:
    """Writes one act of the row's reading as the tap left it, and nothing else of the reading."""
    conn = open_rows(path)
    try:
        _write_act(conn, take_id, _reading(conn, take_id), at, **fields)
    finally:
        conn.close()


def _said(value: Any) -> str:
    """One field of a report, tidied onto one line: what the agent wrote, without its wrapping."""
    return " ".join(("" if value is None else str(value)).split())


def _cut_said(value: Any, limit: int) -> Optional[str]:
    """One field of a report cut to the card's own bound, or None when it says nothing."""
    return _said(value)[:limit].rstrip() or None


def _link(value: Any) -> Optional[str]:
    """The item's address, where it is one an anchor may be drawn from: an http(s) page."""
    url = _said(value)
    parsed = urllib.parse.urlparse(url)
    return url if parsed.scheme in ("http", "https") and parsed.netloc else None


def _adding(acts: List[Dict[str, Any]]) -> Optional[int]:
    """Where the take's act that is still being added stands, or None when nothing is adding one."""
    for at, act in enumerate(acts):
        if act.get("kind") == take_reading.USER_TODO and act.get("state") == ADDING:
            return at
    return None


def report(path: Path, session: Optional[str], args: Dict[str, Any]) -> Dict[str, Any]:
    """Writes what an add's run answered onto the take's act: where the item went, or why it didn't.

    Only the one session a take's add runs in may report — one session serves every take of a bot,
    so the take's id is what a call is for — and only a take whose act is still `adding` takes one,
    so a spent act, or a failure already told, is answered with what is wrong rather than counted
    twice. A report with no `where`, no `id` or no `title` is refused naming what is missing: the
    card cannot say an item is somewhere the answer never named, and the item's own title is what
    the card draws in place of the take's words.
    """
    if _chat_root(session, home_of(path)) != SESSION:
        raise TakeError(f"{TOOL} only works in the {SESSION} chat.")
    take = _said(args.get("take"))
    if not take:
        raise TakeError("take is missing: name the take's id, as the instructions gave it.")
    conn = open_rows(path)
    try:
        conn.execute("BEGIN IMMEDIATE")
        try:
            # The row and its reading in the one read the claim holds: a take this store doesn't
            # hold is answered here rather than by a second connection before the transaction.
            row = conn.execute("SELECT id, reading FROM take WHERE id = ?", (take,)).fetchone()
            if row is None:
                raise TakeError("No such take.", 404)
            reading = json.loads(row["reading"]) if row["reading"] else {}
            at = _adding(reading.get("acts") or [])
            if at is None:
                raise TakeError("This take's to-do isn't being added now.")
            reason = _cut_said(args.get("error"), MAX_ERROR)
            if reason is not None:
                fields: Dict[str, Any] = {"state": FAILED, "error": reason}
                answer: Dict[str, Any] = {"take": take, "failed": reason}
            else:
                where = _cut_said(args.get("where"), MAX_WHERE)
                if where is None:
                    raise TakeError("where is missing: name the app the item went into.")
                item = _said(args.get("id"))
                if not item:
                    raise TakeError("id is missing: name the id the app gave the item.")
                title = _said(args.get("title"))
                if not title:
                    raise TakeError("title is missing: name the item's title.")
                fields = {"state": ADDED, "where": where, "id": item, "title": title}
                description = _said(args.get("description"))
                if description:
                    fields["description"] = description
                url = _link(args.get("url"))
                if url:
                    fields["url"] = url
                answer = {"take": take, "where": where}
            _write_act(conn, take, reading, at, **fields)
            conn.execute("COMMIT")
        except BaseException:
            if conn.in_transaction:
                conn.execute("ROLLBACK")
            raise
    finally:
        conn.close()
    return answer


def handle(
    args: Any, task_id: Optional[str] = None, session_id: Optional[str] = None, **_: Any
) -> str:
    """The tool: records where a take's to-do went, on the act its reading left `adding`."""
    from . import sessions

    args = args if isinstance(args, dict) else {}
    path, _home = sessions._paths()
    try:
        return json.dumps(report(path, task_id or session_id, args))
    except TakeError as error:
        return json.dumps({"error": str(error)})


def _land(path: Path, take_id: str, words: Optional[str], error: Optional[str]) -> Dict[str, Any]:
    """Writes the words a take became — or why it never became any — and lets the audio go.

    ``heard`` is the state of a hearing that is over, whichever way it ended: the transcript says what
    the model made of the take and the error says it made nothing of it. The answer is the row just
    written, drawn as a day read draws it — and without a day read's host ask, since nothing here
    waits on a bot to-do's session.
    """
    conn = open_rows(path)
    try:
        conn.execute(
            "UPDATE take SET state = ?, transcript = ?, error = ?, updated_at = ? WHERE id = ?",
            (HEARD, words, error, now_ms(), take_id),
        )
        row = conn.execute("SELECT * FROM take WHERE id = ?", (take_id,)).fetchone()
    finally:
        conn.close()
    if error is None:
        shutil.rmtree(folder(path, take_id), ignore_errors=True)
    return _view(row)


def hear(path: Path, take_id: str) -> Dict[str, Any]:
    """Hears one take into words, on the speech model a dictation take is heard with.

    The words land on the row and the audio is deleted as they do. A take the model could not hear
    keeps its bytes with the reason on the row, so the phone's retry of that take is its second
    hearing: a failure costs a minute of the model, not the recording.
    """
    found = _need(path, take_id)
    if found["state"] != HEARING:
        return found
    file = folder(path, take_id) / TAKE
    try:
        heard = dictation._landed(dictation.transcribe_result(str(file)))
    except dictation.DictationError as error:
        return _land(path, take_id, None, str(error))
    except Exception:
        logger.warning("gots: couldn't hear take %s", take_id, exc_info=True)
        return _land(path, take_id, None, "The speech model couldn't hear the take.")
    return _land(path, take_id, heard, None)


def _earlier(
    path: Path, take_id: str, found: Dict[str, Any], profile: str
) -> List[Dict[str, str]]:
    """The day's takes before this one, as the reading reads them: their clock and their words.

    The day is the entry's own — its instant in its own offset, midnight to midnight — so a take
    at 02:30 is read with the morning it began, and one in another bot's store or on another day is
    no context at all.
    """
    conn = open_rows(path)
    try:
        rows = conn.execute(
            """SELECT at, offset, transcript FROM take
               WHERE id != ? AND profile = ? AND at < ? AND transcript IS NOT NULL ORDER BY at""",
            (take_id, profile, found["at"]),
        ).fetchall()
    finally:
        conn.close()
    key = day(found["at"], found["offset"])
    return [
        {"clock": clock(row["at"], row["offset"]), "text": row["transcript"]}
        for row in rows
        if day(row["at"], row["offset"]) == key
    ]


def _apply(path: Path, acts: List[Dict[str, Any]], entry_id: str) -> List[Dict[str, Any]]:
    """Does the acts a reading may do without asking, and answers what really happened.

    A note is the reading's own record, so it is already done. A draft is written into the chat's
    record as unsent text, and one whose chat has gone in the moment between the call and the write
    did not happen, so it is no act of the reading either. A user to-do is marked `adding` here,
    with `key` naming the run it is about to post — the take's id, which is that run's idempotency
    key, since a run has no id before it is posted — so the mark and the reading land in one write,
    and only then is that run posted.
    """
    done = []
    for act in acts:
        if (
            act["kind"] == take_reading.DRAFT
            and chats.draft(path, act["chat"], act["text"]) is None
        ):
            continue
        if act["kind"] == take_reading.USER_TODO:
            act = {**act, "state": ADDING, "started_at": now_ms(), "key": entry_id}
        done.append(act)
    return done


def session_of(take_id: str, at: int) -> str:
    """The session a bot to-do's tap makes: the take's own and the act's, so a retried tap is one.

    Nothing is stored to name it and nothing has to be: the same proposal derives the same id, so
    a tap tried again after a post that failed finds the session the first tap made rather than a
    second one.
    """
    return f"take-{take_id}-{at}"


def _chat(path: Path, session: str, title: str, *, hidden: bool = False) -> None:
    """Mints one chat record for a session, once, titled as the app draws it.

    ``chats.merge`` is what can mint a record ``chats.set_title`` cannot write into: the app opens
    ``/s/{session}`` on a record naming the session, so a run posted into a session the store holds
    nothing of is a session with no row to open. It is minted once and then left alone, so a title
    the reader edits later is not written over by the next tap or the next take's add.

    ``hidden`` marks a record the plugin works in rather than one the reader asked for: every list
    leaves it out (`chats.summaries`), while the record still answers by its id, so the app's own
    address for the session keeps working.
    """
    if chats.one(path, session) is not None:
        return
    now = now_ms()
    value = {
        "title": title,
        "hermesSessionId": session,
        "createdAt": now,
        "updatedAt": now + 1,
        "titleEdited": True,
    }
    if hidden:
        value["hidden"] = True
    chats.merge(
        path,
        {
            session: {
                "at": now,
                "value": value,
            }
        },
    )


def _mint(path: Path) -> None:
    """Mints the bot's one `charm-user-todos` chat record, titled as the app draws it.

    It is the plugin's own working session — nothing the reader typed in it — so the record is
    minted hidden: a chat no list draws, and one the app still opens at its address.
    """
    _chat(path, SESSION, SESSION_TITLE, hidden=True)


def _begin(
    path: Path,
    profile: str,
    take_id: str,
    at: int,
    act: Dict[str, Any],
    authorization: Optional[str],
) -> str:
    """Makes the session a bot to-do's tap asked for: one chat record, then one run on it.

    The chat is minted before the run, so a run that answers at once finds the row it will be read
    in. The run's input is the act's own words — an ordinary turn, told nothing extra — and it is
    posted with the request's own key, since the tap is the request's spend. A post that fails
    raises, and the caller un-spends the act.
    """
    from . import outbox

    session = session_of(take_id, at)
    _chat(path, session, act["text"])
    asyncio.run(
        outbox.post(
            adapter,
            profile,
            "/v1/runs",
            outbox.turn_body(session, act["text"], None),
            authorization=authorization,
        )
    )
    return session


def _add_body(entry_id: str, act: Dict[str, Any]) -> Dict[str, Any]:
    """The run one user to-do is added by: the act's own words, and how it must report."""
    from . import outbox

    return outbox.turn_body(
        SESSION, act["text"], None, ADD_INSTRUCTIONS.format(take=entry_id)
    )


def _add(path: Path, profile: str, entry_id: str, act: Dict[str, Any]) -> None:
    """Posts the one run a take's user to-do is added by, under the take's id as its key.

    The act is already written `adding` by the reading's own write before this is called, so a run
    that answers at once finds its act to answer to. The key is the take's id, so a take read twice
    is one run at the host rather than two to-dos. The post carries the bot's own key, because the
    202 answered the phone long ago and there is no request's key in hand. A post that never landed
    is no second try: what the reader sees is the deadline's line, as for a run that never answers.
    """
    from . import outbox

    _mint(path)
    try:
        asyncio.run(
            outbox.post(
                adapter,
                profile,
                "/v1/runs",
                _add_body(entry_id, act),
                authorization=outbox._dispatch_authorization(adapter, profile, path),
                idempotency_key=entry_id,
            )
        )
    except Exception:
        logger.warning("gots: couldn't post the add of take %s", entry_id, exc_info=True)


def read(path: Path, take_id: str) -> Dict[str, Any]:
    """The bot's one reading of a heard take, stored on its row.

    The call reads the words with the day's earlier takes and the chats a draft may be left in, and
    the validated answer is the row's reading. An answer that is not the shape, or a model that
    failed, is no reading at all — the entry is still `read`, with its words and no reading, since
    hearing it once is done and asking again is a second call for nothing.

    A user to-do the reading named is added as it lands: the act is written `adding` in the same
    write as the reading, and only after that is the run that adds it posted.
    """
    found = _need(path, take_id)
    if found["state"] != HEARD or not found["transcript"]:
        return found
    profile = profile_of(path, take_id) or ""
    earlier = _earlier(path, take_id, found, profile)
    choices = {row["id"]: row["title"] for row in chats.summaries(path, CHAT_CHOICES)}
    reading = take_reading.write(
        found["transcript"], earlier, choices, clock(found["at"], found["offset"])
    )
    if reading is not None:
        reading["acts"] = _apply(path, reading["acts"], take_id)
    conn = open_rows(path)
    try:
        _write_reading(conn, take_id, reading, state=READ)
        row = conn.execute("SELECT * FROM take WHERE id = ?", (take_id,)).fetchone()
    finally:
        conn.close()
    for act in (reading or {}).get("acts") or []:
        if act.get("state") == ADDING:
            _add(path, profile, take_id, act)
    # The row just read is the answer: a day read would ask the host about bot to-do sessions, and
    # this one is drawn for no screen — `spawn` takes what it heard and reads nothing back.
    return _view(row)


def header(path: Path, profile: Optional[str], key: Optional[str]) -> Optional[str]:
    """Two sentences over one day's entries, in the bot's own words, for the note's header.

    The answer is kept in ``take_days`` beside the newest ``updated_at`` among the entries it was
    written from, so a second ask inside an unchanged day answers what is held rather than spending a
    call. The key is the profile's and the day's: one store serves every bot the host does, and a
    header written over one profile's day is not another profile's to draw. A day that has said
    nothing — no words heard yet — answers no header and calls no model; an answer that isn't two
    plain sentences stores nothing and answers no header either, and the app says so in its own words
    where it asked.

    The key is validated the way ``day_entries`` validates one, so both routes refuse a day that
    isn't a date with the same sentence.
    """
    entries = [
        entry
        for entry in day_entries(path, profile, key, words=False)
        if entry["transcript"]
    ]
    if not entries:
        return None
    owner = str(profile or "")
    newest = max(entry["updated_at"] for entry in entries)
    conn = open_rows(path)
    try:
        held = conn.execute(
            "SELECT header, from_at FROM take_days WHERE profile = ? AND day = ?",
            (owner, str(key)),
        ).fetchone()
    finally:
        conn.close()
    # A header written from this same newest change, or from a later one, still speaks for the day.
    if held is not None and held["header"] and held["from_at"] >= newest:
        return held["header"]
    written = take_reading.header(
        [
            {
                "clock": clock(entry["at"], entry["offset"]),
                # What the bot made of the entry is the useful line once it has read it; until then
                # the words it heard are all the day has said.
                "text": (entry["reading"] or {}).get("gist") or entry["transcript"],
            }
            for entry in entries
        ]
    )
    if written is None:
        return None
    conn = open_rows(path)
    try:
        conn.execute(
            """INSERT INTO take_days (profile, day, header, from_at, at) VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(profile, day) DO UPDATE SET header = excluded.header,
                   from_at = excluded.from_at, at = excluded.at""",
            (owner, str(key), written, newest, now_ms()),
        )
    finally:
        conn.close()
    return written


def spawn(path: Path, take_id: str) -> None:
    """Hears a take on a thread of its own, once at a time: the answer is 202 while it works."""
    key = (str(path), take_id)
    with _lock:
        if key in _running:
            return
        _running.add(key)
    profile = profile_of(path, take_id)

    def go() -> None:
        try:
            with _scope(profile):
                hear(path, take_id)
                read(path, take_id)
        except TakeError as error:
            logger.warning("gots: take %s couldn't be heard: %s", take_id, error)
        except Exception:
            logger.warning("gots: take %s failed", take_id, exc_info=True)
        finally:
            with _lock:
                _running.discard(key)

    threading.Thread(target=go, name=f"gots-take-{take_id}", daemon=True).start()


def resume(path: Path) -> None:
    """Hears again the takes a restart interrupted, once per store: a hearing has no other retry.

    A row still `hearing` is one a host went away in the middle of — the phone got its 202 and let
    the capture go — so nothing else would ever hear it. Called at a start, so the only hearing it
    could meet is one a post of this same process began: `spawn` answers that with the thread
    already running rather than decoding the take twice.
    """
    with _lock:
        if str(path) in _resumed:
            return
        _resumed.add(str(path))
    conn = open_rows(path)
    try:
        rows = conn.execute("SELECT id FROM take WHERE state = ?", (HEARING,)).fetchall()
    finally:
        conn.close()
    for row in rows:
        spawn(path, row["id"])
