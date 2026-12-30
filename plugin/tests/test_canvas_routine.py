"""The routine block every canvas copies (ADR 0357): its example is one a host and Hermes would take."""

from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

from plugin import canvases, routines

SKILL = Path(canvases.__file__).parent / "skills" / "canvas-craft"
GUIDE = Path(canvases.__file__).parent / "canvas" / "prompt.txt"


class RoutineBlockTest(unittest.TestCase):
    def setUp(self) -> None:
        self.text = (SKILL / "routine.md").read_text(encoding="utf-8")
        found = re.search(r"```html\n(.*?)```", self.text, re.S)
        assert found
        self.block = found.group(1)
        declared = re.search(
            r'<script type="application/json" id="gots-routine">(.*?)</script>', self.block, re.S
        )
        assert declared
        self.routine = json.loads(declared.group(1))

    def test_the_guide_and_the_skill_send_a_build_to_it(self) -> None:
        self.assertIn("`routine.md`", GUIDE.read_text(encoding="utf-8"))
        self.assertIn("`routine.md`", (SKILL / "SKILL.md").read_text(encoding="utf-8"))

    def test_a_page_holding_the_block_passes_the_scan(self) -> None:
        canvases.scan(
            '<!doctype html><html lang="en"><head><title>Paper</title>'
            '<meta name="viewport" content="width=device-width"></head><body>'
            f"{self.block}</body></html>"
        )

    def test_the_example_is_a_routine_hermes_takes(self) -> None:
        self.assertEqual(list(self.routine), ["name", "when", "schedule", "toolsets", "prompt"])
        self.assertLessEqual(len(self.routine["name"]), routines.MAX_NAME)
        self.assertLessEqual(len(self.routine["prompt"]), routines.MAX_PROMPT)
        self.assertIn(f"{routines.MAX_PROMPT:,} characters", self.text)

    def test_the_words_name_the_canvas_tools_and_the_toolset_that_holds_them(self) -> None:
        # Hermes gives a routine that names no toolset the ones that only look things up.
        self.assertIn("gots", self.routine["toolsets"])
        self.assertIn("enabled_toolsets", self.block)
        for tool in (canvases.TOOL_DATA_READ, canvases.TOOL_DATA_WRITE):
            self.assertIn(tool, self.routine["prompt"])
        self.assertIn(canvases.TOOL_LIST, self.block)
        self.assertIn("{canvas}", self.routine["prompt"])


if __name__ == "__main__":
    unittest.main()
