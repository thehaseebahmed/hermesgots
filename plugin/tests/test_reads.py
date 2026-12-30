"""An item's read status, kept on the host that owns the item (ADR 0254).

A chat, a session, a mission, a meeting and a canvas each live on exactly one host, so the moment
each was read belongs there too, beside the item — which is what takes the account's most frequent
sync trigger off Netlify. The store is the same map the account's retired `reads` document
held, `{id: at}`, so a
device that wrote that document writes this instead, and the merge is forward-only: a read status
never moves back, and two devices that read the same item keep the later moment rather than
fighting.

Run: python3 -m unittest plugin.tests.test_reads -v
"""

from __future__ import annotations

import asyncio
import unittest
from unittest import mock

import plugin
from plugin import reads
from plugin.store import connect, db_path
from plugin.tests._helpers import FakeWeb, RouteAdapter, route, temp_hermes_home, wire


class ReadStoreTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.path = db_path(self.home)

    def test_a_read_moves_forward_and_never_back(self) -> None:
        reads.merge(self.path, {"chat-1": 2_000})
        merged = reads.merge(self.path, {"chat-1": 1_000})
        self.assertEqual(merged["chat-1"], 2_000, "an older moment is not adopted")
        self.assertEqual(reads.merge(self.path, {"chat-1": 3_000})["chat-1"], 3_000)

    def test_a_merge_answers_every_status_the_host_holds(self) -> None:
        reads.merge(self.path, {"chat-1": 2_000})
        merged = reads.merge(self.path, {"canvas-2": 3_000})
        self.assertEqual(merged, {"chat-1": 2_000, "canvas-2": 3_000})

    def test_nothing_moving_notes_no_event(self) -> None:
        reads.merge(self.path, {"chat-1": 2_000})
        with mock.patch.object(reads.events, "note") as note:
            reads.merge(self.path, {"chat-1": 1_000})
            note.assert_not_called()
            reads.merge(self.path, {"chat-1": 2_500})
            note.assert_called_once()

    def test_since_answers_only_what_moved_after_it(self) -> None:
        reads.merge(self.path, {"chat-1": 1_000, "chat-2": 4_000})
        self.assertEqual(reads.read(self.path, since=2_000), {"chat-2": 4_000})
        self.assertEqual(
            reads.read(self.path),
            {"chat-1": 1_000, "chat-2": 4_000},
            "no since is every status the host holds",
        )

    def test_a_batch_that_is_not_a_map_is_refused(self) -> None:
        for batch in (None, [], "chat-1"):
            with self.assertRaises(reads.InvalidReads):
                reads.merge(self.path, batch)

    def test_a_moment_that_is_not_a_moment_is_refused(self) -> None:
        for at in (0, -1, "2000", None, True, 1.5):
            with self.assertRaises(reads.InvalidReads, msg=repr(at)):
                reads.merge(self.path, {"chat-1": at})

    def test_an_id_the_store_could_not_key_is_refused(self) -> None:
        for item in ("", "x" * 300):
            with self.assertRaises(reads.InvalidReads):
                reads.merge(self.path, {item: 2_000})

    def test_a_store_migrated_for_this_holds_the_table(self) -> None:
        reads.merge(self.path, {"chat-1": 2_000})
        conn = connect(self.path)
        try:
            columns = {row[1] for row in conn.execute("PRAGMA table_info(reads)")}
        finally:
            conn.close()
        self.assertEqual(columns, {"id", "at"})


class ReadRouteTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.path = db_path(self.home)
        self.app = wire(self, RouteAdapter())

    def call(
        self,
        path: str,
        method: str = "GET",
        *,
        query: dict[str, str] | None = None,
        json_body: object = None,
        fails: bool = False,
    ) -> object:
        request = FakeWeb.Request()
        request.query = dict(query or {})
        if fails:
            request.json = mock.AsyncMock(side_effect=ValueError("no json"))
        else:
            request.json = mock.AsyncMock(return_value=json_body)
        return asyncio.run(route(self.app, plugin.PREFIX + path, method)(request))

    def test_posting_reads_merges_them_and_answers_the_map(self) -> None:
        reads.merge(self.path, {"chat-1": 2_000})
        answer = self.call("/reads", "POST", json_body={"reads": {"chat-2": 3_000}})
        self.assertEqual(answer["payload"]["object"], "gots.reads")
        self.assertEqual(answer["payload"]["reads"], {"chat-1": 2_000, "chat-2": 3_000})

    def test_a_body_that_is_not_json_is_refused(self) -> None:
        self.assertEqual(self.call("/reads", "POST", fails=True)["status"], 400)

    def test_a_batch_the_store_refuses_is_a_400(self) -> None:
        self.assertEqual(
            self.call("/reads", "POST", json_body={"reads": {"chat-1": "later"}})["status"], 400
        )

    def test_reading_reads_answers_the_map_and_honours_since(self) -> None:
        reads.merge(self.path, {"chat-1": 1_000, "chat-2": 4_000})
        answer = self.call("/reads", query={"since": "2000"})
        self.assertEqual(answer["payload"]["reads"], {"chat-2": 4_000})

    def test_info_advertises_read_sync(self) -> None:
        answer = self.call("/info")
        self.assertIn(reads.FEATURE, answer["payload"]["features"])


if __name__ == "__main__":
    unittest.main()
