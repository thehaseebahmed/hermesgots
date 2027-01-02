"""AFK is gone: its features, routes and prompt are removed, and the ready-issues read stays.

The plugin advertises the project board's ready-issues read as ``project_tasks`` and nothing AFK;
the prompt builder tells no AFK-specific prompt; and readiness counts an assignee, not Gots's old
claim mark, so an unassigned issue carrying it is still ready.

Run: python3 -m unittest plugin.tests.test_afk_removed -v
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

from plugin import prompt_builder, sessions, tasks
from plugin.tasks import READY_LABEL

PLUGIN = Path(__file__).resolve().parents[1]


class FeaturesRemoved(unittest.TestCase):
    def source(self) -> str:
        return (PLUGIN / "__init__.py").read_text(encoding="utf-8")

    def test_the_plugin_advertises_project_tasks(self) -> None:
        self.assertRegex(self.source(), r'\n\s+"project_tasks",\n')

    def test_no_afk_feature_is_advertised(self) -> None:
        for name in ("afk", "afk_switch", "afk_prompt", "afk_picks"):
            with self.subTest(feature=name):
                self.assertNotRegex(self.source(), rf'\n\s+"{re.escape(name)}",\n')

    def test_no_afk_route_is_registered(self) -> None:
        self.assertNotIn("/afk", self.source())

    def test_the_afk_module_is_gone(self) -> None:
        self.assertFalse((PLUGIN / "afk.py").exists())


class PromptRemoved(unittest.TestCase):
    def test_the_prompt_builder_has_no_afk_prompt(self) -> None:
        self.assertFalse(hasattr(prompt_builder, "afk_prompt"))
        self.assertFalse(hasattr(prompt_builder, "afk_input"))
        self.assertFalse(hasattr(prompt_builder, "_AFK_OPENING"))
        self.assertFalse(hasattr(prompt_builder, "DEFAULT_PROMPT"))


class Readiness(unittest.TestCase):
    def test_an_unassigned_task_with_the_old_claim_mark_is_ready(self) -> None:
        row = {
            "repo": "mock-user/gots",
            "number": 265,
            "title": "Task 265",
            "url": "https://github.com/mock-user/gots/issues/265",
            "state": "open",
            "created_at": "2026-10-01T00:00:00Z",
            "labels": [READY_LABEL, "gots-got-it"],
            "assignees": [],
            "blockers": [],
        }
        found = tasks.groups([row])
        self.assertEqual([task["number"] for task in found["ready"]], [265])
        self.assertEqual(found["claimed"], [])
        self.assertFalse(hasattr(tasks, "CLAIM_LABEL"))


class SessionsRemoved(unittest.TestCase):
    def test_a_session_carries_no_task_field(self) -> None:
        self.assertNotIn("task", sessions.FIELDS)
        self.assertFalse(hasattr(sessions, "set_task"))


if __name__ == "__main__":
    unittest.main()
