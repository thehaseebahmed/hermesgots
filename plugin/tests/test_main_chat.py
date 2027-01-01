"""A bot's Main is a Gots chat of its own, minted once into this store and never rebound.

Main is the one conversation the bot lives in for its whole life, so the plugin owns it: the record
is minted under a session id derived from the store's path, laid over every list answer flagged
``main`` (``chats.carrying_main``), and it stays that record while Hermes's own Bot Chat appears,
changes or is archived. A Main an earlier build bound to Hermes's Bot Chat keeps its history as a
side chat when the flag moves.

Run: python3 -m unittest plugin.tests.test_main_chat -v
"""

from __future__ import annotations

import asyncio
import json
import sqlite3
import unittest
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any, Dict, Iterable, List, Optional
from unittest import mock

from plugin import chats, rooms, sessions
from plugin.store import db_path
from plugin.tests._helpers import FakeWeb, RouteAdapter, route, temp_hermes_home, wire

BOT_CHAT = "Bot Chat"
MAIN = "main"
# The bot an answer is for, as a chat id may carry it: a minted Main's id names the bot as well as
# the session, so two bots never key one record. A throwaway home is the default profile
# (`link.profile_name`), which is what the routes answer with.
BOT = "default"
MAIN_ID = f"main-{BOT}-bot-1"
LIST = "/api/plugins/gots/chats"
ARCHIVE_PATH = "/api/plugins/gots/chats/{chat_id}/archived"


def store(home: Path, rows: Iterable[Dict[str, Any]]) -> Path:
    """A Hermes ``state.db`` holding these sessions."""
    home.mkdir(parents=True, exist_ok=True)
    path = home / "state.db"
    columns = (
        "id TEXT PRIMARY KEY, title TEXT, started_at REAL NOT NULL DEFAULT 0,"
        " parent_session_id TEXT, end_reason TEXT, model_config TEXT, source TEXT"
        ", archived INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0"
        ", user_id TEXT, last_activity_at REAL NOT NULL DEFAULT 0"
    )
    with closing(sqlite3.connect(path)) as conn:
        conn.execute(f"CREATE TABLE sessions ({columns})")
        for row in rows:
            conn.execute(
                f"INSERT INTO sessions ({', '.join(row)}) VALUES ({', '.join('?' for _ in row)})",
                tuple(row.values()),
            )
        conn.commit()
    return path


def bot_chat_row(session_id: str = "bot-1", **fields: Any) -> Dict[str, Any]:
    """The row Hermes keeps for a profile's canonical Bot Chat: titled so, hidden, unarchived."""
    return {
        "id": session_id,
        "title": BOT_CHAT,
        "started_at": 1_700_000_000.0,
        "hidden": 1,
        "archived": 0,
        **fields,
    }


def record(**value: Any) -> Dict[str, Any]:
    """One chat-list record, clock and value."""
    return {"at": 5, "value": value}


class HostAdapter(RouteAdapter):
    """The API server as far as a list read reaches it."""


class _Url:
    """A request's URL, as far as a chat route reads one."""

    def __init__(self, path: str) -> None:
        self.path = path
        self.query: Dict[str, Any] = {}

    def __str__(self) -> str:
        return f"http://host{self.path}"


def ask(
    case: unittest.TestCase,
    path: str,
    *,
    method: Optional[str] = None,
    match: Optional[Dict[str, str]] = None,
    body: Any = None,
) -> Dict[str, Any]:
    """One request through the plugin's own wiring, answered as the route answers it."""
    request = FakeWeb.Request()
    request.headers = {}
    request.match_info = dict(match or {})
    request.query = {}
    request.content_length = None
    request.path = path
    request.url = _Url(path)

    async def read() -> Any:
        return body

    async def text() -> str:
        return "" if body is None else json.dumps(body)

    request.json = read
    request.text = text
    app = wire(case, HostAdapter())
    with mock.patch.object(rooms, "chat_records", return_value={}):
        return asyncio.run(route(app, path, method)(request))


class TempHome(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)

    def listed(self) -> Dict[str, Dict[str, Any]]:
        answer = ask(self, LIST)
        self.assertEqual(answer["status"], 200)
        return answer["payload"]["chats"]

    def seed(self, **value: Any) -> Dict[str, Dict[str, Any]]:
        return chats.merge(db_path(self.home), value)


class CarryingMain(unittest.TestCase):
    """`chats.carrying_main`: exactly one Main laid over a list answer, shaped like the archive's."""

    def session(self, session_id: str = "bot-1", at: int = 1_700_000_000_000) -> Dict[str, Any]:
        return {"id": session_id, "hidden": True, "at": at}

    def test_a_record_already_bound_to_the_session_is_the_one_flagged(self) -> None:
        records = {"device-chat": record(hermesSessionId="bot-1", title="My chat", createdAt=1)}
        laid = chats.carrying_main(records, self.session(), BOT)
        self.assertEqual(
            laid["device-chat"]["value"],
            {"hermesSessionId": "bot-1", "title": "My chat", "createdAt": 1, MAIN: True},
            "the record a device made keeps its id and everything it carries",
        )
        self.assertNotIn("bot-1", laid, "and no second record is minted for the same session")

    def test_a_session_with_no_record_is_minted_under_an_id_naming_bot_and_session(self) -> None:
        laid = chats.carrying_main({"a": record(title="A")}, self.session(), BOT)
        self.assertEqual(
            laid[MAIN_ID],
            {
                "at": 1_700_000_000_000,
                "value": {
                    "title": BOT_CHAT,
                    "hermesSessionId": "bot-1",
                    "createdAt": 1_700_000_000_000,
                    "updatedAt": 1_700_000_000_000,
                    MAIN: True,
                },
            },
        )
        self.assertEqual(laid["a"], record(title="A"), "every other record stands as it was")

    def test_two_bots_over_one_profile_key_their_own_mains(self) -> None:
        one = chats.carrying_main({}, self.session(), "a-bot")
        two = chats.carrying_main({}, self.session(), "another-bot")
        self.assertEqual(list(one), ["main-a-bot-bot-1"])
        self.assertEqual(list(two), ["main-another-bot-bot-1"], "the second bot's own record")
        self.assertNotIn("/", list(one)[0], "and an id a screen can open as an address")

    def test_a_second_answer_mints_the_very_same_record(self) -> None:
        once = chats.carrying_main({"a": record(title="A")}, self.session(), BOT)
        twice = chats.carrying_main({"a": record(title="A")}, self.session(), BOT)
        self.assertEqual(once, twice, "a projection, so asking again mints the same one")

    def test_every_other_record_carrying_the_flag_loses_it_and_keeps_the_rest(self) -> None:
        records = {
            "bot-1": record(hermesSessionId="bot-1", title="Bot Chat"),
            "main-old": record(hermesSessionId="memento-main-x", title="Main", pinned=True, createdAt=9),
        }
        laid = chats.carrying_main(records, self.session(), BOT)
        self.assertNotIn(MAIN, laid["main-old"]["value"])
        self.assertEqual(
            laid["main-old"]["value"],
            {"hermesSessionId": "memento-main-x", "title": "Main", "pinned": True, "createdAt": 9},
            "an older Main stays a chat of the reader's, with everything it had",
        )
        self.assertEqual(
            [chat_id for chat_id, held in laid.items() if held["value"].get(MAIN)], ["bot-1"]
        )

    def test_the_record_it_flags_carries_no_archive(self) -> None:
        records = {"bot-1": record(hermesSessionId="bot-1", title=BOT_CHAT, archived=True, pinnedAt=2)}
        laid = chats.carrying_main(records, self.session(), BOT)
        self.assertEqual(laid["bot-1"]["value"], {"hermesSessionId": "bot-1", "title": BOT_CHAT, "pinnedAt": 2, MAIN: True})

    def test_an_adopted_main_is_dated_past_the_record_it_flags(self) -> None:
        records = {"device-chat": {"at": 9_000, "value": {"title": "A chat", "hermesSessionId": "bot-1"}}}
        laid = chats.carrying_main(records, self.session(), BOT)
        self.assertTrue(laid["device-chat"]["value"][MAIN], "the record bound to the session is Main")
        self.assertGreater(laid["device-chat"]["at"], 9_000, "and dated past the record it flags")
        held = {"at": 9_000, "value": {"title": "A chat", "hermesSessionId": "bot-1", MAIN: True}}
        self.assertEqual(
            chats.carrying_main({"device-chat": held}, self.session(), BOT)["device-chat"]["at"],
            9_000,
            "a flag the store already holds is laid at its own clock",
        )

    def test_a_room_and_a_tombstone_are_left_alone(self) -> None:
        records = {
            "room-1": record(**{chats.ROOM_MARKS: {"pinned": False}}),
            "gone": {"at": 5, "deleted": True},
        }
        self.assertEqual(
            chats.carrying_main(records, self.session(), BOT)["room-1"], records["room-1"]
        )
        self.assertEqual(chats.carrying_main(records, self.session(), BOT)["gone"], records["gone"])

    def test_a_retired_main_is_retracted_on_a_clock_the_merge_takes(self) -> None:
        records = {
            "main-a": record(title="Main", hermesSessionId="bot-a", **{MAIN: True}),
            "bot-b": record(hermesSessionId="bot-b", title=BOT_CHAT),
        }
        held_at = records["main-a"]["at"]
        laid = chats.carrying_main(records, self.session("bot-b"), BOT)
        self.assertNotIn(MAIN, laid["main-a"]["value"])
        self.assertGreater(laid["main-a"]["at"], held_at, "dated past the record it rewrites")
        self.assertEqual(
            [chat_id for chat_id, held in laid.items() if held["value"].get(MAIN)],
            ["bot-b"],
            "and the answer carries exactly one Main",
        )

    def test_no_session_lays_nothing(self) -> None:
        records = {"main-old": record(title="Main", **{MAIN: True})}
        self.assertEqual(
            chats.carrying_main(records, None, BOT),
            records,
            "with no session to bind there is no Main to publish, and no flag is taken away",
        )


class TheBotsOwnMain(unittest.TestCase):
    """`chats.own_main`: the bot's Main, a Gots chat of its own, minted once."""

    def setUp(self) -> None:
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = db_path(Path(self.tmp.name))

    def test_it_mints_a_record_the_store_keeps(self) -> None:
        made = chats.own_main({}, self.path, 1_700_000_000_000, BOT)
        self.assertTrue(made["id"].startswith("gots-"), "a Gots session, which every reader knows")
        self.assertEqual(made["at"], 1_700_000_000_000, "minted at the clock it was asked for")
        key = chats.main_id(BOT, made["id"])
        held = chats.read(self.path)
        self.assertEqual(list(held), [key], "and it is this store's record, keyed by the bot")
        self.assertEqual(held[key]["value"][MAIN], True)
        self.assertEqual(held[key]["value"]["hermesSessionId"], made["id"], "about that session")
        self.assertEqual(held[key]["at"], made["at"])

    def test_a_second_answer_finds_it_and_writes_nothing(self) -> None:
        made = chats.own_main({}, self.path, 1_700_000_000_000, BOT)
        before = chats.read(self.path)
        again = chats.own_main(before, self.path, 1_800_000_000_000, BOT)
        self.assertEqual(again, made, "the clock it was minted at, not the one it is asked at")
        self.assertEqual(chats.read(self.path), before)

    def test_two_bots_never_share_the_record(self) -> None:
        one = chats.own_main({}, db_path(Path(self.tmp.name) / "one"), 7, "one")
        two = chats.own_main({}, db_path(Path(self.tmp.name) / "two"), 7, "two")
        self.assertNotEqual(one["id"], two["id"], "the id is derived from the bot, not from the clock")


class TheListAnswer(TempHome):
    """The one door both list answers pass: exactly one Main per bot, whatever the host says."""

    def flagged(self, listed: Dict[str, Dict[str, Any]]) -> List[str]:
        return [chat_id for chat_id, held in listed.items() if (held.get("value") or {}).get(MAIN)]

    def test_the_own_Main_is_the_only_record_flagged_and_an_older_main_keeps_its_history(self) -> None:
        store(self.home, [bot_chat_row()])
        self.seed(
            **{
                "a-chat": {"at": 4, "value": {"title": "A chat", "hermesSessionId": "gots-a"}},
                "main-old": {
                    "at": 3,
                    "value": {"title": "Main", "hermesSessionId": "memento-main-x", MAIN: True},
                },
            }
        )
        listed = self.listed()
        own = chats.own_main_id(db_path(self.home))
        self.assertEqual(self.flagged(listed), [chats.main_id(BOT, own)])
        self.assertEqual(listed[chats.main_id(BOT, own)]["value"]["hermesSessionId"], own)
        self.assertEqual(
            listed["main-old"]["value"],
            {"title": "Main", "hermesSessionId": "memento-main-x"},
            "an older Main keeps its history as an ordinary side chat",
        )
        self.assertEqual(listed["a-chat"]["value"]["title"], "A chat")

    def test_a_store_that_will_not_take_the_write_still_answers_the_list(self) -> None:
        store(self.home, [])
        with mock.patch.object(
            chats, "merge", side_effect=sqlite3.OperationalError("attempt to write a readonly database")
        ):
            listed = self.listed()
        self.assertEqual(
            self.flagged(listed),
            [chats.main_id(BOT, chats.own_main_id(db_path(self.home)))],
            "Main is still the answer",
        )

    def test_a_bot_with_no_Main_is_given_a_gots_chat_of_its_own(self) -> None:
        self.seed(**{"a-chat": {"at": 4, "value": {"title": "A chat", "hermesSessionId": "gots-a"}}})
        listed = self.listed()
        main = self.flagged(listed)[0]
        self.assertEqual(
            main,
            chats.main_id(BOT, listed[main]["value"]["hermesSessionId"]),
            "keyed by the bot and the session Main is",
        )
        self.assertTrue(
            listed[main]["value"]["hermesSessionId"].startswith("gots-"),
            "a Gots chat, so every reader already knows it for one",
        )
        self.assertEqual(listed[main]["value"]["title"], BOT_CHAT)
        self.assertGreater(listed[main]["at"], 0, "a real clock, so the row is dated by when it began")
        again = self.listed()
        self.assertEqual(self.flagged(again), [main], "and the bot is not given a second Main")
        self.assertEqual(again, listed, "a second answer says the same thing")

    def test_a_retired_bot_chat_record_keeps_its_archive_and_loses_main(self) -> None:
        store(self.home, [bot_chat_row(archived=1)])
        self.seed(
            **{"archived-one": {"at": 3, "value": {"title": BOT_CHAT, "hermesSessionId": "bot-1", MAIN: True}}}
        )
        listed = self.listed()
        main = self.flagged(listed)[0]
        self.assertNotEqual(main, "archived-one", "a retired Bot Chat is nobody's Main")
        self.assertNotIn("archived", listed[main]["value"], "and Main is never an archived chat")
        self.assertEqual(listed["archived-one"]["value"]["archived"], True, "the reader put it away")
        self.assertNotIn(MAIN, listed["archived-one"]["value"])

    def test_one_answer_lays_the_hosts_flags_and_the_bots_main(self) -> None:
        store(
            self.home,
            [
                bot_chat_row(),
                {"id": "gots-a", "title": "A chat", "started_at": 1.0, "hidden": 0, "archived": 1},
                {"id": "gots-b", "title": "Another chat", "started_at": 2.0, "hidden": 0, "archived": 0},
            ],
        )
        self.seed(
            **{
                "a-chat": {"at": 4, "value": {"title": "A chat", "hermesSessionId": "gots-a"}},
                "b-chat": {"at": 3, "value": {"title": "Another chat", "hermesSessionId": "gots-b"}},
            }
        )
        listed = self.listed()
        self.assertEqual(listed["a-chat"]["value"]["archived"], True, "the Dashboard's archive")
        self.assertNotIn("archived", listed["b-chat"]["value"])
        own = chats.own_main_id(db_path(self.home))
        self.assertEqual(self.flagged(listed), [chats.main_id(BOT, own)], "and the same one Main")

    def test_a_second_answer_writes_nothing_new(self) -> None:
        store(self.home, [bot_chat_row()])
        self.seed(**{"a-chat": {"at": 4, "value": {"title": "A chat", "hermesSessionId": "gots-a"}}})
        first = self.listed()
        before = chats.read(db_path(self.home))
        self.assertEqual(self.listed(), first)
        self.assertEqual(chats.read(db_path(self.home)), before, "a second read writes nothing")

    def test_the_list_flags_the_own_Main_and_keeps_it_through_host_Bot_Chat_changes(self) -> None:
        # A bot's Main is Gots's own chat, minted once into this store, not Hermes's Bot Chat.
        own = chats.own_main_id(db_path(self.home))
        expected = chats.main_id(BOT, own)
        first = self.listed()
        self.assertEqual(self.flagged(first), [expected])
        self.assertEqual(first[expected]["value"]["hermesSessionId"], own)

        store(self.home, [bot_chat_row()])
        second = self.listed()
        self.assertEqual(self.flagged(second), [expected], "a host Bot Chat does not steal Main")
        self.assertEqual(second[expected]["value"]["hermesSessionId"], own)

        with closing(sqlite3.connect(self.home / "state.db")) as conn:
            conn.execute("UPDATE sessions SET archived = 1")
            conn.commit()
        self.assertEqual(self.flagged(self.listed()), [expected])

        with closing(sqlite3.connect(self.home / "state.db")) as conn:
            conn.execute("UPDATE sessions SET archived = 0, user_id = 'gots-main'")
            conn.commit()
        fourth = self.listed()
        self.assertEqual(self.flagged(fourth), [expected], "a misowned Bot Chat does not steal Main")
        self.assertEqual(fourth[expected]["value"]["hermesSessionId"], own)


class TheArchiveRoute(TempHome):
    """Main is never offered an archive, and a device that asks anyway is refused."""

    def setUp(self) -> None:
        super().setUp()
        self.main_session = chats.own_main_id(db_path(self.home))
        self.main_chat = chats.main_id(BOT, self.main_session)

    def test_the_route_refuses_the_main_record(self) -> None:
        store(self.home, [{"id": self.main_session, "title": BOT_CHAT, "started_at": 1.0}])
        self.seed(
            **{
                self.main_chat: {
                    "at": 5,
                    "value": {"title": BOT_CHAT, "hermesSessionId": self.main_session, MAIN: True},
                }
            }
        )
        answer = ask(
            self, ARCHIVE_PATH, method="POST", match={"chat_id": self.main_chat}, body={"archived": True}
        )
        self.assertEqual(answer["status"], 409)
        self.assertEqual(
            chats.one(db_path(self.home), self.main_chat)["value"],
            {"title": BOT_CHAT, "hermesSessionId": self.main_session, MAIN: True},
            "and its own record is untouched",
        )

    def test_the_route_refuses_main_before_any_device_echoes_the_flag(self) -> None:
        store(self.home, [{"id": self.main_session, "title": BOT_CHAT, "started_at": 1.0}])
        self.seed(**{self.main_chat: {"at": 5, "value": {"title": BOT_CHAT, "hermesSessionId": self.main_session}}})
        answer = ask(
            self, ARCHIVE_PATH, method="POST", match={"chat_id": self.main_chat}, body={"archived": True}
        )
        self.assertEqual(answer["status"], 409)
        self.assertEqual(
            chats.one(db_path(self.home), self.main_chat)["value"],
            {"title": BOT_CHAT, "hermesSessionId": self.main_session},
            "and its own record is untouched",
        )

    def test_a_chat_that_is_not_main_archives_as_it_did(self) -> None:
        store(self.home, [{"id": "gots-a", "title": "A chat", "started_at": 1_700_000_400.0, "hidden": 0, "archived": 0}])
        self.seed(**{"a-chat": {"at": 5, "value": {"title": "A chat", "hermesSessionId": "gots-a"}}})
        answer = ask(
            self, ARCHIVE_PATH, method="POST", match={"chat_id": "a-chat"}, body={"archived": True}
        )
        self.assertEqual(answer["status"], 200)
        self.assertEqual(answer["payload"]["host"], True)

    def test_an_unarchive_of_main_is_allowed(self) -> None:
        store(self.home, [{"id": self.main_session, "title": BOT_CHAT, "started_at": 1.0}])
        self.seed(
            **{
                self.main_chat: {
                    "at": 5,
                    "value": {"title": BOT_CHAT, "hermesSessionId": self.main_session, "archived": True},
                }
            }
        )
        answer = ask(
            self, ARCHIVE_PATH, method="POST", match={"chat_id": self.main_chat}, body={"archived": False}
        )
        self.assertEqual(answer["status"], 200)
        self.assertEqual(answer["payload"]["host"], True, "the host took the flag off")
        self.assertNotIn(
            "archived",
            chats.one(db_path(self.home), self.main_chat)["value"],
            "and the record's own copy of the flag came off with it",
        )


if __name__ == "__main__":
    unittest.main()
