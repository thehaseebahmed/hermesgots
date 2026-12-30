"""The phone's view of the user's own Chrome: a WebBridge bot's tab drawn and driven from Gots.

The built-in browser's screen (``browser_routes.py``) holds a CDP socket and is fed a screencast. A
WebBridge daemon answers one request at a time and has no stream, so this view asks it again for
every frame: ``Page.captureScreenshot`` through its ``cdp`` action, kept for ``FRAME_KEEP_S`` so two
readers asking at once cost one capture. Input goes the same way, as the ``Input.*`` events the
built-in pump sends, and a tap, scroll or keystroke only while the user holds the browser
(``webbridge.hold``): one that reached the page mid-turn would move a page the bot is reading.

Which tab: the daemon's ``session`` is a tab group, one per Hermes task (``webbridge_tools._group``),
and its ``cdp`` action drives that group's current tab. The view follows the task the screen names
(its Browser tab row, ``webbridge:<task>``), or the newest WebBridge task where it names none. Each
group has its own frame token, so two screens on two tasks never draw one another's page.

Nothing here runs a script in the user's page unless the bot's page scripts are on: the address and
title come from ``Page.getNavigationHistory``, the size from ``Page.getLayoutMetrics``, and Back is a
history entry rather than ``history.back()``. Only the question of which field a tap focused is a
script, so with scripts off a tap answers no field and the phone's Type is how a reader types.
"""

from __future__ import annotations

import asyncio
import base64
import hmac
import secrets
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Dict, Optional

from . import browser_routes, browser_sessions, webbridge
from .browser import FOCUS_JS, FRAME_QUALITY, BrowserError, _read_field, input_events

FEATURE = "webbridge_view"
# How long one capture answers for: the phone asks about once a second, and a second reader (or a
# retry) inside this window is drawn the same frame rather than a second round trip to the computer.
FRAME_KEEP_S = 0.3
# How long a measured page size answers for. A tap's fraction is measured against it, and a window
# resized inside this long is the one tap that lands a little off.
VIEWPORT_KEEP_S = 15.0
# Short, since the screen asks again on its own: a sleeping computer is said in seconds, not minutes.
VIEW_TIMEOUT_S = 4.0
CAPTURE_TIMEOUT_S = 8.0
_FRAME_REPLY = 2 * 1024 * 1024
# The daemon answers one request at a time, so more than a few waiting only queue behind it.
_DAEMON_CALLS = threading.BoundedSemaphore(4)
# What a bot keeps views for, and how long an idle one stays: a view is a token, and a group the
# phone stopped drawing is one nobody holds.
MAX_VIEWS = 8
VIEW_IDLE_S = 600.0
# The only CDP this module asks of the daemon, so a bug here can't become a way into anything else.
_METHODS = frozenset({
    "Page.getNavigationHistory", "Page.getLayoutMetrics", "Page.captureScreenshot", "Page.navigate",
    "Page.reload", "Page.navigateToHistoryEntry", "Input.dispatchMouseEvent", "Input.insertText",
    "Input.dispatchKeyEvent",
})
# The input that moves the page under the user's hands: only these wait for the hold. Opening an
# address, going back and reloading are the address bar's, as on the built-in screen.
PAGE_ACTIONS = frozenset({"click", "scroll", "text", "key"})
ACTIONS = PAGE_ACTIONS | {"go", "back", "reload"}

_STATUS = {"bad_request": 400, "bad_address": 400}


class ViewRefused(RuntimeError):
    """What the view can't do, with the code the app acts on."""

    def __init__(self, message: str, code: str) -> None:
        super().__init__(message)
        self.code = code


@dataclass
class FrameView:
    """One tab group drawn for one bot: the token its frames are fetched with, the last capture and
    the page size the last read measured."""

    group: str
    token: str = field(default_factory=lambda: secrets.token_urlsafe(24))
    viewport: tuple = (0, 0)
    viewport_at: float = 0.0
    frame: bytes = b""
    frame_at: float = 0.0
    used: float = field(default_factory=time.time)
    capture: threading.Lock = field(default_factory=threading.Lock)


_lock = threading.Lock()
_views: Dict[str, Dict[str, FrameView]] = {}


def _view(path: Path, group: str) -> FrameView:
    """This bot's view of ``group``, made if it isn't there, with the idle and the surplus dropped."""
    now = time.time()
    with _lock:
        held = _views.setdefault(str(path), {})
        for name in [n for n, v in held.items() if now - v.used > VIEW_IDLE_S]:
            del held[name]
        view = held.get(group)
        if view is None:
            while len(held) >= MAX_VIEWS:
                del held[min(held, key=lambda n: held[n].used)]
            view = held[group] = FrameView(group)
        view.used = now
        return view


def _find(path: Path, group: str) -> Optional[FrameView]:
    """A view that already exists, by its group; never makes one, so input can't mint a token."""
    with _lock:
        view = _views.get(str(path), {}).get(group)
        if view is not None:
            view.used = time.time()
        return view


def group_for(home: Path, session: Optional[str] = None) -> Optional[str]:
    """The tab group a screen draws: the row it names, else the newest WebBridge task's."""
    from .webbridge_tools import _group

    rows = browser_sessions.recent(home, 20, browser="webbridge")
    if session:
        rows = [row for row in rows if row.get("id") == session]
    if not rows:
        return None
    task = str(rows[0].get("id") or "").split(":", 1)[-1]
    return _group(task, None) if task else None


def _held(path: Path) -> Dict[str, Any]:
    held = webbridge.settings(path)
    if not webbridge.uses_chrome(held["mode"]):
        raise ViewRefused("This bot doesn't use your Chrome.", "webbridge_off")
    return held


def _cdp(url: str, group: str, method: str, params: Optional[Dict[str, Any]] = None, **kw: Any) -> Any:
    if method not in _METHODS:
        raise ViewRefused(f"No such call: {method}.", "bad_request")
    kw.setdefault("timeout", VIEW_TIMEOUT_S)
    with _DAEMON_CALLS:
        try:
            return webbridge.command(url, "cdp", {"method": method, "params": params or {}}, group, **kw)
        except webbridge.CommandFailed as failed:
            raise ViewRefused(str(failed), failed.code) from None


def _blank(reason: str, control: str) -> Dict[str, Any]:
    return {"alive": False, "reason": reason, "url": "", "title": "", "viewport": {"w": 0, "h": 0},
            "control": control, "frame": 0.0, "token": "", "group": ""}


def state(path: Path, home: Path, session: Optional[str] = None) -> Dict[str, Any]:
    """What the user's Chrome shows in the task's tab, in the built-in screen's shape (``Browser.state``).

    ``alive`` is false, with the ``reason`` as a code, wherever there is nothing to draw — no task
    yet, the mode off, a daemon that isn't answering — rather than a refusal, as the built-in screen
    reads a browser that isn't running, and so the holder is always told.
    """
    control = webbridge.control_of(path)
    try:
        held = _held(path)
    except ViewRefused as refused:
        return _blank(refused.code, control)
    group = group_for(home, session)
    if not group:
        return _blank("no_task", control)
    view = _view(path, group)
    try:
        history = _cdp(held["url"], group, "Page.getNavigationHistory")
        if time.time() - view.viewport_at > VIEWPORT_KEEP_S:
            metrics = _cdp(held["url"], group, "Page.getLayoutMetrics")
            box = metrics.get("cssLayoutViewport") or metrics.get("layoutViewport") or {} \
                if isinstance(metrics, dict) else {}
            with _lock:
                view.viewport = (int(box.get("clientWidth") or 0), int(box.get("clientHeight") or 0))
                view.viewport_at = time.time()
    except ViewRefused as refused:
        return {**_blank(refused.code, control), "group": group}
    entries = history.get("entries") if isinstance(history, dict) else None
    index = history.get("currentIndex") if isinstance(history, dict) else None
    entry = entries[index] if isinstance(entries, list) and isinstance(index, int) and 0 <= index < len(entries) else {}
    entry = entry if isinstance(entry, dict) else {}
    width, height = view.viewport
    return {
        "alive": True,
        "url": str(entry.get("url") or ""),
        "title": str(entry.get("title") or ""),
        "viewport": {"w": width, "h": height},
        "control": control,
        "frame": view.frame_at,
        "token": view.token,
        "group": group,
        # Whether a tap can say which field it focused: only with page scripts on.
        "fields": bool(held["scripts"]),
    }


def admits(path: Path, token: str) -> Optional[str]:
    """The group ``token`` is this bot's frame token for, else ``None``. An ``<img>`` carries no key,
    so the token is the key; a bot with no view admits nothing."""
    if not token:
        return None
    with _lock:
        for name, view in _views.get(str(path), {}).items():
            if hmac.compare_digest(token, view.token):
                return name
    return None


def frame(path: Path, group: str) -> bytes:
    """The newest frame of ``group``, captured now or kept from a moment ago. Readers asking together
    wait on one capture rather than each making one."""
    held = _held(path)
    view = _find(path, group)
    if view is None:
        raise ViewRefused("Nothing is drawn yet.", "no_page")
    with view.capture:
        if view.frame and time.time() - view.frame_at < FRAME_KEEP_S:
            return view.frame
        shot = _cdp(
            held["url"], group, "Page.captureScreenshot",
            {"format": "jpeg", "quality": FRAME_QUALITY}, limit=_FRAME_REPLY, timeout=CAPTURE_TIMEOUT_S,
        )
        raw = shot.get("data") if isinstance(shot, dict) else None
        try:
            blob = base64.b64decode(raw, validate=True) if isinstance(raw, str) else b""
        except ValueError:
            blob = b""
        if not blob.startswith(b"\xff\xd8"):
            raise ViewRefused("Your Chrome sent no picture of the page.", "bad_capture")
        view.frame, view.frame_at = blob, time.time()
        return blob


def act(path: Path, group: Any, action: Any) -> Dict[str, Any]:
    """One input from the phone, into the group a read of the view named. Page input waits for the
    user to hold the browser; opening an address, going back and reloading do not."""
    if not isinstance(action, dict) or action.get("type") not in ACTIONS:
        raise ViewRefused("An action names a type: click, scroll, text, key, go, back or reload.", "bad_request")
    held = _held(path)
    kind = action["type"]
    if kind in PAGE_ACTIONS and not webbridge.human_holds(path):
        raise ViewRefused("Take your Chrome over to use the page.", "not_held")
    view = _find(path, group) if isinstance(group, str) else None
    if view is None:
        raise ViewRefused("Nothing is drawn yet.", "no_page")
    url, group = held["url"], view.group
    answer: Dict[str, Any] = {"type": kind, "focus": None}
    if kind == "back":
        history = _cdp(url, group, "Page.getNavigationHistory")
        index = history.get("currentIndex") if isinstance(history, dict) else None
        entries = history.get("entries") if isinstance(history, dict) else None
        if isinstance(index, int) and index > 0 and isinstance(entries, list) and index - 1 < len(entries):
            _cdp(url, group, "Page.navigateToHistoryEntry", {"entryId": entries[index - 1].get("id")})
        return answer
    try:
        events = input_events(action, *view.viewport)
    except BrowserError as error:
        code = "bad_address" if kind == "go" else "bad_request"
        raise ViewRefused(str(error), code) from None
    for method, params in events:
        _cdp(url, group, method, params)
    if kind == "click" and held["scripts"]:
        answer["focus"] = _focus(url, group)
    return answer


def _focus(url: str, group: str) -> Optional[Dict[str, Any]]:
    """The field a tap focused, asked with the built-in screen's own script; nothing on any failure."""
    try:
        found = webbridge.command(url, "evaluate", {"code": FOCUS_JS}, group, timeout=VIEW_TIMEOUT_S)
    except webbridge.CommandFailed:
        return None
    return _read_field(found.get("value") if isinstance(found, dict) else found)


def register(
    app: Any,
    *,
    prefix: str,
    web: Any,
    unauthorized: Callable[[Any], Any],
    home: Callable[[], Path],
    store: Callable[[], Path],
    refuse: Callable[..., Any],
) -> None:
    """Add the view's three calls under ``prefix``: ``webbridge/view``, ``/frame`` and ``/input``."""

    def failed(refused: ViewRefused) -> Any:
        return refuse(str(refused), _STATUS.get(refused.code, 409), refused.code)

    async def read(request: Any) -> Any:
        denied = unauthorized(request)
        if denied is not None:
            return denied
        seen = await asyncio.to_thread(state, store(), home(), request.query.get("session") or None)
        token = seen.pop("token", "")
        seen["frame_url"] = browser_routes.frame_url(request, "webbridge", token) if token else ""
        return web.json_response({"object": "gots.webbridge.view", **seen})

    async def picture(request: Any) -> Any:
        path = store()
        group = admits(path, request.query.get("token") or "")
        if group is None:
            return refuse("That view has run out.", 403)
        try:
            drawn = await asyncio.to_thread(frame, path, group)
        except ViewRefused as refused:
            return failed(refused)
        return web.Response(body=drawn, content_type="image/jpeg", headers={"Cache-Control": "no-store"})

    async def put(request: Any) -> Any:
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            body = await request.json()
        except Exception:
            return refuse("A body names the action it sends.", 400)
        body = body if isinstance(body, dict) else {}
        path = store()
        try:
            answer = await asyncio.to_thread(act, path, body.get("group"), body.get("action"))
        except ViewRefused as refused:
            return failed(refused)
        return web.json_response(
            {"object": "gots.webbridge.input", **answer, "control": webbridge.control_of(path)}
        )

    app.router.add_get(f"{prefix}/webbridge/view", read)
    app.router.add_get(f"{prefix}/webbridge/frame", picture)
    app.router.add_post(f"{prefix}/webbridge/input", put)
