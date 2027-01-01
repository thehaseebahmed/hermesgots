"""A chat's pin is Hermes's own ``sessions.pinned`` flag, and that flag is what spares it from the
idle auto-archive sweep (ADR 0204).

Hermes archives a session nobody has touched for ``sessions.auto_archive_days``, and Gots already
draws an archived session as archived (ADR 0159). The sweep spares a pinned session, but a pin made
in Gots used to live only on the chat's record — so the sweep put away a chat the reader had pinned.
So the plugin writes Hermes's flag when a reader pins, reads Hermes's flag back into every list
answer (one way only, so a device's own pin is never stripped), and a deliberate archive here clears
the sweep's ``auto_archived`` provenance the way Hermes's own archive does.

Run: python3 -m unittest plugin.tests.test_chat_pin -v
"""

from __future__ import annotations

import asyncio
import json
import sqlite3
import unittest
from contextlib import closing
from pathlib import Path
from typing import Any, Dict, Iterable, Optional
from unittest import mock

import plugin
from plugin import chats, rooms, sessions
from plugin.store import db_path
from plugin.tests._helpers import FakeWeb, RouteAdapter, route, temp_hermes_home, wire

PIN_PATH = plugin.PREFIX + "/chats/{chat_id}/pinned"


def store(
    home: Path,
    rows: Iterable[Dict[str, Any]],
    *,
    pinned: bool = True,
    provenance: bool = True,
    archived: bool = True,
) -> Path:
    """A Hermes ``state.db`` holding these sessions.

    ``pinned`` off builds a schema from before the pin column, ``provenance`` off one from before the
    sweep's ``auto_archived``, and ``archived`` off one from before the archive — the three hosts a
    write has to answer without raising.
    """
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
    ]
    if archived:
        columns.append("archived INTEGER NOT NULL DEFAULT 0")
    if pinned:
        columns.append("pinned INTEGER NOT NULL DEFAULT 0")
    if provenance:
        columns.append("auto_archived INTEGER NOT NULL DEFAULT 0")
    with closing(sqlite3.connect(path)) as conn:
        conn.execute(f"CREATE TABLE sessions ({', '.join(columns)})")
        for row in rows:
            names = ", ".join(row)
            marks = ", ".join("?" for _ in row)
            conn.execute(f"INSERT INTO sessions ({names}) VALUES ({marks})", tuple(row.values()))
        conn.commit()
    return path


def chain(*ids: str, **flags: Any) -> list[Dict[str, Any]]:
    """Hermes's rows for a compression lineage, oldest first: every row but the tip compacted."""
    return [
        {
            "id": session_id,
            "parent_session_id": ids[i - 1] if i else None,
            "end_reason": "compression" if i < len(ids) - 1 else None,
            **flags,
        }
        for i, session_id in enumerate(ids)
    ]


def held(path: Path, session_id: str, column: str = "pinned") -> Optional[int]:
    """One stored flag on one row, or None when the store has no such row or column."""
    with closing(sqlite3.connect(path)) as conn:
        try:
            row = conn.execute(f"SELECT {column} FROM sessions WHERE id = ?", (session_id,)).fetchone()
        except sqlite3.OperationalError:
            return None
    return None if row is None else row[0]


class TempHome(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)


class SetPinned(TempHome):
    """The flag written on the chat's session, through the lineage Hermes lists it by."""

    def test_the_flag_lands_on_the_live_tip_as_well_as_the_first_session(self) -> None:
        path = store(self.home, chain("gots-root", "gots-mid", "gots-tip"))
        self.assertIsNone(sessions.set_pinned(self.home, "gots-root", True))
        self.assertEqual(
            {name: held(path, name) for name in ("gots-root", "gots-mid", "gots-tip")},
            {"gots-root": 1, "gots-mid": 1, "gots-tip": 1},
            "Hermes spares a lineage by the flag its tip carries, so the whole chain takes it",
        )

    def test_an_id_from_the_middle_of_the_chain_writes_the_whole_chain(self) -> None:
        path = store(self.home, chain("gots-root", "gots-mid", "gots-tip"))
        self.assertIsNone(sessions.set_pinned(self.home, "gots-mid", True))
        self.assertEqual([held(path, name) for name in ("gots-root", "gots-mid", "gots-tip")], [1, 1, 1])

    def test_unpinning_clears_the_whole_chain(self) -> None:
        path = store(self.home, chain("gots-root", "gots-tip"))
        sessions.set_pinned(self.home, "gots-root", True)
        self.assertIsNone(sessions.set_pinned(self.home, "gots-root", False))
        self.assertEqual([held(path, name) for name in ("gots-root", "gots-tip")], [0, 0])

    def test_a_child_of_a_session_that_was_not_compacted_is_another_conversation(self) -> None:
        path = store(
            self.home,
            [
                {"id": "gots-root", "parent_session_id": None, "end_reason": "cli_close"},
                {"id": "gots-kid", "parent_session_id": "gots-root", "end_reason": None},
            ],
        )
        sessions.set_pinned(self.home, "gots-root", True)
        self.assertEqual(held(path, "gots-root"), 1)
        self.assertEqual(held(path, "gots-kid"), 0, "another conversation, and not this chat's")

    def test_a_store_without_the_column_is_a_reason_and_not_a_crash(self) -> None:
        store(self.home, chain("gots-root"), pinned=False)
        self.assertEqual(
            sessions.set_pinned(self.home, "gots-root", True),
            sessions.NO_PIN_FLAG,
            "an older schema says so, rather than raising across the route",
        )

    def test_a_store_with_no_sessions_table_is_a_reason_too(self) -> None:
        with closing(sqlite3.connect(self.home / "state.db")) as conn:
            conn.execute("CREATE TABLE something_else (id TEXT)")
            conn.commit()
        self.assertEqual(sessions.set_pinned(self.home, "gots-root", True), sessions.NO_PIN_FLAG)

    def test_a_home_with_no_store_is_a_reason_and_plants_nothing(self) -> None:
        self.assertEqual(sessions.set_pinned(self.home, "gots-root", True), sessions.NO_STORE)
        self.assertFalse((self.home / "state.db").exists(), "a write never makes a store")

    def test_a_session_the_store_has_never_seen_is_a_reason(self) -> None:
        store(self.home, chain("gots-root"))
        self.assertEqual(sessions.set_pinned(self.home, "gots-gone", True), sessions.NO_SESSION)

    def test_both_flags_are_read_in_one_pass_over_the_store(self) -> None:
        store(self.home, [{"id": "a", "pinned": 1, "archived": 0}, {"id": "b", "pinned": 0}])
        state = sessions.list_state(self.home)
        self.assertEqual(state.pinned, {"a": True, "b": False})
        self.assertEqual(state.archived, {"a": False, "b": False})

    def test_a_store_from_before_the_pin_column_answers_no_pins(self) -> None:
        store(self.home, [{"id": "a"}], pinned=False)
        self.assertEqual(sessions.list_state(self.home).pinned, {}, "a host that can't say keeps the row")

    def test_a_home_with_no_store_answers_no_flags_at_all(self) -> None:
        state = sessions.list_state(self.home / "elsewhere")
        self.assertEqual((state.archived, state.pinned), ({}, {}))


class CarryingPin(unittest.TestCase):
    """The list answer, with Hermes's pin laid over the chats whose session it holds — one way."""

    def record(self, **value: Any) -> Dict[str, Any]:
        return {"at": 5, "value": value}

    def test_a_pin_set_in_hermes_pins_the_chat_in_gots(self) -> None:
        records = {"c1": self.record(hermesSessionId="s1", title="Mine")}
        carried = chats.carrying_pin(records, {"s1": True})
        self.assertEqual(
            carried["c1"]["value"],
            {"hermesSessionId": "s1", "title": "Mine", "pinned": True},
            "a clockless pin: Hermes's column has none, and the app reads it as the earliest",
        )
        self.assertEqual(records["c1"]["value"], {"hermesSessionId": "s1", "title": "Mine"})

    def test_a_pin_taken_off_in_hermes_stays_where_the_device_put_it(self) -> None:
        records = {"c1": self.record(hermesSessionId="s1", pinned=True, pinnedAt=7)}
        self.assertEqual(
            chats.carrying_pin(records, {"s1": False}),
            records,
            "the lay is add-only: an app from before the route pins on its own device",
        )

    def test_a_record_already_pinned_keeps_its_clock(self) -> None:
        records = {"c1": self.record(hermesSessionId="s1", pinned=True, pinnedAt=7)}
        self.assertEqual(chats.carrying_pin(records, {"s1": True}), records)

    def test_a_record_whose_session_the_store_does_not_name_keeps_its_own_mark(self) -> None:
        records = {"gone": self.record(hermesSessionId="elsewhere"), "unstarted": self.record(title="No session")}
        self.assertEqual(chats.carrying_pin(records, {"s1": True}), records)

    def test_a_rooms_mark_record_carries_no_pin(self) -> None:
        records = {"room-1": self.record(**{chats.ROOM_MARKS: {"pinned": False}})}
        self.assertEqual(chats.carrying_pin(records, {"room-1": True}), records, "a room keeps its own mark")

    def test_a_store_with_no_flags_leaves_every_record_as_it_was(self) -> None:
        records = {"c1": self.record(hermesSessionId="s1")}
        self.assertEqual(chats.carrying_pin(records, {}), records)

    def test_a_deletion_is_still_a_deletion(self) -> None:
        records = {"c1": {"at": 5, "deleted": True}}
        self.assertEqual(chats.carrying_pin(records, {"c1": True}), records)

    def test_a_pin_it_lays_in_takes_the_next_clock(self) -> None:
        records = {"c1": {"at": 5, "value": {"hermesSessionId": "s1"}}}
        carried = chats.carrying_pin(records, {"s1": True})
        self.assertGreater(
            carried["c1"]["at"],
            5,
            "the app applies a remote record only when its clock is strictly newer (mergeDocs)",
        )

    def test_a_record_it_leaves_alone_keeps_its_clock(self) -> None:
        records = {"c1": {"at": 5, "value": {"hermesSessionId": "s1", "pinned": True}}}
        self.assertEqual(chats.carrying_pin(records, {"s1": True})["c1"]["at"], 5)


class _Url:
    """A request's URL, as far as a chat route reads one."""

    def __init__(self, path: str) -> None:
        self.path = path
        self.query: Dict[str, Any] = {}

    def __str__(self) -> str:
        return f"http://host{self.path}"


def ask(case, path: str, *, method: Optional[str] = None, match: Optional[Dict[str, str]] = None,
        body: Any = None, unreadable: bool = False) -> Dict[str, Any]:
    """One request through the plugin's own wiring, answered as the route answers it."""
    request = FakeWeb.Request()
    request.headers = {}
    request.match_info = dict(match or {})
    request.query = {}
    request.content_length = None
    request.path = path
    request.url = _Url(path)

    async def read() -> Any:
        if unreadable:
            raise ValueError("Expecting value: line 1 column 1 (char 0)")
        return body

    async def text() -> str:
        return "{not json" if unreadable else ("" if body is None else json.dumps(body))

    request.json = read
    request.text = text
    app = wire(case, RouteAdapter())
    return asyncio.run(route(app, path, method)(request))


class ThePinRoute(TempHome):
    """`POST /chats/{id}/pinned`: Hermes's flag, and one honest answer."""

    def seed(self, session_id: Optional[str] = "gots-1", **value: Any) -> Dict[str, Dict[str, Any]]:
        record = {"title": "A chat", "pinned": True, "pinnedAt": 7, **(value or {})}
        if session_id:
            record["hermesSessionId"] = session_id
        return chats.merge(db_path(self.home), {"c1": {"at": 5, "value": record}})

    def pinned(self, match: Optional[Dict[str, str]] = None, **body: Any) -> Dict[str, Any]:
        return ask(self, PIN_PATH, method="POST", match=match or {"chat_id": "c1"}, body=body)

    def test_the_route_writes_the_flag(self) -> None:
        path = store(self.home, chain("gots-1"))
        self.seed()
        answer = self.pinned(pinned=True)
        self.assertEqual(answer["status"], 200)
        self.assertEqual(
            answer["payload"],
            {"object": "gots.chat.pinned", "pinned": True, "host": True},
        )
        self.assertEqual(held(path, "gots-1"), 1, "Hermes's own flag, which the sweep reads")
        record = chats.one(db_path(self.home), "c1")
        self.assertEqual(record["value"]["pinned"], True, "and the chat's own record is left as it was")
        self.assertEqual(record["value"]["pinnedAt"], 7, "the app's clock is the app's to write")

    def test_unpinning_writes_the_flag_off(self) -> None:
        path = store(self.home, chain("gots-1"))
        self.seed()
        sessions.set_pinned(self.home, "gots-1", True)
        answer = self.pinned(pinned=False)
        self.assertEqual(answer["payload"]["pinned"], False)
        self.assertEqual(held(path, "gots-1"), 0)

    def test_a_store_without_the_column_answers_that_the_host_took_no_flag(self) -> None:
        store(self.home, chain("gots-1"), pinned=False)
        self.seed()
        answer = self.pinned(pinned=True)
        self.assertEqual(answer["status"], 200)
        self.assertEqual(answer["payload"]["host"], False, "the app keeps its pin on the device")

    def test_a_home_with_no_store_answers_the_same_way(self) -> None:
        self.seed()
        self.assertEqual(self.pinned(pinned=True)["payload"]["host"], False)

    def test_a_chat_with_no_session_is_a_404(self) -> None:
        self.seed(session_id=None)
        self.assertEqual(self.pinned(pinned=True)["status"], 404)

    def test_a_chat_that_is_not_there_is_a_404(self) -> None:
        self.assertEqual(self.pinned(match={"chat_id": "gone"}, pinned=True)["status"], 404)

    def test_a_body_that_is_not_a_bool_is_a_400(self) -> None:
        self.seed()
        for body in ({"pinned": "yes"}, {"pinned": 1}, {}, {"pinned": None}):
            with self.subTest(body=body):
                self.assertEqual(self.pinned(**body)["status"], 400, f"{body} is no flag")
        self.assertEqual(ask(self, PIN_PATH, method="POST", match={"chat_id": "c1"},
                             unreadable=True)["status"], 400)

    def test_main_is_refused_a_pin_and_allowed_its_removal(self) -> None:
        main_session = chats.own_main_id(db_path(self.home))
        path = store(self.home, [{"id": main_session, "title": "Bot Chat", "hidden": 1, "started_at": 1.0}])
        chats.merge(
            db_path(self.home),
            {"main": {"at": 5, "value": {"title": "Main", "hermesSessionId": main_session}}},
        )
        answer = ask(self, PIN_PATH, method="POST", match={"chat_id": "main"}, body={"pinned": True})
        self.assertEqual(answer["status"], 409, "Main stands where it stands (G2)")
        self.assertEqual(held(path, main_session), 0, "and Hermes is not asked for it")
        answer = ask(self, PIN_PATH, method="POST", match={"chat_id": "main"}, body={"pinned": False})
        self.assertEqual(answer["status"], 200, "an unpin is always allowed")

    def test_a_list_answer_reflects_a_session_pinned_in_the_store(self) -> None:
        store(self.home, chain("gots-1"))
        chats.merge(
            db_path(self.home),
            {"c1": {"at": 5, "value": {"title": "A chat", "hermesSessionId": "gots-1"}}},
        )
        # A Host with no rooms: what this case reads is the chats beside its projection (ADR 0116).
        with mock.patch.object(rooms, "chat_records", return_value={}):
            listed = ask(self, plugin.PREFIX + "/chats")["payload"]["chats"]
            self.assertNotIn("pinned", listed["c1"]["value"], "a row nothing pinned carries no pin")
            sessions.set_pinned(self.home, "gots-1", True)
            self.assertEqual(
                ask(self, plugin.PREFIX + "/chats")["payload"]["chats"]["c1"]["value"].get("pinned"),
                True,
                "a pin made on the Dashboard stands the row here (ADR 0204)",
            )


if __name__ == "__main__":
    unittest.main()
