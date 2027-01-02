"""The tools doc is what the generator writes, checked where every pull request runs.

`docs/wiki/plugin-tools.md` is a build artefact of the plugin's tool modules, but the workflow that
regenerates it runs on `main` and only when a tool module changes — so a module whose schema moves
breaks the workflow where no branch's own gates look. The same comparison, run with the plugin's
own tests, fails on the branch that moved the module. A second case keeps the generator's list of
tool modules honest: a new module that registers tools without a family here would otherwise be
left out of the page with every test still green.

Run: python3 -m unittest plugin.tests.test_tools_doc -v
"""

from __future__ import annotations

import importlib.util
import re
import subprocess
import sys
import unittest
from pathlib import Path
from types import ModuleType

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "plugin" / "scripts" / "generate_tools_doc.py"
DOC = ROOT / "docs" / "wiki" / "plugin-tools.md"

_TOOL_ROW = re.compile(r"^\| `([a-z0-9_]+)` \| (.+) \|$", re.M)
_REGISTERS = re.compile(r"\bregister_tools?\s*\(|[\"']register_tool[\"']")


def _generator() -> ModuleType:
    """The generator as a module, loaded by path: it is a script, not an importable module."""
    spec = importlib.util.spec_from_file_location("generate_tools_doc", SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _tool_modules() -> set[str]:
    """Every plugin module that registers tools, named by its module file's stem."""
    found = set()
    for path in (ROOT / "plugin").glob("*.py"):
        if path.name == "tools_common.py":
            continue
        if _REGISTERS.search(path.read_text(encoding="utf-8")):
            found.add(path.stem)
    return found


class ToolsDocTest(unittest.TestCase):
    def test_the_doc_is_what_the_generator_writes(self):
        result = subprocess.run(
            [sys.executable, str(SCRIPT), "--stdout"],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=True,
        )
        self.assertEqual(
            result.stdout,
            DOC.read_text(encoding="utf-8"),
            "docs/wiki/plugin-tools.md is stale: run python3 plugin/scripts/generate_tools_doc.py",
        )

    def test_every_module_that_registers_tools_has_a_section(self):
        module = _generator()
        listed = {
            tool_module.__name__.rsplit(".", 1)[-1]
            for _title, _note, modules in module.FAMILIES
            for tool_module in modules
        }
        self.assertEqual(listed, _tool_modules())

    def test_every_tool_row_has_one_name_and_a_description(self):
        rows = _TOOL_ROW.findall(DOC.read_text(encoding="utf-8"))
        names = [name for name, _description in rows]
        self.assertEqual(len(names), len(set(names)))
        self.assertTrue(all(description.strip() for _name, description in rows))


if __name__ == "__main__":
    unittest.main()
