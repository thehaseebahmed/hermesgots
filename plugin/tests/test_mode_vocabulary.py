"""A session's modes, as the plugin names them and as the app names them: one list, one default.

The two languages cannot share a constant, so this file is the tie: the plugin's `MODES` and
`DEFAULT_MODE` are held to the literals in the app's `src/lib/db.ts`, the way `test_push_kinds.py`
holds the plugin's push kinds to `src/lib/push-kinds.ts`.

Run: python3 -m unittest plugin.tests.test_mode_vocabulary -v
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

from plugin import sessions

APP = Path(__file__).resolve().parents[2] / "app"


def db_ts() -> str:
    return (APP / "src" / "lib" / "db.ts").read_text()


class ModeVocabularyTest(unittest.TestCase):
    def test_the_default_is_a_mode(self) -> None:
        self.assertIn(sessions.DEFAULT_MODE, sessions.MODES)

    def test_the_app_and_the_plugin_share_the_default(self) -> None:
        literal = re.search(r'export const DEFAULT_MODE[^=]*= "(\w+)"', db_ts()).group(1)
        self.assertEqual(literal, sessions.DEFAULT_MODE)

    def test_the_app_and_the_plugin_share_every_mode(self) -> None:
        modes = re.search(r"export const MODES = \[(.*?)\]", db_ts(), re.S).group(1)
        self.assertEqual(set(re.findall(r'"(\w+)"', modes)), set(sessions.MODES))


if __name__ == "__main__":
    unittest.main()
