"""browse: the user's own Chrome, tab by tab, through the ``browse`` relay on the bot's host.

browse (``@opencode/browse``, MIT) is an extension in the user's Chrome and a relay on the computer
the bot runs on. The extension dials out to the relay, so no address is typed anywhere: this module
finds the relay on loopback, and starts it with browse's own command where it has gone to sleep
(it stops itself after half an hour unused). A Chrome on another computer is paired to the same relay
with ``browse install --remote``, which is browse's setting and not one of ours.

What a bot is given is narrower than what the relay holds. Its tabs are the ones it opened, all in
one tab group of its own (``group_for``), and the ones the user lent from browse's toolbar button; a
tab another bot or another agent opened is never named to it.

Who drives is kept per tab, not per browser, so a bot can go on in one tab while the user signs in
in another (``take``). The hold, the message a bot left when it got stuck (``wait``) and the chats a
hold stopped are kept in the host's store, one record for all its bots, since a lent tab is every
bot's. A host that restarts while the user is typing a password must not hand that page back to a bot.
"""

from __future__ import annotations

import json
import logging
import os
import re
import shutil
import subprocess
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, NamedTuple, Optional

from .hold import BOT, HUMAN

logger = logging.getLogger(__name__)

FEATURE = "browse"
OBJECT = "gots.browse"
SETTING = "browse"
TABS_SETTING = "browse_tabs"

BUILTIN = "builtin"
ALONGSIDE = "alongside"
ONLY = "browse"
MODES = (BUILTIN, ALONGSIDE, ONLY)

READY = "ready"
# Paired, but no browser is on the line: Chrome is shut, or its computer is asleep.
NO_BROWSER = "no_browser"
NOT_PAIRED = "not_paired"
STOPPED = "stopped"
NOT_INSTALLED = "not_installed"

# The relay's own port, then the ones it falls back to when another program holds it.
PORTS = (19988, *range(19990, 19998))
FIND_TIMEOUT_S = 1.0
START_TIMEOUT_S = 15.0
# A relay that has just started waits about a second for the extension to dial back in.
RECONNECT_S = 4.0
CALL_TIMEOUT_S = 60.0
REPLY_MAX = 40 * 1024 * 1024
MESSAGE_MAX = 300
# What a tab's hold or message is worth keeping for: long past any sign-in, short of a store that
# collects every tab ever taken over.
KEEP_S = 7 * 24 * 3600
# A chat at work in the tab it used last is written down again no oftener than this.
USED_AGAIN_S = 30.0

# Loopback is never a proxy's business, whatever the process's environment names one for.
_opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
_starting = threading.Lock()


class Refused(ValueError):
    """What browse, or the bot's setting for it, won't do, with the code the caller acts on."""

    def __init__(self, message: str, code: str) -> None:
        super().__init__(message)
        self.code = code


# ── the setting ──────────────────────────────────────────────────────────────────────────────────


def mode_of(path: Path) -> str:
    """How the bot uses browse. A store that can't be read is the built-in browser alone: a bot is
    never handed the user's Chrome because its setting was unreadable."""
    try:
        from .store import get_setting

        held = get_setting(path, SETTING)
    except Exception:
        logger.debug("gots: couldn't read the browse setting", exc_info=True)
        return BUILTIN
    mode = held.get("mode") if isinstance(held, dict) else None
    return mode if mode in MODES else BUILTIN


def uses_chrome(mode: Any) -> bool:
    return mode in (ALONGSIDE, ONLY)


def set_mode(path: Path, mode: Any) -> str:
    """Writes the mode. A bot has one way into the user's Chrome at a time, so turning this one on
    turns WebBridge off (``webbridge.save`` does the same the other way)."""
    if mode not in MODES:
        raise Refused(f"mode must be one of {', '.join(MODES)}.", "bad_request")
    from . import webbridge
    from .store import put_setting

    if uses_chrome(mode) and webbridge.uses_chrome(webbridge.settings(path)["mode"]):
        webbridge.save(path, {"mode": webbridge.BUILTIN})
    put_setting(path, SETTING, {"mode": mode})
    return mode


# ── the relay ────────────────────────────────────────────────────────────────────────────────────


def _token() -> Optional[str]:
    """The relay's token, read where browse writes it. The two variables move browse's folder for
    the whole host, so they are the process's own and no profile's."""
    root = os.environ.get("OPENCODE_BROWSER_HOME")
    data = os.environ.get("XDG_DATA_HOME") or ""
    if root:
        folder = Path(root)
    elif Path(data).is_absolute():
        folder = Path(data) / "browse"
    else:
        folder = Path.home() / ".local" / "share" / "browse"
    try:
        return (folder / "relay-token").read_text().strip() or None
    except OSError:
        return None


def _binary() -> Optional[str]:
    """The ``browse`` command. A service's PATH often leaves out ``~/.local/bin``, where it installs."""
    own = Path.home() / ".local" / "bin" / "browse"
    return shutil.which("browse") or (str(own) if own.is_file() else None)


def _ask(port: int, path: str, token: Optional[str], body: Any, timeout: float) -> Any:
    headers = {"Accept": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if body is not None:
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(
        f"http://127.0.0.1:{port}{path}",
        data=json.dumps(body).encode() if body is not None else None,
        headers=headers,
    )
    with _opener.open(request, timeout=timeout) as response:
        raw = response.read(REPLY_MAX + 1)
    if len(raw) > REPLY_MAX:
        raise ValueError("too large")
    return json.loads(raw)


def _port() -> Optional[int]:
    """The port the relay answers on. It says what it is before it is sent the token."""
    for port in PORTS:
        try:
            said = _ask(port, "/version", None, None, FIND_TIMEOUT_S)
        except (OSError, ValueError):
            continue
        if isinstance(said, dict) and str(said.get("pairing") or "").startswith("opencode-browser"):
            return port
    return None


def _start() -> Optional[int]:
    """Starts the relay with browse's own command, which any of its commands does."""
    binary = _binary()
    if binary is None:
        return None
    with _starting:
        port = _port()
        if port is not None:
            return port
        try:
            subprocess.run(
                [binary, "tabs"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL, timeout=START_TIMEOUT_S, check=False,
            )
        except (OSError, subprocess.TimeoutExpired):
            logger.warning("gots: couldn't start the browse relay", exc_info=True)
        port = _port()
        deadline = time.monotonic() + RECONNECT_S
        while port is not None and time.monotonic() < deadline:
            if _state(port) != NO_BROWSER:
                break
            time.sleep(0.25)
        return port


def _state(port: int) -> str:
    try:
        said = _ask(port, "/extension/status", _token(), None, FIND_TIMEOUT_S)
    except (OSError, ValueError):
        return STOPPED
    if said.get("connected") is True:
        return READY
    return NO_BROWSER if said.get("pairingState") == "paired-offline" else NOT_PAIRED


def status() -> str:
    """How browse is on this host, as one word a screen draws."""
    port = _port() or _start()
    if port is None:
        return STOPPED if _binary() else NOT_INSTALLED
    return _state(port)


_WHY = {
    NO_BROWSER: "Your Chrome isn't connected to browse right now.",
    NOT_PAIRED: "No Chrome is paired with browse on this host yet.",
    STOPPED: "browse isn't running on this host.",
    NOT_INSTALLED: "browse isn't installed on this host.",
}


def call(name: str, arguments: Dict[str, Any], timeout: float = CALL_TIMEOUT_S) -> Dict[str, Any]:
    """One browse tool, answered as the relay sends it: ``content`` parts, maybe ``structuredContent``.

    The relay's own failures are sentences with no code, so they come through as ``browse_failed``
    with its words; what is wrong with the relay itself has a code of ours.
    """
    port = _port() or _start()
    token = _token()
    if port is None or token is None:
        state = STOPPED if _binary() else NOT_INSTALLED
        raise Refused(_WHY[state], state)
    try:
        said = _ask(port, "/tools/call", token, {"name": name, "arguments": arguments}, timeout)
    except TimeoutError:
        raise Refused(f"Chrome didn't answer in {int(timeout)} seconds.", "timeout") from None
    except urllib.error.HTTPError as error:
        raise Refused(f"browse refused the call ({error.code}).", "browse_failed") from None
    except (OSError, ValueError):
        raise Refused(_WHY[STOPPED], STOPPED) from None
    if not isinstance(said, dict):
        raise Refused("browse sent something this host can't read.", "browse_failed")
    if said.get("isError"):
        state = _state(port)
        if state != READY:
            raise Refused(_WHY[state], state)
        raise Refused(text_of(said) or "browse couldn't do that.", "browse_failed")
    return said


def text_of(answer: Dict[str, Any]) -> str:
    parts = answer.get("content")
    return "\n".join(
        str(part.get("text") or "")
        for part in (parts if isinstance(parts, list) else [])
        if isinstance(part, dict) and part.get("type") == "text"
    )


def data_of(answer: Dict[str, Any]) -> Dict[str, Any]:
    """The answer's object: some tools send it beside the text, the rest as the text."""
    found = answer.get("structuredContent")
    if not isinstance(found, dict):
        try:
            found = json.loads(text_of(answer))
        except ValueError:
            found = None
    return found if isinstance(found, dict) else {}


def image_of(answer: Dict[str, Any]) -> str:
    """The base64 picture a screenshot answered."""
    for part in answer.get("content") or []:
        if isinstance(part, dict) and part.get("type") == "image" and isinstance(part.get("data"), str):
            return part["data"]
    raise Refused("Chrome sent no picture of the page.", "bad_capture")


# ── the bot's tabs ───────────────────────────────────────────────────────────────────────────────


def group_for(home: Path) -> str:
    """The bot's tab group, which is also its label in the user's Chrome."""
    from .host_env import profile_name

    slug = re.sub(r"[^a-z0-9-]+", "-", str(profile_name(home) or "").lower()).strip("-")
    return f"gots-{slug or 'default'}"


def tabs(home: Path) -> List[Dict[str, Any]]:
    """The tabs this bot may use, as the relay lists them."""
    listed = data_of(call("tabs", {"action": "list"})).get("tabs")
    group = group_for(home)
    return [
        tab
        for tab in (listed if isinstance(listed, list) else [])
        if isinstance(tab, dict)
        and isinstance(tab.get("tab"), int)
        and (tab.get("lent") is True or tab.get("group") == group)
    ]


def tab_id(value: Any) -> int:
    if isinstance(value, int) and not isinstance(value, bool):
        return value
    if isinstance(value, str) and value.strip().isdecimal():
        return int(value)
    raise Refused("Name the tab by its number.", "bad_request")


def find(home: Path, value: Any) -> Dict[str, Any]:
    """One of this bot's tabs. A tab that is somebody else's reads the same as one that is gone."""
    wanted = tab_id(value)
    for tab in tabs(home):
        if tab["tab"] == wanted:
            return tab
    raise Refused("That tab isn't open any more.", "no_tab")


# ── who drives a tab ─────────────────────────────────────────────────────────────────────────────

# One record for the whole host, in the root profile's store: a tab is one page in one Chrome, and a lent
# one is every bot's, so whichever bot's screen gives it back ends the hold for all of them.


class Waiting(NamedTuple):
    """A chat to send on once a tab is free, and the home of the bot it belongs to."""

    home: Path
    session: str


def _store(home: Path) -> Path:
    from .host_env import root_home
    from .store import db_path

    return db_path(root_home(home))


def _bot(home: Path) -> str:
    from .host_env import profile_name

    return profile_name(home)


def _home_of(home: Path, bot: str) -> Path:
    from .host_env import root_home

    return root_home(home) if bot == "default" else root_home(home) / "profiles" / bot


def notes(home: Path) -> Dict[int, Dict[str, Any]]:
    """What is kept about this host's tabs. Raises where the store can't be read."""
    from .store import get_setting

    return _clean(get_setting(_store(home), TABS_SETTING))


def _clean(raw: Any) -> Dict[int, Dict[str, Any]]:
    kept = {}
    for key, note in (raw if isinstance(raw, dict) else {}).items():
        if str(key).isdecimal() and isinstance(note, dict):
            kept[int(key)] = note
    return kept


def _change(home: Path, tab: int, mutate: Any) -> Any:
    from .store import update_setting

    def write(raw: Any) -> Any:
        now = time.time()
        kept = {k: v for k, v in _clean(raw).items() if now - float(v.get("at") or 0) < KEEP_S}
        note = kept.pop(tab, {})
        result = mutate(note)
        if note.get("control") == HUMAN or note.get("wait") or note.get("stopped") or note.get("used"):
            kept[tab] = {**note, "at": now}
        return ({str(k): v for k, v in kept.items()} or None), result

    return update_setting(_store(home), TABS_SETTING, write)


def held(home: Path, tab: int) -> bool:
    """Whether a person drives this tab. One that can't be read is held: they may be typing a
    password into it."""
    try:
        return notes(home).get(tab, {}).get("control") == HUMAN
    except Exception:
        logger.warning("gots: couldn't read who holds a browse tab", exc_info=True)
        return True


def any_held(home: Path) -> bool:
    try:
        return any(note.get("control") == HUMAN for note in notes(home).values())
    except Exception:
        logger.warning("gots: couldn't read who holds the browse tabs", exc_info=True)
        return True


def take(home: Path, tab: int) -> None:
    """The user takes a tab: every bot's tools for it are refused until ``give_back``."""

    def mutate(note: Dict[str, Any]) -> None:
        note["control"] = HUMAN

    _change(home, tab, mutate)


def give_back(home: Path, tab: int, gone: bool = False) -> List[Waiting]:
    """The user is done with a tab, or it is closed (``gone``), and what is kept about it goes.
    Answers the chats that were waiting for it, of any bot, which the caller sends on: the one that
    asked for help, and any a hold stopped mid-turn.

    The chat at work there is kept while the tab is still open, so a phone watching it still draws it."""

    def mutate(note: Dict[str, Any]) -> List[Dict[str, Any]]:
        asked, stopped, used = note.get("wait"), note.get("stopped"), note.get("used")
        note.clear()
        # The chat that worked there still does: a phone watching it keeps drawing this tab.
        if used and not gone:
            note["used"] = used
        return [asked, *(stopped if isinstance(stopped, list) else [])]

    chats = [
        Waiting(_home_of(home, str(one["bot"])), str(one["session"]))
        for one in _change(home, tab, mutate)
        if isinstance(one, dict) and one.get("bot") and one.get("session")
    ]
    return list(dict.fromkeys(chats))


def wait(home: Path, tab: int, session: str, message: str) -> None:
    """The bot is stuck in a tab and has asked for the user. The newest ask is the one shown; a chat
    whose ask it replaces is still sent on when the tab comes back."""
    chat = {"bot": _bot(home), "session": session}

    def mutate(note: Dict[str, Any]) -> None:
        before = _asker(note)
        if before and before != chat:
            _stop(note, before)
        note["wait"] = {**chat, "message": message, "asked_at": time.time()}

    _change(home, tab, mutate)


def _asker(note: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    asked = note.get("wait")
    return {"bot": asked.get("bot"), "session": asked.get("session")} if isinstance(asked, dict) else None


def _stop(note: Dict[str, Any], chat: Dict[str, Any]) -> None:
    stopped = note.get("stopped") if isinstance(note.get("stopped"), list) else []
    note["stopped"] = [*(one for one in stopped if one != chat), chat][-8:]


def stopped(home: Path, tab: int, session: str) -> None:
    """A chat was refused a tab the user holds, so it hears when they give it back."""

    def mutate(note: Dict[str, Any]) -> None:
        # Given back between the refusal and this write: there is nothing left to wait for.
        if note.get("control") == HUMAN:
            _stop(note, {"bot": _bot(home), "session": session})

    _change(home, tab, mutate)


def moved_on(home: Path, tab: int, session: str) -> None:
    """The bot is using the tab again, so what it asked for there is settled: the user did it at
    their own computer, or answered in the chat."""
    chat = {"bot": _bot(home), "session": session}
    if _asker(notes(home).get(tab, {})) != chat:
        return

    def mutate(note: Dict[str, Any]) -> None:
        if _asker(note) == chat:
            note.pop("wait", None)

    _change(home, tab, mutate)


def watched(home: Path, session: str) -> Optional[int]:
    """The tab this bot's chat used last, which a phone watching the chat draws in it."""
    bot, best = _bot(home), None
    for tab, note in notes(home).items():
        used = note.get("used")
        if isinstance(used, dict) and used.get("bot") == bot and used.get("session") == session:
            at = float(used.get("at") or 0)
            if best is None or at > best[0]:
                best = (at, tab)
    return best[1] if best else None


def used(home: Path, tab: int, session: str) -> None:
    """The chat is at work in this tab. Written again only when another tab was its last, or a while
    has passed, so a bot clicking through a page costs no write a call. Never raises."""
    try:
        note = notes(home).get(tab, {}).get("used")
        if (
            isinstance(note, dict)
            and time.time() - float(note.get("at") or 0) < USED_AGAIN_S
            and watched(home, session) == tab
        ):
            return
        chat = {"bot": _bot(home), "session": session}

        def mutate(kept: Dict[str, Any]) -> None:
            kept["used"] = {**chat, "at": time.time()}

        _change(home, tab, mutate)
    except Exception:
        logger.warning("gots: couldn't note which tab a chat uses", exc_info=True)


def shown(home: Path, tab: Dict[str, Any], note: Dict[str, Any], human: bool) -> Dict[str, Any]:
    """One tab as the app reads it on this bot's screens. Another bot's ask is not this one's to show."""
    asker = _asker(note)
    asked = note["wait"] if asker and asker["bot"] == _bot(home) else None
    return {
        "tab": tab["tab"],
        "url": str(tab.get("url") or ""),
        "title": str(tab.get("title") or ""),
        "lent": tab.get("lent") is True,
        "control": HUMAN if human else BOT,
        "waiting": {
            "message": str(asked.get("message") or ""),
            "session": str(asked.get("session") or ""),
            "asked_at": asked.get("asked_at"),
        }
        if asked
        else None,
    }
