"""The queue the plugin holds for a session's next turn.

Run: python3 -m unittest plugin.tests.test_outbox -v
"""

from __future__ import annotations

import asyncio
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

from plugin import outbox, store


def body(text: str) -> dict:
    return {"model": "m", "input": [{"role": "user", "content": text}], "session_id": "s1"}


def parts(*texts: str) -> dict:
    """A message the app sends with files: its words, then a marker line per file."""
    return {
        "model": "m",
        "input": [{"role": "user", "content": [{"type": "text", "text": text} for text in texts]}],
        "session_id": "s1",
    }


class Adapter:
    def __init__(self) -> None:
        self._run_statuses: dict = {}

    def run(self, run_id: str, status: str, at: float, **extra) -> None:
        self._run_statuses[run_id] = {
            "run_id": run_id,
            "session_id": "s1",
            "status": status,
            "created_at": at,
            "updated_at": at,
            **extra,
        }


class OutboxTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = tempfile.TemporaryDirectory()
        self.path = Path(self.dir.name) / "gots.db"
        self.adapter = Adapter()
        self.posted: list = []

        self.authorizations: list = []

        async def post(adapter, profile, path, request, authorization=None, idempotency_key=None):
            self.posted.append((path, request, idempotency_key))
            self.authorizations.append(authorization)
            return {"run_id": f"run_{len(self.posted)}"}

        patch = mock.patch.object(outbox, "post", post)
        patch.start()
        self.addCleanup(patch.stop)
        ids = mock.patch.object(outbox, "session_ids", mock.AsyncMock(return_value={"s1"}))
        ids.start()
        self.addCleanup(ids.stop)

    def tearDown(self) -> None:
        self.dir.cleanup()

    def tick(self) -> None:
        asyncio.run(outbox.tick(self.adapter, "s1", None, self.path))

    def test_waits_for_the_run_then_sends_in_order(self) -> None:
        first = outbox.add(self.path, "s1", None, "one", [], body("one"))
        outbox.add(self.path, "s1", None, "two", [], body("two"))
        self.adapter.run("r0", "running", 1)
        self.tick()
        self.assertEqual(self.posted, [])

        self.adapter.run("r0", "completed", 1)
        self.tick()
        self.assertEqual(self.posted[0][0], "/v1/runs")
        self.assertEqual(self.posted[0][2], first["id"])
        found = outbox.read(self.path, "s1")
        self.assertEqual([item["text"] for item in found["items"]], ["two"])
        self.assertEqual(found["sent"][0]["run_id"], "run_1")

        self.adapter.run("run_1", "running", 2)
        self.tick()
        self.assertEqual(len(self.posted), 1)

    def test_a_stopped_run_pauses_until_sent(self) -> None:
        item = outbox.add(self.path, "s1", None, "one", [], body("one"))
        self.adapter.run("r0", "cancelled", 1)
        self.tick()
        self.assertEqual(self.posted, [])
        self.assertTrue(outbox.promote(self.path, "s1", item["id"]))
        self.tick()
        self.assertEqual(len(self.posted), 1)

    def test_an_unread_steer_goes_first(self) -> None:
        outbox.add(self.path, "s1", None, "later", [], body("later"))
        self.adapter.run("r0", "completed", 1, pending_steer="also this")
        self.tick()
        sent = self.posted[0][1]
        self.assertEqual(sent["input"], [{"role": "user", "content": "also this"}])
        self.assertEqual(sent["model"], "m")
        # Once only, even though the finished run still reports it.
        self.adapter.run("run_1", "completed", 2)
        self.tick()
        self.assertEqual(self.posted[1][1]["input"][0]["content"], "later")
        self.tick()
        self.assertEqual(len(self.posted), 2)

    def test_a_refused_start_stops_the_queue(self) -> None:
        outbox.add(self.path, "s1", None, "one", [], body("one"))

        async def refuse(*args, **kwargs):
            raise outbox.StartError("bad model", True)

        with mock.patch.object(outbox, "post", refuse):
            self.tick()
        found = outbox.read(self.path, "s1")
        self.assertEqual(found["items"][0]["error"], "bad model")
        self.tick()
        self.assertEqual(self.posted, [])

    def test_take_and_put_back(self) -> None:
        item = outbox.add(self.path, "s1", None, "one", [], body("one"))
        row = outbox.take(self.path, "s1", item["id"])
        self.assertEqual(outbox.read(self.path, "s1")["items"], [])
        outbox.put_back(self.path, row)
        self.assertEqual(outbox.read(self.path, "s1")["items"][0]["id"], item["id"])

    def test_an_item_queued_with_no_app_key_posts_with_the_homes_key(self) -> None:
        # A non-default profile the app never posted from has no remembered key, and the adapter's
        # own key is the launch profile's: the home's .env is the one key that is this bot's.
        home = Path(self.dir.name) / "work"
        path = store.db_path(home)
        path.parent.mkdir(parents=True)
        (home / ".env").write_text("API_SERVER_KEY=homekey\n", encoding="utf-8")
        outbox.add(path, "s1", "work", "one", [], body("one"))
        with mock.patch.dict(outbox._keys, {}, clear=True):
            asyncio.run(outbox.tick(self.adapter, "s1", "work", path))
        self.assertEqual(len(self.posted), 1)
        self.assertEqual(self.authorizations, ["Bearer homekey"])

    def test_an_item_with_an_app_key_leaves_the_key_to_post(self) -> None:
        outbox.add(self.path, "s1", "work", "one", [], body("one"))
        with mock.patch.dict(outbox._keys, {"work": "appkey"}, clear=True):
            asyncio.run(outbox.tick(self.adapter, "s1", "work", self.path))
        self.assertEqual(self.authorizations, [None])

    def test_turn_body_is_the_text_the_pin_and_the_instructions(self) -> None:
        pinned = {"provider": "p", "model": "m"}
        self.assertEqual(
            outbox.turn_body("s1", "hi", pinned, instructions="be brief"),
            {
                "model": "m",
                "provider": "p",
                "instructions": "be brief",
                "input": [{"role": "user", "content": "hi"}],
                "session_id": "s1",
            },
        )
        self.assertEqual(
            outbox.turn_body("s1", "hi", None),
            {"input": [{"role": "user", "content": "hi"}], "session_id": "s1"},
        )

    def test_clean_body_keeps_the_run_fields(self) -> None:
        run = outbox.clean_body("s1", {"model": "m", "input": [], "stream": True, "session_id": "x"})
        self.assertEqual(run, {"model": "m", "input": [], "session_id": "s1"})

    def steer(self, item_id: str):
        return asyncio.run(outbox.steer(self.adapter, None, self.path, "s1", item_id))

    def test_a_file_steers_as_the_markers_its_message_carries(self) -> None:
        """A file's content reaches the model as a marker line, which a steer can carry."""
        marker = '<attachment name="notes.txt" type="text/plain" size="3" path="/h/notes.txt" />'
        item = outbox.add(
            self.path,
            "s1",
            None,
            "read this",
            [{"name": "notes.txt", "type": "text/plain", "size": 3, "path": "/h/notes.txt"}],
            parts("read this", marker, "The content of each file is not included in this message."),
        )
        self.adapter.run("r1", "running", 1)
        steered, refusal = self.steer(item["id"])
        self.assertIsNone(refusal)
        self.assertEqual(
            self.posted[0][:2],
            (
                "/v1/runs/r1/steer",
                {
                    "input": "read this\n"
                    f"{marker}\n"
                    "The content of each file is not included in this message."
                },
            ),
        )
        self.assertEqual(len(self.posted), 1)
        self.assertEqual(steered["run_id"], "r1")
        self.assertEqual(outbox.read(self.path, "s1")["items"], [])

    def test_mains_turn_is_steered_in_its_session(self) -> None:
        """Main's run is a receipt for the session's turn, and Hermes's steer route refuses it."""
        item = outbox.add(self.path, "s1", None, "and the logs", [], body("and the logs"))
        self.adapter.run("r1", "running", 1, delivery_id="dlv-1")
        with mock.patch.object(
            outbox.bot_chat, "steer", mock.AsyncMock(return_value=None)
        ) as taken:
            steered, refusal = self.steer(item["id"])
        self.assertIsNone(refusal)
        self.assertEqual(steered["run_id"], "r1")
        self.assertEqual(taken.await_args.args[2], "and the logs")
        self.assertEqual(self.posted, [], "the run's own route is never asked")
        self.assertEqual(outbox.read(self.path, "s1")["items"], [])

    def test_a_steer_mains_turn_refuses_waits_its_turn(self) -> None:
        item = outbox.add(self.path, "s1", None, "and the logs", [], body("and the logs"))
        self.adapter.run("r1", "running", 1, delivery_id="dlv-1")
        with mock.patch.object(outbox.bot_chat, "steer", mock.AsyncMock(return_value="Not now.")):
            steered, refusal = self.steer(item["id"])
        self.assertIsNone(steered)
        self.assertEqual(refusal, ("Not now.", 409))
        self.assertEqual([one["id"] for one in outbox.read(self.path, "s1")["items"]], [item["id"]])

    def test_a_message_carrying_a_photo_waits_instead(self) -> None:
        """A photo's content rides in the message itself, and a steer is text alone."""
        item = outbox.add(
            self.path,
            "s1",
            None,
            "look",
            [{"name": "cat.png", "type": "image/png", "size": 3, "path": "/h/cat.png"}],
            {
                "model": "m",
                "input": [
                    {
                        "role": "user",
                        "content": [
                            {"type": "text", "text": "look"},
                            {"type": "image", "source": {"type": "base64", "data": "aGk="}},
                        ],
                    }
                ],
                "session_id": "s1",
            },
        )
        self.adapter.run("r1", "running", 1)
        steered, refusal = self.steer(item["id"])
        self.assertIsNone(steered)
        self.assertIsNotNone(refusal)
        self.assertEqual(self.posted, [], "nothing reaches the run")
        found = outbox.read(self.path, "s1")
        self.assertEqual([row["id"] for row in found["items"]], [item["id"]], "it stays queued")

    def test_a_photo_the_message_cant_hold_steers_as_text(self) -> None:
        """A model that takes no images reads a photo's marker line, which a steer carries."""
        photo = '<attachment name="scan.png" type="image/png" size="3" path="/h/scan.png" />'
        item = outbox.add(
            self.path,
            "s1",
            None,
            "look",
            [{"name": "scan.png", "type": "image/png", "size": 3, "path": "/h/scan.png"}],
            parts("look", photo),
        )
        self.adapter.run("r1", "running", 1)
        steered, refusal = self.steer(item["id"])
        self.assertIsNone(refusal)
        self.assertEqual(self.posted[0][:2], ("/v1/runs/r1/steer", {"input": f"look\n{photo}"}))
        self.assertEqual(steered["run_id"], "r1")



class ServedProfilesTest(unittest.TestCase):
    """One dispatcher serves every profile's queue, with or without a ``watch``.

    Every profile's hooks normally reach the dispatcher's ``watch`` (ADR 0341). Its own read of each
    profile's store is the net behind that: a turn a restart left, a copy of another version, a watch
    that was lost. These tests leave ``watch`` out for such turns, to pin the read on its own.
    """

    def setUp(self) -> None:
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.root = Path(self.dir.name) / "home"
        self.other = self.root / "profiles" / "work"
        for home in (self.root, self.other):
            store.db_path(home).parent.mkdir(parents=True)
        (self.other / ".env").write_text("API_SERVER_KEY=workkey\n", encoding="utf-8")
        self.adapter = Adapter()
        self.posted: list = []

        async def post(adapter, profile, path, request, authorization=None, idempotency_key=None):
            self.posted.append(
                {
                    "profile": profile,
                    "path": path,
                    "session_id": request.get("session_id"),
                    "authorization": authorization,
                    "idempotency_key": idempotency_key,
                }
            )
            return {"run_id": f"run_{len(self.posted)}"}

        for patch in (
            mock.patch.object(outbox, "post", post),
            mock.patch.object(outbox, "session_ids", mock.AsyncMock(side_effect=lambda _a, sid: {sid})),
            mock.patch.object(outbox.link, "served_homes", lambda *_a, **_k: [self.root, self.other]),
            mock.patch.object(outbox, "TICK_SECONDS", 0.02),
            mock.patch.object(outbox, "RECONCILE_SECONDS", 0.05, create=True),
            mock.patch.dict(outbox._watched, {}, clear=True),
            mock.patch.dict(outbox._keys, {}, clear=True),
            mock.patch.object(outbox, "_warned", {}, create=True),
        ):
            patch.start()
            self.addCleanup(patch.stop)

    def queue(self, home: Path, session_id: str, profile, text: str = "one") -> dict:
        request = {**body(text), "session_id": session_id}
        return outbox.add(store.db_path(home), session_id, profile, text, [], request)

    def serve(self, until, seconds: float = 2.0, meanwhile=None) -> None:
        """Runs the dispatcher as the gateway does, until ``until`` holds or ``seconds`` pass."""

        async def main() -> None:
            loop = asyncio.get_running_loop()
            task = asyncio.ensure_future(outbox.run(self.adapter, self.root))
            if meanwhile is not None:
                await asyncio.sleep(0.1)
                meanwhile()
            deadline = loop.time() + seconds
            while not until() and loop.time() < deadline:
                await asyncio.sleep(0.02)
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass

        asyncio.run(main())

    def test_a_turn_another_profile_left_waiting_starts_after_a_restart(self) -> None:
        item = self.queue(self.other, "canvas-b1", "work")
        self.serve(lambda: self.posted)
        self.assertEqual(len(self.posted), 1)
        self.assertEqual(self.posted[0]["profile"], "work")
        self.assertEqual(self.posted[0]["session_id"], "canvas-b1")
        # No app request reached this profile, so its runs go with its own home's key.
        self.assertEqual(self.posted[0]["authorization"], "Bearer workkey")
        self.assertEqual(self.posted[0]["idempotency_key"], item["id"])
        sent = outbox.read(store.db_path(self.other), "canvas-b1")
        self.assertEqual(sent["items"], [])
        self.assertEqual(sent["sent"][0]["run_id"], "run_1")
        self.assertTrue(sent["sent"][0]["sent_at"])

    def test_a_turn_another_profile_queues_while_running_starts_unwatched(self) -> None:
        self.serve(
            lambda: self.posted,
            meanwhile=lambda: self.queue(self.other, "canvas-b1", "work"),
        )
        self.assertEqual([post["profile"] for post in self.posted], ["work"])

    def test_a_row_filed_with_no_profile_goes_to_its_homes_profile(self) -> None:
        self.queue(self.other, "s-other", None)
        self.serve(lambda: self.posted)
        self.assertEqual(self.posted[0]["profile"], "work")

    def test_the_default_profiles_queue_still_starts(self) -> None:
        self.queue(self.root, "s-default", None)
        self.serve(lambda: self.posted)
        self.assertEqual(self.posted[0]["profile"], None)
        self.assertEqual(self.posted[0]["session_id"], "s-default")

    def test_a_watch_and_a_sweep_start_one_turn_once(self) -> None:
        self.queue(self.other, "canvas-b1", "work")
        outbox.watch("canvas-b1", "work", store.db_path(self.other))
        # Long enough for many ticks and several sweeps over the same row.
        self.serve(lambda: False, seconds=0.5)
        self.assertEqual(len(self.posted), 1)

    def test_a_session_with_a_run_going_waits(self) -> None:
        self.queue(self.other, "s1", "work")
        self.adapter.run("r0", "running", 1)
        self.serve(lambda: False, seconds=0.3)
        self.assertEqual(self.posted, [])

    def test_a_stopped_session_stays_paused(self) -> None:
        self.queue(self.other, "s1", "work")
        self.adapter.run("r0", "cancelled", time.time() + 60)
        self.serve(lambda: False, seconds=0.3)
        self.assertEqual(self.posted, [])

    def test_a_turn_that_cant_start_warns_once_naming_it(self) -> None:
        item = self.queue(self.other, "s1", "work")

        async def refuse(*args, **kwargs):
            raise outbox.StartError("The plugin doesn't have this bot's API key yet.", False)

        with mock.patch.object(outbox, "post", refuse):
            with self.assertLogs(outbox.logger, "WARNING") as logs:
                self.serve(lambda: False, seconds=0.3)
        self.assertEqual(len(logs.records), 1)
        said = logs.output[0]
        for part in (item["id"], "s1", "work", "API key"):
            self.assertIn(part, said)

    def test_a_turn_that_is_given_up_on_keeps_no_warning(self) -> None:
        self.queue(self.other, "s1", "work")

        async def refuse(*args, **kwargs):
            raise outbox.StartError("bad model", True)

        with mock.patch.object(outbox, "post", refuse):
            with self.assertLogs(outbox.logger, "WARNING"):
                self.serve(lambda: False, seconds=0.3)
        self.assertEqual(outbox._warned, {})


if __name__ == "__main__":
    unittest.main()
