"""Search (``plugin/search.py``): the words typed, found inside a bot's chats, meetings, research and
shelf.

The chats' store is a small ``state.db`` with Hermes's own word index over it, as its
``_schema_ddl.py`` writes it, so what these find is what SQLite's index finds.

Run: python3 -m unittest plugin.tests.test_search -v
"""

from __future__ import annotations

import asyncio
import json
import sqlite3
import unittest
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace
from typing import Any

from plugin import PREFIX, chats, search
from plugin.shelf import _index
from plugin.store import connect, db_path
from plugin.tests._helpers import RouteAdapter, route, temp_hermes_home, wire

HERMES = """
CREATE TABLE sessions (id TEXT PRIMARY KEY, title TEXT, parent_session_id TEXT, end_reason TEXT,
    model_config TEXT, source TEXT, archived INTEGER DEFAULT 0, started_at REAL);
CREATE TABLE messages (id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT,
    tool_name TEXT, tool_calls TEXT, timestamp REAL, active INTEGER DEFAULT 1,
    compacted INTEGER DEFAULT 0, display_kind TEXT);
CREATE VIEW messages_fts_src AS SELECT id, content, tool_name, tool_calls FROM messages;
CREATE VIRTUAL TABLE messages_fts USING fts5(content, tool_name, tool_calls,
    content='messages_fts_src', content_rowid='id');
CREATE TRIGGER messages_fts_insert AFTER INSERT ON messages BEGIN
    INSERT INTO messages_fts(rowid, content, tool_name, tool_calls)
    VALUES (new.id, new.content, new.tool_name, new.tool_calls); END;
"""


def structured(value: Any) -> str:
    return "\x00json:" + json.dumps(value)


class SearchTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.path = db_path(self.home)
        self.said = 0
        with closing(sqlite3.connect(self.home / "state.db")) as conn:
            conn.executescript(HERMES)

    def chat(self, session: str, title: str = "", **fields: Any) -> None:
        """A session Hermes holds, and the app's record of it where it has a title."""
        fields = {"id": session, "source": "api_server", "started_at": 1, **fields}
        with closing(sqlite3.connect(self.home / "state.db")) as conn, conn:
            conn.execute(
                f"INSERT INTO sessions ({', '.join(fields)}) VALUES ({', '.join('?' for _ in fields)})",
                tuple(fields.values()),
            )
        if title:
            value = {"title": title, "hermesSessionId": session, "createdAt": 1, "updatedAt": 1}
            chats.merge(self.path, {f"c-{session}": {"at": 1, "value": value}})

    def say(self, session: str, content: str, role: str = "assistant", **fields: Any) -> int:
        self.said += 1
        fields = {
            "id": self.said, "session_id": session, "role": role, "content": content,
            "timestamp": 1000 + self.said, **fields,
        }
        with closing(sqlite3.connect(self.home / "state.db")) as conn, conn:
            conn.execute(
                f"INSERT INTO messages ({', '.join(fields)}) VALUES ({', '.join('?' for _ in fields)})",
                tuple(fields.values()),
            )
        return self.said

    def find(self, query: Any, profile: Any = None) -> dict:
        return search.search(self.path, self.home, self.path, query, profile)

    def ids(self, query: str) -> list:
        return [(hit["kind"], hit["id"]) for hit in self.find(query)["hits"]]

    # -- chats

    def test_a_chat_is_found_by_what_was_said_in_it(self) -> None:
        self.chat("s1", "Heating")
        self.say("s1", "What does it cost?", "user")
        self.say("s1", "The heat pump is \u20ac8,450.")
        row = self.say("s1", "Then ask for the Heat Pump.", "user")
        self.say("s1", "I asked.")
        [hit] = self.find("heat pump")["hits"]
        self.assertEqual((hit["kind"], hit["id"], hit["title"]), ("chat", "s1", "Heating"))
        # The newest place is the one shown, and every place is counted.
        self.assertEqual((hit["row"], hit["count"], hit["by"]), (row, 2, "you"))
        self.assertEqual(hit["at"], (1000 + row) * 1000)
        self.assertEqual(hit["before"], {"by": "bot", "text": "The heat pump is \u20ac8,450."})
        self.assertEqual(hit["after"], {"by": "bot", "text": "I asked."})

    def test_every_word_typed_starts_a_word_of_one_message(self) -> None:
        self.chat("s1", "Trip")
        self.say("s1", "Le caf\u00e9 is beside the station.")
        self.say("s1", "The museum closes at five.")
        self.assertEqual(self.ids("CAFE stat"), [("chat", "s1")])
        self.say("s1", "Heating with a heat-pump")
        self.assertEqual(self.ids("heat-pu"), [("chat", "s1")], "a hyphen splits words, and each is a prefix")
        for miss in ("tation", "cafe museum", "beside hotel"):
            self.assertEqual(self.ids(miss), [], miss)

    def test_a_long_query_is_held_to_its_last_word(self) -> None:
        self.chat("c1", "Counting")
        eight = "one two three four five six seven eight"
        self.say("c1", eight)
        self.say("c1", "x" * 64)
        self.assertEqual(len(self.ids(eight)), 1)
        self.assertEqual(self.ids(eight + " nine"), [])
        self.assertEqual(self.ids("x" * 70), [])

    def test_an_answer_says_which_kinds_hold_more(self) -> None:
        for n in range(search.LIMIT):
            self.chat(f"c{n}", f"Chat {n}")
            self.say(f"c{n}", "Heat pump")
        self.assertEqual(self.find("heat")["cut"], [])
        self.chat("last", "Last")
        self.say("last", "Heat pump")
        answer = self.find("heat")
        self.assertEqual((len(answer["hits"]), answer["cut"]), (search.LIMIT, ["chat"]))

    def test_what_nobody_saw_is_not_found(self) -> None:
        self.chat("s1", "Quiet")
        self.say("s1", "undone zebra", active=0)
        self.say("s1", "zebra for the model", display_kind="hidden")
        self.say("s1", "zebra in a tool's answer", "tool")
        self.say("s1", "", tool_name="zebra")
        self.say("s1", "", tool_calls='{"q": "zebra"}')
        self.assertEqual(self.ids("zebra"), [])
        # A compaction puts a message away, and it is still part of the thread.
        self.say("s1", "zebra put away", active=0, compacted=1)
        self.assertEqual(self.ids("zebra"), [("chat", "s1")])

    def test_only_chats_the_app_lists_are_answered(self) -> None:
        self.chat("s1", "Mine")
        self.chat("cron-1", source="cron")
        self.chat("child", parent_session_id="s1", source="subagent",
                  model_config=json.dumps({"_delegate_from": "s1"}))
        for session in ("s1", "cron-1", "child"):
            self.say(session, "the parcel is late")
        self.assertEqual(self.ids("parcel"), [("chat", "s1")])

    def test_a_compacted_chat_is_the_chat_it_began_as(self) -> None:
        self.chat("s1", "Long one", end_reason="compression")
        self.chat("s2", parent_session_id="s1")
        self.say("s1", "the first invoice")
        row = self.say("s2", "the second invoice")
        [hit] = self.find("invoice")["hits"]
        self.assertEqual((hit["id"], hit["session"], hit["row"], hit["count"]), ("s1", "s2", row, 2))

    def test_a_bots_own_chat_is_found_before_a_device_has_its_record(self) -> None:
        self.chat("main", **{"title": None})
        with closing(sqlite3.connect(self.home / "state.db")) as conn, conn:
            conn.execute("UPDATE sessions SET title = ? WHERE id = 'main'", (chats.BOT_CHAT_TITLE,))
        self.say("main", "good morning")
        self.assertEqual(self.ids("morning"), [("chat", "main")])

    def test_a_message_with_parts_is_read_by_its_words_alone(self) -> None:
        self.chat("s1", "Pictures")
        self.say("s1", structured([{"type": "image", "data": "walrus"}, {"type": "text", "text": "My otter"}]), "user")
        self.say("s1", "Look at this\n[POINT \u2014 walrus | selector: #otter]", "user")
        [hit] = self.find("otter")["hits"]
        self.assertEqual((hit["text"], hit["count"]), ("My otter", 1))
        self.assertEqual(self.ids("walrus"), [])

    def test_a_long_message_is_cut_round_the_words(self) -> None:
        self.chat("s1", "Long")
        self.say("s1", "before " * 200 + "the gasket fails " + "after " * 200)
        [hit] = self.find("gasket")["hits"]
        self.assertIn("the gasket fails", hit["text"])
        self.assertLess(len(hit["text"]), search.TEXT_CHARS + 4)
        self.assertTrue(hit["text"].startswith("\u2026before") and hit["text"].endswith("after\u2026"))

    def test_a_store_without_the_index_leaves_chats_out_and_says_so(self) -> None:
        with closing(sqlite3.connect(self.home / "state.db")) as conn, conn:
            conn.executescript("DROP TRIGGER messages_fts_insert; DROP TABLE messages_fts;")
        answer = self.find("anything")
        self.assertEqual((answer["hits"], answer["missed"]), ([], ["chat"]))

    def test_words_that_are_fts_syntax_are_only_words(self) -> None:
        self.chat("s1", "Syntax")
        self.say("s1", "near OR far, not both")
        self.assertEqual(self.ids('NEAR("or* AND -far'), [])
        self.assertEqual(self.ids('"near" OR* far'), [("chat", "s1")])

    # -- meetings, research, the shelf

    def meeting(self, id: str, profile: Any = None) -> None:
        with closing(connect(self.path)) as conn:
            conn.execute(
                """INSERT INTO meetings (id, profile, title, kind, stage, transcript, notes, created_at, updated_at)
                   VALUES (?, ?, 'Installer', 'audio', 'ready', ?, ?, 5, 5)""",
                (
                    id, profile,
                    json.dumps([{"at": 3, "text": "Hello."}, {"at": 760, "text": "It needs two metres outside."}]),
                    json.dumps({"summary": "Two metres are needed.", "decisions": [{"text": "Order by Friday", "cites": []}]}),
                ),
            )

    def test_a_meeting_is_found_at_its_second(self) -> None:
        self.meeting("m1")
        [hit] = self.find("two metres")["hits"]
        self.assertEqual((hit["kind"], hit["id"], hit["second"], hit["count"]), ("meeting", "m1", 760, 2))
        [noted] = self.find("friday")["hits"]
        self.assertNotIn("second", noted)

    def test_a_meeting_answers_only_the_bot_that_kept_it(self) -> None:
        self.meeting("m1", "scout")
        self.meeting("m2", "ledger")
        self.assertEqual([hit["id"] for hit in self.find("metres", "ledger")["hits"]], ["m2"])

    def test_research_is_found_by_what_it_wrote_and_what_it_rests_on(self) -> None:
        with closing(connect(self.path)) as conn:
            conn.execute(
                """INSERT INTO research_missions (id, type, input, title, goal, format, audience, depth,
                       outline, source_kinds, stage, formats, created_at, updated_at)
                   VALUES ('r1', 'learn', '', 'Plugins', 'How they load', 'guide', '', '', '[]', '[]', 'done', '[]', 7, 7)"""
            )
            conn.execute(
                "INSERT INTO research_outputs VALUES ('r1', 'guide', ?, 7)",
                (json.dumps({"chapters": [{"id": "router one", "text": "Routes register before the router freezes."}]}),),
            )
            conn.execute(
                """INSERT INTO research_claims (mission_id, id, source_id, text, snippet, confidence, at)
                   VALUES ('r1', 'c1', 's1', 'The router freezes once.', '', 'high', 7)"""
            )
        [hit] = self.find("router freez")["hits"]
        self.assertEqual((hit["kind"], hit["id"], hit["count"]), ("research", "r1", 2))
        self.assertEqual(hit["text"], "Routes register before the router freezes.")

    def test_a_shelf_item_is_found_while_a_word_is_still_being_typed(self) -> None:
        with closing(connect(self.path)) as conn:
            conn.execute(
                """INSERT INTO shelf_items (id, bot, saved_by, how, kind, title, state, created_at, updated_at)
                   VALUES ('i1', 'scout', 'you', 'app', 'read', 'Old houses', 'ready', 9, 9)"""
            )
            conn.execute("INSERT INTO shelf_parts VALUES ('i1', 0, 'One', 'Heating a caf\u00e9 cheaply', 4)")
        _index(self.path, "i1")
        # The index keeps "heating" as "heat", which "heatin" is no start of.
        for typed in ("heat", "heatin", "heating cafe"):
            [hit] = self.find(typed)["hits"]
            self.assertEqual((hit["kind"], hit["id"], hit["bot"], hit["count"]), ("shelf", "i1", "scout", 1), typed)

    # -- the route

    def test_the_route_answers_and_refuses_no_words(self) -> None:
        self.chat("s1", "Heating")
        self.say("s1", "The heat pump")
        handler = route(wire(self, RouteAdapter()), f"{PREFIX}/search")
        answer = asyncio.run(handler(SimpleNamespace(query={"q": "heat"}, headers={})))
        self.assertEqual(answer["status"], 200)
        self.assertEqual([hit["id"] for hit in answer["payload"]["hits"]], ["s1"])
        refused = asyncio.run(handler(SimpleNamespace(query={"q": " !? "}, headers={})))
        self.assertEqual(refused["status"], 400)


if __name__ == "__main__":
    unittest.main()
