"""A canvas as a file: what an export holds, and what an import makes of one (canvas_transfer.py)."""

from __future__ import annotations

import asyncio
import json
import unittest
from unittest import mock

import plugin
from plugin import canvas_transfer, canvases, chats, outbox
from plugin.store import connect
from plugin.tests._helpers import FakeWeb, route
from plugin.tests import test_canvases as base

DOCUMENT = base.DOCUMENT

VERSION = "9.9.9"


class TransferTest(unittest.TestCase):
    setUp = base.RouteTest.setUp
    call = base.RouteTest.call
    make = base.RouteTest.make

    def written(self) -> str:
        canvas_id = self.make()
        canvases.write(self.path, canvas_id, DOCUMENT, tools=["notion.search"])
        canvases.keep(self.path, canvas_id, canvases.MEMORY, "Keep it green.")
        canvases.keep(
            self.path, canvas_id, canvases.TESTS, json.dumps([{"name": "h1", "script": "1"}])
        )
        canvases.put_doc(self.path, canvas_id, "notes", "a", {"text": "one"})
        canvases.grant(self.path, canvas_id, "notion.search", True)
        return canvas_id

    def package(self, data: bool = False) -> dict:
        return json.loads(canvas_transfer.export(self.path, self.written(), data))

    def bring(self, package: dict) -> dict:
        return canvas_transfer.import_(
            self.path, bot_id="bot-1", package=package, plugin_version=VERSION
        )

    def test_an_export_holds_the_page_its_memory_and_tests_and_never_the_hosts_own(self) -> None:
        package = self.package()
        self.assertEqual((package["format"], package["kind"]), (1, "gots-canvas"))
        self.assertEqual(package["page"], {"html": DOCUMENT, "tools": ["notion.search"]})
        self.assertEqual(package["memory"], "Keep it green.")
        self.assertEqual(package["tests"], [{"name": "h1", "script": "1"}])
        self.assertNotIn("data", package)
        self.assertEqual(package["requires"], {"plugin": canvas_transfer.FORMAT_PLUGIN})
        text = json.dumps(package)
        for held in ("grants", "session_id", "chat_id", "pinned", "archived", "vault", "bot-1"):
            self.assertNotIn(held, text)

    def test_data_rides_only_when_asked(self) -> None:
        self.assertEqual(
            self.package(data=True)["data"], [{"collection": "notes", "id": "a", "doc": {"text": "one"}}]
        )

    def test_a_test_keeps_every_field_its_plan_filed_through_export_and_import(self) -> None:
        canvas_id = self.written()
        filed = [{"name": "h1", "script": "1", "timeout": 5}, {"name": 2}]
        canvases.keep(self.path, canvas_id, canvases.TESTS, json.dumps(filed))
        package = json.loads(canvas_transfer.export(self.path, canvas_id))
        self.assertEqual(package["tests"], [filed[0]])
        found = self.bring(package)
        self.assertEqual(canvases.tests_of(self.path, found["id"]), [filed[0]])

    def test_the_summary_weighs_exactly_the_file_an_export_ships(self) -> None:
        canvas_id = self.written()
        canvases.put_doc(self.path, canvas_id, "notes", 'q"é', {"text": "ünïcode \"quoted\""})
        summary = canvas_transfer.summary(self.path, canvas_id)
        body = canvas_transfer.export(self.path, canvas_id, True)
        self.assertEqual(summary["documents"], 2)
        self.assertEqual(summary["bytes"], len(body))
        self.assertEqual(len(json.loads(body)["data"]), 2)

    def test_an_export_past_the_import_document_count_is_refused_before_it_is_read(self) -> None:
        canvas_id = self.written()
        canvases.put_doc(self.path, canvas_id, "notes", "b", {"text": "two"})
        with mock.patch.object(canvas_transfer, "MAX_DOCS", 1), mock.patch.object(
            canvases, "stored_docs"
        ) as read:
            with self.assertRaises(canvases.CanvasError) as caught:
                canvas_transfer.export(self.path, canvas_id, True)
        read.assert_not_called()
        self.assertEqual(caught.exception.status, 413)
        self.assertIn("at most 1", str(caught.exception))

    def test_a_canvas_with_nothing_published_has_nothing_to_export(self) -> None:
        with self.assertRaises(canvases.CanvasError) as caught:
            canvas_transfer.export(self.path, self.make())
        self.assertEqual(caught.exception.status, 409)

    def test_an_export_too_big_to_import_is_refused_naming_both_sizes(self) -> None:
        canvas_id = self.written()
        with mock.patch.object(canvas_transfer, "MAX_IMPORT_BYTES", 100):
            with self.assertRaises(canvases.CanvasError) as caught:
                canvas_transfer.export(self.path, canvas_id, True)
        self.assertEqual(caught.exception.status, 413)
        self.assertIn("without its data", str(caught.exception))

    def test_an_import_makes_a_foreign_canvas_at_version_one_with_no_run(self) -> None:
        package = self.package(data=True)
        with mock.patch.object(outbox, "post") as posted:
            found = self.bring(package)
        posted.assert_not_called()
        self.assertEqual((found["version"], found["html"]), (1, DOCUMENT))
        self.assertIs(found["foreign"], True)
        self.assertIs(found["builds"], True)
        self.assertEqual(found["tools"], ["notion.search"])
        self.assertEqual(found["grants"], [])
        self.assertEqual(found["documents"], 1)
        folder = canvases.folder_of(canvases.home_of(self.path), found["id"])
        self.assertEqual((folder / canvases.MEMORY).read_text(), "Keep it green.")
        chat = chats.one(self.path, found["chat_id"])
        self.assertEqual(chat["value"]["canvasId"], found["id"])
        conn = connect(self.path)
        try:
            queued_rows = conn.execute(
                "SELECT COUNT(*) FROM outbox WHERE session_id = ?", (found["session_id"],)
            ).fetchone()[0]
        finally:
            conn.close()
        self.assertEqual(queued_rows, 0)

    def test_an_import_refuses_what_it_cant_be_in_words_and_leaves_nothing(self) -> None:
        good = self.package()
        before = len(canvases.listing(self.path))
        cases = {
            "isn't a Gots canvas": {"kind": "other"},
            "newer Gots": {**good, "format": 2},
            "needs plugin": {**good, "requires": {**good["requires"], "plugin": "99.0.0"}},
            "page can't be imported": {**good, "page": {"html": "<p>no</p>", "tools": []}},
            "canvas.read": {**good, "page": {"html": DOCUMENT, "tools": ["host.sessions"]}},
            "document's": {**good, "data": [{"collection": "", "id": "a", "doc": 1}]},
        }
        for words, package in cases.items():
            with self.subTest(words=words):
                with self.assertRaises(canvases.CanvasError) as caught:
                    self.bring(package)
                self.assertIn(words, str(caught.exception))
        self.assertEqual(len(canvases.listing(self.path)), before)

    def test_a_library_this_host_lacks_is_refused(self) -> None:
        good = self.package()
        page = DOCUMENT.replace("</head>", '<script data-canvas-lib="nope"></script></head>')
        with self.assertRaises(canvases.CanvasError) as caught:
            self.bring({**good, "page": {"html": page, "tools": []}})
        self.assertIn("nope", str(caught.exception))

    def test_a_cap_broken_after_the_record_takes_everything_back(self) -> None:
        good = self.package(data=True)
        before = {row["id"] for row in canvases.listing(self.path)}
        ended = mock.Mock(wraps=canvases.cleanup.end_session)
        with mock.patch.object(canvases, "DATA_BYTES", 1), mock.patch.object(
            canvases.cleanup, "end_session", ended
        ):
            with self.assertRaises(canvases.CanvasError) as caught:
                self.bring(good)
        self.assertIn("can't be imported", str(caught.exception))
        ended.assert_called_once()
        self.assertEqual({row["id"] for row in canvases.listing(self.path)}, before)

    def test_a_record_that_cant_be_made_takes_its_chat_back(self) -> None:
        good = self.package()
        with mock.patch.object(canvases, "_insert", side_effect=RuntimeError("locked")), mock.patch.object(
            canvases.cleanup, "end_session"
        ) as ended:
            with self.assertRaises(RuntimeError):
                self.bring(good)
        ended.assert_called_once()

    def test_unmet_tools_are_the_ones_whose_server_is_missing(self) -> None:
        self.assertEqual(
            canvas_transfer.unmet_tools(["notion.search", "linear.list"], ["linear"]),
            ["notion.search"],
        )

    def test_the_routes_export_and_import_and_name_unmet_tools(self) -> None:
        canvas_id = self.written()
        exported = self.call("/canvases/{canvas_id}/export", canvas_id=canvas_id)
        self.assertEqual(exported.status, 200)
        package = json.loads(exported.body)
        with mock.patch.object(plugin.mcp, "available", return_value=None), mock.patch.object(
            plugin.mcp, "read", return_value=[{"name": "linear"}]
        ):
            brought = self.call("/canvases/import", "POST", {"package": package, "profile_id": "bot-1"})
        self.assertEqual(brought["status"], 201, brought)
        self.assertEqual(brought["payload"]["unmet_tools"], ["notion.search"])
        self.assertIs(brought["payload"]["canvas"]["foreign"], True)

    def test_an_import_whose_servers_cant_be_read_says_it_doesnt_know(self) -> None:
        package = self.package()
        with mock.patch.object(plugin.mcp, "available", return_value="no MCP here"):
            brought = self.call("/canvases/import", "POST", {"package": package, "profile_id": "bot-1"})
        self.assertEqual(brought["status"], 201, brought)
        self.assertIsNone(brought["payload"]["unmet_tools"])

    def test_an_import_over_the_cap_is_refused_before_it_is_read(self) -> None:
        request = FakeWeb.Request()
        request.match_info, request.headers = {}, {}
        request.content_length = canvas_transfer.MAX_IMPORT_BYTES + 1
        request.json = mock.AsyncMock(return_value={})
        answer = asyncio.run(route(self.app, plugin.PREFIX + "/canvases/import", "POST")(request))
        self.assertEqual(answer["status"], 413)
        self.assertIn("9 MB", answer["payload"]["error"]["message"])
        request.json.assert_not_called()


if __name__ == "__main__":
    unittest.main()
