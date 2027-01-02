"""The app's side of a bot's phone: pairing, the phone drawn, taps while the user holds it, giving it back.

DroidPod answers screenshots, not a stream, so the phone is drawn by asking for one picture after
another (``GET phone/frame``), each with who is driving. A picture is smaller than the screen, so a tap
arrives in the picture's pixels with the picture's size and is sent in the screen's own pixels: a
later picture's id would make DroidPod refuse one sent in picture pixels as stale.

Every call goes through the bot's one DroidPod client (``phone.py``), the same one its tools use, so a
picture taken while the bot works never makes DroidPod tell the bot the screen is busy.

A tap, a swipe, typing or Home, Back and Recents are taken only while the user holds the phone. Giving
it back is what sends the bot on: every chat that waited for it is queued a turn on the host
(``resume``), so the work goes on with the app closed.

Apps the owner protected in DroidPod, DroidPod itself and the lock screen stay blank or refuse here,
whoever holds the phone: they are DroidPod's to keep from every client. ``phone/owner`` answers its
own Take Control page for those, which the app opens in a browser.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import threading
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from . import phone, phone_focus
from .hold import BOT, HUMAN

logger = logging.getLogger(__name__)

FRAME_WIDTH = 720
FRAME_QUALITY = 60
FRAME_TIMEOUT_S = 15.0
# Two devices drawing one phone share a picture this old rather than each asking the phone for one.
FRAME_KEEP_S = 0.25
STATUS_KEEP_S = 10.0
TEXT_MAX = 4000
NAV = frozenset({"back", "home", "recents"})
KEYS = frozenset({"enter", "backspace", "tab", "escape"})
ACTIONS = frozenset({"tap", "long_tap", "swipe", "text", "key", "nav"})

_STATUS = {
    "bad_request": 400, "bad_address": 400, "bad_control": 400, "not_droidpod": 400, "too_old": 400,
    phone.NOT_PAIRED: 404, "not_held": 409, phone.OWNER: 409, phone.UNREACHABLE: 503, phone.SIGNED_OUT: 401,
}


class _Frame:
    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.at = 0.0
        self.drawn: Dict[str, Any] = {}


_frames: Dict[str, _Frame] = {}
_frames_lock = threading.Lock()
_status: Dict[str, Any] = {}


def _frame_of(path: Path) -> _Frame:
    with _frames_lock:
        return _frames.setdefault(str(path), _Frame())


def _live(path: Path, home: Path) -> Dict[str, Any]:
    """How the phone is now, asked at most every ``STATUS_KEEP_S``: a few words, never its screen."""
    kept = _status.get(str(path))
    if kept and time.monotonic() - kept[0] < STATUS_KEEP_S:
        return kept[1]
    try:
        found = phone.call(path, home, "status", {}, phone.READ_TIMEOUT_S).data
        phone_focus.seen(path, {}, found, "")
        live = {
            "status": phone.READY,
            "screen_on": found.get("screen_on"),
            "locked": found.get("is_locked"),
            "app": found.get("foreground_package"),
            "model": found.get("model"),
            "issues": [str(one.get("code")) for one in found.get("issues") or [] if isinstance(one, dict)][:8],
        }
    except phone.Refused as refused:
        live = {"status": refused.code if refused.code in _STATUS else phone.UNREACHABLE}
    _status[str(path)] = (time.monotonic(), live)
    return live


def state(path: Path, home: Path) -> Dict[str, Any]:
    """The pairing, how the phone is, and who drives it."""
    answer = phone.state_of(path)
    if answer["status"] == phone.READY:
        answer.update(_live(path, home))
        answer.update(phone.shown(path))
    return answer


def pair(path: Path, home: Path, url: Any) -> Dict[str, Any]:
    from .host_env import profile_name

    name = profile_name(home)
    _status.pop(str(path), None)
    return phone.pair(path, home, url, f"Gots ({name})" if name and name != "default" else "Gots")


def unpair(path: Path, home: Path) -> Dict[str, Any]:
    _status.pop(str(path), None)
    resume(home, phone.give_back(path), "The phone was unpaired. Carry on without it.")
    return phone.unpair(path, home)


def frame(path: Path, home: Path, seen: Optional[str] = None) -> Dict[str, Any]:
    """The phone as it looks now. ``image`` is null where it is the picture the reader named ``seen``."""
    kept = _frame_of(path)
    with kept.lock:
        if time.monotonic() - kept.at > FRAME_KEEP_S:
            asked = {"target": "phone", "max_width": FRAME_WIDTH, "quality": FRAME_QUALITY}
            shot = phone.call(path, home, "screenshot", asked, FRAME_TIMEOUT_S)
            if shot.failed or shot.image is None:
                code = str(shot.data.get("error_code") or "no_picture")
                # Busy for a moment, or a protected app in front: the last picture stands, marked.
                if kept.drawn:
                    kept.drawn = {**kept.drawn, "blocked": code}
                else:
                    raise phone.Refused(str(shot.data.get("hint") or "The phone sent no picture."), code)
            else:
                size = shot.data
                phone_focus.seen(path, asked, size, shot.text)
                kept.drawn = {
                    "id": hashlib.sha1(shot.image.encode()).hexdigest()[:16],
                    "image": shot.image,
                    "width": int(size.get("image_width") or 0),
                    "height": int(size.get("image_height") or 0),
                    "screen_width": int(size.get("screen_width") or 0),
                    "screen_height": int(size.get("screen_height") or 0),
                    "blocked": None,
                }
            kept.at = time.monotonic()
        drawn = dict(kept.drawn)
    if seen == drawn["id"]:
        drawn["image"] = None
    return {"object": "gots.phone.frame", **phone.shown(path), **drawn, "focus": phone_focus.focus(path)}


def _number(action: Dict[str, Any], key: str) -> float:
    value = action.get(key)
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value != value or not 0 <= value <= 1e5:
        raise phone.Refused(f"{key} is a number of pixels.", "bad_request")
    return float(value)


def _point(action: Dict[str, Any], x: str, y: str) -> Dict[str, int]:
    """A point in the picture the user saw, in the screen's own pixels."""
    width, height = _number(action, "width"), _number(action, "height")
    screen_w, screen_h = _number(action, "screen_width"), _number(action, "screen_height")
    if not width or not height or not screen_w or not screen_h:
        raise phone.Refused("Say the picture's and the screen's size.", "bad_request")
    px, py = _number(action, x) * screen_w / width, _number(action, y) * screen_h / height
    return {"x": int(min(max(px, 0), screen_w - 1)), "y": int(min(max(py, 0), screen_h - 1))}


def _script(path: Path, home: Path, code: str, args: Dict[str, Any]) -> phone.Result:
    """One phone run: checked TypeScript with its names in ``args``, never the app's strings pasted in."""
    return phone.call(path, home, "run", {"target": "phone", "code": code, "args": args})


def act(path: Path, home: Path, action: Any) -> Dict[str, Any]:
    """One input from the app, while the user holds the phone."""
    kind = action.get("type") if isinstance(action, dict) else None
    if kind not in ACTIONS:
        raise phone.Refused(f"An action's type is one of {', '.join(sorted(ACTIONS))}.", "bad_request")
    if not phone.held(path):
        raise phone.Refused("Take the phone over to use it.", "not_held")
    if kind in ("tap", "long_tap"):
        point = _point(action, "x", "y")
        found = _script(path, home,
                        "return phone.click({x: args.x, y: args.y, long_click: args.long_click, return_tree: false})",
                        {**point, "long_click": kind == "long_tap"})
    elif kind == "swipe":
        start, end = _point(action, "x", "y"), _point(action, "to_x", "to_y")
        found = _script(path, home,
                        "return phone.scroll({x1: args.x1, y1: args.y1, x2: args.x2, y2: args.y2, return_tree: false})",
                        {"x1": start["x"], "y1": start["y"], "x2": end["x"], "y2": end["y"]})
    elif kind == "text":
        text = action.get("text")
        if not isinstance(text, str) or len(text) > TEXT_MAX:
            raise phone.Refused(f"text is at most {TEXT_MAX} characters.", "bad_request")
        found = _script(path, home, "return phone.type(args.text, {return_tree: false})", {"text": text})
    elif kind == "key":
        if action.get("key") not in KEYS:
            raise phone.Refused(f"key is one of {', '.join(sorted(KEYS))}.", "bad_request")
        found = _script(path, home, "return phone.key(args.key, {return_tree: false})", {"key": action["key"]})
    else:
        if action.get("action") not in NAV:
            raise phone.Refused(f"action is one of {', '.join(sorted(NAV))}.", "bad_request")
        found = _script(path, home, "return phone.globalAction(args.action, {return_tree: false})",
                        {"action": action["action"]})
    with _frame_of(path).lock:
        _frame_of(path).at = 0.0
    data = found.data
    outcome = data.get("outcome")
    if outcome is None and isinstance(data.get("result"), dict):
        outcome = data["result"].get("outcome")
    return {
        "object": "gots.phone.input",
        "outcome": outcome,
        "error": data.get("error_code") if found.failed else None,
        "hint": data.get("hint") if found.failed else None,
    }


def control(path: Path, home: Path, who: Any) -> Dict[str, Any]:
    """Takes the phone, or gives it back and sends on every chat that waited for it."""
    if who not in (BOT, HUMAN):
        raise phone.Refused(f"control is {BOT} or {HUMAN}.", "bad_control")
    if who == HUMAN:
        if not phone.paired(path):
            raise phone.Refused("This bot has no phone.", phone.NOT_PAIRED)
        phone.take(path)
        return {"object": "gots.phone.control", "control": HUMAN, "resumed": []}
    # Never refused for the phone being unreachable: a hold must always come off.
    resumed = resume(home, phone.give_back(path), "I’m done on the phone. Carry on.")
    return {"object": "gots.phone.control", "control": BOT, "resumed": resumed}


def owner(path: Path, home: Path) -> Dict[str, Any]:
    return {"object": "gots.phone.owner", "url": phone.owner_link(path, home)}


def resume(home: Path, chats: List[str], text: str) -> List[str]:
    """Queues each chat a turn saying the phone is back, on the host, as the user's next message."""
    from .browse import Waiting
    from .browse_view import resume as resume_chats

    return resume_chats([Waiting(home, chat) for chat in chats], text)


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
    """``phone``, ``phone/unpair``, ``phone/frame``, ``phone/input``, ``phone/control`` and ``phone/owner``."""

    async def answer(work: Callable[..., Dict[str, Any]], *args: Any) -> Any:
        try:
            return web.json_response(await asyncio.to_thread(work, *args), headers={"Cache-Control": "no-store"})
        except phone.Refused as refused:
            return refuse(str(refused), _STATUS.get(refused.code, 409), refused.code)
        except Exception:
            logger.warning("gots: a phone request failed", exc_info=True)
            return refuse("Couldn't do that on the phone.", 503)

    async def body_of(request: Any) -> Dict[str, Any]:
        try:
            body = await request.json()
        except ValueError:
            body = None
        return body if isinstance(body, dict) else {}

    def guarded(work: Callable[..., Any], *, body: Optional[str] = None, query: Optional[str] = None) -> Any:
        async def route(request: Any) -> Any:
            denied = unauthorized(request)
            if denied is not None:
                return denied
            args: List[Any] = [store(), home()]
            if body is not None:
                args.append((await body_of(request)).get(body))
            if query is not None:
                args.append(request.query.get(query))
            return await answer(work, *args)

        return route

    app.router.add_get(f"{prefix}/phone", guarded(state))
    app.router.add_post(f"{prefix}/phone", guarded(pair, body="url"))
    app.router.add_post(f"{prefix}/phone/unpair", guarded(unpair))
    app.router.add_get(f"{prefix}/phone/frame", guarded(frame, query="seen"))
    app.router.add_post(f"{prefix}/phone/input", guarded(act, body="action"))
    app.router.add_post(f"{prefix}/phone/control", guarded(control, body="control"))
    app.router.add_post(f"{prefix}/phone/owner", guarded(owner))
