"""Canvas widgets: versioned storage, sandbox scan, the source a device draws from, and nudges.

Run: python3 -m unittest plugin.tests.test_canvas_widgets -v
"""

from __future__ import annotations

import asyncio
import json
import sqlite3
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

import plugin
from plugin import canvas_checks, canvases
from plugin.store import SCHEMA_VERSION, connect, db_path
from plugin.tests._helpers import (
    FakeWeb,
    RouteAdapter,
    FakePage,
    plant_pages,
    route,
    take_chromium_away,
    temp_hermes_home,
    wire,
)

PROMPT = "A live focus timer canvas with a companion home-screen widget"
BODY = {
    "input": [{"role": "user", "content": PROMPT}],
    "provider": "anthropic",
    "model": "claude-opus-5-5",
}

PAGE = """<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Focus</title>
    <meta name="viewport" content="width=device-width, initial-scale=1">
  </head>
  <body><h1>Focus</h1></body>
</html>
"""

WIDGET_HTML = """<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Focus Widget</title>
    <meta name="viewport" content="width=device-width, initial-scale=1">
  </head>
  <body>
    <div id="widget-card">Ready</div>
    <script>
      if (window.canvas && window.canvas.widgetReady) {
        window.canvas.widgetReady();
      }
    </script>
  </body>
</html>
"""

WIDGET_HTML_V2 = WIDGET_HTML.replace(">Ready<", ">Updated<")

PNG_BYTES = b"\x89PNG\r\n\x1a\n" + b"\x00\x00\x00\rIHDRfake-png-payload-bytes"
PNG_BYTES_V2 = b"\x89PNG\r\n\x1a\n" + b"\x00\x00\x00\rIHDRsecond-png-payload"



def _store(case: unittest.TestCase) -> tuple[Path, Path]:
    home = temp_hermes_home(case)
    return db_path(home), home


def _make_canvas(path: Path) -> str:
    return canvases.create(
        path,
        request_profile="default",
        bot_id="bot-1",
        prompt=PROMPT,
        body=BODY,
    )["id"]


class SchemaV94Test(unittest.TestCase):
    def test_fresh_store_creates_v94_widget_columns(self) -> None:
        path, _home = _store(self)
        conn = connect(path)
        try:
            self.assertEqual(conn.execute("PRAGMA user_version").fetchone()[0], SCHEMA_VERSION)
            cols = {row[1] for row in conn.execute("PRAGMA table_info(canvas_versions)")}
            self.assertIn("widget_html", cols)
            self.assertIn("widget_meta", cols)
        finally:
            conn.close()

    def test_v93_store_upgrades_cleanly_keeping_existing_canvases(self) -> None:
        path, _home = _store(self)
        connect(path).close()

        raw = sqlite3.connect(path)
        try:
            raw.execute("ALTER TABLE canvas_versions DROP COLUMN widget_html")
            raw.execute("ALTER TABLE canvas_versions DROP COLUMN widget_meta")
            raw.execute(
                "INSERT INTO canvases (id, title, session_id, chat_id, version, at, created_at)"
                " VALUES ('c1', 'Old', 'gots-chat-1', 'chat-1', 1, 10, 10)"
            )
            raw.execute(
                "INSERT INTO canvas_versions (canvas_id, version, html, tools, at)"
                " VALUES ('c1', 1, ?, '[]', 10)",
                (PAGE,),
            )
            raw.execute("PRAGMA user_version = 93")
            raw.commit()
        finally:
            raw.close()

        conn = connect(path)
        try:
            self.assertEqual(conn.execute("PRAGMA user_version").fetchone()[0], SCHEMA_VERSION)
            cols = {row[1] for row in conn.execute("PRAGMA table_info(canvas_versions)")}
            self.assertIn("widget_html", cols)
            self.assertIn("widget_meta", cols)
            tables = {
                row[0]
                for row in conn.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'table'"
                )
            }
            self.assertNotIn("canvas_widget_renders", tables)
        finally:
            conn.close()

        got = canvases.record(path, "c1")
        self.assertIsNotNone(got)
        assert got is not None
        self.assertFalse(got["has_widget"])
        self.assertIsNone(got["widget"])


    def test_v101_store_drops_the_hosts_pictures_and_keeps_the_rest_of_the_folder(self) -> None:
        path, home = _store(self)
        connect(path).close()
        folder = canvases.folder_of(home, "c1")
        (folder / "widgets").mkdir(parents=True)
        (folder / "widgets" / "4x2-light.png").write_bytes(b"png")
        (folder / "memory.md").write_text("kept", encoding="utf-8")
        raw = sqlite3.connect(path)
        try:
            raw.execute("CREATE TABLE canvas_widget_renders (canvas_id TEXT)")
            raw.execute("PRAGMA user_version = 101")
            raw.commit()
        finally:
            raw.close()

        conn = connect(path)
        try:
            left = conn.execute(
                "SELECT COUNT(*) FROM sqlite_master WHERE name = 'canvas_widget_renders'"
            ).fetchone()[0]
        finally:
            conn.close()
        self.assertEqual(left, 0)
        self.assertFalse((folder / "widgets").exists())
        self.assertEqual((folder / "memory.md").read_text(encoding="utf-8"), "kept")


class WidgetStorageTest(unittest.TestCase):
    def setUp(self) -> None:
        self.path, self.home = _store(self)
        self.canvas_id = _make_canvas(self.path)

    def test_canvas_without_widget_reports_false_and_none(self) -> None:
        written = canvases.write(self.path, self.canvas_id, PAGE)
        self.assertFalse(written["has_widget"])
        self.assertIsNone(written["widget"])
        self.assertNotIn("widget_html", written)

        rec = canvases.record(self.path, self.canvas_id)
        assert rec is not None
        self.assertFalse(rec["has_widget"])
        self.assertIsNone(rec["widget"])

        listed = canvases.listing(self.path)
        self.assertEqual(len(listed), 1)
        self.assertFalse(listed[0]["has_widget"])
        self.assertIsNone(listed[0]["widget"])
        self.assertIsNone(canvases.widget_source(self.path, self.canvas_id)["widget_html"])

    def test_write_with_widget_exposes_metadata_and_source(self) -> None:
        meta = {"sizes": ["2x2", "4x2"], "default_size": "2x2", "refresh_minutes": 45}
        written = canvases.write(
            self.path,
            self.canvas_id,
            PAGE,
            widget_html=WIDGET_HTML,
            widget_meta=meta,
        )
        self.assertTrue(written["has_widget"])
        self.assertEqual(written["widget"], meta)
        self.assertEqual(written["widget_html"], WIDGET_HTML)
        self.assertEqual(written["widget_meta"], meta)

        rec = canvases.record(self.path, self.canvas_id)
        assert rec is not None
        self.assertTrue(rec["has_widget"])
        self.assertEqual(rec["widget"], meta)

        listed = canvases.listing(self.path)
        self.assertEqual(len(listed), 1)
        self.assertTrue(listed[0]["has_widget"])
        self.assertEqual(listed[0]["widget"], meta)

        src = canvases.widget_source(self.path, self.canvas_id)
        assert src is not None
        self.assertEqual(src["widget_html"], WIDGET_HTML)
        self.assertEqual(src["widget_meta"], meta)
        self.assertEqual(src["version"], written["version"])

    def test_scan_widget_enforces_size_cap_document_completeness_and_sandbox(self) -> None:
        pad = "a" * (canvases.WIDGET_MAX_BYTES + 100)
        oversized = WIDGET_HTML.replace("Ready", pad)
        with self.assertRaises(canvases.CanvasError) as big_err:
            canvases.scan_widget(oversized)
        self.assertEqual(big_err.exception.status, 400)
        self.assertIn("128 KB", str(big_err.exception))

        with self.assertRaises(canvases.CanvasError):
            canvases.scan_widget(WIDGET_HTML.replace("Ready", "ghp_" + "a" * 36))

        with self.assertRaises(canvases.CanvasError):
            canvases.scan_widget("<div>incomplete</div>")

        with self.assertRaises(canvases.CanvasError):
            canvases.scan_widget(
                WIDGET_HTML.replace(
                    "</body>", '<script src="https://evil.example/a.js"></script></body>'
                )
            )

        with self.assertRaises(canvases.CanvasError):
            canvases.scan_widget(
                WIDGET_HTML.replace("</body>", '<iframe src="about:blank"></iframe></body>')
            )

    def test_check_widget_meta_validates_bounds_and_defaults(self) -> None:
        self.assertEqual(
            canvases.check_widget_meta(None),
            {"sizes": ["2x2", "4x2", "4x4"], "default_size": "4x2", "refresh_minutes": 30},
        )
        self.assertEqual(
            canvases.check_widget_meta({"sizes": ["4x4", "4x4"]}),
            {"sizes": ["4x4"], "default_size": "4x4", "refresh_minutes": 30},
        )
        self.assertEqual(
            canvases.check_widget_meta({"refresh_minutes": 0})["refresh_minutes"], 0
        )
        self.assertEqual(
            canvases.check_widget_meta({"refresh_minutes": 15})["refresh_minutes"], 15
        )
        self.assertEqual(
            canvases.check_widget_meta({"refresh_minutes": 1440})["refresh_minutes"], 1440
        )

        for bad in (
            "not-a-dict",
            {"sizes": []},
            {"sizes": ["3x3"]},
            {"sizes": ["2x2"], "default_size": "4x4"},
            {"default_size": "huge"},
            {"refresh_minutes": True},
            {"refresh_minutes": 14},
            {"refresh_minutes": 1441},
            {"refresh_minutes": -5},
        ):
            with self.subTest(bad=bad):
                with self.assertRaises(canvases.CanvasError):
                    canvases.check_widget_meta(bad)

    def test_rejects_widget_fields_smuggling_and_meta_without_document(self) -> None:
        for bad_key in ("widget_html", "widget_meta"):
            with self.assertRaises(canvases.CanvasError):
                canvases.write(
                    self.path,
                    self.canvas_id,
                    PAGE,
                    fields={bad_key: "smuggled"},
                )

        with self.assertRaises(canvases.CanvasError) as meta_err:
            canvases.write(
                self.path,
                self.canvas_id,
                PAGE,
                widget_meta={"sizes": ["2x2"]},
            )
        self.assertIn("widget document", str(meta_err.exception))

    def test_carry_forward_meta_only_update_clear_and_undo_restore(self) -> None:
        # v1: main page + widget
        canvases.write(
            self.path,
            self.canvas_id,
            PAGE,
            widget_html=WIDGET_HTML,
            widget_meta={"sizes": ["2x2", "4x2"], "default_size": "2x2", "refresh_minutes": 15},
        )
        # v2: edit page omitting widget -> carries widget + meta forward
        edited = canvases.edit(
            self.path,
            self.canvas_id,
            [{"find": "<h1>Focus</h1>", "replace": "<h1>Focus 2</h1>"}],
        )
        self.assertTrue(edited["has_widget"])
        self.assertEqual(edited["widget_html"], WIDGET_HTML)
        self.assertEqual(edited["widget"]["refresh_minutes"], 15)

        # v3: edit page updating metadata only -> keeps existing widget_html
        re_meta = canvases.edit(
            self.path,
            self.canvas_id,
            [{"find": "<h1>Focus 2</h1>", "replace": "<h1>Focus 3</h1>"}],
            widget_meta={"sizes": ["4x4"], "default_size": "4x4", "refresh_minutes": 60},
        )
        self.assertTrue(re_meta["has_widget"])
        self.assertEqual(re_meta["widget_html"], WIDGET_HTML)
        self.assertEqual(re_meta["widget"]["sizes"], ["4x4"])
        self.assertEqual(re_meta["widget"]["refresh_minutes"], 60)

        # v4: clear widget with empty string
        cleared = canvases.write(self.path, self.canvas_id, PAGE, widget_html="")
        self.assertFalse(cleared["has_widget"])
        self.assertIsNone(cleared["widget"])
        self.assertNotIn("widget_html", cleared)
        self.assertIsNone(canvases.widget_source(self.path, self.canvas_id)["widget_html"])

        # v5: undo restores v3's widget + meta
        undone = canvases.undo(self.path, self.canvas_id)
        self.assertTrue(undone["has_widget"])
        self.assertEqual(undone["widget_html"], WIDGET_HTML)
        self.assertEqual(undone["widget"]["sizes"], ["4x4"])

        # v6: restore v4 (no widget) clears again
        restored = canvases.restore(self.path, self.canvas_id, 4)
        self.assertFalse(restored["has_widget"])
        self.assertIsNone(restored["widget"])

    def test_a_change_the_widget_could_show_nudges_the_phones_that_pin_it(self) -> None:
        from plugin import push

        def nudges(change) -> list[str]:
            told: list[str] = []
            with mock.patch.object(push, "widget_refresh", side_effect=lambda _p, one: told.append(one)):
                change()
            return told

        path, one = self.path, self.canvas_id
        put = lambda: canvases.put_doc(path, one, "tasks", "t1", {"done": False})
        canvases.write(path, one, PAGE, tools=["files.search"])
        self.assertEqual(nudges(put), [], "a canvas with no widget has nothing to nudge")

        connection = connect(path)
        try:
            connection.execute("UPDATE canvases SET foreign_page = 1 WHERE id = ?", (one,))
        finally:
            connection.close()
        with_widget = lambda: canvases.write(
            path, one, PAGE, tools=["files.search"], widget_html=WIDGET_HTML
        )
        docs = [("tasks", "t2", json.dumps({"done": True})), ("tasks", "t3", "{}")]
        for name, change in (
            ("a new version", with_widget),
            ("a document", put),
            ("a batch, once", lambda: canvases.put_docs(path, one, docs)),
            ("a removal", lambda: canvases.remove_doc(path, one, "tasks", "t1")),
            ("a grant", lambda: canvases.grant(path, one, "files.search", True)),
            ("trust", lambda: canvases.update(path, one, {"foreign": False})),
            ("its refresh", lambda: canvases.update(path, one, {"widget_refresh_minutes": 60})),
            ("the widget taken away", lambda: canvases.write(path, one, PAGE, widget_html="")),
        ):
            with self.subTest(name):
                self.assertEqual(nudges(change), [one])
        with self.subTest("nothing removed"):
            self.assertEqual(nudges(lambda: canvases.remove_doc(path, one, "tasks", "missing")), [])
        with self.subTest("the canvas deleted"):
            gone = lambda: canvases.delete(path, one, home=self.home)
            self.assertEqual(nudges(gone), [one])


class WidgetSourceRouteTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.path = db_path(self.home)
        self.app = wire(self, RouteAdapter())
        self.canvas_id = _make_canvas(self.path)
        canvases.write(
            self.path,
            self.canvas_id,
            PAGE,
            tools=["files.search"],
            widget_html=WIDGET_HTML,
        )
        canvases.put_doc(self.path, self.canvas_id, "items", "i1", {"title": "Focus"})

    def _call(
        self,
        path: str,
        method: str = "GET",
        *,
        query: dict[str, str] | None = None,
        headers: dict[str, str] | None = None,
        body: bytes = b"",
        json_body: object = None,
        **match: str,
    ) -> object:
        request = FakeWeb.Request()
        request.match_info = match
        request.query = dict(query or {})
        request.headers = dict(headers or {})
        request.body = body
        if json_body is not None:
            request.json = mock.AsyncMock(return_value=json_body)
        return asyncio.run(route(self.app, plugin.PREFIX + path, method)(request))

    def test_source_carries_whole_documents_and_ignores_an_old_layout(self) -> None:
        connection = connect(self.path)
        try:
            connection.execute(
                "UPDATE canvas_versions SET widget_meta = ? WHERE canvas_id = ?",
                (json.dumps({"refresh_minutes": 45, "layout": {"version": 1}}), self.canvas_id),
            )
        finally:
            connection.close()
        for query in ({}, {"data": "whole"}):
            source = self._call(
                "/canvases/{canvas_id}/widget/source", canvas_id=self.canvas_id, query=query
            )["payload"]["widget"]
            self.assertEqual(source["html"], WIDGET_HTML)
            self.assertEqual(source["documents"][0]["doc"], {"title": "Focus"})
            self.assertTrue(source["whole"])
            self.assertFalse(source["partial"])
            self.assertEqual(source["widget"]["refresh_minutes"], 45)
            self.assertNotIn("layout", source["widget"])

    def test_source_of_a_canvas_without_a_widget_says_so(self) -> None:
        canvases.write(self.path, self.canvas_id, PAGE, widget_html="")
        refused = self._call("/canvases/{canvas_id}/widget/source", canvas_id=self.canvas_id)
        self.assertEqual(refused["status"], 404)
        self.assertEqual(refused["payload"]["error"]["code"], "no_widget")

    def test_info_offers_widgets_without_a_chromium(self) -> None:
        with take_chromium_away():
            payload = self._call("/info")["payload"]
        self.assertNotIn("canvas_widgets", payload["features"])
        self.assertNotIn("widget_reason", payload)


class WidgetAuthoringToolsTest(unittest.TestCase):
    def setUp(self) -> None:
        self.path, self.home = _store(self)
        self.canvas = canvases.create(
            self.path,
            request_profile="default",
            bot_id="bot-1",
            prompt=PROMPT,
            body=BODY,
            builds=True,
        )
        self.canvas_id = self.canvas["id"]
        self.session_id = self.canvas["session_id"]

    def _open_build(self, request_text: str = "Add a widget") -> dict:
        from plugin import builds

        return builds.open_build(self.path, self.canvas_id, request_text)

    def test_build_plan_guard_blocks_widget_mutations_until_approved(self) -> None:
        from plugin import builds

        build = self._open_build()
        bs = build["session_id"]

        # Without a plan, widget writes/edits/removes are blocked; widget reads stay allowed.
        for tool in (
            canvases.TOOL_WIDGET_WRITE,
            canvases.TOOL_WIDGET_EDIT,
            canvases.TOOL_WIDGET_REMOVE,
        ):
            blocked = canvases.before_tool(tool_name=tool, session_id=bs)
            self.assertIsNotNone(blocked)
            assert blocked is not None
            self.assertEqual(blocked["action"], "block")
        self.assertIsNone(canvases.before_tool(tool_name=canvases.TOOL_WIDGET_READ, session_id=bs))

        # Filing a waiting plan still holds widget mutations closed.
        builds.plan(self.path, build["id"], {"changes": "Add 2x2 widget", "wait": True})
        blocked_wait = canvases.before_tool(
            tool_name=canvases.TOOL_WIDGET_WRITE, session_id=bs
        )
        self.assertIsNotNone(blocked_wait)
        assert blocked_wait is not None
        self.assertEqual(blocked_wait["action"], "block")

        # Approving opens the draft for widget tools.
        with mock.patch("plugin.outbox.add"), mock.patch("plugin.outbox.watch"):
            builds.approve(self.path, self.canvas_id)
        self.assertIsNone(
            canvases.before_tool(tool_name=canvases.TOOL_WIDGET_WRITE, session_id=bs)
        )

    def test_a_widget_publishes_with_the_page_it_was_built_beside(self) -> None:
        from plugin import builds

        b1 = self._open_build("Initial page and widget")
        bs1 = b1["session_id"]
        builds.plan(self.path, b1["id"], {"changes": "Build page and widget", "wait": False})

        self.assertTrue(json.loads(canvases.handle_write({"html": PAGE}, session_id=bs1))["written"])
        w_res = json.loads(
            canvases.handle_widget_write(
                {"html": WIDGET_HTML, "sizes": ["2x2", "4x2"], "default_size": "2x2", "refresh_minutes": 15},
                session_id=bs1,
            )
        )
        self.assertTrue(w_res["draft"])
        self.assertTrue(w_res["written"])
        self.assertEqual(w_res["widget"]["default_size"], "2x2")

        r_draft = json.loads(canvases.handle_widget_read({}, session_id=bs1))
        self.assertTrue(r_draft["draft"])
        self.assertTrue(r_draft["has_widget"])
        self.assertEqual(r_draft["html"], WIDGET_HTML)

        e_res = json.loads(
            canvases.handle_widget_edit(
                {"edits": [{"find": ">Ready<", "replace": ">Live<"}], "refresh_minutes": 60},
                session_id=bs1,
            )
        )
        self.assertTrue(e_res["edited"])
        self.assertEqual(e_res["widget"]["refresh_minutes"], 60)

        with mock.patch("plugin.push.notify"):
            published = builds.publish(self.path, self.home, b1["id"], "Built page and widget.")
        assert published is not None
        self.assertTrue(published["has_widget"])
        self.assertIn(">Live<", published["widget_html"])
        self.assertEqual(published["widget"]["refresh_minutes"], 60)
        self.assertEqual(canvases.widget_draft_state(self.path, self.canvas_id).state, "none")

        seed_text = builds.seed(self.path, self.canvas_id)
        self.assertIn("canvas_widget_write", seed_text)
        self.assertIn(">Live<", seed_text)

    def test_widget_only_edit_keeps_the_page_and_removal_clears_only_the_widget(self) -> None:
        from plugin import builds

        canvases.write(
            self.path,
            self.canvas_id,
            PAGE,
            widget_html=WIDGET_HTML,
            widget_meta={"sizes": ["2x2", "4x2"], "default_size": "2x2", "refresh_minutes": 60},
        )

        b2 = self._open_build("Update widget text")
        bs2 = b2["session_id"]
        builds.plan(self.path, b2["id"], {"changes": "Update widget copy", "wait": False})
        e2 = json.loads(
            canvases.handle_widget_edit(
                {"edits": [{"find": ">Ready<", "replace": ">Fresh<"}]},
                session_id=bs2,
            )
        )
        self.assertTrue(e2["edited"])
        with mock.patch("plugin.push.notify"):
            pub2 = builds.publish(self.path, self.home, b2["id"], "Updated widget copy.")
        assert pub2 is not None
        self.assertEqual(pub2["version"], 2)
        self.assertEqual(pub2["html"], PAGE)
        self.assertIn(">Fresh<", pub2["widget_html"])

        b3 = self._open_build("Remove widget")
        bs3 = b3["session_id"]
        builds.plan(self.path, b3["id"], {"changes": "Remove widget", "wait": False})
        rm = json.loads(canvases.handle_widget_remove({}, session_id=bs3))
        self.assertTrue(rm["removed"])
        r_after_rm = json.loads(canvases.handle_widget_read({}, session_id=bs3))
        self.assertFalse(r_after_rm["has_widget"])
        with mock.patch("plugin.push.notify"):
            pub3 = builds.publish(self.path, self.home, b3["id"], "Removed widget.")
        assert pub3 is not None
        self.assertFalse(pub3["has_widget"])
        self.assertEqual(pub3["html"], PAGE)

    def test_widget_only_build_without_a_main_page_fails_instead_of_publishing(self) -> None:
        from plugin import builds

        b = self._open_build("Widget before any page exists")
        builds.plan(self.path, b["id"], {"changes": "Add widget only", "wait": False})
        w_res = json.loads(
            canvases.handle_widget_write({"html": WIDGET_HTML}, session_id=b["session_id"])
        )
        self.assertTrue(w_res["written"])

        with mock.patch("plugin.push.notify"):
            published = builds.publish(self.path, self.home, b["id"], "Tried to publish.")
        self.assertIsNone(published)
        ended = builds.of_session(self.path, b["session_id"])
        self.assertIsNone(ended)
        history = builds.builds_of(self.path, self.canvas_id)
        self.assertEqual(history[0]["phase"], builds.FAILED)
        self.assertEqual(canvases.record(self.path, self.canvas_id)["version"], 0)

    def test_direct_session_widget_tools_and_update_refresh_minutes(self) -> None:
        refused = json.loads(
            canvases.handle_widget_write({"html": WIDGET_HTML}, session_id="plain-session")
        )
        self.assertIn("error", refused)

        canvases.write(self.path, self.canvas_id, PAGE, tools=["files.search"])
        w = json.loads(
            canvases.handle_widget_write(
                {"html": WIDGET_HTML, "sizes": ["2x2", "4x4"], "default_size": "2x2"},
                session_id=self.session_id,
            )
        )
        self.assertTrue(w["written"])
        self.assertEqual(w["widget"]["sizes"], ["2x2", "4x4"])

        # Narrowing sizes without updating an incompatible default_size is refused consistently.
        mismatch = json.loads(
            canvases.handle_widget_edit(
                {"edits": [{"find": ">Ready<", "replace": ">Live<"}], "sizes": ["4x4"]},
                session_id=self.session_id,
            )
        )
        self.assertIn("error", mismatch)

        # Updating refresh_minutes on the latest version and undoing back preserves the user's choice.
        canvases.write(self.path, self.canvas_id, PAGE, widget_html=WIDGET_HTML_V2)
        updated = canvases.update(self.path, self.canvas_id, {"widget_refresh_minutes": 360})
        self.assertEqual(updated["widget"]["refresh_minutes"], 360)
        restored = canvases.restore(self.path, self.canvas_id, w["version"])
        self.assertEqual(restored["widget"]["refresh_minutes"], 360)

        with self.assertRaises(canvases.CanvasError):
            canvases.update(self.path, self.canvas_id, {"widget_refresh_minutes": 5})

        removed = json.loads(canvases.handle_widget_remove({}, session_id=self.session_id))
        self.assertTrue(removed["removed"])
        with self.assertRaises(canvases.CanvasError) as err:
            canvases.update(self.path, self.canvas_id, {"widget_refresh_minutes": 60})
        self.assertEqual(err.exception.code, "no_widget")

    def test_canvas_checks_emits_widget_shots_and_formats_report(self) -> None:
        from plugin import builds

        harness_file = self.home / "harness.html"
        harness_file.write_text("<!doctype html><title>H</title>", encoding="utf-8")
        page = FakePage()

        with (
            plant_pages(page),
            mock.patch.object(canvas_checks, "HARNESS", harness_file),
        ):
            report = canvas_checks.check(
                PAGE,
                {},
                [],
                self.home / "shots",
                widget_html=WIDGET_HTML,
                widget_size="2x2",
            )

        self.assertTrue(report.ran, report.reason)
        widgets = page.requests("window.canvasHarness.renderWidget")
        self.assertEqual([mode for _request, mode in widgets], ["light", "dark"])
        self.assertEqual(widgets[0][0]["html"], WIDGET_HTML)
        self.assertEqual(widgets[0][0]["size"], "2x2")
        words = builds._report_words(report, images=True)
        self.assertIn("- 390px, light:", words)
        self.assertIn("- widget 2x2, light:", words)
        self.assertIn("- widget 2x2, dark:", words)

    def test_canvas_transfer_export_import_round_trip_with_widget(self) -> None:
        from plugin import canvas_transfer

        canvases.write(
            self.path,
            self.canvas_id,
            html=PAGE,
            widget_html=WIDGET_HTML,
            widget_meta={"sizes": ["2x2", "4x2"], "default_size": "2x2", "refresh_minutes": 60},
        )
        exported = json.loads(canvas_transfer.export(self.path, self.canvas_id, data=False))
        self.assertIn("widget", exported)
        self.assertEqual(exported["widget"]["html"], WIDGET_HTML)
        self.assertEqual(
            exported["widget"]["meta"],
            {"sizes": ["2x2", "4x2"], "default_size": "2x2", "refresh_minutes": 60},
        )

        imported = canvas_transfer.import_(
            self.path,
            bot_id="bot-1",
            package=exported,
            plugin_version=canvas_transfer.FORMAT_PLUGIN,
        )
        self.assertTrue(imported["has_widget"])
        self.assertEqual(imported["widget"], exported["widget"]["meta"])
        self.assertTrue(imported["foreign"])
        fetched = canvases.current(self.path, imported["id"], documents=False)
        self.assertEqual(fetched["widget_html"], WIDGET_HTML)

        # Malicious widget HTML is refused before any canvas is created.
        bad_package = {
            **exported,
            "widget": {"html": "<!doctype html><script>fetch('https://evil.test')</script>"},
        }
        with self.assertRaises(canvases.CanvasError):
            canvas_transfer.read(bad_package, canvas_transfer.FORMAT_PLUGIN)

        # Backwards-compatible: package without a widget field imports cleanly.
        plain_package = {k: v for k, v in exported.items() if k != "widget"}
        plain = canvas_transfer.import_(
            self.path,
            bot_id="bot-1",
            package=plain_package,
            plugin_version=canvas_transfer.FORMAT_PLUGIN,
        )
        self.assertFalse(plain["has_widget"])

        # Gallery update without a widget key carries forward the canvas's existing widget view.
        gallery_source_v1 = {"slug": "habits", "version": "1.0.0"}
        gallery_source_v2 = {"slug": "habits", "version": "1.1.0"}
        installed = canvas_transfer.import_(
            self.path,
            bot_id="bot-1",
            package=exported,
            plugin_version=canvas_transfer.FORMAT_PLUGIN,
            source=gallery_source_v1,
        )
        updated = canvases.take_update(
            self.path,
            installed["id"],
            html=PAGE.replace("Hello", "Updated"),
            tools=[],
            source=gallery_source_v2,
            expected=gallery_source_v1,
            widget_html=None,
            widget_meta=None,
        )
        self.assertTrue(updated["has_widget"])
        self.assertEqual(
            canvases.current(self.path, installed["id"], documents=False)["widget_html"],
            WIDGET_HTML,
        )

    def test_widget_refresh_push_coalesces_on_leading_edge(self) -> None:
        import time

        from plugin import link, push, store

        calls: list[tuple] = []

        def fake_call(site: str, method: str, route: str, *, token: str, body: dict):
            calls.append((site, method, route, token, body))
            return {"sent": 1, "failed": 0}

        # Unlinked profile returns False and never schedules a relay call.
        with (
            mock.patch.object(push, "WIDGET_REFRESH_DEBOUNCE_SECONDS", 0.02),
            mock.patch.object(push, "_link_state", return_value=None),
            mock.patch.object(link, "call", side_effect=fake_call),
        ):
            self.assertFalse(push.widget_refresh(self.path, self.canvas_id))
            time.sleep(0.06)
        self.assertEqual(calls, [])

        # Rapid writes within one window coalesce onto the leading deadline (no starvation).
        state = {"site": "https://hermesgots.dev", "token": "mh_test"}
        with (
            mock.patch.object(push, "WIDGET_REFRESH_DEBOUNCE_SECONDS", 0.05),
            mock.patch.object(push, "_link_state", return_value=state),
            mock.patch.object(link, "call", side_effect=fake_call),
        ):
            self.assertTrue(push.widget_refresh(self.path, self.canvas_id))
            self.assertTrue(push.widget_refresh(self.path, self.canvas_id))
            self.assertTrue(push.widget_refresh(self.path, self.canvas_id))
            time.sleep(0.15)

        self.assertEqual(len(calls), 1)
        site, method, route, token, body = calls[0]
        self.assertEqual(
            (site, method, route, token, body),
            ("https://hermesgots.dev", "POST", "push/widget-refresh", "mh_test", {"canvas_id": self.canvas_id}),
        )


if __name__ == "__main__":
    unittest.main()
