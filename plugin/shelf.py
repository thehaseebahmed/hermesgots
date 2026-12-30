"""The shelf (``shelf/...``): links, files and notes saved for a host's bots to read and answer from.

One shelf per host, shared by its bots: it lives in the root profile's store (``root_home``), and an
item names the bot that saved it. An item goes reading → ready, or failed with a reason:

- **Save.** The user saves from the app (a shared link, a pasted note, an uploaded file) and a bot
  saves with ``shelf_save``. Saving answers at once; the reading runs on a thread of its own under
  the saving profile, so it carries on with the app closed.
- **Read.** A link is fetched by the host (public addresses only: a name that resolves to a private,
  loopback or link-local address is refused, at every redirect). HTML loses its markup and keeps its
  headings; a PDF is read only when the host has ``pypdf``; a text file is read as it is. A video or
  podcast on a media host is read from its captions when a JS runtime (node or deno) lets
  ``yt-dlp`` run — the host's own copy, or one Hermes installs into its isolated tool environment on
  the first save that needs it — and from its page words only otherwise, with the item saying so.
- **Write.** The text is cut into parts at its headings, or every ~1200 words where it has none. One
  call to the saving profile's own model (``ctx.llm``) names the item and writes its take, summary,
  key points, tags and a title for each part, from the text alone. Minutes are words / 230.
- **Find.** Every part is indexed for full-text search (FTS5 where the host's sqlite has it, LIKE
  otherwise), with the item's own title, why, take, summary and tags as part -1. There are no
  embeddings: a search matches words, not meanings.
- **Use.** ``shelf_search``, ``shelf_read`` and ``shelf_update`` let a bot find, read and annotate
  items; a read records the chat it came from, which the item lists as "Used in".
- **Ask.** A question asked of the whole shelf is answered from the best-matching parts of up to
  eight items by the asking profile's model, citing the items it used; a cited item the search didn't
  give it is dropped.

Every Hermes internal here is read with ``getattr``: one that moves only means a step fails with a
reason.
"""

from __future__ import annotations

import contextlib
import html
import http.client
import ipaddress
import json
import logging
import math
import re
import socket
import sqlite3
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

from . import captions, model_timeout, process, tools_common
from .link import profile_name, root_home
from .store import connect, db_path

logger = logging.getLogger(__name__)

ctx: Any = None
_context = process.Kept()
adapter: Any = None

KINDS = ("read", "watch", "listen", "notes")
SAVERS = ("you", "bot")
HOWS = ("share", "app", "upload", "chat", "routine")
STATES = ("reading", "ready", "failed", "link")
STEPS = ("fetching", "reading", "summarising")

MAX_URL = 2000
MAX_TITLE = 200
MAX_WHY = 500
MAX_SUMMARY = 1500
MAX_POINT = 300
MAX_POINTS = 6
MAX_TAGS = 8
MAX_TAG = 40
MAX_TEXT = 400_000
MAX_UPLOAD = 10 * 1024 * 1024
MAX_PARTS = 60
PART_WORDS = 1200
MIN_PART_WORDS = 80
WORDS_PER_MINUTE = 230
MODEL_CHARS = 24_000
FETCH_TIMEOUT_S = 20
FETCH_MAX_BYTES = 8 * 1024 * 1024
SEARCH_LIMIT = 10
ASK_ITEMS = 8
ASK_CHARS_PER_ITEM = 3000
MAX_QUESTION = 1000
MAX_ANSWER = 4000
READ_CHARS = 20_000
READ_ALL_CHARS = 60_000

VIDEO_HOSTS = ("youtube.com", "youtu.be", "vimeo.com", "loom.com", "twitch.tv", "tiktok.com")
AUDIO_HOSTS = ("spotify.com", "podcasts.apple.com", "overcast.fm", "pocketcasts.com", "soundcloud.com")
AUDIO_EXT = (".mp3", ".m4a", ".wav", ".ogg", ".opus", ".flac")
VIDEO_EXT = (".mp4", ".mov", ".webm", ".mkv")
PAGE_ONLY_NOTE = "Read from the page only. Gots can't hear videos or podcasts yet."


class ShelfError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


def register(plugin_ctx: Any) -> None:
    """Keeps Hermes's plugin context for model calls, and registers the four tools."""
    global ctx
    # The first profile's context serves every profile (process.Kept, ADR 0341).
    if _context.offer(plugin_ctx):
        ctx = plugin_ctx
    register_tool = getattr(plugin_ctx, "register_tool", None)
    if not callable(register_tool):
        return
    for name, schema, handler, emoji in _TOOLS:
        try:
            register_tool(name=name, toolset="gots", schema=schema, handler=handler, emoji=emoji)
        except Exception:
            logger.warning("gots: couldn't register the %s tool", name, exc_info=True)


def wire(api_adapter: Any) -> None:
    global adapter
    adapter = api_adapter
    for name, schema, _handler, _emoji in _TOOLS:
        tools_common.wire_tool(api_adapter, name, schema, name)


def _scope(profile: Optional[str]):
    enter = getattr(adapter, "_profile_scope", None)
    if not callable(enter):
        return contextlib.nullcontext()
    try:
        return enter(profile)
    except Exception:
        logger.debug("gots: couldn't enter profile %s", profile, exc_info=True)
        return contextlib.nullcontext()


def shelf_path(home: Path) -> Path:
    """The host's one shelf: the root profile's store, whichever profile asks."""
    return db_path(root_home(home))


def bot_of(home: Path) -> str:
    return profile_name(home)


def _open(path: Path) -> sqlite3.Connection:
    conn = connect(path)
    conn.row_factory = sqlite3.Row
    return conn


def _now() -> int:
    return int(time.time() * 1000)


def no_model() -> Optional[str]:
    """Why this host can't read an item into a summary, else None."""
    if getattr(ctx, "llm", None) is None:
        return "This Hermes can't make the model calls the shelf needs. Update Hermes."
    return None


def reads_pdf() -> bool:
    try:
        import pypdf  # noqa: F401
    except Exception:
        return False
    return True


def has_index(conn: sqlite3.Connection) -> bool:
    return conn.execute("SELECT 1 FROM sqlite_master WHERE name = 'shelf_fts'").fetchone() is not None


# ---------------------------------------------------------------------------------------------- values


def _line(value: Any, limit: int) -> str:
    return " ".join(str(value or "").split())[:limit]


def _tags(value: Any) -> List[str]:
    if isinstance(value, str):
        value = value.split(",")
    if not isinstance(value, (list, tuple)):
        return []
    tags: List[str] = []
    for tag in value:
        clean = _line(tag, MAX_TAG).lower().lstrip("#")
        if clean and clean not in tags:
            tags.append(clean)
    return tags[:MAX_TAGS]


def _points(value: Any) -> List[str]:
    if not isinstance(value, (list, tuple)):
        return []
    points: List[str] = []
    for point in value:
        clean = _line(point, MAX_POINT)
        if clean:
            points.append(clean)
    return points[:MAX_POINTS]


def clean_url(value: Any) -> str:
    url = str(value or "").strip()
    if len(url) > MAX_URL:
        raise ShelfError("That link is too long.")
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ShelfError("A link must be an http(s) address.")
    return url


def _host(url: str) -> str:
    host = (urllib.parse.urlsplit(url).hostname or "").lower()
    return host[4:] if host.startswith("www.") else host


def _media_host(url: str) -> bool:
    """A link on a video or audio site whose captions yt-dlp is asked to read."""
    host = _host(url)
    return any(host == one or host.endswith("." + one) for one in VIDEO_HOSTS + AUDIO_HOSTS)


def kind_of(url: Optional[str], file_name: Optional[str] = None, content_type: str = "") -> str:
    """What the item is for: watching, listening, reading, or the user's own notes."""
    name = (file_name or urllib.parse.urlsplit(url or "").path or "").lower()
    host = _host(url) if url else ""
    if any(host == h or host.endswith("." + h) for h in VIDEO_HOSTS) or name.endswith(VIDEO_EXT):
        return "watch"
    if any(host == h or host.endswith("." + h) for h in AUDIO_HOSTS) or name.endswith(AUDIO_EXT):
        return "listen"
    if content_type.startswith("video/"):
        return "watch"
    if content_type.startswith("audio/"):
        return "listen"
    if url or name.endswith(".pdf") or "pdf" in content_type or "html" in content_type:
        return "read"
    return "notes"


def source_of(url: Optional[str]) -> str:
    return _host(url) if url else ""


# ---------------------------------------------------------------------------------------------- store


def _view(conn: sqlite3.Connection, row: sqlite3.Row, full: bool = False) -> Dict[str, Any]:
    parts = conn.execute(
        "SELECT part, title, words FROM shelf_parts WHERE item_id = ? AND part >= 0 ORDER BY part",
        (row["id"],),
    ).fetchall()
    item: Dict[str, Any] = {
        "id": row["id"],
        "bot": row["bot"],
        "saved_by": row["saved_by"],
        "how": row["how"],
        "kind": row["kind"],
        "url": row["url"],
        "file_name": row["file_name"],
        "source": source_of(row["url"]) or (row["file_name"] or ""),
        "title": row["title"],
        "why": row["why"],
        "take": row["take"],
        "summary": row["summary"],
        "points": json.loads(row["points"] or "[]"),
        "tags": json.loads(row["tags"] or "[]"),
        "note": row["note"],
        "minutes": _minutes(row["words"]) if row["words"] else None,
        "state": row["state"],
        "step": row["step"],
        "error": row["error"],
        "done": bool(row["done"]),
        "later_until": row["later_until"],
        "unread": row["state"] == "ready" and row["read_at"] is None,
        "read_at": row["read_at"],
        "session_id": row["session_id"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
        "parts": len(parts),
    }
    if full:
        item["parts"] = [
            {"n": part["part"], "title": part["title"], "minutes": _minutes(part["words"])} for part in parts
        ]
        item["used"] = [
            {"session_id": use["session_id"], "bot": use["bot"], "at": use["at"]}
            for use in conn.execute(
                "SELECT session_id, bot, at FROM shelf_uses WHERE item_id = ? ORDER BY at DESC LIMIT 20",
                (row["id"],),
            )
        ]
    return item


def _minutes(words: int) -> int:
    return max(1, math.ceil((words or 0) / WORDS_PER_MINUTE))


def items(path: Path) -> List[Dict[str, Any]]:
    conn = _open(path)
    try:
        rows = conn.execute("SELECT * FROM shelf_items ORDER BY created_at DESC").fetchall()
        return [_view(conn, row) for row in rows]
    finally:
        conn.close()


def item(path: Path, item_id: str) -> Optional[Dict[str, Any]]:
    conn = _open(path)
    try:
        row = conn.execute("SELECT * FROM shelf_items WHERE id = ?", (item_id,)).fetchone()
        return _view(conn, row, full=True) if row else None
    finally:
        conn.close()


def _need(path: Path, item_id: str) -> Dict[str, Any]:
    found = item(path, str(item_id or ""))
    if found is None:
        raise ShelfError("No such item on the shelf.", 404)
    return found


def _row(path: Path, item_id: str) -> sqlite3.Row:
    conn = _open(path)
    try:
        row = conn.execute("SELECT * FROM shelf_items WHERE id = ?", (item_id,)).fetchone()
    finally:
        conn.close()
    if row is None:
        raise ShelfError("No such item on the shelf.", 404)
    return row


def _update(path: Path, item_id: str, **fields: Any) -> None:
    fields["updated_at"] = _now()
    names = ", ".join(f"{name} = ?" for name in fields)
    conn = _open(path)
    try:
        conn.execute(f"UPDATE shelf_items SET {names} WHERE id = ?", (*fields.values(), item_id))
    finally:
        conn.close()


def save(
    path: Path,
    bot: str,
    scope: Optional[str],
    saved_by: str,
    how: str,
    url: Any = None,
    text: Any = None,
    title: Any = None,
    why: Any = None,
    session_id: Optional[str] = None,
) -> Dict[str, Any]:
    """A new item from a link or from text, in ``reading``; ``spawn`` reads it."""
    if saved_by not in SAVERS:
        raise ShelfError("saved_by must be you or bot.")
    if how not in HOWS:
        raise ShelfError(f"how must be one of {', '.join(HOWS)}.")
    link = clean_url(url) if url else None
    body = str(text or "").strip()
    if not link and not body:
        raise ShelfError("Save a link or some text.")
    if len(body) > MAX_TEXT:
        raise ShelfError("That text is too long to save.", 413)
    if link:
        conn = _open(path)
        try:
            same = conn.execute("SELECT id FROM shelf_items WHERE url = ?", (link,)).fetchone()
        finally:
            conn.close()
        if same is not None and not body:
            found = _need(path, same["id"])
            found["already"] = True
            if why:
                set_fields(path, found["id"], why=why)
                found = _need(path, found["id"])
                found["already"] = True
            return found
    item_id = f"sh_{uuid.uuid4().hex[:16]}"
    now = _now()
    conn = _open(path)
    try:
        conn.execute(
            """INSERT INTO shelf_items (id, bot, scope, saved_by, how, kind, url, title, why, state,
               step, session_id, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'reading', ?, ?, ?, ?)""",
            (
                item_id,
                bot,
                scope,
                saved_by,
                how,
                kind_of(link) if link else "notes",
                link,
                _line(title, MAX_TITLE),
                _line(why, MAX_WHY),
                "fetching" if link and not body else "reading",
                session_id,
                now,
                now,
            ),
        )
        if body:
            _put_parts(conn, item_id, [("", body)])
    finally:
        conn.close()
    return _need(path, item_id)


def save_file(
    path: Path,
    bot: str,
    scope: Optional[str],
    saved_by: str,
    how: str,
    name: Any,
    data: bytes,
    content_type: str,
    why: Any = None,
    session_id: Optional[str] = None,
) -> Dict[str, Any]:
    """A new item from a file's bytes: the file is kept beside the store and read like a page."""
    file_name = Path(_line(name, 200) or "file").name
    if not data:
        raise ShelfError("The file is empty.")
    if len(data) > MAX_UPLOAD:
        raise ShelfError("The file is larger than 10 MB.", 413)
    kind = kind_of(None, file_name, (content_type or "").lower())
    item_id = f"sh_{uuid.uuid4().hex[:16]}"
    folder = files_dir(path, item_id)
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "file").write_bytes(data)
    (folder / "type").write_text(content_type or "", encoding="utf-8")
    now = _now()
    conn = _open(path)
    try:
        conn.execute(
            """INSERT INTO shelf_items (id, bot, scope, saved_by, how, kind, file_name, title, why,
               state, step, session_id, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'reading', 'reading', ?, ?, ?)""",
            (
                item_id,
                bot,
                scope,
                saved_by,
                how,
                kind,
                file_name,
                _line(Path(file_name).stem.replace("-", " ").replace("_", " "), MAX_TITLE),
                _line(why, MAX_WHY),
                session_id,
                now,
                now,
            ),
        )
    finally:
        conn.close()
    return _need(path, item_id)


_ITEM_ID = re.compile(r"sh_[0-9a-f]{16}")


def files_dir(path: Path, item_id: str) -> Path:
    """An item's own folder. Only an id this module made names one, so a route's id can't reach
    outside the shelf."""
    if not _ITEM_ID.fullmatch(item_id or ""):
        raise ShelfError("No such item.", 404)
    return path.parent / "shelf" / item_id


def signed_path(item_id: str) -> str:
    """What a signed address for an item's file covers: a name no media path can be, so a token
    for one never opens the other."""
    return f"shelf:{item_id}"


def kept_file(path: Path, item_id: str) -> Optional[Tuple[Path, str, str]]:
    """The uploaded file, its content type and its name, for opening it."""
    row = _row(path, item_id)
    file = files_dir(path, item_id) / "file"
    if not row["file_name"] or not file.is_file():
        return None
    kind = files_dir(path, item_id) / "type"
    content_type = kind.read_text(encoding="utf-8") if kind.is_file() else "application/octet-stream"
    return file, content_type or "application/octet-stream", row["file_name"]


def set_fields(path: Path, item_id: str, **changes: Any) -> Dict[str, Any]:
    """The user's or a bot's edits: why, tags, summary, title, done, later, opened."""
    _row(path, item_id)
    fields: Dict[str, Any] = {}
    if "why" in changes and changes["why"] is not None:
        fields["why"] = _line(changes["why"], MAX_WHY)
    if "title" in changes and changes["title"] is not None:
        title = _line(changes["title"], MAX_TITLE)
        if not title:
            raise ShelfError("A title can't be empty.")
        fields["title"] = title
    if "summary" in changes and changes["summary"] is not None:
        fields["summary"] = " ".join(str(changes["summary"]).split())[:MAX_SUMMARY]
    if "tags" in changes and changes["tags"] is not None:
        if not isinstance(changes["tags"], (str, list)):
            raise ShelfError("tags must be a list of words.", 400)
        fields["tags"] = json.dumps(_tags(changes["tags"]))
    if "done" in changes and changes["done"] is not None:
        if not isinstance(changes["done"], bool):
            raise ShelfError("done must be true or false.")
        fields["done"] = int(changes["done"])
    if "later_until" in changes:
        later = changes["later_until"]
        if later is not None and (not isinstance(later, int) or isinstance(later, bool) or later < 0):
            raise ShelfError("later_until must be a time in milliseconds, or null.")
        fields["later_until"] = later
    if changes.get("opened"):
        fields["read_at"] = _now()
    if fields:
        _update(path, item_id, **fields)
        if {"why", "title", "summary", "tags"} & set(fields):
            _index_about(path, item_id)
    return _need(path, item_id)


def retry(path: Path, item_id: str) -> Dict[str, Any]:
    row = _row(path, item_id)
    if row["state"] not in ("failed", "link"):
        raise ShelfError("Only an item that failed, or a kept link, can be read again.", 409)
    _update(path, item_id, state="reading", step="fetching" if row["url"] else "reading", error=None)
    return _need(path, item_id)


def paste(path: Path, item_id: str, text: Any) -> Dict[str, Any]:
    """The user's own copy of a page that couldn't be read: read from that instead."""
    row = _row(path, item_id)
    body = str(text or "").strip()
    if not body:
        raise ShelfError("Paste the text to read.")
    if len(body) > MAX_TEXT:
        raise ShelfError("That text is too long to save.", 413)
    if row["state"] == "reading":
        raise ShelfError("This item is still being read.", 409)
    conn = _open(path)
    try:
        _put_parts(conn, item_id, [("", body)])
    finally:
        conn.close()
    _update(path, item_id, state="reading", step="reading", error=None, note=None)
    return _need(path, item_id)


def keep_link(path: Path, item_id: str) -> Dict[str, Any]:
    """A failed link kept as a link: no summary, and nothing to search but its title and why."""
    row = _row(path, item_id)
    if row["state"] != "failed" or not row["url"]:
        raise ShelfError("Only a link that couldn't be read can be kept as a link.", 409)
    _update(path, item_id, state="link", step=None, error=None)
    _index_about(path, item_id)
    return _need(path, item_id)


def remove(path: Path, item_id: str) -> bool:
    if not _ITEM_ID.fullmatch(item_id or ""):
        return False
    conn = _open(path)
    try:
        gone = conn.execute("DELETE FROM shelf_items WHERE id = ?", (item_id,)).rowcount
        conn.execute("DELETE FROM shelf_parts WHERE item_id = ?", (item_id,))
        conn.execute("DELETE FROM shelf_uses WHERE item_id = ?", (item_id,))
        if has_index(conn):
            conn.execute("DELETE FROM shelf_fts WHERE item_id = ?", (item_id,))
    finally:
        conn.close()
    if not gone:
        return False
    folder = files_dir(path, item_id)
    if folder.is_dir():
        for file in list(folder.iterdir()):
            file.unlink(missing_ok=True)
        folder.rmdir()
    return True


def record_use(path: Path, item_id: str, session_id: Optional[str], bot: str) -> None:
    if not session_id:
        return
    conn = _open(path)
    try:
        conn.execute(
            """INSERT INTO shelf_uses (item_id, session_id, bot, at) VALUES (?, ?, ?, ?)
               ON CONFLICT (item_id, session_id) DO UPDATE SET at = excluded.at""",
            (item_id, session_id, bot, _now()),
        )
    finally:
        conn.close()


# ---------------------------------------------------------------------------------------------- text


def _put_parts(conn: sqlite3.Connection, item_id: str, parts: List[Tuple[str, str]]) -> None:
    conn.execute("DELETE FROM shelf_parts WHERE item_id = ? AND part >= 0", (item_id,))
    for n, (title, text) in enumerate(parts):
        conn.execute(
            "INSERT INTO shelf_parts (item_id, part, title, text, words) VALUES (?, ?, ?, ?, ?)",
            (item_id, n, title, text, len(text.split())),
        )


def _parts_of(conn: sqlite3.Connection, item_id: str) -> List[sqlite3.Row]:
    return conn.execute(
        "SELECT part, title, text, words FROM shelf_parts WHERE item_id = ? AND part >= 0 ORDER BY part",
        (item_id,),
    ).fetchall()


def split(text: str) -> List[Tuple[str, str]]:
    """The text in parts: at its ``#`` headings, a long part cut every ~1200 words and a short one
    joined to the one before, so a part is something worth reading on its own."""
    sections: List[Tuple[str, List[str]]] = [("", [])]
    for line in text.splitlines():
        heading = re.match(r"^\s{0,3}#{1,4}\s+(.+?)\s*#*\s*$", line)
        if heading:
            sections.append((_line(heading.group(1), MAX_TITLE), []))
        else:
            sections[-1][1].append(line)
    parts: List[Tuple[str, str]] = []
    for title, lines in sections:
        body = re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()
        words = body.split()
        if not words:
            continue
        if parts and len(words) < MIN_PART_WORDS:
            prior_title, prior = parts[-1]
            joined = f"{prior}\n\n{title}\n\n{body}" if title else f"{prior}\n\n{body}"
            parts[-1] = (prior_title or title, joined)
            continue
        if len(words) <= PART_WORDS * 1.5:
            parts.append((title, body))
            continue
        paragraphs = body.split("\n\n")
        chunk: List[str] = []
        count = 0
        first = True
        for paragraph in paragraphs:
            size = len(paragraph.split())
            if chunk and count + size > PART_WORDS:
                parts.append((title if first else "", "\n\n".join(chunk)))
                first, chunk, count = False, [], 0
            while size > PART_WORDS * 1.5:
                piece = paragraph.split()
                parts.append((title if first else "", " ".join(piece[:PART_WORDS])))
                first = False
                paragraph = " ".join(piece[PART_WORDS:])
                size = len(piece) - PART_WORDS
            chunk.append(paragraph)
            count += size
        if chunk:
            parts.append((title if first else "", "\n\n".join(chunk)))
    if len(parts) > MAX_PARTS:
        tail = "\n\n".join(body for _title, body in parts[MAX_PARTS - 1 :])
        parts = parts[: MAX_PARTS - 1] + [(parts[MAX_PARTS - 1][0], tail)]
    return parts


def html_text(raw: str) -> Tuple[str, str, str]:
    """A page's text with ``#`` headings kept, its title and its description."""
    title = ""
    found = re.search(r'(?is)<meta[^>]+property=["\']og:title["\'][^>]*content=["\']([^"\']*)', raw)
    if found:
        title = found.group(1)
    if not title:
        found = re.search(r"(?is)<title[^>]*>(.*?)</title>", raw)
        title = found.group(1) if found else ""
    description = ""
    found = re.search(
        r'(?is)<meta[^>]+(?:name|property)=["\'](?:og:)?description["\'][^>]*content=["\']([^"\']*)', raw
    )
    if found:
        description = found.group(1)
    body = re.search(r"(?is)<(article|main)\b[^>]*>(.*)</\1>", raw)
    text = body.group(2) if body else raw
    text = re.sub(r"(?is)<(script|style|noscript|svg|nav|footer|header|aside|form)\b.*?</\1>", " ", text)
    text = re.sub(r"(?s)<!--.*?-->", " ", text)
    text = re.sub(
        r"(?is)<h([1-4])\b[^>]*>(.*?)</h\1>",
        lambda m: "\n\n" + "#" * int(m.group(1)) + " " + re.sub(r"<[^>]+>", " ", m.group(2)) + "\n\n",
        text,
    )
    text = re.sub(r"(?i)<(br|/p|/div|/li|/tr|/blockquote|/pre|/section)\b[^>]*>", "\n", text)
    text = re.sub(r"(?i)<li\b[^>]*>", "\n- ", text)
    text = re.sub(r"<[^>]+>", " ", text)
    text = html.unescape(text)
    lines = [" ".join(line.split()) for line in text.splitlines()]
    text = re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()
    return text, _line(html.unescape(title), MAX_TITLE), _line(html.unescape(description), MAX_SUMMARY)


def pdf_text(data: bytes) -> str:
    try:
        import io

        import pypdf
    except Exception:
        raise ShelfError("This host can't read PDFs: it has no PDF reader (pypdf).", 501) from None
    try:
        reader = pypdf.PdfReader(io.BytesIO(data))
        pages = [page.extract_text() or "" for page in reader.pages]
    except Exception as error:
        raise ShelfError(f"The PDF couldn't be read: {error}") from None
    text = "\n\n".join(page.strip() for page in pages if page.strip())
    if not text:
        raise ShelfError("The PDF has no text to read. It may be scanned pictures of pages.")
    return text


def _decode(data: bytes, content_type: str) -> str:
    charset = re.search(r"charset=([\w-]+)", content_type)
    try:
        return data.decode(charset.group(1) if charset else "utf-8", errors="replace")
    except LookupError:
        return data.decode("utf-8", errors="replace")


def to_text(data: bytes, content_type: str, name: str = "") -> Tuple[str, str, str]:
    """A fetched or uploaded file's text, title and description, or a ShelfError saying why not."""
    content_type = (content_type or "").lower()
    lower = name.lower()
    if "pdf" in content_type or data[:5] == b"%PDF-" or lower.endswith(".pdf"):
        return pdf_text(data), "", ""
    if content_type.startswith(("audio/", "video/", "image/")) or lower.endswith(AUDIO_EXT + VIDEO_EXT):
        raise ShelfError("Gots can't read audio, video or pictures on the shelf yet.", 415)
    text = _decode(data, content_type)
    if "html" in content_type or "<html" in text[:2000].lower() or lower.endswith((".html", ".htm")):
        return html_text(text)
    if "\x00" in text[:4000]:
        raise ShelfError("This file isn't text Gots can read.", 415)
    return text.strip(), "", ""


# ---------------------------------------------------------------------------------------------- fetch


def _public(host: str) -> str:
    """The address to connect to for a name, refused unless every address it resolves to is a
    global one, so a saved link can't reach the host's own network or shared address space."""
    try:
        infos = socket.getaddrinfo(host, None)
    except OSError:
        raise ShelfError("The link's site couldn't be found.", 502) from None
    if not infos:
        raise ShelfError("The link's site couldn't be found.", 502)
    for info in infos:
        address = ipaddress.ip_address(info[4][0].split("%")[0])
        if not address.is_global or address.is_multicast or address.is_unspecified:
            raise ShelfError("Gots only reads public web addresses.", 403)
    return infos[0][4][0]


def _pinned(address, timeout=socket._GLOBAL_DEFAULT_TIMEOUT, source_address=None, *rest):
    """Connects to the address that was just checked, so a name that changes its answer between the
    check and the connection (DNS rebinding) can't reach a private address."""
    host, port = address[0], address[1]
    return socket.create_connection((_public(host), port), timeout, source_address)


class _PinnedHTTPConnection(http.client.HTTPConnection):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._create_connection = _pinned


class _PinnedHTTPSConnection(http.client.HTTPSConnection):
    """Connects to the checked address; the certificate is still checked against the name."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._create_connection = _pinned


def _through_proxy(req) -> bool:
    return req.has_proxy() or bool(getattr(req, "_tunnel_host", None))


class _PinnedHTTP(urllib.request.HTTPHandler):
    def http_open(self, req):
        if _through_proxy(req):
            return super().http_open(req)
        return self.do_open(_PinnedHTTPConnection, req)


class _PinnedHTTPS(urllib.request.HTTPSHandler):
    def https_open(self, req):
        if _through_proxy(req):
            return super().https_open(req)
        return self.do_open(_PinnedHTTPSConnection, req, context=self._context)


class _Checked(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        parsed = urllib.parse.urlsplit(newurl)
        if parsed.scheme not in ("http", "https") or not parsed.hostname:
            raise ShelfError("The link redirected somewhere Gots can't read.", 403)
        _public(parsed.hostname)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def public_opener(url: str) -> urllib.request.OpenerDirector:
    """An opener that only ever connects to public addresses, once ``url``'s own is known to be one."""
    _public(urllib.parse.urlsplit(url).hostname or "")
    return urllib.request.build_opener(_Checked(), _PinnedHTTP(), _PinnedHTTPS())


def fetch(url: str) -> Tuple[bytes, str]:
    """A public page's bytes and content type, or a ShelfError saying why not."""
    opener = public_opener(url)
    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (compatible; Gots shelf; +https://github.com/thehaseebahmed/hermesgots)",
            "Accept": "text/html,application/xhtml+xml,application/pdf,text/plain;q=0.9,*/*;q=0.5",
        },
    )
    try:
        with opener.open(request, timeout=FETCH_TIMEOUT_S) as response:
            return response.read(FETCH_MAX_BYTES), (response.headers.get("Content-Type") or "").lower()
    except urllib.error.HTTPError as error:
        if error.code in (401, 402, 403):
            raise ShelfError("The site wouldn't let Gots read the page. It may need a sign-in.", 502) from None
        raise ShelfError(f"The site answered {error.code}.", 502) from None
    except (urllib.error.URLError, OSError, ValueError) as error:
        raise ShelfError(f"The page couldn't be reached: {getattr(error, 'reason', error)}", 502) from None


# ---------------------------------------------------------------------------------------------- write

SUMMARY_SYSTEM = (
    "You file one item on a reading shelf. From the item's text alone, write: a short title if the "
    "given one is missing or unclear; a one-line take on what it is and why it matters (under 20 "
    "words); a summary of 2-3 plain sentences; up to 6 key points, each one short sentence; up to 6 "
    "lowercase topic tags; and a short title for each numbered part, in order. Say only what the "
    "text says. If the text is only a page's description (a video or podcast page), say what the "
    "page says it is about and nothing more."
)

_SUMMARY_SCHEMA = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "take": {"type": "string"},
        "summary": {"type": "string"},
        "points": {"type": "array", "items": {"type": "string"}},
        "tags": {"type": "array", "items": {"type": "string"}},
        "part_titles": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["title", "take", "summary", "points", "tags", "part_titles"],
    "additionalProperties": False,
}


def _structured(system: str, text: str, purpose: str, schema: Dict[str, Any]) -> Dict[str, Any]:
    llm = getattr(ctx, "llm", None)
    if llm is None:
        raise ShelfError(no_model() or "No model.", 501)
    problem = ""
    for _attempt in range(2):
        started = time.monotonic()
        try:
            result = llm.complete_structured(
                instructions=system,
                input=[{"type": "text", "text": text}],
                json_schema=schema,
                system_prompt=system,
                max_tokens=3000,
                temperature=0.2,
                purpose=f"gots.shelf.{purpose}",
                timeout=model_timeout.seconds(),
            )
        except ValueError as error:
            logger.warning("gots.shelf.%s failed after %.1f s: %s", purpose, time.monotonic() - started, error)
            problem = str(error)
            continue
        except Exception as error:
            logger.warning("gots.shelf.%s failed after %.1f s: %s", purpose, time.monotonic() - started, error)
            raise ShelfError(f"The model call failed: {error}", 502) from None
        parsed = getattr(result, "parsed", None)
        if isinstance(parsed, dict):
            return parsed
        problem = "The model didn't answer in the shape asked for."
    raise ShelfError(problem, 502)


def _model_input(title: str, parts: List[Tuple[str, str]]) -> str:
    lines = [f"Given title: {title or '(none)'}", ""]
    budget = MODEL_CHARS
    for n, (part_title, body) in enumerate(parts):
        head = f"Part {n + 1}" + (f" ({part_title})" if part_title else "") + ":"
        share = max(400, budget // max(1, len(parts) - n))
        piece = body[:share]
        budget -= len(piece)
        lines.append(head)
        lines.append(piece + (" …" if len(body) > len(piece) else ""))
        lines.append("")
    return "\n".join(lines)


def _read(path: Path, item_id: str) -> None:
    """Fetches (a link), reads (a file) and writes the item's summary, then indexes it."""
    row = _row(path, item_id)
    title = row["title"]
    note = None
    conn = _open(path)
    try:
        stored = _parts_of(conn, item_id)
    finally:
        conn.close()
    if stored:
        text = "\n\n".join((f"# {p['title']}\n\n" if p["title"] else "") + p["text"] for p in stored)
    elif row["file_name"]:
        found = kept_file(path, item_id)
        if found is None:
            raise ShelfError("The uploaded file is gone.", 410)
        file, content_type, name = found
        text, page_title, _description = to_text(file.read_bytes(), content_type, name)
        title = title or page_title
    elif row["url"]:
        _update(path, item_id, step="fetching")
        text = ""
        if row["kind"] in ("watch", "listen") and _media_host(row["url"]) and captions.reads_transcript():
            try:
                text, page_title = captions.transcript(row["url"])
            except Exception as error:
                logger.info("gots: shelf item %s falls back to its page: %s", item_id, error)
            else:
                title = title or page_title
        if not text:
            data, content_type = fetch(row["url"])
            text, page_title, description = to_text(data, content_type, urllib.parse.urlsplit(row["url"]).path)
            title = title or page_title
            if row["kind"] in ("watch", "listen"):
                text = "\n\n".join(part for part in (page_title, description) if part)
                note = PAGE_ONLY_NOTE
                if not text:
                    raise ShelfError("The page says nothing Gots can read about this video or podcast.")
    else:
        raise ShelfError("There is nothing to read.")
    text = text[:MAX_TEXT].strip()
    if len(text.split()) < 5:
        raise ShelfError("The page had no text to read. It may need a sign-in or a browser to draw it.")
    parts = split(text)
    _update(path, item_id, step="summarising")
    raw = _structured(SUMMARY_SYSTEM, _model_input(title, parts), "summary", _SUMMARY_SCHEMA)
    names = [_line(name, MAX_TITLE) for name in (raw.get("part_titles") or [])]
    parts = [(part_title or (names[n] if n < len(names) else ""), body) for n, (part_title, body) in enumerate(parts)]
    words = sum(len(body.split()) for _title, body in parts)
    if note:
        words = 0
    conn = _open(path)
    try:
        _put_parts(conn, item_id, parts)
    finally:
        conn.close()
    _update(
        path,
        item_id,
        title=_line(title, MAX_TITLE) or _line(raw.get("title"), MAX_TITLE) or (row["file_name"] or row["url"] or "Note"),
        take=_line(raw.get("take"), 200),
        summary=" ".join(str(raw.get("summary") or "").split())[:MAX_SUMMARY],
        points=json.dumps(_points(raw.get("points"))),
        tags=json.dumps(_tags(raw.get("tags"))) if not json.loads(row["tags"] or "[]") else row["tags"],
        words=words,
        note=note,
        state="ready",
        step=None,
        error=None,
    )
    _index(path, item_id)


def _about(row: sqlite3.Row) -> str:
    tags = " ".join(json.loads(row["tags"] or "[]"))
    return "\n".join(part for part in (row["why"], row["take"], row["summary"], tags, source_of(row["url"])) if part)


def _index_about(path: Path, item_id: str) -> None:
    conn = _open(path)
    try:
        row = conn.execute("SELECT * FROM shelf_items WHERE id = ?", (item_id,)).fetchone()
        if row is None:
            return
        conn.execute(
            """INSERT INTO shelf_parts (item_id, part, title, text, words) VALUES (?, -1, ?, ?, 0)
               ON CONFLICT (item_id, part) DO UPDATE SET title = excluded.title, text = excluded.text""",
            (item_id, row["title"], _about(row)),
        )
        if has_index(conn):
            conn.execute("DELETE FROM shelf_fts WHERE item_id = ? AND part = -1", (item_id,))
            conn.execute(
                "INSERT INTO shelf_fts (title, text, item_id, part) VALUES (?, ?, ?, -1)",
                (row["title"], _about(row), item_id),
            )
    finally:
        conn.close()


def _index(path: Path, item_id: str) -> None:
    conn = _open(path)
    try:
        if has_index(conn):
            conn.execute("DELETE FROM shelf_fts WHERE item_id = ? AND part >= 0", (item_id,))
            for part in _parts_of(conn, item_id):
                conn.execute(
                    "INSERT INTO shelf_fts (title, text, item_id, part) VALUES (?, ?, ?, ?)",
                    (part["title"], part["text"], item_id, part["part"]),
                )
    finally:
        conn.close()
    _index_about(path, item_id)


# ---------------------------------------------------------------------------------------------- search


def _terms(query: str) -> List[str]:
    return [term for term in re.findall(r"\w+", query.lower()) if len(term) > 1][:12]


def search(path: Path, query: Any, kind: Any = None, limit: int = SEARCH_LIMIT) -> Dict[str, Any]:
    """The items whose text best matches the query's words, best first, each with the part that
    matched. Every term must match where some item has them all; else any term counts."""
    terms = _terms(str(query or ""))
    if not terms:
        raise ShelfError("Search for some words.")
    if kind is not None and kind not in KINDS:
        raise ShelfError(f"kind must be one of {', '.join(KINDS)}.")
    limit = max(1, min(int(limit or SEARCH_LIMIT), SEARCH_LIMIT))
    conn = _open(path)
    try:
        searched = conn.execute(
            "SELECT COUNT(*) FROM shelf_items WHERE state IN ('ready', 'link')"
        ).fetchone()[0]
        hits = _hits(conn, terms, " AND ") or _hits(conn, terms, " OR ")
        found: List[Dict[str, Any]] = []
        seen: set = set()
        for item_id, part, score in hits:
            if item_id in seen:
                continue
            row = conn.execute("SELECT * FROM shelf_items WHERE id = ?", (item_id,)).fetchone()
            if row is None or row["state"] not in ("ready", "link") or (kind and row["kind"] != kind):
                continue
            seen.add(item_id)
            view = _view(conn, row)
            match = conn.execute(
                "SELECT part, title, text FROM shelf_parts WHERE item_id = ? AND part = ?", (item_id, part)
            ).fetchone()
            if match is not None and part >= 0:
                view["match"] = {"part": part, "title": match["title"], "snippet": _snippet(match["text"], terms)}
            found.append(view)
            if len(found) >= limit:
                break
        return {"query": " ".join(terms), "searched": searched, "items": found}
    finally:
        conn.close()


def _hits(conn: sqlite3.Connection, terms: List[str], join: str) -> List[Tuple[str, int, float]]:
    if has_index(conn):
        match = join.join(f'"{term}"' for term in terms)
        try:
            rows = conn.execute(
                """SELECT item_id, part, bm25(shelf_fts, 2.0, 1.0) AS score FROM shelf_fts
                   WHERE shelf_fts MATCH ? ORDER BY score LIMIT 200""",
                (match,),
            ).fetchall()
            return [(row["item_id"], int(row["part"]), row["score"]) for row in rows]
        except sqlite3.OperationalError:
            logger.debug("gots: shelf search fell back to LIKE", exc_info=True)
    clauses = join.join("(lower(title) LIKE ? OR lower(text) LIKE ?)" for _term in terms)
    args: List[str] = []
    for term in terms:
        args += [f"%{term}%", f"%{term}%"]
    rows = conn.execute(
        f"SELECT item_id, part, text, title FROM shelf_parts WHERE {clauses} LIMIT 400", args
    ).fetchall()
    scored = []
    for row in rows:
        body = f"{row['title']} {row['title']} {row['text']}".lower()
        scored.append((row["item_id"], int(row["part"]), -float(sum(body.count(term) for term in terms))))
    return sorted(scored, key=lambda hit: hit[2])


def _snippet(text: str, terms: Iterable[str], width: int = 240) -> str:
    lower = text.lower()
    at = min((lower.find(term) for term in terms if lower.find(term) >= 0), default=0)
    start = max(0, at - width // 3)
    piece = " ".join(text[start : start + width].split())
    return ("…" if start else "") + piece + ("…" if start + width < len(text) else "")


def read(path: Path, item_id: str, part: Any = None) -> Dict[str, Any]:
    """The item's summary, one part's text, or all of it (capped)."""
    found = _need(path, item_id)
    answer: Dict[str, Any] = {
        key: found[key]
        for key in ("id", "title", "kind", "url", "source", "why", "take", "summary", "points", "tags", "note", "state", "parts")
    }
    if found["state"] == "failed":
        answer["error"] = found["error"]
        return answer
    if part is None or part == "summary":
        return answer
    conn = _open(path)
    try:
        if part == "all":
            text = "\n\n".join(
                (f"# {p['title']}\n\n" if p["title"] else "") + p["text"] for p in _parts_of(conn, item_id)
            )
            answer["text"] = text[:READ_ALL_CHARS]
            answer["cut"] = len(text) > READ_ALL_CHARS
            return answer
        if isinstance(part, bool) or not isinstance(part, int):
            raise ShelfError('part must be a part number, "summary" or "all".')
        row = conn.execute(
            "SELECT title, text FROM shelf_parts WHERE item_id = ? AND part = ?", (item_id, part)
        ).fetchone()
    finally:
        conn.close()
    if row is None or part < 0:
        raise ShelfError("The item has no such part.", 404)
    answer["part"] = {"n": part, "title": row["title"], "text": row["text"][:READ_CHARS]}
    return answer


def text_of(path: Path, item_id: str) -> Dict[str, Any]:
    """The whole text in parts, for the app's reading view."""
    _need(path, item_id)
    conn = _open(path)
    try:
        return {
            "parts": [
                {"n": p["part"], "title": p["title"], "text": p["text"], "minutes": _minutes(p["words"])}
                for p in _parts_of(conn, item_id)
            ]
        }
    finally:
        conn.close()


# ---------------------------------------------------------------------------------------------- ask

ASK_SYSTEM = (
    "You answer a question from the user's saved reading shelf. Use only the excerpts given; each is "
    "headed by an item id in square brackets. Answer in plain sentences, briefly, and name in `used` "
    "the ids of the items your answer rests on, with the part number you used from each. If the "
    "excerpts don't answer the question, say so plainly and leave `used` empty."
)

_ASK_SCHEMA = {
    "type": "object",
    "properties": {
        "answer": {"type": "string"},
        "used": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"id": {"type": "string"}, "part": {"type": "integer"}},
                "required": ["id", "part"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["answer", "used"],
    "additionalProperties": False,
}


def _ask_view(row: sqlite3.Row) -> Dict[str, Any]:
    return {
        "id": row["id"],
        "bot": row["bot"],
        "question": row["question"],
        "state": row["state"],
        "answer": json.loads(row["answer"]) if row["answer"] else None,
        "error": row["error"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def ask(path: Path, bot: str, scope: Optional[str], question: Any) -> Dict[str, Any]:
    text = " ".join(str(question or "").split())
    if not text:
        raise ShelfError("Ask a question.")
    if len(text) > MAX_QUESTION:
        raise ShelfError("That question is too long.")
    ask_id = f"sa_{uuid.uuid4().hex[:16]}"
    now = _now()
    conn = _open(path)
    try:
        conn.execute(
            """INSERT INTO shelf_asks (id, bot, scope, question, state, created_at, updated_at)
               VALUES (?, ?, ?, ?, 'asking', ?, ?)""",
            (ask_id, bot, scope, text, now, now),
        )
    finally:
        conn.close()
    return asked(path, ask_id)


def asked(path: Path, ask_id: str) -> Dict[str, Any]:
    conn = _open(path)
    try:
        row = conn.execute("SELECT * FROM shelf_asks WHERE id = ?", (ask_id,)).fetchone()
    finally:
        conn.close()
    if row is None:
        raise ShelfError("No such question.", 404)
    return _ask_view(row)


def answer(path: Path, question: str) -> Dict[str, Any]:
    """The model's answer from the best-matching items, its citations held to what it was given."""
    found = search(path, question, limit=ASK_ITEMS)
    given: Dict[str, Dict[str, Any]] = {}
    blocks: List[str] = []
    conn = _open(path)
    try:
        for entry in found["items"]:
            match = entry.get("match")
            part = match["part"] if match else 0
            row = conn.execute(
                "SELECT text FROM shelf_parts WHERE item_id = ? AND part = ?", (entry["id"], part)
            ).fetchone()
            body = row["text"][:ASK_CHARS_PER_ITEM] if row else entry["summary"]
            given[entry["id"]] = {**entry, "sent": part}
            blocks.append(f"[{entry['id']}] {entry['title']} (part {part})\nSummary: {entry['summary']}\n{body}")
    finally:
        conn.close()
    if not blocks:
        return {
            "text": "Nothing on the shelf matches that yet.",
            "used": [],
            "searched": found["searched"],
        }
    raw = _structured(ASK_SYSTEM, "\n\n".join(blocks) + f"\n\nQuestion: {question}", "ask", _ASK_SCHEMA)
    used: List[Dict[str, Any]] = []
    for cite in raw.get("used") or []:
        entry = given.get(str((cite or {}).get("id") or ""))
        if entry is None or any(u["id"] == entry["id"] for u in used):
            continue
        # The model saw one part of each item, so that's the part it read from, whatever it wrote;
        # an item of one part names none.
        part = entry["sent"] if entry["parts"] > 1 else None
        used.append({"id": entry["id"], "title": entry["title"], "kind": entry["kind"], "source": entry["source"], "part": part})
    text = str(raw.get("answer") or "").strip()[:MAX_ANSWER]
    if not text:
        raise ShelfError("The model gave no answer.", 502)
    return {"text": text, "used": used, "searched": found["searched"]}


# ---------------------------------------------------------------------------------------------- jobs

_lock = threading.Lock()
_running: set = set()
_resumed: set = set()


def spawn(path: Path, item_id: str) -> None:
    """Reads the item on a thread of its own, once at a time."""
    key = (str(path), item_id, "item")
    with _lock:
        if key in _running:
            return
        _running.add(key)
    scope = _row(path, item_id)["scope"]

    def go() -> None:
        try:
            with _scope(scope):
                _read(path, item_id)
        except ShelfError as error:
            _fail(path, item_id, str(error))
        except Exception as error:
            logger.warning("gots: shelf item %s failed", item_id, exc_info=True)
            _fail(path, item_id, f"Something went wrong: {error}")
        finally:
            with _lock:
                _running.discard(key)

    threading.Thread(target=go, name=f"gots-shelf-{item_id}", daemon=True).start()


def _fail(path: Path, item_id: str, message: str) -> None:
    try:
        _update(path, item_id, state="failed", step=None, error=message)
        _index_about(path, item_id)
    except Exception:
        logger.debug("gots: couldn't record the failure of %s", item_id, exc_info=True)


def spawn_answer(path: Path, ask_id: str) -> None:
    key = (str(path), ask_id, "ask")
    with _lock:
        if key in _running:
            return
        _running.add(key)

    def go() -> None:
        try:
            row = asked(path, ask_id)
            conn = _open(path)
            try:
                scope = conn.execute("SELECT scope FROM shelf_asks WHERE id = ?", (ask_id,)).fetchone()["scope"]
            finally:
                conn.close()
            with _scope(scope):
                try:
                    result = answer(path, row["question"])
                    fields = {"state": "ready", "answer": json.dumps(result), "error": None}
                except ShelfError as error:
                    fields = {"state": "failed", "error": str(error)}
                except Exception as error:
                    logger.warning("gots: shelf question %s failed", ask_id, exc_info=True)
                    fields = {"state": "failed", "error": f"Something went wrong: {error}"}
            fields["updated_at"] = _now()
            conn = _open(path)
            try:
                names = ", ".join(f"{name} = ?" for name in fields)
                conn.execute(f"UPDATE shelf_asks SET {names} WHERE id = ?", (*fields.values(), ask_id))
            finally:
                conn.close()
        except Exception:
            logger.debug("gots: couldn't answer shelf question %s", ask_id, exc_info=True)
        finally:
            with _lock:
                _running.discard(key)

    threading.Thread(target=go, name=f"gots-shelf-ask-{ask_id}", daemon=True).start()


def resume(path: Path) -> None:
    """Picks up the items and questions a restart interrupted. Once per store."""
    with _lock:
        if str(path) in _resumed:
            return
        _resumed.add(str(path))
    conn = _open(path)
    try:
        reading = [row["id"] for row in conn.execute("SELECT id FROM shelf_items WHERE state = 'reading'")]
        asking = [row["id"] for row in conn.execute("SELECT id FROM shelf_asks WHERE state = 'asking'")]
    finally:
        conn.close()
    for item_id in reading:
        spawn(path, item_id)
    for ask_id in asking:
        spawn_answer(path, ask_id)


async def run(home: Path) -> None:
    import asyncio

    try:
        await asyncio.to_thread(resume, shelf_path(home))
    except Exception:
        logger.debug("gots: couldn't resume the shelf", exc_info=True)


# ---------------------------------------------------------------------------------------------- tools


def _here() -> Tuple[Path, str, Optional[str]]:
    """The shelf, the calling bot's name and the profile its reading runs under."""
    from hermes_constants import get_hermes_home

    home = Path(get_hermes_home())
    bot = bot_of(home)
    return shelf_path(home), bot, None if bot == "default" else bot


def _secret_path(file: Path) -> bool:
    """A file under the Hermes root (keys, tokens, other profiles' stores), which no tool saves."""
    from hermes_constants import get_hermes_home

    try:
        root = root_home(Path(get_hermes_home())).resolve()
        file.resolve().relative_to(root)
        return True
    except ValueError:
        return False


SAVE_TOOL = "shelf_save"
SAVE_SCHEMA = {
    "name": SAVE_TOOL,
    "description": (
        "Save a link, a file or a piece of text to the user's shelf, the host's shared reading list "
        "that every bot here can search and answer from. The host reads it in the background: it "
        "fetches a public link (not a sign-in page), reads it, splits it into parts and writes a "
        "summary, so the answer comes back at once with state 'reading'. Videos and podcasts are read "
        "from their captions where the host can, else from their page only. Say why it's being saved "
        "in `why`, in the user's words where you have them. Saving a link already on the shelf returns "
        "that item."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "url": {"type": "string", "description": "A public http(s) link to save."},
            "path": {
                "type": "string",
                "description": "A file to save instead: a text, markdown, HTML or PDF file, at most 10 MB.",
            },
            "text": {"type": "string", "description": "Text to save as a note instead of a link or file."},
            "title": {"type": "string", "description": "A title, for a note. Links and files are titled from their text."},
            "why": {"type": "string", "description": "Why it's worth keeping, in a sentence."},
        },
    },
}

SEARCH_TOOL = "shelf_search"
SEARCH_SCHEMA = {
    "name": SEARCH_TOOL,
    "description": (
        "Search the user's shelf for saved links, files and notes that match some words, best first, "
        "up to 10, each with its summary and the part whose text matched. The search matches words, "
        "not meanings, so try the words the item itself would use. Read an item with shelf_read."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "query": {"type": "string", "description": "The words to look for."},
            "kind": {"type": "string", "enum": list(KINDS), "description": "Only items of this kind."},
            "limit": {"type": "integer", "description": "At most this many items, 1-10."},
        },
        "required": ["query"],
    },
}

READ_TOOL = "shelf_read"
READ_SCHEMA = {
    "name": READ_TOOL,
    "description": (
        "Read an item on the user's shelf: its summary and key points (the default), one part's text "
        "by its number from shelf_search, or all of its text (cut at about 60,000 characters). The "
        "item lists this chat as one it was used in."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "id": {"type": "string", "description": "The item's id."},
            "part": {
                "description": 'A part number, "summary" or "all".',
                "anyOf": [{"type": "integer"}, {"type": "string", "enum": ["summary", "all"]}],
            },
        },
        "required": ["id"],
    },
}

UPDATE_TOOL = "shelf_update"
UPDATE_SCHEMA = {
    "name": UPDATE_TOOL,
    "description": (
        "Change an item on the user's shelf: why it's kept, its tags, its summary, or mark it done "
        "(read, watched or heard). Change only what the user asked for."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "id": {"type": "string", "description": "The item's id."},
            "why": {"type": "string"},
            "tags": {"type": "array", "items": {"type": "string"}},
            "summary": {"type": "string"},
            "done": {"type": "boolean"},
        },
        "required": ["id"],
    },
}


def _answer(work) -> str:
    try:
        return json.dumps(work())
    except ShelfError as error:
        return json.dumps({"error": str(error)})
    except Exception as error:
        logger.warning("gots: a shelf tool failed", exc_info=True)
        return json.dumps({"error": f"Something went wrong: {error}"})


def handle_save(args: Any, task_id: Optional[str] = None, session_id: Optional[str] = None, **_: Any) -> str:
    args = args if isinstance(args, dict) else {}

    def work() -> Dict[str, Any]:
        path, bot, scope = _here()
        session = session_id or task_id
        if args.get("path"):
            file = Path(str(args["path"])).expanduser()
            if not file.is_file():
                raise ShelfError("There is no file at that path.")
            if _secret_path(file):
                raise ShelfError("Files under the Hermes folder aren't saved to the shelf.", 403)
            if file.stat().st_size > MAX_UPLOAD:
                raise ShelfError("The file is larger than 10 MB.", 413)
            suffix = file.suffix.lower()
            content_type = {
                ".pdf": "application/pdf",
                ".html": "text/html",
                ".htm": "text/html",
                ".md": "text/markdown",
            }.get(suffix, "text/plain")
            found = save_file(path, bot, scope, "bot", "chat", file.name, file.read_bytes(), content_type, args.get("why"), session)
        else:
            found = save(path, bot, scope, "bot", "chat", args.get("url"), args.get("text"), args.get("title"), args.get("why"), session)
        if found["state"] == "reading":
            spawn(path, found["id"])
        return {key: found.get(key) for key in ("id", "title", "kind", "state", "already")}

    return _answer(work)


def handle_search(args: Any, task_id: Optional[str] = None, session_id: Optional[str] = None, **_: Any) -> str:
    args = args if isinstance(args, dict) else {}

    def work() -> Dict[str, Any]:
        path, _bot, _scope_ = _here()
        limit = args.get("limit") if isinstance(args.get("limit"), int) else SEARCH_LIMIT
        found = search(path, args.get("query"), args.get("kind"), limit)
        keep = ("id", "title", "kind", "source", "url", "why", "take", "summary", "tags", "minutes", "done", "parts", "match", "note")
        found["items"] = [{key: entry.get(key) for key in keep if entry.get(key) is not None} for entry in found["items"]]
        return found

    return _answer(work)


def handle_read(args: Any, task_id: Optional[str] = None, session_id: Optional[str] = None, **_: Any) -> str:
    args = args if isinstance(args, dict) else {}

    def work() -> Dict[str, Any]:
        path, bot, _scope_ = _here()
        found = read(path, str(args.get("id") or ""), args.get("part"))
        record_use(path, found["id"], session_id or task_id, bot)
        return found

    return _answer(work)


def handle_update(args: Any, task_id: Optional[str] = None, session_id: Optional[str] = None, **_: Any) -> str:
    args = args if isinstance(args, dict) else {}

    def work() -> Dict[str, Any]:
        path, _bot, _scope_ = _here()
        found = set_fields(
            path,
            str(args.get("id") or ""),
            why=args.get("why"),
            tags=args.get("tags"),
            summary=args.get("summary"),
            done=args.get("done"),
        )
        return {key: found.get(key) for key in ("id", "title", "why", "tags", "summary", "done")}

    return _answer(work)


_TOOLS = (
    (SAVE_TOOL, SAVE_SCHEMA, handle_save, "📚"),
    (SEARCH_TOOL, SEARCH_SCHEMA, handle_search, "🔎"),
    (READ_TOOL, READ_SCHEMA, handle_read, "📖"),
    (UPDATE_TOOL, UPDATE_SCHEMA, handle_update, "🏷️"),
)
