"""The Gallery: the store's index read and trusted only as far as it vouches (gallery.py)."""

from __future__ import annotations

import hashlib
import io
import json
import threading
import unittest
from unittest import mock

from plugin import builds, canvas_transfer, canvases, gallery
from plugin.store import connect
from plugin.tests import test_canvases as base

ROOT = "https://store.test/raw"
COMMIT = "a" * 40
VERSION = "9.9.9"
REAL_GET = gallery._get


def package(**over) -> dict:
    found = {
        "kind": "gots-canvas",
        "format": 1,
        "requires": {"plugin": "0.129.0"},
        "canvas": {"title": "Habit tracker"},
        "page": {"html": base.DOCUMENT, "tools": []},
        "memory": "Keep it calm.",
        "tests": [],
    }
    found.update(over)
    return found


def entry(raw: bytes, **over) -> dict:
    found = {
        "slug": "habit-tracker",
        "path": f"canvases/habit-tracker/package{canvas_transfer.SUFFIX}",
        "sha256": hashlib.sha256(raw).hexdigest(),
        "size": len(raw),
        "version": "1.0.0",
        "title": "Habit tracker",
        "summary": "Tick off a day.",
        "category": "Personal",
    }
    found.update(over)
    return found


class GalleryTest(unittest.TestCase):
    def setUp(self) -> None:
        base.route_home(self)
        gallery.forget()
        self.addCleanup(gallery.forget)
        self.files: dict = {}
        self.asked: list = []
        patcher = mock.patch.object(gallery, "_get", self.get)
        patcher.start()
        self.addCleanup(patcher.stop)
        rooted = mock.patch.object(gallery, "root", lambda: ROOT)
        rooted.start()
        self.addCleanup(rooted.stop)

    def get(self, url: str, cap: int, timeout: float = 0, *, received=None) -> bytes:
        self.asked.append(url)
        if url not in self.files:
            raise canvases.CanvasError("The Gallery doesn't have that file any more.", 404)
        raw = self.files[url]
        if received is not None:
            received(len(raw))
        return raw

    def publish(self, raw: bytes, **over) -> dict:
        row = entry(raw, **over)
        self.files[f"{ROOT}/main/index.json"] = json.dumps(
            {"format": 1, "commit": COMMIT, "canvases": [row]}
        ).encode()
        self.files[f"{ROOT}/{COMMIT}/{row['path']}"] = raw
        return row

    def test_package_reads_in_bounded_chunks_and_reports_actual_bytes(self):
        raw = b"x" * (64 * 1024 + 17)
        totals = []
        with mock.patch.object(gallery.urllib.request, "urlopen", return_value=io.BytesIO(raw)):
            self.assertEqual(REAL_GET("https://store.test/package", len(raw), received=totals.append), raw)
        self.assertEqual(totals, [64 * 1024, len(raw)])
        with mock.patch.object(gallery.urllib.request, "urlopen", return_value=io.BytesIO(raw)):
            with self.assertRaises(canvases.CanvasError):
                REAL_GET("https://store.test/package", 20, received=totals.append)

    def test_install_reports_bytes_then_verifies_before_import(self):
        raw = json.dumps(package()).encode()
        self.publish(raw)
        events = []
        gallery.install(self.path, bot_id="bot-1", slug="habit-tracker", plugin_version=VERSION,
                        progress=lambda phase, **facts: events.append((phase, facts)))
        self.assertEqual([phase for phase, _ in events],
                         ["checking", "downloading", "downloading", "verifying", "installing"])
        self.assertEqual(events[0][1]["total"], len(raw))
        self.assertEqual(events[1][1]["received"], 0)
        self.assertEqual(events[2][1]["received"], len(raw))

    def test_the_index_keeps_only_entries_whose_path_hash_and_size_it_can_trust(self) -> None:
        good = entry(b"{}")
        rows = [
            good,
            {**good, "slug": "../etc"},
            {**good, "slug": "other", "path": "elsewhere.json"},
            {**good, "slug": "short", "path": "canvases/short/package.gots-canvas.json", "sha256": "x"},
            {**good, "slug": "big", "path": "canvases/big/package.gots-canvas.json", "size": 10**9},
            good,
        ]
        found = gallery.parse_index(
            json.dumps({"format": 1, "commit": COMMIT, "canvases": rows}).encode()
        )
        self.assertEqual([one["slug"] for one in found["canvases"]], ["habit-tracker"])
        self.assertEqual(list(found["pins"]), ["habit-tracker"])

    def test_the_pin_and_the_path_stay_on_the_host(self) -> None:
        self.publish(json.dumps(package()).encode())
        listed = gallery.listing(VERSION)["canvases"][0]
        self.assertNotIn("sha256", listed)
        self.assertNotIn("path", listed)

    def test_a_picture_or_mark_the_store_would_refuse_is_not_listed(self) -> None:
        raw = json.dumps(package()).encode()
        for over in (
            {"image": "data:image/png;base64," + "A" * (canvases.IMAGE_CHARS + 1)},
            {"image": "data:image/svg+xml,<svg/>"},
            {"mark": "x" * (canvases.MARK_CHARS + 1)},
        ):
            gallery.forget()
            self.publish(raw, **over)
            listed = gallery.listing(VERSION)["canvases"][0]
            self.assertIsNone(listed["image"] if "image" in over else listed["mark"])

    def test_a_picture_the_store_takes_is_listed_whole(self) -> None:
        picture = "data:image/png;base64,AAAA"
        self.publish(json.dumps(package()).encode(), image=picture, mark="sprout")
        listed = gallery.listing(VERSION)["canvases"][0]
        self.assertEqual((listed["image"], listed["mark"]), (picture, "sprout"))

    def screens(self, *themes: dict) -> list:
        """Screenshots for the index, each theme's bytes filed at the pinned commit."""
        listed = []
        for number, held in enumerate(themes, start=1):
            one = {}
            for theme, body in held.items():
                path = gallery.screen_path("habit-tracker", number, theme)
                self.files[f"{ROOT}/{COMMIT}/{path}"] = body
                one[theme] = {"path": path, "sha256": hashlib.sha256(body).hexdigest(), "size": len(body)}
            listed.append(one)
        return listed

    def test_screenshots_are_counted_and_a_bad_one_ends_the_list(self) -> None:
        shot = b"RIFF\0\0\0\0WEBPVP8 "
        listed = self.screens({"light": shot, "dark": shot}, {"light": shot}, {"dark": shot}, {"light": shot})
        self.publish(json.dumps(package()).encode(), screens=listed)
        self.assertEqual(gallery.listing(VERSION)["canvases"][0]["screens"], 2)
        gallery.forget()
        moved = [{**listed[0], "light": {**listed[0]["light"], "path": "canvases/other/screens/1-light.webp"}}]
        self.publish(json.dumps(package()).encode(), screens=moved)
        self.assertEqual(gallery.listing(VERSION)["canvases"][0]["screens"], 0)

    def test_a_screenshot_is_the_pinned_bytes_and_a_missing_dark_one_is_the_light(self) -> None:
        light, dark = b"RIFF\0\0\0\0WEBPVP8 light", b"RIFF\0\0\0\0WEBPVP8 dark"
        self.publish(json.dumps(package()).encode(), screens=self.screens({"light": light, "dark": dark}, {"light": light}))
        self.assertEqual(gallery.screen("habit-tracker", "1", "dark"), dark)
        self.assertEqual(gallery.screen("habit-tracker", 2, "dark"), light)
        asked = len(self.asked)
        self.assertEqual(gallery.screen("habit-tracker", 2, "light"), light)
        self.assertEqual(len(self.asked), asked, "a picture already held by its hash isn't fetched again")
        with self.assertRaises(canvases.CanvasError) as missing:
            gallery.screen("habit-tracker", 3, "light")
        self.assertEqual(missing.exception.status, 404)

    def test_a_screenshot_the_hash_doesnt_vouch_for_is_refused(self) -> None:
        shot = b"RIFF\0\0\0\0WEBPVP8 "
        listed = self.screens({"light": shot})
        self.publish(json.dumps(package()).encode(), screens=listed)
        self.files[f"{ROOT}/{COMMIT}/{listed[0]['light']['path']}"] = b"RIFF\0\0\0\0WEBPVP8 !"
        with self.assertRaises(canvases.CanvasError) as refused:
            gallery.screen("habit-tracker", 1, "light")
        self.assertEqual(refused.exception.status, 502)

    def test_the_index_names_its_categories_in_order_once_each(self) -> None:
        found = gallery.parse_index(json.dumps(
            {"format": 1, "commit": COMMIT, "categories": ["Journal", "Play", "Journal", 3, " "], "canvases": []}
        ).encode())
        self.assertEqual(found["categories"], ["Journal", "Play"])

    def test_an_index_with_no_pinned_commit_is_refused(self) -> None:
        with self.assertRaises(canvases.CanvasError):
            gallery.parse_index(json.dumps({"format": 1, "canvases": []}).encode())

    def test_the_index_is_read_once_an_hour(self) -> None:
        self.publish(json.dumps(package()).encode())
        gallery.listing(VERSION)
        gallery.listing(VERSION)
        self.assertEqual(len(self.asked), 1)

    def test_an_entry_needing_a_newer_plugin_is_listed_with_what_it_needs_and_refused(self) -> None:
        self.publish(json.dumps(package()).encode(), requires={"plugin": "99.0.0"})
        self.assertEqual(gallery.listing(VERSION)["canvases"][0]["needs"], "99.0.0")
        with self.assertRaises(canvases.CanvasError) as caught:
            gallery.install(self.path, bot_id="bot-1", slug="habit-tracker", plugin_version=VERSION)
        self.assertIn("99.0.0", str(caught.exception))
        self.assertEqual(canvases.listing(self.path), [])

    def test_an_installable_entry_names_no_need(self) -> None:
        self.publish(json.dumps(package()).encode())
        self.assertNotIn("needs", gallery.listing(VERSION)["canvases"][0])

    def test_a_store_that_failed_is_not_asked_again_for_a_while(self) -> None:
        for _ in range(3):
            with self.assertRaises(canvases.CanvasError):
                gallery.listing(VERSION)
        self.assertEqual(len(self.asked), 1)

    def test_callers_meeting_a_cold_cache_share_one_read(self) -> None:
        self.publish(json.dumps(package()).encode())
        threads = [threading.Thread(target=gallery.listing, args=(VERSION,)) for _ in range(5)]
        for one in threads:
            one.start()
        for one in threads:
            one.join()
        self.assertEqual(len(self.asked), 1)

    def test_an_install_makes_a_foreign_canvas_from_the_pinned_bytes(self) -> None:
        self.publish(json.dumps(package()).encode())
        found = gallery.install(self.path, bot_id="bot-1", slug="habit-tracker", plugin_version=VERSION)
        self.assertTrue(found["foreign"])
        self.assertEqual(found["title"], "Habit tracker")
        self.assertIn(f"{ROOT}/{COMMIT}/canvases/habit-tracker/package.gots-canvas.json", self.asked)

    def test_bytes_the_hash_doesnt_vouch_for_install_nothing(self) -> None:
        row = self.publish(json.dumps(package()).encode())
        self.files[f"{ROOT}/{COMMIT}/{row['path']}"] = json.dumps(package(memory="swapped")).encode()
        with self.assertRaises(canvases.CanvasError) as caught:
            gallery.install(self.path, bot_id="bot-1", slug="habit-tracker", plugin_version=VERSION)
        self.assertIn("doesn't match", str(caught.exception))
        self.assertEqual(canvases.listing(self.path), [])

    def test_a_store_canvas_with_data_or_tools_is_refused(self) -> None:
        for over in ({"data": [{"collection": "a", "id": "b", "doc": 1}]},
                     {"page": {"html": base.DOCUMENT, "tools": ["notion.search"]}}):
            gallery.forget()
            self.publish(json.dumps(package(**over)).encode())
            with self.assertRaises(canvases.CanvasError):
                gallery.install(self.path, bot_id="bot-1", slug="habit-tracker", plugin_version=VERSION)

    def test_an_install_reads_the_index_afresh_and_the_package_once(self) -> None:
        self.publish(json.dumps(package()).encode())
        gallery.listing(VERSION)
        gallery.install(self.path, bot_id="bot-1", slug="habit-tracker", plugin_version=VERSION)
        self.assertEqual(len(self.asked), 3)

    def test_a_slug_the_index_doesnt_name_is_a_404(self) -> None:
        self.publish(json.dumps(package()).encode())
        with self.assertRaises(canvases.CanvasError) as caught:
            gallery.install(self.path, bot_id="bot-1", slug="nope", plugin_version=VERSION)
        self.assertEqual(caught.exception.status, 404)

    def test_a_file_that_isnt_a_canvas_is_refused_by_the_import(self) -> None:
        self.publish(json.dumps({"kind": "other"}).encode())
        with self.assertRaises(canvases.CanvasError) as caught:
            gallery.install(self.path, bot_id="bot-1", slug="habit-tracker", plugin_version=VERSION)
        self.assertIn("isn't a Gots canvas", str(caught.exception))


    def install(self) -> dict:
        self.publish(json.dumps(package()).encode())
        return gallery.install(self.path, bot_id="bot-1", slug="habit-tracker", plugin_version=VERSION)

    def republish(self, version: str, **over) -> None:
        page = base.DOCUMENT.replace("</body>", "<p>v2</p></body>")
        raw = json.dumps(package(page={"html": page, "tools": []})).encode()
        row = entry(raw, version=version, **over)
        commit = "b" * 40
        self.files[f"{ROOT}/main/index.json"] = json.dumps(
            {"format": 1, "commit": commit, "canvases": [row]}
        ).encode()
        self.files[f"{ROOT}/{commit}/{row['path']}"] = raw
        gallery.forget()

    def open_build(self, canvas_id: str) -> None:
        """A build the host is working on, as a press during one finds it."""
        conn = connect(self.path)
        try:
            conn.execute(
                "INSERT INTO canvas_builds (id, canvas_id, session_id, phase, requests, at,"
                " created_at) VALUES ('b-open', ?, 'canvas-b-open', 'building', '[]', 9, 5)",
                (canvas_id,),
            )
            conn.commit()
        finally:
            conn.close()

    def test_an_install_records_where_the_canvas_came_from(self) -> None:
        made = self.install()
        self.assertEqual(
            canvases.record(self.path, made["id"])["source"],
            {"store": ROOT, "slug": "habit-tracker", "version": "1.0.0", "commit": COMMIT},
        )

    def test_a_file_import_records_no_source(self) -> None:
        made = canvas_transfer.import_(
            self.path, bot_id="bot-1", package=package(), plugin_version=VERSION
        )
        self.assertIsNone(canvases.record(self.path, made["id"])["source"])

    def test_check_says_nothing_until_the_store_moves_on(self) -> None:
        made = self.install()
        self.assertEqual(
            gallery.check(self.path, made["id"], VERSION), {"current": "1.0.0", "listed": True}
        )
        self.republish("1.1.0")
        found = gallery.check(self.path, made["id"], VERSION)
        self.assertEqual((found["latest"], found.get("needs")), ("1.1.0", None))

    def test_check_names_the_plugin_a_newer_version_needs(self) -> None:
        made = self.install()
        self.republish("2.0.0", requires={"plugin": "99.0.0"})
        self.assertEqual(gallery.check(self.path, made["id"], VERSION)["needs"], "99.0.0")
        with self.assertRaises(canvases.CanvasError):
            gallery.update(self.path, made["id"], VERSION)

    def test_an_update_writes_the_new_page_as_the_next_version_and_undo_takes_it_back(self) -> None:
        made = self.install()
        canvases.update(self.path, made["id"], {"foreign": False})
        self.republish("1.1.0")
        updated = gallery.update(self.path, made["id"], VERSION)
        self.assertEqual(updated["version"], 2)
        self.assertIn("<p>v2</p>", updated["html"])
        record = canvases.record(self.path, made["id"])
        self.assertTrue(record["foreign"], "a page nobody here has read is foreign again")
        self.assertEqual((record["source"]["version"], record["source"]["commit"]), ("1.1.0", "b" * 40))
        lane = builds.builds_of(self.path, made["id"])
        self.assertEqual(lane[0]["updated_to"], "1.1.0")
        undone = canvases.undo(self.path, made["id"], documents=False)
        self.assertNotIn("<p>v2</p>", undone["html"])

    def test_an_update_to_the_version_held_is_refused(self) -> None:
        made = self.install()
        with self.assertRaises(canvases.CanvasError) as caught:
            gallery.update(self.path, made["id"], VERSION)
        self.assertEqual(caught.exception.status, 409)

    def test_a_canvas_not_from_the_gallery_has_no_update(self) -> None:
        made = canvas_transfer.import_(
            self.path, bot_id="bot-1", package=package(), plugin_version=VERSION
        )
        with self.assertRaises(canvases.CanvasError) as caught:
            gallery.check(self.path, made["id"], VERSION)
        self.assertEqual(caught.exception.status, 409)

    def test_newer_reads_numbers_and_falls_back_to_difference(self) -> None:
        self.assertTrue(gallery.is_newer("1.10.0", "1.9.0"))
        self.assertFalse(gallery.is_newer("1.0.0", "1.0.0"))
        self.assertFalse(gallery.is_newer("0.9.0", "1.0.0"))
        self.assertTrue(gallery.is_newer("spring", "winter"))

    def test_an_undo_puts_the_record_back_with_the_page(self) -> None:
        """Undo takes the update back, so the store's offer has to come back with it (ADR 0181)."""
        made = self.install()
        self.republish("1.1.0")
        gallery.update(self.path, made["id"], VERSION)
        self.assertEqual(canvases.source(self.path, made["id"])["version"], "1.1.0")
        canvases.undo(self.path, made["id"], documents=False)
        self.assertEqual(canvases.source(self.path, made["id"])["version"], "1.0.0")
        self.assertEqual(gallery.check(self.path, made["id"], VERSION)["latest"], "1.1.0")

    def test_the_marketplace_reads_which_canvases_came_from_the_gallery(self) -> None:
        made = self.install()
        found = canvases.gallery_sources(self.path)
        self.assertEqual([(one, source["slug"]) for one, source in found], [(made["id"], "habit-tracker")])

    def test_an_update_is_refused_while_a_build_is_open(self) -> None:
        made = self.install()
        self.republish("1.1.0")
        self.open_build(made["id"])
        asked = len(self.asked)
        with self.assertRaises(canvases.CanvasError) as caught:
            gallery.update(self.path, made["id"], VERSION)
        self.assertEqual(caught.exception.status, 409)
        self.assertIn("build", str(caught.exception))
        self.assertEqual(
            [url for url in self.asked[asked:] if "package" in url],
            [],
            "a press that cannot land fetches no bytes",
        )
        self.assertEqual(canvases.record(self.path, made["id"])["version"], 1)

    def test_an_update_the_record_moved_under_is_refused(self) -> None:
        """The compare-and-set: two devices pressing at once must not both land."""
        made = self.install()
        source = canvases.source(self.path, made["id"])
        with self.assertRaises(canvases.CanvasError) as caught:
            canvases.take_update(
                self.path,
                made["id"],
                html=base.DOCUMENT,
                tools=[],
                source={**source, "version": "9.9.9"},
                expected={**source, "version": "0.0.1"},
            )
        self.assertEqual(caught.exception.status, 409)
        self.assertEqual(canvases.record(self.path, made["id"])["version"], 1)

    def test_a_needed_plugin_is_refused_in_words_that_fit_install_and_update_alike(self) -> None:
        made = self.install()
        self.republish("2.0.0", requires={"plugin": "99.0.0"})
        with self.assertRaises(canvases.CanvasError) as caught:
            gallery.update(self.path, made["id"], VERSION)
        self.assertIn("Update the bot's plugin, then try again.", str(caught.exception))

    def test_check_says_a_slug_the_store_dropped_is_no_longer_listed(self) -> None:
        made = self.install()
        self.files[f"{ROOT}/main/index.json"] = json.dumps(
            {"format": 1, "commit": COMMIT, "canvases": []}
        ).encode()
        gallery.forget()
        self.assertEqual(
            gallery.check(self.path, made["id"], VERSION), {"current": "1.0.0", "listed": False}
        )
        with self.assertRaises(canvases.CanvasError) as caught:
            gallery.update(self.path, made["id"], VERSION)
        self.assertEqual(caught.exception.status, 404)

    def test_a_canvas_from_another_store_is_neither_checked_nor_updated_here(self) -> None:
        made = self.install()
        self.republish("1.1.0")
        with mock.patch.object(gallery, "root", lambda: "https://other.test/raw"):
            self.files["https://other.test/raw/main/index.json"] = self.files[
                f"{ROOT}/main/index.json"
            ]
            gallery.forget()
            self.assertFalse(gallery.check(self.path, made["id"], VERSION)["listed"])
            with self.assertRaises(canvases.CanvasError) as caught:
                gallery.update(self.path, made["id"], VERSION)
        self.assertEqual(caught.exception.status, 409)

    def test_an_update_scans_the_page_whatever_read_it(self) -> None:
        made = self.install()
        source = {"store": ROOT, "slug": "habit-tracker", "version": "1.1.0", "commit": "b" * 40}
        with self.assertRaises(canvases.CanvasError):
            canvases.take_update(
                self.path,
                made["id"],
                html="x" * (canvases.MAX_BYTES + 1),
                tools=[],
                source=source,
                expected=canvases.source(self.path, made["id"]),
            )
        self.assertEqual(canvases.record(self.path, made["id"])["version"], 1)

    def test_the_lane_keeps_an_update_line_only_while_its_version_is_kept(self) -> None:
        made = self.install()
        with mock.patch.object(canvases, "KEEP_VERSIONS", 2):
            for minor in (1, 2, 3, 4):
                self.republish(f"1.{minor}.0")
                gallery.update(self.path, made["id"], VERSION)
        kept = sorted(
            row["version"] for row in builds.builds_of(self.path, made["id"]) if row.get("updated_to")
        )
        self.assertEqual(kept, [4, 5])


if __name__ == "__main__":
    unittest.main()
