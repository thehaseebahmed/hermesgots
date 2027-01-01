"""The route the app edits a bot's own files through, as the API server wires it.

The module's own tests drive the table of ids over a home; these drive the route: a key it doesn't
know is refused before anything is read, a write lands under *this* profile's home and answers with
all three files, and a body that never parsed is a bad body rather than a bad id.

Run: python3 -m unittest plugin.tests.test_profile_files_route -v
"""

from __future__ import annotations

import asyncio
import tempfile
import unittest
from pathlib import Path
from typing import Any, Optional
from unittest import mock

import plugin
from plugin.tests._helpers import RouteAdapter, route, temp_hermes_home, wire

PATH = plugin.PREFIX + "/profile-files"
REMOVE = PATH + "/remove"


def ask(
    case: unittest.TestCase,
    path: str,
    method: str = "GET",
    body: Any = None,
    unreadable: bool = False,
    denied: bool = False,
) -> Any:
    """One call to a wired route, with the request a body, a query and nothing else."""
    request = type("Request", (), {})()
    request.query = {}
    request.content_length = None
    request.path = path
    request.headers = {}

    async def read() -> Any:
        if unreadable:
            raise ValueError("Expecting value: line 1 column 1 (char 0)")
        return body

    request.json = read
    adapter = RouteAdapter()
    adapter.denied = {"status": 401, "payload": {"error": "unauthorized"}} if denied else None
    app = wire(case, adapter)
    return asyncio.run(route(app, path, method)(request))


class ProfileFilesRoute(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)

    def test_a_key_the_host_did_not_mint_is_refused_before_anything_is_read(self) -> None:
        answer = ask(self, PATH, denied=True)
        self.assertEqual(answer["status"], 401)
        self.assertEqual(list(self.home.iterdir()), [], "nothing read, nothing written")

    def test_the_read_answers_the_three_files_of_this_home(self) -> None:
        (self.home / "SOUL.md").write_text("Mine.", encoding="utf-8")
        answer = ask(self, PATH)
        self.assertEqual(answer["status"], 200)
        self.assertEqual([one["id"] for one in answer["payload"]["files"]], ["soul", "user", "memory"])
        self.assertEqual(answer["payload"]["files"][0]["text"], "Mine.")

    def test_a_write_lands_under_the_profiles_own_home_and_answers_all_three(self) -> None:
        answer = ask(self, PATH, "POST", {"id": "soul", "text": "You are kind."})
        self.assertEqual(answer["status"], 200)
        self.assertEqual((self.home / "SOUL.md").read_text(encoding="utf-8"), "You are kind.")
        self.assertEqual(len(answer["payload"]["files"]), 3)

    def test_an_id_the_table_does_not_hold_is_refused_in_words(self) -> None:
        answer = ask(self, PATH, "POST", {"id": "../../etc/passwd", "text": "no"})
        self.assertEqual(answer["status"], 400)
        self.assertIn("not one of the bot's files", answer["payload"]["error"]["message"])

    def test_a_body_that_never_parsed_is_a_bad_body_rather_than_a_bad_id(self) -> None:
        answer = ask(self, PATH, "POST", unreadable=True)
        self.assertEqual(answer["status"], 400)
        self.assertEqual(answer["payload"]["error"]["message"], "Body must be a JSON object")

    def test_a_removal_empties_the_file(self) -> None:
        (self.home / "SOUL.md").write_text("Mine.", encoding="utf-8")
        answer = ask(self, REMOVE, "POST", {"id": "soul"})
        self.assertEqual(answer["status"], 200)
        self.assertEqual(answer["payload"]["files"][0]["text"], "")
        self.assertFalse((self.home / "SOUL.md").exists())

    def test_a_read_of_a_refused_file_answers_in_words(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            outside = Path(folder)
            (outside / "SOUL.md").write_text("Shared.", encoding="utf-8")
            (self.home / "SOUL.md").symlink_to(outside / "SOUL.md")
            answer = ask(self, PATH)
        self.assertEqual(answer["status"], 400)
        self.assertIn("leads outside", answer["payload"]["error"]["message"])

    def test_a_read_of_a_file_that_is_not_text_answers_in_words(self) -> None:
        (self.home / "SOUL.md").write_bytes(b"\xff\xfe not text")
        answer = ask(self, PATH)
        self.assertEqual(answer["status"], 400)
        self.assertIn("not written as text", answer["payload"]["error"]["message"])

    def test_a_write_whose_answer_cannot_be_read_answers_in_words(self) -> None:
        (self.home / "memories").mkdir()
        (self.home / "memories" / "USER.md").write_bytes(b"\xff\xfe not text")
        answer = ask(self, PATH, "POST", {"id": "soul", "text": "You are kind."})
        self.assertEqual(answer["status"], 400)
        self.assertIn("not written as text", answer["payload"]["error"]["message"])
