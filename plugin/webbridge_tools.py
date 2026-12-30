"""The ``webbridge_*`` tools: the user's own signed-in Chrome, driven through Kimi WebBridge.

Each tool is one daemon action (``webbridge.command``) — a screenshot of one element is two, its box
then the capture — so the model works the way WebBridge's own
skill teaches: open a page, read it or take its snapshot, act on an ``@e`` ref, read again. Which of
a bot's browsers the model may use is its WebBridge mode (``webbridge.MODES``), and the mode is
enforced twice: an agent the API server builds is given only the tools the mode allows
(``trim_agent``), and a call that reaches a tool the mode switched off is refused before it runs
(``before_tool``), which covers every other surface.

What the tools leave out, and why:

- **Uploads.** WebBridge's ``upload`` takes paths on the computer the browser runs on, which a bot on
  another host can't name, and which on the same host would let a page's instructions send any file.
- **Free output paths.** ``screenshot`` and ``save_as_pdf`` write on the browser's computer, so the
  tools take the bytes through ``cdp`` instead and write them under the bot's own plugin data.
- **Page scripts unless the owner allows them.** ``webbridge_eval``, ``webbridge_cdp`` and
  ``webbridge_network`` run code in, or read the traffic of, pages the user is signed in to; they
  answer ``scripts_off`` until the bot's setting turns them on. So does a screenshot of one element,
  whose box is read by a script of the plugin's own: off means no script runs in the page at all.

The tab group is the task: every call of one Hermes task carries the same ``session``, so the user
sees one group per task, which closes only when they ask (``webbridge_session_close``). A task's
captures are kept in a folder of the same name, deleted when the group closes, and any folder left
for ``CAPTURE_KEEP_S`` is swept when the next capture is written.
"""

from __future__ import annotations

import base64
import json
import logging
import re
import shutil
import time
import uuid
from pathlib import Path
from typing import Any, Callable, Dict, Iterable, NamedTuple, Optional

from . import webbridge
from .browser_gots import BROWSER_TOOLS as BUILTIN_TOOLS
from .tools_common import register_tools, tool_schema as _schema, trim_tools, wire_switched

logger = logging.getLogger(__name__)

PREFIX = "webbridge_"
SCRIPT_TOOLS = frozenset({"webbridge_eval", "webbridge_cdp", "webbridge_network"})
# Captures this large are refused rather than kept: a page that renders a 40 MB PNG is not one a
# model needs whole. A capture's reply is read up to its base64 size (``webbridge.command``'s limit).
CAPTURE_MAX = 25 * 1024 * 1024
_CAPTURE_REPLY = CAPTURE_MAX * 4 // 3 + 64 * 1024
# A task whose group was never closed leaves its folder; it is swept this long after its last capture.
CAPTURE_KEEP_S = 7 * 24 * 3600

_REAL = (
    "This is the user's own Chrome, signed in as them: act only on what the task asks, and never "
    "buy, send, post, delete or change an account setting unless the user asked for that action."
)


_SELECTOR = {"type": "string", "description": "An @e ref from webbridge_snapshot (like @e12), or a CSS selector."}
_FRAME = {"type": "string", "description": "A frame handle from webbridge_snapshot's frames list, like #f1."}

SCHEMAS: Dict[str, Dict[str, Any]] = {
    "webbridge_navigate": _schema(
        "webbridge_navigate",
        "Open a URL in the user's real Chrome, in this task's tab group. "
        + _REAL
        + " Use it for pages that need the user's logins, or that bot-check headless browsers. "
        "The first call of a task opens the group: set group_title to a short label in the user's "
        "language. new_tab true keeps the current page open beside the new one.",
        {
            "url": {"type": "string", "description": "The full URL, like https://www.example.com."},
            "new_tab": {"type": "boolean", "description": "Open a new tab rather than sending the current one."},
            "group_title": {"type": "string", "description": "The tab group's label, on the task's first call."},
        },
        ["url"],
    ),
    "webbridge_tab_list": _schema(
        "webbridge_tab_list", "List the tabs this task opened in the user's Chrome.", {}
    ),
    "webbridge_tab_select": _schema(
        "webbridge_tab_select",
        "Make a tab this task opened the current one again, by its URL (matched by host). active "
        "true instead borrows the tab the user is looking at right now, in place: only do that when "
        "the user asked you to use the page they have open.",
        {
            "url": {"type": "string", "description": "The tab's URL, from webbridge_tab_list or webbridge_navigate."},
            "active": {"type": "boolean", "description": "Borrow the tab the user is viewing."},
        },
        ["url"],
    ),
    "webbridge_tab_close": _schema("webbridge_tab_close", "Close this task's current tab.", {}),
    "webbridge_session_close": _schema(
        "webbridge_session_close",
        "Close every tab of this task's group. Only when the user asks you to close them.",
        {},
    ),
    "webbridge_page_read": _schema(
        "webbridge_page_read",
        "Read the current tab's visible text. The default way to read a page.",
        {"frame": _FRAME},
    ),
    "webbridge_snapshot": _schema(
        "webbridge_snapshot",
        "The current tab's accessibility tree, with @e refs to click and fill. Take a new one after "
        "the page changes: refs describe the page as it was.",
        {},
    ),
    "webbridge_wait": _schema(
        "webbridge_wait",
        "Wait until text appears, text goes, or an element becomes visible, instead of reading the "
        "page again on a timer. Give at least one.",
        {
            "text": {"type": "string"},
            "text_gone": {"type": "string"},
            "selector": _SELECTOR,
            "frame": {"type": "string", "description": "A frame handle, or any for any frame."},
        },
    ),
    "webbridge_click": _schema(
        "webbridge_click", "Click an element of the current tab. " + _REAL, {"selector": _SELECTOR}, ["selector"]
    ),
    "webbridge_fill": _schema(
        "webbridge_fill",
        "Replace the text of an input, a text area or a rich text editor in the current tab.",
        {"selector": _SELECTOR, "value": {"type": "string"}},
        ["selector", "value"],
    ),
    "webbridge_screenshot": _schema(
        "webbridge_screenshot",
        "Capture the current tab, or one element of it, as an image on this host. Answers its path.",
        {"selector": _SELECTOR},
    ),
    "webbridge_pdf_save": _schema(
        "webbridge_pdf_save", "Save the current tab as a PDF on this host. Answers its path.", {}
    ),
    "webbridge_eval": _schema(
        "webbridge_eval",
        "Run JavaScript in the current tab and answer its value; wrap an await in an async IIFE. "
        "Only where the bot's owner turned page scripts on.",
        {"code": {"type": "string"}},
        ["code"],
    ),
    "webbridge_cdp": _schema(
        "webbridge_cdp",
        "Send one Chrome DevTools Protocol command to the current tab. A last resort, and only where "
        "the bot's owner turned page scripts on.",
        {"method": {"type": "string"}, "params": {"type": "object"}},
        ["method"],
    ),
    "webbridge_network": _schema(
        "webbridge_network",
        "Capture the current tab's network requests: start, list (with an optional URL filter), "
        "detail of one request before stop, then stop. Only where the bot's owner turned page "
        "scripts on.",
        {
            "cmd": {"type": "string", "enum": ["start", "stop", "list", "detail"]},
            "filter": {"type": "string"},
            "request_id": {"type": "string"},
        },
        ["cmd"],
    ),
}

TOOLS = frozenset(SCHEMAS)


class SwitchedOff(NamedTuple):
    builtin: frozenset
    webbridge: frozenset


def switched_off(mode: str) -> SwitchedOff:
    """The tools a mode switches off: the built-in browser's, and WebBridge's."""
    if mode == webbridge.ONLY:
        return SwitchedOff(BUILTIN_TOOLS, frozenset())
    if mode == webbridge.ALONGSIDE:
        return SwitchedOff(frozenset(), frozenset())
    return SwitchedOff(frozenset(), TOOLS)


def _path() -> Path:
    from .store import current_path

    return current_path()


def _setting() -> Dict[str, Any]:
    return webbridge.settings(_path())


def _human_holds() -> bool:
    return webbridge.human_holds(_path())


def _home() -> Path:
    from hermes_constants import get_hermes_home

    return Path(get_hermes_home())


def _group(task_id: Optional[str], session_id: Optional[str]) -> str:
    """The task's tab group: one per Hermes task, named so the user can tell it is Gots's."""
    key = re.sub(r"[^A-Za-z0-9_-]", "", str(task_id or session_id or "task"))[:24] or "task"
    return f"gots-{key}"


def _refused(message: str, code: str) -> str:
    return json.dumps({"error": message, "code": code})


def _captures() -> Path:
    return _home() / "plugin-data" / "gots" / "webbridge"


def _capture_path(group: str, kind: str, ext: str) -> Path:
    root = _captures()
    _sweep(root, keep=group)
    folder = root / group
    folder.mkdir(parents=True, exist_ok=True)
    return folder / f"{kind}-{int(time.time() * 1000)}-{uuid.uuid4().hex[:8]}.{ext}"


def _sweep(root: Path, keep: str) -> None:
    """Deletes the folders of tasks whose last capture is older than ``CAPTURE_KEEP_S``."""
    cutoff = time.time() - CAPTURE_KEEP_S
    try:
        folders = [one for one in root.iterdir() if one.is_dir() and one.name != keep]
    except OSError:
        return
    for folder in folders:
        try:
            if folder.stat().st_mtime < cutoff:
                shutil.rmtree(folder, ignore_errors=True)
        except OSError:
            continue


def _forget_captures(group: str) -> None:
    shutil.rmtree(_captures() / group, ignore_errors=True)


def _write_capture(data: Any, group: str, kind: str, ext: str, magic: bytes) -> str:
    raw = data.get("data") if isinstance(data, dict) else None
    if not isinstance(raw, str) or len(raw) > CAPTURE_MAX * 4 // 3 + 4:
        raise webbridge.CommandFailed("WebBridge sent no capture this host could keep.", "bad_capture")
    try:
        blob = base64.b64decode(raw, validate=True)
    except ValueError:
        raise webbridge.CommandFailed("WebBridge sent no capture this host could keep.", "bad_capture") from None
    if not blob.startswith(magic):
        raise webbridge.CommandFailed("WebBridge sent no capture this host could keep.", "bad_capture")
    where = _capture_path(group, kind, ext)
    where.write_bytes(blob)
    return str(where)


def _clip(url: str, group: str, selector: str) -> Dict[str, Any]:
    """The element's box, read by the plugin's own script: the model's selector is passed as data."""
    code = (
        "(() => { const s = " + json.dumps(selector) + ";"
        " const e = s.startsWith('@') ? null : document.querySelector(s);"
        " if (!e) return null; const r = e.getBoundingClientRect();"
        " return {x: r.x, y: r.y, width: r.width, height: r.height}; })()"
    )
    found = webbridge.command(url, "evaluate", {"code": code}, group)
    box = found.get("value") if isinstance(found, dict) else None
    if not isinstance(box, dict) or not box.get("width") or not box.get("height"):
        raise webbridge.CommandFailed(
            "No element matches that CSS selector to capture; an @e ref can't be captured alone.",
            "no_element",
        )
    return {**{k: float(box[k]) for k in ("x", "y", "width", "height")}, "scale": 1}


def _act(name: str, held: Dict[str, Any], group: str, args: Dict[str, Any]) -> Any:
    """One tool's work against the daemon."""
    url = held["url"]
    text = lambda key: args.get(key) if isinstance(args.get(key), str) else None  # noqa: E731
    if name == "webbridge_navigate":
        sent = {"url": text("url"), "newTab": args.get("new_tab") is True}
        if text("group_title"):
            sent["group_title"] = text("group_title")
        return webbridge.command(url, "navigate", sent, group)
    if name == "webbridge_tab_list":
        return webbridge.command(url, "list_tabs", {}, group)
    if name == "webbridge_tab_select":
        return webbridge.command(url, "find_tab", {"url": text("url"), "active": args.get("active") is True}, group)
    if name == "webbridge_tab_close":
        return webbridge.command(url, "close_tab", {}, group)
    if name == "webbridge_session_close":
        answer = webbridge.command(url, "close_session", {}, group)
        _forget_captures(group)
        return answer
    if name == "webbridge_page_read":
        return webbridge.command(url, "read_page", {"frame": text("frame")} if text("frame") else {}, group)
    if name == "webbridge_snapshot":
        return webbridge.command(url, "snapshot", {}, group)
    if name == "webbridge_wait":
        sent = {key: text(key) for key in ("text", "text_gone", "selector", "frame") if text(key)}
        if not any(key in sent for key in ("text", "text_gone", "selector")):
            raise webbridge.CommandFailed("Say what to wait for: text, text_gone or selector.", "bad_request")
        return webbridge.command(url, "wait", sent, group)
    if name == "webbridge_click":
        return webbridge.command(url, "click", {"selector": text("selector")}, group)
    if name == "webbridge_fill":
        return webbridge.command(url, "fill", {"selector": text("selector"), "value": text("value") or ""}, group)
    if name == "webbridge_screenshot":
        params: Dict[str, Any] = {"format": "jpeg", "quality": 80}
        if text("selector"):
            if not held["scripts"]:
                raise webbridge.CommandFailed(SCRIPTS_OFF_CLIP, "scripts_off")
            params["clip"] = _clip(url, group, text("selector") or "")
        shot = webbridge.command(
            url, "cdp", {"method": "Page.captureScreenshot", "params": params}, group,
            limit=_CAPTURE_REPLY,
        )
        return {"path": _write_capture(shot, group, "screenshot", "jpg", b"\xff\xd8")}
    if name == "webbridge_pdf_save":
        pdf = webbridge.command(
            url, "cdp", {"method": "Page.printToPDF", "params": {"printBackground": True}}, group,
            limit=_CAPTURE_REPLY,
        )
        return {"path": _write_capture(pdf, group, "page", "pdf", b"%PDF-")}
    if name == "webbridge_eval":
        return webbridge.command(url, "evaluate", {"code": text("code") or ""}, group)
    if name == "webbridge_cdp":
        params = args.get("params") if isinstance(args.get("params"), dict) else {}
        return webbridge.command(url, "cdp", {"method": text("method") or "", "params": params}, group)
    if name == "webbridge_network":
        sent = {"cmd": text("cmd")}
        if text("filter"):
            sent["filter"] = text("filter")
        if text("request_id"):
            sent["requestId"] = text("request_id")
        return webbridge.command(url, "network", sent, group)
    raise webbridge.CommandFailed(f"{name} isn't a WebBridge tool.", "bad_request")


def _note(name: str, task_id: Optional[str], answer: Any) -> None:
    """The Browser tab's row for a task that opened a page in the user's Chrome. Never raises."""
    if name != "webbridge_navigate" or not isinstance(answer, dict) or not task_id:
        return
    try:
        from . import browser_sessions

        # Its own key, so a task that used both browsers keeps a row for each, and the built-in
        # browser's pump never settles this one. Each navigate in the task settles it again.
        browser_sessions.record(
            _home(), f"webbridge:{task_id}", str(answer.get("url") or ""), "", browser="webbridge"
        )
    except Exception:
        logger.debug("gots: couldn't record a WebBridge session", exc_info=True)


def handler(name: str) -> Callable[..., str]:
    """The handler Hermes calls for ``name``: the mode, who holds the browser, the scripts switch, then the daemon."""

    def handle(args: Any, task_id: Optional[str] = None, session_id: Optional[str] = None, **_: Any) -> str:
        args = args if isinstance(args, dict) else {}
        held = _setting()
        if name in switched_off(held["mode"]).webbridge:
            return _refused(OFF, "webbridge_off")
        if _human_holds():
            return _refused(HELD, "webbridge_held")
        if name in SCRIPT_TOOLS and not held["scripts"]:
            return _refused(SCRIPTS_OFF, "scripts_off")
        try:
            answer = _act(name, held, _group(task_id, session_id), args)
        except webbridge.CommandFailed as failed:
            return _refused(str(failed), failed.code)
        except OSError:
            logger.warning("gots: couldn't keep a WebBridge capture", exc_info=True)
            return _refused("This host couldn't keep the capture.", "capture_unwritable")
        _note(name, task_id, answer)
        return json.dumps(answer, ensure_ascii=False)

    return handle


OFF = "WebBridge is switched off for this bot. Use the built-in browser tools instead."
SCRIPTS_OFF = (
    "Page scripts are switched off for this bot's WebBridge. Use webbridge_snapshot, "
    "webbridge_click and webbridge_fill, or ask the user to turn page scripts on in the bot's "
    "browser setting."
)
SCRIPTS_OFF_CLIP = (
    "Capturing one element runs a script in the page, and page scripts are switched off for this "
    "bot's WebBridge. Take the whole page with webbridge_screenshot and no selector."
)
HELD = (
    "The user has taken over their Chrome in Gots and is using it. Stop, say what you were about to "
    "do, and wait for them to hand it back before calling a webbridge tool again."
)
BUILTIN_OFF = (
    "This bot browses only in the user's Chrome through WebBridge: the built-in browser tools are "
    "switched off. Use the webbridge_* tools instead."
)


def before_tool(tool_name: str, **_kwargs: Any) -> Optional[Dict[str, Any]]:
    """Refuses a tool the bot's WebBridge mode switched off, on every surface."""
    if tool_name not in TOOLS and tool_name not in BUILTIN_TOOLS:
        return None
    try:
        off = switched_off(_setting()["mode"])
    except Exception:
        logger.debug("gots: couldn't read the WebBridge mode", exc_info=True)
        off = SwitchedOff(frozenset(), TOOLS)
    if tool_name in off.builtin:
        return {"action": "block", "message": BUILTIN_OFF, "code": "browser_off"}
    if tool_name in off.webbridge:
        return {"action": "block", "message": OFF, "code": "webbridge_off"}
    if tool_name in TOOLS:
        try:
            held = _human_holds()
        except Exception:
            # A hold that can't be read is a hold: the user may be typing a password into that page.
            logger.warning("gots: couldn't read who holds the WebBridge browser", exc_info=True)
            held = True
        if held:
            return {"action": "block", "message": HELD, "code": "webbridge_held"}
    return None


def trim_agent(agent: Any) -> None:
    """Takes the tools the bot's mode switched off out of an agent the API server built."""
    switched = switched_off(_setting()["mode"])
    trim_tools(agent, switched.builtin | switched.webbridge)


def register(ctx: Any) -> bool:
    """Registers every tool with Hermes; the mode decides, per bot, which an agent is given."""
    return register_tools(ctx, SCHEMAS, handler, "🌐")


def wire(adapter: Any) -> bool:
    """Gives every agent the API server builds the WebBridge tools its bot's mode allows."""
    return wire_switched(adapter, SCHEMAS, trim_agent, "browser")
