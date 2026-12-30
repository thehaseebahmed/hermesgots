"""The phone's side of browse: a bot's tabs, one tab drawn and driven, and handing it back.

browse answers screenshots, not a stream, so a tab is drawn by asking for one picture after another
(``GET browse/frame``), each with the page's address and who is driving. A picture is as sharp as the
screen Chrome is on, and its size is told in the page's CSS pixels, so a tap is sent as the point it
landed on in the page and needs no measuring here. The picture rides in the answer, behind the same
key as every other route, rather than at an address of its own.

A tap, a scroll or a key is taken only while the user holds the tab; opening an address, going back or
forward and reloading are the address bar's, and are not. ``fit`` gives a held page the size of the
screen it is being used on, so a phone gets the site's phone layout, and giving the tab back undoes it. Scrolling is a small script of ours rather than
browse's own wheel, which took seconds a flick here and stopped short.

Giving a tab back is what sends the bot on: every chat that was waiting for it is queued a turn on
the host (``resume``), so the work goes on with the app closed.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import threading
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from . import browse, browse_tools
from .hold import BOT, HUMAN

logger = logging.getLogger(__name__)

FRAME_QUALITY = 70
FRAME_TIMEOUT_S = 12.0
# Two devices drawing one tab share a picture this old rather than each asking Chrome for its own.
FRAME_KEEP_S = 0.15
MAX_FRAMES = 8
TEXT_MAX = 4000
# browse types about ten keys a second, as a person would. Past this many, the text is put in whole.
KEYED_MAX = 60
KEYS = frozenset({"Enter", "Backspace", "Tab", "Escape"})
PAGE_ACTIONS = frozenset({"click", "scroll", "text", "key", "fit"})
ACTIONS = PAGE_ACTIONS | {"go", "back", "forward", "reload"}
# The sizes a page is given, in CSS pixels, and the width under which a site is told it is on a phone.
FIT_LEAST, FIT_MOST = 240, 2560
FIT_MOBILE = 1024

_STATUS = {"bad_request": 400, "bad_address": 400, "bad_control": 400, "no_tab": 404}

# What the page focused, a beat after the tap, so the phone can open its keyboard and hide what is
# typed into a password field. The field's words are read, never what it holds.
FIELD_JS = """new Promise((done) => setTimeout(() => {
  let el = document.activeElement
  while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement
  if (!el) return done(null)
  const type = String(el.type || "").toLowerCase()
  const long = el.tagName === "TEXTAREA" || el.isContentEditable === true
  const skip = ["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"]
  if (!long && (el.tagName !== "INPUT" || skip.includes(type))) return done(null)
  const words = (el.labels && el.labels[0] && el.labels[0].innerText) || el.getAttribute("aria-label") ||
    el.getAttribute("placeholder") || el.getAttribute("name") || ""
  done({ label: String(words).trim().slice(0, 60), multiline: long, secret: type === "password" })
}, 40))"""

# Scrolls what is under the finger: the nearest thing there that can still move that way, else the page.
SCROLL_JS = """(() => {
  const x = %s, y = %s, dy = %s
  let el = document.elementFromPoint(x, y)
  while (el && el !== document.body && el !== document.documentElement) {
    const room = dy > 0 ? el.scrollHeight - el.clientHeight - el.scrollTop > 1 : el.scrollTop > 0
    if (room && /auto|scroll|overlay/.test(getComputedStyle(el).overflowY)) { el.scrollBy(0, dy); return true }
    el = el.parentElement
  }
  window.scrollBy(0, dy)
  return true
})()"""


class _Frame:
    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.at = 0.0
        self.drawn: Dict[str, Any] = {}


_frames: Dict[int, _Frame] = {}
_frames_lock = threading.Lock()


def _frame_of(tab: int) -> _Frame:
    with _frames_lock:
        found = _frames.get(tab)
        if found is None:
            while len(_frames) >= MAX_FRAMES:
                del _frames[min(_frames, key=lambda one: _frames[one].at)]
            found = _frames[tab] = _Frame()
        return found


def _using(path: Path) -> None:
    if not browse.uses_chrome(browse.mode_of(path)):
        raise browse.Refused("This bot doesn't use your Chrome.", "browse_off")


def state(path: Path, home: Path) -> Dict[str, Any]:
    """The setting, how browse is, and the bot's tabs, the ones waiting for the user first. A bot that
    doesn't use browse asks the relay nothing."""
    mode = browse.mode_of(path)
    answer: Dict[str, Any] = {"object": browse.OBJECT, "mode": mode, "status": None, "tabs": []}
    if not browse.uses_chrome(mode):
        return answer
    answer["status"] = browse.status()
    if answer["status"] != browse.READY:
        return answer
    try:
        found = browse.tabs(home)
    except browse.Refused as refused:
        logger.debug("gots: couldn't list browse tabs: %s", refused)
        answer["status"] = refused.code if refused.code in browse._WHY else browse.STOPPED
        return answer
    notes = browse.notes(home)
    rows = [browse.shown(home, tab, notes.get(tab["tab"], {}), browse.held(home, tab["tab"])) for tab in found]
    answer["tabs"] = sorted(rows, key=lambda row: row["waiting"] is None)
    return answer


def frame(
    path: Path, home: Path, tab: Any, seen: Optional[str] = None, chat: Optional[str] = None
) -> Dict[str, Any]:
    """A tab as it looks now. ``image`` is null where the picture is the one the reader named as ``seen``.
    Named by ``chat`` in place of ``tab``, it is the tab that chat is at work in (``browse.watched``)."""
    _using(path)
    if tab is None and chat:
        tab = browse.watched(home, chat)
        if tab is None:
            raise browse.Refused("This chat isn't using a tab.", "no_tab")
    found = browse.find(home, tab)
    number = found["tab"]
    kept = _frame_of(number)
    with kept.lock:
        if time.monotonic() - kept.at > FRAME_KEEP_S:
            shot = browse.call(
                "screenshot",
                {"tab": number, "format": "jpeg", "quality": FRAME_QUALITY, "scale": "device"},
                FRAME_TIMEOUT_S,
            )
            image = browse.image_of(shot)
            size = browse.data_of(shot)
            dense = size.get("scale") or 1
            kept.drawn = {
                "id": hashlib.sha1(image.encode()).hexdigest()[:16],
                "image": image,
                "width": round((size.get("width") or 0) / dense),
                "height": round((size.get("height") or 0) / dense),
            }
            kept.at = time.monotonic()
        drawn = dict(kept.drawn)
    if seen == drawn["id"]:
        drawn["image"] = None
    note = browse.notes(home).get(number, {})
    return {"object": "gots.browse.frame", **browse.shown(home, found, note, browse.held(home, number)), **drawn}


def _number(action: Dict[str, Any], key: str) -> float:
    value = action.get(key)
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value != value or abs(value) > 1e5:
        raise browse.Refused(f"{key} is a number of pixels.", "bad_request")
    return round(float(value), 1)


def act(path: Path, home: Path, tab: Any, action: Any) -> Dict[str, Any]:
    """One input from the phone. Answers the field a tap focused, where it focused one."""
    kind = action.get("type") if isinstance(action, dict) else None
    if kind not in ACTIONS:
        raise browse.Refused(f"An action's type is one of {', '.join(sorted(ACTIONS))}.", "bad_request")
    _using(path)
    number = browse.find(home, tab)["tab"]
    if kind in PAGE_ACTIONS and not browse.held(home, number):
        raise browse.Refused("Take the tab over to use the page.", "not_held")
    at = {"tab": number}
    field = None
    if kind == "click":
        browse.call("click", {**at, "x": _number(action, "x"), "y": _number(action, "y")})
        field = _field(number)
    elif kind == "scroll":
        script = SCROLL_JS % tuple(json.dumps(_number(action, key)) for key in ("x", "y", "dy"))
        browse.call("eval", {**at, "expression": script})
    elif kind == "text":
        text = action.get("text")
        if not isinstance(text, str) or len(text) > TEXT_MAX:
            raise browse.Refused(f"text is at most {TEXT_MAX} characters.", "bad_request")
        if len(text) > KEYED_MAX:
            script = f"document.execCommand('insertText', false, {json.dumps(text)})"
            browse.call("eval", {**at, "expression": script})
        elif text:
            browse.call("type", {**at, "text": text, "delay": 0})
    elif kind == "key":
        if action.get("key") not in KEYS:
            raise browse.Refused(f"key is one of {', '.join(sorted(KEYS))}.", "bad_request")
        browse.call("press", {**at, "key": action["key"]})
        field = _field(number)
    elif kind == "fit":
        width, height = (
            int(min(max(_number(action, side), FIT_LEAST), FIT_MOST)) for side in ("width", "height")
        )
        shape = {"width": width, "height": height, "mobile": width < FIT_MOBILE}
        browse.call("emulate", {**at, "viewport": shape})
        # Given back while that was on its way: the bot must not be left with a phone's page.
        if not browse.held(home, number):
            _unfit(number)
    elif kind == "go":
        browse.call("navigate", {**at, "url": browse_tools.web_address(action.get("url"))})
    else:
        browse.call("navigate", {**at, "action": kind})
    return {"object": "gots.browse.input", "field": field}


def _field(tab: int) -> Optional[Dict[str, Any]]:
    try:
        found = browse.data_of(browse.call("eval", {"tab": tab, "expression": FIELD_JS}, 4.0)).get("value")
    except browse.Refused:
        # The tap went somewhere, often to a new page that has nothing to say yet.
        return None
    if not isinstance(found, dict):
        return None
    return {
        "label": str(found.get("label") or ""),
        "multiline": found.get("multiline") is True,
        "secret": found.get("secret") is True,
    }


def _unfit(tab: int) -> None:
    """The page takes its window's own size again."""
    try:
        browse.call("emulate", {"tab": tab, "viewport": "reset"}, 4.0)
    except browse.Refused as refused:
        logger.debug("gots: a tab kept the phone's size: %s", refused)


def control(path: Path, home: Path, tab: Any, who: Any) -> Dict[str, Any]:
    """Takes a tab, or gives it back and sends on every chat that was waiting for it."""
    if who not in (BOT, HUMAN):
        raise browse.Refused(f"control is {BOT} or {HUMAN}.", "bad_control")
    if who == HUMAN:
        _using(path)
        number = browse.find(home, tab)["tab"]
        browse.take(home, number)
        return {"object": "gots.browse.control", "tab": number, "control": HUMAN, "resumed": []}
    # Never refused for the tab being gone or browse being down: a hold must always come off.
    number = browse.tab_id(tab)
    title, there = "", True
    try:
        title = _named(browse.find(home, number))
    except browse.Refused as refused:
        there = refused.code != "no_tab"
    waiting = browse.give_back(home, number, gone=not there)
    if there:
        _unfit(number)
        text = f"I’m done in {title or 'your tab'}. Carry on."
    else:
        text = "That tab isn’t there any more. Carry on without it."
    resumed = resume(waiting, text)
    return {"object": "gots.browse.control", "tab": number, "control": BOT, "resumed": resumed}


def _named(tab: Dict[str, Any]) -> str:
    title = " ".join(str(tab.get("title") or "").split())[:80]
    return f"“{title}”" if title else ""


def resume(waiting: List[browse.Waiting], text: str) -> List[str]:
    """Queues each chat a turn saying what became of its tab, on the host, as the user's next message.
    A chat of another bot's, which a lent tab can have waiting, goes out as that bot's own."""
    from . import chats, events, outbox, prompt_builder, sessions
    from .host_env import profile_name
    from .store import db_path

    sent = []
    for where, chat in waiting:
        path = db_path(where)
        bot = profile_name(where)
        try:
            record = sessions.record_for(path, where, chat)
            body = outbox.turn_body(
                chat, text, chats.pin(path, chat), prompt_builder.run_instructions(record)
            )
            outbox.add(path, chat, bot, text, [], body, resumed=True)
        except Exception:
            logger.warning("gots: couldn't send %s on after a hand-off", chat, exc_info=True)
            continue
        outbox.watch(chat, bot, path)
        events.note("session", chat, path, True)
        sent.append(chat)
    return sent


def shut(home: Path, tab: Dict[str, Any], closer: Optional[str] = None) -> None:
    """Closes a tab and sends on the chats that waited for it, all but the one that closed it."""
    number = tab["tab"]
    browse.call("tabs", {"action": "close", "tab": number})
    waiting = [one for one in browse.give_back(home, number, gone=True) if one != (home, closer)]
    resume(waiting, f"{_named(tab) or 'That tab'} is closed. Carry on without it.")


def close(path: Path, home: Path, tab: Any) -> Dict[str, Any]:
    _using(path)
    found = browse.find(home, tab)
    shut(home, found)
    return {"object": "gots.browse.closed", "tab": found["tab"]}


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
    """The routes under ``prefix``: ``browse``, ``browse/frame``, ``/input``, ``/control`` and ``/close``."""

    async def answer(work: Callable[..., Dict[str, Any]], *args: Any) -> Any:
        try:
            return web.json_response(await asyncio.to_thread(work, *args), headers={"Cache-Control": "no-store"})
        except browse.Refused as refused:
            return refuse(str(refused), _STATUS.get(refused.code, 409), refused.code)
        except Exception:
            logger.warning("gots: a browse request failed", exc_info=True)
            return refuse("Couldn't do that in your Chrome.", 503)

    async def body_of(request: Any) -> Dict[str, Any]:
        try:
            body = await request.json()
        except ValueError:
            body = None
        return body if isinstance(body, dict) else {}

    async def read(request: Any) -> Any:
        denied = unauthorized(request)
        if denied is not None:
            return denied
        return await answer(state, store(), home())

    async def write(request: Any) -> Any:
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await body_of(request)
        path, where = store(), home()

        def save() -> Dict[str, Any]:
            browse.set_mode(path, body.get("mode"))
            return state(path, where)

        return await answer(save)

    async def picture(request: Any) -> Any:
        denied = unauthorized(request)
        if denied is not None:
            return denied
        query = request.query
        return await answer(frame, store(), home(), query.get("tab"), query.get("seen"), query.get("chat"))

    async def put(request: Any) -> Any:
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await body_of(request)
        return await answer(act, store(), home(), body.get("tab"), body.get("action"))

    async def hand(request: Any) -> Any:
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await body_of(request)
        return await answer(control, store(), home(), body.get("tab"), body.get("control"))

    async def shut(request: Any) -> Any:
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await body_of(request)
        return await answer(close, store(), home(), body.get("tab"))

    app.router.add_get(f"{prefix}/browse", read)
    app.router.add_post(f"{prefix}/browse", write)
    app.router.add_get(f"{prefix}/browse/frame", picture)
    app.router.add_post(f"{prefix}/browse/input", put)
    app.router.add_post(f"{prefix}/browse/control", hand)
    app.router.add_post(f"{prefix}/browse/close", shut)
