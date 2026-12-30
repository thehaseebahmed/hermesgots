"""The browser sessions a bot has opened (``plugin/browser_sessions.py``).

The record the profile's Browser tab lists: what a session is, that a repeat moves it up rather than
doubling it, that the file keeps the newest ones, and that a file nobody can read is no list.
"""

from __future__ import annotations

import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from plugin import browser_sessions


class BrowserSessionsTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.home = Path(self.tmp.name)

    def rows(self, limit: int = 20):
        return browser_sessions.recent(self.home, limit)

    def test_a_session_lands_with_its_page_and_the_moment_it_opened(self) -> None:
        self.assertTrue(
            browser_sessions.record(
                self.home, "task-1", "https://example.com/", "Example", at=1_700_000_000
            )
        )
        (row,) = self.rows()
        self.assertEqual(
            row,
            {
                "id": "task-1",
                "at": "2023-11-14T22:13:20+00:00",
                "url": "https://example.com/",
                "title": "Example",
                "target": "",
            },
        )

    def test_a_row_takes_the_tab_the_session_opened(self) -> None:
        """The page target a session opened is what its row can close (ADR 0228)."""
        browser_sessions.record(self.home, "task-1", "https://example.com/", at=1_700_000_000)
        self.assertTrue(browser_sessions.attach(self.home, "task-1", "TAB-1"))
        self.assertEqual(self.rows()[0]["target"], "TAB-1")

        # A target seen before any ask has a row waits for one, rather than inventing a session.
        self.assertFalse(browser_sessions.attach(self.home, "task-elsewhere", "TAB-2"))
        self.assertEqual([row["id"] for row in self.rows()], ["task-1"])
        self.assertEqual(self.rows()[0]["target"], "TAB-1")

    def test_a_tab_that_closed_is_forgotten_and_the_rest_stand(self) -> None:
        for turn in (1, 2, 3):
            browser_sessions.record(self.home, f"task-{turn}", at=1_700_000_000 + turn)
        self.assertTrue(browser_sessions.forget(self.home, "task-2"))
        self.assertEqual([row["id"] for row in self.rows()], ["task-3", "task-1"])
        self.assertFalse(browser_sessions.forget(self.home, "task-none"))
        self.assertEqual([row["id"] for row in self.rows()], ["task-3", "task-1"])

    def test_the_page_a_row_closed_is_found_by_its_session(self) -> None:
        browser_sessions.record(self.home, "task-1", "https://example.com/", at=1_700_000_000)
        browser_sessions.attach(self.home, "task-1", "TAB-1")
        self.assertEqual(browser_sessions.find(self.home, "task-1")["target"], "TAB-1")
        self.assertIsNone(browser_sessions.find(self.home, "task-none"))

    def test_the_newest_stands_first_and_a_repeat_moves_up_rather_than_doubles(self) -> None:
        for turn in (1, 2, 3):
            browser_sessions.record(
                self.home, f"task-{turn}", f"https://example.com/{turn}", at=1_700_000_000 + turn
            )
        self.assertEqual([row["id"] for row in self.rows()], ["task-3", "task-2", "task-1"])

        browser_sessions.record(self.home, "task-1", "https://example.com/again", at=1_700_000_100)
        self.assertEqual([row["id"] for row in self.rows()], ["task-1", "task-3", "task-2"])
        self.assertEqual(self.rows()[0]["url"], "https://example.com/again")

    def test_the_file_keeps_the_newest_of_them(self) -> None:
        for turn in range(browser_sessions.KEEP + 5):
            browser_sessions.record(self.home, f"task-{turn}", at=1_700_000_000 + turn)
        rows = self.rows(browser_sessions.KEEP)
        self.assertEqual(len(rows), browser_sessions.KEEP)
        self.assertEqual(rows[0]["id"], f"task-{browser_sessions.KEEP + 4}")
        self.assertNotIn("task-4", [row["id"] for row in rows])

    def test_a_limit_is_the_callers_and_never_the_file(self) -> None:
        for turn in range(5):
            browser_sessions.record(self.home, f"task-{turn}", at=1_700_000_000 + turn)
        self.assertEqual([row["id"] for row in self.rows(2)], ["task-4", "task-3"])
        self.assertEqual(len(json.loads(browser_sessions.path(self.home).read_text())), 5)

    def test_a_file_nobody_can_read_is_no_list_and_a_record_heals_it(self) -> None:
        where = browser_sessions.path(self.home)
        where.parent.mkdir(parents=True, exist_ok=True)
        where.write_text("{not json", encoding="utf-8")
        self.assertEqual(self.rows(), [])

        self.assertTrue(browser_sessions.record(self.home, "task-1", at=1_700_000_000))
        self.assertEqual([row["id"] for row in self.rows()], ["task-1"])

    def test_a_row_is_only_the_four_fields_and_a_file_is_never_half_written(self) -> None:
        browser_sessions.record(
            self.home, "task-1", "https://example.com/", "Example", at=1_700_000_000
        )
        rows = json.loads(browser_sessions.path(self.home).read_text())
        self.assertEqual(sorted(rows[0]), ["at", "id", "target", "title", "url"])
        self.assertFalse(browser_sessions.path(self.home).with_name("browser-sessions.json.tmp").exists())


if __name__ == "__main__":
    unittest.main()
