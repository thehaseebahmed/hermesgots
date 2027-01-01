"""Which chat a routine's answer lands in: the ref it named, or the bot's main chat."""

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

    def test_the_resolver_names_the_main_chat_for_a_bare_gots_ref(self) -> None:
        self._seed()
        self.assertEqual(routine_target.session_for("gots", self.path), MAIN_SESSION)
        self.assertEqual(routine_target.session_for("main", self.path), MAIN_SESSION)

    def test_the_resolver_names_a_chats_session_for_that_chats_id(self) -> None:
        self._seed()
        self.assertEqual(routine_target.session_for("chat-two", self.path), OTHER_SESSION)

    def test_the_resolver_names_the_main_chat_for_an_id_no_chat_holds(self) -> None:
        self._seed()
        self.assertEqual(routine_target.session_for("chat-gone", self.path), MAIN_SESSION)

    def test_a_chat_that_names_no_session_falls_back_to_the_main_chat(self) -> None:
        self._seed()
        chats.merge(self.path, {"chat-empty": {"at": 3, "value": {"title": "Draft"}}})
        self.assertEqual(routine_target.session_for("chat-empty", self.path), MAIN_SESSION)

    def test_the_resolver_names_the_own_Main_for_a_bare_gots_ref(self) -> None:
        own = chats.own_main_id(self.path)
        self.assertEqual(routine_target.session_for("gots", self.path), own)
        self.assertEqual(routine_target.session_for("main", self.path), own)

    def test_a_store_with_no_record_yet_still_names_its_own_Main(self) -> None:
        self.assertEqual(routine_target.session_for("gots", self.path), chats.own_main_id(self.path))


if __name__ == "__main__":
    unittest.main()
