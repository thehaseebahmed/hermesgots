"""Search (``GET search?q=``): the words typed, found inside everything one bot holds.

The app finds a thing by its name on the device. This answers what only the host can read: what was
said in a chat, a line of a meeting, a finding of a research mission, a passage of a shelf item. One
request asks one bot, since a bot's sessions are in its own profile's store.

* **Chats** are read from the word index Hermes keeps over its own messages (``messages_fts`` in the
  profile's ``state.db``), read-only like every other look the plugin takes there. Nothing is indexed
  here. A chat a compaction moved on is answered as the chat it began as, and only chats the app
  lists are answered, so a subagent's or a routine's own session is never a result.
* **Meetings and research** are read through: a bot keeps tens of them, not thousands, and reading
  them costs less than an index to keep right.
* **The shelf** has its own index (``shelf_fts``).

The rule is the app's (``lib/search.ts``): every word typed starts a word of one text, whatever its
case or accents. SQLite's ``unicode61`` reads a prefix the same way, and each row it answers is held
to the rule again, so a row the app found by name never disagrees with what is found inside it.
"""

from __future__ import annotations

import json
import logging
import re
import sqlite3
import unicodedata
from contextlib import closing
from pathlib import Path
from typing import Any, Dict, Iterable, Iterator, List, Optional, Sequence, Set, Tuple

from . import chats, meetings, sessions
from .store import connect

logger = logging.getLogger(__name__)

FEATURE = "search"
# How many words the indexes are asked for. A row they answer is still held to every word typed, so
# more words than this never let through a row the app's own rule would leave out.
INDEXED = 8
# How many things one answer names, of each kind.
LIMIT = 30
# How many rows of the index one search reads, newest first: past it an answer says it was cut.
ROWS = 1500
# How much of a text an answer carries round the words found.
TEXT_CHARS = 320
# How many meetings or missions one search reads, newest first.
READ = 200
_WORD = re.compile(r"[^\W_]+")
# Hermes writes a message with parts (a picture beside its words) as JSON behind this mark.
_JSON_MARK = "\x00json:"
# The lines the app adds under your words for the model: a tagged thread, an element pointed at, a
# request asked again (``app-next/src/lib/request-text.ts``). They are not something you said.
_MARKER_LINE = re.compile(r"^\[(?:MENTION|POINT|RETRY|END OF RETRY) \u2014 .*$", re.M)
# What a mission's written formats hold beside words: ids, addresses and settings.
_NOT_WORDS = {"id", "url", "source", "sources", "cites", "claims", "format", "type", "kind"}


class SearchError(Exception):
    status = 400


def fold(text: str) -> str:
    """A text without its case or accents."""
    plain = unicodedata.normalize("NFD", text)
    return "".join(c for c in plain if not unicodedata.combining(c)).lower()


def words_of(query: Any) -> List[str]:
    found = _WORD.findall(fold(str(query or "")))
    return list(dict.fromkeys(found))


def matches(text: str, words: Sequence[str]) -> bool:
    """Whether every word starts a word of this text."""
    plain = fold(text)
    # Most texts hold none of the words at all, and saying so needs no list of theirs.
    if not all(word in plain for word in words):
        return False
    held = _WORD.findall(plain)
    return all(any(one.startswith(word) for one in held) for word in words)


def window(text: str, words: Sequence[str], width: int = TEXT_CHARS) -> str:
    """The part of a text round the first word found, cut between words, on one line a paragraph."""
    if len(text) <= width:
        return text
    at = min((m.start() for m in _WORD.finditer(text) if fold(m.group()).startswith(tuple(words))), default=0)
    start = max(0, min(at - width // 4, len(text) - width))
    if start:
        space = re.search(r"\s", text[start:at])
        start = start + space.end() if space else at
    end = min(len(text), start + width)
    if end < len(text):
        space = text.rfind(" ", start, end)
        end = space if space > at else end
    return ("\u2026" if start else "") + text[start:end].strip() + ("\u2026" if end < len(text) else "")


def match_of(words: Sequence[str], columns: str = "") -> str:
    """The first words as an FTS5 query: each a prefix, all of them held by one row."""
    every = " AND ".join(f'"{word}"*' for word in words[:INDEXED])
    return f"{columns} : ({every})" if columns else every


def search(
    path: Path,
    home: Path,
    shelf_path: Optional[Path],
    query: Any,
    profile: Optional[str] = None,
) -> Dict[str, Any]:
    """Everything of one bot's that holds the words, the newest first within each kind.

    Each part answers for itself: a store this can't read leaves its own kind out and says so in
    ``missed``, rather than taking the rest down with it. ``cut`` names the kinds that hold more than
    is answered.
    """
    words = words_of(query)
    if not words:
        raise SearchError("Search for some words.")
    hits: List[Dict[str, Any]] = []
    missed: List[str] = []
    cut: List[str] = []
    for kind, look in (
        ("chat", lambda: in_chats(path, home, words)),
        ("meeting", lambda: in_meetings(path, words, profile)),
        ("research", lambda: in_research(path, words)),
        ("shelf", lambda: in_shelf(shelf_path, words)),
    ):
        try:
            found, more = look()
        except (sqlite3.Error, ValueError):
            logger.warning("gots: couldn't search %s", kind, exc_info=True)
            missed.append(kind)
            continue
        hits += found
        if more:
            cut.append(kind)
    return {"query": " ".join(words), "hits": hits, "cut": cut, "missed": missed}


# -- chats


def said(content: Any) -> str:
    """The words of a message as Hermes stores it, without the lines the app writes for the model."""
    text = content if isinstance(content, str) else ""
    if text.startswith(_JSON_MARK):
        try:
            parts = json.loads(text[len(_JSON_MARK):])
        except ValueError:
            return ""
        if isinstance(parts, str):
            text = parts
        else:
            text = "\n".join(
                part["text"]
                for part in (parts if isinstance(parts, list) else [parts])
                if isinstance(part, dict) and isinstance(part.get("text"), str)
            )
    return _MARKER_LINE.sub("", text).strip()


def listed(path: Path, home: Path) -> Dict[str, str]:
    """Each session the app lists as a chat, and what it is called."""
    held = {
        value["hermesSessionId"]: str(value.get("title") or "")
        for record in chats.read(path).values()
        if isinstance(value := record.get("value"), dict) and isinstance(value.get("hermesSessionId"), str)
    }
    # A bot's own chat is Hermes's before any device has sent its record.
    own = sessions.bot_chat(home)
    if own:
        held.setdefault(own["id"], chats.BOT_CHAT_TITLE)
    return held


def in_chats(path: Path, home: Path, words: Sequence[str]) -> Tuple[List[Dict[str, Any]], bool]:
    conn = sessions._open_state(home)
    if conn is None:
        return [], False
    names = listed(path, home)
    roots: Dict[str, str] = {}
    found: Dict[str, Dict[str, Any]] = {}
    with closing(conn):
        rows = _rows(conn, words)
        more = len(rows) >= ROWS
        for row in rows:
            session = row["session_id"]
            root = session if session in names else sessions.chat_session(home, session, roots)
            if root not in names:
                continue
            text = said(row["content"])
            if not matches(text, words):
                continue
            hit = found.get(root)
            if hit is not None:
                hit["count"] += 1
                continue
            if len(found) >= LIMIT:
                more = True
                continue
            found[root] = {
                "kind": "chat",
                "id": root,
                "title": names[root],
                "at": int(float(row["timestamp"] or 0) * 1000),
                "count": 1,
                "text": window(text, words),
                "by": "you" if row["role"] == "user" else "bot",
                # The row, for the thread to open at, and the session it was written in.
                "row": row["id"],
                "session": session,
            }
        for hit in found.values():
            hit["before"] = _beside(conn, hit, "<", "DESC")
            hit["after"] = _beside(conn, hit, ">", "ASC")
    return list(found.values()), more


# What a person can see of a transcript, as Hermes's own search draws the line: the live rows and the
# ones a compaction put away, never an undone one or a row only the model reads.
_SEEN = """m.role IN ('user', 'assistant') AND m.content IS NOT NULL AND m.content != ''
           AND (m.active = 1 OR m.compacted = 1) AND COALESCE(m.display_kind, '') != 'hidden'"""


def _rows(conn: sqlite3.Connection, words: Sequence[str]) -> List[sqlite3.Row]:
    """The messages the index holds the words in, newest first.

    By the row's own id, which is the order they were written in, so the index is read from its end
    and stops at ``ROWS`` however many hold the words.
    """
    return conn.execute(
        f"""SELECT m.id, m.session_id, m.role, m.content, m.timestamp
            FROM messages_fts JOIN messages m ON m.id = messages_fts.rowid
            WHERE messages_fts MATCH ? AND {_SEEN}
            ORDER BY messages_fts.rowid DESC LIMIT ?""",
        (match_of(words, "{content}"), ROWS),
    ).fetchall()


def _beside(conn: sqlite3.Connection, hit: Dict[str, Any], side: str, order: str) -> Optional[Dict[str, str]]:
    """The message said before or after the one found."""
    row = conn.execute(
        f"""SELECT m.role, m.content FROM messages m
            WHERE m.session_id = ? AND m.id {side} ? AND {_SEEN} ORDER BY m.id {order} LIMIT 1""",
        (hit["session"], hit["row"]),
    ).fetchone()
    text = said(row["content"]) if row is not None else ""
    if not text:
        return None
    return {"by": "you" if row["role"] == "user" else "bot", "text": text[:TEXT_CHARS]}


# -- meetings and research


def _found(kind: str, row: Any, words: Sequence[str], lines: Iterable[Tuple[str, Any]]) -> Optional[Dict[str, Any]]:
    """A thing whose lines hold the words, with the first of them and how many there are."""
    held = [(text, at) for text, at in lines if matches(text, words)]
    if not held:
        return None
    text, at = held[0]
    return {
        "kind": kind,
        "id": row["id"],
        "title": row["title"],
        "at": row["created_at"],
        "count": len(held),
        "text": window(text, words),
        **({"second": at} if isinstance(at, (int, float)) else {}),
    }


def in_meetings(path: Path, words: Sequence[str], profile: Optional[str]) -> Tuple[List[Dict[str, Any]], bool]:
    if not path.exists():
        return [], False
    with closing(connect(path)) as conn:
        conn.row_factory = sqlite3.Row
        rows = conn.execute(
            """SELECT id, title, transcript, notes, created_at FROM meetings
               WHERE ? IS NULL OR profile = ? ORDER BY created_at DESC LIMIT ?""",
            (profile, profile, READ),
        ).fetchall()
    found = [hit for row in rows if (hit := _found("meeting", row, words, _meeting_lines(row)))]
    return found[:LIMIT], len(rows) >= READ or len(found) > LIMIT


def _meeting_lines(row: Any) -> Iterator[Tuple[str, Any]]:
    """What was said, at its second, then what the notes made of it."""
    for line in _loads(row["transcript"], []):
        if isinstance(line, dict) and isinstance(line.get("text"), str):
            yield line["text"], line.get("at")
    notes = _loads(row["notes"], {})
    if isinstance(notes.get("summary"), str):
        yield notes["summary"], None
    for section in meetings.SECTIONS:
        for item in notes.get(section) or []:
            if isinstance(item, dict) and isinstance(item.get("text"), str):
                yield item["text"], None


def in_research(path: Path, words: Sequence[str]) -> Tuple[List[Dict[str, Any]], bool]:
    if not path.exists():
        return [], False
    found: List[Dict[str, Any]] = []
    with closing(connect(path)) as conn:
        conn.row_factory = sqlite3.Row
        rows = conn.execute(
            "SELECT id, title, goal, created_at FROM research_missions ORDER BY created_at DESC LIMIT ?", (READ,)
        ).fetchall()
        for row in rows:
            hit = _found("research", row, words, _mission_lines(conn, row))
            if hit:
                found.append(hit)
    return found[:LIMIT], len(rows) >= READ or len(found) > LIMIT


def _mission_lines(conn: sqlite3.Connection, row: Any) -> Iterator[Tuple[str, Any]]:
    """What was written from a mission, then the findings under it. A finding a page quotes is one line."""
    told: Set[str] = set()
    for out in conn.execute("SELECT content FROM research_outputs WHERE mission_id = ?", (row["id"],)):
        for text in _texts(_loads(out["content"], {})):
            if text not in told:
                told.add(text)
                yield text, None
    for claim in conn.execute(
        "SELECT text FROM research_claims WHERE mission_id = ? ORDER BY at, rowid", (row["id"],)
    ):
        if claim["text"] not in told:
            told.add(claim["text"])
            yield claim["text"], None
    if row["goal"] and row["goal"] not in told:
        yield row["goal"], None


def _texts(value: Any) -> Iterator[str]:
    """Every sentence a written format holds, whatever shape the format has."""
    if isinstance(value, str):
        if " " in value.strip():
            yield value.strip()
    elif isinstance(value, dict):
        for key, inner in value.items():
            if key not in _NOT_WORDS:
                yield from _texts(inner)
    elif isinstance(value, list):
        for inner in value:
            yield from _texts(inner)


def _loads(text: Any, otherwise: Any) -> Any:
    """Kept JSON, or ``otherwise`` for what is missing or isn't the shape it should be."""
    try:
        value = json.loads(text) if text else otherwise
    except ValueError:
        return otherwise
    return value if isinstance(value, type(otherwise)) else otherwise


# -- the shelf


def in_shelf(path: Optional[Path], words: Sequence[str]) -> Tuple[List[Dict[str, Any]], bool]:
    if path is None or not path.exists():
        return [], False
    from . import shelf

    with closing(connect(path)) as conn:
        conn.row_factory = sqlite3.Row
        # The index holds stems ("heating" as "heat"), so a word still being typed can miss it: the
        # parts' own text is asked beside it, and alone where this SQLite has no FTS5.
        typed = " AND ".join("p.text LIKE ?" for _word in words[:INDEXED])
        bound: List[Any] = [f"%{word}%" for word in words[:INDEXED]]
        if shelf.has_index(conn):
            typed = f"({typed}) OR (p.item_id, p.part) IN (SELECT item_id, part FROM shelf_fts WHERE shelf_fts MATCH ?)"
            bound.append(match_of(words, "{text}"))
        rows = conn.execute(
            f"""SELECT p.item_id, p.text, i.title, i.bot, i.created_at
                FROM shelf_parts p JOIN shelf_items i ON i.id = p.item_id
                WHERE i.state IN ('ready', 'link') AND ({typed})
                ORDER BY i.created_at DESC, p.part LIMIT ?""",
            (*bound, ROWS),
        ).fetchall()
    found: Dict[str, Dict[str, Any]] = {}
    for row in rows:
        if not matches(row["text"], words):
            continue
        hit = found.setdefault(
            row["item_id"],
            {
                "kind": "shelf",
                "id": row["item_id"],
                "title": row["title"],
                "at": row["created_at"],
                "count": 0,
                "text": window(row["text"], words),
                # The shelf is the host's, so every bot on it answers the same items: whose this is.
                "bot": row["bot"],
            },
        )
        hit["count"] += 1
    return list(found.values())[:LIMIT], len(rows) >= ROWS or len(found) > LIMIT
