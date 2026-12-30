"""Each Gots chat's todo list: the agent's own plan, as its ``todo_list`` tool last wrote it.

Hermes keeps the list in memory on the agent and rebuilds it from the transcript, where every call's
result is stored as a tool row (flushed after each tool round, so mid-turn too). The run stream only
carries a 500-character preview of that result, so the plugin reads the full one from the transcript,
pairing it with its call the way Hermes's own restore does, so a bare tool row can't forge a list.
"""

from __future__ import annotations

import json
import logging
import sqlite3
from contextlib import closing
from pathlib import Path
from typing import Any, Dict, List, Optional

logger = logging.getLogger(__name__)

TOOL = "todo_list"
_definition: Any = None  # the tool's definition, looked up once; False when Hermes has none

STATUSES = ("pending", "in_progress", "completed", "cancelled")
MAX_ITEMS = 256
MAX_CONTENT_CHARS = 4000
# Hermes skips bigger results when it restores a list (MAX_TODO_RESULT_CHARS).
MAX_RESULT_CHARS = 512_000
TOOL_NAMES = ("todo_list", "todo")
# The name a deferred tool call keeps in the transcript when the bridge runs it (Hermes's own
# `is_todo_tool_call` peels it the same way): a bridged todo write is stored under this name.
BRIDGE_TOOL = "tool_call"
# How deep a subtask may indent, the same cap the app draws with.
MAX_DEPTH = 3


def _call_id(tool_call: Any) -> Optional[str]:
    if not isinstance(tool_call, dict):
        return None
    value = tool_call.get("id") or tool_call.get("call_id")
    return value if isinstance(value, str) and value else None


def _is_todo_call(tool_call: Any) -> bool:
    try:
        from tools.todo_tool import is_todo_tool_call
    except ImportError:
        function = tool_call.get("function") if isinstance(tool_call, dict) else None
        return isinstance(function, dict) and function.get("name") in TOOL_NAMES
    try:
        return bool(is_todo_tool_call(tool_call))
    except Exception:
        return False


def _answers_todo_call(history: List[Dict[str, Any]], index: int) -> bool:
    call_id = history[index].get("tool_call_id")
    if not call_id:
        return False
    for prior in reversed(history[:index]):
        role = prior.get("role")
        if role == "assistant":
            calls = prior.get("tool_calls")
            return isinstance(calls, list) and any(
                _call_id(call) == call_id and _is_todo_call(call) for call in calls
            )
        if role in ("user", "system"):
            return False
    return False


def _items(raw: List[Any]) -> List[Dict[str, str]]:
    items: List[Dict[str, str]] = []
    for entry in raw:
        if not isinstance(entry, dict):
            continue
        item_id, content, status = entry.get("id"), entry.get("content"), entry.get("status")
        if not isinstance(item_id, (str, int)) or not isinstance(content, str) or status not in STATUSES:
            continue
        item = {"id": str(item_id), "content": content[:MAX_CONTENT_CHARS], "status": status}
        parent = entry.get("parent")
        if isinstance(parent, (str, int)) and str(parent):
            item["parent"] = str(parent)
        items.append(item)
        if len(items) >= MAX_ITEMS:
            break
    depth_of(items)
    return items


def depth_of(items: List[Dict[str, Any]]) -> None:
    """How far each item sits under its parents, in place.

    A subtask indents by it, so it is the host's to state: the app draws the list it is given. A parent
    that isn't in the list, or a loop, stops at the root, and nothing indents past ``MAX_DEPTH``.
    """
    parents = {item["id"]: item.get("parent") for item in items}
    for item in items:
        depth = 0
        seen = {item["id"]}
        parent = item.get("parent")
        while parent and parent in parents and parent not in seen and depth < MAX_DEPTH:
            seen.add(parent)
            depth += 1
            parent = parents[parent]
        item["depth"] = depth


def progress_of(items: List[Dict[str, Any]]) -> Dict[str, int]:
    """The list's own progress: how many are done of those that still count, as the app shows it.

    A cancelled item is not work any more, so it leaves both numbers.
    """
    counted = [item for item in items if item.get("status") != "cancelled"]
    return {
        "done": len([item for item in counted if item.get("status") == "completed"]),
        "total": len(counted),
    }


def read(db: Any, session_id: str) -> Optional[Dict[str, Any]]:
    """The newest todo list in the session and the ones it was compressed from, or None."""
    load = getattr(db, "get_messages_as_conversation", None)
    if not callable(load):
        return None
    try:
        history = load(session_id, include_ancestors=True)
    except Exception:
        logger.debug("gots: couldn't load session %s", session_id, exc_info=True)
        return None
    for index in range(len(history) - 1, -1, -1):
        message = history[index]
        content = message.get("content")
        if message.get("role") != "tool" or not isinstance(content, str):
            continue
        if len(content) > MAX_RESULT_CHARS or '"todos"' not in content:
            continue
        if not _answers_todo_call(history, index):
            continue
        try:
            data = json.loads(content)
        except ValueError:
            continue
        if not isinstance(data, dict) or not isinstance(data.get("todos"), list):
            continue
        revision = data.get("revision")
        items = _items(data["todos"])
        return {
            "revision": revision if isinstance(revision, int) and revision >= 0 else 0,
            "todos": items,
            "progress": progress_of(items),
        }
    return None


# The chat's own lineage, newest answer first: a list written before a compaction lives in the
# parent, so the walk matters. A few rows rather than one, so a result the reader can't make sense of
# is walked past the way ``read`` walks past it.
_NEWEST_LISTS_SQL = """
    WITH RECURSIVE chain(id) AS (
        SELECT ?
        UNION
        SELECT parent.id
          FROM chain
          JOIN sessions child ON child.id = chain.id
          JOIN sessions parent ON parent.id = child.parent_session_id
         WHERE parent.end_reason = 'compression'
    )
    SELECT content, tool_name FROM messages
     WHERE session_id IN (SELECT id FROM chain)
       AND role = 'tool' AND tool_name IN (?, ?, ?)
       AND length(content) <= ?
     ORDER BY id DESC LIMIT 20
"""


def list_is_empty(content: Any) -> Optional[bool]:
    """Whether a todo result holds no items, or None when it can't be read.

    The one reader of the shape, so a stored row and a call's own result agree on what an empty list
    is — and so the reminder's existence check and a write's answer can't disagree about it.
    """
    data: Any = content
    if isinstance(content, str):
        try:
            data = json.loads(content)
        except ValueError:
            return None
    if not isinstance(data, dict):
        return None
    entries = data.get("todos")
    return None if not isinstance(entries, list) else not entries


def _is_todo_row(row: Any) -> bool:
    """Whether a stored row is a todo write.

    The tool's own names, or the bridge's name over a payload only the todo tool writes: a call that
    came through ``tool_call`` keeps that name in the transcript, and its answer is the one carrying a
    revision beside its list, so a chat planned on a host with no direct tool still counts.
    """
    name = row["tool_name"]
    if name in TOOL_NAMES:
        return True
    if name != BRIDGE_TOOL:
        return False
    try:
        data = json.loads(row["content"])
    except (TypeError, ValueError):
        return False
    return isinstance(data, dict) and isinstance(data.get("revision"), int)


def has_list(home: Path, session_id: str) -> Optional[bool]:
    """Whether the chat has a list at all, read straight out of the profile's ``state.db``; None when
    the store couldn't be read.

    The hook that keeps a long run's list current (``progress.py``) runs inside Hermes's tool loop,
    where the ``SessionDB`` the todos route reads through is out of reach, so this asks the store the
    same question ``read`` asks: the newest todo result in the chat's lineage it can read, empty when
    the list was cleared. Pairing is skipped on purpose — a row that forges a list buys one ask to
    write it.

    None is "nobody could look", so the caller can ask again rather than remember a verdict about a
    transcript it never saw.
    """
    from . import sessions

    conn = sessions._open_state(home)
    if conn is None:
        return None
    try:
        with closing(conn):
            rows = conn.execute(
                _NEWEST_LISTS_SQL,
                (session_id, *TOOL_NAMES, BRIDGE_TOOL, MAX_RESULT_CHARS),
            ).fetchall()
    except sqlite3.Error:
        logger.debug("gots: couldn't read %s's newest list", session_id, exc_info=True)
        return None
    for row in rows:
        if not _is_todo_row(row):
            continue
        empty = list_is_empty(row["content"])
        if empty is not None:
            return not empty
    return False


def wire(adapter: Any) -> bool:
    """Makes every agent the adapter builds carry ``todo_list`` as a direct tool. Hermes defers it
    behind ``tool_search`` by default, and a saved ``platform_toolsets.api_server`` without ``todo``
    leaves it out of reach even there, so the agent reports it unavailable. False when this Hermes
    has no ``_create_agent`` seam."""
    original = getattr(adapter, "_create_agent", None)
    if not callable(original):
        logger.warning("gots: this Hermes has no _create_agent; the todo_list tool may be missing")
        return False

    def create_agent(*args: Any, **kwargs: Any) -> Any:
        agent = original(*args, **kwargs)
        try:
            equip(agent)
        except Exception:
            logger.debug("gots: couldn't add the todo_list tool to an agent", exc_info=True)
        return agent

    adapter._create_agent = create_agent
    return True


def equip(agent: Any) -> None:
    """Adds the tool's definition and name to one agent that doesn't have it."""
    names = getattr(agent, "valid_tool_names", None)
    tools = getattr(agent, "tools", None)
    if not isinstance(tools, list) or not isinstance(names, set) or TOOL in names:
        return
    definition = tool_definition()
    if definition:
        tools.append(definition)
        names.add(TOOL)


def tool_definition() -> Optional[Dict[str, Any]]:
    """The tool's definition as Hermes sends it."""
    global _definition
    if _definition is None:
        try:
            from tools.todo_tool import TODO_SCHEMA

            _definition = {"type": "function", "function": TODO_SCHEMA}
        except Exception:
            logger.debug("gots: no todo_list tool definition", exc_info=True)
            _definition = False
    return _definition or None
