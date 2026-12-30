"""Wiring a plugin tool into the agents the API server builds, shared by the plugin's tools.

The API server builds its agents from a saved ``platform_toolsets.api_server``, which can leave
the plugin's toolset out, so each tool's module wraps the adapter's ``_create_agent`` to add its
definition to every agent — the same wrapper for every tool.

"""

from __future__ import annotations

import logging
from typing import Any, Callable, Dict, Iterable, Optional

logger = logging.getLogger(__name__)


def tool_schema(
    name: str, description: str, properties: Dict[str, Any], required: Iterable[str] = ()
) -> Dict[str, Any]:
    """Build one OpenAI-style function tool schema shared by plugin tools."""
    return {
        "name": name,
        "description": description,
        "parameters": {"type": "object", "properties": properties, "required": list(required)},
    }


def wire_tool(
    adapter: Any,
    tool: str,
    schema: Dict[str, Any],
    label: str,
    when: Optional[Callable[[Optional[str]], bool]] = None,
) -> bool:
    """Makes every agent the API server builds carry the tool when this profile registered it,
    since a saved ``platform_toolsets.api_server`` would otherwise leave the plugin's toolset out.

    ``when`` keeps the tool to the sessions it is for — a research mission's agent, a canvas's — and
    is asked the session the agent was built for. Without it every agent carries the tool.
    """
    original = getattr(adapter, "_create_agent", None)
    if not callable(original):
        return False

    def create_agent(*args: Any, **kwargs: Any) -> Any:
        agent = original(*args, **kwargs)
        session_id = kwargs.get("session_id") or getattr(agent, "session_id", None)
        if when is not None and not when(session_id):
            return agent
        try:
            equip_tool(agent, tool, schema)
        except Exception:
            logger.debug("gots: couldn't add the %s tool to an agent", label, exc_info=True)
        return agent

    adapter._create_agent = create_agent
    return True


def equip_tool(agent: Any, tool: str, schema: Dict[str, Any]) -> None:
    names = getattr(agent, "valid_tool_names", None)
    tools = getattr(agent, "tools", None)
    if not isinstance(tools, list) or not isinstance(names, set) or tool in names:
        return
    try:
        from tools.registry import registry
    except ImportError:
        return
    # Only where this profile loaded the plugin: anywhere else the call would be an unknown tool.
    if registry.get_entry(tool) is None:
        return
    tools.append({"type": "function", "function": schema})
    names.add(tool)


def register_tools(
    ctx: Any, schemas: Dict[str, Dict[str, Any]], handler: Callable[[str], Any], emoji: str
) -> bool:
    """Registers a family of tools with Hermes, each with the handler ``handler(name)`` makes."""
    register_tool = getattr(ctx, "register_tool", None)
    if not callable(register_tool):
        return False
    done = True
    for name, schema in schemas.items():
        try:
            if register_tool(name=name, toolset="gots", schema=schema, handler=handler(name), emoji=emoji) is False:
                done = False
        except Exception:
            logger.warning("gots: couldn't register the %s tool", name, exc_info=True)
            done = False
    return done


def trim_tools(agent: Any, off: Iterable[str]) -> None:
    """Takes the named tools out of an agent the API server built."""
    tools = getattr(agent, "tools", None)
    names = getattr(agent, "valid_tool_names", None)
    if not isinstance(tools, list) or not isinstance(names, set) or not off:
        return

    def name_of(tool: Any) -> Optional[str]:
        function = tool.get("function") if isinstance(tool, dict) else None
        return function.get("name") if isinstance(function, dict) else None

    tools[:] = [tool for tool in tools if name_of(tool) not in off]
    names.difference_update(off)


def wire_switched(
    adapter: Any, schemas: Dict[str, Dict[str, Any]], trim: Callable[[Any], None], label: str
) -> bool:
    """Gives every agent the API server builds a family of tools, then has ``trim`` take away what its
    bot's setting switched off, asked once per build."""
    if not callable(getattr(adapter, "_create_agent", None)):
        return False
    wired = all([wire_tool(adapter, name, schema, name) for name, schema in schemas.items()])
    inner = adapter._create_agent

    def create_agent(*args: Any, **kwargs: Any) -> Any:
        agent = inner(*args, **kwargs)
        try:
            trim(agent)
        except Exception:
            logger.debug("gots: couldn't trim an agent's %s tools", label, exc_info=True)
        return agent

    adapter._create_agent = create_agent
    return wired
