"""The chat list's saved-draft text and picked mode, and the size cap they fit under.

Run: python3 -m unittest plugin.tests.test_chats -v
"""

from __future__ import annotations

import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from plugin import chats
from plugin.store import SCHEMA_VERSION, db_path
from plugin.tests._helpers import room_marks


class DraftsAndModes(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = db_path(Path(self.tmp.name))

    def test_a_newer_record_carries_its_saved_draft_and_mode(self):
        chats.merge(
            self.path, {"a": {"at": 1, "value": {"draftAt": 1, "draftText": "old", "mode": "accept_edits"}}}
        )
        merged = chats.merge(
            self.path, {"a": {"at": 2, "value": {"draftAt": 2, "draftText": "new", "mode": "plan"}}}
        )
        self.assertEqual(merged["a"]["value"], {"draftAt": 2, "draftText": "new", "mode": "plan"})

    def test_an_older_record_does_not_overwrite_the_saved_draft(self):
        chats.merge(self.path, {"a": {"at": 5, "value": {"draftAt": 5, "draftText": "kept"}}})
        merged = chats.merge(self.path, {"a": {"at": 2, "value": {"draftAt": 2, "draftText": "stale"}}})
        self.assertEqual(merged["a"]["value"]["draftText"], "kept")

    def test_a_live_composers_text_is_not_stored(self):
        merged = chats.merge(
            self.path, {"a": {"at": 1, "value": {"draftText": "half a thought", "mode": "plan"}}}
        )
        self.assertEqual(merged["a"]["value"], {"mode": "plan"})
        conn = sqlite3.connect(self.path)
        stored = conn.execute("SELECT value FROM chats WHERE id = 'a'").fetchone()[0]
        conn.close()
        self.assertNotIn("half a thought", stored)

    def test_a_twenty_kb_saved_draft_is_accepted(self):
        merged = chats.merge(
            self.path, {"a": {"at": 1, "value": {"draftAt": 1, "draftText": "x" * (20 * 1024)}}}
        )
        self.assertEqual(len(merged["a"]["value"]["draftText"]), 20 * 1024)

    def test_a_record_over_64_kb_is_rejected_whole(self):
        with self.assertRaises(chats.InvalidChats):
            chats.merge(
                self.path,
                {
                    "a": {"at": 1, "value": {"draftAt": 1, "draftText": "x" * (64 * 1024)}},
                    "b": {"at": 1, "value": {}},
                },
            )
        self.assertEqual(chats.read(self.path), {})

    def test_a_store_at_v53_keeps_a_saved_draft_and_loses_a_live_one(self):
        chats.merge(self.path, {"saved": {"at": 5, "value": {"mode": "plan"}}})
        chats.merge(self.path, {"typed": {"at": 5, "value": {"mode": "plan"}}})
        conn = sqlite3.connect(self.path)
        for chat_id, value in (
            ("saved", {"draftAt": 5, "draftText": "keep me", "mode": "plan"}),
            ("typed", {"draftText": "half a thought", "mode": "plan"}),
        ):
            conn.execute(
                "UPDATE chats SET value = ? WHERE id = ?", (json.dumps(value), chat_id)
            )
        conn.execute("PRAGMA user_version = 53")
        conn.commit()
        conn.close()
        merged = chats.read(self.path)
        self.assertEqual(merged["saved"]["value"], {"draftAt": 5, "draftText": "keep me", "mode": "plan"})
        self.assertEqual(merged["typed"]["value"], {"mode": "plan"})
        conn = sqlite3.connect(self.path)
        version = conn.execute("PRAGMA user_version").fetchone()[0]
        at = conn.execute("SELECT at FROM chats WHERE id = 'saved'").fetchone()[0]
        conn.close()
        self.assertEqual(version, SCHEMA_VERSION)
        self.assertEqual(at, 5, "the chat's own clock is left where the last write put it")


class SessionPins(unittest.TestCase):
    """A chat found by the session a run is posted on, and the model its record pins it to.

    Two keys exist: a session-keyed record is keyed by the session id, one the app made is keyed by
    the chat id with the session in its value. A run knows only the session id, so the lookup has to
    find either, and a closed record is no session at all.
    """

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = db_path(Path(self.tmp.name))

    def merge(self, chat_id, value, at=1):
        return chats.merge(self.path, {chat_id: {"at": at, "value": value}})

    def test_a_session_keyed_record_is_found_by_its_own_id(self):
        # A session-keyed record: the id it is keyed by is the session the run goes to.
        self.merge(
            "gots-afk-1",
            {
                "hermesSessionId": "gots-afk-1",
                "modelChoice": {"provider": "deepseek", "model": "deepseek-v4-pro"},
            },
        )
        found = chats.by_session(self.path, "gots-afk-1")
        self.assertEqual(chats.choice(found), {"provider": "deepseek", "model": "deepseek-v4-pro"})

    def test_a_chat_keyed_record_is_found_by_the_session_its_value_names(self):
        # The app's own record: a chat id for a key, the Hermes session inside the value.
        self.merge(
            "chat-1",
            {
                "hermesSessionId": "gots-chat-1",
                "modelChoice": {"provider": "openrouter", "model": "anthropic/claude-sonnet-4.5"},
            },
        )
        found = chats.by_session(self.path, "gots-chat-1")
        self.assertEqual(
            chats.choice(found), {"provider": "openrouter", "model": "anthropic/claude-sonnet-4.5"}
        )

    def test_a_session_with_no_record_or_no_pick_pins_nothing(self):
        self.assertEqual(chats.by_session(self.path, "gots-nothing"), None)
        self.merge("chat-1", {"hermesSessionId": "gots-chat-1"})
        self.assertIsNone(chats.choice(chats.by_session(self.path, "gots-chat-1")))
        self.assertIsNone(chats.by_session(self.path, ""))

    def test_a_closed_record_is_no_session(self):
        # A resolve or a discard in the app, and a deletion outright: the session is over, and
        # nothing posts a run of one.
        self.merge("chat-1", {"hermesSessionId": "s", "discardedAt": 2}, at=5)
        self.merge("chat-2", {"hermesSessionId": "t", "resolvedAt": 2}, at=5)
        chats.merge(self.path, {"gots-afk-1": {"at": 6, "deleted": True}})
        for session_id in ("s", "t", "gots-afk-1"):
            self.assertIsNone(chats.by_session(self.path, session_id), session_id)

    def test_a_half_written_pick_pins_nothing(self):
        for number, held in enumerate(
            (
                {"provider": "openrouter"},
                {"model": "a/b"},
                {"provider": "", "model": "a/b"},
                {"provider": "openrouter", "model": ""},
                {"provider": 1, "model": "a/b"},
                {},
                "openrouter/a/b",
            ),
            start=1,
        ):
            self.merge("chat-1", {"hermesSessionId": "s", "modelChoice": held}, at=number)
            self.assertIsNone(
                chats.choice(chats.by_session(self.path, "s")),
                f"{held}: a run told one name and not the other is refused, not guessed at",
            )

    def test_a_record_that_is_not_a_chat_pins_nothing(self):
        self.assertIsNone(chats.choice(None))
        self.assertIsNone(chats.choice({"at": 1, "deleted": True}))
        self.assertIsNone(chats.choice({"at": 1, "value": {"modelChoice": {}}}))

    def test_a_store_already_at_v42_gains_the_session_index(self):
        # v42 shipped on this branch before the expression index joined the block, so a store that
        # took it never ran the block again and never built the index: the bump to 43 is that block
        # reached once more. The query answers either way — this is the scan it was there to save.
        self.merge("chat-1", {"hermesSessionId": "s"})
        conn = sqlite3.connect(self.path)
        conn.execute("DROP INDEX chat_session")
        conn.execute("PRAGMA user_version = 42")
        conn.commit()
        conn.close()
        chats.by_session(self.path, "s")
        conn = sqlite3.connect(self.path)
        indexes = {row[1] for row in conn.execute("PRAGMA index_list(chats)")}
        version = conn.execute("PRAGMA user_version").fetchone()[0]
        conn.close()
        self.assertEqual(version, SCHEMA_VERSION)
        self.assertIn("chat_session", indexes)


class ThePinRule(unittest.TestCase):
    """A pick is both halves or nothing, written one way and read one way.

    A project build, a wake and a triaged thread all ask this module what model a session keeps, and
    all of them name it on the run the same way: one reading and one spelling, in the one place
    that owns the rule, so no seam can drift from another and send a run somewhere the record
    never named.
    """

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = db_path(Path(self.tmp.name))

    def merge(self, chat_id, value, at=1):
        return chats.merge(self.path, {chat_id: {"at": at, "value": value}})

    def test_a_pick_names_both_halves_or_nothing(self):
        self.assertEqual(
            chats.pick("openrouter", "anthropic/claude-sonnet-4.5"),
            {"provider": "openrouter", "model": "anthropic/claude-sonnet-4.5"},
        )
        for provider, model in (
            ("", "a/b"),
            ("openrouter", ""),
            (None, "a/b"),
            ("openrouter", None),
            (1, "a/b"),
            ("openrouter", 2),
            (None, None),
        ):
            self.assertIsNone(chats.pick(provider, model), f"half a pick: {provider!r}/{model!r}")

    def test_pin_is_the_sessions_pick_or_nothing(self):
        self.merge(
            "chat-1",
            {
                "hermesSessionId": "s",
                "modelChoice": {"provider": "deepseek", "model": "deepseek-v4-pro"},
            },
        )
        self.assertEqual(
            chats.pin(self.path, "s"), {"provider": "deepseek", "model": "deepseek-v4-pro"}
        )
        self.assertIsNone(chats.pin(self.path, "gots-nothing"))
        self.assertIsNone(chats.pin(self.path, ""))

    def test_a_store_it_cannot_read_is_no_pin(self):
        """A pick is never worth losing a run over: the answer is None, not an exception."""
        broken = Path(self.tmp.name) / "plugin-data" / "gots" / "broken.db"
        broken.parent.mkdir(parents=True, exist_ok=True)
        broken.write_bytes(b"a store that isn't one")
        self.assertIsNone(chats.pin(broken, "s"))

    def test_a_pick_is_named_the_same_way_wherever_it_rides(self):
        pick = {"provider": "openrouter", "model": "anthropic/claude-sonnet-4.5"}
        self.assertEqual(
            chats.pin_fields(pick),
            {"model": "anthropic/claude-sonnet-4.5", "provider": "openrouter"},
        )
        self.assertEqual(chats.pin_fields(pick, choice=True), {"modelChoice": pick})
        self.assertEqual(chats.pin_fields(None), {}, "a session that keeps none names none")
        self.assertEqual(chats.pin_fields(None, choice=True), {})

    def test_a_pick_written_onto_a_record_round_trips_through_choice(self):
        """A thread that pins at its next send reads back as pinned, its record otherwise intact."""
        self.merge("t1", {"hermesSessionId": "s", "title": "A chat", "updatedAt": 1})
        chats.set_choice(self.path, "t1", {"provider": "deepseek", "model": "deepseek-v4-pro"})
        found = chats.by_session(self.path, "s")
        self.assertEqual(chats.choice(found), {"provider": "deepseek", "model": "deepseek-v4-pro"})
        self.assertEqual(found["value"]["title"], "A chat", "the rest of the record is kept")

    def test_the_write_beats_the_records_own_clock(self):
        # A record whose clock runs ahead of this host's still takes the pick: the merge keeps the
        # newer of the two, so the write has to be past it.
        self.merge("t1", {"hermesSessionId": "s"}, at=10**13)
        chats.set_choice(self.path, "t1", {"provider": "deepseek", "model": "deepseek-v4-pro"})
        self.assertEqual(
            chats.choice(chats.one(self.path, "t1")),
            {"provider": "deepseek", "model": "deepseek-v4-pro"},
        )

    def test_a_record_that_is_not_there_takes_no_pick(self):
        chats.set_choice(self.path, "missing", {"provider": "deepseek", "model": "deepseek-v4-pro"})
        self.assertEqual(chats.read(self.path), {}, "nothing to pin, and nothing invented")

    def test_a_home_with_no_store_is_no_pin_and_stays_that_way(self):
        missing = Path(self.tmp.name) / "elsewhere" / "gots.db"
        self.assertIsNone(chats.pin(missing, "s"))
        self.assertFalse(missing.exists(), "reading a pin never makes a store")

    def test_one_session_is_found_without_decoding_the_whole_list(self):
        """The delegation sweep asks this per conversation every 5 seconds.

        So the answer is read off the row that names the session, not by decoding every app chat
        in the store — which is what "walk the list and find one" costs per conversation, per look.
        """
        for number in range(50):
            self.merge(f"chat-{number}", {"hermesSessionId": f"other-{number}", "title": "x"}, at=1)
        self.merge(
            "chat-target",
            {
                "hermesSessionId": "gots-target",
                "modelChoice": {"provider": "deepseek", "model": "d"},
            },
            at=2,
        )
        with mock.patch.object(
            chats, "_records", side_effect=AssertionError("the whole list was read")
        ):
            found = chats.by_session(self.path, "gots-target")
        self.assertEqual(chats.choice(found), {"provider": "deepseek", "model": "d"})


class ClosedRecords(unittest.TestCase):
    """When the host reads a chat's session as over, and what an archive may still write.

    A session is put away by resolving it, by archiving it, or by deleting the chat. The archive is
    the one of those three the host itself can also write, and the one that must be able to clear
    itself: a record whose archive is closed by its own mark would stay archived for good.
    """

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = db_path(Path(self.tmp.name))

    def record(self, **value):
        """One stored chat, with the fields the case names, as the list holds it."""
        return chats.merge(self.path, {"c1": {"at": 5, "value": {"title": "A chat", **value}}})["c1"]

    def test_an_archived_record_is_closed(self):
        self.assertTrue(chats.closed(self.record(archived=True)))

    def test_a_live_record_is_open(self):
        self.assertFalse(chats.closed(self.record()))

    def test_a_legacy_discard_still_closes_it(self):
        # The mark the app wrote before a session's archive became the archive a chat has (ADR 0235).
        self.assertTrue(chats.closed(self.record(discardedAt=5)))

    def test_a_resolved_or_deleted_record_is_closed(self):
        self.assertTrue(chats.closed(self.record(resolvedAt=5)))
        self.assertTrue(chats.closed({"at": 6, "deleted": True}))

    def test_the_archive_can_be_cleared_on_an_archived_record(self):
        self.record(archived=True, pinned=True, pinnedAt=7)
        written = chats.set_archived(self.path, "c1", False, 9)
        self.assertNotIn("archived", written["value"])
        self.assertEqual(written["value"]["title"], "A chat", "the rest of the chat is kept")

    def test_an_unarchive_drops_the_legacy_discard_too(self):
        # The old mark reads as archived, so a record keeping it would put the row straight back on
        # every device that pulled it — whatever the device that unarchived had cleared here.
        self.record(archived=True, discardedAt=7)
        written = chats.set_archived(self.path, "c1", False, 9)
        self.assertNotIn("discardedAt", written["value"])
        self.assertFalse(chats.closed(chats.one(self.path, "c1")))

    def test_the_archive_can_be_taken_on_a_resolved_record(self):
        self.record(resolvedAt=5)
        written = chats.set_archived(self.path, "c1", True, 9)
        self.assertTrue(written["value"]["archived"])

    def test_a_deleted_record_takes_no_archive(self):
        chats.merge(self.path, {"c1": {"at": 5, "deleted": True}})
        self.assertIsNone(chats.set_archived(self.path, "c1", True, 9))


class RoomMarks(unittest.TestCase):
    """A room's own pin and archive: a record in this store, and never a chat (ADR 0157).

    The Host's room has no field for a pin (ADR 0157), so the app posts one record per marked room
    under the room's own id. It is stored and merged by its clock like any record — that is what
    carries a room's marks between devices — and it is no chat: the summaries a list draws and a
    single read both answer nothing for it.
    """

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = db_path(Path(self.tmp.name))

    def merge(self, chat_id, value, at=1):
        return chats.merge(self.path, {chat_id: {"at": at, "value": value}})

    def marks(self, **fields):
        """The value the app posts for one marked room."""
        return {chats.ROOM_MARKS: room_marks(**fields)}

    def test_a_mark_record_is_stored_and_merges_by_its_clock_like_any_record(self):
        self.merge("room-1", self.marks(pinned=True, pinnedAt=2, marksAt=5), at=5)
        self.assertEqual(chats.read(self.path)["room-1"]["value"], self.marks(pinned=True, pinnedAt=2, marksAt=5))
        self.merge("room-1", self.marks(archived=True, marksAt=9), at=9)
        self.assertEqual(
            chats.read(self.path)["room-1"]["value"], self.marks(archived=True, marksAt=9)
        )
        self.merge("room-1", self.marks(pinned=True, marksAt=2), at=2)
        self.assertEqual(
            chats.read(self.path)["room-1"]["value"],
            self.marks(archived=True, marksAt=9),
            "an older record is the one it replaced, exactly as for a chat",
        )

    def test_a_record_naming_roomMarks_is_no_chat_in_summaries_or_in_a_single_read(self):
        self.merge("room-1", self.marks(pinned=True, pinnedAt=7, marksAt=5), at=5)
        self.merge("chat-1", {"title": "Mine"}, at=4)
        self.assertEqual(
            [(one["id"], one["title"]) for one in chats.summaries(self.path, 10)],
            [("chat-1", "Mine")],
            "a canvas' chat picker draws no untitled chat for a room's marks",
        )
        self.assertIsNone(chats.one(self.path, "room-1"), "the other door into the store knows it too")
        self.assertEqual(chats.one(self.path, "chat-1")["value"], {"title": "Mine"})

    def test_the_predicate_names_a_mark_record_and_nothing_else(self):
        self.assertTrue(chats.carries_room_marks(self.marks()))
        for value in (
            {},
            {"title": "a chat"},
            {"room": {"id": "room-1"}},
            {"projectId": "p1"},
            {"canvasId": "c1"},
            None,
            [],
            {chats.ROOM_MARKS: None},
        ):
            self.assertFalse(chats.carries_room_marks(value), f"{value!r} is not a mark record")


if __name__ == "__main__":
    unittest.main()
