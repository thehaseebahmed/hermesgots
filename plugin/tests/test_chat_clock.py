"""A chat record's clock follows its session's newest activity (ADR 0371).

The Code list dates a row at the chat record's ``updatedAt``, and the app alone wrote that clock,
when it created the chat or sent a message. A session whose bot keeps working kept its row dated at
the send while its messages read "now". The list answer now lays the session's
``last_activity_at`` over the record, the way it lays in Hermes's archive and pin flags.

Run: python3 -m unittest plugin.tests.test_chat_clock -v
"""

from __future__ import annotations

import asyncio
import sqlite3
import unittest
from contextlib import closing
from pathlib import Path
from typing import Any, Dict
from unittest import mock

import plugin
from plugin import chats, rooms, sessions
from plugin.store import db_path
from plugin.tests._helpers import FakeWeb, RouteAdapter, route, temp_hermes_home, wire

T0 = 1_798_870_000_000  # the device clock, in ms, when the message went out
ACTIVITY = T0 + 12 * 60_000  # Hermes's last_activity_at, twelve minutes later

LIST = plugin.PREFIX + "/chats"


def store(
    home: Path,
    *,
    session_id: str = "gots-code-1",
    activity: float = ACTIVITY / 1000,
    column: bool = True,
) -> Path:
    """A Hermes state.db holding one session, with or without the activity column."""
    home.mkdir(parents=True, exist_ok=True)
    path = home / "state.db"
    columns = [
        "id TEXT PRIMARY KEY",
        "parent_session_id TEXT",
        "end_reason TEXT",
        "model_config TEXT",
        "source TEXT",
        "title TEXT",
        "started_at REAL",
        "hidden INTEGER NOT NULL DEFAULT 0",
        "archived INTEGER NOT NULL DEFAULT 0",
        "pinned INTEGER NOT NULL DEFAULT 0",
    ]
    if column:
        columns.append("last_activity_at REAL")
    with closing(sqlite3.connect(path)) as conn:
        conn.execute(f"CREATE TABLE sessions ({', '.join(columns)})")
        names = ["id", "started_at"] + (["last_activity_at"] if column else [])
        marks = ", ".join("?" for _ in names)
        values = (session_id, T0 / 1000, activity) if column else (session_id, T0 / 1000)
        conn.execute(f"INSERT INTO sessions ({', '.join(names)}) VALUES ({marks})", values)
        conn.commit()
    return path


class _Url:
    """A request's URL, as far as a chat route reads one."""

    def __init__(self, path: str) -> None:
        self.path = path
        self.query: Dict[str, Any] = {}

    def __str__(self) -> str:
        return f"http://host{self.path}"


def ask(case: unittest.TestCase, path: str) -> Dict[str, Any]:
    """GET ``path`` through the plugin's own wiring, answered as the route answers it."""
    request = FakeWeb.Request()
    request.headers = {}
    request.match_info = {}
    request.query = {}
    request.content_length = None
    request.path = path
    request.url = _Url(path)

    async def read() -> Any:
        return None

    async def text() -> str:
        return ""

    request.json = read
    request.text = text
    app = wire(case, RouteAdapter())
    return asyncio.run(route(app, path, "GET")(request))


class TheListAnswer(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)

    def record(self, session_id: str = "gots-code-1", **value: Any) -> None:
        chats.merge(
            db_path(self.home),
            {
                "c1": {
                    "at": 5,
                    "value": {
                        "title": "Fix the flapping",
                        "hermesSessionId": session_id,
                        "projectId": "p1",
                        "createdAt": T0,
                        "updatedAt": T0,
                        **value,
                    },
                }
            },
        )

    def listed(self) -> Dict[str, Any]:
        with mock.patch.object(rooms, "chat_records", return_value={}):
            return ask(self, LIST)["payload"]["chats"]["c1"]

    def test_list_dates_a_code_session_at_its_last_activity(self) -> None:
        store(self.home)
        self.record()
        listed = self.listed()
        self.assertEqual(
            listed["value"]["updatedAt"],
            ACTIVITY,
            "the list clock follows the session's last activity, not the send",
        )
        self.assertGreater(listed["at"], 5, "the change clock moves so every device takes it")

    def test_a_record_ahead_of_its_session_keeps_its_clock(self) -> None:
        store(self.home, activity=(T0 - 60_000) / 1000)
        self.record()
        listed = self.listed()
        self.assertEqual(listed["value"]["updatedAt"], T0, "a device clock ahead is not pulled back")
        self.assertEqual(listed["at"], 5, "nothing changed, so the change clock stays put")

    def test_a_record_already_dated_at_the_activity_keeps_its_clock(self) -> None:
        store(self.home)
        self.record(updatedAt=ACTIVITY)
        self.assertEqual(self.listed()["at"], 5, "no clock moves for a record already there")

    def test_a_store_without_the_activity_column_leaves_the_record_as_it_was(self) -> None:
        store(self.home, column=False)
        self.assertEqual(sessions.list_state(self.home).activity, {})
        self.record()
        listed = self.listed()
        self.assertEqual(listed["value"]["updatedAt"], T0)
        self.assertEqual(listed["at"], 5)

    def test_a_session_the_store_does_not_name_leaves_the_record_as_it_was(self) -> None:
        store(self.home, session_id="gots-other")
        self.record()
        listed = self.listed()
        self.assertEqual(listed["value"]["updatedAt"], T0)
        self.assertEqual(listed["at"], 5)

    def test_a_room_mark_record_and_a_deletion_keep_what_they_hold(self) -> None:
        mark = {"at": 5, "value": {"roomMarks": True, "hermesSessionId": "gots-code-1"}}
        gone = {"at": 9, "deleted": True}
        carried = chats.carrying_activity(
            {"mark": mark, "gone": gone}, {"gots-code-1": ACTIVITY}
        )
        self.assertEqual(carried, {"mark": mark, "gone": gone})

    def test_the_activity_reads_once_with_the_flags(self) -> None:
        store(self.home)
        state = sessions.list_state(self.home)
        self.assertEqual(state.activity, {"gots-code-1": ACTIVITY})


if __name__ == "__main__":
    unittest.main()
