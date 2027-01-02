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
from typing import Any, Callable, Dict, List, Mapping, Optional, TypeVar

from . import config_keys, link, mcp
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
# These need a live chat: Hermes answers the first four from its loop, and the rest wait for its user.
CHAT_ONLY = frozenset(
    {"todo_list", "memory", "session_search", "delegate_task", "clarify", "manage_connections"}
)

_contexts: Dict[str, Any] = {}


class StepFailed(Exception):
    """A step that didn't work, in the words the run shows."""


def register(ctx: Any) -> None:
    """Keeps each profile's own plugin context: Hermes allows MCP servers per profile."""
    key = current_home_key()
    if key is not None:
        _contexts[key] = ctx


def allowed_servers(home: Path) -> List[str]:
    """The MCP servers a bot lets this plugin call, from the file itself: Hermes's reader answers a
    file it can't parse with an empty configuration, and a grant would be taken for gone."""
    import yaml  # type: ignore[import-untyped]

    try:
        entry: Any = yaml.safe_load((home / "config.yaml").read_text(encoding="utf-8"))
    except FileNotFoundError:
        return []
    except (OSError, ValueError, yaml.YAMLError) as error:
        raise mcp.McpError(f"Couldn't read {link.profile_name(home)}'s config.yaml. Fix it, then try again.", 409) from error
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
    _connect(server)
    # Hermes checks the server against the allow list but not the tool against the ones the user left out.
    if tool not in [one["name"] for one in mcp.tool_schemas(None, server) or []]:
        raise StepFailed(f"{server} doesn't offer {tool} to this bot.")
    answer = ctx.call_mcp(server, tool, arguments, timeout=MCP_TIMEOUT_S)
    if not answer.get("ok"):
        raise StepFailed(_words(answer.get("error")))
    structured = answer.get("structuredContent")
    # The MCP SDK wraps anything but an object as {"result": …}, which no step should have to unwrap.
    if isinstance(structured, dict):
        return structured["result"] if set(structured) == {"result"} else structured
    return _read(answer.get("result"))


def _connect(server: str) -> None:
    """Brings the scoped bot's server up: a call never does, and a bot nobody has talked to has none up."""
    mcp._load(_DISCOVER)["discover"]([server])


def catalogue(bots: Mapping[str, Path]) -> List[Dict[str, Any]]:
    """Every tool a step can use, by bot: its switched-on MCP servers', then its built-in ones.
    Connects nothing, so a server Hermes never read says so. Blocking."""
    return [{"bot": bot, "name": link.display_name_of(home) or bot, "groups": _groups(home)} for bot, home in bots.items()]


def read_tools(bots: Mapping[str, Path], bot: str, server: str) -> Dict[str, Any]:
    """Connects one server and answers its group as it then stands. Blocking, for as long as that takes."""
    with profile_scope(bots[bot]):
        row = next((one for one in mcp.read(None) if one["name"] == server and one["enabled"]), None)
        if row is None:
            raise mcp.McpError("This bot doesn't have that server switched on.", 404)
        _connect(server)
        group = _server_group(server)
    if group["state"] == "not_read":
        return {**group, "state": "failed", "reason": "It didn't answer."}
    return group


def _groups(home: Path) -> List[Dict[str, Any]]:
    groups: List[Dict[str, Any]] = []
    with profile_scope(home):
        try:
            for row in mcp.read(None):
                if row["enabled"]:
                    groups.append(_server_group(row["name"], row.get("reason") if row["state"] == "failed" else None))
        except mcp.McpError:
            logger.info("gots: couldn't list a bot's MCP servers for its automations", exc_info=True)
        try:
            tools = [_tool(one["name"], one.get("description"), one.get("parameters")) for one in built_in_tools()]
            groups.append({"source": "builtin", "label": "Built in", "state": "ready", "tools": tools})
        except Exception:
            logger.warning("gots: couldn't list a bot's built-in tools", exc_info=True)
    return groups


def _server_group(server: str, reason: Optional[str] = None) -> Dict[str, Any]:
    found = mcp.tool_schemas(None, server)
    state = "ready" if found is not None else "failed" if reason else "not_read"
    group = {"source": "mcp", "server": server, "label": server, "state": state, "tools": found or []}
    return {**group, "reason": reason} if state == "failed" else group


def _tool(name: str, description: Any, schema: Any) -> Dict[str, Any]:
    return {
        "name": name,
        "description": description if isinstance(description, str) else "",
        "schema": schema if isinstance(schema, dict) else {},
    }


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
