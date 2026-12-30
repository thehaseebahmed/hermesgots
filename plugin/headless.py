"""The plugin's own headless Chromium for drawing the pages a canvas's checks look at (ADR 0267).

A canvas's checks used to run through Hermes's agent browser
(``tools.browser_use_cli.browser_exec``). That browser follows the agent: on a host whose terminal
runs in a Docker or SSH sandbox, Hermes launches it inside the sandbox, on the desktop that only the
``hermes-sandbox:desktop`` image carries, and refuses it on Modal, Daytona or Vercel. A check is
pictures of the plugin's own harness page, so none of that applies to it: this draws the page in a
short-lived headless Chromium on the gateway host itself, the same binary ``browser.py`` finds for
the Gots browser, launched and connected the way that browser is, with a throwaway profile.

One drawing is one launch: ``page`` starts a Chromium, opens one tab, and stops the browser and
removes its profile when the caller is done. A check draws every size and mode in one launch, so the
second it costs to start is the price of never holding a browser open between checks and never
sharing one with the agent's.

A canvas's own script runs in this browser, on the gateway host, and the policy the harness gives
its frame is parsed only once the page's ``<head>`` is: a script placed before it runs first. So the
browser itself reaches no network: every request goes to a proxy that is not there.

Run: python3 -m unittest plugin.tests.test_headless -v
"""

from __future__ import annotations

import base64
import functools
import importlib.util
import json
import logging
import shutil
import subprocess
import tempfile
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional, Tuple

from . import browser as browsers

logger = logging.getLogger(__name__)

NO_CHROMIUM = (
    "No Chromium on this host to draw canvas pages with. Run `hermes tools` and install the "
    "browser, or set browser.executable_path."
)
NO_WEBSOCKETS = "Hermes's Python environment has no websockets package. Run `hermes update`."
NOT_IN_TIME = "The page was not drawn in time."

# Beyond the Gots browser's own flags: no extension, no scrollbar painted into a widget's picture,
# no sound from a page nobody hears, no GPU a server rarely has, one colour profile so a widget looks
# the same on every host, and no WebRTC traffic around the proxy below.
FLAGS: Tuple[str, ...] = (
    *browsers.FLAGS,
    "--disable-extensions",
    "--hide-scrollbars",
    "--mute-audio",
    "--disable-gpu",
    "--force-color-profile=srgb",
    "--webrtc-ip-handling-policy=disable_non_proxied_udp",
    "--force-webrtc-ip-handling-policy",
)
WINDOW = (1024, 1024)

# Where every request a drawing makes is sent: the discard port on loopback, which no proxy answers.
NOWHERE = "127.0.0.1:9"

# How long a drawing's browser is given to stop politely once the drawing is done, and its
# connection to close: a browser that hangs is killed rather than waited on.
STOP_GRACE_S = 1.0


class HeadlessError(RuntimeError):
    """A drawing that did not finish: a launch that never answered, a page that threw, a dead tab."""


class HeadlessTimeout(HeadlessError):
    """A drawing that ran out of the time it was given."""


class Kept:
    """A value ``Page.keep`` handed to the page once, named in later calls rather than sent again,
    with ``extra``'s fields laid over it for the one call."""

    def __init__(self, name: str, extra: Optional[Dict[str, Any]] = None) -> None:
        self.name = name
        self.extra = dict(extra or {})

    def over(self, **extra: Any) -> "Kept":
        return Kept(self.name, {**self.extra, **extra})

    def expression(self) -> str:
        return f"Object.assign({{}}, globalThis[{json.dumps(self.name)}], {json.dumps(self.extra)})"


def executable() -> Optional[str]:
    """The Chromium a drawing launches: the one the Gots browser uses."""
    return browsers.chromium_executable()


@functools.lru_cache(maxsize=1)
def _websockets_found() -> bool:
    try:
        return importlib.util.find_spec("websockets.sync.client") is not None
    except (ImportError, ValueError):
        return False


def _has_websockets() -> bool:
    return _websockets_found()


def available() -> Optional[str]:
    """Why this host can't draw a canvas page, or None when it can.

    A host with no Chromium starts Hermes's own install in the background, whatever the terminal
    backend (the drawing runs on the gateway), so the answer that says no is followed by a yes once
    the download lands.
    """
    found = executable()
    if found is None:
        browsers.start_install("gots-render-chromium")
    if not _has_websockets():
        return NO_WEBSOCKETS
    return NO_CHROMIUM if found is None else None


def network_flags() -> Tuple[str, ...]:
    """The flags that keep a drawing's browser off the network. Loopback is proxied too
    (``<-loopback>``), so the gateway's own services are out of a canvas's reach as much as the
    internet is."""
    return (f"--proxy-server=http://{NOWHERE}", "--proxy-bypass-list=<-loopback>")


def _launch(profile: Path, deadline: float) -> Tuple[subprocess.Popen, str]:
    found = executable()
    if not found:
        raise HeadlessError(NO_CHROMIUM)
    try:
        return browsers.launch(
            found,
            profile,
            flags=(*FLAGS, *network_flags()),
            window=WINDOW,
            deadline=deadline,
            grace_s=STOP_GRACE_S,
        )
    except browsers.LaunchTimeout:
        raise HeadlessTimeout(NOT_IN_TIME) from None
    except browsers.BrowserError as error:
        raise HeadlessError(str(error)) from None


def _connection_closed() -> type:
    """The error websockets raises on a connection that closed, or one nothing raises without it."""
    try:
        from websockets.exceptions import ConnectionClosed
    except ImportError:
        return _NeverRaised
    return ConnectionClosed


class _NeverRaised(Exception):
    pass


class Page:
    """One tab in a drawing's own Chromium, driven over one CDP connection.

    Every call shares the drawing's deadline, so a page that never settles costs the caller what it
    asked to spend and no more. The connection is the browser's, with the tab attached flat, so the
    commands for the page carry its session id and events arrive on the same socket.
    """

    def __init__(self, ws: Any, deadline: float) -> None:
        self._ws = ws
        self._closed = _connection_closed()
        self._deadline = deadline
        self._next_id = 0
        self._events: List[Dict[str, Any]] = []
        self._session = ""

    def _left(self) -> float:
        left = self._deadline - time.monotonic()
        if left <= 0:
            raise HeadlessTimeout(NOT_IN_TIME)
        return left

    def _recv(self) -> Dict[str, Any]:
        left = self._left()
        try:
            raw = self._ws.recv(timeout=left)
        except TimeoutError:
            raise HeadlessTimeout(NOT_IN_TIME) from None
        except (self._closed, OSError) as error:
            raise HeadlessError(f"The browser stopped answering ({error}).") from None
        try:
            said = json.loads(raw)
        except (TypeError, ValueError):
            raise HeadlessError("The browser answered something that isn't CDP.") from None
        if not isinstance(said, dict):
            raise HeadlessError("The browser answered something that isn't CDP.")
        return said

    def send(self, method: str, params: Optional[Dict[str, Any]] = None, *, page: bool = True) -> Dict[str, Any]:
        """One CDP command, answered with its result; an error answer raises."""
        self._next_id += 1
        mine = self._next_id
        message: Dict[str, Any] = {"id": mine, "method": method, "params": params or {}}
        if page and self._session:
            message["sessionId"] = self._session
        try:
            self._ws.send(json.dumps(message))
        except (self._closed, OSError) as error:
            raise HeadlessError(f"The browser stopped answering ({error}).") from None
        while True:
            said = self._recv()
            if said.get("id") == mine:
                if "error" in said:
                    raise HeadlessError(f"{method}: {said['error'].get('message', said['error'])}")
                return said.get("result") or {}
            if "method" in said:
                self._events.append(said)

    def _wait_for(self, method: str) -> Dict[str, Any]:
        while True:
            for index, event in enumerate(self._events):
                if event.get("method") == method and event.get("sessionId", "") == self._session:
                    return self._events.pop(index)
            said = self._recv()
            if "method" in said:
                self._events.append(said)

    def attach(self) -> None:
        target = self.send("Target.createTarget", {"url": "about:blank"}, page=False)["targetId"]
        attached = self.send("Target.attachToTarget", {"targetId": target, "flatten": True}, page=False)
        self._session = attached["sessionId"]
        self.send("Page.enable")

    def open(self, url: str) -> None:
        """Go to ``url`` and wait for its load event."""
        self._events = [one for one in self._events if one.get("method") != "Page.loadEventFired"]
        answer = self.send("Page.navigate", {"url": url})
        if answer.get("errorText"):
            raise HeadlessError(f"The page didn't open: {answer['errorText']}")
        self._wait_for("Page.loadEventFired")

    def emulate(self, width: int, height: int, mode: str, scale: float = 1) -> None:
        """Draw at ``width`` × ``height`` CSS pixels, ``scale`` device pixels each, in ``mode``."""
        self.send(
            "Emulation.setDeviceMetricsOverride",
            {"width": int(width), "height": int(height), "deviceScaleFactor": scale, "mobile": False},
        )
        self.send(
            "Emulation.setEmulatedMedia",
            {"media": "screen", "features": [{"name": "prefers-color-scheme", "value": mode}]},
        )

    def evaluate(self, expression: str) -> Any:
        """The value of ``expression`` in the page, awaited when it is a promise."""
        answer = self.send(
            "Runtime.evaluate",
            {"expression": expression, "awaitPromise": True, "returnByValue": True},
        )
        thrown = answer.get("exceptionDetails")
        if thrown:
            detail = (thrown.get("exception") or {}).get("description") or thrown.get("text")
            raise HeadlessError(f"The page threw: {detail or 'an error'}")
        return (answer.get("result") or {}).get("value")

    def keep(self, name: str, value: Dict[str, Any]) -> Kept:
        """Hand ``value`` to the page once, as ``globalThis[name]``, for calls to name rather than
        send again: a canvas's document and data snapshot can run to a megabyte."""
        self.evaluate(f"globalThis[{json.dumps(name)}] = {json.dumps(value)}; undefined")
        return Kept(name)

    def call(self, function: str, *args: Any) -> Any:
        """``function(...args)`` in the page, each argument handed over as the JSON it is, or as the
        kept value it names when it is a ``Kept``."""
        written = (one.expression() if isinstance(one, Kept) else json.dumps(one) for one in args)
        return self.evaluate(f"{function}({', '.join(written)})")

    def screenshot(self, path: Path) -> None:
        """Write what the page draws now to ``path`` as a PNG."""
        answer = self.send("Page.captureScreenshot", {"format": "png", "fromSurface": True})
        try:
            png = base64.b64decode(answer["data"])
        except (KeyError, TypeError, ValueError):
            raise HeadlessError("The browser answered no screenshot.") from None
        Path(path).write_bytes(png)


def _connect(cdp_url: str, deadline: float) -> Any:
    left = deadline - time.monotonic()
    if left <= 0:
        raise HeadlessTimeout(NOT_IN_TIME)
    try:
        return browsers.connect_cdp(cdp_url, open_timeout=min(10.0, left), close_timeout=STOP_GRACE_S)
    except TimeoutError:
        raise HeadlessTimeout(NOT_IN_TIME) from None
    except Exception as error:
        raise HeadlessError(f"The browser didn't take a connection ({error}).") from None


@contextmanager
def page(timeout_s: float) -> Iterator[Page]:
    """A fresh tab in a Chromium of its own, gone with its profile once the caller is done.

    Everything inside the block, the launch included, shares ``timeout_s``; stopping the browser
    afterwards waits on it no more than ``STOP_GRACE_S``.
    """
    deadline = time.monotonic() + float(timeout_s)
    profile = Path(tempfile.mkdtemp(prefix="gots-render-"))
    proc: Optional[subprocess.Popen] = None

    def stop() -> None:
        if proc is not None:
            browsers.terminate(proc, max(0.0, min(STOP_GRACE_S, deadline - time.monotonic())))

    try:
        proc, cdp_url = _launch(profile, deadline)
        # The connection as a context, which is how websockets 17 asks to be held; the browser is
        # stopped before it closes, so the close never waits on a browser that hung.
        with _connect(cdp_url, deadline) as ws:
            try:
                drawing = Page(ws, deadline)
                drawing.attach()
                yield drawing
            finally:
                stop()
    finally:
        stop()
        shutil.rmtree(profile, ignore_errors=True)
