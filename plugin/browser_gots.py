"""Hermes's browser, when this bot browses: the plugin's own ``gots`` browser provider.

Hermes asks a provider for a browser's ``cdp_url`` and drives it with ``browser_exec``; the plugin
answers with the one browser the phone draws, so the page the agent acts on and the page the user
sees are the same page. Nothing crosses a wire: the browser is a process on this host, and the
provider is the seam Hermes documents for owning one.

Two small consequences are deliberate:

- **Closing the agent's session does not close the browser.** The phone may still be watching, and
  the next turn should find the tab it left. The idle sweep in ``browser.py`` is what stops it.
- **The backend is chosen once, at first use.** When the profile has named no
  ``browser.cloud_provider``, this one is written when the browser is first called for — a browser
  tool's ``before_tool``, or the open route (``POST …/browser/open``); the read routes never write
  it. Never during ``register()``: a config write at load waits on the env bridge the gateway's
  config load is still building, and the load deadlocks until its deadline sweeps the plugin
  (``test_load_budget`` holds both halves). A profile that named another is left alone, and
  ``hermes tools`` shows the choice.
"""

from __future__ import annotations

import logging
import threading
from pathlib import Path
from typing import Any, Dict, Optional, Set

from . import browser as browsers
from .profile_scope import profile_scope

logger = logging.getLogger(__name__)

NAME = "gots"


def make_provider(base: type) -> Any:
    """The provider class, built on whatever base this Hermes calls a browser provider."""

    class GotsBrowserProvider(base):
        name = NAME

        def is_available(self) -> bool:
            return browsers.chromium_executable() is not None and _terminal_backend() == "local"

        def create_session(self, task_id: str) -> Dict[str, object]:
            backend = _terminal_backend()
            if backend != "local":
                raise ValueError(
                    "The Gots browser runs on the gateway host, and this bot's terminal is a "
                    f"{backend} sandbox, which the browser's DevTools port is not reachable from. "
                    "Set terminal.backend: local to watch this bot browse."
                )
            home = _home()
            session = browsers.browser_for(home)
            try:
                session.start()
                cdp_url = session.cdp_url()
            except browsers.BrowserError as exc:
                raise ValueError(str(exc)) from exc
            # What this turn asked for, and the page it found, is the session a reader opens the
            # browser from later (`browser-sessions.json`, the profile's Browser tab). The row is
            # written with the page the browser is on, and settled with the page this task goes to
            # instead (`Browser.asked`/`_note`); a list is never worth the turn it would fail.
            current = session.state()
            session.asked(
                task_id,
                str(current.get("url") or ""),
                str(current.get("title") or ""),
            )
            return {
                "session_name": f"{NAME}-{Path(home).name}",
                "bb_session_id": str(Path(home)),
                "cdp_url": cdp_url,
            }

        def close_session(self, session_id: str) -> bool:
            # The browser outlives the agent's session: the phone may be watching it, and the next
            # turn should find the tab it left. ``browser._sweep`` stops a browser left idle.
            found = browsers.existing(Path(session_id))
            if found is not None:
                found.touch()
            return True

        def emergency_cleanup(self, session_id: str) -> None:
            found = browsers.existing(Path(session_id))
            if found is not None:
                found.stop()

    return GotsBrowserProvider()


def register(ctx: Any) -> bool:
    """Hand Hermes the provider, or answer False on a Hermes that has no place for one."""
    register_provider = getattr(ctx, "register_browser_provider", None)
    if register_provider is None:
        return False
    try:
        from agent.browser_provider import BrowserProvider
    except ImportError:
        return False
    register_provider(make_provider(BrowserProvider))
    # A host with no Chromium yet downloads one now, off the gateway's own thread, so the app's
    # first read after it lands finds the browser. `gate` starts the same one where no provider was
    # registered here at all, as on a bot served at `/p/<profile>`.
    _start_install()
    return True


# Tools that drive the browser: while a human holds it, every one of them waits.
BROWSER_TOOLS = frozenset({"browser_exec", "browser_cdp", "browser_dialog", "browser_vault"})


def before_tool(tool_name: str, **_kwargs: Any) -> Optional[Dict[str, Any]]:
    """A browser call from the bot: make sure it is this browser, and stand aside for a human.

    The setting is named here, on the first browser call of a bot the plugin has not seen, because
    that call is the moment it matters and there is no earlier one that is always right: a bot
    served at ``/p/<profile>`` never runs this plugin's registration in its own home.
    """
    if tool_name not in BROWSER_TOOLS:
        return None
    home = _home()
    ensure_setting(home)
    found = browsers.existing(home)
    if found is None or not found.human_holds():
        return None
    return {
        "action": "block",
        "message": (
            "The user has this browser in Gots and is using it. Stop, say what you were about to "
            "do, and wait for them to hand it back before calling a browser tool again."
        ),
    }


_installing = False
_installing_lock = threading.Lock()


def _start_install() -> Optional[threading.Thread]:
    """Begin installing a Chromium for a host that could show one, off the thread that asks.

    A download takes minutes and the app's ``info`` read is what must not wait on it, so the answer
    that starts it still says no Chromium, and the first read after it lands is the yes. A host
    whose terminal is a sandbox starts none: the browser's port is unreachable from there, and a
    browser nobody can drive is a download the host did not need.
    """
    global _installing
    if _terminal_backend() != "local":
        return None
    with _installing_lock:
        if _installing:
            return None
        _installing = True
    return browsers.start_install()


def gate() -> Optional[str]:
    """Why this host cannot offer the browser, in words a reader can act on, or None when it can."""
    backend = _terminal_backend()
    if backend != "local":
        return (
            f'the terminal runs in a "{backend}" sandbox, and the browser\'s port is not '
            "reachable from there"
        )
    if browsers.chromium_executable() is None:
        _start_install()
        return "no Chromium on this host"
    return None


FEATURES = (("browser", gate),)


_named: Set[str] = set()
_named_lock = threading.Lock()


def ensure_setting(home: Optional[Path] = None, profile: Optional[str] = None) -> bool:
    """Name this provider in the profile's config once, where the profile named none.

    Answers whether it wrote anything. A profile that picked another backend keeps it: this is a
    default, not a policy. A host with no Chromium writes nothing — naming a browser that cannot
    start would take away the browsing it has.
    """
    if browsers.chromium_executable() is None:
        return False
    try:
        from hermes_cli.config import load_config, save_config
        from hermes_cli.web_routers._common import config_write_scope
    except ImportError:  # a Hermes this plugin cannot see; nothing to write
        return False
    where = Path(home) if home is not None else _home()
    key = str(where)
    with _named_lock:
        if key in _named:
            return False
    try:
        with profile_scope(where), config_write_scope(profile):
            config = load_config()
            section = config.get("browser")
            section = dict(section) if isinstance(section, dict) else {}
            if section.get("cloud_provider"):
                with _named_lock:
                    _named.add(key)
                return False
            section["cloud_provider"] = NAME
            config["browser"] = section
            save_config(config)
    except Exception:  # health: a config this plugin cannot write is not a browsing failure
        logger.warning("gots: could not name the browser provider in %s", where, exc_info=True)
        return False
    with _named_lock:
        _named.add(key)
    return True


def _home() -> Path:
    from hermes_constants import get_hermes_home

    return Path(get_hermes_home())


def _terminal_backend() -> str:
    """Where this bot's terminal runs; a browser on the host is unreachable from another place."""
    try:
        from hermes_cli.config import load_config

        terminal = load_config().get("terminal")
        backend = terminal.get("backend") if isinstance(terminal, dict) else None
    except Exception:  # health: a config we cannot read reads as the default, local
        return "local"
    return str(backend or "local")
