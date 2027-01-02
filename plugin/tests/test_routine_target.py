"""Which chat a routine's answer lands in: a named chat's session, else None for the inbox."""

import tempfile
import unittest
from pathlib import Path

from plugin import chats, routine_target
from plugin.store import db_path

MAIN_SESSION = "local-main"
OTHER_SESSION = "local-two"


class Target(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.home = Path(self.tmp.name)
        self.path = db_path(self.home)

    def _seed(self) -> None:
        chats.merge(self.path, {
            "main-bot-" + MAIN_SESSION: {
                "at": 1, "value": {"title": chats.BOT_CHAT_TITLE, "hermesSessionId": MAIN_SESSION,
                                   chats.MAIN: True},
            },
            "chat-two": {"at": 2, "value": {"title": "Second", "hermesSessionId": OTHER_SESSION}},
        })

    def test_a_bare_or_main_ref_names_no_chat(self) -> None:
        self._seed()
        self.assertIsNone(routine_target.session_for("gots", self.path))
        self.assertIsNone(routine_target.session_for("main", self.path))
        self.assertIsNone(routine_target.session_for("", self.path))
        self.assertTrue({"", "gots", "main"} <= routine_target.MAIN_REFS)

    def test_the_resolver_names_a_chats_session_for_that_chats_id(self) -> None:
        self._seed()
        self.assertEqual(routine_target.session_for("chat-two", self.path), OTHER_SESSION)

    def test_an_id_no_chat_holds_names_no_chat_rather_than_main(self) -> None:
        self._seed()
        self.assertIsNone(routine_target.session_for("chat-gone", self.path))

    def test_a_chat_that_names_no_session_names_no_chat(self) -> None:
        self._seed()
        chats.merge(self.path, {"chat-empty": {"at": 3, "value": {"title": "Draft"}}})
        self.assertIsNone(routine_target.session_for("chat-empty", self.path))

    def test_a_bare_ref_on_a_store_with_no_record_names_no_chat(self) -> None:
        self.assertIsNone(routine_target.session_for("gots", self.path))
        self.assertIsNone(routine_target.session_for("missing", self.path))


if __name__ == "__main__":
    unittest.main()
