"""A selection's batch, taken whole and finished on the host (batch.py, ADR 0245).

The app hands a pick over in one request and the plugin answers before any row is written, so the
rows are finished here whether the app stays open or not. Each row goes through the write its own
route makes: an archive is Hermes's flag and the chat's record (ADR 0159), a code session's archive
or delete also starts its recorded close (closes.py), a room's delete is its disband, and a chat's
delete is its tombstone.

Run: python3 -m unittest plugin.tests.test_batch -v
"""

from __future__ import annotations

import asyncio
import json
import unittest
from typing import Any, Dict, List, Optional
from unittest import mock

import plugin
from plugin import batch, chats, closes, rooms
from plugin.store import db_path
from plugin.tests._helpers import FakeWeb, RouteAdapter, route, temp_hermes_home, wire
from plugin.tests.test_chat_archive import chain, held, store

START = plugin.PREFIX + "/batch"
READ = plugin.PREFIX + "/batch/{batch_id}"


class _Url:
    def __init__(self, path: str) -> None:
        self.path = path
        self.query: Dict[str, Any] = {}

    def __str__(self) -> str:
        return f"http://host{self.path}"


def request(path: str, *, match: Optional[Dict[str, str]] = None, body: Any = None) -> Any:
    asked = FakeWeb.Request()
    asked.headers = {}
    asked.match_info = dict(match or {})
    asked.query = {}
    asked.content_length = None
    asked.path = path
    asked.url = _Url(path)

    async def read() -> Any:
        return body

    async def text() -> str:
        return "" if body is None else json.dumps(body)

    asked.json = read
    asked.text = text
    return asked


class Parse(unittest.TestCase):
    """What a request may name: the batch's own id, one verb, and rows that say what they are."""

    def test_a_batch_names_its_id_its_verb_and_its_rows(self) -> None:
        self.assertEqual(
            batch.parse(
                {
                    "id": "b1",
                    "verb": "archive",
                    "rows": [
                        {"id": "c1", "kind": "chat"},
                        {"id": "c2", "kind": "session", "session": "gots-2"},
                        {"id": "c1", "kind": "chat"},
                    ],
                }
            ),
            (
                "b1",
                "archive",
                [{"id": "c1", "kind": "chat"}, {"id": "c2", "kind": "session", "session": "gots-2"}],
            ),
            "a row named twice is written once",
        )

    def test_what_is_refused(self) -> None:
        for body, words in (
            (None, "Body must be JSON"),
            ({"verb": "archive", "rows": [{"id": "c", "kind": "chat"}]}, "id"),
            ({"id": "b", "verb": "resolve", "rows": [{"id": "c", "kind": "chat"}]}, "verb"),
            ({"id": "b", "verb": "delete", "rows": []}, "at least one"),
            ({"id": "b", "verb": "delete", "rows": [{"id": "c", "kind": "canvas"}]}, "kind"),
            ({"id": "b", "verb": "delete", "rows": [{"id": "c", "kind": "session"}]}, "session"),
        ):
            with self.subTest(body=body):
                with self.assertRaises(batch.BatchError) as raised:
                    batch.parse(body)
                self.assertIn(words, str(raised.exception))


class Keeping(unittest.TestCase):
    """What the record keeps for a device to read back, and what it lets go of."""

    def setUp(self) -> None:
        batch._reset()
        self.addCleanup(batch._reset)

    def test_a_record_a_dead_task_left_running_is_let_go(self) -> None:
        with mock.patch.object(batch, "now_ms", lambda: 1_000):
            batch.begin("s", "stuck", "archive", 1)
        with mock.patch.object(batch, "now_ms", lambda: 1_000 + batch.STALE_MS + 1):
            batch.begin("s", "next", "archive", 1)
        self.assertIsNone(batch.read("s", "stuck"), "never read as running for ever")
        self.assertEqual(batch.read("s", "next")["state"], "running")

    def test_the_cap_lets_the_oldest_finished_go_and_never_a_running_one(self) -> None:
        for n in range(batch.KEEP_MAX):
            batch.begin("s", f"done-{n}", "delete", 1)
            batch.finish("s", f"done-{n}")
        batch.begin("s", "running", "delete", 1)
        batch.begin("s", "one-more", "delete", 1)
        self.assertIsNone(batch.read("s", "done-0"), "the oldest finished batch goes first")
        self.assertEqual(batch.read("s", "running")["state"], "running")


class TheRoute(unittest.TestCase):
    """`POST batch` answers 202 at once and the rows are worked behind it; `GET batch/{id}` reads it."""

    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        batch._reset()
        self.addCleanup(batch._reset)
        self.closed: List[str] = []
        self.disbanded: List[str] = []
        starting = mock.patch.object(
            closes, "start", lambda path, home, session_id: self.closed.append(session_id) or {}
        )
        starting.start()
        self.addCleanup(starting.stop)

        def disband(room_id: str, cancel_id: Any = None, **_: Any) -> Dict[str, Any]:
            if room_id == "r-gone":
                raise rooms.RoomError("That room is already gone.", 404)
            self.disbanded.append(room_id)
            return {}

        disbanding = mock.patch.object(rooms, "disband_room", disband)
        disbanding.start()
        self.addCleanup(disbanding.stop)
        self.app = wire(self, RouteAdapter())

    def seed(self, chat_id: str, session_id: Optional[str] = None) -> None:
        value: Dict[str, Any] = {"title": chat_id}
        if session_id:
            value["hermesSessionId"] = session_id
        chats.merge(db_path(self.home), {chat_id: {"at": 5, "value": value}})

    def run_batch(self, body: Dict[str, Any]) -> Dict[str, Any]:
        """The press, then the batch read back until the host says it is done."""

        async def go() -> Dict[str, Any]:
            started = await route(self.app, START, "POST")(request(START, body=body))
            self.assertEqual(started["status"], 202, "answered before any row is written")
            self.assertEqual(started["payload"]["state"], "running")
            reader = route(self.app, READ, "GET")
            for _ in range(200):
                answer = await reader(request(READ, match={"batch_id": body["id"]}))
                if answer["payload"]["state"] == "done":
                    return answer["payload"]
                await asyncio.sleep(0.01)
            self.fail("the batch never finished")

        return asyncio.run(go())

    def test_archive_writes_hermess_flag_and_starts_a_sessions_close(self) -> None:
        path = store(self.home, chain("gots-1") + chain("gots-2"))
        self.seed("c1", "gots-1")
        self.seed("c2", "gots-2")
        self.seed("c-new")
        done = self.run_batch(
            {
                "id": "b-archive",
                "verb": "archive",
                "rows": [
                    {"id": "c1", "kind": "chat"},
                    {"id": "c2", "kind": "session", "session": "gots-2"},
                    # A chat nothing was said in has no flag to take: not a refusal.
                    {"id": "c-new", "kind": "chat"},
                    # A room's archive is its own mark, carried by the merge.
                    {"id": "r1", "kind": "room"},
                ],
            }
        )
        self.assertEqual((done["total"], done["done"], done["refused"]), (4, 4, []))
        self.assertEqual([held(path, "gots-1"), held(path, "gots-2")], [1, 1], "Hermes's own flag")
        self.assertTrue(chats.one(db_path(self.home), "c1")["value"]["archived"], "and the record")
        self.assertEqual(self.closed, ["gots-2"], "the session's work closed, as its own Archive does")
        self.assertEqual(self.disbanded, [], "an archive disbands nothing")

    def test_delete_tombstones_chats_closes_sessions_and_disbands_rooms(self) -> None:
        self.seed("c1", "gots-1")
        self.seed("c2", "gots-2")
        done = self.run_batch(
            {
                "id": "b-delete",
                "verb": "delete",
                "rows": [
                    {"id": "c1", "kind": "chat"},
                    {"id": "c2", "kind": "session", "session": "gots-2"},
                    {"id": "r1", "kind": "room"},
                    {"id": "r-gone", "kind": "room"},
                ],
            }
        )
        self.assertEqual(done["done"], 4, "one row refused never stops the rest")
        self.assertEqual(
            done["refused"], [{"id": "r-gone", "error": "That room is already gone."}]
        )
        self.assertTrue(chats.one(db_path(self.home), "c1")["deleted"], "the chat tombstoned")
        self.assertTrue(chats.one(db_path(self.home), "c2")["deleted"])
        self.assertEqual(self.closed, ["gots-2"])
        self.assertEqual(self.disbanded, ["r1"])

    def test_a_row_whose_act_throws_is_refused_and_the_rest_still_run(self) -> None:
        self.seed("c1", "gots-1")
        self.seed("c2", "gots-2")

        def tombstone(path: Any, chat_id: str, now: Any = None) -> None:
            if chat_id == "c1":
                raise OSError("disk full")
            original(path, chat_id, now)

        original = chats.tombstone
        with mock.patch.object(chats, "tombstone", tombstone):
            done = self.run_batch(
                {
                    "id": "b-throws",
                    "verb": "delete",
                    "rows": [{"id": "c1", "kind": "chat"}, {"id": "c2", "kind": "chat"}],
                }
            )
        self.assertEqual(
            done["refused"], [{"id": "c1", "error": "That row couldn't be written on the host."}]
        )
        self.assertTrue(chats.one(db_path(self.home), "c2")["deleted"], "the next row still ran")

    def test_the_same_press_sent_twice_is_one_batch(self) -> None:
        self.seed("c1", "gots-1")
        body = {"id": "b-twice", "verb": "delete", "rows": [{"id": "c1", "kind": "chat"}]}
        self.run_batch(body)
        again = asyncio.run(route(self.app, START, "POST")(request(START, body=body)))
        self.assertEqual(again["payload"]["state"], "done", "the batch already finished")

    def test_an_unknown_batch_reads_as_none_and_never_404(self) -> None:
        answer = asyncio.run(
            route(self.app, READ, "GET")(request(READ, match={"batch_id": "nothing"}))
        )
        self.assertEqual(answer["status"], 200)
        self.assertEqual(answer["payload"]["state"], "none")

    def test_a_bad_body_is_refused_in_words(self) -> None:
        answer = asyncio.run(
            route(self.app, START, "POST")(request(START, body={"id": "b", "verb": "nope"}))
        )
        self.assertEqual(answer["status"], 400)


if __name__ == "__main__":
    unittest.main()
