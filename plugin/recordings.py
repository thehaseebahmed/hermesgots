"""The sound a canvas ships with: MP3 recordings in its package, and nothing else.

A Gallery canvas carries no data (ADR 0180), because data is what a reader wrote and an export can
hold it by accident. A page can't draw a voice, though, and one capped at 256 KB can't hold many. So a
package may name ``recordings``, a key of its own whose shape has room for sound and the words that
name it (ADR 0355)::

    [{"id": "fr-1", "clips": {"Bonjour !": {"audio": "<base64 MP3>", "seconds": 0.8, "marks": [0]}}}]

``audio`` is MP3 frames from its first byte to its last. A tag, which is where a file keeps a name, a
place or a picture, is refused, and so is anything else that isn't sound. ``marks`` is where each word
starts, from 0 to 1. Each group is stored as one document in the canvas's ``recordings`` collection,
so its page reads it as it reads any data.
"""

from __future__ import annotations

import base64
import binascii
import math
from typing import Any, List, Optional, Tuple

from . import canvases
from .canvases import CanvasError

COLLECTION = "recordings"
# The first plugin that keeps a package's recordings: an older one installs the canvas silent, so a
# package that has them has to require this.
SINCE = "0.182.0"
MOST_GROUPS = 1000
MOST_CLIPS = 1000
MOST_MARKS = 200
MOST_SECONDS = 600
NAME_CHARS = 300

_BITRATES = {
    1: (32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320),
    2: (8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160),
}
_RATES = {3: (44100, 48000, 32000), 2: (22050, 24000, 16000), 0: (11025, 12000, 8000)}


def _frame(raw: bytes, at: int) -> Optional[int]:
    """How long the MP3 frame starting at ``at`` is, or None where no frame starts there."""
    if at + 4 > len(raw) or raw[at] != 0xFF or raw[at + 1] & 0xE0 != 0xE0:
        return None
    version, layer = raw[at + 1] >> 3 & 3, raw[at + 1] >> 1 & 3
    bitrate, rate, padding = raw[at + 2] >> 4, raw[at + 2] >> 2 & 3, raw[at + 2] >> 1 & 1
    if version == 1 or layer != 1 or not 0 < bitrate < 15 or rate == 3:
        return None
    first = version == 3
    kbps = _BITRATES[1 if first else 2][bitrate - 1]
    return (144 if first else 72) * kbps * 1000 // _RATES[version][rate] + padding


def is_mp3(raw: bytes) -> bool:
    """Whether ``raw`` is MP3 frames from its first byte to its last, with no tag before or after."""
    at = 0
    while at < len(raw):
        length = _frame(raw, at)
        if length is None:
            return False
        at += length
    return at == len(raw) and at > 0


def _number(value: Any, least: float, most: float) -> bool:
    return (
        isinstance(value, (int, float))
        and not isinstance(value, bool)
        and math.isfinite(value)
        and least <= value <= most
    )


def _clip(where: str, clip: Any) -> None:
    if not isinstance(clip, dict) or not {"audio", "seconds"} <= set(clip) <= {"audio", "seconds", "marks"}:
        raise CanvasError(f"{where} is its audio, its seconds and, if it has them, its marks.")
    try:
        raw = base64.b64decode(clip["audio"], validate=True) if isinstance(clip["audio"], str) else b""
    except (binascii.Error, ValueError):
        raw = b""
    if not is_mp3(raw):
        raise CanvasError(f"{where} isn't an MP3 with no tags, and a recording can be nothing else.")
    if not _number(clip["seconds"], 0.01, MOST_SECONDS):
        raise CanvasError(f"{where} lasts up to {MOST_SECONDS} seconds.")
    marks = clip.get("marks", [])
    if not isinstance(marks, list) or len(marks) > MOST_MARKS or not all(_number(one, 0, 1) for one in marks):
        raise CanvasError(f"{where} has up to {MOST_MARKS} marks, each from 0 to 1.")


def read(raw: Any) -> List[Tuple[str, str, str]]:
    """A package's ``recordings`` checked whole, as the documents an install stores."""
    if raw is None:
        return []
    if not isinstance(raw, list) or len(raw) > MOST_GROUPS:
        raise CanvasError(f"A canvas's recordings are a list of up to {MOST_GROUPS} groups.")
    stored, seen = [], set()
    for group in raw:
        if not isinstance(group, dict) or set(group) != {"id", "clips"}:
            raise CanvasError("Each group of a canvas's recordings is an id and its clips.")
        name = canvases._name(group["id"], "id")
        if name in seen:
            raise CanvasError(f"Two groups of recordings are both {name}.")
        seen.add(name)
        clips = group["clips"]
        if not isinstance(clips, dict) or not 0 < len(clips) <= MOST_CLIPS:
            raise CanvasError(f"The recordings {name} hold 1 to {MOST_CLIPS} clips.")
        for words, clip in clips.items():
            if not 0 < len(words) <= NAME_CHARS or any(ord(one) < 32 or ord(one) == 127 for one in words):
                raise CanvasError(f"A clip in the recordings {name} is named in 1 to {NAME_CHARS} characters.")
            _clip(f"A clip in the recordings {name}", clip)
        stored.append((COLLECTION, name, canvases._json({"clips": clips})))
    return stored
