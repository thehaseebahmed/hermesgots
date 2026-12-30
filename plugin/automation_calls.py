"""What an automation's step reaches on this host: a bot's MCP servers and its built-in tools.

Every call runs in the owning bot's profile scope and with the session bound as an unattended platform.
The binding is what makes Hermes refuse a dangerous command: with no session bound at all it finds
nobody to ask and no rule against it, and runs the command. So a host this can't bind on calls nothing.
"""

from __future__ import annotations

import contextvars
import json
import logging
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, TypeVar

from . import config_keys, mcp
from .profile_scope import current_home_key, home_key, profile_scope

logger = logging.getLogger(__name__)

T = TypeVar("T")

# One of the platforms Hermes's approval gate treats as having nobody to answer it.
UNATTENDED_PLATFORM = "api_server"
SESSION_PREFIX = "automation-"
MCP_TIMEOUT_S = 600
ALLOW_LIST_KEY = "plugins.entries.gots.mcp_allowlist"

_DISCOVER = {"discover": ("tools.mcp_tool_discovery", "discover_mcp_tools")}
_BUILT_IN = {
    "call": ("tools.calls", "handle_function_call"),
    "definitions": ("tools.schemas", "get_tool_definitions"),
    "toolsets": ("tools.toolsets", "_get_platform_tools"),
    "config": ("hermes_cli.config", "load_config"),
}
# Hermes answers these four from a live chat's own loop, so a step has nothing to call.
CHAT_ONLY = frozenset({"todo_list", "memory", "session_search", "delegate_task"})

_contexts: Dict[str, Any] = {}


class StepFailed(Exception):
    """A step that didn't work, in the words the run shows."""


def register(ctx: Any) -> None:
    """Keeps each profile's own plugin context: Hermes allows MCP servers per profile."""
    key = current_home_key()
    if key is not None:
        _contexts[key] = ctx


def allowed_servers(home: Path) -> List[str]:
    entry: Any = config_keys.load(home / "config.yaml", strict=True)
    for part in ALLOW_LIST_KEY.split("."):
        entry = entry.get(part) if isinstance(entry, dict) else None
    return [str(one) for one in entry] if isinstance(entry, list) else []


def allow_servers(home: Path, servers: List[str]) -> None:
    config_keys.write(home / "config.yaml", ALLOW_LIST_KEY, servers)


def unattended(call_id: str, work: Callable[[], T]) -> T:
    """``work()`` in a context of its own, bound as a session nobody can answer for."""

    def bound() -> T:
        try:
            from gateway.session_context import get_session_env, set_session_vars

            session = SESSION_PREFIX + call_id
            set_session_vars(platform=UNATTENDED_PLATFORM, session_id=session, session_key=session)
            held = get_session_env("HERMES_SESSION_PLATFORM", "")
        except Exception as error:
            raise StepFailed("This host can't run a tool with nobody present.") from error
        if held != UNATTENDED_PLATFORM:
            raise StepFailed("This host can't run a tool with nobody present.")
        return work()

    return contextvars.copy_context().run(bound)


def call(home: Path, step: Dict[str, Any], arguments: Dict[str, Any], call_id: str) -> Any:
    """What a tool step's tool answers, or ``StepFailed``. Blocking."""

    def work() -> Any:
        with profile_scope(home):
            if step["source"] == "mcp":
                return _call_server(home, step["server"], step["tool"], arguments)
            return _call_built_in(step["tool"], arguments, call_id)

    try:
        return unattended(call_id, work)
    except StepFailed:
        raise
    except mcp.McpError as error:
        raise StepFailed(str(error)) from error
    except Exception as error:
        logger.warning("gots: an automation's tool call failed", exc_info=True)
        raise StepFailed(str(error) or type(error).__name__) from error


def _call_server(home: Path, server: str, tool: str, arguments: Dict[str, Any]) -> Any:
    ctx = _contexts.get(home_key(home))
    if ctx is None or not callable(getattr(ctx, "call_mcp", None)):
        raise StepFailed("Gots isn't running on this bot, so its MCP servers can't be reached.")
    # A call never connects a server, and a bot nobody has talked to since the host started has none up.
    mcp._load(_DISCOVER)["discover"]([server])
    answer = ctx.call_mcp(server, tool, arguments, timeout=MCP_TIMEOUT_S)
    if not answer.get("ok"):
        raise StepFailed(_words(answer.get("error")))
    return answer.get("structuredContent", answer.get("result"))


def built_in_tools() -> List[Dict[str, Any]]:
    """The scoped bot's own tools as Hermes hands them to its model, MCP servers' left out."""
    hermes = mcp._load(_BUILT_IN)
    toolsets = hermes["toolsets"](hermes["config"](), UNATTENDED_PLATFORM, include_default_mcp_servers=False)
    found = hermes["definitions"](
        enabled_toolsets=sorted(toolsets), quiet_mode=True, skip_tool_search_assembly=True
    )
    tools = [one.get("function") or {} for one in found]
    return [
        one
        for one in tools
        if one.get("name") and one["name"] not in CHAT_ONLY and not one["name"].startswith("mcp__")
    ]


def _call_built_in(tool: str, arguments: Dict[str, Any], call_id: str) -> Any:
    names = [one["name"] for one in built_in_tools()]
    if tool not in names:
        raise StepFailed(f"This bot doesn't have {tool} switched on.")
    session = SESSION_PREFIX + call_id
    raw = mcp._load(_BUILT_IN)["call"](
        tool, arguments, task_id=session, session_id=session, enabled_tools=names
    )
    answer = _read(raw)
    if isinstance(answer, dict) and answer.get("error"):
        raise StepFailed(_words(answer["error"]))
    return answer


def _read(raw: Any) -> Any:
    if not isinstance(raw, str):
        return raw
    try:
        return json.loads(raw)
    except ValueError:
        return raw


def _words(error: Optional[Any]) -> str:
    if isinstance(error, str) and error.strip():
        return error.strip()
    return json.dumps(error) if error else "The tool failed and didn't say why."
