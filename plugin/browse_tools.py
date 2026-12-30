"""The ``browse_*`` tools: the user's own Chrome, driven tab by tab through browse (``browse.py``).

Each tool is one of the relay's, with the arguments a model needs and no more, plus
``browse_handoff``, which is Gots's own. browse has a hand-off too, but it blocks the turn, times out
after ten minutes and refuses every input to the tab from the relay while it waits, the phone's
included. Ours ends the turn instead: the ask is kept, the user's devices are told, and when they give
the tab back the plugin sends the chat on (``browse_view.resume``), however long that took.

Not offered: page scripts, uploads, network capture and browse's own ``execute``. Each either reads
what a page holds for the signed-in user or reaches files on their computer.

A bot with a terminal on the same host can run browse's own command, and nothing here stops that.
What it can stop is browse's MCP server added to Hermes beside this: those tools are refused while
the user holds any tab.
"""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from . import browse, captures
from .browser_gots import BROWSER_TOOLS as BUILTIN_TOOLS
from .tools_common import register_tools, tool_schema as _schema, trim_tools, wire_switched

logger = logging.getLogger(__name__)

MCP_PREFIXES = ("mcp_browse_", "mcp__browse__")

_REAL = (
    "This is the user's own Chrome, signed in as them: act only on what the task asks, and never "
    "buy, send, post, delete or change an account setting unless the user asked for that action."
)
_TAB = {"type": "integer", "description": "The tab's number, from browse_navigate or browse_tab_list."}
_REF = {"type": "string", "description": "A ref from browse_snapshot, like e12."}
_SELECTOR = {"type": "string", "description": "A CSS selector, where there is no ref."}
_WHERE = {"tab": _TAB, "ref": _REF, "selector": _SELECTOR}

SCHEMAS: Dict[str, Dict[str, Any]] = {
    "browse_navigate": _schema(
        "browse_navigate",
        "Open a URL in the user's real Chrome. Without tab it opens a new background tab and answers "
        "its number, which every other browse tool takes. " + _REAL + " Use it for pages that need "
        "the user's logins, or that bot-check headless browsers.",
        {
            "url": {"type": "string", "description": "The full URL, like https://www.example.com."},
            "tab": {**_TAB, "description": "Load it in this tab instead of a new one."},
        },
        ["url"],
    ),
    "browse_tab_list": _schema(
        "browse_tab_list",
        "List the tabs you can use in the user's Chrome: the ones you opened, and the ones they lent you.",
        {},
    ),
    "browse_tab_close": _schema("browse_tab_close", "Close a tab you no longer need.", {"tab": _TAB}, ["tab"]),
    "browse_snapshot": _schema(
        "browse_snapshot",
        "Read a tab as an outline of its text and controls, with a ref for each control. The default "
        "way to read a page. Take a new one after the page changes.",
        {
            "tab": _TAB,
            "find": {"type": "string", "description": "Only the lines with this text, and the ones around them."},
            "max_lines": {"type": "integer", "description": "The most lines, up to 200. Defaults to 80."},
        },
        ["tab"],
    ),
    "browse_click": _schema("browse_click", "Click an element. " + _REAL, _WHERE, ["tab"]),
    "browse_fill": _schema(
        "browse_fill",
        "Replace what a field holds. submit presses Enter after.",
        {**_WHERE, "value": {"type": "string"}, "submit": {"type": "boolean"}},
        ["tab", "value"],
    ),
    "browse_type": _schema(
        "browse_type",
        "Type key by key into the focused element, or into ref, without clearing it. For search boxes "
        "with suggestions and for editors.",
        {**_WHERE, "text": {"type": "string"}, "submit": {"type": "boolean"}},
        ["tab", "text"],
    ),
    "browse_press": _schema(
        "browse_press",
        "Press a key or a shortcut on the focused element, like Enter, Escape or Control+A.",
        {"tab": _TAB, "key": {"type": "string"}},
        ["tab", "key"],
    ),
    "browse_select": _schema(
        "browse_select",
        "Pick options of a select element, by value or label.",
        {**_WHERE, "values": {"type": "array", "items": {"type": "string"}}},
        ["tab", "values"],
    ),
    "browse_scroll": _schema(
        "browse_scroll",
        "Scroll the page by delta_y pixels, to its top or bottom, or until ref is in view.",
        {**_WHERE, "delta_y": {"type": "number"}, "to": {"type": "string", "enum": ["top", "bottom"]}},
        ["tab"],
    ),
    "browse_wait": _schema(
        "browse_wait",
        "Wait up to ten seconds until text appears, text goes, the address matches or an element is "
        "there, instead of reading the page again on a timer.",
        {
            **_WHERE,
            "text": {"type": "string"},
            "text_gone": {"type": "string"},
            "url": {"type": "string", "description": "Part of the address to wait for."},
        },
        ["tab"],
    ),
    "browse_screenshot": _schema(
        "browse_screenshot",
        "Capture a tab, or one element of it, as an image on this host. Answers its path.",
        {**_WHERE, "full_page": {"type": "boolean"}},
        ["tab"],
    ),
    "browse_handoff": _schema(
        "browse_handoff",
        "Ask the user to do something in a tab that only they can do: sign in, a two-factor code, a "
        "passkey, a captcha, a payment. Their phone is told, and they can use the tab from there. "
        "Call it as soon as you are blocked rather than guess or ask for a password in the chat, then "
        "end your turn: you are sent a message when they are done.",
        {
            "tab": _TAB,
            "message": {
                "type": "string",
                "description": "What to do, in one plain sentence, like: Sign in to GitHub.",
            },
        },
        ["tab", "message"],
    ),
}

TOOLS = frozenset(SCHEMAS)
# A bot often looks at the page once more after asking for help: a look is no sign the ask is settled.
_READS = frozenset({"browse_snapshot", "browse_screenshot", "browse_wait"})

OFF = "browse is switched off for this bot. Use another browser tool."
HELD = (
    "The user has taken this tab over and is using it. Leave it alone, end your turn, and say what "
    "you were about to do there: you are sent a message when they give it back. Other tabs still work."
)
HELD_MCP = (
    "The user has taken over a tab of their Chrome. Stop, and wait for them to give it back before "
    "using a browse tool again."
)
BUILTIN_OFF = (
    "This bot browses only in the user's own Chrome: the built-in browser tools are switched off. "
    "Use the browse_* tools instead."
)


def _home() -> Path:
    from hermes_constants import get_hermes_home

    return Path(get_hermes_home())


def _path() -> Path:
    from .store import current_path

    return current_path()


def chat_of(path: Path, home: Path, session: Optional[str]) -> Optional[str]:
    """The Gots chat a call was made in, or None where it is no chat of the app's: a routine, or a
    terminal. Only a chat can be sent on later."""
    if not session:
        return None
    from . import push, sessions

    root = sessions.chat_root(home, session)
    return root if push._gots_chat(path, root) else None


def _text(args: Dict[str, Any], key: str) -> Optional[str]:
    value = args.get(key)
    return value if isinstance(value, str) and value else None


def _where(args: Dict[str, Any], needed: bool = False) -> Dict[str, Any]:
    for key in ("ref", "selector"):
        if _text(args, key):
            return {key: _text(args, key)}
    if needed:
        raise browse.Refused("Name the element by its ref, or by a selector.", "bad_request")
    return {}


def _need(args: Dict[str, Any], key: str) -> str:
    value = args.get(key)
    if not isinstance(value, str):
        raise browse.Refused(f"{key} is missing.", "bad_request")
    return value


def web_address(value: Any) -> str:
    """A page to open. Only the web: Chrome's own pages and files on the user's computer are not a
    bot's to load, nor the phone's."""
    url = value.strip() if isinstance(value, str) else ""
    if not url.lower().startswith(("http://", "https://")):
        raise browse.Refused("Only a web address can be opened.", "bad_address")
    return url


def _relay(name: str, args: Dict[str, Any], tab: int) -> Dict[str, Any]:
    """The relay's tool and arguments for one of ours."""
    at = {"tab": tab}
    if name == "browse_navigate":
        return {"name": "navigate", "arguments": {**at, "url": web_address(args.get("url"))}}
    if name == "browse_snapshot":
        lines = args.get("max_lines")
        lines = min(200, max(1, lines)) if isinstance(lines, int) and not isinstance(lines, bool) else 80
        find = {"find": _text(args, "find")} if _text(args, "find") else {}
        return {"name": "snapshot", "arguments": {**at, "maxItems": lines, **find}}
    if name == "browse_click":
        return {"name": "click", "arguments": {**at, **_where(args, needed=True)}}
    if name == "browse_fill":
        return {"name": "fill", "arguments": {**at, **_where(args, needed=True), "value": _need(args, "value"),
                                              "submit": args.get("submit") is True}}
    if name == "browse_type":
        return {"name": "type", "arguments": {**at, **_where(args), "text": _need(args, "text"),
                                              "submit": args.get("submit") is True}}
    if name == "browse_press":
        return {"name": "press", "arguments": {**at, "key": _need(args, "key")}}
    if name == "browse_select":
        values = args.get("values")
        if not isinstance(values, list) or not all(isinstance(one, str) for one in values):
            raise browse.Refused("values is a list of words.", "bad_request")
        return {"name": "select", "arguments": {**at, **_where(args, needed=True), "values": values}}
    if name == "browse_scroll":
        by = args.get("delta_y")
        if args.get("to") in ("top", "bottom"):
            move = {"to": args["to"]}
        elif isinstance(by, (int, float)) and not isinstance(by, bool):
            move = {"deltaY": by}
        else:
            move = {}
        if not move and not _where(args):
            raise browse.Refused("Say how far to scroll: delta_y, to or ref.", "bad_request")
        return {"name": "scroll", "arguments": {**at, **_where(args), **move}}
    if name == "browse_wait":
        until = {theirs: _text(args, ours) for ours, theirs in
                 (("text", "text"), ("text_gone", "textGone"), ("url", "url")) if _text(args, ours)}
        if not until and not _where(args):
            raise browse.Refused("Say what to wait for: text, text_gone, url or ref.", "bad_request")
        return {"name": "wait_for", "arguments": {**at, **_where(args), **until}}
    raise browse.Refused(f"{name} isn't a browse tool.", "bad_request")


def _listed(home: Path) -> List[Dict[str, Any]]:
    return [
        {
            "tab": tab["tab"], "url": tab.get("url"), "title": tab.get("title"),
            "lent": tab.get("lent") is True, "user_is_using_it": browse.held(home, tab["tab"]),
        }
        for tab in browse.tabs(home)
    ]


def _handoff(path: Path, home: Path, tab: Dict[str, Any], args: Dict[str, Any], session: Optional[str]) -> Any:
    message = " ".join(_need(args, "message").split())[: browse.MESSAGE_MAX]
    if not message:
        raise browse.Refused("Say what the user should do.", "bad_request")
    chat = chat_of(path, home, session)
    if chat is None:
        raise browse.Refused(
            "Only a Gots chat can hand a tab over. Say in your answer what the user has to do.", "no_chat"
        )
    browse.wait(home, tab["tab"], chat, message)
    from . import notice, push

    push.notify("question", chat, path, body=notice.question_body(message))
    return {
        "waiting": True,
        "tab": tab["tab"],
        "message": message,
        "next": "End your turn now, telling the user in one sentence what you need. You are sent a "
        "message when they are done.",
    }


def _visited(home: Path, session: Optional[str], page: Dict[str, Any]) -> None:
    """The Browser tab's row for a task that opened a page. Never raises."""
    if session:
        from . import browser_sessions

        browser_sessions.record(
            home, f"browse:{session}", str(page.get("url") or ""), str(page.get("title") or ""), browser="browse"
        )


def _watch(path: Path, home: Path, session: Optional[str], tab: Any) -> None:
    """Notes the tab as the one this chat is at work in, for its live view in the app."""
    if isinstance(tab, int) and not isinstance(tab, bool):
        chat = chat_of(path, home, session)
        if chat:
            browse.used(home, tab, chat)


def _run(name: str, args: Dict[str, Any], session: Optional[str]) -> Any:
    path, home = _path(), _home()
    if not browse.uses_chrome(browse.mode_of(path)):
        raise browse.Refused(OFF, "browse_off")
    if name == "browse_tab_list":
        return {"tabs": _listed(home)}
    if name == "browse_navigate" and args.get("tab") is None:
        # Kept open: browse closes a tab nobody touched for ten minutes, and a sign-in that waits
        # for the user to see their phone takes longer than that.
        opened = browse.data_of(browse.call("navigate", {
            "url": web_address(args.get("url")), "group": browse.group_for(home), "keepOpen": True,
        }))
        _visited(home, session, opened)
        _watch(path, home, session, opened.get("tab"))
        return {key: opened.get(key) for key in ("tab", "url", "title", "status") if key in opened}
    tab = browse.find(home, args.get("tab"))
    number = tab["tab"]
    if browse.held(home, number):
        chat = chat_of(path, home, session)
        if chat:
            browse.stopped(home, number, chat)
        raise browse.Refused(HELD, "browse_held")
    # Before the call, so a phone watching the chat draws the tab while a slow page loads.
    _watch(path, home, session, number)
    if name == "browse_handoff":
        return _handoff(path, home, tab, args, session)
    if name == "browse_tab_close":
        from . import browse_view

        browse_view.shut(home, tab, chat_of(path, home, session))
        return {"closed": number}
    if name == "browse_screenshot":
        shot = browse.call("screenshot", {
            "tab": number, "format": "jpeg", "quality": 80, **_where(args),
            "fullPage": args.get("full_page") is True,
        })
        kept = captures.keep(home, "browse", browse.image_of(shot))
        if kept is None:
            raise browse.Refused("Chrome sent no picture of the page.", "bad_capture")
        answer: Any = {"path": kept}
    else:
        said = browse.call(**_relay(name, args, number))
        answer = browse.data_of(said) or browse.text_of(said)
    if name == "browse_navigate" and isinstance(answer, dict):
        _visited(home, session, answer)
    if name not in _READS:
        chat = chat_of(path, home, session)
        if chat:
            browse.moved_on(home, number, chat)
    return answer


def handler(name: str) -> Callable[..., str]:
    def handle(args: Any, task_id: Optional[str] = None, session_id: Optional[str] = None, **_: Any) -> str:
        try:
            answer = _run(name, args if isinstance(args, dict) else {}, session_id or task_id)
        except browse.Refused as refused:
            return json.dumps({"error": str(refused), "code": refused.code})
        except OSError:
            logger.warning("gots: couldn't keep a browse capture", exc_info=True)
            return json.dumps({"error": "This host couldn't keep the capture.", "code": "capture_unwritable"})
        return json.dumps(answer, ensure_ascii=False)

    return handle


def switched_off(mode: str) -> frozenset:
    """The tools a mode takes away: the built-in browser's where Chrome is the only one, ours where
    it isn't used."""
    if mode == browse.ONLY:
        return BUILTIN_TOOLS
    return frozenset() if mode == browse.ALONGSIDE else TOOLS


def before_tool(tool_name: str, **_kwargs: Any) -> Optional[Dict[str, Any]]:
    """The ``pre_tool_call`` hook: refuses a tool the bot's mode switched off on every surface, and
    browse's own MCP tools while the user holds a tab. A tab's own hold is the handler's."""
    if tool_name.startswith(MCP_PREFIXES):
        if browse.any_held(_home()):
            return {"action": "block", "message": HELD_MCP, "code": "browse_held"}
        return None
    if tool_name not in TOOLS and tool_name not in BUILTIN_TOOLS:
        return None
    if tool_name not in switched_off(browse.mode_of(_path())):
        return None
    if tool_name in TOOLS:
        return {"action": "block", "message": OFF, "code": "browse_off"}
    return {"action": "block", "message": BUILTIN_OFF, "code": "browser_off"}


def trim_agent(agent: Any) -> None:
    trim_tools(agent, switched_off(browse.mode_of(_path())))


def register(ctx: Any) -> bool:
    return register_tools(ctx, SCHEMAS, handler, "🌐")


def wire(adapter: Any) -> bool:
    return wire_switched(adapter, SCHEMAS, trim_agent, "browse")
