"""Tests for the shelf (``plugin/shelf.py``): saving, reading a page into parts and a summary, the
full-text search, the bot tools and questions asked of the whole shelf.

The host model is a stand-in that answers in turn, and fetching is patched, so these assert the
module's own rules: what is refused, what a part is, what a search finds and what an answer may
cite.
"""

from __future__ import annotations

import json
import os
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

from plugin import captions, shelf


class FakeLlm:
    def __init__(self, *answers):
        self.answers = list(answers)
        self.calls = []

    def complete_structured(self, **kwargs):
        self.calls.append(kwargs)
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return types.SimpleNamespace(parsed=answer)


def summary(**extra):
    return {
        "title": "Model title",
        "take": "Why small teams ship faster.",
        "summary": "Small teams ship faster because they talk less.",
        "points": ["Fewer meetings", "", "Clear owners"],
        "tags": ["Teams", "#shipping", "teams"],
        "part_titles": ["Opening", "Owners"],
        **extra,
    }


PAGE = b"""<html><head><title>Ship small</title>
<meta name="description" content="A talk about small teams."></head>
<body><nav>Home About</nav><article><h1>Ship small</h1><p>""" + b"word " * 120 + b"""</p>
<h2>Owners matter</h2><p>Every task has one owner and the owner ships it. """ + b"owner " * 100 + b"""</p>
<script>var x = 1;</script></article></body></html>"""


class ShelfTest(unittest.TestCase):
    def setUp(self):
        self.llm = FakeLlm()
        patcher = mock.patch.object(shelf, "ctx", types.SimpleNamespace(llm=self.llm))
        patcher.start()
        self.addCleanup(patcher.stop)
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.path = Path(self.dir.name) / "plugin-data" / "gots" / "gots.db"

    def saved_page(self, url="https://example.com/ship", page=PAGE, answer=None):
        found = shelf.save(self.path, "default", None, "you", "share", url, why="For the offsite")
        self.llm.answers.append(answer or summary())
        with mock.patch.object(shelf, "fetch", return_value=(page, "text/html; charset=utf-8")):
            shelf._read(self.path, found["id"])
        return shelf.item(self.path, found["id"])

    # -- saving

    def test_one_shelf_per_host(self):
        root = Path("/srv/hermes")
        self.assertEqual(shelf.shelf_path(root / "profiles" / "work"), shelf.shelf_path(root))
        self.assertEqual(shelf.bot_of(root / "profiles" / "work"), "work")
        self.assertEqual(shelf.bot_of(root), "default")

    def test_save_refuses_what_it_cant_read(self):
        with self.assertRaises(shelf.ShelfError):
            shelf.save(self.path, "default", None, "you", "app")
        with self.assertRaises(shelf.ShelfError):
            shelf.save(self.path, "default", None, "you", "app", url="ftp://example.com/x")
        with self.assertRaises(shelf.ShelfError):
            shelf.save(self.path, "default", None, "you", "nowhere", url="https://example.com")

    def test_kind_from_the_link(self):
        self.assertEqual(shelf.kind_of("https://www.youtube.com/watch?v=1"), "watch")
        self.assertEqual(shelf.kind_of("https://open.spotify.com/episode/1"), "listen")
        self.assertEqual(shelf.kind_of("https://example.com/a.mp3"), "listen")
        self.assertEqual(shelf.kind_of("https://example.com/post"), "read")
        self.assertEqual(shelf.kind_of(None, "notes.md", "text/markdown"), "notes")
        self.assertEqual(shelf.kind_of(None, "paper.pdf", "application/pdf"), "read")

    def test_saving_a_link_twice_returns_the_first(self):
        first = shelf.save(self.path, "default", None, "you", "share", "https://example.com/a")
        again = shelf.save(self.path, "work", None, "bot", "chat", "https://example.com/a", why="Still good")
        self.assertEqual(again["id"], first["id"])
        self.assertTrue(again["already"])
        self.assertEqual(again["why"], "Still good")
        self.assertEqual(len(shelf.items(self.path)), 1)

    # -- reading

    def test_a_page_is_read_into_parts_and_a_summary(self):
        found = self.saved_page()
        self.assertEqual(found["state"], "ready")
        self.assertEqual(found["title"], "Ship small")  # the page's own title wins over the model's
        self.assertEqual(found["points"], ["Fewer meetings", "Clear owners"])
        self.assertEqual(found["tags"], ["teams", "shipping"])
        self.assertTrue(found["unread"])
        self.assertEqual([part["title"] for part in found["parts"]], ["Ship small", "Owners matter"])
        self.assertGreaterEqual(found["minutes"], 1)
        text = shelf.text_of(self.path, found["id"])["parts"]
        self.assertNotIn("var x", " ".join(part["text"] for part in text))
        self.assertNotIn("Home About", " ".join(part["text"] for part in text))
        sent = self.llm.calls[0]["input"][0]["text"]
        self.assertIn("Part 2 (Owners matter)", sent)

    def test_a_video_is_read_from_its_page_only(self):
        found = shelf.save(self.path, "default", None, "you", "share", "https://youtu.be/abc")
        self.llm.answers.append(summary(part_titles=[]))
        with mock.patch.object(captions, "reads_transcript", return_value=False), mock.patch.object(
            shelf, "fetch", return_value=(PAGE, "text/html")
        ):
            shelf._read(self.path, found["id"])
        found = shelf.item(self.path, found["id"])
        self.assertEqual(found["kind"], "watch")
        self.assertEqual(found["note"], shelf.PAGE_ONLY_NOTE)
        self.assertIsNone(found["minutes"])
        self.assertNotIn("owner owner", self.llm.calls[0]["input"][0]["text"])

    def test_media_save_reads_captions_via_a_cli_runner(self):
        found = shelf.save(self.path, "default", None, "you", "share", "https://www.youtube.com/watch?v=abc")
        self.llm.answers.append(summary(part_titles=[]))
        calls = []

        def run(argv, **options):
            calls.append((argv, options))
            if "--dump-single-json" in argv:
                return types.SimpleNamespace(
                    returncode=0,
                    stdout=json.dumps(
                        {"title": "Ship small video", "automatic_captions": {"en": [{"ext": "json3"}]}}
                    ),
                    stderr="",
                )
            folder = Path(argv[argv.index("--output") + 1]).parent
            (folder / "abc.en.json3").write_text(
                json.dumps({"events": [{"segs": [{"utf8": "Hello there."}]}, {"segs": [{"utf8": "This is the talk."}]}]}),
                encoding="utf-8",
            )
            return types.SimpleNamespace(returncode=0, stdout="", stderr="")

        with mock.patch.object(captions, "_js_runtimes", return_value={"node": {}}), mock.patch.object(
            captions, "_installed", return_value=["/usr/bin/yt-dlp"]
        ), mock.patch.object(shelf, "_public", return_value="93.184.216.34"), mock.patch.object(
            captions.subprocess, "run", side_effect=run
        ), mock.patch.object(shelf, "fetch") as fetch:
            shelf._read(self.path, found["id"])

        found = shelf.item(self.path, found["id"])
        self.assertEqual(found["state"], "ready")
        self.assertIsNone(found["note"])
        self.assertEqual(found["title"], "Ship small video")
        self.assertIn("Hello there. This is the talk.", self.llm.calls[0]["input"][0]["text"])
        self.assertGreaterEqual(found["minutes"], 1)
        fetch.assert_not_called()
        self.assertEqual(len(calls), 2)
        probe, download = [argv for argv, _options in calls]
        self.assertEqual(probe[0], "/usr/bin/yt-dlp")
        self.assertIn("--skip-download", probe)
        self.assertIn("--dump-single-json", probe)
        self.assertEqual(probe[probe.index("--js-runtimes") + 1], "node")
        self.assertEqual(download[download.index("--sub-langs") + 1], "en")
        self.assertIn("--write-auto-subs", download)
        self.assertNotIn("--write-subs", download)
        self.assertEqual(download[download.index("--sub-format") + 1], captions.TRANSCRIPT_FORMATS)
        for argv in (probe, download):
            # The host's own yt-dlp config is not this plugin's to apply: it can move the fetch off
            # the address the shelf checked, or run a command on every save.
            self.assertIn("--ignore-config", argv)
            self.assertEqual(argv[-2:], ["--", "https://www.youtube.com/watch?v=abc"])
        self.assertEqual(
            [options["timeout"] for _argv, options in calls],
            [captions.PROBE_TIMEOUT_S, captions.DOWNLOAD_TIMEOUT_S],
        )
        self.assertTrue(all(options.get("shell") is False for _argv, options in calls))

    def test_unavailable_captions_revert_to_page_only_summary(self):
        found = shelf.save(self.path, "default", None, "you", "share", "https://youtu.be/abc")
        self.llm.answers.append(summary(part_titles=[]))
        with mock.patch.object(captions, "_js_runtimes", return_value={"node": {}}), mock.patch.object(
            captions, "_installed", return_value=["/usr/bin/yt-dlp"]
        ), mock.patch.object(shelf, "_public", return_value="93.184.216.34"), mock.patch.object(
            captions.subprocess,
            "run",
            return_value=types.SimpleNamespace(returncode=1, stdout="", stderr="ERROR: no captions here"),
        ), mock.patch.object(shelf, "fetch", return_value=(PAGE, "text/html")):
            shelf._read(self.path, found["id"])
        found = shelf.item(self.path, found["id"])
        self.assertEqual(found["state"], "ready")
        self.assertEqual(found["note"], shelf.PAGE_ONLY_NOTE)
        self.assertIsNone(found["minutes"])

    def test_a_video_falls_back_to_its_page_when_the_transcript_reader_breaks(self):
        found = shelf.save(self.path, "default", None, "you", "share", "https://youtu.be/abc")
        self.llm.answers.append(summary(part_titles=[]))
        with mock.patch.object(captions, "reads_transcript", return_value=True), mock.patch.object(
            captions, "transcript", side_effect=OSError("disk full")
        ), mock.patch.object(shelf, "fetch", return_value=(PAGE, "text/html")):
            shelf._read(self.path, found["id"])
        found = shelf.item(self.path, found["id"])
        self.assertEqual(found["state"], "ready")
        self.assertEqual(found["note"], shelf.PAGE_ONLY_NOTE)

    def test_a_transcript_needs_a_js_runtime_and_a_runner_it_has_or_can_get(self):
        runtime = {"node": {}}
        with mock.patch.object(captions, "_js_runtimes", return_value={}), mock.patch.object(
            captions, "_installed", return_value=["/usr/bin/yt-dlp"]
        ):
            self.assertFalse(captions.reads_transcript())
        with mock.patch.object(captions, "_js_runtimes", return_value=runtime), mock.patch.object(
            captions, "_installed", return_value=None
        ), mock.patch.object(captions, "_installer", return_value=None), mock.patch.object(
            captions, "_uvx", return_value=None
        ):
            self.assertFalse(captions.reads_transcript())
        with mock.patch.object(captions, "_js_runtimes", return_value=runtime), mock.patch.object(
            captions, "_installed", return_value=["/usr/bin/yt-dlp"]
        ):
            self.assertTrue(captions.reads_transcript())
        # A host with neither copy still reads transcripts once the first save installs one.
        with mock.patch.object(captions, "_js_runtimes", return_value=runtime), mock.patch.object(
            captions, "_installed", return_value=None
        ), mock.patch.object(captions, "_installer", return_value=mock.Mock()), mock.patch.object(
            captions, "_lazy_allowed", return_value=True
        ):
            self.assertTrue(captions.reads_transcript())

    def test_transcript_reads_a_caption_track_from_the_cli(self):
        calls = []

        def run(argv, **options):
            calls.append((argv, options))
            if "--dump-single-json" in argv:
                return types.SimpleNamespace(
                    returncode=0,
                    stdout=json.dumps(
                        {"title": "Ship small video", "subtitles": {"fr": [{"ext": "vtt"}]}, "automatic_captions": {}}
                    ),
                    stderr="",
                )
            folder = Path(argv[argv.index("--output") + 1]).parent
            (folder / "abc.fr.vtt").write_text(
                "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nHello there. This is the talk.\n", encoding="utf-8"
            )
            return types.SimpleNamespace(returncode=0, stdout="", stderr="")

        with mock.patch.object(captions, "_js_runtimes", return_value={"deno": {}, "node": {}}), mock.patch.object(
            captions, "_installed", return_value=["/usr/bin/yt-dlp"]
        ), mock.patch.object(shelf, "_public", return_value="93.184.216.34"), mock.patch.object(
            captions.subprocess, "run", side_effect=run
        ):
            text, title = captions.transcript("https://www.youtube.com/watch?v=abc")
        self.assertEqual(text, "Hello there. This is the talk.")
        self.assertEqual(title, "Ship small video")
        _probe, download = [argv for argv, _options in calls]
        self.assertIn("--write-subs", download)  # a manual track, not an automatic one
        self.assertNotIn("--write-auto-subs", download)
        self.assertEqual([download[download.index("--js-runtimes") + 1 + n] for n in (0, 2)], ["deno", "node"])

    def test_first_media_save_installs_yt_dlp_lazily(self):
        installed = []
        installs = []

        def installer(name, requirements, executable):
            installs.append((name, list(requirements), executable))
            installed.append(True)
            return "/hermes/environments/gots-yt-dlp/venv/bin/yt-dlp"

        def resolved():
            return ["/hermes/environments/gots-yt-dlp/venv/bin/yt-dlp"] if installed else None

        def run(argv, **options):
            if "--dump-single-json" in argv:
                return types.SimpleNamespace(
                    returncode=0,
                    stdout=json.dumps({"title": "Ship small", "automatic_captions": {"en": [{"ext": "json3"}]}}),
                    stderr="",
                )
            folder = Path(argv[argv.index("--output") + 1]).parent
            (folder / "abc.en.json3").write_text(
                json.dumps({"events": [{"segs": [{"utf8": "Hello there. This is the talk."}]}]}), encoding="utf-8"
            )
            return types.SimpleNamespace(returncode=0, stdout="", stderr="")

        for n in range(2):
            found = shelf.save(self.path, "default", None, "you", "share", f"https://youtu.be/abc{n}")
            self.llm.answers.append(summary(part_titles=[]))
            with mock.patch.object(captions, "_js_runtimes", return_value={"node": {}}), mock.patch.object(
                captions, "_installed", side_effect=resolved
            ), mock.patch.object(captions, "_installer", return_value=installer), mock.patch.object(
                captions, "_lazy_allowed", return_value=True
            ), mock.patch.object(shelf, "_public", return_value="93.184.216.34"), mock.patch.object(
                captions.subprocess, "run", side_effect=run
            ), mock.patch.object(shelf, "fetch", return_value=(PAGE, "text/html")):
                shelf._read(self.path, found["id"])
            self.assertEqual(shelf.item(self.path, found["id"])["state"], "ready")

        # A fresh host installs once, in Hermes's isolated environment, and keeps it for the next save.
        self.assertEqual(installs, [(captions.TOOL_ENV, [captions.TOOL_REQUIREMENT], captions.TOOL)])

    def test_older_hermes_uses_uvx_fallback(self):
        calls = []

        def run(argv, **options):
            calls.append(argv)
            if "--dump-single-json" in argv:
                return types.SimpleNamespace(
                    returncode=0,
                    stdout=json.dumps({"title": "Ship small", "automatic_captions": {"en": [{"ext": "json3"}]}}),
                    stderr="",
                )
            folder = Path(argv[argv.index("--output") + 1]).parent
            (folder / "abc.en.json3").write_text(
                json.dumps({"events": [{"segs": [{"utf8": "Hello there. This is the talk."}]}]}), encoding="utf-8"
            )
            return types.SimpleNamespace(returncode=0, stdout="", stderr="")

        def which(name):
            return "/usr/local/bin/uvx" if name == "uvx" else None

        with mock.patch.object(captions, "_js_runtimes", return_value={"node": {}}), mock.patch.object(
            captions, "_installed", return_value=None
        ), mock.patch.object(captions, "_installer", return_value=None), mock.patch.object(
            captions, "_lazy_allowed", return_value=True
        ), mock.patch.object(captions.shutil, "which", side_effect=which), mock.patch.object(
            shelf, "_public", return_value="93.184.216.34"
        ), mock.patch.object(captions.subprocess, "run", side_effect=run):
            self.assertTrue(captions.reads_transcript())
            text, _title = captions.transcript("https://www.youtube.com/watch?v=abc")
        self.assertEqual(text, "Hello there. This is the talk.")
        self.assertEqual(calls[0][:4], ["/usr/local/bin/uvx", "--from", captions.TOOL_REQUIREMENT, captions.TOOL])

    def test_plugin_info_probes_capability_read_only(self):
        install = mock.Mock()
        with mock.patch.object(captions, "_js_runtimes", return_value={"node": {}}), mock.patch.object(
            captions, "_installed", return_value=None
        ), mock.patch.object(captions, "_installer", return_value=install), mock.patch.object(
            captions, "_lazy_allowed", return_value=True
        ), mock.patch.object(captions.subprocess, "run") as run:
            self.assertTrue(captions.reads_transcript())
        install.assert_not_called()
        run.assert_not_called()
        # The route asks this gate off the loop: it reads Hermes's config, and `info` is polled by
        # every open device. Pinned as text because the route's own tier cannot run on this host.
        route = (Path(__file__).resolve().parents[1] / "__init__.py").read_text(encoding="utf-8")
        self.assertIn("await asyncio.to_thread(captions.reads_transcript)", route)

    def test_a_refused_lazy_install_reads_the_page_instead(self):
        install = mock.Mock()
        with mock.patch.object(captions, "_js_runtimes", return_value={"node": {}}), mock.patch.object(
            captions, "_installed", return_value=None
        ), mock.patch.object(captions, "_installer", return_value=install), mock.patch.object(
            captions, "_lazy_allowed", return_value=False
        ), mock.patch.object(captions, "_uvx", return_value="/usr/local/bin/uvx"), mock.patch.object(
            captions.subprocess, "run"
        ) as run:
            self.assertFalse(captions.reads_transcript())
            # `uvx` is on PATH and stays unused: the refusal is the operator's, not a missing tool.
            with mock.patch.object(shelf, "_public", return_value="93.184.216.34"):
                with self.assertRaises(shelf.ShelfError) as refused:
                    captions.transcript("https://www.youtube.com/watch?v=abc")
        self.assertEqual(refused.exception.status, 501)
        self.assertIn("can't install", str(refused.exception))
        install.assert_not_called()
        run.assert_not_called()

    def test_a_refused_lazy_install_reads_the_item_from_its_page(self):
        found = shelf.save(self.path, "default", None, "you", "share", "https://youtu.be/abc")
        self.llm.answers.append(summary(part_titles=[]))
        install = mock.Mock()
        with mock.patch.object(captions, "_js_runtimes", return_value={"node": {}}), mock.patch.object(
            captions, "_installed", return_value=None
        ), mock.patch.object(captions, "_installer", return_value=install), mock.patch.object(
            captions, "_lazy_allowed", return_value=False
        ), mock.patch.object(captions, "_uvx", return_value="/usr/local/bin/uvx"), mock.patch.object(
            captions.subprocess, "run"
        ) as run, mock.patch.object(shelf, "fetch", return_value=(PAGE, "text/html")):
            shelf._read(self.path, found["id"])
        found = shelf.item(self.path, found["id"])
        self.assertEqual(found["state"], "ready")
        self.assertEqual(found["note"], shelf.PAGE_ONLY_NOTE)
        self.assertIsNone(found["minutes"])
        install.assert_not_called()
        run.assert_not_called()

    def test_caption_language_prefers_english_and_manual_tracks(self):
        info = {
            "subtitles": {"fr": [{"ext": "json3"}]},
            "automatic_captions": {"en-US": [{"ext": "json3"}], "es": [{"ext": "vtt"}]},
        }
        self.assertEqual(captions.caption_language(info), ("en-US", True))
        info["subtitles"]["en"] = [{"ext": "json3"}]
        self.assertEqual(captions.caption_language(info), ("en", False))
        self.assertEqual(captions.caption_language({"subtitles": {"fr": [{"ext": "srt"}]}}), ("fr", False))
        self.assertIsNone(captions.caption_language({"subtitles": {}}))

    def test_runner_refuses_a_private_host_before_resolution(self):
        resolution = mock.Mock()
        with mock.patch.object(
            shelf.socket, "getaddrinfo", return_value=[(2, 1, 6, "", ("10.0.0.5", 0))]
        ), mock.patch.object(captions, "_installed", resolution), mock.patch.object(captions.subprocess, "run") as run:
            with self.assertRaises(shelf.ShelfError) as refused:
                captions.transcript("https://www.youtube.com/watch?v=abc")
        self.assertEqual(refused.exception.status, 403)
        resolution.assert_not_called()
        run.assert_not_called()

    def test_transcript_refuses_a_video_without_captions(self):
        with mock.patch.object(captions, "_js_runtimes", return_value={"node": {}}), mock.patch.object(
            captions, "_installed", return_value=["/usr/bin/yt-dlp"]
        ), mock.patch.object(shelf, "_public", return_value="93.184.216.34"), mock.patch.object(
            captions.subprocess,
            "run",
            return_value=types.SimpleNamespace(returncode=0, stdout=json.dumps({"title": "Silent video"}), stderr=""),
        ):
            with self.assertRaises(shelf.ShelfError) as refused:
                captions.transcript("https://www.youtube.com/watch?v=abc")
        self.assertEqual(refused.exception.status, 415)
        self.assertIn("captions", str(refused.exception))

    def test_vtt_and_srt_captions_become_text(self):
        raw = (
            "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nHello there.\n\n"
            "00:00:02.000 --> 00:00:04.000\nThis is the talk.\n"
        )
        self.assertEqual(captions.caption_text(raw, "vtt"), "Hello there. This is the talk.")
        srt = "1\n00:00:00,000 --> 00:00:02,000\nHello there.\n\n2\n00:00:02,000 --> 00:00:04,000\nThis is the talk.\n"
        self.assertEqual(captions.caption_text(srt, "srt"), "Hello there. This is the talk.")

    def test_a_failed_read_says_why_and_can_be_pasted(self):
        found = shelf.save(self.path, "default", None, "you", "share", "https://example.com/paywall")
        with mock.patch.object(shelf, "fetch", side_effect=shelf.ShelfError("The site wouldn't let Gots read the page.")):
            with mock.patch.object(shelf.threading, "Thread") as thread:
                shelf.spawn(self.path, found["id"])
                thread.call_args.kwargs["target"]()
        failed = shelf.item(self.path, found["id"])
        self.assertEqual(failed["state"], "failed")
        self.assertIn("wouldn't let", failed["error"])
        pasted = shelf.paste(self.path, found["id"], "My own copy of the article. " * 20)
        self.assertEqual(pasted["state"], "reading")
        self.llm.answers.append(summary(part_titles=["Copy"]))
        shelf._read(self.path, found["id"])
        self.assertEqual(shelf.item(self.path, found["id"])["state"], "ready")

    def test_a_failed_link_can_be_kept_as_a_link(self):
        found = shelf.save(self.path, "default", None, "you", "share", "https://example.com/x", why="pricing ideas")
        shelf._fail(self.path, found["id"], "No.")
        kept = shelf.keep_link(self.path, found["id"])
        self.assertEqual(kept["state"], "link")
        self.assertEqual(shelf.search(self.path, "pricing")["items"][0]["id"], found["id"])

    def test_private_addresses_are_refused(self):
        with mock.patch.object(shelf.socket, "getaddrinfo", return_value=[(2, 1, 6, "", ("10.0.0.5", 0))]):
            with self.assertRaises(shelf.ShelfError) as refused:
                shelf.fetch("http://router.local/")
        self.assertEqual(refused.exception.status, 403)
        with mock.patch.object(shelf.socket, "getaddrinfo", return_value=[(2, 1, 6, "", ("127.0.0.1", 0))]):
            with self.assertRaises(shelf.ShelfError):
                shelf.fetch("http://localhost:8642/")
        # Shared address space isn't private, but it isn't public either.
        with mock.patch.object(shelf.socket, "getaddrinfo", return_value=[(2, 1, 6, "", ("100.64.0.1", 0))]):
            with self.assertRaises(shelf.ShelfError):
                shelf.fetch("http://cgnat.example/")

    def test_a_name_that_turns_private_after_the_check_is_refused(self):
        public = [(2, 1, 6, "", ("93.184.216.34", 0))]
        private = [(2, 1, 6, "", ("127.0.0.1", 0))]
        quiet = {key: "" for key in ("http_proxy", "HTTP_PROXY", "https_proxy", "HTTPS_PROXY", "all_proxy", "ALL_PROXY")}
        with mock.patch.dict(os.environ, quiet), mock.patch.object(
            shelf.socket, "getaddrinfo", side_effect=[public, private]
        ), mock.patch.object(shelf.socket, "create_connection") as connect:
            with self.assertRaises(shelf.ShelfError) as refused:
                shelf.fetch("http://rebind.example/")
        self.assertEqual(refused.exception.status, 403)
        connect.assert_not_called()

    def test_text_is_split_at_headings_and_long_parts_cut(self):
        text = "# One\n\n" + "a " * 200 + "\n\n# Tiny\n\nshort bit\n\n# Long\n\n" + ("b " * 500 + "\n\n") * 6
        parts = shelf.split(text)
        self.assertEqual(parts[0][0], "One")
        self.assertIn("short bit", parts[0][1])  # a part too short to read alone joins the one before
        self.assertEqual(parts[1][0], "Long")
        self.assertGreater(len(parts), 3)
        self.assertTrue(all(len(body.split()) <= shelf.PART_WORDS * 1.5 for _title, body in parts))

    def test_an_uploaded_text_file_is_kept_and_read(self):
        found = shelf.save_file(self.path, "default", None, "you", "upload", "trip-notes.md", b"# Lisbon\n\n" + b"tram " * 50, "text/markdown")
        self.assertEqual(found["kind"], "notes")
        self.llm.answers.append(summary(part_titles=["Lisbon"]))
        shelf._read(self.path, found["id"])
        file, content_type, name = shelf.kept_file(self.path, found["id"])
        self.assertEqual(name, "trip-notes.md")
        self.assertEqual(content_type, "text/markdown")
        self.assertIn(b"tram", file.read_bytes())
        self.assertEqual(shelf.item(self.path, found["id"])["state"], "ready")

    def test_a_pdf_needs_a_reader(self):
        with mock.patch.dict("sys.modules", {"pypdf": None}):
            with self.assertRaises(shelf.ShelfError) as refused:
                shelf.to_text(b"%PDF-1.7 ...", "application/pdf")
        self.assertIn("PDF", str(refused.exception))

    def test_plugin_manifest_declares_no_python_dependencies(self):
        # A manifest dependency is what asks an operator to consent on every update and what
        # makes an unattended `hermes plugins update` stop at `deps_declined`.
        manifest = Path(__file__).resolve().parents[1] / "plugin.yaml"
        text = manifest.read_text(encoding="utf-8")
        self.assertNotIn("python_dependencies", text)
        self.assertNotIn("yt-dlp>=", text)

    # -- edits

    def test_edits_are_held_to_their_shape(self):
        found = self.saved_page()
        changed = shelf.set_fields(self.path, found["id"], tags="Pricing, #Teams", done=True, opened=True, why="Read before Friday")
        self.assertEqual(changed["tags"], ["pricing", "teams"])
        self.assertTrue(changed["done"])
        self.assertFalse(changed["unread"])
        with self.assertRaises(shelf.ShelfError):
            shelf.set_fields(self.path, found["id"], done="yes")
        with self.assertRaises(shelf.ShelfError):
            shelf.set_fields(self.path, found["id"], title="  ")
        # A new why is found by search.
        self.assertEqual(shelf.search(self.path, "friday")["items"][0]["id"], found["id"])

    def test_remove_reaches_no_folder_but_an_items_own(self):
        root = Path(self.dir.name)
        victim = root / "victim"
        victim.mkdir()
        (victim / "important.txt").write_text("keep me")
        self.saved_page()
        (self.path.parent / "shelf").mkdir(parents=True, exist_ok=True)
        depth = len(self.path.parent.relative_to(root).parts) + 1
        self.assertFalse(shelf.remove(self.path, "../" * depth + "victim"))
        self.assertTrue((victim / "important.txt").exists())
        self.assertFalse(shelf.remove(self.path, "sh_0000000000000000"))
        with self.assertRaises(shelf.ShelfError) as refused:
            shelf.files_dir(self.path, "../x")
        self.assertEqual(refused.exception.status, 404)

    def test_a_files_signed_address_covers_that_file_alone(self):
        from plugin import media

        key = b"k" * 32
        token, _expires = media.mint(key, shelf.signed_path("sh_0123456789abcdef"), "work")
        self.assertTrue(media.covers(key, token, shelf.signed_path("sh_0123456789abcdef"), "work"))
        self.assertFalse(media.covers(key, token, shelf.signed_path("sh_fedcba9876543210"), "work"))
        self.assertFalse(media.covers(key, token, "sh_0123456789abcdef", "work"))

    def test_tags_that_arent_words_are_refused(self):
        found = self.saved_page()
        with self.assertRaises(shelf.ShelfError) as refused:
            shelf.set_fields(self.path, found["id"], tags=5)
        self.assertEqual(refused.exception.status, 400)
        self.assertEqual(shelf.set_fields(self.path, found["id"], tags=["ops", 7])["tags"], ["ops", "7"])

    def test_remove_takes_everything(self):
        found = self.saved_page()
        self.assertTrue(shelf.remove(self.path, found["id"]))
        self.assertEqual(shelf.items(self.path), [])
        with self.assertRaises(shelf.ShelfError):
            shelf.search(self.path, "")
        self.assertEqual(shelf.search(self.path, "owner")["items"], [])

    # -- search

    def test_search_finds_the_matching_part(self):
        self.saved_page()
        found = shelf.search(self.path, "owner ships")
        self.assertEqual(found["searched"], 1)
        hit = found["items"][0]
        self.assertEqual(hit["match"]["title"], "Owners matter")
        self.assertIn("owner", hit["match"]["snippet"].lower())

    def test_search_falls_back_to_any_word(self):
        self.saved_page()
        self.assertEqual(len(shelf.search(self.path, "owner zebra")["items"]), 1)
        self.assertEqual(shelf.search(self.path, "zebra")["items"], [])

    def test_search_without_an_index(self):
        found = self.saved_page()
        with mock.patch.object(shelf, "has_index", return_value=False):
            hit = shelf.search(self.path, "owner")["items"][0]
        self.assertEqual(hit["id"], found["id"])
        self.assertEqual(hit["match"]["title"], "Owners matter")

    def test_search_keeps_out_what_isnt_read_yet(self):
        shelf.save(self.path, "default", None, "you", "app", text="owner owner owner", title="Draft")
        self.assertEqual(shelf.search(self.path, "owner")["items"], [])

    # -- tools

    def test_the_tools(self):
        with mock.patch.object(shelf, "_here", return_value=(self.path, "work", "work")), mock.patch.object(
            shelf, "spawn"
        ) as spawn:
            saved = json.loads(shelf.handle_save({"url": "https://example.com/t", "why": "later"}, session_id="s1"))
            self.assertEqual(saved["state"], "reading")
            spawn.assert_called_once()
            self.assertIn("error", json.loads(shelf.handle_save({})))
        self.assertEqual(shelf.item(self.path, saved["id"])["saved_by"], "bot")
        self.assertEqual(shelf.item(self.path, saved["id"])["how"], "chat")
        found = self.saved_page()
        with mock.patch.object(shelf, "_here", return_value=(self.path, "work", "work")):
            hits = json.loads(shelf.handle_search({"query": "owner"}))
            self.assertEqual(hits["items"][0]["id"], found["id"])
            part = hits["items"][0]["match"]["part"]
            read = json.loads(shelf.handle_read({"id": found["id"], "part": part}, session_id="chat-9"))
            self.assertIn("owner", read["part"]["text"])
            whole = json.loads(shelf.handle_read({"id": found["id"], "part": "all"}, session_id="chat-9"))
            self.assertFalse(whole["cut"])
            self.assertIn("error", json.loads(shelf.handle_read({"id": found["id"], "part": 99})))
            updated = json.loads(shelf.handle_update({"id": found["id"], "done": True, "tags": ["ops"]}))
            self.assertTrue(updated["done"])
        used = shelf.item(self.path, found["id"])["used"]
        self.assertEqual([(use["session_id"], use["bot"]) for use in used], [("chat-9", "work")])

    def test_the_save_tool_keeps_out_the_hermes_folder(self):
        root = Path(self.dir.name) / "hermes"
        (root / "profiles" / "work").mkdir(parents=True)
        secret = root / ".env"
        secret.write_text("KEY=1")
        fake = types.SimpleNamespace(get_hermes_home=lambda: root / "profiles" / "work")
        with mock.patch.dict("sys.modules", {"hermes_constants": fake}):
            answer = json.loads(shelf.handle_save({"path": str(secret)}))
        self.assertIn("Hermes folder", answer["error"])

    # -- ask

    def test_an_answer_cites_only_what_it_was_given(self):
        found = self.saved_page()
        self.llm.answers.append(
            {"answer": "Give every task one owner.", "used": [{"id": found["id"], "part": 1}, {"id": "sh_made_up", "part": 0}]}
        )
        answered = shelf.answer(self.path, "who ships a task?")
        self.assertEqual(answered["text"], "Give every task one owner.")
        self.assertEqual([used["id"] for used in answered["used"]], [found["id"]])
        self.assertEqual(answered["used"][0]["part"], 1)
        self.assertEqual(answered["searched"], 1)

    def test_an_answer_names_the_part_it_was_shown(self):
        found = self.saved_page()
        self.llm.answers.append({"answer": "One owner.", "used": [{"id": found["id"], "part": 0}]})
        answered = shelf.answer(self.path, "who ships a task?")
        self.assertEqual(answered["used"][0]["part"], 1)  # it was shown part 1, not part 0

    def test_an_answer_with_nothing_matching_calls_no_model(self):
        self.saved_page()
        answered = shelf.answer(self.path, "zebra migration")
        self.assertEqual(answered["used"], [])
        self.assertEqual(len(self.llm.calls), 1)  # only the summary

    def test_a_question_is_answered_on_a_thread(self):
        found = self.saved_page()
        asked = shelf.ask(self.path, "default", None, "who ships?")
        self.assertEqual(asked["state"], "asking")
        self.llm.answers.append({"answer": "The owner.", "used": [{"id": found["id"], "part": 1}]})
        with mock.patch.object(shelf.threading, "Thread") as thread:
            shelf.spawn_answer(self.path, asked["id"])
            thread.call_args.kwargs["target"]()
        done = shelf.asked(self.path, asked["id"])
        self.assertEqual(done["state"], "ready")
        self.assertEqual(done["answer"]["text"], "The owner.")
        with self.assertRaises(shelf.ShelfError):
            shelf.ask(self.path, "default", None, "  ")

    def test_resume_picks_up_reading_and_asking(self):
        item = shelf.save(self.path, "default", None, "you", "app", text="hello world " * 10)
        asked = shelf.ask(self.path, "default", None, "hi?")
        with mock.patch.object(shelf, "spawn") as spawn, mock.patch.object(shelf, "spawn_answer") as answer:
            shelf.resume(self.path)
            shelf.resume(self.path)
        spawn.assert_called_once_with(self.path, item["id"])
        answer.assert_called_once_with(self.path, asked["id"])


if __name__ == "__main__":
    unittest.main()
