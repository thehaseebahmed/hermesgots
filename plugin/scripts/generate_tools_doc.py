"""Generates docs/wiki/plugin-tools.md: every tool the plugin registers in Hermes's ``gots`` toolset,
with the description each tool's own schema gives, so the tools a bot gets are readable in one place
without reading every module. Run it from the repo root:

    python3 plugin/scripts/generate_tools_doc.py

The generator calls each tool module's own ``register`` with a recording context, so a tool that
is registered is documented and a tool that is renamed or removed leaves the page. The Tools doc
workflow (``.github/workflows/tools-doc.yml``) runs it when a tool module changes and opens a pull
request when the doc moves. Because that workflow only runs on ``main``,
``plugin/tests/test_tools_doc.py`` holds the checked-in doc to what ``build()`` writes, so a tool
module that changes fails the tests of the branch that moved it rather than the workflow later.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any, Dict, List, Tuple

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from plugin import (  # noqa: E402
    agents,
    browse_tools,
    canvases,
    continuous_talk,
    library,
    mcp_bridge,
    phone_tools,
    research,
    shelf,
    ship,
    takes,
    webbridge_tools,
)


class _Recorder:
    """The plugin context as far as registering tools reaches: it keeps each registration."""

    def __init__(self) -> None:
        self.tools: List[Dict[str, Any]] = []

    def register_tool(self, **kwargs: Any) -> bool:
        self.tools.append(kwargs)
        return True


# One section per family of tools, in the order a reader looks for them. Every module that calls
# register_tool or register_tools is named here; a test compares the two lists.
FAMILIES: List[Tuple[str, str, List[Any]]] = [
    (
        "Pull requests and library",
        "The tools that ship a project session's work and file the files it makes. "
        "`pull_request` and `library_add` are on every bot; a canvas's session is refused both, "
        "and a plan-mode session refuses anything that changes files.",
        [ship, library],
    ),
    (
        "Agents",
        "Hand a message to another agent: a sibling bot on the same host, a Hermes bot on another "
        "host, an A2A agent or a configured external agent (Claude, ChatGPT and the like).",
        [agents],
    ),
    (
        "Canvas",
        "`canvas_list`, `canvas_data_read` and `canvas_data_write` are on every bot. "
        "`canvas_write`, `canvas_edit`, `canvas_read` and the four widget tools are given only in "
        "the canvas's own session; `canvas_memory` and `canvas_plan` only in a canvas build's "
        "session.",
        [canvases],
    ),
    (
        "Shelf",
        "Save a link, a file or a note for later, search what's saved, and read or update an "
        "item. The shelf is one list shared by every bot on the host.",
        [shelf],
    ),
    (
        "Browse",
        "Work in the user's own Chrome, one tab at a time, with the user's sign-ins. A bot gets "
        "these when its browser setting is browse; the tools are refused while the user holds a "
        "tab.",
        [browse_tools],
    ),
    (
        "WebBridge",
        "Work in the user's own signed-in Chrome through Kimi WebBridge. A bot gets these when "
        "its browser setting is WebBridge; `webbridge_eval`, `webbridge_cdp`, `webbridge_network` "
        "and `webbridge_screenshot` need the bot's scripts setting on, and the tools are refused "
        "while the user holds the browser.",
        [webbridge_tools],
    ),
    (
        "Phone",
        "Work a paired Android phone. A bot gets these only where a phone is paired, and they are "
        "refused while the user holds the phone in the app.",
        [phone_tools],
    ),
    (
        "Research",
        "Only a research mission's agent is given `claim_add`, to record claims with the passages "
        "that support them.",
        [research],
    ),
    (
        "Calls and takes",
        "`talk_manage` is given only in the session of an active call; `charm_todo_add` only in "
        "the one chat a take's add runs in.",
        [continuous_talk, takes],
    ),
]

HEADER = """# Plugin tools

> Generated file — do not edit. Regenerate with `python3 plugin/scripts/generate_tools_doc.py`
> (the Tools doc workflow runs it whenever a tool module changes and opens a pull request when the
> doc moves, and `plugin/tests/test_tools_doc.py` holds it to the generator on every pull request).

The Gots plugin gives a bot these tools, all in Hermes's `gots` toolset. Each row's description is
the tool's own schema text — what the bot's model reads — so it says what the tool does and how to
call it. Which bot gets which tool depends on the bot and the chat; each section says when.

[Plugin reference](plugin-reference.md) lists the web addresses the plugin answers instead.
"""


def _cell(text: str) -> str:
    """One table cell: one line, pipes escaped."""
    return " ".join(str(text).split()).replace("|", "\\|")


def _register(module: Any) -> List[Dict[str, Any]]:
    recorder = _Recorder()
    module.register(recorder)
    return recorder.tools


def _section(title: str, note: str, modules: List[Any]) -> str:
    rows = []
    for module in modules:
        for tool in _register(module):
            rows.append((tool, module))
    if not rows:
        return ""
    lines = [f"## {title}", "", note, "", "| Tool | What it does |", "| --- | --- |"]
    for tool, _module in rows:
        description = _cell(tool["schema"].get("description") or "")
        lines.append(f"| `{tool['name']}` | {description} |")
    return "\n".join(lines)


def _mcp_section() -> str:
    lines = [
        "## Tools other agents can call",
        "",
        "The plugin also serves an inbound MCP server at `POST peers/mcp`, so another agent can "
        "talk to this bot. That endpoint exposes these tools:",
        "",
        "| Tool | What it does |",
        "| --- | --- |",
    ]
    for tool in mcp_bridge.TOOLS:
        lines.append(f"| `{tool['name']}` | {_cell(tool.get('description') or '')} |")
    return "\n".join(lines)


FOOTER = """## Hermes's own tools the plugin wires

The plugin also makes two of Hermes's own tools directly available to every API-server agent:
`todo_list`, from Hermes's `tools.todo_tool`, and `clarify`, so a bot can keep a to-do list and
ask the user a question from the app. Their definitions come from Hermes, not this plugin, so they
are not listed above."""


def build() -> str:
    parts = [HEADER.rstrip()]
    for title, note, modules in FAMILIES:
        text = _section(title, note, modules)
        if text:
            parts.append(text)
    parts.append(_mcp_section())
    parts.append(FOOTER)
    return "\n\n".join(parts) + "\n"


if __name__ == "__main__":
    if "--stdout" in sys.argv:
        sys.stdout.write(build())
    else:
        out = ROOT / "docs" / "wiki" / "plugin-tools.md"
        out.write_text(build(), encoding="utf-8")
        print(f"wrote {out}")
