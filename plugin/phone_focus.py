"""Where on the phone's screen the bot is at work: the point of its last tap, swipe, pinch or typing,
which the app's live view keeps in sight. Worked out from the call itself — its coordinates, or the
node it names in the last screen DroidPod sent (a tree's lines end in ``[l,t,r,b]``) — so it costs
the phone nothing. Kept in memory: a restart only forgets the last point."""

from __future__ import annotations

import re
import threading
import time
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

# ``[node_id] Class "text" #res_id flags [l,t,r,b]``, DroidPod's tree line.
_LINE = re.compile(r"^\s*\[(\d+)\]\s+(.*?)\s*\[(-?\d+),\s*(-?\d+),\s*(-?\d+),\s*(-?\d+)\]\s*$")
_SHOTS_KEPT = 8

Box = Tuple[int, int, int, int]
_lock = threading.Lock()
_trees: Dict[str, Dict[int, Tuple[Box, str]]] = {}
_shots: Dict[str, Dict[str, Tuple[float, float]]] = {}
_screens: Dict[str, Tuple[int, int]] = {}
_points: Dict[str, Dict[str, float]] = {}


def _number(value: Any) -> Optional[float]:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value != value:
        return None
    return float(value)


def seen(path: Path, args: Dict[str, Any], data: Dict[str, Any], text: str) -> None:
    """Keeps what the answer to a call with ``args`` says about the screen: its tree, its size, a
    screenshot's scale."""
    tree: Dict[int, Tuple[Box, str]] = {}
    for line in text.splitlines():
        found = _LINE.match(line)
        if found:
            box = tuple(int(found.group(i)) for i in range(3, 7))
            tree[int(found.group(1))] = (box, found.group(2))  # type: ignore[assignment]
    key = str(path)
    with _lock:
        if tree:
            _trees[key] = tree
        width, height = _number(data.get("screen_width")), _number(data.get("screen_height"))
        if width and height:
            _screens[key] = (int(width), int(height))
        shot = data.get("screenshot_id")
        image_w, image_h = _number(data.get("image_width")), _number(data.get("image_height"))
        # A cropped or zoomed capture maps its pixels some other way, so it isn't kept. Its answer
        # doesn't say it is one: only the call does.
        part = args.get("crop") or args.get("zoom")
        if isinstance(shot, str) and image_w and image_h and width and height and not part:
            shots = _shots.setdefault(key, {})
            shots[shot] = (width / image_w, height / image_h)
            for old in list(shots)[:-_SHOTS_KEPT]:
                shots.pop(old, None)


def _centre(box: Box) -> Tuple[float, float]:
    return (box[0] + box[2]) / 2, (box[1] + box[3]) / 2


def _node(key: str, node: Any) -> Optional[Tuple[float, float]]:
    if isinstance(node, bool) or not isinstance(node, int):
        return None
    found = _trees.get(key, {}).get(node)
    return _centre(found[0]) if found else None


def _selected(key: str, args: Dict[str, Any], *names: str) -> Optional[Tuple[float, float]]:
    """The first node of the last tree whose line has the text, description, hint or #res_id asked for."""
    wanted = []
    for name in names:
        value = args.get(name)
        if isinstance(value, dict):
            wanted += [value.get(k) for k in ("text", "desc", "hint")]
            res = value.get("res_id")
            wanted.append(f"#{res.lstrip('#')}" if isinstance(res, str) else None)
        elif isinstance(value, str):
            wanted.append(f"#{value.lstrip('#')}" if name == "res_id" else value)
    needles = [w for w in wanted if isinstance(w, str) and w.strip()]
    if not needles:
        return None
    for box, line in _trees.get(key, {}).values():
        if any(needle in line for needle in needles):
            return _centre(box)
    return None


def _at(key: str, args: Dict[str, Any], x: str, y: str) -> Optional[Tuple[float, float]]:
    px, py = _number(args.get(x)), _number(args.get(y))
    if px is None or py is None:
        return None
    if args.get("coord_space") == "screenshot":
        scale = _shots.get(key, {}).get(str(args.get("screenshot_id")))
        if not scale:
            return None
        return px * scale[0], py * scale[1]
    return px, py


def _point(key: str, name: str, args: Dict[str, Any]) -> Optional[Tuple[float, float]]:
    if name == "phone_click":
        return (_at(key, args, "x", "y") or _node(key, args.get("node_id"))
                or _selected(key, args, "target", "text", "desc", "hint", "res_id"))
    if name == "phone_type":
        return _node(key, args.get("node_id")) or _selected(key, args, "target")
    if name == "phone_scroll":
        return _at(key, args, "x1", "y1") or _node(key, args.get("node_id"))
    if name == "phone_drag":
        return (_at(key, args, "x2", "y2") or _node(key, args.get("to_node_id"))
                or _selected(key, args, "to"))
    if name == "phone_pinch":
        return _at(key, args, "center_x", "center_y") or _node(key, args.get("node_id"))
    return None


def aim(path: Path, name: str, args: Dict[str, Any]) -> None:
    """Notes where a call is about to touch, before it runs, so the view is there while it does."""
    key = str(path)
    with _lock:
        point = _point(key, name, args)
        screen = _screens.get(key)
        if point and screen:
            x, y = point[0] / screen[0], point[1] / screen[1]
            if 0 <= x <= 1 and 0 <= y <= 1:
                _points[key] = {"x": round(x, 4), "y": round(y, 4), "at": time.time()}


def focus(path: Path) -> Optional[Dict[str, float]]:
    """The last point, as fractions of the screen's width and height, with when it was touched."""
    with _lock:
        point = _points.get(str(path))
        return dict(point) if point else None


def forget(path: Path) -> None:
    with _lock:
        for kept in (_trees, _shots, _screens, _points):
            kept.pop(str(path), None)
