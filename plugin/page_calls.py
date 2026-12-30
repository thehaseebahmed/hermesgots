"""A page's call answered by the host: its own reads, the canvas's own data, or a tool on a local
MCP server.

A call names a ``shape``. The host's reads and the canvas's own data answer without consent — the
bot's own facts, and the page's own store — while any other name is ``<server>.<tool>`` and goes
to the plugin's own MCP client (``mcp_call.py``) only when the caller's consent predicate says it
may. The predicate answers one of four verdicts, which a refusal carries back as its ``code``: the
current version does not declare the tool, nobody was asked about it yet, the user said no, or yes.
The verdicts are named here because they are the contract between the two ends — the store that
keeps the answers names them, and a refusal the route hands a page names them.

Writes to one server are taken one at a time, each under a lock the thread that runs the call holds,
so two acts on a device never interleave. The predicate, the host's reads and the canvas's writes
are arguments, so this module knows nothing of who gave the consent or where the reads and writes
come from.
"""

from __future__ import annotations

import asyncio
import functools
import threading
from contextlib import nullcontext
from typing import Any, Awaitable, Callable, Dict

from . import mcp, mcp_call

HOST_SHAPES = ("usage", "routines", "projects", "sessions")
# The grant a foreign page's read of one host shape is asked under: a name of its own, apart from
# every MCP server's, so a grant for the bot's chats is never a grant for a tool that shares a name.
# The app's `HOST_GRANT` in canvas-bridge.ts is this value, held to it by a test.
HOST_GRANT = "host."


def host_grant(shape: str) -> str:
    """The grant name a read of ``shape`` is asked under: ``host.<shape>``."""
    return f"{HOST_GRANT}{shape}"


def is_host_grant(name: str) -> bool:
    """Whether ``name`` is the grant for one of the host's own reads."""
    return name in {host_grant(shape) for shape in HOST_SHAPES}

ALLOWED = "allowed"
CONSENT_REQUIRED = "consent_required"
DENIED = "denied"
NOT_DECLARED = "not_declared"

Read = Callable[[Dict[str, Any]], Awaitable[Any]]
# A canvas's own data: one store read or write, taken off the loop, whose ValueError is a refusal.
Own = Callable[[Dict[str, Any]], Any]
# ``may_call(tool)`` or ``may_read(shape)``: one of the verdicts above, and a ValueError is a refusal
# of its own. An answer is the user's for a tool and not for a verb, so it is asked the name alone.
Verdicts = Callable[[str], str]

_REFUSALS = {
    NOT_DECLARED: (
        "The version the bot wrote does not declare {shape!r}, so this page cannot call it. "
        "Ask the bot to write a version that declares it."
    ),
    CONSENT_REQUIRED: (
        "This canvas's page was never allowed to call {shape!r}: its first call is the user's to "
        "answer. Allow it in the canvas's options, then call it again."
    ),
    DENIED: (
        "The user did not allow this canvas's page to call {shape!r}. The answer can be changed "
        "in the canvas's options."
    ),
}


# A foreign page's read refused: the words name the read, since there is no version to rewrite.
_READ_REFUSALS = {
    CONSENT_REQUIRED: (
        "This canvas came from outside this bot, so reading its {shape} waits on the user's "
        "answer. Allow it in the canvas's options, then read again."
    ),
    DENIED: (
        "The user did not allow this canvas to read its bot's {shape}. The answer can be changed "
        "in the canvas's options."
    ),
}


class CallRefused(Exception):
    """A refusal the route answers with ``status``, and with ``reason`` as its ``code`` when it has
    one: the verdict, so a page can tell a tool it may not call from one that failed."""

    def __init__(self, message: str, status: int, reason: str | None = None):
        super().__init__(message)
        self.status = status
        self.reason = reason


async def answer(
    sent: Dict[str, Any],
    *,
    reads: Dict[str, Read] | None = None,
    own: Dict[str, Own] | None = None,
    may_call: Verdicts | None = None,
    may_read: Verdicts | None = None,
    profile: Any = None,
    locks: Dict[str, threading.Lock] | None = None,
) -> Any:
    """The value for a call body ``{shape, args, write}``, or a ``CallRefused``.

    ``reads`` maps each host shape to its read; ``may_call(tool)`` is the consent predicate and may
    block, so it runs off the loop. ``may_read(shape)`` is the same predicate for a host read, so a
    read is refused unless it answers allowed; a caller that passes none answers every read. ``locks`` is the caller's table of per-server act locks, one per
    wiring: they are threads' locks, taken in the thread the call runs on, so a request cancelled
    while its call is out can't release one that is still doing the work.

    ``own`` maps the canvas's own shapes to their answer — ``data.put``, ``data.remove`` and
    ``data.query``. A page owns its canvas's data, so one of those is answered without asking
    anybody: no consent to agree to, and no act lock, since the store's own transaction is what makes
    two writes land one at a time and its own statement what makes a query one read. A canvas's own
    shapes say by their name what they do, so the ``write`` flag — the consent path's — is not read
    for them. A ValueError one raises is a refusal at the status it names — a canvas that isn't there
    is a 404, not a 400 — or at 400 when it names none.

    A caller that answers no other shape passes neither ``reads`` nor ``may_call``, and a name that
    is not a ``<server>.<tool>`` is refused here: a route that takes no tools says so once.
    """
    shape = sent.get("shape")
    if "write" in sent and not isinstance(sent["write"], bool):
        # `write` is what takes the act lock: a string that reads as on would either take none or
        # take one nobody meant, so a body that names it at all names true or false.
        raise CallRefused(f"A call's write is true or false; {sent['write']!r} is neither.", 400)
    write = sent.get("write") is True
    args = sent.get("args")
    args = args if isinstance(args, dict) else {}
    read = (reads or {}).get(shape) if isinstance(shape, str) else None
    own_shape = own.get(shape) if own and isinstance(shape, str) else None
    if read is not None and write:
        raise CallRefused(f"{shape!r} is a read of the bot's own; it has no write.", 400)
    if own_shape is not None:
        # The canvas's page owns its data: nobody is asked about it, and it takes no act lock.
        try:
            return await asyncio.to_thread(own_shape, args)
        except ValueError as error:
            # A refusal that names its own status keeps it — a canvas that isn't there is a 404,
            # not a bad request — and any other ValueError is the caller's mistake.
            raise CallRefused(str(error), getattr(error, "status", 400))
    if read is not None:
        if may_read is not None:
            # A foreign page's read waits on the reader's answer like a tool does (`may_read`); a
            # page its own bot wrote is answered as before.
            verdict = await _verdict(may_read, shape)
            if verdict != ALLOWED:
                raise _refused(verdict, _READ_REFUSALS, shape)
        return await _answer_read(read, shape, args)
    if may_call is None:
        raise CallRefused(f"This host cannot call {shape!r}.", 501)
    if not isinstance(shape, str):
        raise CallRefused(f"A tool call is named <server>.<tool>; {shape!r} is not one.", 400)
    try:
        # One rule for what a tool's name is, wherever a name is checked: a name this refuses is
        # refused here, before the reader is asked anything about it.
        server, _tool = mcp_call.split(shape)
    except mcp.McpError as error:
        raise CallRefused(str(error), 400)
    verdict = await _verdict(may_call, shape)
    if verdict != ALLOWED:
        raise _refused(verdict, _REFUSALS, shape)
    table = locks if locks is not None else {}
    lock = table.setdefault(server, threading.Lock()) if write else None
    return await _answer_read(functools.partial(_call, lock, profile, shape), shape, args)


async def _call(
    lock: threading.Lock | None, profile: Any, shape: str, args: Dict[str, Any]
) -> Any:
    """``mcp_call``'s answer for one tool, on a worker thread, under ``lock`` when it takes one."""
    return await asyncio.to_thread(_serialised, lock, profile, shape, args)


def _serialised(
    lock: threading.Lock | None, profile: Any, shape: str, args: Dict[str, Any]
) -> Any:
    """The call itself, in the thread that runs it, holding the act lock until it answers.

    Taken here rather than around the ``await`` because cancelling a request doesn't stop the
    thread its call is already on: a lock the waiting coroutine released would let a second call
    start acting on the server while the first was still out.
    """
    with lock if lock is not None else nullcontext():
        return mcp_call.call(profile, shape, args)


def _refused(verdict: str, table: Dict[str, str], shape: str) -> CallRefused:
    """The refusal for a verdict other than allowed, in ``table``'s words.

    Only a verdict this module names rides back as the error's `code`: anything else is a refusal
    with no code, so a page's consent hold can't be opened by a string nobody defined.
    """
    if verdict in table:
        return CallRefused(table[verdict].format(shape=shape), 403, verdict)
    return CallRefused(f"This host cannot answer {shape!r}.", 403)


async def _verdict(may_call: Verdicts, shape: str) -> str:
    """What the predicate says about one tool, its own ValueError read as the status it names."""
    try:
        return await asyncio.to_thread(may_call, shape)
    except ValueError as error:
        raise CallRefused(str(error), getattr(error, "status", 400))


async def _answer_read(
    read: Callable[[Dict[str, Any]], Awaitable[Any]], shape: Any, args: Dict[str, Any]
) -> Any:
    """One read's answer, its own failures kept as the statuses they are."""
    try:
        return await read(args)
    except ValueError as error:
        raise CallRefused(str(error), 400)
    except mcp.McpError as error:
        raise CallRefused(str(error), error.status)
    except ImportError:
        raise CallRefused(f"This Hermes version cannot answer {shape}.", 501)
