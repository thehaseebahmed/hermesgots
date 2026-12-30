"""The files a bot is made of, as the app edits them: its soul, and what it remembers.

Three files, by id, and nothing else — an address the app can name is an address this route can be
made to write, so the list is fixed here rather than taken from the request. They are Hermes's own:

- ``SOUL.md`` at the profile's home, which Hermes reads into every session's prompt.
- ``memories/USER.md`` and ``memories/MEMORY.md``, which it reads beside it.

A file that isn't there reads as empty and is written into being, with its folder made first: a bot
whose soul nobody wrote yet is a bot with an empty soul, not a refusal. A file that is there but
cannot be read is a refusal, not an empty soul — answering it as empty would have the app offer a
blank card over words nobody could see, and the next save write over them.

Writes go to a sibling and are moved over the file, so a write cut short leaves the last whole one
standing.

Nothing here writes a path derived from the request: the ids are the table, and the home is the
profile the request is for. A link that leads out of that home is refused, read or written, though a
link that lands inside it is read through, since that is how Hermes is pointed at a shared soul.
"""

from __future__ import annotations

import os
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Tuple

# The one name the app knows a file by, and where it stands under the profile's home. The order is the
# order the profile draws them in: what the bot is, who it is for, and what it has learned.
FILES: Tuple[Tuple[str, str], ...] = (
    ("soul", "SOUL.md"),
    ("user", "memories/USER.md"),
    ("memory", "memories/MEMORY.md"),
)

# What one file may hold. A soul is prose, not a document store; a write past this is refused rather
# than kept, since the app has no way to page one and the host's prompt has no room for it anyway.
MAX_BYTES = 256 * 1024


class Refused(Exception):
    """A request the app should be told no to, in words it can show."""


def path_of(home: Path, file_id: Any) -> Path:
    """Where a file the app named stands, or a refusal where it named none of ours."""
    for known, relative in FILES:
        if known == file_id:
            return Path(home) / relative
    raise Refused("That is not one of the bot's files.")


def _modified(path: Path) -> int | None:
    try:
        return int(path.stat().st_mtime * 1000)
    except OSError:
        return None


def _inside(home: Path, path: Path) -> None:
    """Refuses a file whose link leads out of the profile's own home — the one place this route is."""
    try:
        path.resolve().relative_to(Path(home).resolve())
    except ValueError as why:
        raise Refused("That file leads outside the bot's own folder.") from why


def _one(home: Path, file_id: str, relative: str) -> Dict[str, Any]:
    path = Path(home) / relative
    _inside(home, path)
    try:
        text = path.read_text(encoding="utf-8")
    except FileNotFoundError:
        text = ""
    except OSError as why:
        raise Refused(f"That file could not be read: {why.strerror or why}.") from why
    except UnicodeDecodeError as why:
        raise Refused("That file is not written as text.") from why
    return {
        "id": file_id,
        "path": relative,
        "text": text,
        "modified": _modified(path),
    }


def read(home: Path) -> List[Dict[str, Any]]:
    """Every file the profile holds, as the app draws them: its id, where it stands, its words, and
    when it last changed — nothing where it has never been written."""
    return [_one(home, file_id, relative) for file_id, relative in FILES]


def remove(home: Path, file_id: Any) -> List[Dict[str, Any]]:
    """Removes one file the bot wrote, answering with the three as they now stand.

    A file nobody wrote is already gone, so removing it is the answer it would give: the profile that
    follows reads it as empty rather than holding a card for a file the host says it hasn't got.
    """
    path = path_of(home, file_id)
    _inside(home, path)
    try:
        path.unlink()
    except FileNotFoundError:
        pass
    except OSError as why:
        raise Refused(f"That file could not be removed: {why.strerror or why}.") from why
    return read(home)


def write(home: Path, file_id: Any, text: Any) -> Dict[str, Any]:
    """Writes one file whole, answering with the file as it now stands."""
    path = path_of(home, file_id)
    if not isinstance(text, str):
        raise Refused("A file is written as text.")
    try:
        encoded = text.encode("utf-8")
    except UnicodeEncodeError as why:
        raise Refused("A file is written as text.") from why
    if len(encoded) > MAX_BYTES:
        raise Refused(f"That file is larger than {MAX_BYTES // 1024} KB.")
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        # The folder is made before the link is followed, so a `memories/` that leads out of the home
        # is refused after it exists rather than written through.
        _inside(home, path)
        # The write lands beside the file and is moved over it, so a half-written soul is never the
        # one Hermes reads into the next session. The sibling's name is minted per write rather than
        # fixed: two saves of one file at once would otherwise share it, and one would truncate the
        # other's half-written copy.
        handle, sibling = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".gots")
        try:
            with os.fdopen(handle, "wb") as written:
                written.write(encoded)
                written.flush()
                os.fsync(written.fileno())
            os.replace(sibling, path)
        except OSError:
            Path(sibling).unlink(missing_ok=True)
            raise
    except OSError as why:
        raise Refused(f"That file could not be written: {why.strerror or why}.") from why
    return _one(home, file_id, path.relative_to(home).as_posix())
