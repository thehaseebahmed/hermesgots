"""A canvas's requests are builds: one request, one session, one version published (ADR 0170).

Run: python3 -m unittest plugin.tests.test_canvas_builds -v
"""

from __future__ import annotations

import asyncio
import json
import sys
import threading
import sqlite3
import unittest
from pathlib import Path
from types import ModuleType, SimpleNamespace
from typing import Any, Dict, List, Optional
from unittest import mock
from unittest.mock import patch

from plugin import PREFIX, attachments, builds, canvas_checks, canvases, chats, events, outbox
from plugin import progress, push
from plugin.store import connect, db_path
from plugin.tests._helpers import (
    FakeWeb,
    js_constant,
    plant_list,
    RouteAdapter,
    plant_runner,
    route,
    subscribed,
    take_chromium_away,
    temp_hermes_home,
    wire,
)

PROMPT = "A tip calculator for a restaurant bill, in the app's own colours"
BODY = {"model": "m", "input": [{"role": "user", "content": PROMPT}]}

DOCUMENT = """<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tip</title></head>
<body><h1>Tip</h1></body>
</html>"""

TWEAKED = DOCUMENT.replace("<h1>Tip</h1>", "<h1>Split the bill</h1>")
SUMMARY = "The heading now says Split the bill."


class _Url:
    """A request's URL, as far as a route reads one."""

    def __init__(self, path: str) -> None:
        self.path = path
        self.query: Dict[str, Any] = {}

    def __str__(self) -> str:
        return f"http://host{self.path}"


class Adapter:
    """The API server as far as the queue's dispatcher reaches: the runs of each session."""

    def __init__(self) -> None:
        self._run_statuses: Dict[str, dict] = {}

    def run(self, run_id: str, session_id: str, status: str, at: float = 1) -> None:
        self._run_statuses[run_id] = {
            "run_id": run_id,
            "session_id": session_id,
            "status": status,
            "created_at": at,
            "updated_at": at,
        }


class Host:
    """A wired plugin over a throwaway home, with one canvas whose requests are builds.

    A canvas is made with its first turn queued on its chat, so ``start`` — one tick of the
    dispatcher — is what opens the first build, exactly as a request sent later would.
    """

    def __init__(self, case: unittest.TestCase, builds_on: bool = True) -> None:
        # No Chromium unless a case plants one: a machine that has a browser must not launch it
        # into a test that is about the build, not the drawing (ADR 0267).
        no_browser = take_chromium_away()
        no_browser.start()
        case.addCleanup(no_browser.stop)
        self.home = temp_hermes_home(case)
        self.app = wire(case, RouteAdapter())
        self.path = db_path(self.home)
        self.adapter = Adapter()
        self.canvas = canvases.create(
            self.path,
            request_profile="default",
            bot_id="bot-1",
            prompt=PROMPT,
            body=BODY,
            builds=builds_on,
        )
        self.session = self.canvas["session_id"]
        self.posted: List[Dict[str, Any]] = []

        async def post(adapter, profile, path, body, authorization=None, idempotency_key=None):
            self.posted.append({"path": path, "body": body, "key": idempotency_key})
            return {"run_id": f"run_{len(self.posted)}"}

        posting = mock.patch.object(outbox, "post", post)
        posting.start()
        case.addCleanup(posting.stop)
        # A build's run is keyed on the build's own session, so the dispatcher's "is anything
        # running" has to answer for that session as well as the canvas chat's.
        ids = mock.patch.object(outbox, "session_ids", self.session_ids)
        ids.start()
        case.addCleanup(ids.stop)

    async def session_ids(self, adapter: Any, session_id: str) -> set:
        found = {session_id}
        build = builds.of_canvas(self.path, self.id)
        if build is not None:
            found.add(build["session_id"])
        return found

    @property
    def id(self) -> str:
        return self.canvas["id"]

    def tick(self, session: Optional[str] = None) -> None:
        asyncio.run(outbox.tick(self.adapter, session or self.session, None, self.path))

    def queue(self, text: str) -> dict:
        return outbox.add(
            self.path, self.session, None, text, [], dict(BODY, session_id=self.session)
        )

    def start(self) -> Dict[str, Any]:
        """The canvas's first request becomes a build: one tick of the dispatcher."""
        self.tick()
        build = self.build()
        assert build is not None, "the first request opened a build"
        self.adapter.run("run_1", build["session_id"], "running", 2)
        return build

    def build(self) -> Optional[Dict[str, Any]]:
        return builds.of_canvas(self.path, self.id)

    def newest(self) -> Dict[str, Any]:
        return builds.builds_of(self.path, self.id)[0]

    def write(self, session: str, html: str = TWEAKED) -> Dict[str, Any]:
        return json.loads(canvases.handle_write({"html": html}, session_id=session))

    def end(self, session: str, **outcome: Any) -> None:
        """The build's run ends as ``outcome`` says, with the reply it gave before it."""
        builds.reply(session_id=session, assistant_response=SUMMARY)
        builds.ended(session_id=session, **outcome)

    def plan(self, session: str, **plan: Any) -> Dict[str, Any]:
        """Files a build's plan, as the plan tool does, and answers what it said."""
        return json.loads(canvases.handle_plan(plan, session_id=session))

    def queued(self, session: str) -> List[str]:
        """The turns waiting in a session's queue — the canvas chat's or a build's."""
        return [item["text"] for item in outbox.read(self.path, session)["items"]]

    def ask(self, path: str, method: str = "POST") -> Dict[str, Any]:
        """One request through the plugin's own wiring, answered as the route answers it."""
        request = FakeWeb.Request()
        request.headers = {}
        request.match_info = {"canvas_id": self.id}
        request.query = {}
        request.content_length = None
        request.path = path
        request.url = _Url(path)
        return asyncio.run(route(self.app, path, method)(request))

    def live(self) -> Dict[str, Any]:
        """``runs/live`` as an app polls it: the read every screen draws whole."""
        path = f"{PREFIX}/runs/live"
        request = FakeWeb.Request()
        request.headers = {}
        request.query = {}
        request.path = path
        request.match_info = {}
        request.url = _Url(path)
        return asyncio.run(route(self.app, path, "GET")(request))["payload"]

    def version(self) -> int:
        return canvases.page(self.path, self.id)["version"]

    def document(self) -> str:
        return canvases.page(self.path, self.id)["html"]

    def record(self) -> Dict[str, Any]:
        return canvases.current(self.path, self.id, documents=False)

    def waiting(self) -> List[str]:
        return [item["text"] for item in outbox.read(self.path, self.session)["items"]]


class ABuildPublishesOnceTest(unittest.TestCase):
    """The plan's first check: a small tweak builds, checks and publishes one version.

    The checks are stubbed absent here — the host is given no Chromium, which is step 10's own
    ground — so what is proved is the build itself: the request opens a build on a session of its
    own, the agent's writes land in the draft, and the run's end publishes exactly one version
    carrying the request and the reply as its summary.
    """

    def setUp(self) -> None:
        self.host = Host(self)

    def test_a_small_tweak_builds_and_publishes_one_version(self) -> None:
        build = self.host.start()
        self.assertEqual(self.host.posted[-1]["body"]["session_id"], build["session_id"])
        self.assertEqual(build["requests"], [PROMPT])
        self.assertEqual(self.host.version(), 0, "nothing is published while the build works")

        written = self.host.write(build["session_id"])
        self.assertTrue(written["written"])
        self.assertTrue(written["draft"], "a build writes the draft, not a version")
        read = json.loads(canvases.handle_read({}, session_id=build["session_id"]))
        self.assertEqual(read["html"], TWEAKED)
        self.assertEqual(self.host.version(), 0)

        self.host.end(build["session_id"], completed=True)
        self.assertEqual(self.host.version(), 1, "one build, one version")
        self.assertEqual(self.host.document(), TWEAKED)
        published = self.host.newest()
        self.assertEqual(published["phase"], builds.PUBLISHED)
        self.assertEqual(published["summary"], SUMMARY)
        self.assertEqual(self.host.record()["requests"], [PROMPT])
        self.assertEqual(self.host.record()["summary"], SUMMARY)
        self.assertIsNone(self.host.build(), "the build is closed once it has published")
        self.assertIsNone(canvases.draft(self.host.path, self.host.id))

    def test_the_seed_carries_the_page_the_memory_and_the_summaries(self) -> None:
        canvases.write(self.host.path, self.host.id, DOCUMENT)
        canvases.keep(self.host.path, self.host.id, canvases.MEMORY, "Split at the table.")
        seeded = builds.seed(self.host.path, self.host.id)
        self.assertIn(DOCUMENT, seeded, "the page rides the seed whole")
        self.assertIn("Split at the table.", seeded)
        self.assertIn("canvas_write", seeded)
        # The seed is the run's own instructions, told once per build.
        self.host.start()
        self.assertEqual(self.host.posted[-1]["body"]["instructions"], seeded)
        self.assertEqual(self.host.posted[-1]["body"]["session_id"], self.host.build()["session_id"])
        # A second build on the same canvas carries the first one's summary in its seed.
        build = self.host.build()
        self.host.write(build["session_id"])
        self.host.end(build["session_id"], completed=True)
        self.host.queue("make the heading say Split the bill")
        self.host.tick()
        second = builds.seed(self.host.path, self.host.id)
        self.assertIn(SUMMARY, second, "the newest summaries ride the next build's seed")

    def test_a_build_that_writes_nothing_publishes_nothing(self) -> None:
        build = self.host.start()
        self.host.end(build["session_id"], completed=True)
        self.assertEqual(self.host.version(), 0, "no draft, no version")
        self.assertEqual(self.host.newest()["phase"], builds.PUBLISHED)

    def test_undo_after_one_build_restores_the_page_before_it(self) -> None:
        canvases.write(self.host.path, self.host.id, DOCUMENT)
        build = self.host.start()
        self.host.write(build["session_id"])
        self.host.end(build["session_id"], completed=True)
        self.assertEqual(self.host.version(), 2)
        # One build, one version: an undo takes the whole build back, not one write inside it.
        canvases.undo(self.host.path, self.host.id)
        self.assertEqual(self.host.version(), 3)
        self.assertEqual(self.host.document(), DOCUMENT)


class ARestoreTest(unittest.TestCase):
    """A restore copies a kept version forward, is the lane's own row, and waits for a build."""

    def setUp(self) -> None:
        self.host = Host(self)

    def test_a_restore_is_a_finished_build_the_lane_and_the_next_seed_read(self) -> None:
        canvases.write(self.host.path, self.host.id, DOCUMENT)
        build = self.host.start()
        self.host.write(build["session_id"])
        self.host.end(build["session_id"], completed=True)
        self.assertEqual(self.host.document(), TWEAKED)

        restored = canvases.restore(self.host.path, self.host.id, 1)
        self.assertEqual((restored["version"], restored["html"]), (3, DOCUMENT))
        self.assertEqual(restored["restored_from"], 1)

        lane = builds.listing(self.host.path, self.host.id)
        newest = lane[0]
        self.assertEqual(newest["phase"], builds.PUBLISHED)
        self.assertEqual((newest["version"], newest["restored_from"]), (3, 1))
        self.assertEqual(newest["requests"], [], "a restore took no request")
        self.assertNotIn("session", newest, "and ran no session to open")
        self.assertIn("session", lane[1], "a build names the session it ran")
        self.assertNotIn("restored_from", lane[1], "a build is no restore")

        # The next build is told the page came back, among the newest builds.
        self.assertIn("Restored version 1.", builds.seed(self.host.path, self.host.id))

    def test_a_restore_and_an_undo_wait_while_a_build_works(self) -> None:
        canvases.write(self.host.path, self.host.id, DOCUMENT)
        canvases.write(self.host.path, self.host.id, TWEAKED)
        self.host.start()
        for attempt in (
            lambda: canvases.restore(self.host.path, self.host.id, 1),
            lambda: canvases.undo(self.host.path, self.host.id),
        ):
            with self.assertRaises(canvases.CanvasError) as refused:
                attempt()
            self.assertEqual(refused.exception.status, 409)
            self.assertIn("build is working", str(refused.exception))
        self.assertEqual(self.host.version(), 2, "a refused restore writes nothing")
        self.assertEqual(len(builds.listing(self.host.path, self.host.id)), 1)

    def test_a_version_that_is_gone_answers_404_even_while_a_build_works(self) -> None:
        for _ in range(canvases.KEEP_VERSIONS + 1):
            canvases.write(self.host.path, self.host.id, DOCUMENT)
        self.host.start()
        with self.assertRaises(canvases.CanvasError) as refused:
            canvases.restore(self.host.path, self.host.id, 1)
        self.assertEqual(refused.exception.status, 404, "gone is the answer the reader can act on")

    def test_restore_rows_last_as_long_as_the_versions_they_made(self) -> None:
        canvases.write(self.host.path, self.host.id, DOCUMENT)
        canvases.write(self.host.path, self.host.id, TWEAKED)
        for _ in range(canvases.KEEP_VERSIONS + 5):
            canvases.undo(self.host.path, self.host.id, documents=False)
            canvases.write(self.host.path, self.host.id, TWEAKED)
        restores = [row for row in builds.listing(self.host.path, self.host.id) if "restored_from" in row]
        kept = canvases.current(self.host.path, self.host.id, documents=False)["kept_from"]
        self.assertTrue(restores, "the newest restores stay")
        self.assertTrue(all(row["version"] >= kept for row in restores), "no row outlives its version")

    def test_a_canvas_without_builds_keeps_no_restore_row(self) -> None:
        canvases.write(self.host.path, self.host.id, DOCUMENT)
        canvases.write(self.host.path, self.host.id, TWEAKED)
        conn = sqlite3.connect(self.host.path)
        conn.execute("UPDATE canvases SET builds = 0 WHERE id = ?", (self.host.id,))
        conn.commit()
        conn.close()
        canvases.undo(self.host.path, self.host.id)
        self.assertEqual(builds.listing(self.host.path, self.host.id), [], "nobody draws that lane")


class ARequestSentMidBuildTest(unittest.TestCase):
    """The plan's second check: a request sent while a build is open runs on that build's session."""

    def setUp(self) -> None:
        self.host = Host(self)

    def test_a_request_sent_mid_build_runs_on_the_open_builds_session(self) -> None:
        build = self.host.start()

        # A second request while the build works: it waits, and starts no run of its own.
        self.host.queue("and make it blue too")
        self.host.tick()
        self.assertEqual(len(self.host.posted), 1, "no second run beside the build")
        self.assertEqual(self.host.waiting(), ["and make it blue too"])

        # The run ends with that request still waiting, so the build carries on rather than
        # publishing under it, and the request becomes the build's next turn.
        self.host.adapter.run("run_1", build["session_id"], "completed", 3)
        builds.ended(session_id=build["session_id"], completed=True)
        self.assertIn(self.host.build()["phase"], builds.WORKING, "the build is still open")
        self.host.tick()
        self.assertEqual(len(self.host.posted), 2)
        self.assertEqual(self.host.posted[-1]["body"]["session_id"], build["session_id"])
        self.assertEqual(self.host.build()["requests"], [PROMPT, "and make it blue too"])

        # The turn that ends the build carries both requests on the one version it publishes.
        self.host.write(build["session_id"])
        self.host.end(build["session_id"], completed=True)
        self.assertEqual(self.host.record()["requests"], [PROMPT, "and make it blue too"])

    def test_a_request_sent_after_a_build_published_opens_the_next_one(self) -> None:
        first = self.host.start()
        self.host.write(first["session_id"])
        self.host.end(first["session_id"], completed=True)
        self.host.queue("make it blue too")
        self.host.tick()
        second = self.host.build()
        self.assertIsNotNone(second)
        self.assertNotEqual(second["id"], first["id"])
        self.assertEqual(second["requests"], ["make it blue too"])
        self.assertEqual(self.host.posted[-1]["body"]["session_id"], second["session_id"])
        self.assertEqual(self.host.version(), 1, "the next build starts from the published page")


class AFailedRunTest(unittest.TestCase):
    """The plan's fourth check: a failed run publishes nothing and keeps the draft."""

    def setUp(self) -> None:
        self.host = Host(self)

    def test_a_failed_run_publishes_nothing_and_keeps_the_draft(self) -> None:
        build = self.host.start()
        self.host.write(build["session_id"])
        self.host.end(build["session_id"], failed=True)
        self.assertEqual(self.host.version(), 0, "a failed build publishes nothing")
        self.assertEqual(self.host.newest()["phase"], builds.FAILED)
        self.assertEqual(canvases.draft(self.host.path, self.host.id), TWEAKED)

        # The next request takes the draft up where the failed build left it.
        self.host.queue("try again")
        self.host.tick()
        again = self.host.build()
        self.assertNotEqual(again["id"], build["id"], "a failed build is closed, not reopened")
        self.assertEqual(canvases.draft(self.host.path, self.host.id), TWEAKED)

    def test_an_interrupted_run_publishes_nothing(self) -> None:
        build = self.host.start()
        self.host.write(build["session_id"])
        self.host.end(build["session_id"], interrupted=True)
        self.assertEqual(self.host.version(), 0)
        self.assertEqual(self.host.newest()["phase"], builds.FAILED)


class AStuckBuildTest(unittest.TestCase):
    """A build whose run ended without its end reaching the plugin is ended by the sweep."""

    def setUp(self) -> None:
        self.host = Host(self)
        builds._alive.clear()

    def sweep(self, later_ms: int) -> List[str]:
        return builds.sweep(
            self.host.path,
            self.host.adapter._run_statuses,
            builds.queued_sessions(self.host.path),
            now=builds.now_ms() + later_ms,
        )

    def test_a_build_with_a_live_run_is_left_alone(self) -> None:
        build = self.host.start()  # its run is running
        self.assertEqual(self.sweep(builds.STUCK_MS * 3), [])
        self.assertNotIn(self.host.newest()["phase"], builds.FINISHED)
        self.assertEqual(build["id"], self.host.newest()["id"])

    def test_a_build_whose_run_vanished_carries_on_once_then_fails(self) -> None:
        build = self.host.start()
        session = build["session_id"]
        self.host.write(session)
        # The host restarted: its runs are forgotten and no end ever came.
        self.host.adapter._run_statuses.clear()
        self.assertEqual(self.sweep(builds.STUCK_MS // 2), [], "not before it has been quiet a while")

        # Stuck once: it is picked up again with a turn on its own session, not ended.
        self.assertEqual(self.sweep(builds.STUCK_MS + 1000), [build["id"]])
        self.assertNotIn(self.host.newest()["phase"], builds.FINISHED)
        self.assertEqual(self.host.newest()["activity"], builds.RESUMING)
        self.assertEqual(self.host.queued(session), [builds.CARRY_ON])
        self.assertEqual(self.sweep(builds.STUCK_MS * 3), [], "a build with a turn queued is next")

        # That turn starts, and its run vanishes too: the second time, the build ends.
        self.host.tick(session)
        self.assertEqual(self.host.posted[-1]["body"]["session_id"], session)
        self.host.adapter._run_statuses.clear()
        builds._alive.clear()
        self.assertEqual(self.sweep(builds.STUCK_MS * 3), [build["id"]])
        ended = self.host.newest()
        self.assertEqual(ended["phase"], builds.FAILED)
        self.assertEqual(ended["summary"], builds.STUCK_WHY)
        self.assertEqual(canvases.draft(self.host.path, self.host.id), TWEAKED)

    def test_a_build_stuck_checking_publishes_its_draft(self) -> None:
        build = self.host.start()
        self.host.write(build["session_id"])
        self.host.adapter._run_statuses.clear()
        builds._place(self.host.path, build["id"], builds.CHECKING)
        self.assertEqual(self.sweep(builds.STUCK_MS + 1000), [build["id"]])
        self.assertEqual(self.host.newest()["phase"], builds.PUBLISHED)
        self.assertEqual(self.host.version(), 1)
        self.assertEqual(self.host.record()["flag"], canvas_checks.UNCHECKED)

    def test_a_run_on_the_compressed_session_keeps_the_build_alive(self) -> None:
        build = self.host.start()
        root = build["session_id"]
        self.host.adapter._run_statuses.clear()
        self.host.adapter.run("run_9", f"{root}-next", "running", 5)
        with mock.patch.object(
            builds.sessions, "chat_session", lambda home, sid, roots=None: sid.removesuffix("-next")
        ):
            self.assertEqual(self.sweep(builds.STUCK_MS * 3), [])
        self.assertEqual(self.host.queued(root), [])

    def test_a_working_build_says_when_its_step_began(self) -> None:
        build = self.host.start()
        since = builds.open_map(self.host.path)[self.host.id].get("since")
        self.assertIsInstance(since, int)
        self.assertEqual(build["id"], self.host.newest()["id"])


class NoReminderTest(unittest.TestCase):
    """A build's session is ``canvas-``'s, not a Gots chat's, so it is never asked — while a chat of
    Gots's that holds a list still is (ADR 0194)."""

    def setUp(self) -> None:
        self.host = Host(self)
        for table in (progress._calls, progress._refusals, progress._has_list):
            table.clear()
            self.addCleanup(table.clear)

    def plant(self, session: str) -> None:
        """A chat that already has a list, as Hermes stores one."""
        plant_list(self.host.home, session)

    def test_a_build_session_is_never_asked_even_with_a_list(self) -> None:
        build = self.host.start()
        self.plant(build["session_id"])
        for _ in range(progress.CALLS_PER_CHECKPOINT + 1):
            progress.after_tool(
                session_id=build["session_id"], turn_id="t", tool_name="canvas_write"
            )
            self.assertIsNone(
                progress.before_tool(
                    session_id=build["session_id"], turn_id="t", tool_name="canvas_write"
                ),
                "a build session is asked for no update",
            )

    def test_the_canvas_chat_that_holds_a_list_is_asked(self) -> None:
        self.host.start()
        self.plant(self.host.session)
        for _index in range(progress.CALLS_PER_CHECKPOINT):
            progress.after_tool(session_id=self.host.session, turn_id="t", tool_name="read_file")
        self.assertIsNotNone(
            progress.before_tool(session_id=self.host.session, turn_id="t", tool_name="read_file"),
            "the reminder is not switched off everywhere",
        )


class BuildSessionTest(unittest.TestCase):
    """A build's session is the canvas's to write, and no other session's."""

    def setUp(self) -> None:
        self.host = Host(self)

    def test_a_builds_session_writes_its_own_canvas_and_no_other(self) -> None:
        build = self.host.start()
        self.assertEqual(
            canvases.canvas_of_session(self.host.path, self.host.home, build["session_id"]),
            self.host.id,
        )
        other = canvases.create(
            self.host.path,
            request_profile="default",
            bot_id="bot-1",
            prompt="Another canvas",
            body=BODY,
        )
        # The canvas's own session is still its own, and a session that is neither a canvas's nor a
        # build's resolves to nothing at all.
        self.assertEqual(
            canvases.canvas_of_session(self.host.path, self.host.home, other["session_id"]),
            other["id"],
        )
        self.assertIsNone(canvases.canvas_of_session(self.host.path, self.host.home, "plain"))
        # A build's session is a canvas's session, so the data tools keep the canvas's own rule:
        # a name that is another canvas's is refused, and a call naming none reads this one.
        refused = json.loads(
            canvases.handle_data_read({"canvas": other["id"]}, session_id=build["session_id"])
        )
        self.assertIn("error", refused)
        self.assertIn("reaches only this canvas's data", refused["error"])
        answered = json.loads(canvases.handle_data_read({}, session_id=build["session_id"]))
        self.assertIn("documents", answered)
        # And a session that is no canvas's is still refused the document tools.
        self.assertIn(
            "error", json.loads(canvases.handle_write({"html": DOCUMENT}, session_id="plain"))
        )

    def test_a_builds_edit_starts_from_its_draft(self) -> None:
        build = self.host.start()
        self.host.write(build["session_id"])
        edited = json.loads(
            canvases.handle_edit(
                {"edits": [{"find": "Split the bill", "replace": "Split it"}]},
                session_id=build["session_id"],
            )
        )
        self.assertTrue(edited["edited"])
        self.assertEqual(canvases.draft(self.host.path, self.host.id), TWEAKED.replace(
            "Split the bill", "Split it"
        ))
        self.assertEqual(self.host.version(), 0, "an edit of a draft is no version")

    def test_a_builds_edit_of_a_canvas_with_no_draft_starts_from_the_page(self) -> None:
        canvases.write(self.host.path, self.host.id, DOCUMENT)
        build = self.host.start()
        edited = json.loads(
            canvases.handle_edit(
                {"edits": [{"find": "<h1>Tip</h1>", "replace": "<h1>Split</h1>"}]},
                session_id=build["session_id"],
            )
        )
        self.assertTrue(edited["edited"])
        self.assertEqual(
            canvases.draft(self.host.path, self.host.id), DOCUMENT.replace("<h1>Tip</h1>", "<h1>Split</h1>")
        )
        self.assertEqual(self.host.version(), 1, "the published page is untouched")


class MemoryToolTest(unittest.TestCase):
    """The plan's step 8 check: a build remembers, and the next build's seed carries it.

    The memory file itself was already read by every build's seed (step 7); what the tool adds is
    the one way a build writes it — the requirements and decisions a canvas keeps are the store's
    own file, capped and deleted with the canvas like the rest of the folder.
    """

    def setUp(self) -> None:
        self.host = Host(self)

    def test_a_second_builds_seed_holds_what_the_first_remembered(self) -> None:
        build = self.host.start()
        answered = json.loads(
            canvases.handle_memory(
                {"memory": "Split at the table."}, session_id=build["session_id"]
            )
        )
        self.assertTrue(answered["remembered"])
        self.host.end(build["session_id"], completed=True)

        self.host.queue("add a tip percentage")
        self.host.tick()
        self.assertIsNotNone(self.host.build(), "the next request opened a build")
        self.assertIn("Split at the table.", builds.seed(self.host.path, self.host.id))

    def test_the_memory_file_is_refused_past_its_cap(self) -> None:
        build = self.host.start()
        answered = json.loads(
            canvases.handle_memory(
                {"memory": "x" * (canvases.FILE_BYTES + 1)}, session_id=build["session_id"]
            )
        )
        self.assertIn("error", answered)
        self.assertIn("256 KB", answered["error"], "the refusal names the cap")

    def test_only_a_builds_session_remembers(self) -> None:
        build = self.host.start()
        # The canvas's own session writes versions, not memory, and neither does a plain one.
        for session in (self.host.session, "plain"):
            with self.subTest(session=session):
                answered = json.loads(
                    canvases.handle_memory({"memory": "Split at the table."}, session_id=session)
                )
                self.assertIn("error", answered)
        self.assertIsNone(
            canvases.draft(self.host.path, self.host.id), "the refused calls wrote nothing"
        )
        memory = canvases.folder_of(self.host.home, self.host.id) / canvases.MEMORY
        self.assertFalse(memory.exists(), "no memory file is made by a refused call")


class PlanWaitingTest(unittest.TestCase):
    """The plan's step 9 checks: a build plans first, a waiting plan is revised by a message and
    built on Approve, a draft write before a plan is refused, and Stop publishes nothing.

    The plan tool is the one way a build opens its draft: what will change, the checks it will be
    run against, and whether it waits for the reader's Approve (G6). While one waits the build
    holds open — a message revises it and Approve builds it — and a stop ends it with nothing
    published.
    """

    def setUp(self) -> None:
        self.host = Host(self)

    def file(self, session: str, **plan: Any) -> Dict[str, Any]:
        return self.host.plan(session, **plan)

    def test_a_plan_that_waits_is_revised_by_a_message_and_built_on_approve(self) -> None:
        build = self.host.start()
        filed = self.file(
            build["session_id"], changes="The heading says Split the bill.", checks=[], wait=True
        )
        self.assertTrue(filed["planned"])
        self.assertTrue(filed["wait"])

        # The run's end holds the build open: a plan that waits publishes nothing.
        self.host.end(build["session_id"], completed=True)
        self.assertEqual(self.host.version(), 0, "a waiting plan publishes nothing")
        self.assertEqual(self.host.build()["phase"], builds.WAITING, "the build waits")

        # A message while it waits is posted as the build's next turn, and the plan is revised.
        self.host.adapter.run("run_1", build["session_id"], "completed", 3)
        self.host.queue("and make it blue too")
        self.host.tick()
        self.assertEqual(self.host.posted[-1]["body"]["session_id"], build["session_id"])
        revised = self.file(
            build["session_id"],
            changes="The heading says Split the bill, and the page is blue.",
            checks=[],
            wait=True,
        )
        self.assertTrue(revised["wait"])
        self.host.adapter.run("run_2", build["session_id"], "completed", 4)
        self.host.end(build["session_id"], completed=True)
        self.assertEqual(self.host.version(), 0, "still waiting")

        # Approve clears the wait and queues the approval turn on the build's own session.
        answered = self.host.ask(f"{PREFIX}/canvases/{{canvas_id}}/build/approve")["payload"]
        self.assertFalse(answered["build"]["wait"], "the draft opens on Approve")
        self.host.tick(build["session_id"])
        self.assertEqual(self.host.posted[-1]["body"]["session_id"], build["session_id"])
        self.assertEqual(
            self.host.build()["requests"],
            [PROMPT, "and make it blue too"],
            "the approval turn is not a request the build took",
        )

        # The draft opens, and the run's end publishes one version carrying both requests.
        written = self.host.write(build["session_id"])
        self.assertTrue(written["written"])
        self.host.end(build["session_id"], completed=True)
        self.assertEqual(self.host.version(), 1)
        self.assertEqual(self.host.record()["requests"], [PROMPT, "and make it blue too"])

    def test_a_plan_that_does_not_wait_builds_straight_away(self) -> None:
        build = self.host.start()
        filed = self.file(
            build["session_id"], changes="The heading says Split the bill.", checks=[], wait=False
        )
        self.assertFalse(filed["wait"])
        self.assertIsNone(
            canvases.before_tool(tool_name="canvas_write", session_id=build["session_id"]),
            "a plan that does not wait leaves the draft open",
        )
        written = self.host.write(build["session_id"])
        self.assertTrue(written["written"])
        self.host.end(build["session_id"], completed=True)
        self.assertEqual(self.host.version(), 1)

    def test_a_draft_write_before_a_plan_is_refused(self) -> None:
        build = self.host.start()
        blocked = canvases.before_tool(tool_name="canvas_write", session_id=build["session_id"])
        self.assertIsNotNone(blocked, "nothing reaches the draft before a plan is filed")
        self.assertEqual(blocked["action"], "block")
        self.assertIn("canvas_plan", blocked["message"])
        self.assertIsNotNone(
            canvases.before_tool(tool_name="canvas_edit", session_id=build["session_id"]),
            "an edit is a draft write too",
        )
        self.assertIsNone(canvases.draft(self.host.path, self.host.id))

        # Filing the plan opens the draft, and a plan that waits closes it again until Approve.
        self.file(build["session_id"], changes="A tweak.", checks=[], wait=False)
        self.assertIsNone(
            canvases.before_tool(tool_name="canvas_write", session_id=build["session_id"])
        )
        self.file(build["session_id"], changes="A structural change.", checks=[], wait=True)
        waiting = canvases.before_tool(tool_name="canvas_write", session_id=build["session_id"])
        self.assertIsNotNone(waiting, "a plan that waits holds the draft closed")
        self.assertIn("Approve", waiting["message"])

        # The canvas's own session is not a build's: it writes versions as it always did.
        self.assertIsNone(canvases.before_tool(tool_name="canvas_write", session_id=self.host.session))

    def test_stop_publishes_nothing(self) -> None:
        build = self.host.start()
        self.file(build["session_id"], changes="A structural change.", checks=[], wait=True)
        answered = self.host.ask(f"{PREFIX}/canvases/{{canvas_id}}/build/stop")["payload"]
        self.assertEqual(answered["build"]["phase"], builds.STOPPED)
        self.assertEqual(self.host.version(), 0, "stop publishes nothing")
        self.assertIsNone(self.host.build(), "the build is closed")

        # The run that was waiting ends after the stop, and still publishes nothing.
        self.host.end(build["session_id"], completed=True)
        self.assertEqual(self.host.version(), 0)
        self.assertEqual(self.host.newest()["phase"], builds.STOPPED)

    def test_the_seed_names_the_plan_tool(self) -> None:
        seeded = builds.seed(self.host.path, self.host.id)
        self.assertIn("canvas_plan", seeded, "a build is told to plan before it writes")

    def test_the_seed_tells_a_question_from_a_change(self) -> None:
        """The guide says a question is answered rather than built, and the seed is what a build is
        told before its first turn: told only to plan, a build asked what the page does files a plan
        the reader has to Approve to get an answer they never asked to approve (G2)."""
        seeded = builds.seed(self.host.path, self.host.id)
        self.assertIn("answered in words", seeded, "a question is answered, not planned")
        self.assertIn("file no plan and write nothing", seeded, "and nothing is planned for it")
        self.assertIn("A request to change it is a build", seeded, "while a change is still a build")


CHECK = {"name": "the heading is blue", "script": "return 1"}


def passing_answer(request: Dict[str, Any]) -> Dict[str, Any]:
    """What the harness page answers for a draft that passes every test."""
    return {
        "tests": [{"name": one["name"], "ok": True, "error": None} for one in request["tests"]],
        "console": [],
    }


def failing_answer(request: Dict[str, Any]) -> Dict[str, Any]:
    """What the harness page answers for a draft that breaks every test."""
    return {
        "tests": [
            {"name": one["name"], "ok": False, "error": "still the old heading"}
            for one in request["tests"]
        ],
        "console": ["error: the page said something"],
    }


def plant_no_vision() -> patch:
    """Hermes's model catalogue, answering that a model reads no images."""
    module = ModuleType("agent.models_dev")
    module.get_model_capabilities = lambda provider, model, allow_network=False: SimpleNamespace(
        supports_vision=False
    )
    agent = ModuleType("agent")
    agent.models_dev = module
    return patch.dict(sys.modules, {"agent": agent, "agent.models_dev": module})


class StopMidBuildTest(unittest.TestCase):
    """Stop ends a build that is still working, not only a plan that waits: its run is stopped with
    it, and nothing that run or its check does afterwards publishes or moves it back to work."""

    def setUp(self) -> None:
        self.host = Host(self)

    def building(self) -> Dict[str, Any]:
        found = self.host.start()
        self.host.plan(found["session_id"], changes="Add a widget.", checks=[], wait=False)
        self.host.write(found["session_id"], DOCUMENT)
        return found

    def test_stop_while_building_stops_its_run(self) -> None:
        build = self.building()
        run_id = builds._by_id(self.host.path, build["id"])["run_id"]
        self.assertTrue(run_id, "the dispatcher noted the build's run")

        answered = self.host.ask(f"{PREFIX}/canvases/{{canvas_id}}/build/stop")["payload"]
        self.assertEqual(answered["build"]["phase"], builds.STOPPED)
        self.assertEqual(self.host.posted[-1]["path"], f"/v1/runs/{run_id}/stop")

        # The stopped run ends unfinished: the build stays stopped rather than failed, and the
        # page it was writing is never published.
        self.host.end(build["session_id"], completed=False, interrupted=True)
        self.assertEqual(self.host.newest()["phase"], builds.STOPPED)
        self.assertEqual(self.host.version(), 0)

    def test_nothing_after_a_stop_moves_the_build_or_publishes(self) -> None:
        build = self.building()
        self.host.ask(f"{PREFIX}/canvases/{{canvas_id}}/build/stop")

        # A check that was running comes back and would publish; a late turn would mark it working.
        self.assertIsNone(builds.publish(self.host.path, self.home(), build["id"], SUMMARY))
        builds.note_run(self.host.path, build["id"], "run_9")
        builds.fail(self.host.path, build["id"])
        self.assertEqual(self.host.newest()["phase"], builds.STOPPED)
        self.assertEqual(self.host.version(), 0)
        self.assertIsNone(self.host.build(), "the canvas has no build open")

    def stop(self) -> None:
        self.host.ask(f"{PREFIX}/canvases/{{canvas_id}}/build/stop")

    def test_a_stop_while_the_check_runs_starts_no_further_run(self) -> None:
        planted = plant_runner(passing_answer)
        with planted:
            build = self.building()
            session = build["session_id"]
            self.host.adapter.run("run_1", session, "completed", 3)
            checking = canvas_checks.check

            def stopped(*args: Any, **kwargs: Any) -> Any:
                self.stop()
                return checking(*args, **kwargs)

            with patch.object(canvas_checks, "check", stopped):
                self.host.end(session, completed=True)
        self.assertEqual(self.host.newest()["phase"], builds.STOPPED)
        self.assertEqual(self.host.queued(session), [], "no report is queued")

    def test_a_turn_queued_as_the_stop_lands_is_never_posted(self) -> None:
        build = self.building()
        session = build["session_id"]
        self.host.adapter.run("run_1", session, "completed", 3)
        body = {"input": [{"role": "user", "content": "a report"}]}
        outbox.add(self.host.path, session, None, "a report", [], body)
        self.stop()
        posted = len(self.host.posted)
        self.host.tick(session)
        self.assertEqual(len(self.host.posted), posted)
        self.assertEqual(self.host.queued(session), [])

    def test_a_run_that_starts_under_a_stop_is_stopped(self) -> None:
        posting = outbox.post

        async def raced(adapter: Any, profile: Any, path: str, *args: Any, **kwargs: Any) -> Any:
            if path == "/v1/runs":
                builds.stop(self.host.path, self.host.id)
            return await posting(adapter, profile, path, *args, **kwargs)

        with patch.object(outbox, "post", raced):
            self.host.tick()
        self.assertEqual(self.host.newest()["phase"], builds.STOPPED)
        self.assertEqual(
            [one["path"] for one in self.host.posted], ["/v1/runs", "/v1/runs/run_1/stop"]
        )

    def test_a_stop_that_lands_inside_a_publish_wins(self) -> None:
        for name in ("_draft_bundle", "_place"):
            with self.subTest(after=name):
                self.host = Host(self)
                build = self.building()
                real = getattr(builds, name)

                def raced(*args: Any, **kwargs: Any) -> Any:
                    answer = real(*args, **kwargs)
                    builds.stop(self.host.path, self.host.id)
                    return answer

                with patch.object(builds, name, raced):
                    found = builds.publish(self.host.path, self.home(), build["id"], SUMMARY)
                self.assertIsNone(found)
                self.assertEqual(self.host.newest()["phase"], builds.STOPPED)
                self.assertEqual(self.host.version(), 0, "no version is written")
                self.assertTrue(canvases.draft(self.host.path, self.host.id), "the draft is kept")

    def test_a_stop_that_lands_inside_a_failure_wins(self) -> None:
        build = self.building()
        real = builds._by_id

        def raced(path: Path, build_id: str) -> Any:
            found = real(path, build_id)
            with patch.object(builds, "_by_id", real):
                builds.stop(path, self.host.id)
            return found

        with patch.object(builds, "_by_id", raced):
            builds.fail(self.host.path, build["id"])
        self.assertEqual(self.host.newest()["phase"], builds.STOPPED)

    def test_a_stop_after_the_publish_is_refused(self) -> None:
        build = self.building()
        opened = builds.of_canvas(self.host.path, self.host.id)
        builds.publish(self.host.path, self.home(), build["id"], SUMMARY)
        with patch.object(builds, "of_canvas", return_value=opened):
            with self.assertRaises(canvases.CanvasError):
                builds.stop(self.host.path, self.host.id)
        self.assertEqual(self.host.newest()["phase"], builds.PUBLISHED)
        self.assertEqual(self.host.version(), 1)

    def home(self) -> Any:
        return self.host.home


class CheckedBeforePublishTest(unittest.TestCase):
    """The plan's step 10 checks: a build is checked on its rendered page before it publishes.

    The browser's own side is the one thing a test host cannot run, so the runner is planted: what
    is proved is the loop — a draft changed since its last check is checked, its report is the
    build's next turn, and the version publishes with what the checks said of it (passing, failing,
    or unchecked where no browser could draw the page).
    """

    def setUp(self) -> None:
        self.host = Host(self)

    def build(self, checks: Optional[List[Dict[str, str]]] = None, document: str = DOCUMENT) -> Dict[str, Any]:
        """A build with a plan filed and the page written, before its first run ends."""
        found = self.host.start()
        self.host.plan(
            found["session_id"],
            changes="The heading says Split the bill.",
            checks=checks or [],
            wait=False,
        )
        self.host.write(found["session_id"], document)
        return found

    def test_a_small_tweak_builds_checks_and_publishes_one_version(self) -> None:
        planted = plant_runner(passing_answer)
        self.addCleanup(planted.stop)
        with planted:
            build = self.build(checks=[{"name": "the heading is split", "script": "return 1"}])
            session = build["session_id"]
            self.host.adapter.run("run_1", session, "completed", 3)
            self.host.end(session, completed=True)

            # The draft changed, so the check ran before anything was published: one report turn
            # is queued on the build's own session, and the version waits on the turn it starts.
            self.assertEqual(self.host.version(), 0, "a checked build publishes nothing yet")
            self.assertEqual(self.host.newest()["rounds"], 1)
            self.assertEqual(len(self.host.queued(session)), 1)
            self.assertIn("the heading is split", self.host.queued(session)[0])

            # The report is the words and the four screenshots, inline as image parts.
            self.host.tick(session)
            run = self.host.posted[-1]["body"]
            self.assertEqual(run["session_id"], session)
            parts = run["input"][0]["content"]
            self.assertEqual(
                [one["type"] for one in parts],
                ["text", "image_url", "image_url", "image_url", "image_url"],
                "the four drawings ride the report as inline images",
            )
            self.assertTrue(
                all(one["image_url"]["url"].startswith("data:image/png;base64,") for one in parts[1:])
            )
            # The words open on the line the app knows a report by, and name every screenshot's
            # path even with the images inline, since the app's card draws them from the paths.
            words = parts[0]["text"]
            self.assertTrue(words.startswith(builds.REPORT_OPENING))
            for width, mode in ((390, "light"), (390, "dark"), (768, "light"), (768, "dark")):
                self.assertIn(f"{width}-{mode}.png", words)

            # The turn that ends on the same draft changes nothing, so the loop ends and the one
            # version publishes with what the check said of it.
            self.host.adapter.run("run_2", session, "completed", 4)
            self.host.end(session, completed=True)
            self.assertEqual(self.host.version(), 1, "one build, one version")
            self.assertEqual(self.host.record()["flag"], canvas_checks.PASSING)
            self.assertEqual(self.host.record()["requests"], [PROMPT])
            self.assertEqual(self.host.record()["summary"], SUMMARY)

    def change(self, answer: Any, **plan: Any) -> str:
        """A change to a page already published, its first run ended under a check that answers so."""
        first = self.build()
        self.host.end(first["session_id"], completed=True)
        self.assertEqual(self.host.version(), 1)
        planted = plant_runner(answer)
        self.addCleanup(planted.stop)
        planted.start()
        self.host.queue("make the heading blue")
        # A tick opens the change's build on a session of its own.
        self.host.adapter.run("run_1", first["session_id"], "completed", 2)
        self.host.tick()
        session = self.host.build()["session_id"]
        filed = {"changes": "A blue heading.", "checks": [CHECK], "wait": False, **plan}
        self.host.plan(session, **filed)
        self.host.write(session, TWEAKED)
        self.host.adapter.run("run_2", session, "completed", 3)
        return session

    def test_a_clean_check_of_a_change_publishes_with_no_report_turn(self) -> None:
        session = self.change(passing_answer)
        self.host.end(session, completed=True)
        self.assertEqual(self.host.version(), 2, "a clean check publishes the change")
        self.assertEqual(self.host.queued(session), [], "no report turn is queued")
        self.assertEqual(self.host.record()["flag"], canvas_checks.PASSING)
        self.assertEqual(self.host.record()["summary"], SUMMARY, "the run's own reply is kept")
        self.assertEqual(self.host.newest()["rounds"], 1)
        shots = attachments.folder(self.host.home, session) / "check-1"
        self.assertFalse(shots.exists(), "no report names the screenshots, so none are left")

    def test_a_check_with_anything_to_read_keeps_its_report_turn(self) -> None:
        def noisy(request: Dict[str, Any]) -> Dict[str, Any]:
            return {**passing_answer(request), "console": ["warn: a slow chart"]}

        def silent(request: Dict[str, Any]) -> Dict[str, Any]:
            return {"tests": [], "console": []}

        for name, answer, plan in (
            ("a failing test", failing_answer, {}),
            ("a console line", noisy, {}),
            ("a page that answered no test", silent, {}),
            ("a plan with no tests", passing_answer, {"checks": []}),
        ):
            with self.subTest(name):
                self.setUp()
                session = self.change(answer, **plan)
                self.host.end(session, completed=True)
                self.assertEqual(self.host.version(), 1, "nothing is published yet")
                self.assertEqual(len(self.host.queued(session)), 1, "the report is the next turn")

    def test_a_widget_change_keeps_its_report_turn(self) -> None:
        session = self.change(passing_answer)
        canvases.handle_widget_write({"html": DOCUMENT}, session_id=session)
        self.assertNotEqual(canvases.widget_draft_state(self.host.path, self.host.id).state, "none")
        self.host.end(session, completed=True)
        self.assertEqual(self.host.version(), 1)
        self.assertEqual(len(self.host.queued(session)), 1)

    def test_a_request_sent_during_a_clean_check_is_the_builds_next_turn(self) -> None:
        session = self.change(passing_answer)
        checking = canvas_checks.check

        def asked(*args: Any, **kwargs: Any) -> Any:
            self.host.queue("and bigger")
            return checking(*args, **kwargs)

        with patch.object(canvas_checks, "check", asked):
            self.host.end(session, completed=True)
        self.assertEqual(self.host.version(), 1, "the build waits for the request it was sent")
        self.host.tick()
        self.assertEqual(self.host.posted[-1]["body"]["session_id"], session)
        # Its turn ends on the draft the check already passed, so that draft publishes once.
        self.host.adapter.run("run_3", session, "completed", 4)
        self.host.end(session, completed=True)
        self.assertEqual(self.host.version(), 2)
        self.assertEqual(self.host.record()["requests"], ["make the heading blue", "and bigger"])

    def test_a_build_whose_checks_keep_failing_publishes_flagged_failing(self) -> None:
        planted = plant_runner(failing_answer)
        self.addCleanup(planted.stop)
        fixed = [
            DOCUMENT,
            TWEAKED,
            DOCUMENT.replace("<h1>Tip</h1>", "<h1>Split it</h1>"),
            DOCUMENT.replace("<h1>Tip</h1>", "<h1>Split the bill</h1>"),
        ]
        with planted:
            build = self.build(
                checks=[{"name": "the heading is split", "script": "throw new Error('old heading')"}],
                document=fixed[0],
            )
            session = build["session_id"]
            # Every round: each report posts, the agent tries again, and the check still fails.
            for number in range(1, builds.ROUNDS + 1):
                self.host.adapter.run(f"run_{number}", session, "completed", 10 + number)
                self.host.end(session, completed=True)
                self.assertEqual(self.host.version(), 0, "still failing, so still nothing published")
                self.assertEqual(self.host.newest()["rounds"], number)
                self.assertEqual(len(self.host.queued(session)), 1, "one report turn per round")
                self.assertIn("failed", self.host.queued(session)[0])
                self.host.tick(session)
                self.assertEqual(self.host.posted[-1]["body"]["session_id"], session)
                self.host.write(session, fixed[number])
            # The round cap reached with the draft still changing: the build publishes what it
            # has, flagged failing — a build never stalls on its checks.
            self.host.adapter.run("run_last", session, "completed", 20)
            self.host.end(session, completed=True)
            self.assertEqual(self.host.version(), 1)
            self.assertEqual(self.host.record()["flag"], canvas_checks.FAILING)
            self.assertEqual(self.host.newest()["rounds"], builds.ROUNDS)

    def test_a_build_on_a_host_with_no_browser_publishes_unchecked(self) -> None:
        with take_chromium_away():
            build = self.build(checks=[{"name": "the heading is split", "script": "return 1"}])
            session = build["session_id"]
            self.host.adapter.run("run_1", session, "completed", 3)
            self.host.end(session, completed=True)
            # No browser drew the page, so there is no report to post and no second round: the
            # build publishes the draft marked unchecked.
            self.assertEqual(self.host.version(), 1)
            self.assertEqual(self.host.record()["flag"], canvas_checks.UNCHECKED)
            self.assertEqual(self.host.queued(session), [])
            self.assertEqual(self.host.newest()["rounds"], 1)
            self.assertEqual(len(self.host.posted), 1, "no report turn was posted")

    def test_a_model_that_takes_no_images_is_given_the_screenshots_as_paths(self) -> None:
        chats.set_choice(self.host.path, self.host.canvas["chat_id"], {"provider": "p", "model": "m"})
        planted = plant_runner(passing_answer)
        self.addCleanup(planted.stop)
        with planted, plant_no_vision():
            build = self.build(checks=[{"name": "the heading is split", "script": "return 1"}])
            session = build["session_id"]
            self.host.adapter.run("run_1", session, "completed", 3)
            self.host.end(session, completed=True)
            self.host.tick(session)
            run = self.host.posted[-1]["body"]
            content = run["input"][0]["content"]
            self.assertIsInstance(content, str, "a model that reads no images is given paths")
            self.assertEqual(
                (run["provider"], run["model"]), ("p", "m"), "the report runs on the canvas's pin"
            )
            for width, mode in ((390, "light"), (390, "dark"), (768, "light"), (768, "dark")):
                self.assertIn(f"{width}-{mode}.png", content)


class WhereABuildIsTest(unittest.TestCase):
    """The plan's step 13 check, on the host's side: a build says what it is doing now.

    The lane draws builds rather than the transcript, so the record has to carry the phase it is in
    and a line saying what is happening, and a canvas's read has to hand back the builds it has
    finished — each with the request, the summary, the check flag and the version it published.
    """

    def setUp(self) -> None:
        self.host = Host(self)

    def test_a_build_moves_from_planning_to_waiting_to_building(self) -> None:
        build = self.host.start()
        self.assertEqual(build["phase"], builds.PLANNING)
        self.assertEqual(build["activity"], builds.ACTIVITY[builds.PLANNING])

        self.host.plan(
            build["session_id"],
            changes="The heading says Split the bill.",
            checks=[],
            wait=True,
        )
        waiting = self.host.build()
        self.assertEqual(waiting["phase"], builds.WAITING)
        self.assertEqual(waiting["activity"], builds.ACTIVITY[builds.WAITING])

        self.host.ask(f"{PREFIX}/canvases/{{canvas_id}}/build/approve")
        building = self.host.build()
        self.assertEqual(building["phase"], builds.BUILDING)
        self.assertEqual(building["activity"], builds.ACTIVITY[builds.BUILDING])

    def test_a_clear_plan_builds_straight_away(self) -> None:
        build = self.host.start()
        self.host.plan(
            build["session_id"], changes="The heading says Split the bill.", checks=[], wait=False
        )
        self.assertEqual(self.host.build()["phase"], builds.BUILDING)

    def test_a_build_says_checking_and_publishing_as_it_does_them(self) -> None:
        planted = plant_runner(passing_answer)
        self.addCleanup(planted.stop)
        seen: List[str] = []
        writing = canvases.write
        with planted:

            def watched(*args: Any, **kwargs: Any) -> Any:
                found = builds.of_canvas(self.host.path, self.host.id) or {}
                seen.append(str(found.get("phase")))
                return writing(*args, **kwargs)

            build = self.host.start()
            session = build["session_id"]
            self.host.plan(
                session,
                changes="The heading says Split the bill.",
                checks=[{"name": "the heading is split", "script": "return 1"}],
                wait=False,
            )
            self.host.write(session, TWEAKED)
            self.host.adapter.run("run_1", session, "completed", 3)
            with patch.object(canvases, "write", watched):
                self.host.end(session, completed=True)
            self.assertEqual(
                self.host.newest()["phase"], builds.CHECKING, "the build is checking, not published"
            )
            self.assertEqual(self.host.newest()["activity"], builds.ACTIVITY[builds.CHECKING])

            # The turn that changes nothing ends the loop: the version is written while the build
            # says it is publishing, and the record then says it published.
            self.host.tick(session)
            self.host.adapter.run("run_2", session, "completed", 4)
            with patch.object(canvases, "write", watched):
                self.host.end(session, completed=True)
        self.assertEqual(seen, [builds.PUBLISHING], "the record says publishing as it publishes")
        published = self.host.newest()
        self.assertEqual(published["phase"], builds.PUBLISHED)
        self.assertEqual(published["version"], 1)

    def test_a_run_starting_where_the_build_moved_announces_the_canvas(self) -> None:
        # The check's report turn starts with the build still checking, so the run's own start is
        # what moves it to building. A device drawing the lane hears that from the canvas change;
        # without it the lane pulses Checking until the next event or the safety poll.
        planted = plant_runner(passing_answer)
        self.addCleanup(planted.stop)
        with planted:
            build = self.host.start()
            session = build["session_id"]
            self.host.plan(
                session,
                changes="The heading says Split the bill.",
                checks=[{"name": "the heading is split", "script": "return 1"}],
                wait=False,
            )
            self.host.write(session, TWEAKED)
            self.host.adapter.run("run_1", session, "completed", 3)
            self.host.end(session, completed=True)
            self.assertEqual(self.host.newest()["phase"], builds.CHECKING)

            with patch.object(events, "note") as noted:
                self.host.tick(session)  # the report turn starts: note_run places BUILDING

        self.assertEqual(self.host.newest()["phase"], builds.BUILDING)
        canvas_notes = [
            call for call in noted.call_args_list if call.args and call.args[0] == "canvas"
        ]
        self.assertEqual(len(canvas_notes), 1, "the phase change is announced once")
        self.assertEqual(
            canvas_notes[0].args[1],
            self.host.session,
            "on the canvas chat every screen polls",
        )
        self.assertTrue(canvas_notes[0].args[3], "forced past the throttle, as a state change is")

    def test_the_list_carries_the_build_a_canvas_is_working_in(self) -> None:
        # A phone's edit screen draws the record and never the document, so the list read is the one
        # that has to carry where the build is — otherwise its lane has nothing to say while it works.
        build = self.host.start()
        answer = self.host.ask(f"{PREFIX}/canvases", "GET")["payload"]
        row = next(one for one in answer["canvases"] if one["id"] == self.host.id)
        self.assertTrue(row["builds"])
        self.assertEqual(row["build"]["phase"], builds.PLANNING)
        self.assertEqual(row["build"]["activity"], builds.ACTIVITY[builds.PLANNING])
        self.assertEqual(row["build"]["session"], build["session_id"])

    def test_the_builds_read_answers_every_build_newest_first(self) -> None:
        build = self.host.start()
        session = build["session_id"]
        self.host.plan(session, changes="The heading says Split the bill.", checks=[], wait=False)
        self.host.write(session, TWEAKED)
        self.host.adapter.run("run_1", session, "completed", 3)
        self.host.end(session, completed=True)

        answer = self.host.ask(f"{PREFIX}/canvases/{{canvas_id}}/builds", "GET")["payload"]
        self.assertEqual(answer["object"], "gots.canvas.builds")
        self.assertEqual(len(answer["builds"]), 1)
        one = answer["builds"][0]
        self.assertEqual(one["session"], session)
        self.assertEqual(one["phase"], builds.PUBLISHED)
        self.assertEqual(one["requests"], [PROMPT])
        self.assertEqual(one["summary"], SUMMARY)
        self.assertEqual(one["version"], 1)
        self.assertEqual(one["flag"], canvas_checks.UNCHECKED)
        self.assertIsNone(one["activity"], "a finished build has nothing going on")

    def test_a_build_records_a_step_per_phase_it_visits(self) -> None:
        planted = plant_runner(passing_answer)
        self.addCleanup(planted.stop)
        with planted:
            build = self.host.start()
            session = build["session_id"]
            self.host.plan(
                session,
                changes="The heading says Split the bill.",
                checks=[{"name": "the heading is split", "script": "return 1"}],
                wait=False,
            )
            self.host.write(session, TWEAKED)
            self.host.adapter.run("run_1", session, "completed", 3)
            self.host.end(session, completed=True)

            self.host.tick(session)
            self.host.adapter.run("run_2", session, "completed", 4)
            self.host.write(session, DOCUMENT.replace("<h1>Tip</h1>", "<h1>Split it</h1>"))

        with take_chromium_away():
            self.host.adapter.run("run_3", session, "completed", 5)
            self.host.end(session, completed=True)

        answer = self.host.ask(f"{PREFIX}/canvases/{{canvas_id}}/builds", "GET")["payload"]
        published = next(one for one in answer["builds"] if one["id"] == build["id"])
        steps = published.get("steps") or []
        self.assertEqual(
            [one["phase"] for one in steps],
            ["planning", "building", "checking", "building", "checking", "publishing"],
        )
        for before, after in zip(steps, steps[1:]):
            self.assertEqual(before["end"], after["start"], "a step ends where the next begins")
        self.assertIn("end", steps[-1], "a finished build has no open step")
        self.assertEqual([one["phase"] for one in steps if "flag" in one], ["checking", "checking"])
        self.assertEqual(steps[2]["flag"], canvas_checks.PASSING, "the round that passed said so")
        self.assertEqual(steps[-2]["flag"], published["flag"])
        self.assertEqual(steps[-2]["flag"], canvas_checks.UNCHECKED)

        conn = connect(self.host.path)
        try:
            conn.execute(
                "INSERT INTO canvas_builds (id, canvas_id, session_id, phase, requests, summary,"
                " run_id, at, created_at) VALUES ('old', ?, 'canvas-old', 'published', ?, NULL,"
                " NULL, 1, 1)",
                (self.host.id, json.dumps(["an older request"])),
            )
        finally:
            conn.close()
        rows = self.host.ask(f"{PREFIX}/canvases/{{canvas_id}}/builds", "GET")["payload"]["builds"]
        older = next(one for one in rows if one["id"] == "old")
        self.assertNotIn("steps", older)

    def test_a_checks_flag_lands_on_the_visit_the_check_opened(self) -> None:
        # A turn can start between the check placing its checking visit and stamping the round's
        # flag: the check's report is queued while the check still runs, and the run that starts
        # under it is what moves the build on, closing the visit the flag belongs to. The flag is
        # that visit's (I5), so it is written on the visit the round opened rather than on whatever
        # is open when the write lands — which here is nothing, and would say the two disagree.
        planted = plant_runner(passing_answer)
        self.addCleanup(planted.stop)
        with planted:
            build = self.host.start()
            session = build["session_id"]
            self.host.plan(
                session,
                changes="The heading says Split the bill.",
                checks=[{"name": "the heading is split", "script": "return 1"}],
                wait=False,
            )
            self.host.write(session, TWEAKED)
            self.host.adapter.run("run_1", session, "completed", 3)

            checking = canvas_checks.check

            def raced(*args: Any, **kwargs: Any) -> Any:
                # note_run is the dispatcher's own call at a turn's start, and the build has filed
                # its plan, so the check's report turn moves it to building mid-check.
                builds.note_run(self.host.path, build["id"], "run_2")
                return checking(*args, **kwargs)

            with patch.object(canvas_checks, "check", raced):
                self.host.end(session, completed=True)

        published = builds.listing(self.host.path, self.host.id)[0]
        stepped = [one for one in published["steps"] if one["phase"] == "checking"]
        self.assertEqual(len(stepped), 1, "the round opened one checking visit")
        self.assertEqual(
            stepped[0].get("flag"),
            canvas_checks.PASSING,
            "the round's flag is written on the checking visit it opened, closed or not",
        )
        self.assertEqual(published["flag"], canvas_checks.PASSING)
        self.assertEqual(
            stepped[0]["flag"], published["flag"], "the visit's flag is the version's (I5)"
        )


class ClosedAppTest(unittest.TestCase):
    """The plan's step 12 check: a waiting build pushes as a plan, and a published build pushes once.

    The app is closed, so the news has to reach it: a build that waits on its plan reports the
    canvas chat as waiting with kind ``plan`` — the read every screen polls, and the existing plan
    push — and a published build sends one run-finished push carrying the summary's first line.
    Both are about the canvas chat's session, so its mute and the bot's silence them, and a tap
    opens the canvas through the chat the notice names.
    """

    def setUp(self) -> None:
        self.host = Host(self)
        subscribed(self.host.path, '["code_input", "chat_run_done"]')
        self.sent: List[Dict[str, Any]] = []
        self.arrived = threading.Event()

        def deliver(path: Any, kind: str, category: str, session_id: str, notice: Any) -> None:
            self.sent.append(
                {"kind": kind, "category": category, "session": session_id, "notice": notice}
            )
            self.arrived.set()

        delivering = mock.patch.object(push, "_deliver", deliver)
        delivering.start()
        self.addCleanup(delivering.stop)

    def pushes(self) -> List[Dict[str, Any]]:
        """The pushes that reached a transport since the last read, as they land."""
        self.arrived.wait(1)
        found, self.sent[:] = list(self.sent), []
        self.arrived.clear()
        return found

    def test_a_waiting_build_pushes_as_a_plan_and_a_published_build_pushes_once(self) -> None:
        build = self.host.start()
        session = build["session_id"]
        self.host.plan(session, changes="The heading says Split the bill.", checks=[], wait=True)

        # The run ends with the plan waiting: the build holds open, and the canvas chat hears it
        # once — as a plan waiting, the same news a project session's plan sends.
        self.host.adapter.run("run_1", session, "completed", 2)
        self.host.end(session, completed=True)
        pushes = self.pushes()
        self.assertEqual([one["kind"] for one in pushes], ["plan"])
        self.assertEqual(pushes[0]["session"], self.host.session, "the canvas chat's news")
        self.assertEqual(pushes[0]["notice"].conversation.get("chat"), self.host.canvas["chat_id"])
        # And the read every screen polls says the same, in the words the app already draws.
        self.assertEqual(builds.waiting(self.host.path), {self.host.session: {"kind": "plan"}})
        self.assertEqual(self.host.live()["waiting"][self.host.session], {"kind": "plan"})

        # A message revises the plan and it waits still: one wait, one push.
        self.host.queue("and make it blue too")
        self.host.tick()
        self.host.plan(
            session,
            changes="The heading says Split the bill, and the page is blue.",
            checks=[],
            wait=True,
        )
        self.host.adapter.run("run_2", session, "completed", 3)
        self.host.end(session, completed=True)
        self.assertEqual(self.pushes(), [], "a revised plan is the same wait")

        # Approve builds it: the draft is written, the run ends, and the build publishes once.
        self.host.ask(f"{PREFIX}/canvases/{{canvas_id}}/build/approve")
        self.host.tick(session)
        self.host.write(session)
        self.host.adapter.run("run_3", session, "completed", 4)
        self.host.end(session, completed=True)
        self.assertEqual(self.host.version(), 1)
        pushes = self.pushes()
        self.assertEqual([one["kind"] for one in pushes], ["run_done"], "one push for one build")
        self.assertEqual(pushes[0]["session"], self.host.session)
        self.assertEqual(pushes[0]["notice"].get("body"), SUMMARY, "the summary's first line")

        # Both are the canvas chat's news, so its mute silences them.
        record = chats.read(self.host.path)[self.host.canvas["chat_id"]]["value"]
        chats.merge(
            self.host.path,
            {
                self.host.canvas["chat_id"]: {
                    "at": record["updatedAt"] + 1,
                    "value": {**record, "muted": True},
                }
            },
        )
        for kind in ("plan", "run_done"):
            self.assertTrue(
                push.muted(self.host.path, kind, self.host.session), f"{kind} obeys the chat's mute"
            )


class OneSessionPathTest(unittest.TestCase):
    """An app that predates the feature keeps the path it had: the canvas's own session."""

    def setUp(self) -> None:
        self.host = Host(self, builds_on=False)

    def test_a_canvas_made_before_builds_writes_versions_on_its_own_session(self) -> None:
        self.assertFalse(canvases.record(self.host.path, self.host.id)["builds"])
        self.host.tick()
        self.assertIsNone(self.host.build(), "no build is opened")
        self.assertEqual(self.host.posted[-1]["body"]["session_id"], self.host.session)
        self.assertNotIn("instructions", self.host.posted[-1]["body"])
        # And its writes are versions, as they always were.
        written = self.host.write(self.host.session)
        self.assertNotIn("draft", written)
        self.assertEqual(self.host.version(), 1)
        builds.ended(session_id=self.host.session, completed=True)
        self.assertEqual(self.host.version(), 1, "a canvas's own session publishes nothing at its end")


if __name__ == "__main__":
    unittest.main()


class ReportOpeningTest(unittest.TestCase):
    """The app draws a check's report as its own card by the line it opens on, so the two agree."""

    def test_the_app_knows_the_report_by_the_plugins_own_opening(self) -> None:
        root = Path(__file__).resolve().parents[2]
        # Today's app and the new one (`app-next`) each keep a copy; both must read the plugin's words.
        for app in ("app", "app-next"):
            source = (root / app / "src" / "lib" / "check-report.ts").read_text(encoding="utf-8")
            self.assertEqual(js_constant(source, "CHECK_OPENING"), builds.REPORT_OPENING, app)
            # Every heading the app reads a section by: a renamed one would drop its section silently.
            for app_name, ours in (
                ("CHECK_TESTS", builds.REPORT_TESTS),
                ("CHECK_NO_TESTS", builds.REPORT_NO_TESTS),
                ("CHECK_CONSOLE", builds.REPORT_CONSOLE),
                ("CHECK_SHOTS", builds.REPORT_SHOTS),
                ("CHECK_CLOSING", builds.REPORT_CLOSING),
            ):
                self.assertEqual(js_constant(source, app_name), ours, f"{app} {app_name}")
        mock = (Path(__file__).resolve().parents[2] / "app" / "scripts" / "mock-canvas.mjs").read_text(
            encoding="utf-8"
        )
        self.assertEqual(js_constant(mock, "CHECK_OPENING"), builds.REPORT_OPENING)
