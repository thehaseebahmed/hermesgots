"""Finding core's live-subagent registry where a host keeps it.

Hermes main keeps the registry at ``agent/subagents/registry.py`` and the latest release at
``tools/delegate_tool_registry.py``; the plugin resolves it lazily, main's home first. These cases
put a real package tree on ``sys.path`` and take both homes out of ``sys.modules``, so the plugin
imports the module rather than reading a fixture planted under its name.

The read and the stop ask for the same pair of names (``_active_subagents`` and
``interrupt_subagent``), so one module answers for a host. A case that puts the child in the
release's home and leaves main's empty pins which home answers: a resolver that tried the release
first would find the child where this one reads nothing.

Run: python3 -m unittest plugin.tests.test_delegation_registry -v
"""

from __future__ import annotations

import sqlite3
import sys
import tempfile
import unittest
from contextlib import contextmanager
from importlib import import_module
from pathlib import Path
from typing import Dict, Iterator

from plugin import delegation

# The two package trees the registry's homes stand in. A case clears both from ``sys.modules`` so a
# Hermes installed on the machine running the suite cannot answer for the fixture.
TREES = ("agent", "tools")


def _under(name: str, trees: tuple[str, ...]) -> bool:
    """Whether ``name`` is one of ``trees``, or a module anywhere below it."""
    return any(name == tree or name.startswith(f"{tree}.") for tree in trees)


@contextmanager
def _imports_only_from(folder: Path) -> Iterator[None]:
    """Makes ``folder`` the only place the registry's packages can come from, for the block.

    Both trees are taken out of ``sys.modules`` first and every name touched is put back afterwards,
    whether or not it had been imported before; ``sys.path`` is restored whole. A case can therefore
    put a package tree on disk and know the import really runs — and leaves the process as it found
    it.
    """
    saved = {name: module for name, module in sys.modules.items() if _under(name, TREES)}
    for name in saved:
        del sys.modules[name]
    saved_path = list(sys.path)
    sys.path.insert(0, str(folder))
    try:
        yield
    finally:
        sys.path[:] = saved_path
        for name in [name for name in sys.modules if _under(name, TREES)]:
            del sys.modules[name]
        sys.modules.update(saved)


def _write_home(folder: Path, home: str, source: str) -> None:
    """Writes the module ``home`` names under ``folder``, with a package for every part above it."""
    parts = home.split(".")
    for depth in range(1, len(parts)):
        package = folder.joinpath(*parts[:depth])
        package.mkdir(parents=True, exist_ok=True)
        (package / "__init__.py").touch()
    (folder.joinpath(*parts)).with_suffix(".py").write_text(source, encoding="utf-8")


def _home_source(children: Dict[str, str]) -> str:
    """A registry module's source: child session id -> the conversation that dispatched it."""
    records = ",\n".join(
        f'    "sa-{child}": {{"agent": SimpleNamespace(session_id="{child}"), '
        f'"owner_agent_session_id": "{owner}"}}'
        for child, owner in children.items()
    )
    return (
        "from types import SimpleNamespace\n\n"
        f"_active_subagents = {{\n{records}\n}}\n\n"
        "def interrupt_subagent(agent_id):\n"
        "    return agent_id in _active_subagents\n"
    )


class RegistryImportTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.home = Path(self.tmp.name)
        self.lib = Path(tempfile.mkdtemp(dir=self.home))
        self.conn = sqlite3.connect(self.home / "state.db")
        self.addCleanup(self.conn.close)
        self.conn.execute(
            "CREATE TABLE sessions (id TEXT PRIMARY KEY, model TEXT, model_config TEXT, parent_session_id TEXT,"
            " started_at REAL, ended_at REAL, end_reason TEXT, tool_call_count INTEGER DEFAULT 0)"
        )
        self.conn.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT)")
        self.clock = 0.0
        # Both once-per-process notices are the host's state: a case starts from a process that has
        # said neither, and leaves whatever was there before it.
        self.reported = getattr(delegation, "_registry_homes_reported", None)
        delegation._registry_homes_reported = False
        self.addCleanup(setattr, delegation, "_registry_homes_reported", self.reported)
        self.broken = set(getattr(delegation, "_broken_registry_homes", ()))
        delegation._broken_registry_homes = set()
        self.addCleanup(setattr, delegation, "_broken_registry_homes", self.broken)

    def session(self, sid: str, parent: str | None = None, *, delegate_from: str | None = None) -> None:
        self.clock += 1
        config = f'{{"_delegate_from": "{delegate_from}"}}' if delegate_from else None
        self.conn.execute(
            "INSERT INTO sessions VALUES (?, 'm', ?, ?, ?, NULL, NULL, 0)",
            (sid, config, parent, self.clock),
        )
        self.conn.commit()

    def test_a_core_only_at_main_s_home_is_imported_and_reads_running(self) -> None:
        # Neither candidate is loaded, and only Hermes main's home is on the path: the plugin has
        # to import it, not read a fixture that a real install left behind.
        self.session("s")
        self.session("c1", "s", delegate_from="s")
        _write_home(self.lib, "agent.subagents.registry", _home_source({"c1": "s"}))
        with _imports_only_from(self.lib):
            self.assertNotIn("agent.subagents.registry", sys.modules)
            self.assertNotIn("tools.delegate_tool_registry", sys.modules)
            self.assertEqual(delegation.children(self.home, "s", set())[0]["status"], "running")
            self.assertIn("agent.subagents.registry", sys.modules)
        self.assertNotIn("agent.subagents.registry", sys.modules)
        self.assertNotIn("agent", sys.modules)

    def test_both_homes_importable_reads_main_s_home_first(self) -> None:
        # A half-upgraded tree: main's home is present and empty, the old one still holds the
        # child. Reading main's is what this pins — a resolver that tried the release first would
        # find the child this one does not.
        self.session("s")
        self.session("c1", "s", delegate_from="s")
        _write_home(self.lib, "agent.subagents.registry", _home_source({}))
        _write_home(self.lib, "tools.delegate_tool_registry", _home_source({"c1": "s"}))
        with self.assertLogs("plugin.delegation", level="WARNING") as logged:
            with _imports_only_from(self.lib):
                release = import_module("tools.delegate_tool_registry")
                self.assertEqual(list(release._active_subagents), ["sa-c1"])
                self.assertEqual(
                    delegation._registry_module("_active_subagents", "interrupt_subagent").__name__,
                    "agent.subagents.registry",
                    "Hermes main's home answers when both are importable",
                )
                self.assertEqual(delegation._live_subagents(), {})
        said = "\n".join(logged.output)
        self.assertIn("agent.subagents.registry and tools.delegate_tool_registry", said)
        self.assertIn("reading agent.subagents.registry", said)
        self.assertNotIn("agent", sys.modules)
        self.assertNotIn("tools", sys.modules)

    def test_a_broken_first_home_falls_through_and_warns_once(self) -> None:
        # Main's module raises a real ModuleNotFoundError for a dependency of its own, which is a
        # broken install rather than an absent home: the release's home answers, and the broken
        # one is reported once however often the app polls.
        self.session("s")
        self.session("c1", "s", delegate_from="s")
        _write_home(self.lib, "agent.subagents.registry", "import gots_missing_dependency_for_the_test\n")
        _write_home(self.lib, "tools.delegate_tool_registry", _home_source({"c1": "s"}))
        with self.assertLogs("plugin.delegation", level="WARNING") as logged:
            with _imports_only_from(self.lib):
                first = delegation._live_subagents()
                second = delegation._live_subagents()
        self.assertEqual(first, {"c1": delegation.LiveSubagent(agent="sa-c1", parent="s")})
        self.assertEqual(second, first)
        warnings = [line for line in logged.output if "couldn't read agent.subagents.registry" in line]
        self.assertEqual(len(warnings), 1, "a broken home is reported once per process")
        self.assertNotIn("agent", sys.modules)


if __name__ == "__main__":
    unittest.main()
