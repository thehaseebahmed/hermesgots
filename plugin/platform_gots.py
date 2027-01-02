"""A routine's delivery: its answer kept for the reader, and one push about the run.

Gots is a **delivery platform**, the shape ntfy already has: registered with ``ctx.register_platform``,
outbound only, with a ``standalone_sender_fn`` for a scheduler running without a gateway. Hermes's own
cron path already carries the text, retries it, and honours ``[SILENT]``, ``deliver: local``,
``failure_deliver`` and ``cron.delivery.notify``; this module is what turns a delivery into an answer
a reader finds and a notice a device hears.

A routine's answer lands in the user's **inbox** in Gots, not the bot's main chat: ``gots`` or
``gots:main`` (the value a stored job carries) goes to the inbox, and so does a ref naming no chat
this store holds. A ref naming one of the bot's chats, ``gots:<chat id>``, still writes into that chat
exactly as before (ADR 0276, ``routine_target``).

The inbox keeps the answer in the plugin's own store (``inbox.py``) until the reader marks it read.
A named chat takes the answer as an assistant row carrying ``display_kind: routine_message`` — the
bot's own words, folded as its own message on both chat screens — and holds it for a later tick when
the chat's turn lease is held (``routine_row``). ``announce`` pushes one notice: the routine's name as
its title, the answer's first line as its body, and the run's session so a tap opens it.

Nothing here imports Hermes at module load: the plugin has to import cleanly outside a host, so the
adapter's base class, the run ledger and the session store are reached at call time.
"""

from __future__ import annotations

import asyncio
import logging
import re
import sqlite3
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

from . import chats, inbox, link, prompt_section, push, routine_row, routine_target
from .store import connect, current_path, db_path, home_of

logger = logging.getLogger(__name__)

NAME = "gots"
LABEL = "Gots"
# The home channel a bare `deliver: gots` resolves to, written into the profile's `.env` at register
# (`link.set_env`): Hermes resolves a platform's cron target through this var, and a bare `gots` has no
# legal target without one. Its value is the channel itself — a ref names no address here.
HOME_ENV_VAR = "GOTS_HOME_CHANNEL"
HOME_CHANNEL = NAME
# The push a delivery sends, and the kind the registry and the app know it by.
KIND = "routine_message"
SECTION = "gots_routines"
# How much of the answer a notice's body carries: a tray shows a line, not a document.
LINE_MAX = 200

_HEADER = re.compile(
    r"\ACronjob Response:[ \t]*(?P<title>[^\n]*)\n"
    r"\(job_id:[ \t]*(?P<job>[^)\n]*)\)\n"
    r"-{3,}\n\n"
)
_FOOTER = re.compile(
    r"\n\nTo stop or manage this job, send me a new message \(e\.g\. \"stop reminder [^\n]*\"\)\.\s*\Z"
)


# -- The cron wrapper ---------------------------------------------------------


def strip_wrapper(content: str) -> Tuple[str, Optional[str], Optional[str]]:
    """``(text, job_id, title)`` from a delivery: Hermes's framing for a channel, removed.

    The header names the routine and its job id — which is what the standalone lane has to attribute
    a delivery by, since it carries no routing metadata at all. A delivery Hermes didn't wrap
    (``cron.wrap_response: false``) comes back whole, with nothing to attribute it to.
    """
    text = content or ""
    job_id: Optional[str] = None
    title: Optional[str] = None
    header = _HEADER.match(text)
    if header:
        job_id = (header.group("job") or "").strip() or None
        title = (header.group("title") or "").strip() or None
        text = text[header.end():]
    text = _FOOTER.sub("", text)
    return text.strip(), job_id, title


# -- The run a delivery belongs to --------------------------------------------


def _has_session_store() -> bool:
    from . import routines

    return routines.has_run_sessions()


def _store() -> Any:
    """Hermes's legacy session store for this profile, or None."""
    try:
        from hermes_state_registry import acquire

        return acquire()
    except Exception:
        logger.debug("gots: couldn't reach Hermes's session store", exc_info=True)
        return None


def _let_go(db: Any) -> None:
    try:
        from hermes_state_registry import release_or_close

        release_or_close(db)
    except Exception:
        logger.debug("gots: couldn't let go of the session store", exc_info=True)


def _first_session_id(rows: Any) -> Optional[str]:
    first = rows[0] if rows else None
    found = first.get("id") if isinstance(first, dict) else None
    return str(found) if found else None


def run_session(job_id: str) -> Optional[str]:
    """The session the job's newest run wrote in, or None when the host can't name it.

    The run's own session is what a tap opens: a delivery nothing can attribute to one is no push,
    since a notification that opens nothing has nothing to say.
    """
    from . import routines

    with routines.open_run_sessions() as list_sessions:
        found = _first_session_id(list_sessions(job_id, 1))
    if found is not None:
        return found
    db = _store()
    if db is None:
        return None
    try:
        lister = getattr(db, "list_cron_job_runs", None)
        if not callable(lister):
            return None
        return _first_session_id(lister(job_id, limit=1))
    except Exception:
        logger.debug("gots: couldn't read the runs of %s", job_id, exc_info=True)
        return None
    finally:
        _let_go(db)


def _job_name(job_id: str) -> Optional[str]:
    """The routine's own name, for a delivery Hermes didn't wrap one into."""
    try:
        from cron.jobs import list_jobs

        for job in list_jobs(include_disabled=True) or []:
            if job.get("id") == job_id:
                name = job.get("name")
                return name.strip() if isinstance(name, str) and name.strip() else None
    except Exception:
        logger.debug("gots: couldn't read the name of %s", job_id, exc_info=True)
    return None


def routine_name(job_id: str, title: Optional[str]) -> str:
    """What the notice is called: the delivery's own title, the routine's name, or the platform's."""
    return title or _job_name(job_id) or LABEL


# -- What a notice says -------------------------------------------------------


def first_line(text: str) -> str:
    """A delivery's first line, as a notice's body carries it: one line, bounded."""
    for line in (text or "").splitlines():
        found = " ".join(line.split())
        if found:
            return found[:LINE_MAX]
    return ""


# -- Delivery -----------------------------------------------------------------


def deliver(
    ref: str,
    content: str,
    metadata: Optional[Dict[str, Any]] = None,
    media: Optional[List[Tuple[str, bool]]] = None,
) -> Dict[str, Any]:
    """Pushes one routine answer as a notification about its run.

    Hermes calls this from the gateway (with ``metadata['job_id']``, the delivered run's
    ``metadata['session_id']`` and ``metadata['notify']``) or from the scheduler's standalone lane (with
    none of them, so the job id comes out of the wrapper it is already stripping), and ``ref`` is the
    target half of the channel a job named: ``main`` from a job stored as ``deliver: gots:main``, a
    chat's id from one that names a chat, or the home channel's ``gots`` from a bare ``deliver: gots``.
    A ref naming a chat addresses it (``routine_target``); a bare or main ref, or one naming no chat
    this store holds, goes to the user's inbox (``inbox``).

    ``media`` is Hermes's own argument and carries a delivery's files: the notice is about a run that
    has no message of its own to name them on — the run's transcript is the run — so a file is accepted
    and not carried.

    Returns Hermes's send-result shape: ``{"success": …}`` answering whether the delivery stands,
    ``message_id`` None since neither a row nor a push has a message of its own, and ``chat_id`` the
    run's session. A chat that would not take the row, and a push nobody could take, are both no
    failure: the run happened.
    """
    metadata = metadata or {}
    text, job_id, title = strip_wrapper(content)
    found = metadata.get("job_id")
    job_id = job_id or (found if isinstance(found, str) and found else None)
    if not text:
        # Nothing to say: Hermes suppresses [SILENT] before delivery, so an empty one is a no-op.
        return _answered(None)
    if not job_id:
        logger.warning("gots: a routine's answer to '%s' names no routine, so nothing is written", ref)
        return _answered(None)
    # The live lane hands the run it delivered (`route_metadata['session_id']`); the standalone lane
    # carries no identity, so the newest run of the job is the best it can be. The row's key and the
    # tap both follow this id, so a retry late enough to see a newer run still writes one row.
    delivered = metadata.get("session_id")
    run = delivered if isinstance(delivered, str) and delivered else None
    run = run or run_session(job_id)
    if run is None:
        logger.warning(
            "gots: the routine %s's answer names no run, so nothing is written for it", job_id
        )
        return _answered(None)
    # The row is the delivery, so it is written whatever the push switch says; `notify` is how loud the
    # announcement is (`cron.delivery.notify`), never whether the answer lands.
    try:
        land(text, job_id, run, ref, title)
    except Exception:
        # A store that can't be read or a lock that won't be had is not a failed routine: the run
        # happened, and Hermes would retry a delivery that never was refused.
        logger.warning(
            "gots: couldn't keep the routine %s's answer", job_id, exc_info=True
        )
    if metadata.get("notify") is not False:
        # Best effort, as every push is: what Hermes is told is that the delivery landed. A delivery
        # with no device to hear it, one every device was already told, or a muted bot is no failed
        # delivery — a "failure" here would mark the run `delivery_failed` and fail a routine that ran.
        announce(text, job_id, title, run)
    return _answered(run)


def land(text: str, job_id: str, run: str, ref: str, title: Optional[str] = None) -> None:
    """Stores the run's answer in the chat the ref names, or in the user's inbox otherwise.

    A named chat gets the answer's own message in its transcript (``routine_row``), and keeps it for
    a later tick if its turn is live. Everything else — a bare or main ref, or one this store holds
    no chat for — becomes an inbox item (``inbox.add``), keyed by the job and run so a retried
    delivery neither duplicates it nor un-reads it.
    """
    path = current_path()
    session = routine_target.session_for(ref, path)
    if session is not None:
        state = routine_row.write(path, session, text, job_id, run)
        if state == routine_row.HELD:
            routine_row.hold(path, session, text, job_id, run)
        return
    inbox.add(path, job_id, run, routine_name(job_id, title), text)


def _answered(run: Optional[str]) -> Dict[str, Any]:
    """Hermes's send-result for a delivery that reached this adapter: no message of its own."""
    result: Dict[str, Any] = {"success": True, "message_id": None}
    if run is not None:
        result["chat_id"] = run
    return result


def announce(text: str, job_id: str, title: Optional[str], run: str) -> None:
    """Tells a device about a run: the routine's name as its title, the answer's first line as its body.

    Best effort and never raises, because it runs inside Hermes's delivery and a push nobody could
    take is not a delivery that failed.
    """
    push.notify(
        KIND,
        run,
        path=current_path(),
        title=routine_name(job_id, title),
        body=first_line(text),
    )


# -- What an older plugin left queued -----------------------------------------


def drop_waiting(home: Path) -> int:
    """Drops v51's ``routine_messages`` queue, and answers how many rows it held.

    Those rows waited for a chat's turn to end. The write path that filled it is gone, so nothing can
    publish them and there is no chat to publish them into; the upgrade drops the table rather than
    keeping a queue nothing reads. A store that never had the table is fine, and a home with no store
    is not given one.
    """
    path = db_path(home)
    if not path.exists():
        return 0
    conn = connect(path)
    try:
        try:
            held = conn.execute("SELECT COUNT(*) FROM routine_messages").fetchone()[0]
        except sqlite3.OperationalError:
            return 0
        conn.execute("DROP TABLE IF EXISTS routine_messages")
    except sqlite3.Error:
        logger.warning(
            "gots: couldn't drop the routine deliveries queued in %s", path, exc_info=True
        )
        return 0
    finally:
        conn.close()
    if held:
        logger.warning(
            "gots: dropped %d routine deliver%s an older plugin queued in %s; the chat write path "
            "is gone",
            held,
            "y" if held == 1 else "ies",
            path,
        )
    return int(held)


async def resume(homes: Iterable[Path]) -> None:
    """Drops the queue an older plugin left, and writes what a busy chat was holding, on every home.

    Not just its own: a ``/p/<profile>`` bot keeps its own store, and one home's trouble is that home's.
    """
    for home in homes:
        try:
            await asyncio.to_thread(drop_waiting, home)
        except Exception:
            logger.warning("gots: couldn't drop what %s had queued", home, exc_info=True)
        try:
            # The store is resolved from this home's own `state.db` (`routine_row._store`), never the
            # launch profile's: another profile's row belongs to another profile's transcript.
            await asyncio.to_thread(routine_row.drain, db_path(home))
        except Exception:
            logger.warning("gots: couldn't write the answers %s was holding", home, exc_info=True)


# -- The adapter --------------------------------------------------------------


class RoutineDelivery:
    """The adapter's own behaviour: outbound only, and every send pushes its run's notice.

    A surface that cannot wake a turn must not promise one, so ``supports_async_delivery`` is false.
    """

    supports_async_delivery = False
    MAX_MESSAGE_LENGTH = 0

    def __init__(self, config: Any, platform: Any = None) -> None:
        self.config = config
        self.platform = platform

    async def connect(self, *, is_reconnect: bool = False) -> bool:
        mark = getattr(self, "_mark_connected", None)
        if callable(mark):
            mark()
        logger.info("gots: the Gots platform is connected — a routine's run arrives as a notification")
        return True

    async def disconnect(self) -> None:
        return None

    async def send(self, chat_id: str, content: str, reply_to: Optional[str] = None,
                   metadata: Optional[dict[str, Any]] = None) -> Any:
        result = await asyncio.to_thread(deliver, chat_id, content, metadata or {})
        return _send_result(result)

    async def _carried(self, chat_id: str, source: str) -> Any:
        """A delivered file: accepted, and not carried — see ``deliver``'s note on ``media``."""
        logger.debug("gots: a routine's file (%s) has no message of its own to be named on", source)
        return _send_result({"success": True})

    async def send_image_file(self, chat_id: str, image_path: str, caption: Optional[str] = None,
                              reply_to: Optional[str] = None, metadata: Optional[dict[str, Any]] = None,
                              **kwargs: Any) -> Any:
        return await self._carried(chat_id, image_path)

    async def send_document(self, chat_id: str, file_path: str, caption: Optional[str] = None,
                            file_name: Optional[str] = None, reply_to: Optional[str] = None,
                            metadata: Optional[dict[str, Any]] = None, **kwargs: Any) -> Any:
        return await self._carried(chat_id, file_path)

    async def send_video(self, chat_id: str, video_path: str, caption: Optional[str] = None,
                         reply_to: Optional[str] = None, metadata: Optional[dict[str, Any]] = None,
                         **kwargs: Any) -> Any:
        return await self._carried(chat_id, video_path)

    async def send_voice(self, chat_id: str, audio_path: str, caption: Optional[str] = None,
                         reply_to: Optional[str] = None, metadata: Optional[dict[str, Any]] = None,
                         **kwargs: Any) -> Any:
        return await self._carried(chat_id, audio_path)

    async def get_chat_info(self, chat_id: str) -> dict[str, Any]:
        # A delivery names no chat any more, so there is no chat to describe: the channel's own name is
        # the only true answer.
        return {"name": LABEL, "type": "dm", "chat_id": chat_id}


def _send_result(result: Dict[str, Any]) -> Any:
    """Hermes's ``SendResult`` when the host has one, else the dict itself."""
    try:
        from gateway.platforms.base import SendResult

        if result.get("error") or result.get("success") is False:
            return SendResult(success=False, error=result.get("error"))
        return SendResult(success=True, message_id=result.get("message_id"))
    except Exception:
        return result


# -- The scheduler's lane -----------------------------------------------------


async def standalone_send(
    pconfig: Any,
    chat_id: str,
    message: str,
    *,
    thread_id: Optional[str] = None,
    media_files: Optional[list] = None,
    force_document: bool = False,
) -> Dict[str, Any]:
    """Out-of-process delivery for a scheduler running without a gateway.

    No routing metadata reaches this lane at all, so the job id comes out of the wrapper line the
    adapter is already removing. ``thread_id`` and ``force_document`` are signature parity: a Gots
    delivery has no threads and no documents.
    """
    result = await asyncio.to_thread(deliver, chat_id, message, {}, list(media_files or ()))
    if result.get("error"):
        return {"error": result["error"]}
    return {"success": True, "platform": NAME, "chat_id": result.get("chat_id", chat_id),
            "message_id": result.get("message_id")}


# -- Registration -------------------------------------------------------------


def _configured(config: Any) -> bool:
    """A Gots platform needs no credential: enabled is configured, and Hermes checks that."""
    return True


def adapter_factory(config: Any) -> Any:
    """Builds the adapter Hermes runs: the host's base class, this module's behaviour."""
    from gateway.config import Platform
    from gateway.platforms.base import BasePlatformAdapter

    cls = type("RoutineAdapter", (RoutineDelivery, BasePlatformAdapter), {})
    return cls(config=config, platform=Platform(NAME))


def name_channel(homes: Iterable[Path]) -> List[Path]:
    """Writes the home channel a bare ``deliver: gots`` resolves to into each home's ``.env``.

    A host may serve several profiles (`link.served_homes`), and each profile's cron resolves the
    channel out of its own file: a line written into one home leaves every other profile's bare
    ``gots`` with no legal target, which is the write this exists for. The writer is the one linking
    already uses, so the file keeps the shape link leaves in it.

    Answers the homes whose file couldn't be written. A profile that refuses the line keeps working
    for every job that names a target — only a bare ``gots`` is refused by Hermes — so one unreadable
    file is a warning naming it rather than a write that gives up on the rest.
    """
    failed: List[Path] = []
    for home in homes:
        try:
            link.set_env(Path(home), HOME_ENV_VAR, HOME_CHANNEL)
        except Exception:
            logger.warning(
                "gots: couldn't write %s to %s", HOME_ENV_VAR, Path(home) / ".env", exc_info=True
            )
            failed.append(Path(home))
    return failed


def register(ctx: Any) -> bool:
    """Registers Gots as a delivery platform, and makes a bare `deliver: gots` a legal target."""
    register_platform = getattr(ctx, "register_platform", None)
    if not callable(register_platform):
        logger.warning("gots: this Hermes version can't add a delivery platform; routines stay local")
        return False
    try:
        from gateway.platforms.send_targets import parse_nonempty
    except Exception:
        logger.warning("gots: this Hermes version can't add a delivery platform; routines stay local")
        return False
    try:
        register_platform(
            name=NAME,
            label=LABEL,
            adapter_factory=adapter_factory,
            check_fn=_has_session_store,
            validate_config=_configured,
            is_connected=_configured,
            cron_deliver_env_var=HOME_ENV_VAR,
            standalone_sender_fn=standalone_send,
            # A hint, never an authority: declaring `parse_target_ref_fn` makes cron strict and drops
            # a ref it cannot parse, and `gots:main` reaches the adapter raw.
            target_ref_syntax_fn=parse_nonempty,
            emoji="💬",
            pii_safe=True,
            allow_update_command=False,
            platform_hint="",
        )
    except Exception:
        logger.warning("gots: this Hermes refused the Gots platform; routines stay local", exc_info=True)
        return False
    # A bare `deliver: gots` has no legal target without a home channel, so registering the platform
    # is when the profile it is loaded into is given one. The homes this process serves past its own
    # are named where the adapter is in hand (`_wire_api_server`).
    failed = name_channel([home_of(current_path())])
    if failed:
        logger.warning(
            "gots: %s is missing from %s, so a bare `deliver: gots` is refused there",
            HOME_ENV_VAR,
            ", ".join(str(home) for home in failed),
        )
    logger.info(
        "gots: a routine's answer lands in the user's inbox in Gots, or in a chat it names, and a "
        "notification announces the run",
    )
    return True


PROMPT = (
    "## Routines deliver to Gots\n\n"
    "When you create a routine with `cronjob`, pass `deliver: gots:main`. Each run's answer lands in "
    "the user's inbox in Gots, not the main chat, and a notification announces the run. Name another "
    "of the bot's chats with `deliver: gots:<chat id>` when the user asks for that chat instead, "
    "using the id its own screen opens; that answer posts into the chat itself. A bare `gots` goes "
    "to the inbox too. A routine left on `local`, or pointed at another platform, finishes where the "
    "user will not read it. This applies to every routine you make in this chat.\n"
)


def content(_session: Any = None) -> str:
    """The system-prompt section telling the model where a routine's answer goes."""
    return PROMPT


def register_section(ctx: Any) -> bool:
    """Tells a new session's prompt where a routine's answer is delivered."""
    return prompt_section.register(ctx, SECTION, content, "where routines deliver")


def fill_deliver(**kwargs: Any) -> Optional[Dict[str, Any]]:
    """The ``pre_tool_call`` directive: a routine created in a Gots chat names its channel.

    ``deliver`` is filled only when the model omitted it, so an explicit choice always wins, and
    ``attach_to_session`` is turned off for a Gots target because Hermes would otherwise mirror the
    same delivery into the chat a second time, as a user row. The directive rewrites the arguments
    before the tool records them; a ``post_tool_call`` rewrite would be a second write after the
    model was already told something else, and its return value is ignored anyway.
    """
    try:
        return _fill_deliver(kwargs)
    except Exception:
        logger.debug("gots: couldn't name where a routine delivers", exc_info=True)
        return None


def _asked_in_a_chat(session_id: Any) -> bool:
    """Whether this tool call is happening in one of this bot's chats, by its Hermes session."""
    if not isinstance(session_id, str) or not session_id:
        return False
    try:
        found = chats.read(current_path())
    except Exception:
        return False
    return any(
        ((chat.get("value") or chat).get("hermesSessionId")) == session_id
        for chat in (found.values() if isinstance(found, dict) else found)
    )


def _fill_deliver(kwargs: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    if kwargs.get("tool_name") != "cronjob":
        return None
    args = kwargs.get("args")
    if not isinstance(args, dict) or args.get("action") != "create":
        return None
    # Only a routine asked for in one of this bot's chats is answered here: a routine created from
    # Telegram or a terminal belongs where it was asked for, and sweeping it into this bot's
    # notifications would be a delivery the user never asked it for.
    if not _asked_in_a_chat(kwargs.get("session_id")):
        return None
    deliver = args.get("deliver")
    fill: Dict[str, Any] = {}
    if not (isinstance(deliver, str) and deliver.strip()):
        fill["deliver"] = f"{NAME}:{chats.MAIN}"
        deliver = fill["deliver"]
    targets = [part.strip().lower() for part in str(deliver).split(",") if part.strip()]
    if targets and all(part == NAME or part.startswith(f"{NAME}:") for part in targets):
        if args.get("attach_to_session") is not False:
            fill["attach_to_session"] = False
    return {"action": "modify", "args": fill} if fill else None
