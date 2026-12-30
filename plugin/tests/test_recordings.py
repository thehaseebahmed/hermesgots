"""The sound a Gallery canvas ships with, and everything that isn't sound turned away (recordings.py)."""

from __future__ import annotations

import base64
import json
import unittest
from unittest import mock

from plugin import canvas_transfer, canvases, gallery, recordings
from plugin.tests import test_canvases as base
from plugin.tests import test_gallery as shelf

# One silent MPEG-2 Layer III frame: 32 kbit/s at 24 kHz, so 96 bytes.
FRAME = b"\xff\xf3\x44\xc4" + bytes(92)


def clip(raw: bytes = FRAME * 3, **over) -> dict:
    return {"audio": base64.b64encode(raw).decode(), "seconds": 0.07, "marks": [0, 0.5], **over}


def group(name: str = "fr-1", **clips) -> dict:
    return {"id": name, "clips": clips or {"Bonjour !": clip()}}


class RecordingsTest(unittest.TestCase):
    setUp = shelf.GalleryTest.setUp
    get = shelf.GalleryTest.get
    publish = shelf.GalleryTest.publish

    def refused(self, raw) -> str:
        with self.assertRaises(canvases.CanvasError) as caught:
            recordings.read(raw)
        return str(caught.exception)

    def kept(self, canvas_id: str) -> dict:
        return {
            (collection, name): json.loads(value)
            for collection, name, value in canvases.stored_docs(self.path, canvas_id)
        }

    def shipped(self, *groups, version: str = "1.0.0", commit: str = shelf.COMMIT, page: str = "") -> None:
        html = base.DOCUMENT.replace("</body>", f"<p>{page}</p></body>")
        raw = json.dumps(
            shelf.package(page={"html": html, "tools": []}, recordings=list(groups))
        ).encode()
        row = shelf.entry(raw, version=version)
        self.files[f"{shelf.ROOT}/main/index.json"] = json.dumps(
            {"format": 1, "commit": commit, "canvases": [row]}
        ).encode()
        self.files[f"{shelf.ROOT}/{commit}/{row['path']}"] = raw
        gallery.forget()

    def test_an_mp3_is_frames_from_end_to_end(self) -> None:
        self.assertTrue(recordings.is_mp3(FRAME))
        for raw in (
            b"",
            FRAME[:-1],
            FRAME + b"x",
            b"ID3\x04\x00\x00\x00\x00\x00\x05Haseeb" + FRAME,
            FRAME + b"TAG" + bytes(125),
            b'{"diary": "today"}',
            b"\xff\xf3\xf4\xc4" + bytes(92),
        ):
            self.assertFalse(recordings.is_mp3(raw), raw[:12])

    def test_every_rate_is_measured_as_the_format_says(self) -> None:
        for head, length in ((b"\xff\xfb\x90\x00", 417), (b"\xff\xfb\x92\x00", 418), (b"\xff\xe3\x44\xc4", 192)):
            self.assertTrue(recordings.is_mp3((head + bytes(length - 4)) * 2), head)

    def test_a_group_has_room_for_sound_and_nothing_else(self) -> None:
        for raw in (
            {"fr-1": {}},
            [{"id": "fr-1", "clips": {"Bonjour": clip()}, "note": "mine"}],
            [{"id": "fr-1", "clips": {}}],
            [{"id": "", "clips": {"Bonjour": clip()}}],
            [group(), group()],
            [group(Bonjour="hello")],
            [group(Bonjour=clip(who="me"))],
            [group(Bonjour=clip(b"plain words"))],
            [group(Bonjour=clip(audio="not base64"))],
            [group(Bonjour=clip(audio=7))],
            [group(Bonjour=clip(seconds=0))],
            [group(Bonjour=clip(seconds=True))],
            [group(Bonjour=clip(seconds=float("nan")))],
            [group(Bonjour=clip(marks=["a"]))],
            [group(Bonjour=clip(marks=[2]))],
            [group(Bonjour=clip(seconds=10**400))],
            [group(Bonjour=clip(marks=[-(10**400)]))],
            [group(**{"x" * 301: clip()})],
            [group(**{"a\nb": clip()})],
        ):
            self.assertTrue(self.refused(raw), str(raw)[:80])

    def test_a_package_without_any_holds_none(self) -> None:
        self.assertEqual(recordings.read(None), [])
        self.assertEqual(canvas_transfer.read(shelf.package(), shelf.VERSION)["recordings"], [])

    def test_an_install_stores_them_where_the_page_reads_its_data(self) -> None:
        self.shipped(group())
        made = gallery.install(
            self.path, bot_id="bot-1", slug="habit-tracker", plugin_version=shelf.VERSION
        )
        self.assertEqual(made["documents"], 1)
        self.assertEqual(
            self.kept(made["id"]), {("recordings", "fr-1"): {"clips": {"Bonjour !": clip()}}}
        )

    def test_data_is_still_refused_beside_them(self) -> None:
        raw = json.dumps(
            shelf.package(recordings=[group()], data=[{"collection": "a", "id": "b", "doc": 1}])
        ).encode()
        self.publish(raw)
        with self.assertRaises(canvases.CanvasError):
            gallery.install(
                self.path, bot_id="bot-1", slug="habit-tracker", plugin_version=shelf.VERSION
            )
        self.assertEqual(canvases.listing(self.path), [])

    def test_one_that_isnt_sound_installs_nothing(self) -> None:
        self.shipped(group(Bonjour=clip(b"a diary")))
        with self.assertRaises(canvases.CanvasError):
            gallery.install(
                self.path, bot_id="bot-1", slug="habit-tracker", plugin_version=shelf.VERSION
            )
        self.assertEqual(canvases.listing(self.path), [])

    def test_an_update_brings_its_own_and_leaves_the_readers_data(self) -> None:
        self.shipped(group())
        made = gallery.install(
            self.path, bot_id="bot-1", slug="habit-tracker", plugin_version=shelf.VERSION
        )
        canvases.put_doc(self.path, made["id"], "progress", "me", {"done": 3})
        louder = clip(FRAME * 5)
        self.shipped(
            group(**{"Bonjour !": louder}), group("fr-2"), version="1.1.0", commit="b" * 40, page="v2"
        )
        gallery.update(self.path, made["id"], shelf.VERSION)
        kept = self.kept(made["id"])
        self.assertEqual(kept[("progress", "me")], {"done": 3})
        self.assertEqual(kept[("recordings", "fr-1")], {"clips": {"Bonjour !": louder}})
        self.assertIn(("recordings", "fr-2"), kept)

    def test_an_update_whose_sound_doesnt_fit_leaves_the_old_page(self) -> None:
        self.shipped(group())
        made = gallery.install(
            self.path, bot_id="bot-1", slug="habit-tracker", plugin_version=shelf.VERSION
        )
        before = canvases.current(self.path, made["id"])
        self.shipped(group("fr-2"), version="1.1.0", commit="b" * 40, page="v2")
        with mock.patch.object(canvases, "DATA_BYTES", 10):
            with self.assertRaises(canvases.CanvasError):
                gallery.update(self.path, made["id"], shelf.VERSION)
        after = canvases.current(self.path, made["id"])
        self.assertEqual((after["html"], after["version"]), (before["html"], before["version"]))
        self.assertEqual(list(self.kept(made["id"])), [("recordings", "fr-1")])

    def test_an_export_without_data_leaves_them_out(self) -> None:
        self.shipped(group())
        made = gallery.install(
            self.path, bot_id="bot-1", slug="habit-tracker", plugin_version=shelf.VERSION
        )
        bare = json.loads(canvas_transfer.export(self.path, made["id"]))
        self.assertEqual((bare.get("recordings"), bare.get("data")), (None, None))
        whole = json.loads(canvas_transfer.export(self.path, made["id"], True))
        self.assertEqual([one["collection"] for one in whole["data"]], ["recordings"])
