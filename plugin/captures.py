"""Pictures a bot's tools took, each kept on the host as a file the bot can look at."""

from __future__ import annotations

import base64
import time
import uuid
from pathlib import Path
from typing import Optional

KEEP_S = 7 * 24 * 3600


def keep(home: Path, kind: str, raw: str) -> Optional[str]:
    """Writes a base64 JPEG under the profile's ``kind`` folder and answers its path, or None where it
    isn't one. Pictures older than ``KEEP_S`` are swept as a new one is written."""
    try:
        blob = base64.b64decode(raw, validate=True)
    except ValueError:
        return None
    if not blob.startswith(b"\xff\xd8"):
        return None
    folder = home / "plugin-data" / "gots" / kind
    folder.mkdir(parents=True, exist_ok=True)
    cutoff = time.time() - KEEP_S
    for old in folder.glob("*.jpg"):
        try:
            if old.stat().st_mtime < cutoff:
                old.unlink()
        except OSError:
            continue
    where = folder / f"{int(time.time() * 1000)}-{uuid.uuid4().hex[:8]}.jpg"
    where.write_bytes(blob)
    return str(where)
