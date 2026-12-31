"""Where on the phone's screen the bot is at work: the point of its last tap, swipe, pinch or typing,
which the app's live view keeps in sight. Worked out from the call itself — Gots's own points, or the
literal ``phone.*`` call in a run script against the last screen DroidPod sent — so it costs the phone
nothing. Kept in memory: a restart only forgets the last point.
"""

from __future__ import annotations

import json
import re
import threading
import time
from pathlib import Path
from typing import Any, Dict, Iterator, Optional, Tuple

# ``[node_id] Class "text" #res_id flags [l,t,r,b]``, DroidPod's compact tree line.
_LINE = re.compile(r"^\s*\[(\d+)\]\s+(.*?)\s*\[(-?\d+),\s*(-?\d+),\s*(-?\d+),\s*(-?\d+)\]\s*$")
_CALL = re.compile(r"phone\.(click|type|scroll|drag|pinch|openApp|globalAction)\s*\(\s*(.{0,300}?)(?:\n|;|$)", re.S)
_BOUND = re.compile(r"args\.([A-Za-z_$][\w$]*)")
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


def _parse_lines(text: str) -> Dict[int, Tuple[Box, str]]:
    tree: Dict[int, Tuple[Box, str]] = {}
    for line in text.splitlines():
        found = _LINE.match(line)
        if found:
            box = tuple(int(found.group(i)) for i in range(3, 7))
            tree[int(found.group(1))] = (box, found.group(2))  # type: ignore[assignment]
    return tree


def _parse_nodes(nodes: Any) -> Dict[int, Tuple[Box, str]]:
    tree: Dict[int, Tuple[Box, str]] = {}
    if not isinstance(nodes, list):
        return tree
    for node in nodes:
        if not isinstance(node, dict):
            continue
        node_id, bounds = node.get("node_id"), node.get("bounds")
        if isinstance(node_id, bool) or not isinstance(node_id, int):
            continue
        if not isinstance(bounds, (list, tuple)) or len(bounds) != 4:
            continue
        numbers = [_number(one) for one in bounds]
        if any(one is None for one in numbers):
            continue
        label = " ".join(str(node.get(key) or "") for key in ("class", "text", "desc", "hint", "res_id"))
        tree[node_id] = (tuple(int(one) for one in numbers), label)  # type: ignore[arg-type]
    return tree


def _screen_objects(value: Any) -> Iterator[Dict[str, Any]]:
    if not isinstance(value, dict):
        return
    if isinstance(value.get("tree"), str) or isinstance(value.get("nodes"), list):
        yield value
    screen = value.get("screen")
    if isinstance(screen, dict):
        yield from _screen_objects(screen)
    result = value.get("result")
    if isinstance(result, dict):
        yield from _screen_objects(result)


def seen(path: Path, args: Dict[str, Any], data: Dict[str, Any], text: str) -> None:
    """Keeps what the answer to a call with ``args`` says about the screen: its tree, its size, a
    screenshot's scale."""
    key = str(path)
    tree = _parse_lines(text)
    for one in _screen_objects(data):
        if isinstance(one.get("tree"), str):
            tree.update(_parse_lines(one["tree"]))
        if isinstance(one.get("nodes"), list):
            tree.update(_parse_nodes(one["nodes"]))
    summary = data.get("screen_summary")
    if isinstance(summary, str):
        tree.update(_parse_lines(summary))
    with _lock:
        if tree:
            _trees[key] = tree
        width, height = _number(data.get("screen_width")), _number(data.get("screen_height"))
        if width and height:
            _screens[key] = (int(width), int(height))
        size = data.get("screen_size")
        if isinstance(size, dict):
            size_w, size_h = _number(size.get("width")), _number(size.get("height"))
        elif isinstance(size, (list, tuple)) and len(size) == 2:
            size_w, size_h = _number(size[0]), _number(size[1])
        else:
            size_w = size_h = None
        if size_w and size_h:
            _screens[key] = (int(size_w), int(size_h))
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


def _selected(key: str, wanted: Dict[str, Any]) -> Optional[Tuple[float, float]]:
    """The first node of the last tree whose line has the text, description, hint or #res_id asked for."""
    needles = [value for value in (wanted.get("text"), wanted.get("desc"), wanted.get("hint")) if isinstance(value, str) and value.strip()]
    res = wanted.get("res_id")
    if isinstance(res, str) and res.strip():
        needles.append(res if res.startswith("#") else f"#{res}")
    if not needles:
        return None
    for box, line in _trees.get(key, {}).values():
        if any(needle in line for needle in needles):
            return _centre(box)
    return None


def _resolve(raw: str, bound: Dict[str, Any]) -> str:
    def swap(match: "re.Match[str]") -> str:
        name = match.group(1)
        if name not in bound:
            return match.group(0)
        try:
            return json.dumps(bound[name])
        except (TypeError, ValueError):
            return match.group(0)

    return _BOUND.sub(swap, raw)


def _coords(key: str, raw: str, x_name: str, y_name: str) -> Optional[Tuple[float, float]]:
    mx = re.search(rf"(?<![A-Za-z_]){x_name}\s*:\s*(-?\d+(?:\.\d+)?)", raw)
    my = re.search(rf"(?<![A-Za-z_]){y_name}\s*:\s*(-?\d+(?:\.\d+)?)", raw)
    if not mx or not my:
        return None
    x, y = float(mx.group(1)), float(my.group(1))
    if re.search(r"coord_space\s*:\s*['\"]screenshot['\"]", raw):
        shot = re.search(r"screenshot_id\s*:\s*['\"]([^'\"]+)['\"]", raw)
        scale = _shots.get(key, {}).get(shot.group(1)) if shot else None
        if not scale:
            return None
        return x * scale[0], y * scale[1]
    return x, y


def _selector(raw: str) -> Dict[str, Any]:
    found: Dict[str, Any] = {}
    for name in ("text", "desc", "hint", "res_id"):
        match = re.search(rf"\b{name}\s*:\s*['\"]([^'\"]*)['\"]", raw)
        if match:
            found[name] = match.group(1)
    return found


def _call_point(key: str, method: str, raw: str) -> Optional[Tuple[float, float]]:
    if method == "click":
        got = _coords(key, raw, "x", "y")
    elif method == "scroll":
        got = _coords(key, raw, "x1", "y1")
    elif method == "drag":
        got = _coords(key, raw, "x2", "y2") or _coords(key, raw, "x", "y")
    elif method == "pinch":
        got = _coords(key, raw, "center_x", "center_y")
    else:
        got = None
    if got:
        return got
    node = re.search(r"\bnode_id\s*:\s*(\d+)", raw)
    if node:
        return _node(key, int(node.group(1)))
    if method == "type":
        target = re.search(r"\btarget\s*:\s*\{([^}]*)\}", raw)
        wanted = _selector(target.group(1)) if target else {}
    else:
        wanted = _selector(raw)
        first = re.match(r"""\s*(["'])(.*?)\1""", raw)
        if first and not wanted and method in ("click", "openApp"):
            wanted = {"text": first.group(2)}
    return _selected(key, wanted) if wanted else None


def _code_point(key: str, args: Dict[str, Any]) -> Optional[Tuple[float, float]]:
    code = args.get("code")
    if not isinstance(code, str):
        return None
    bound = args.get("args") if isinstance(args.get("args"), dict) else {}
    for match in _CALL.finditer(code):
        got = _call_point(key, match.group(1), _resolve(match.group(2), bound))
        if got:
            return got
    return None


def aim(path: Path, name: str, args: Dict[str, Any]) -> None:
    """Notes where a call is about to touch, before it runs, so the view is there while it does."""
    if name != "phone_run":
        return
    key = str(path)
    with _lock:
        point = _code_point(key, args)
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
