"""The bot's own browser: one headless Chromium per bot, and the pump that feeds the screen.

The browser is the agent's browser — Hermes drives it over CDP (the plugin's ``gots`` provider
hands it the same ``cdp_url`` every time), so what the phone draws is the page the agent is on, and
a tap from the phone lands in the same page it is reading.

One browser per profile home, profiled under ``<HERMES_HOME>/plugin-data/gots/browser-profile``, so
a login survives between turns the way a person's browser does. Nothing is launched until something
asks for it, and a browser nothing has driven or looked at for ``IDLE_STOP_S`` is stopped.

The pump is one thread per browser holding one CDP connection: it keeps the newest JPEG from
``Page.startScreencast``, the page's address, and the queue of input the phone sent. Every send from
another thread goes through that queue, so one thread owns the socket and a timeout on ``recv`` is
what lets it drain.
"""

from __future__ import annotations

import base64
import importlib
import json
import logging
import os
import secrets
import shutil
import signal
import subprocess
import threading
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from . import browser_sessions
from .hold import BOT, HUMAN, Hold

logger = logging.getLogger(__name__)

# The page is a laptop's window, 16:9 and at least 720p: the agent browses what the reader will see,
# and a phone's 390px made every site serve its narrow layout — a page too small to read once the
# phone had drawn it. The phone scrolls sideways over this one instead. The size is enforced by
# `Emulation.setDeviceMetricsOverride` rather than the window, since a headless Chromium clamps its
# window to a 500px minimum and hands back 200px less height than it was asked for.
WIDTH, HEIGHT = 1280, 720
# JPEG quality as the screencast hands it over: 720p at 60 keeps a page's body text legible once the
# phone has drawn the frame, where 50 smeared it.
FRAME_QUALITY = 60
IDLE_STOP_S = 30 * 60
LAUNCH_TIMEOUT_S = 30.0
ACT_TIMEOUT_S = 10.0

# Why each: no first-run tab or default-browser bar, no field-trial or update pings, no component
# downloads, nothing installed behind the agent's back, and no keyring prompt on an unattended host.
FLAGS: Tuple[str, ...] = (
    "--headless=new",
    "--remote-debugging-port=0",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-default-apps",
    "--disable-sync",
    "--disable-features=Translate",
    "--disable-dev-shm-usage",
)
# What a kernel that refuses Chromium's own sandbox is launched with the second time.
SANDBOX_BYPASS: Tuple[str, ...] = ("--no-sandbox", "--disable-dev-shm-usage")


class BrowserError(RuntimeError):
    """Something a person can act on: no Chromium, a launch that never answered, a dead browser."""


def chromium_executable() -> Optional[str]:
    """The Chromium to drive: Hermes's own pick when this host has Hermes importable, else the
    binaries a host is likely to carry, so a test outside Hermes can still find one."""
    try:
        from hermes_cli.browser_runtime import chromium_executable as hermes_pick

        found = hermes_pick()
        if found and os.path.isfile(found):
            return found
    except Exception:  # health: no Hermes here is a host we can still serve
        logger.debug("gots: no Hermes browser runtime to ask for a Chromium", exc_info=True)
    pinned = Path("/etc/hermes/chromium-executable-path")
    try:
        if pinned.is_file():
            found = pinned.read_text(encoding="utf-8").strip()
            if found and os.path.isfile(found):
                return found
    except OSError:
        pass
    for name in ("chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "chrome"):
        found = shutil.which(name)
        if found:
            return found
    roots = [
        os.environ.get("PLAYWRIGHT_BROWSERS_PATH", ""),
        str(Path.home() / "pw-browsers"),
        str(Path.home() / ".cache" / "ms-playwright"),
    ]
    for root in roots:
        if not root or not os.path.isdir(root):
            continue
        for found in sorted(Path(root).glob("chromium*/**/chrome"), reverse=True):
            if found.is_file():
                return str(found)
    return None


_install_lock = threading.Lock()
# One ask per process: Hermes's own launcher keeps the same flag, and a host that cannot install
# (no launcher, no network) would otherwise pay for the attempt on every read.
_install_tried = False
# Whether ``start_install`` has started that ask's thread, so a burst of reads starts one.
_install_started = False


def install_chromium() -> Optional[str]:
    """The Chromium to drive, having asked Hermes to install one where this host has none.

    Hermes's launcher runs its package manager's ``ensure`` for the life of the process, so this
    asks it at most once too. It blocks for as long as a download takes and must never be called
    from a read: ``browser_gots.gate`` starts it on a thread and lets the next answer be the yes.
    """
    global _install_tried
    found = chromium_executable()
    if found:
        return found
    with _install_lock:
        if _install_tried:
            return chromium_executable()
        _install_tried = True
    chromium_ready = _launcher_install()
    if chromium_ready is None:
        logger.debug("gots: no Hermes launcher to install a Chromium with")
        return chromium_executable()
    try:
        installed = chromium_ready()
    except Exception:
        logger.warning("gots: couldn't install a Chromium", exc_info=True)
        return chromium_executable()
    if isinstance(installed, str) and os.path.isfile(installed):
        logger.info("gots: installed the Chromium this host browses with")
        return installed
    found = chromium_executable()
    if found:
        logger.info("gots: installed the Chromium this host browses with")
    return found


def start_install(name: str = "gots-chromium") -> Optional[threading.Thread]:
    """Begin ``install_chromium`` off the thread that asks, unless this process already asked.

    A download takes minutes, and every caller is a read that must not wait on it: the answer that
    starts it still says no Chromium, and the first read after it lands is the yes.
    """
    global _install_started
    with _install_lock:
        if _install_started or _install_tried:
            return None
        _install_started = True
    thread = threading.Thread(target=install_chromium, name=name, daemon=True)
    thread.start()
    return thread


def _launcher_install() -> Optional[Callable[[], Any]]:
    """Hermes's own ``chromium_ready``, wherever this Hermes keeps its launcher.

    Hermes moved the launcher from ``tools/`` to ``browser/`` (2026-11-30, in every release since
    0.23.6), and its answer from a path to ``(ready, hint)``; ``install_chromium`` reads the disk
    afterwards rather than the answer, so either shape works.
    """
    for module in ("browser.launcher", "tools.browser_launcher"):
        try:
            found = getattr(importlib.import_module(module), "chromium_ready", None)
        except Exception:  # health: a Hermes without this module may have the other
            continue
        if callable(found):
            return found
    return None


class LaunchTimeout(BrowserError):
    """A launch that never answered in the time it was given."""


def devtools_endpoint(
    profile: Path, proc: subprocess.Popen, deadline: Optional[float] = None
) -> Tuple[int, str]:
    """The port and path Chromium wrote once it was listening; Chromium picks the port itself, so a
    fixed port can never race another browser on the host.

    It waits ``LAUNCH_TIMEOUT_S`` at most, and no later than ``deadline`` (a ``time.monotonic``
    instant) where the caller has one of its own.
    """
    port_file = profile / "DevToolsActivePort"
    started = time.monotonic()
    limit = started + LAUNCH_TIMEOUT_S if deadline is None else min(started + LAUNCH_TIMEOUT_S, deadline)
    while time.monotonic() < limit:
        if proc.poll() is not None:
            raise BrowserError(f"The browser stopped as it started (exit {proc.returncode}).")
        try:
            lines = port_file.read_text(encoding="utf-8").splitlines()
        except OSError:
            lines = []
        if len(lines) >= 2 and lines[0].isdigit():
            return int(lines[0]), lines[1].strip()
        time.sleep(0.1)
    raise LaunchTimeout(f"The browser never answered in {max(1, round(limit - started))} seconds.")


def launch(
    executable: str,
    profile: Path,
    *,
    flags: Tuple[str, ...] = FLAGS,
    window: Tuple[int, int] = (WIDTH, HEIGHT),
    deadline: Optional[float] = None,
    grace_s: float = 5.0,
) -> Tuple[subprocess.Popen, str]:
    """Start ``executable`` on ``profile`` and answer it with its browser-level CDP address.

    A host whose kernel refuses Chromium's own sandbox (a container, Ubuntu 23.10+) dies at launch,
    saying ``No usable sandbox`` or ``Failed to move to new namespace``: the launch is tried once more
    with the bypass Hermes uses there — a browser that would sandbox its pages keeps doing so, since
    the plain launch is the one always tried first. A browser still running that never answered is
    not retried: the bypass is for one that died.
    """
    log = profile / "chromium.log"
    for bypass in ((), SANDBOX_BYPASS):
        if deadline is not None and time.monotonic() >= deadline:
            raise LaunchTimeout("The browser never answered in time.")
        (profile / "DevToolsActivePort").unlink(missing_ok=True)
        proc = _spawn(executable, profile, (*flags, *bypass), window, log)
        try:
            port, path = devtools_endpoint(profile, proc, deadline)
            return proc, f"ws://127.0.0.1:{port}{path}"
        except BrowserError:
            died = proc.poll() is not None
            terminate(proc, grace_s)
            if bypass or not died:
                logger.debug("gots: Chromium said %s", tail(log))
                raise
    raise BrowserError("The browser would not start.")


def _launch(profile: Path) -> Tuple[subprocess.Popen, str]:
    """Start the Gots browser's Chromium on ``profile`` and answer it with its CDP address."""
    executable = chromium_executable()
    if not executable:
        raise BrowserError(
            "No Chromium on this host. Run `hermes tools` and install the browser, or set "
            "browser.executable_path."
        )
    profile.mkdir(parents=True, exist_ok=True)
    # One profile belongs to one browser (the registry above), so a lock sitting in it was a process
    # that is gone: Chromium aborts at launch when it finds a lock it cannot prove is stale, and a
    # browser the idle sweep stopped is started again on this same profile.
    for stale in ("SingletonLock", "SingletonSocket", "SingletonCookie"):
        (profile / stale).unlink(missing_ok=True)
    return launch(executable, profile)


def _spawn(
    executable: str, profile: Path, flags: Tuple[str, ...], window: Tuple[int, int], log: Path
) -> subprocess.Popen:
    with open(log, "ab") as handle:
        return subprocess.Popen(  # noqa: S603 -- the host's own browser binary, resolved above
            [
                executable,
                *flags,
                f"--user-data-dir={profile}",
                f"--window-size={window[0]},{window[1]}",
                "about:blank",
            ],
            stdout=handle,
            stderr=handle,
            stdin=subprocess.DEVNULL,
            start_new_session=True,
        )


def tail(log: Path, chars: int = 2000) -> str:
    try:
        with open(log, "rb") as handle:
            handle.seek(0, os.SEEK_END)
            handle.seek(max(0, handle.tell() - chars))
            return handle.read().decode("utf-8", "replace")
    except OSError:
        return ""


def _signal_group(proc: subprocess.Popen, sig: int) -> None:
    """``sig`` to the browser and every process it started: it was launched in a session of its own,
    so its crash reporter and helpers go with it rather than outliving it."""
    try:
        os.killpg(proc.pid, sig)
    except (OSError, AttributeError):
        try:
            proc.send_signal(sig)
        except OSError:  # health: already gone
            pass


def terminate(proc: subprocess.Popen, grace_s: float = 5.0) -> None:
    """Stop a browser, waiting for it to be gone however it goes.

    The wait after the kill is the point: a killed process is still writing into its profile for a
    moment, and a caller that moves on — a test removing its temp home, an emergency cleanup — would
    race it. ``grace_s`` is how long a polite stop is given before the kill.
    """
    if proc.poll() is not None:
        return
    _signal_group(proc, signal.SIGTERM)
    try:
        proc.wait(timeout=grace_s)
        return
    except subprocess.TimeoutExpired:
        pass
    _signal_group(proc, signal.SIGKILL)
    try:
        proc.wait(timeout=5)
    except subprocess.TimeoutExpired:  # health: a process that will not die is the OS's
        logger.warning("gots: a killed Chromium did not exit")


def connect_cdp(cdp_url: str, open_timeout: float = 10.0, close_timeout: Optional[float] = 10.0) -> Any:
    """A websockets sync connection to ``cdp_url``, never through a proxy."""
    from websockets.sync.client import connect

    try:
        # Loopback must never be dialled through a proxy the host set for the internet.
        return connect(
            cdp_url, open_timeout=open_timeout, close_timeout=close_timeout, max_size=None, proxy=None
        )
    except TypeError:  # a websockets older than the proxy argument
        return connect(cdp_url, open_timeout=open_timeout, close_timeout=close_timeout, max_size=None)


class Browser:
    """One Chromium, one CDP connection, one pump thread, one newest frame."""

    def __init__(self, home: Path, *, launch: Callable[[Path], Tuple[subprocess.Popen, str]] = _launch):
        self.home = Path(home)
        self.profile = self.home / "plugin-data" / "gots" / "browser-profile"
        self._launch = launch
        self._proc: Optional[subprocess.Popen] = None
        self._ws: Any = None
        self._cdp_url = ""
        self._thread: Optional[threading.Thread] = None
        self._stop = threading.Event()
        self._lock = threading.RLock()
        self._queue: List[Dict[str, Any]] = []
        self._pending: Dict[int, str] = {}
        self._next_id = 0
        self._frame: Optional[bytes] = None
        self._frame_at = 0.0
        self._viewport: Tuple[int, int] = (WIDTH, HEIGHT)
        # The field each tap landed in, by that tap's number (`_watch_focus`), and the events that say
        # the page has answered it. Two taps can be in flight at once — the phone posts one per press —
        # so answers are kept one a tap rather than in one slot the second tap would overwrite.
        self._focus: Dict[int, Optional[Dict[str, Any]]] = {}
        # One event per tap in flight: two taps can be asked at once and each waits on its own.
        self._focus_waits: Dict[int, threading.Event] = {}
        self._focus_seq = 0
        self._url = ""
        self._title = ""
        self._targets: List[str] = []
        self._session_id: Optional[str] = None
        self._task = ""
        self._found = ""
        self._recorded = ""
        self._hold = Hold()
        self._used = 0.0
        self._token = secrets.token_urlsafe(24)

    # ── lifecycle ───────────────────────────────────────────────────────────────────────────────

    def start(self) -> None:
        with self._lock:
            if self._live():
                self._used = time.time()
                return
            self._stop.clear()
            # A browser that starts is a new process: the tabs and the session of the last one are
            # gone with it, and a stale id would let a close report a page it never closed (ADR 0228).
            self._targets, self._session_id, self._frame = [], None, None
            proc, cdp_url = self._launch(self.profile)
            self._proc, self._cdp_url = proc, cdp_url
            self._ws = self._connect(cdp_url)
            self._token = secrets.token_urlsafe(24)
            self._used = time.time()
            self._thread = threading.Thread(target=self._pump, name="gots-browser", daemon=True)
            self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        thread, ws, proc = self._thread, self._ws, self._proc
        self._thread, self._ws, self._proc = None, None, None
        with self._lock:
            # Nothing of this process outlives it: a tab id kept here would answer for a page that
            # is gone (ADR 0228).
            self._targets, self._session_id, self._frame = [], None, None
        try:
            if ws is not None:
                ws.close()
        except Exception:  # health: a socket already gone is the state we wanted
            pass
        if thread is not None and thread is not threading.current_thread():
            thread.join(timeout=3)
        if proc is not None:
            terminate(proc)

    def _live(self) -> bool:
        return self._proc is not None and self._proc.poll() is None and self._ws is not None

    def cdp_url(self) -> str:
        """Where Hermes attaches. Raises rather than hand out an address nothing answers."""
        with self._lock:
            if not self._live():
                raise BrowserError("The browser is not running.")
            return self._cdp_url

    def alive(self) -> bool:
        with self._lock:
            return self._live()

    def touch(self) -> None:
        self._used = time.time()

    def idle_for(self) -> float:
        return time.time() - self._used

    # ── what the screen reads ───────────────────────────────────────────────────────────────────

    def state(self) -> Dict[str, Any]:
        with self._lock:
            live = self._live()
            return {
                "alive": live,
                "url": self._url,
                "title": self._title,
                "viewport": {"w": self._viewport[0], "h": self._viewport[1]},
                "control": self._hold.get()["control"],
                "frame": self._frame_at,
                "token": self._token if live else "",
            }

    def frame(self) -> Optional[bytes]:
        with self._lock:
            return self._frame

    def control(self, holder: str) -> Dict[str, Any]:
        """Who is driving: ``human`` refuses the bot's browser tools until it is given back."""
        try:
            answer = self._hold.set(holder)
        except ValueError as exc:
            raise BrowserError(str(exc)) from None
        self._used = time.time()
        return answer

    def human_holds(self) -> bool:
        return self._hold.human

    def close_tab(self, target: str) -> bool:
        """Close one page this browser opened, answering whether it was still there to close.

        The tab goes through `Target.closeTarget`; the pump hears the target destroyed and follows
        the newest page left, as it does for a page a site closes by itself (ADR 0223).
        """
        with self._lock:
            if not target or target not in self._targets or not self._live():
                return False
            self._targets = [each for each in self._targets if each != target]
        try:
            self._send("Target.closeTarget", {"targetId": target})
        except BrowserError:
            return False
        self._used = time.time()
        return True

    def asked(self, task: str, page: str = "", title: str = "") -> None:
        """Record the turn that asked for this browser, and the page it found.

        The row is written first and the task named after it, so an address the pump reads in
        between cannot settle a row the ask is about to replace. ``page`` is where the browser was
        when the turn asked: a turn that navigates somewhere else settles the row with that page
        instead (``_note``), and a turn that stays where it found the browser keeps this one.
        """
        browser_sessions.record(self.home, task, page, title)
        with self._lock:
            self._task, self._found, self._recorded = str(task), str(page), ""
            # A turn that finds a page open reuses it, and no target is created for it: the row takes
            # the page the browser is drawing, so its tab can be closed from the list (ADR 0228).
            live = self._targets[-1] if self._targets else ""
        if live:
            browser_sessions.attach(self.home, str(task), live)

    def _note(self, url: str, title: str) -> None:
        """Settle that row with the page the turn went to, when it is not the one it found."""
        with self._lock:
            task, found, recorded = self._task, self._found, self._recorded
            if not task or recorded or url in ("", "about:blank") or url == found:
                return
            self._recorded = url
        if not browser_sessions.record(self.home, task, url, title):
            logger.debug("gots: couldn't record the page session %s landed on", task)

    # ── what the screen sends ──────────────────────────────────────────────────────────────────

    def act(self, action: Any) -> Dict[str, Any]:
        """Apply one action, and answer once the browser has it (not once the page has redrawn).

        A tap answers the field it landed in, ``None`` where it landed in nothing to type into: that
        is what the phone opens its typing dialog from (ADR 0228).
        """
        if not isinstance(action, dict) or action.get("type") not in _ACTIONS:
            raise BrowserError("An action names a type: click, scroll, text, key, go, back or reload.")
        done = threading.Event()
        queued = {**action, "done": done}
        with self._lock:
            if not self._live():
                raise BrowserError("The browser is not running.")
            self._queue.append(queued)
            self._used = time.time()
        if not done.wait(ACT_TIMEOUT_S):
            raise BrowserError("The browser did not take that in time.")
        answer: Dict[str, Any] = {"type": action["type"]}
        if action["type"] == "click":
            # The tap's own number, written by the pump as it sent the question (`_apply`).
            answer["focus"] = self._field(int(queued.get("focus_of") or 0))
        return answer

    def _field(self, tap: int) -> Optional[Dict[str, Any]]:
        """The field one tap focused, once the page has answered about that tap and no other.

        An answer is kept with the number of the tap it is about, and read once. A tap whose answer
        never comes reads as nothing to type into, which is the safe way round: a dialog that should
        have opened costs one more tap, and one that should not have opened would cover the page.
        """
        with self._lock:
            waiting = self._focus_waits.get(tap)
        if waiting is not None:
            waiting.wait(FOCUS_TIMEOUT_S)
        with self._lock:
            return self._focus.pop(tap, None)

    # ── CDP ────────────────────────────────────────────────────────────────────────────────────

    def _connect(self, cdp_url: str) -> Any:
        return connect_cdp(cdp_url)

    def _send(self, method: str, params: Optional[Dict[str, Any]] = None, purpose: str = "",
              session: Optional[str] = None) -> int:
        with self._lock:
            self._next_id += 1
            message: Dict[str, Any] = {"id": self._next_id, "method": method, "params": params or {}}
            if purpose:
                self._pending[self._next_id] = purpose
            if session:
                message["sessionId"] = session
            ws = self._ws
            if ws is None:
                raise BrowserError("The browser is not running.")
            ws.send(json.dumps(message))
            return self._next_id

    def _pump(self) -> None:
        try:
            self._send("Target.setDiscoverTargets", {"discover": True})
        except BrowserError:  # stopped between the launch and the first word
            return
        while not self._stop.is_set():
            raw: Optional[str] = None
            try:
                raw = self._ws.recv(timeout=0.25) if self._ws is not None else None
            except TimeoutError:
                raw = None
            except Exception as exc:  # health: a closed socket ends the pump, quietly
                if not self._stop.is_set():
                    logger.info("gots: the browser connection closed (%s)", exc)
                break
            if raw:
                try:
                    self._handle(json.loads(raw))
                except (ValueError, TypeError):
                    logger.debug("gots: a CDP message this pump could not read", exc_info=True)
            self._drain()
            self._address()

    def _handle(self, message: Dict[str, Any]) -> None:
        purpose = self._pending.pop(message.get("id"), "") if "id" in message else ""
        method = message.get("method")
        params = message.get("params") or {}
        if purpose == "attach":
            result = message.get("result") or {}
            self._session_id = result.get("sessionId")
            if self._session_id:
                self._send("Page.enable", {}, session=self._session_id)
                # The page's size, enforced rather than asked for: see WIDTH and HEIGHT.
                self._send(
                    "Emulation.setDeviceMetricsOverride",
                    {
                        "width": WIDTH,
                        "height": HEIGHT,
                        "deviceScaleFactor": 1,
                        "mobile": False,
                    },
                    session=self._session_id,
                )
                self._send(
                    "Page.startScreencast",
                    {
                        "format": "jpeg",
                        "quality": FRAME_QUALITY,
                        "maxWidth": WIDTH,
                        "maxHeight": HEIGHT,
                        "everyNthFrame": 1,
                    },
                    session=self._session_id,
                )
                self._address(session=self._session_id)
            return
        if purpose == "address":
            value = ((message.get("result") or {}).get("result") or {}).get("value")
            if isinstance(value, str) and "\n" in value:
                title, _, url = value.partition("\n")
                with self._lock:
                    self._title, self._url = title, url
                self._note(url, title)
            return
        if purpose.startswith("focus"):
            tap = int(purpose.partition(":")[2] or 0)
            value = ((message.get("result") or {}).get("result") or {}).get("value")
            field = _read_field(value)
            with self._lock:
                self._focus[tap] = field
                # A tap whose answer nobody read yet is not worth keeping forever: the newest few are
                # what can be in flight, and a page that answers a tap nobody asked about adds nothing.
                for old in list(self._focus)[:-4]:
                    del self._focus[old]
                waiting = self._focus_waits.pop(tap, None)
            if waiting is not None:
                waiting.set()
            return
        if method == "Target.targetCreated":
            info = params.get("targetInfo") or {}
            if info.get("type") == "page" and info.get("targetId"):
                with self._lock:
                    self._targets.append(info["targetId"])
                    task = self._task
                # The tab the turn opened, tied to its session, so the profile's list can close it.
                if task:
                    browser_sessions.attach(self.home, task, info["targetId"])
                # A page the bot opened is where its work is, so the phone draws that one: Hermes's
                # harness opens a tab of its own for a `new_tab` navigation, and a screen left on the
                # page it started on would show nothing of what the bot is doing.
                self._attach()
            return
        if method == "Target.targetDestroyed":
            gone = params.get("targetId")
            with self._lock:
                self._targets = [each for each in self._targets if each != gone]
                if self._session_id and gone is not None:
                    # The page the phone was drawing is gone: follow the newest one left.
                    self._session_id = None
                empty = not self._targets
            self._attach()
            # A browser with no page draws nothing and takes no tap — the reader can close the last
            # tab from the profile's list. A browser's own answer to that is a fresh blank one, and
            # so is the screen's, rather than a pane that stays empty until the browser stops.
            if empty and not self._stop.is_set():
                self._open_blank()
            return
        if method == "Page.screencastFrame":
            data = params.get("data") or ""
            metadata = params.get("metadata") or {}
            try:
                jpeg = base64.b64decode(data)
            except (ValueError, TypeError):
                return
            with self._lock:
                self._frame, self._frame_at = jpeg, time.time()
                self._viewport = (
                    int(metadata.get("deviceWidth") or WIDTH),
                    int(metadata.get("deviceHeight") or HEIGHT),
                )
            ack = params.get("sessionId")
            if ack and self._session_id:
                self._send("Page.screencastFrameAck", {"sessionId": ack}, session=self._session_id)
            return

    def _watch_focus(self, session: str) -> int:
        """Ask which field the tap landed in, answering the number that tap is known by.

        The question goes out behind the tap rather than with it, since the page focuses a field on
        the press it was given; the caller waits on that tap's own answer through `_field`.
        """
        waiting = threading.Event()
        with self._lock:
            self._focus_seq += 1
            tap = self._focus_seq
            self._focus_waits[tap] = waiting
        try:
            self._send(
                "Runtime.evaluate",
                {"expression": FOCUS_JS, "returnByValue": True, "awaitPromise": True},
                purpose=f"focus:{tap}",
                session=session,
            )
        except BrowserError:
            with self._lock:
                self._focus_waits.pop(tap, None)
            raise
        return tap

    def _open_blank(self) -> None:
        """Give a browser whose last page closed a blank one, so the screen always has a page."""
        try:
            self._send("Target.createTarget", {"url": "about:blank"})
        except BrowserError:
            pass

    def _attach(self) -> None:
        """Attach to the newest page target, letting go of the last one the phone was drawing."""
        with self._lock:
            if self._session_id == "attaching" or not self._targets:
                return
            target = self._targets[-1]
            previous, self._session_id = self._session_id, "attaching"
        try:
            if previous:
                self._send("Target.detachFromTarget", {"sessionId": previous})
            self._send("Target.attachToTarget", {"targetId": target, "flatten": True}, purpose="attach")
        except BrowserError:
            pass

    def _address(self, session: Optional[str] = None) -> None:
        session = session or self._session_id
        if not session or session == "attaching":
            return
        if time.time() - getattr(self, "_asked_at", 0.0) < 1.0:
            return
        self._asked_at = time.time()
        self._send(
            "Runtime.evaluate",
            {"expression": "document.title + String.fromCharCode(10) + location.href", "returnByValue": True},
            purpose="address",
            session=session,
        )

    def _drain(self) -> None:
        while True:
            with self._lock:
                if not self._queue:
                    return
                if self._session_id in (None, "attaching"):
                    return  # nothing to send to yet: the action waits for the page, not the other way round
                action = self._queue.pop(0)
            try:
                self._apply(action)
            except Exception as exc:  # health: a dropped action never hangs the phone's request
                logger.info("gots: the browser did not take an action (%s)", exc)
            finally:
                action["done"].set()

    def _apply(self, action: Dict[str, Any]) -> None:
        session = self._session_id
        if not session or session == "attaching":
            raise BrowserError("The browser has no page yet.")
        kind = action["type"]
        if kind == "back":
            self._send("Runtime.evaluate", {"expression": "history.back()"}, session=session)
            return
        events = input_events(action, *self._viewport)
        for method, params in events:
            self._send(method, params, session=session)
        if kind == "click":
            # The tap's own number, so its answer can never be read as another tap's (ADR 0228).
            action["focus_of"] = self._watch_focus(session)


def input_events(action: Dict[str, Any], width: float, height: float) -> List[Tuple[str, Dict[str, Any]]]:
    """The CDP calls one phone action is, as both drivers send them (the built-in pump, and the
    WebBridge view). ``back`` is each driver's own, since a history entry is read differently."""
    kind = action["type"]
    if kind == "click":
        try:
            x, y = float(action["x"]) * width, float(action["y"]) * height
        except (KeyError, TypeError, ValueError):
            raise BrowserError("A tap names where it landed.") from None
        # A move before the press, as a thumb does: a page that has just replaced its document has
        # no hovered element yet, and a press with nothing hovered is dropped rather than
        # hit-tested, so the first tap after a navigation would land nowhere.
        press = {"x": x, "y": y, "button": "left", "clickCount": 1, "pointerType": "mouse"}
        return [
            ("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": x, "y": y, "button": "none",
                                          "buttons": 0, "pointerType": "mouse"}),
            ("Input.dispatchMouseEvent", {**press, "type": "mousePressed", "buttons": 1}),
            ("Input.dispatchMouseEvent", {**press, "type": "mouseReleased", "buttons": 0}),
        ]
    if kind == "scroll":
        return [("Input.dispatchMouseEvent", {"type": "mouseWheel", "x": width / 2, "y": height / 2,
                                              "deltaX": 0, "deltaY": float(action.get("dy") or 0)})]
    if kind == "text":
        return [("Input.insertText", {"text": str(action.get("text") or "")})]
    if kind == "key":
        key = str(action.get("key") or "")
        code = _KEYS.get(key)
        if code is None:
            raise BrowserError(f"No such key: {key[:20]!r}.")
        return [("Input.dispatchKeyEvent", {"type": event, "key": key, "code": key,
                                            "windowsVirtualKeyCode": code, "nativeVirtualKeyCode": code})
                for event in ("keyDown", "keyUp")]
    if kind == "go":
        url = str(action.get("url") or "")
        if not _addressable(url):
            raise BrowserError(f"That is not an address a browser opens: {url[:40]!r}.")
        return [("Page.navigate", {"url": url})]
    if kind == "reload":
        return [("Page.reload", {})]
    raise BrowserError(f"No such action: {kind!r}.")


_ACTIONS = frozenset({"click", "scroll", "text", "key", "go", "back", "reload"})
_KEYS = {"Enter": 13, "Backspace": 8, "Tab": 9, "Escape": 27}

# How long a tap waits for the page to say what it focused: the answer is a round trip behind the
# tap itself, so it is short enough to feel like part of the tap and long enough for a busy page.
FOCUS_TIMEOUT_S = 3.0

# What the page focused, so the phone can open the one thing it can type into. A text field, a
# textarea and something made editable count; a tap that focused a link, a button or the body counts
# for nothing, and the phone keeps that tap the one thing it looks like. The name is the words a
# reader would recognise the field by, as a form's own label order gives them.
#
# The answer is given a beat later than the tap it is about: CDP sends this behind the mouse events
# on the same socket, but the renderer takes the tap in on its own input queue, so a page that has
# just loaded answers `document.activeElement` from before the tap and the phone would open no
# dialog. A settled timer is what puts the question after the tap.
FOCUS_JS = """
new Promise((done) => {
  setTimeout(() => {
    const el = document.activeElement;
    if (!el) return done("");
    const tag = String(el.tagName || "").toLowerCase();
    const type = String(el.type || "").toLowerCase();
    const editable = tag === "textarea" || el.isContentEditable === true;
    const typing = editable || (tag === "input" && !["button", "checkbox", "color", "file",
      "hidden", "image", "radio", "range", "reset", "submit"].includes(type));
    if (!typing) return done("");
    const name = el.getAttribute("aria-label") || el.getAttribute("placeholder") ||
      el.getAttribute("name") || el.getAttribute("title") || el.id || "";
    done(JSON.stringify({multiline: editable, label: String(name).slice(0, 60)}));
  }, 40);
})
"""


def _read_field(value: Any) -> Optional[Dict[str, Any]]:
    """The field a tap focused, as the phone reads it; nothing where the page focused none."""
    if not isinstance(value, str) or not value:
        return None
    try:
        found = json.loads(value)
    except ValueError:
        return None
    if not isinstance(found, dict):
        return None
    label = found.get("label")
    return {
        "label": label if isinstance(label, str) else "",
        "multiline": found.get("multiline") is True,
    }


def _addressable(url: str) -> bool:
    lowered = url.strip().lower()
    return lowered.startswith(("http://", "https://", "about:", "data:"))


# ── the bot's one browser ────────────────────────────────────────────────────────────────────────

_browsers: Dict[str, Browser] = {}
_guard = threading.Lock()
_janitor: Optional[threading.Thread] = None


def browser_for(home: Path) -> Browser:
    """The bot's browser, made here if it isn't yet. Starting it is the caller's move."""
    key = str(Path(home))
    global _janitor
    with _guard:
        found = _browsers.get(key)
        if found is None:
            found = _browsers[key] = Browser(Path(home))
        if _janitor is None:
            _janitor = threading.Thread(target=_sweep, name="gots-browser-janitor", daemon=True)
            _janitor.start()
        return found


def existing(home: Path) -> Optional[Browser]:
    with _guard:
        return _browsers.get(str(Path(home)))


def close_tab(home: Path, target: str) -> bool:
    """Close one page the bot's browser has open, answering whether it was there to close."""
    found = existing(home)
    return bool(found and found.alive() and found.close_tab(target))


def stop_all() -> None:
    with _guard:
        browsers = list(_browsers.values())
        _browsers.clear()
    for each in browsers:
        each.stop()


def _sweep() -> None:
    """Stop a browser nothing has driven or looked at; a human holding control is never stopped."""
    while True:
        time.sleep(60)
        with _guard:
            browsers = list(_browsers.items())
        for key, each in browsers:
            try:
                if not each.alive():
                    with _guard:
                        _browsers.pop(key, None)
                    continue
                if not each.human_holds() and each.idle_for() > IDLE_STOP_S:
                    each.stop()
                    with _guard:
                        _browsers.pop(key, None)
            except Exception:  # health: the sweep keeps going over the other bots
                logger.debug("gots: the browser sweep skipped one", exc_info=True)
