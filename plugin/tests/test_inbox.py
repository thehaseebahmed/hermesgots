"""Routine answers kept in the bot's inbox until read.

Run: python3 -m unittest plugin.tests.test_inbox -v
"""

from __future__ import annotations

import asyncio
import sqlite3
import unittest
from unittest import mock

import plugin
from plugin import inbox, routine_row
from plugin.store import SCHEMA_VERSION, connect, db_path
from plugin.tests._helpers import FakeWeb, RouteAdapter, route, temp_hermes_home, wire

JOB = "job-1"
RUN = "cron_job-1_99"
NAME = "Morning watch"
TEXT = "The tide turns at 06:40."


class FakeSessionStore:
    """Hermes's session store at the boundary a chat start uses: sessions, transcript, append."""

    def __init__(self) -> None:
        self.sessions = {}
        self.rows = []
        self.fail_create = False
        self.fail_append = False

    def get_session(self, session_id):
        return self.sessions.get(session_id)

    def create_session(self, session_id, source=None, **kwargs):
        if self.fail_create:
            raise RuntimeError("store unavailable")
        if session_id not in self.sessions:
            self.sessions[session_id] = {"id": session_id, "source": source}
        return session_id

    def get_messages(self, session_id, include_ancestors=False, include_compacted=False):
        return [row for row in self.rows if row["session_id"] == session_id]

    def append_message(self, session_id, role, content=None, display_kind=None,
                       display_metadata=None, **kwargs):
        if self.fail_append:
            raise RuntimeError("store unavailable")
        self.rows.append({
            "session_id": session_id, "role": role, "content": content,
            "display_kind": display_kind, "display_metadata": display_metadata,
            "timestamp": kwargs.get("timestamp"),
        })
        return len(self.rows)


class InboxStoreTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.path = db_path(self.home)

    def test_an_item_is_keyed_by_job_and_run(self) -> None:
        self.assertTrue(inbox.add(self.path, JOB, RUN, NAME, TEXT, at=1_000))
        self.assertFalse(inbox.add(self.path, JOB, RUN, NAME, "Changed?", at=2_000))
        found = inbox.items(self.path)
        self.assertEqual(len(found), 1)
        self.assertEqual(found[0]["id"], inbox.item_id(JOB, RUN))
        self.assertEqual(found[0]["text"], TEXT, "a retried delivery is the same item")
        self.assertEqual(found[0]["job_id"], JOB)
        self.assertEqual(found[0]["run"], RUN)
        self.assertEqual(found[0]["name"], NAME)
        self.assertIsNone(found[0]["read_at"])
        self.assertIsNone(found[0]["chat_id"])

    def test_a_retried_delivery_does_not_un_read_an_item(self) -> None:
        inbox.add(self.path, JOB, RUN, NAME, TEXT, at=1_000)
        left = inbox.mark_read(self.path, [inbox.item_id(JOB, RUN)])
        self.assertEqual(left, [])
        inbox.add(self.path, JOB, RUN, NAME, TEXT, at=2_000)
        self.assertEqual(inbox.items(self.path), [], "still read")
        one = inbox.items(self.path, run=RUN)[0]
        self.assertIsNotNone(one["read_at"])

    def test_reading_is_idempotent_and_ignores_unknown_ids(self) -> None:
        inbox.add(self.path, JOB, RUN, NAME, TEXT, at=1_000)
        inbox.add(self.path, "job-2", RUN, NAME, "Another.", at=2_000)
        known = inbox.item_id(JOB, RUN)
        left = inbox.mark_read(self.path, [known, "no-such-item"])
        self.assertEqual([item["job_id"] for item in left], ["job-2"])
        with mock.patch.object(inbox.events, "note") as note:
            again = inbox.mark_read(self.path, [known, "no-such-item"])
        self.assertEqual([item["job_id"] for item in again], ["job-2"])
        note.assert_not_called()

    def test_run_filter_answers_read_and_unread_items(self) -> None:
        inbox.add(self.path, JOB, RUN, NAME, TEXT, at=1_000)
        inbox.mark_read(self.path, [inbox.item_id(JOB, RUN)])
        self.assertEqual(inbox.items(self.path), [])
        self.assertEqual(len(inbox.items(self.path, run=RUN)), 1)
        self.assertEqual(inbox.items(self.path, run="other-run"), [])

    def test_bad_ids_and_a_bad_chat_body_are_refused(self) -> None:
        for ids in (None, "id", [1], [""], ["x" * 300]):
            with self.subTest(ids=ids), self.assertRaises(inbox.InvalidInbox):
                inbox.mark_read(self.path, ids)
        inbox.add(self.path, JOB, RUN, NAME, TEXT)
        for chat_id, session_id in ((None, "gots-1"), ("", "gots-1"), ("c1", None), ("c1", "")):
            with self.subTest(chat_id=chat_id, session_id=session_id), self.assertRaises(
                inbox.InvalidInbox
            ):
                inbox.start_chat(self.path, inbox.item_id(JOB, RUN), chat_id, session_id, FakeSessionStore())

    def test_unknown_item_is_not_found(self) -> None:
        inbox.add(self.path, JOB, RUN, NAME, TEXT)
        with self.assertRaises(inbox.NotFound):
            inbox.start_chat(self.path, "missing", "chat-1", "gots-chat-1", FakeSessionStore())

    def test_unread_items_are_newest_first_and_bounded(self) -> None:
        with mock.patch.object(inbox.events, "note"):
            for number in range(105):
                inbox.add(self.path, f"job-{number}", RUN, NAME, f"Answer {number}.", at=number)
        found = inbox.items(self.path)
        self.assertEqual(len(found), inbox.MAX_ITEMS)
        self.assertEqual([item["job_id"] for item in found[:2]], ["job-104", "job-103"])

    def test_insert_bounds_read_items_by_age_and_newest_rows(self) -> None:
        old_read = inbox.item_id("old", RUN)
        inbox.add(self.path, "old", RUN, NAME, "Old.", at=1_000)
        inbox.mark_read(self.path, [old_read])
        with mock.patch.object(inbox.events, "note"):
            inbox.add(self.path, "new", "run-new", NAME, "New.", at=inbox.READ_KEEP_MS + 5_000)
        self.assertEqual(inbox.items(self.path, run=RUN), [], "a read item over 30 days goes")
        with mock.patch.object(inbox.events, "note"):
            for number in range(inbox.KEEP_ROWS + 5):
                inbox.add(
                    self.path, f"job-{number}", f"run-{number}", NAME, "Answer.",
                    at=inbox.READ_KEEP_MS + 10_000 + number,
                )
        conn = sqlite3.connect(self.path)
        try:
            count = conn.execute("SELECT COUNT(*) FROM routine_inbox").fetchone()[0]
        finally:
            conn.close()
        self.assertEqual(count, inbox.KEEP_ROWS, "the newest rows are kept")

    def test_new_item_read_and_chat_note_the_inbox_event(self) -> None:
        with mock.patch.object(inbox.events, "note") as note:
            inbox.add(self.path, JOB, RUN, NAME, TEXT)
            note.assert_called_once_with("inbox", None, self.path, True)
        with mock.patch.object(inbox.events, "note") as note:
            inbox.mark_read(self.path, [inbox.item_id(JOB, RUN)])
            note.assert_called_once_with("inbox", None, self.path, True)
        with mock.patch.object(inbox.events, "note") as note:
            inbox.start_chat(
                self.path, inbox.item_id(JOB, RUN), "chat-1", "gots-chat-1", FakeSessionStore()
            )
            note.assert_called_once_with("inbox", None, self.path, True)

    def test_a_store_migrated_from_105_holds_the_inbox(self) -> None:
        connect(self.path).close()
        conn = sqlite3.connect(self.path)
        try:
            conn.execute("DROP TABLE routine_inbox")
            conn.execute("PRAGMA user_version = 105")
            conn.commit()
        finally:
            conn.close()
        connect(self.path).close()
        conn = sqlite3.connect(self.path)
        try:
            version = conn.execute("PRAGMA user_version").fetchone()[0]
            columns = {row[1] for row in conn.execute("PRAGMA table_info(routine_inbox)")}
        finally:
            conn.close()
        self.assertEqual(version, SCHEMA_VERSION)
        self.assertEqual(
            columns,
            {"id", "job_id", "run", "name", "text", "at", "read_at", "chat_id"},
        )
        inbox.add(self.path, JOB, RUN, NAME, TEXT)
        self.assertEqual(len(inbox.items(self.path)), 1)


class InboxChatTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.path = db_path(self.home)
        inbox.add(self.path, JOB, RUN, NAME, TEXT, at=1_000)
        self.id = inbox.item_id(JOB, RUN)
        self.host = FakeSessionStore()

    def test_starting_a_chat_seeds_one_routine_message_row(self) -> None:
        answer = inbox.start_chat(self.path, self.id, "chat-1", "gots-chat-1", self.host)
        self.assertEqual(answer, {"chat_id": "chat-1", "session_id": "gots-chat-1"})
        self.assertEqual(self.host.sessions["gots-chat-1"]["source"], "api_server")
        self.assertEqual(len(self.host.rows), 1)
        row = self.host.rows[0]
        self.assertEqual(row["session_id"], "gots-chat-1")
        self.assertEqual(row["role"], "assistant")
        # The app reads the routine's name off Hermes's own header, and its run off the row's time.
        self.assertEqual(
            row["content"],
            f"Cronjob Response: {NAME}\n(job_id: {JOB})\n-------------\n\n{TEXT}",
        )
        self.assertEqual(row["timestamp"], 1)
        self.assertEqual(row["display_kind"], routine_row.DISPLAY_KIND)
        self.assertEqual(
            row["display_metadata"],
            {"job_id": JOB, "run": RUN, "routine": routine_row.key_of(JOB, RUN)},
        )
        item = inbox.items(self.path, run=RUN)[0]
        self.assertEqual(item["chat_id"], "chat-1")
        self.assertIsNotNone(item["read_at"])
        self.assertEqual(inbox.items(self.path), [])

    def test_starting_the_same_chat_again_writes_no_second_row(self) -> None:
        inbox.start_chat(self.path, self.id, "chat-1", "gots-chat-1", self.host)
        inbox.start_chat(self.path, self.id, "chat-1", "gots-chat-1", self.host)
        self.assertEqual(len(self.host.rows), 1)
        self.assertEqual(len(self.host.sessions), 1)

    def test_starting_a_chat_when_the_session_exists_is_safe(self) -> None:
        self.host.sessions["gots-chat-1"] = {"id": "gots-chat-1", "source": "api_server"}
        inbox.start_chat(self.path, self.id, "chat-1", "gots-chat-1", self.host)
        self.assertEqual(len(self.host.rows), 1)

    def test_a_store_failure_records_nothing(self) -> None:
        self.host.fail_append = True
        with self.assertRaises(inbox.StoreUnavailable):
            inbox.start_chat(self.path, self.id, "chat-1", "gots-chat-1", self.host)
        found = inbox.items(self.path, run=RUN)[0]
        self.assertIsNone(found["chat_id"])
        self.assertIsNone(found["read_at"])
        self.assertEqual(inbox.items(self.path), [found])

    def test_a_missing_session_store_records_nothing(self) -> None:
        with mock.patch.object(inbox.routine_row, "_store", lambda home, store=None: (None, None)):
            with self.assertRaises(inbox.StoreUnavailable):
                inbox.start_chat(self.path, self.id, "chat-1", "gots-chat-1")
        found = inbox.items(self.path, run=RUN)[0]
        self.assertIsNone(found["chat_id"])
        self.assertIsNone(found["read_at"])


class InboxRouteTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.path = db_path(self.home)
        self.app = wire(self, RouteAdapter())

    def call(self, path: str, method: str = "GET", *, query=None, json_body=None,
             fails: bool = False, match_info=None):
        request = FakeWeb.Request()
        request.query = dict(query or {})
        request.match_info = dict(match_info or {})
        if fails:
            request.json = mock.AsyncMock(side_effect=ValueError("no json"))
        else:
            request.json = mock.AsyncMock(return_value=json_body)
        return asyncio.run(route(self.app, plugin.PREFIX + path, method)(request))

    def test_get_inbox_answers_unread_items_and_info_advertises_it(self) -> None:
        inbox.add(self.path, JOB, RUN, NAME, TEXT)
        answer = self.call("/inbox")
        self.assertEqual(answer["payload"]["object"], "gots.inbox")
        self.assertEqual([item["run"] for item in answer["payload"]["items"]], [RUN])
        info = self.call("/info")
        self.assertIn(inbox.FEATURE, info["payload"]["features"])

    def test_get_inbox_run_answers_read_items_and_empty_for_unknown(self) -> None:
        inbox.add(self.path, JOB, RUN, NAME, TEXT)
        inbox.mark_read(self.path, [inbox.item_id(JOB, RUN)])
        self.assertEqual(self.call("/inbox")["payload"]["items"], [])
        found = self.call("/inbox", query={"run": RUN})
        self.assertEqual(len(found["payload"]["items"]), 1)
        self.assertEqual(self.call("/inbox", query={"run": "nope"})["payload"]["items"], [])

    def test_post_inbox_read_marks_items_and_refuses_a_bad_body(self) -> None:
        inbox.add(self.path, JOB, RUN, NAME, TEXT)
        known = inbox.item_id(JOB, RUN)
        answer = self.call("/inbox/read", "POST", json_body={"ids": [known, "unknown"]})
        self.assertEqual(answer["payload"]["object"], "gots.inbox")
        self.assertEqual(answer["payload"]["items"], [])
        self.assertEqual(self.call("/inbox/read", "POST", fails=True)["status"], 400)
        self.assertEqual(self.call("/inbox/read", "POST", json_body=[])["status"], 400)
        self.assertEqual(self.call("/inbox/read", "POST", json_body={"ids": "x"})["status"], 400)

    def test_post_inbox_chat_answers_the_chat_and_refuses_bad_or_unknown(self) -> None:
        inbox.add(self.path, JOB, RUN, NAME, TEXT)
        known = inbox.item_id(JOB, RUN)
        host = FakeSessionStore()
        path = "/inbox/{item_id}/chat"
        with mock.patch.object(inbox.routine_row, "_store", lambda home, store=None: (host, None)):
            answer = self.call(
                path, "POST", json_body={"chat_id": "chat-1", "session_id": "gots-chat-1"},
                match_info={"item_id": known},
            )
        self.assertEqual(answer["payload"], {
            "object": "gots.inbox.chat", "chat_id": "chat-1", "session_id": "gots-chat-1",
        })
        self.assertEqual(
            self.call(
                path, "POST", json_body={"chat_id": "chat-1", "session_id": "gots-chat-1"},
                match_info={"item_id": "missing"},
            )["status"],
            404,
        )
        self.assertEqual(
            self.call(path, "POST", json_body={"chat_id": "", "session_id": "gots-chat-1"},
                      match_info={"item_id": known})["status"],
            400,
        )
        host.fail_append = True
        with mock.patch.object(inbox.routine_row, "_store", lambda home, store=None: (host, None)):
            failed = self.call(
                path, "POST", json_body={"chat_id": "chat-2", "session_id": "gots-chat-2"},
                match_info={"item_id": known},
            )
        self.assertEqual(failed["status"], 502)


if __name__ == "__main__":
    unittest.main()
