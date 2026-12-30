"""Kimi WebBridge: the user's own signed-in Chrome, as a second browser a bot can be given.

WebBridge is Moonshot's bridge between an agent and a real Chrome or Edge: an extension in the
browser and a daemon beside it, on ``127.0.0.1:10086`` of the computer the browser runs on. It
answers ``GET /status`` and ``POST /command`` and nothing else, and it checks no caller, so whoever
reaches the port drives the browser with every login the user holds there.

A bot's host is often not that computer, so the address is the bot's own setting: the daemon's
loopback where Hermes runs beside the browser, or an ``https`` address a tunnel the user runs puts in
front of it (Tailscale, for one). Plain ``http`` is refused anywhere but loopback, since it would
carry the browser's pages and every command in the clear.

A bot browses in one of three modes (``mode``): the built-in browser alone, as before; WebBridge
alongside it, so the bot keeps headless browsing for plain pages and uses the user's Chrome where a
task needs their logins; or WebBridge alone, with the built-in browser's tools switched off.

This module holds the setting and asks the daemon how it is. Only a read of the setting while
WebBridge is in use, or a write that moves the address or the mode into it, asks the daemon: a
built-in-only bot never waits on a computer it doesn't use, and a switch saved alone answers without
a status rather than wait out a sleeping computer for one. ``info`` never asks.
"""

from __future__ import annotations

import ipaddress
import json
import logging
import threading
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, Optional
from urllib.parse import urlsplit

from .hold import Hold

logger = logging.getLogger(__name__)

FEATURE = "webbridge"
OBJECT = "gots.webbridge"
SETTING = "webbridge"

DEFAULT_URL = "http://127.0.0.1:10086"
# Long enough for a tunnel's round trip to a computer on another network; short enough that the
# screen asking learns a sleeping computer is away before the reader gives up on it.
STATUS_TIMEOUT_S = 8.0

# What the daemon's state is, as a word the app acts on: one per row of the failures a caller can
# tell apart from here (a reverse proxy in front of a dead daemon answers 502s or empty bodies).
READY = "ready"
NO_EXTENSION = "no_extension"
DAEMON_DOWN = "daemon_down"
UNREACHABLE = "unreachable"
NOT_WEBBRIDGE = "not_webbridge"

BUILTIN = "builtin"
ALONGSIDE = "alongside"
ONLY = "webbridge"
MODES = (BUILTIN, ALONGSIDE, ONLY)

_LOOPBACK_NAMES = frozenset({"localhost"})


class Refused(ValueError):
    """A write the setting won't take, with the code the app acts on."""

    def __init__(self, message: str, code: str) -> None:
        super().__init__(message)
        self.code = code


class AddressRefused(Refused):
    """An address the setting won't hold: the one refusal ``settings`` falls back from."""


def _loopback(host: str) -> bool:
    if host.lower() in _LOOPBACK_NAMES:
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def address(raw: Any) -> str:
    """The daemon's address as the setting keeps it: a scheme, a host, maybe a port, no path.

    ``https`` anywhere, ``http`` only on loopback. A path, a query or a login in the address is
    refused rather than dropped; what is kept is the scheme and host lowercased, with the port and an
    IPv6 address's brackets as typed.
    What an http(s) address is at all is ``link.base_address``'s rule, shared with every other
    address the plugin reads.
    """
    from .link import base_address

    if not isinstance(raw, str) or not raw.strip():
        raise AddressRefused("Type the address WebBridge answers on.", "bad_address")
    if base_address(raw) is None:
        raise AddressRefused("That isn't a web address.", "bad_address")
    kept = base_address(raw, exact=True)
    parts = urlsplit(kept or "")
    if kept is None or parts.path:
        raise AddressRefused(
            "Give WebBridge's address alone, with no path, query or login.", "bad_address"
        )
    if parts.scheme == "http" and not _loopback(parts.hostname or ""):
        raise AddressRefused(
            "Plain http is only allowed on this host's own loopback. Put WebBridge behind https "
            "to reach it from another computer.",
            "insecure_address",
        )
    return f"{parts.scheme}://{parts.netloc.lower()}"


def settings(path: Path) -> Dict[str, Any]:
    """The bot's WebBridge setting: its mode, the address, whether page scripts may run.

    A store that can't be read, or a row that isn't this shape, reads as the built-in browser alone at
    the default address: a bot must never be handed the user's browser because its setting was
    unreadable.
    """
    held: Any = None
    try:
        from .store import get_setting

        held = get_setting(path, SETTING)
    except Exception:
        logger.debug("gots: couldn't read the WebBridge setting", exc_info=True)
    held = held if isinstance(held, dict) else {}
    url = held.get("url")
    try:
        url = address(url) if url else DEFAULT_URL
    except AddressRefused:
        url = DEFAULT_URL
    return {
        "mode": held["mode"] if held.get("mode") in MODES else BUILTIN,
        "url": url,
        "scripts": held.get("scripts") is True,
    }


def save(path: Path, body: Any) -> Dict[str, Any]:
    """Writes any of ``mode``, ``url`` and ``scripts`` and answers the whole setting.

    Every field is checked before anything is written, so a refused address leaves a mode picked in
    the same request unwritten too. ``url`` null puts the default back.
    """
    if not isinstance(body, dict):
        raise Refused("Send the setting as an object.", "bad_request")
    held = settings(path)
    if "mode" in body:
        if body["mode"] not in MODES:
            raise Refused(f"mode must be one of {', '.join(MODES)}.", "bad_request")
        held["mode"] = body["mode"]
    if "scripts" in body:
        if not isinstance(body["scripts"], bool):
            raise Refused("scripts must be true or false.", "bad_request")
        held["scripts"] = body["scripts"]
    if "url" in body:
        held["url"] = DEFAULT_URL if body["url"] is None else address(body["url"])
    from . import browse
    from .store import put_setting

    # One way into the user's Chrome at a time (`browse.set_mode`).
    if uses_chrome(held["mode"]) and browse.uses_chrome(browse.mode_of(path)):
        browse.set_mode(path, browse.BUILTIN)
    put_setting(path, SETTING, held)
    return settings(path)


def probe(url: str, timeout: float = STATUS_TIMEOUT_S) -> Dict[str, Any]:
    """Asks the daemon at ``url`` how it is, and answers one state word with what it said.

    Never raises: every way the ask can end is a state, since the answer is for a screen to draw. An
    address ``address()`` wouldn't keep is never opened (``_fetch``).
    """
    try:
        said = _fetch(url, "/status", None, timeout, 64 * 1024)
    except CommandFailed as failed:
        # The transport's words, as a screen's states: a slow answer is an unreachable daemon, and
        # an oversized one no daemon's.
        if failed.code in (DAEMON_DOWN, UNREACHABLE, NOT_WEBBRIDGE):
            return _status(failed.code)
        return _status(UNREACHABLE if failed.code == "timeout" else NOT_WEBBRIDGE)
    if "running" not in said:
        return _status(NOT_WEBBRIDGE)
    version = said.get("version") if isinstance(said.get("version"), str) else None
    update = any(said.get(key) for key in ("version_mismatch", "skill_mismatch", "update_available"))
    if said.get("running") is not True:
        return _status(DAEMON_DOWN, version, update)
    if said.get("extension_connected") is not True:
        return _status(NO_EXTENSION, version, update)
    return _status(READY, version, update)


def _status(state: str, version: Optional[str] = None, update: bool = False) -> Dict[str, Any]:
    return {"state": state, "version": version, "update": update}


def uses_chrome(mode: Any) -> bool:
    """Whether a mode puts the user's Chrome in the bot's hands: beside the built-in browser, or alone."""
    return mode in (ALONGSIDE, ONLY)


def asks(held: Dict[str, Any], before: Optional[Dict[str, Any]] = None) -> bool:
    """Whether an answer about ``held`` asks the daemon: only while WebBridge is in use, and after a
    write (``before`` the setting it replaced) only where the address or the mode moved, the two
    things a status is about."""
    if not uses_chrome(held.get("mode")):
        return False
    return before is None or any(before.get(key) != held.get(key) for key in ("url", "mode"))


def record(held: Dict[str, Any], answer: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """The route pair's answer: the setting, the default address, and how the daemon is — or
    ``null`` where nothing asked, which the app reads as "keep what you last heard"."""
    return {"object": OBJECT, **held, "default_url": DEFAULT_URL, "status": answer}


CONTROL_FEATURE = "webbridge_control"
_holds: Dict[str, Hold] = {}
_holds_lock = threading.Lock()


def _hold(path: Path) -> Hold:
    with _holds_lock:
        return _holds.setdefault(str(path), Hold())


def hold(path: Path, who: Any) -> Dict[str, Any]:
    """Hand this bot's WebBridge browser to ``bot`` or ``human`` (``hold.py``)."""
    try:
        return _hold(path).set(who)
    except ValueError as exc:
        raise Refused(str(exc), "bad_control") from None


def human_holds(path: Path) -> bool:
    return _hold(path).human


def control_of(path: Path) -> str:
    """Who holds this bot's Chrome now: ``bot`` or ``human``."""
    return _hold(path).get()["control"]


COMMAND_TIMEOUT_S = 120.0
# A reply over this is refused as `too_large`: a page's text or a tree is read by a model, and one the
# size of a whole page's markup would crowd out the turn. A capture, which rides base64 inside its
# reply, may ask for more (`command`'s ``limit``).
REPLY_MAX = 4 * 1024 * 1024


class CommandFailed(RuntimeError):
    """A command that didn't do what was asked, with the code the caller acts on.

    The daemon's own codes (``extension_not_connected`` and the rest) come through as it sent them;
    the ones a caller can only tell from here are ``unreachable``, ``daemon_down`` and
    ``not_webbridge``, the same words ``probe`` answers.
    """

    def __init__(self, message: str, code: str) -> None:
        super().__init__(message)
        self.code = code


def command(
    url: str,
    action: str,
    args: Optional[Dict[str, Any]] = None,
    session: str = "",
    timeout: float = COMMAND_TIMEOUT_S,
    limit: int = REPLY_MAX,
) -> Any:
    """Sends one action to the daemon at ``url`` in the tab group ``session``, and answers its data.

    Raises ``CommandFailed`` with a code for every way it can fail, so no caller reads a message.
    """
    payload = json.dumps({"action": action, "args": args or {}, "session": session}).encode()
    said = _fetch(url, "/command", payload, timeout, limit, action)
    if "ok" not in said:
        raise CommandFailed(_NOT_WEBBRIDGE, NOT_WEBBRIDGE)
    if said.get("ok") is not True:
        error = said.get("error") if isinstance(said.get("error"), dict) else {}
        code = error.get("code") if isinstance(error.get("code"), str) else "refused"
        message = error.get("message") if isinstance(error.get("message"), str) else ""
        raise CommandFailed(message or f"WebBridge refused {action}.", code)
    return said.get("data")


def _fetch(
    url: str, path: str, payload: Optional[bytes], timeout: float, limit: int, action: str = "status"
) -> Dict[str, Any]:
    """One request to the daemon, answered as the JSON object it sent. ``probe`` and ``command`` both
    read through it, so a proxy's way of answering for a dead daemon is taught once.

    Only an address ``address()`` keeps is opened, so no other scheme reaches ``urlopen``.
    """
    try:
        request = urllib.request.Request(
            f"{address(url)}{path}",
            data=payload,
            method="POST" if payload is not None else "GET",
            headers={"Content-Type": "application/json", "Accept": "application/json"},
        )
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                body = response.read(limit + 1)
        except urllib.error.HTTPError as error:
            # A tunnel or proxy in front of a dead daemon answers for it with a gateway error.
            if error.code in (502, 503, 504):
                raise CommandFailed(_DOWN, DAEMON_DOWN) from None
            body = error.read(limit + 1)
            # Another error with nothing in it is a server that isn't the daemon, not a dead one.
            if not body.strip():
                raise CommandFailed(_NOT_WEBBRIDGE, NOT_WEBBRIDGE) from None
    except CommandFailed:
        raise
    except TimeoutError:
        raise CommandFailed(
            f"WebBridge didn't answer {action} in {int(timeout)} seconds.", "timeout"
        ) from None
    except (urllib.error.URLError, OSError, ValueError):
        raise CommandFailed(_UNREACHABLE, UNREACHABLE) from None
    if not body.strip():
        # The same proxy answers empty bodies for a while before its first 502.
        raise CommandFailed(_DOWN, DAEMON_DOWN)
    if len(body) > limit:
        raise CommandFailed("WebBridge's reply was too large to read.", "too_large")
    try:
        said = json.loads(body)
    except ValueError:
        raise CommandFailed(_NOT_WEBBRIDGE, NOT_WEBBRIDGE) from None
    if not isinstance(said, dict):
        raise CommandFailed(_NOT_WEBBRIDGE, NOT_WEBBRIDGE)
    return said


_DOWN = "WebBridge's daemon isn't answering on the user's computer. Ask them to start it."
_UNREACHABLE = "WebBridge can't be reached: the user's computer, or the way to it, is down."
_NOT_WEBBRIDGE = "Something other than WebBridge answered at this bot's WebBridge address."
