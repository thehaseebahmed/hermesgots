"""Tests for takes (``plugin/takes.py``): a capture the charm drained, posted as one Ogg Opus file
and heard into the words its row keeps.

Hermes's speech module isn't on a test run's path, so each case stands in for
``tools.transcription_tools`` the way ``test_dictation`` does, and the audio is a real Ogg Opus file
built here — the host reads a take's length off the file rather than trusting what the phone says of
it, and a length checked against bytes this file made is what proves that.
"""

from __future__ import annotations

import asyncio
import json
import sqlite3
import sys
import threading
import time
import unittest
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from types import ModuleType, SimpleNamespace
from typing import Any, Dict, List
from unittest import mock

import plugin
from plugin import chats, hermes_media, meetings, outbox, sessions, takes, take_reading
from plugin.store import db_path, home_of, now_ms, open_rows
from plugin.tests._helpers import Context, FakeWeb, RouteAdapter, route, temp_hermes_home, wire
from plugin.tests.test_dictation import FakeMedia, hermes, media_host

# The pre-skip libopus writes, and the granule's own rate: a 20 ms frame is 960 samples there.
PRE_SKIP = 312
FRAME_SAMPLES = 960
FRAME_BYTES = 40


def _page(packets: List[bytes], granule: int, seq: int) -> bytes:
    """One Ogg page holding ``packets``: the lacing table each packet's own, as a muxer writes it."""
    segments = bytearray()
    body = bytearray()
    for packet in packets:
        left = len(packet)
        while left >= 255:
            segments.append(255)
            left -= 255
        segments.append(left)
        body += packet
    return (
        b"OggS"
        + bytes([0, 0])
        + granule.to_bytes(8, "little")
        + (7).to_bytes(4, "little")
        + seq.to_bytes(4, "little")
        + bytes(4)
        + bytes([len(segments)])
        + bytes(segments)
        + bytes(body)
    )


def ogg(frames: int, *, pre_skip: int = PRE_SKIP) -> bytes:
    """``frames`` 20 ms packets as the one Ogg Opus file the phone's muxer makes of them."""
    head = (
        b"OpusHead"
        + bytes([1, 1])  # version, channels: mono
        + pre_skip.to_bytes(2, "little")
        + (16000).to_bytes(4, "little")
        + (0).to_bytes(2, "little")  # output gain
        + bytes([0])  # mapping family
    )
    tags = b"OpusTags" + (0).to_bytes(4, "little") + (0).to_bytes(4, "little")
    out = [_page([head], 0, 0), _page([tags], 0, 1)]
    packet = bytes(FRAME_BYTES)
    for start in range(0, frames, 50):
        batch = [packet] * min(50, frames - start)
        out.append(_page(batch, pre_skip + (start + len(batch)) * FRAME_SAMPLES, len(out)))
    return b"".join(out)


def compressed(home: Path, root: str, tip: str) -> None:
    """Hermes's ``state.db`` with one chat compressed from ``root`` on to ``tip``.

    The parent's turn ended in ``compression`` and the child continues it, which is the one hop
    ``sessions.chat_session`` takes; the tip's own reason is still unset, as a live session's is.
    """
    path = home / "state.db"
    conn = sqlite3.connect(path)
    try:
        conn.execute(
            "CREATE TABLE sessions (id TEXT PRIMARY KEY, parent_session_id TEXT, end_reason TEXT,"
            " model_config TEXT, source TEXT)"
        )
        conn.executemany(
            "INSERT INTO sessions VALUES (?, ?, ?, ?, ?)",
            [(root, None, "compression", None, None), (tip, root, None, None, None)],
        )
        conn.commit()
    finally:
        conn.close()


def speech(case: unittest.TestCase, words: str = "Buy more coffee.") -> List[Dict[str, Any]]:
    """A host whose speech model hears every take as ``words``, and the files it was handed."""
    tt, patch = hermes()
    heard: List[Dict[str, Any]] = []

    def transcribe(path: str, source: Any = None) -> Dict[str, Any]:
        heard.append({"path": path, "source": source, "data": Path(path).read_bytes()})
        return {"success": True, "transcript": words, "provider": "local"}

    tt.transcribe_audio = transcribe
    patch.start()
    case.addCleanup(patch.stop)
    return heard


class Agent:
    """What the API server builds: a tool list and the names the model may call, and nothing else."""

    def __init__(self, session_id: str) -> None:
        self.session_id = session_id
        self.tools: list = []
        self.valid_tool_names: set = set()


@contextmanager
def tools_registered():
    """Hermes's tool registry, answering that the plugin's tools are in it."""
    registry = SimpleNamespace(get_entry=lambda name: object())
    module = ModuleType("tools.registry")
    module.registry = registry
    package = ModuleType("tools")
    package.registry = module
    with mock.patch.dict(sys.modules, {"tools": package, "tools.registry": module}):
        yield


class FakeLlm:
    """A host model whose ``complete_structured`` answers the next entry of ``answers``."""

    def __init__(self) -> None:
        self.answers: List[Any] = []
        self.calls: List[Dict[str, Any]] = []

    def complete_structured(self, **kwargs: Any) -> Any:
        self.calls.append(kwargs)
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return SimpleNamespace(parsed=answer)


class RouteCase(unittest.TestCase):
    def setUp(self) -> None:
        temp_hermes_home(self)
        self.app = wire(self, RouteAdapter())
        self.path = db_path(Path(__import__("hermes_constants").get_hermes_home()))
        # The hearing is onward of the answer, so the route's own thread is held here: each case
        # drives `takes.hear` itself and knows when the words landed.
        self.spawned: List[str] = []
        held = mock.patch.object(takes, "spawn", lambda path, take_id: self.spawned.append(take_id))
        held.start()
        self.addCleanup(held.stop)

    def post(
        self,
        body: bytes,
        *,
        at: Any = "1750000000",
        offset: Any = "0",
        ms: Any = None,
        stamped: Any = None,
    ) -> Dict[str, Any]:
        """Posts one take the way the phone does: the Ogg as the body, its times in the address."""
        request = FakeWeb.Request()
        request.match_info = {}
        request.headers = {"content-type": "audio/ogg"}
        request.body = body
        request.query = {}
        for name, value in (("at", at), ("offset", offset), ("ms", ms), ("stamped", stamped)):
            if value is not None:
                request.query[name] = str(value)
        return asyncio.run(route(self.app, plugin.PREFIX + "/takes", "POST")(request))

    def info(self) -> Dict[str, Any]:
        request = FakeWeb.Request()
        request.match_info, request.headers = {}, {}
        return asyncio.run(route(self.app, plugin.PREFIX + "/info")(request))

    def get(self, day: Any = None) -> Dict[str, Any]:
        """Reads one day the way the day note does: the day is the address's only question."""
        request = FakeWeb.Request()
        request.match_info, request.headers = {}, {}
        request.query = {} if day is None else {"day": str(day)}
        return asyncio.run(route(self.app, plugin.PREFIX + "/takes", "GET")(request))

    def rows(self) -> int:
        conn = open_rows(self.path)
        try:
            return conn.execute("SELECT COUNT(*) FROM take").fetchone()[0]
        finally:
            conn.close()


class EntryTest(RouteCase):
    def test_a_posted_take_is_stored_with_its_words_its_instant_and_the_phone_s_offset(self) -> None:
        heard = speech(self)
        answer = self.post(ogg(30), at=1750000000, offset=-300, ms=600)
        self.assertEqual(answer["status"], 202)
        self.assertEqual(answer["payload"]["object"], "gots.takes")
        entry = answer["payload"]["entry"]
        self.assertEqual(entry["state"], "hearing")
        self.assertEqual((entry["at"], entry["offset"], entry["ms"]), (1750000000, -300, 600))
        self.assertFalse(entry["stamped"], "the instant is the charm's own clock")
        self.assertEqual(self.spawned, [entry["id"]], "202 is the host starting to hear it")

        takes.hear(self.path, entry["id"])
        self.assertEqual(len(heard), 1, "the file the phone posted is the one the model heard")
        self.assertEqual(heard[0]["data"], ogg(30), "every byte of the take, whole")
        self.assertEqual(heard[0]["source"], "dictation", "the take is heard as a dictation take")
        found = takes.entry(self.path, entry["id"])
        self.assertEqual(found["transcript"], "Buy more coffee.")
        self.assertEqual(found["state"], "heard")
        self.assertIsNone(found["error"])

    def test_a_takes_words_can_come_through_plugin_media(self) -> None:
        media = FakeMedia(provider="local", text=" Buy more coffee. ")
        with media_host(media) as active, mock.patch.object(
            hermes_media, "local_model", lambda: "small"
        ), mock.patch.object(
            takes.dictation, "_tools", side_effect=AssertionError("the internal search ran")
        ):
            entry = self.post(ogg(30), at=1750000000, ms=600)["payload"]["entry"]
            takes.hear(self.path, entry["id"])
        found = takes.entry(self.path, entry["id"])
        self.assertEqual(found["transcript"], "Buy more coffee.")
        self.assertEqual(found["state"], "heard")
        self.assertEqual(active.calls[-1][0], "transcribe")

    def test_the_audio_is_gone_once_the_transcript_lands(self) -> None:
        speech(self)
        entry = self.post(ogg(30), at=1750000000, ms=600)["payload"]["entry"]
        kept = takes.folder(self.path, entry["id"])
        self.assertEqual(kept, self.path.parent / "takes" / entry["id"])
        self.assertTrue((kept / "take.ogg").exists(), "the bytes sit on the host until they are words")

        takes.hear(self.path, entry["id"])
        self.assertFalse(kept.exists(), "the take's folder goes the moment its words land")
        self.assertEqual(takes.entry(self.path, entry["id"])["transcript"], "Buy more coffee.")

    def test_a_host_that_cannot_hear_advertises_no_takes_feature(self) -> None:
        self.advertises(hears=True, writes=True, listed=True)
        self.advertises(hears=False, writes=True, listed=False)
        self.advertises(hears=True, writes=False, listed=False)

    def advertises(self, *, hears: bool, writes: bool, listed: bool) -> None:
        tt, patch = hermes()
        if not hears:
            tt._get_provider = lambda cfg: "none"
        llm = object() if writes else None
        with patch, mock.patch.object(meetings, "ctx", SimpleNamespace(llm=llm)):
            found = self.info()["payload"]["features"]
        self.assertEqual(
            "takes" in found, listed, f"hears={hears} writes={writes}: a host that can't offers nothing"
        )

    def test_an_entry_with_no_clock_is_stamped_by_the_phone_and_says_so(self) -> None:
        speech(self)
        before = int(time.time())
        entry = self.post(ogg(12), at=0, offset=-300, ms=240)["payload"]["entry"]
        after = int(time.time())
        self.assertGreaterEqual(entry["at"], before, "a charm with no clock is stamped at the drain, not at 1970")
        self.assertLessEqual(entry["at"], after)
        self.assertEqual(entry["offset"], -300, "and the offset it stamped with")
        self.assertTrue(entry["stamped"], "and the row says the instant is no charm's clock")

    def test_a_take_the_phone_stamped_says_so_and_one_with_the_charm_s_clock_does_not(self) -> None:
        speech(self)
        now = int(time.time())
        # The phone stamps a take its charm could not (takes.ts): its own clock is the instant, and
        # `stamped=1` is the word that tells the row so.
        phone = self.post(ogg(12), at=now, stamped=1, offset=-300, ms=240)["payload"]["entry"]
        self.assertEqual(phone["at"], now, "the phone's clock is the instant it posted")
        self.assertTrue(phone["stamped"], "and the row says no charm's clock said when it was spoken")
        # A take the charm itself stamped is the charm's, and says the opposite. A phone that says
        # nothing at all is this same answer, which the entry test above pins.
        charm = self.post(ogg(14), at=1750000000, stamped=0, ms=280)["payload"]["entry"]
        self.assertEqual(charm["at"], 1750000000, "the instant the charm's own clock gave")
        self.assertFalse(charm["stamped"], "a charm's own instant is not a phone's")

    def test_a_take_posted_twice_is_one_entry(self) -> None:
        speech(self)
        body = ogg(30)
        first = self.post(body, at=1750000000, ms=600)["payload"]["entry"]
        second = self.post(body, at=1750000000, ms=600)["payload"]["entry"]
        self.assertEqual(second["id"], first["id"], "the retry finds the entry the first post made")
        self.assertEqual(second["state"], "hearing")
        self.assertEqual(
            list(self.spawned),
            [first["id"], first["id"]],
            "the retry asks for the hearing again, and `spawn` answers with the one in flight",
        )

        takes.hear(self.path, first["id"])
        again = self.post(body, at=1750000000, ms=600)
        self.assertEqual(again["payload"]["entry"]["state"], "heard", "a post after the words is the row")
        self.assertEqual(self.rows(), 1, "one take on the host, however often it was posted")
        self.assertEqual(
            list(self.spawned), [first["id"], first["id"]], "and a heard take is not heard again"
        )

    def test_a_take_whose_hearing_failed_is_heard_again_by_the_phone_s_retry(self) -> None:
        tt, patch = hermes()
        hearings: List[str] = []

        def transcribe(path: str, source: Any = None) -> Dict[str, Any]:
            hearings.append(path)
            if len(hearings) == 1:
                return {"success": False, "error": "The speech model is away."}
            return {"success": True, "transcript": "Buy more coffee.", "provider": "local"}

        tt.transcribe_audio = transcribe
        patch.start()
        self.addCleanup(patch.stop)

        body = ogg(30)
        entry = self.post(body, at=1750000000, ms=600)["payload"]["entry"]
        failed = takes.hear(self.path, entry["id"])
        self.assertEqual(failed["state"], "heard", "the hearing ended, in an error")
        self.assertEqual(failed["error"], "The speech model is away.")
        self.assertTrue(
            (takes.folder(self.path, entry["id"]) / "take.ogg").exists(),
            "the take keeps its bytes, since its words never landed",
        )

        # The phone never got an answer it could act on, so it posts the same take again: that is
        # the failed hearing's second try, not a second entry.
        retried = self.post(body, at=1750000000, ms=600)["payload"]["entry"]
        self.assertEqual(retried["id"], entry["id"])
        self.assertEqual(retried["state"], "hearing", "a retry is the hearing's second try")
        self.assertIsNone(retried["error"], "and the old reason is not the row's any more")
        self.assertIn(entry["id"], self.spawned, "the retry starts the hearing again")
        self.assertEqual(self.rows(), 1)

        heard = takes.hear(self.path, entry["id"])
        self.assertEqual(len(hearings), 2, "the take was heard again")
        self.assertEqual(heard["transcript"], "Buy more coffee.", "and this time the words landed")
        self.assertEqual(heard["state"], "heard")
        self.assertFalse(takes.folder(self.path, entry["id"]).exists(), "so the audio goes")

    def test_a_hearing_interrupted_by_a_restart_is_heard_again_at_the_next_start(self) -> None:
        speech(self)
        entry = self.post(ogg(30), ms=600)["payload"]["entry"]
        self.assertEqual(takes.entry(self.path, entry["id"])["state"], "hearing")
        self.spawned.clear()

        # The host went away with the row at `hearing` and the phone's 202 in hand: the next start
        # is the only thing that would hear it, and what it does is ask for the hearing again.
        takes.resume(self.path)
        self.assertEqual(self.spawned, [entry["id"]], "the start spawns the hearing the restart lost")

        takes.hear(self.path, entry["id"])
        found = takes.read(self.path, entry["id"])
        self.assertEqual(found["transcript"], "Buy more coffee.", "and the take's words land")
        self.assertEqual(found["state"], "read", "so the row is on to its reading")

    def test_a_day_is_the_entries_whose_own_clock_and_offset_put_them_on_it(self) -> None:
        speech(self)

        def instant(iso: str) -> int:
            return int(datetime.fromisoformat(iso).timestamp())

        # Posted out of order, and each on the date its own clock names: 02:30 at +01:00 is the day it
        # was spoken, 21:00 at -05:00 is that same evening, and 05:00 at UTC is that morning.
        morning = self.post(
            ogg(30), at=instant("2026-11-29T05:00:00+00:00"), offset=0, ms=600
        )["payload"]["entry"]
        evening = self.post(
            ogg(32), at=instant("2026-11-29T02:00:00+00:00"), offset=-300, ms=640
        )["payload"]["entry"]
        late = self.post(
            ogg(34), at=instant("2026-11-29T01:30:00+00:00"), offset=60, ms=680
        )["payload"]["entry"]

        found = self.get("2026-11-29")
        self.assertEqual(found["status"], 200)
        self.assertEqual(found["payload"]["object"], "gots.takes.day")
        self.assertEqual(found["payload"]["day"], "2026-11-29")
        self.assertEqual(
            [entry["id"] for entry in found["payload"]["entries"]],
            [late["id"], morning["id"]],
            "the day's own rows, oldest above newest",
        )
        self.assertEqual(
            [takes.clock(entry["at"], entry["offset"]) for entry in found["payload"]["entries"]],
            ["02:30", "05:00"],
            "each row's clock is its own offset's, and no phone's",
        )
        # The 28th holds only the one entry whose clock is on it, and a day with nothing is an
        # answered empty list rather than a refusal.
        self.assertEqual(
            [entry["id"] for entry in self.get("2026-11-28")["payload"]["entries"]],
            [evening["id"]],
        )
        self.assertEqual(self.get("2026-11-27")["payload"]["entries"], [])

    def test_a_day_read_needs_a_date_as_its_key(self) -> None:
        for day in (None, "28/11/2026", "yesterday"):
            with self.subTest(day=day):
                answer = self.get(day)
                self.assertEqual(answer["status"], 400)
                self.assertIn("YYYY-MM-DD", answer["payload"]["error"]["message"])


class ActTest(RouteCase):
    """The one tap a waiting proposal takes: start the mission, or dismiss it — once."""

    def setUp(self) -> None:
        super().setUp()
        # The take has to be heard for the entry to exist at all: a host with no speech refuses it.
        speech(self)

    def act(self, take_id: str, do: Any = None) -> Dict[str, Any]:
        """Posts the tap the way the day note does: the entry's id in the path, its answer beside."""
        request = FakeWeb.Request()
        request.match_info = {"id": take_id}
        request.headers = {}
        request.query = {} if do is None else {"do": str(do)}
        return asyncio.run(
            route(self.app, plugin.PREFIX + "/takes/{id}/act", "POST")(request)
        )

    def waiting(self, text: str = "Compare the two Firebase testing plans") -> str:
        """One heard and read entry whose reading proposed a mission, as the bot's call left it."""
        entry = self.post(ogg(30), ms=600)["payload"]["entry"]
        conn = open_rows(self.path)
        try:
            conn.execute(
                "UPDATE take SET state = ?, transcript = ?, reading = ? WHERE id = ?",
                (
                    "read",
                    "You are torn between the two Firebase testing plans.",
                    json.dumps(
                        {
                            "title": "Two plans",
                            "gist": "You are torn between the two Firebase testing plans.",
                            "acts": [
                                {"kind": "note", "title": "Beta plan", "text": "Freeze on Tuesday"},
                                {"kind": "mission", "text": text, "waiting": True},
                            ],
                        }
                    ),
                    entry["id"],
                ),
            )
            conn.commit()
        finally:
            conn.close()
        return entry["id"]

    def missions(self) -> int:
        conn = open_rows(self.path)
        try:
            return conn.execute("SELECT COUNT(*) FROM research_missions").fetchone()[0]
        finally:
            conn.close()

    def test_a_note_a_draft_a_user_to_do_and_a_mission_still_land_and_still_wait(self) -> None:
        """The four kinds, one of each: three land as the reading does and the mission waits.

        A reading carries three acts, so the three that land are one take and the proposal another.
        """
        from plugin import research

        started = mock.patch.object(research, "spawn", lambda path, mission_id, profile=None: None)
        started.start()
        self.addCleanup(started.stop)
        llm = FakeLlm()
        model = mock.patch.object(take_reading, "ctx", SimpleNamespace(llm=llm))
        model.start()
        self.addCleanup(model.stop)
        # The user to-do's add is a run of the bot's own, which is `UserTodoTest`'s case: here the
        # post is recorded, so what the reading did with each kind is all this reads.
        posts: List[Dict[str, Any]] = []

        async def posted(
            adapter: Any,
            profile: Any,
            path: str,
            body: Dict[str, Any],
            authorization: Any = None,
            idempotency_key: Any = None,
        ) -> Dict[str, Any]:
            posts.append({"key": idempotency_key, "body": body})
            return {"run_id": f"run-{len(posts)}", "session_id": body.get("session_id")}

        posting = mock.patch.object(outbox, "post", posted)
        posting.start()
        self.addCleanup(posting.stop)
        chats.merge(
            self.path,
            {"chat-1": {"at": 1000, "value": {"title": "Planning", "hermesSessionId": "s-1"}}},
        )

        landed = self.post(ogg(30), ms=600)["payload"]["entry"]
        self.assertEqual(takes.hear(self.path, landed["id"])["state"], "heard")
        llm.answers.append(
            {
                "title": "Three things",
                "gist": "A to-do, a note and a draft.",
                "acts": [
                    {"kind": "user_todo", "text": "Buy more coffee."},
                    {"kind": "note", "title": "Coffee", "text": "The office ran out on Friday."},
                    {"kind": "draft", "chat": "chat-1", "text": "The plan moved to Friday."},
                ],
            }
        )
        found = takes.read(self.path, landed["id"])
        self.assertEqual(
            [act["kind"] for act in found["reading"]["acts"]],
            ["user_todo", "note", "draft"],
            "each act keeps the kind the reading named",
        )
        todo, note, draft = found["reading"]["acts"]
        self.assertEqual(todo["text"], "Buy more coffee.")
        self.assertEqual(
            len(posts), 1, "the one user to-do is added by one run, posted as the reading lands"
        )
        self.assertEqual(posts[0]["key"], landed["id"], "under the take's id, its idempotency key")
        self.assertEqual((note["title"], note["text"]), ("Coffee", "The office ran out on Friday."))
        self.assertEqual(draft["chat"], "chat-1")
        self.assertEqual(
            chats.one(self.path, "chat-1")["value"]["draftText"],
            "The plan moved to Friday.",
            "a draft is left unsent in the chat the reading named",
        )
        self.assertFalse(
            todo.get("waiting") or note.get("waiting") or draft.get("waiting"),
            "an act done as the reading lands is no proposal",
        )
        self.assertEqual(self.missions(), 0, "nothing is started without a tap")

        waiting = self.post(ogg(31), ms=620)["payload"]["entry"]
        self.assertEqual(takes.hear(self.path, waiting["id"])["state"], "heard")
        llm.answers.append(
            {
                "title": "A roaster",
                "gist": "A question worth looking into.",
                "acts": [{"kind": "mission", "text": "Which local roasters deliver on Saturday?"}],
            }
        )
        held = takes.read(self.path, waiting["id"])
        mission = held["reading"]["acts"][0]
        self.assertEqual(mission["kind"], "mission")
        self.assertTrue(mission["waiting"], "a mission is held as one proposal")
        self.assertEqual(self.missions(), 0, "and is not started until the tap")

        answer = self.act(waiting["id"])
        self.assertEqual(answer["status"], 200)
        spent = answer["payload"]["entry"]["reading"]["acts"][0]
        self.assertFalse(spent["waiting"], "the tap spends the proposal")
        self.assertTrue(spent["mission"], "and the entry keeps the mission it started")
        self.assertEqual(self.missions(), 1, "one mission, over the entry's own words")
        self.assertEqual(self.act(waiting["id"])["status"], 409, "a second tap starts nothing")

    def test_a_mission_that_never_landed_waits_for_a_later_tap(self) -> None:
        """A mission the store refused is no spend: the proposal is held again, not spent."""
        from plugin import research

        entry_id = self.waiting()
        with mock.patch.object(research, "create", side_effect=RuntimeError("the store is gone")):
            with self.assertRaises(RuntimeError):
                self.act(entry_id)
        mission = [
            act
            for act in takes.entry(self.path, entry_id)["reading"]["acts"]
            if act["kind"] == "mission"
        ][0]
        self.assertTrue(mission["waiting"], "the proposal waits for a later tap")
        self.assertNotIn("mission", mission, "and keeps no mission it never started")
        self.assertEqual(self.missions(), 0)

    def test_a_tapping_entry_starts_one_mission_and_a_second_tap_starts_nothing(self) -> None:
        from plugin import research

        started = mock.patch.object(research, "spawn", lambda path, mission_id, profile=None: None)
        started.start()
        self.addCleanup(started.stop)
        entry_id = self.waiting()

        answer = self.act(entry_id)
        self.assertEqual(answer["status"], 200)
        mission = [
            act
            for act in answer["payload"]["entry"]["reading"]["acts"]
            if act["kind"] == "mission"
        ][0]
        self.assertFalse(mission["waiting"], "the proposal is spent by the tap")
        self.assertTrue(mission["mission"], "and the entry keeps the mission it started")
        self.assertEqual(self.missions(), 1, "one mission, over the entry's own words")

        again = self.act(entry_id)
        self.assertEqual(again["status"], 409)
        self.assertIn("nothing waiting", again["payload"]["error"]["message"])
        self.assertEqual(self.missions(), 1, "a second tap starts nothing")

    def test_a_dismissed_proposal_starts_nothing_and_says_so(self) -> None:
        from plugin import research

        started = mock.patch.object(research, "spawn", lambda path, mission_id, profile=None: None)
        started.start()
        self.addCleanup(started.stop)
        entry_id = self.waiting()

        answer = self.act(entry_id, "dismiss")
        self.assertEqual(answer["status"], 200)
        mission = [
            act
            for act in answer["payload"]["entry"]["reading"]["acts"]
            if act["kind"] == "mission"
        ][0]
        self.assertFalse(mission["waiting"], "the proposal is put down")
        self.assertTrue(mission["dismissed"], "and the entry says it was")
        self.assertEqual(self.missions(), 0, "nothing was spent")

        after = self.act(entry_id)
        self.assertEqual(after["status"], 409, "a dismissed proposal cannot be started later")

    def test_a_take_that_proposed_nothing_is_a_conflict(self) -> None:
        entry = self.post(ogg(30), ms=600)["payload"]["entry"]
        answer = self.act(entry["id"])
        self.assertEqual(answer["status"], 409)
        self.assertEqual(self.missions(), 0)

    def test_two_taps_at_once_start_one_mission(self) -> None:
        from plugin import research

        started = mock.patch.object(research, "spawn", lambda path, mission_id, profile=None: None)
        started.start()
        self.addCleanup(started.stop)
        entry_id = self.waiting()

        answers: List[Dict[str, Any]] = []
        together = threading.Barrier(2)

        def tap() -> None:
            together.wait()
            answers.append(self.act(entry_id))

        threads = [threading.Thread(target=tap) for _ in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()

        self.assertEqual(
            sorted(answer["status"] for answer in answers),
            [200, 409],
            "one tap claims the proposal and the other is a conflict",
        )
        self.assertEqual(self.missions(), 1, "one mission, however many taps arrived together")


class HeaderTest(RouteCase):
    """The day's header: two sentences over a day, written once and held until an entry changes."""

    def setUp(self) -> None:
        super().setUp()
        speech(self)
        self.llm = FakeLlm()
        model = mock.patch.object(take_reading, "ctx", SimpleNamespace(llm=self.llm))
        model.start()
        self.addCleanup(model.stop)

    def header(self, day: Any) -> Dict[str, Any]:
        """Asks for one day's header the way the day note does: the day is the address's only word."""
        request = FakeWeb.Request()
        request.match_info, request.headers = {}, {}
        request.query = {} if day is None else {"day": str(day)}
        return asyncio.run(
            route(self.app, plugin.PREFIX + "/takes/header", "POST")(request)
        )

    def said(self, at: int = 1750000000, frames: int = 30) -> Dict[str, Any]:
        """One take posted and heard, as the day's entry."""
        entry = self.post(ogg(frames), at=at, ms=frames * 20)["payload"]["entry"]
        takes.hear(self.path, entry["id"])
        return entry

    def test_a_day_s_header_is_written_once_and_again_only_when_an_entry_changed(self) -> None:
        day = takes.day(1750000000, 0)
        entry = self.said()
        self.llm.answers.append({"header": "You spent the morning thinking about coffee."})

        first = self.header(day)
        self.assertEqual(first["status"], 200)
        self.assertEqual(first["payload"]["object"], "gots.takes.header")
        self.assertEqual(first["payload"]["day"], day)
        self.assertEqual(first["payload"]["header"], "You spent the morning thinking about coffee.")
        self.assertEqual(len(self.llm.calls), 1, "one ask is one call")
        call = self.llm.calls[0]
        self.assertEqual(call["purpose"], "gots.takes.header")
        self.assertIn("Buy more coffee.", call["input"][0]["text"], "the call reads the day's own words")

        held = self.header(day)
        self.assertEqual(held["payload"]["header"], first["payload"]["header"])
        self.assertEqual(len(self.llm.calls), 1, "a second ask inside an unchanged day spends no call")

        # An entry read again is an entry that changed, so the sentences written from it are stale:
        # the newest of the day's `updated_at`s is what the header is keyed by.
        found = takes.entry(self.path, entry["id"])
        conn = open_rows(self.path)
        try:
            conn.execute(
                "UPDATE take SET reading = ?, updated_at = ? WHERE id = ?",
                (
                    json.dumps({"title": "Beans", "gist": "The order arrived.", "acts": []}),
                    found["updated_at"] + 1,
                    entry["id"],
                ),
            )
            conn.commit()
        finally:
            conn.close()
        self.llm.answers.append({"header": "You spent the day on the coffee order, and it arrived."})
        written = self.header(day)
        self.assertEqual(
            written["payload"]["header"], "You spent the day on the coffee order, and it arrived."
        )
        self.assertEqual(len(self.llm.calls), 2, "a day that changed is written again")

    def test_a_day_with_nothing_makes_no_call_and_answers_no_header(self) -> None:
        for day in (None, "15/06/2025"):
            with self.subTest(day=day):
                self.assertEqual(self.header(day)["status"], 400, "a day key has one shape")
        empty = self.header("2001-01-01")
        self.assertEqual(empty["status"], 200)
        self.assertIsNone(empty["payload"]["header"], "a day with nothing has no header")
        self.assertEqual(self.llm.calls, [], "and no model is called over it")

    def test_an_answer_in_markdown_is_no_header_and_is_not_kept(self) -> None:
        day = takes.day(1750000000, 0)
        self.said()
        self.llm.answers.append({"header": "```\nYou spent the morning on coffee.\n```"})
        self.assertIsNone(self.header(day)["payload"]["header"], "a fenced answer is no header")
        self.llm.answers.append({"header": "You spent the morning on coffee."})
        self.assertEqual(self.header(day)["payload"]["header"], "You spent the morning on coffee.")
        self.assertEqual(len(self.llm.calls), 2, "nothing unusable was stored, so the ask calls again")

    def test_a_day_s_header_is_one_profile_s_not_every_profile_s(self) -> None:
        day = takes.day(1750000000, 0)
        self.said()
        # One store serves every bot the host runs: another profile's day is in the same table, and
        # the header over it is about the person whose takes it read.
        conn = open_rows(self.path)
        try:
            conn.execute(
                """INSERT INTO take (id, profile, at, offset, ms, stamped, state, transcript,
                       digest, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)""",
                ("r_alpha", "alpha", 1750000060, 0, 600, "heard", "Another morning on the coast.",
                 "d-alpha", 1, 1),
            )
            conn.commit()
        finally:
            conn.close()

        self.llm.answers.append({"header": "Alpha's morning."})
        self.assertEqual(
            takes.header(self.path, "alpha", day), "Alpha's morning.", "one profile's day"
        )
        self.llm.answers.append({"header": "The launch profile's morning."})
        self.assertEqual(
            takes.header(self.path, "", day),
            "The launch profile's morning.",
            "and another's is written again rather than drawn from it",
        )
        self.assertEqual(len(self.llm.calls), 2)
        self.assertEqual(takes.header(self.path, "alpha", day), "Alpha's morning.")
        self.assertEqual(takes.header(self.path, "", day), "The launch profile's morning.")
        self.assertEqual(
            len(self.llm.calls), 2, "each profile keeps its own, and asking spends nothing"
        )


class RefusalTest(RouteCase):
    def test_a_host_that_cannot_hear_refuses_the_take_with_its_reason(self) -> None:
        _, patch = hermes(_get_provider=lambda cfg: "none")
        with patch:
            answer = self.post(ogg(30), at=1750000000, ms=600)
        self.assertEqual(answer["status"], 501, "a host with nobody to hear it says so, and starts nothing")
        self.assertIn("faster-whisper", answer["payload"]["error"]["message"])
        self.assertEqual(self.rows(), 0, "nothing is filed")
        self.assertEqual(self.spawned, [], "so the phone keeps its copy on the charm")

    def test_a_body_that_is_not_an_ogg_is_refused(self) -> None:
        speech(self)
        for body, why in ((b"", "an empty body"), (b"not audio at all", "bytes that aren't Ogg")):
            with self.subTest(why=why):
                answer = self.post(body, at=1750000000, ms=20)
                self.assertEqual(answer["status"], 400)
                self.assertIn("Ogg", answer["payload"]["error"]["message"])
        self.assertEqual(self.spawned, [], "nothing is heard and nothing starts")
        self.assertEqual(self.rows(), 0, "and no entry is filed")

    def test_an_ms_that_disagrees_with_the_frames_is_refused(self) -> None:
        speech(self)
        # 30 frames are 600 ms of audio; a row claiming 900 is a length the file doesn't have.
        answer = self.post(ogg(30), at=1750000000, ms=900)
        self.assertEqual(answer["status"], 400)
        self.assertIn("600", answer["payload"]["error"]["message"])
        self.assertEqual(self.rows(), 0)
        # The file is what a take's length is: the same take with no ms at all is filed as 600.
        filed = self.post(ogg(30), at=1750000000)
        self.assertEqual(filed["payload"]["entry"]["ms"], 600)

    def test_a_post_with_no_at_all_is_refused(self) -> None:
        speech(self)
        answer = self.post(ogg(30), at=None, ms=600)
        self.assertEqual(answer["status"], 400)
        self.assertIn("spoken", answer["payload"]["error"]["message"])
        self.assertEqual(self.rows(), 0)
        self.assertEqual(self.spawned, [])

    def test_a_body_longer_than_a_take_can_be_is_refused(self) -> None:
        speech(self)
        # A take is at most two minutes, so the cap is the file one can be rather than a frame's
        # bytes: a two-minute take still fits, and a body of five of them is refused unread.
        two_minutes = ogg(6000)
        self.assertLessEqual(len(two_minutes), takes.MAX_BYTES, "two minutes of frames is a take")
        answer = self.post(two_minutes * 5, at=1750000000)
        self.assertEqual(answer["status"], 413)
        self.assertIn("too long", answer["payload"]["error"]["message"])
        self.assertEqual(self.rows(), 0)
        self.assertEqual(self.spawned, [], "and no hearing starts over it")


class UserTodoTest(RouteCase):
    """A user to-do is added by one run of the bot, and the card says where it went."""

    def test_the_plumbing_chat_is_no_row_of_the_list_and_still_opens_by_its_address(self) -> None:
        # `charm-user-todos` is the session the plugin adds to-dos on, not a chat the reader asked
        # for, so no list draws a row for it — but its record still answers by its id, which is what
        # the app's own address for a session resolves on. A bot to-do's tap does make a session the
        # reader asked for, and that one lists.
        self.added()
        self.assertEqual(
            [one["id"] for one in chats.summaries(self.path, 10)],
            [],
            "the plugin's own working session is no row of a list",
        )
        held = chats.one(self.path, takes.SESSION)
        self.assertIsNotNone(held, "and its record still answers by its id")
        self.assertIs(held["value"]["hidden"], True, "the app is told to leave the row out")
        self.assertEqual(held["value"]["title"], "Charm: User Todos", "with the title the app draws")

        takes._chat(self.path, "take-r1-0", "Find a good cafe")
        self.assertEqual(
            [one["id"] for one in chats.summaries(self.path, 10)],
            ["take-r1-0"],
            "while the session a tap made is a chat of the reader's, and lists",
        )

    def setUp(self) -> None:
        super().setUp()
        speech(self)
        # The bot's own key, as a linked home holds it: the add is posted with it because the 202
        # that answered the take is long gone and no request's key is in hand.
        self.home = Path(__import__("hermes_constants").get_hermes_home())
        (self.home / ".env").write_text("API_SERVER_KEY=bot-key\n", encoding="utf-8")
        self.llm = FakeLlm()
        model = mock.patch.object(take_reading, "ctx", SimpleNamespace(llm=self.llm))
        model.start()
        self.addCleanup(model.stop)
        # The run itself is the host's, so a case reads the post it would have made.
        self.posts: List[Dict[str, Any]] = []

        async def posted(
            adapter: Any,
            profile: Any,
            path: str,
            body: Dict[str, Any],
            authorization: Any = None,
            idempotency_key: Any = None,
        ) -> Dict[str, Any]:
            self.posts.append(
                {
                    "profile": profile,
                    "path": path,
                    "body": body,
                    "authorization": authorization,
                    "key": idempotency_key,
                }
            )
            return {"run_id": f"run-{len(self.posts)}", "session_id": body.get("session_id")}

        posting = mock.patch.object(outbox, "post", posted)
        posting.start()
        self.addCleanup(posting.stop)

    def added(self, text: str = "Take the deposit to the bank", frames: int = 30) -> Dict[str, Any]:
        """One take heard and read, whose reading names the thing only the reader can do."""
        entry = self.post(ogg(frames), ms=frames * 20)["payload"]["entry"]
        self.assertEqual(takes.hear(self.path, entry["id"])["state"], "heard")
        self.llm.answers.append(
            {
                "title": "The deposit",
                "gist": "The deposit still has to go to the bank.",
                "acts": [{"kind": "user_todo", "text": text}],
            }
        )
        return takes.read(self.path, entry["id"])

    def act(self, take_id: str, index: int = 0) -> Dict[str, Any]:
        """One act as the day read draws it: the deadline is the read's, so this is what a card sees."""
        return takes.entry(self.path, take_id)["reading"]["acts"][index]

    def test_a_take_s_to_do_is_added_and_its_card_says_where(self) -> None:
        found = self.added()
        act = found["reading"]["acts"][0]
        self.assertEqual(act["kind"], "user_todo")
        self.assertEqual(act["state"], "adding", "the act is written adding as the reading lands")
        self.assertEqual(act["key"], found["id"], "with the run it is about to post, keyed by the take")
        self.assertFalse(act.get("waiting"), "a user to-do is done as it lands, never a proposal")
        self.assertNotIn("where", act, "and nothing has answered yet")

        self.assertEqual(len(self.posts), 1, "one run, posted only after the act was written")
        sent = self.posts[0]
        self.assertEqual(sent["path"], "/v1/runs")
        self.assertEqual(sent["body"]["session_id"], "charm-user-todos", "on the bot's one session")
        self.assertEqual(sent["key"], found["id"], "the take's id is the idempotency key")
        self.assertEqual(
            sent["authorization"], "Bearer bot-key", "the bot's own key: there is no request in hand"
        )
        self.assertEqual(
            sent["body"]["input"][0]["content"], "Take the deposit to the bank", "the act's own words"
        )
        instructions = sent["body"]["instructions"]
        self.assertIn("charm_todo_add", instructions, "the run is told how to report")
        self.assertIn(found["id"], instructions, "and which take it is adding")
        self.assertIn("Never answer in prose", instructions, "never to answer in prose")

        self.assertEqual(
            chats.one(self.path, takes.SESSION)["value"]["title"],
            "Charm: User Todos",
            "the session's chat record is minted and titled as the app draws it",
        )

        answer = json.loads(
            takes.handle(
                {
                    "take": found["id"],
                    "where": "Things",
                    "title": "Deposit the cheques",
                    "description": "The branch on Mill Lane, before four.",
                    "id": "t-1",
                    "url": "https://things.example/t-1",
                },
                task_id=takes.SESSION,
            )
        )
        self.assertEqual(answer["where"], "Things")
        added = self.act(found["id"])
        self.assertEqual(added["state"], "added", "the report writes the answer onto the act")
        self.assertEqual(
            (added["where"], added["title"], added["description"], added["id"], added["url"]),
            (
                "Things",
                "Deposit the cheques",
                "The branch on Mill Lane, before four.",
                "t-1",
                "https://things.example/t-1",
            ),
            "where it went, with the item's own title, description, id and address",
        )
        self.assertNotIn("error", added, "an answer that landed is no failure")

        # The bot has one such session, so a second take's add mints nothing again.
        minted = chats.one(self.path, takes.SESSION)["at"]
        second = self.added(frames=32)
        self.assertEqual(len(self.posts), 2)
        self.assertEqual(
            self.posts[1]["body"]["session_id"], "charm-user-todos", "one session, every add"
        )
        self.assertEqual(
            chats.one(self.path, takes.SESSION)["at"], minted, "and one chat record, minted once"
        )

        # A take read again — a host that restarted mid-read — is the same run at the host: the
        # take's own id is the key, so the second post cannot become a second to-do.
        conn = open_rows(self.path)
        try:
            conn.execute("UPDATE take SET state = 'heard' WHERE id = ?", (second["id"],))
            conn.commit()
        finally:
            conn.close()
        self.llm.answers.append(
            {
                "title": "The deposit",
                "gist": "The deposit still has to go to the bank.",
                "acts": [{"kind": "user_todo", "text": "Take the deposit to the bank"}],
            }
        )
        takes.read(self.path, second["id"])
        self.assertEqual(len(self.posts), 3, "the reading landed again")
        self.assertEqual(self.posts[2]["key"], self.posts[1]["key"], "and posts under the same key")

    def test_a_report_with_no_where_or_no_id_is_refused_and_nothing_is_recorded(self) -> None:
        found = self.added()
        for args, missing in (
            ({"take": found["id"], "id": "t-1"}, "where"),
            ({"take": found["id"], "where": "Things"}, "id"),
        ):
            with self.subTest(missing=missing):
                answer = json.loads(takes.handle(dict(args), task_id=takes.SESSION))
                self.assertIn("error", answer, "the agent is answered what is missing")
                self.assertIn(missing, answer["error"])
        act = self.act(found["id"])
        self.assertEqual(act["state"], "adding", "a refused report records nothing")
        self.assertNotIn("where", act, "and no blank is recorded as a success")
        self.assertNotIn("id", act)

        # A report from any other session is no report: one session serves every take of a bot.
        other = json.loads(takes.handle({"take": found["id"], "where": "Things", "id": "t-1"}, task_id="gots-a-chat"))
        self.assertIn("error", other)

        # The status line is 64 characters whatever the agent writes; the item still has its names.
        answer = json.loads(
            takes.handle({"take": found["id"], "where": "A" * 90, "title": "The deposit", "id": "t-1"}, task_id=takes.SESSION)
        )
        self.assertEqual(answer["where"], "A" * takes.MAX_WHERE)
        act = self.act(found["id"])
        self.assertEqual((act["state"], len(act["where"])), ("added", 64))

        # An act that is no longer adding takes no second answer.
        again = json.loads(
            takes.handle({"take": found["id"], "where": "Things", "title": "The deposit", "id": "t-2"}, task_id=takes.SESSION)
        )
        self.assertIn("error", again, "a spent act is no act to answer to")
        self.assertEqual(self.act(found["id"])["id"], "t-1", "and it keeps the answer it got")

    def test_a_report_with_no_title_is_refused_and_nothing_is_recorded(self) -> None:
        found = self.added()
        answer = json.loads(
            takes.handle(
                {
                    "take": found["id"],
                    "where": "Things",
                    "description": "The branch on Mill Lane, before four.",
                    "id": "t-1",
                },
                task_id=takes.SESSION,
            )
        )
        self.assertIn("error", answer, "the agent is answered what is missing")
        self.assertIn("title", answer["error"])
        act = self.act(found["id"])
        self.assertEqual(act["state"], "adding", "a refused report records nothing")
        self.assertNotIn("where", act, "and no blank is recorded as a success")

    def test_a_report_from_a_compressed_chat_s_tip_still_lands(self) -> None:
        # Compression moves the one user-todos chat on to a child session, and the run Hermes builds
        # is keyed on that tip. The report tool is the chat's, whichever session its turn runs in.
        found = self.added()
        tip = f"{takes.SESSION}#2"
        compressed(home_of(self.path), takes.SESSION, tip)

        held = takes.adapter
        self.addCleanup(setattr, takes, "adapter", held)
        adapter = SimpleNamespace(
            _create_agent=lambda *args, **kwargs: Agent(kwargs.get("session_id"))
        )
        with tools_registered():
            self.assertTrue(takes.wire(adapter), "the wiring took")
            built = adapter._create_agent(session_id=tip)
        self.assertEqual(
            [tool["function"]["name"] for tool in built.tools],
            [takes.TOOL],
            "the tip's agent is offered the report",
        )

        answer = json.loads(
            takes.handle(
                {"take": found["id"], "where": "Things", "title": "The deposit", "id": "t-1"},
                task_id=tip,
            )
        )
        self.assertEqual(answer.get("where"), "Things", "the tip's report is accepted")
        self.assertEqual(self.act(found["id"])["state"], "added", "and lands on the act")

    def test_a_bot_with_no_to_do_app_answers_one_line_and_nothing_is_retried(self) -> None:
        found = self.added()
        said = "There is no to-do app on this host."
        answer = json.loads(takes.handle({"take": found["id"], "error": said}, task_id=takes.SESSION))
        self.assertEqual(answer["failed"], said)
        act = self.act(found["id"])
        self.assertEqual(act["state"], "failed", "the act lands failed with that one line")
        self.assertEqual(act["error"], said)
        self.assertNotIn("where", act, "a failure is no success with blanks")

        # The day read draws that line, and nothing retries: one run was posted, and the failure
        # already told cannot be told again.
        day = takes.day_entries(self.path, "", takes.day(found["at"], found["offset"]))
        drawn = [entry["reading"]["acts"][0] for entry in day if entry["id"] == found["id"]][0]
        self.assertEqual((drawn["state"], drawn["error"]), ("failed", said))
        self.assertEqual(len(self.posts), 1, "nothing posts a second run")
        self.assertIn(
            "error",
            json.loads(takes.handle({"take": found["id"], "error": "Again."}, task_id=takes.SESSION)),
        )

        # The line is the card's, so it is cut to what one holds.
        longer = self.added(frames=34)
        json.loads(takes.handle({"take": longer["id"], "error": "x" * 90}, task_id=takes.SESSION))
        self.assertEqual(len(self.act(longer["id"])["error"]), 64)

    def test_the_report_is_offered_to_the_user_to_do_session_s_agents_only(self) -> None:
        held = takes.adapter
        self.addCleanup(setattr, takes, "adapter", held)
        self.assertTrue(takes.register(Context()), "the tool is the plugin's own")
        adapter = SimpleNamespace(
            _create_agent=lambda *args, **kwargs: Agent(kwargs.get("session_id"))
        )
        with tools_registered():
            self.assertTrue(takes.wire(adapter), "the wiring took")
            mine = adapter._create_agent(session_id=takes.SESSION)
            other = adapter._create_agent(session_id="gots-a-chat")
        self.assertEqual([tool["function"]["name"] for tool in mine.tools], [takes.TOOL])
        self.assertEqual(other.tools, [], "no other session's agent is offered the report")

    def test_an_act_still_adding_past_the_deadline_reads_as_failed(self) -> None:
        self.assertEqual(takes.ADD_DEADLINE_MS, 10 * 60 * 1000, "a report has ten minutes")
        found = self.added()

        def started_at(value: int) -> None:
            """Moves the act's own clock, which is the only thing a deadline reads."""
            conn = open_rows(self.path)
            try:
                held = json.loads(
                    conn.execute("SELECT reading FROM take WHERE id = ?", (found["id"],)).fetchone()[0]
                )
                held["acts"][0]["started_at"] = value
                conn.execute(
                    "UPDATE take SET reading = ? WHERE id = ?", (json.dumps(held), found["id"])
                )
                conn.commit()
            finally:
                conn.close()

        started_at(now_ms() - takes.ADD_DEADLINE_MS + 1000)
        self.assertEqual(self.act(found["id"])["state"], "adding", "inside the deadline it is still adding")

        started_at(now_ms() - takes.ADD_DEADLINE_MS)
        failing = self.act(found["id"])
        self.assertEqual(failing["state"], "failed", "the day read answers failed, with no timer")
        self.assertEqual(failing["error"], takes.DEADLINE_LINE, "and a short line says so")

        conn = open_rows(self.path)
        try:
            stored = json.loads(
                conn.execute("SELECT reading FROM take WHERE id = ?", (found["id"],)).fetchone()[0]
            )
        finally:
            conn.close()
        self.assertEqual(
            stored["acts"][0]["state"], "adding", "the store still says adding: a read never writes"
        )

        # A late answer still lands: what was adding is still the act the report answers to.
        json.loads(takes.handle({"take": found["id"], "where": "Things", "title": "The deposit", "id": "t-1"}, task_id=takes.SESSION))
        self.assertEqual(self.act(found["id"])["state"], "added")


class BotTodoTest(RouteCase):
    """A bot to-do waits for one tap, and the tap makes the session that does the work."""

    def setUp(self) -> None:
        super().setUp()
        speech(self)
        # The run is the host's, so a case reads the post it would have made, with the key the tap
        # carried in from the request.
        self.posts: List[Dict[str, Any]] = []

        async def posted(
            adapter: Any,
            profile: Any,
            path: str,
            body: Dict[str, Any],
            authorization: Any = None,
            idempotency_key: Any = None,
        ) -> Dict[str, Any]:
            self.posts.append(
                {
                    "profile": profile,
                    "path": path,
                    "body": body,
                    "authorization": authorization,
                    "key": idempotency_key,
                }
            )
            return {"run_id": f"run-{len(self.posts)}", "session_id": body.get("session_id")}

        posting = mock.patch.object(outbox, "post", posted)
        posting.start()
        self.addCleanup(posting.stop)

    def tap(self, take_id: str, do: Any = None) -> Dict[str, Any]:
        """Posts the tap the way the Charm does: the entry in the path, and the request's own key."""
        request = FakeWeb.Request()
        request.match_info = {"id": take_id}
        request.headers = {"Authorization": "Bearer app-key"}
        request.query = {} if do is None else {"do": str(do)}
        return asyncio.run(
            route(self.app, plugin.PREFIX + "/takes/{id}/act", "POST")(request)
        )

    def waiting(self, text: str = "Find a good cafe open tonight", frames: int = 30) -> str:
        """One heard and read entry whose reading proposed a bot to-do, as the bot's call left it."""
        entry = self.post(ogg(frames), ms=frames * 20)["payload"]["entry"]
        conn = open_rows(self.path)
        try:
            conn.execute(
                "UPDATE take SET state = ?, transcript = ?, reading = ? WHERE id = ?",
                (
                    "read",
                    "You want a cafe open late tonight.",
                    json.dumps(
                        {
                            "title": "Tonight",
                            "gist": "You want a cafe open late tonight.",
                            "acts": [{"kind": "bot_todo", "text": text, "waiting": True}],
                        }
                    ),
                    entry["id"],
                ),
            )
            conn.commit()
        finally:
            conn.close()
        return entry["id"]

    def act(self, take_id: str) -> Dict[str, Any]:
        """The bot to-do as the day read draws it."""
        return [
            act
            for act in takes.entry(self.path, take_id)["reading"]["acts"]
            if act["kind"] == "bot_todo"
        ][0]

    def together(self, take_id: str) -> List[Dict[str, Any]]:
        """Two taps that arrive at once, so the claim is what tells them apart."""
        answers: List[Dict[str, Any]] = []
        barrier = threading.Barrier(2)

        def tap() -> None:
            barrier.wait()
            answers.append(self.tap(take_id))

        threads = [threading.Thread(target=tap) for _ in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        return answers

    def test_a_bot_to_do_waits_for_one_tap_and_the_tap_makes_its_session(self) -> None:
        entry_id = self.waiting()
        held = self.act(entry_id)
        self.assertEqual(held["kind"], "bot_todo")
        self.assertTrue(held["waiting"], "a bot to-do is held as one proposal, as a mission is")
        self.assertEqual(self.posts, [], "nothing runs until the tap")

        answer = self.tap(entry_id)
        self.assertEqual(answer["status"], 200)
        spent = self.act(entry_id)
        self.assertFalse(spent["waiting"], "the same claim spends it")

        self.assertEqual(len(self.posts), 1, "one run, made by the tap")
        sent = self.posts[0]
        self.assertEqual(sent["path"], "/v1/runs")
        session = sent["body"]["session_id"]
        self.assertEqual(
            session, takes.session_of(entry_id, 0), "a session of the take's own, and the act's"
        )
        self.assertEqual(
            sent["body"]["input"][0]["content"],
            "Find a good cafe open tonight",
            "the act's own words are the run's input",
        )
        self.assertNotIn("instructions", sent["body"], "a normal turn needs nothing extra")
        self.assertEqual(
            sent["authorization"], "Bearer app-key", "posted with the request's own key"
        )
        self.assertEqual(spent["session"], session, "the act keeps the session it made")

        record = chats.one(self.path, session)
        self.assertIsNotNone(record, "the chat is minted, so the session has a row to open")
        self.assertEqual(
            record["value"]["title"], "Find a good cafe open tonight", "titled with the act's words"
        )
        self.assertEqual(record["value"]["hermesSessionId"], session)
        self.assertTrue(record["value"]["titleEdited"], "Hermes's auto-title never renames it")

        again = self.tap(entry_id)
        self.assertEqual(again["status"], 409, "a second tap is the same conflict a mission's is")
        self.assertIn("nothing waiting", again["payload"]["error"]["message"])
        self.assertEqual(len(self.posts), 1, "a second tap starts nothing")

        # Two taps that arrive together: one claims the proposal and the other is a conflict, and
        # the one run is posted once.
        other = self.waiting(text="Book a table somewhere quiet", frames=32)
        answers = self.together(other)
        self.assertEqual(
            sorted(tap["status"] for tap in answers),
            [200, 409],
            "one tap claims the proposal and the other is a conflict",
        )
        self.assertEqual(len(self.posts), 2, "one run for the second bot to-do, however many taps")

    def test_the_card_says_working_waiting_done_or_stopped(self) -> None:
        """One tapped bot to-do, and the host's own run table is what its card says about it."""
        entry_id = self.waiting()
        self.assertEqual(self.tap(entry_id)["status"], 200)
        session = self.act(entry_id)["session"]
        found = takes.entry(self.path, entry_id)
        key = takes.day(found["at"], found["offset"])
        # The host's run table, as the API server holds it: every word below is read off this.
        runs: Dict[str, Dict[str, Any]] = {}
        takes.adapter._run_statuses = runs

        def card(take_id: str = entry_id) -> Dict[str, Any]:
            """One bot to-do as the day read draws it, held to the single entry's own answer."""
            drawn = [
                act
                for row in self.get(key)["payload"]["entries"]
                if row["id"] == take_id
                for act in row["reading"]["acts"]
                if act["kind"] == "bot_todo"
            ]
            self.assertEqual(len(drawn), 1, "the take carries one bot to-do")
            single = [
                act
                for act in takes.entry(self.path, take_id)["reading"]["acts"]
                if act["kind"] == "bot_todo"
            ][0]
            self.assertEqual(
                drawn[0].get("state"), single.get("state"), "the day and one entry answer alike"
            )
            return drawn[0]

        runs["run-1"] = {"status": "running", "session_id": session}
        self.assertEqual(card().get("state"), "working", "a run in flight is working")

        runs["run-1"]["status"] = "queued"
        self.assertEqual(
            card().get("state"), "working", "a run queued for the session is working too"
        )

        runs["run-1"] = {
            "status": "waiting_for_approval",
            "session_id": session,
            "clarify": {"questions": [{"question": "Which side of town?"}]},
        }
        self.assertEqual(
            card().get("state"), "waiting", "a run held on a question waits on the reader"
        )

        runs["run-1"] = {
            "status": "waiting_for_approval",
            "session_id": session,
            "approval": {"command": "rm -rf build"},
        }
        self.assertEqual(card().get("state"), "waiting", "and an approval is the same wait")

        runs["run-1"] = {"status": "completed", "session_id": session}
        self.assertEqual(
            card().get("state"), "done", "nothing in flight behind a completed run is done"
        )

        # A run that ended without completing is never `done` over work that did not happen.
        for ended in ("failed", "interrupted", "cancelled", "error"):
            with self.subTest(ended=ended):
                runs["run-1"] = {"status": ended, "session_id": session}
                self.assertEqual(
                    card().get("state"), "stopped", f"a run that ended {ended} is stopped"
                )

        # A bot to-do nobody has tapped has no session to follow, so it carries no word at all.
        untapped = self.waiting(text="Book a table somewhere quiet", frames=32)
        self.assertNotIn("state", card(untapped), "nothing tapped yet has no session to follow")
        self.assertEqual(self.tap(untapped)["status"], 200)
        second = self.act(untapped)["session"]

        # The day read is opened often, so the host is asked once for the day's bot to-dos rather
        # than once per act.
        asked: List[set] = []

        def counting(adapter: Any, ids: set) -> List[Dict[str, Any]]:
            asked.append(set(ids))
            return []

        with mock.patch.object(outbox, "session_runs", counting):
            rows = self.get(key)["payload"]["entries"]
        self.assertEqual(len(asked), 1, "one ask, for the whole day")
        self.assertEqual(asked[0], {session, second}, "and it names every session the day holds")
        self.assertEqual(len(rows), 2, "both takes are on the day")

        # A host that can't answer leaves the act without a word rather than failing the day read.
        def gone(adapter: Any, ids: set) -> List[Dict[str, Any]]:
            raise RuntimeError("the run table is gone")

        with mock.patch.object(outbox, "session_runs", gone):
            answer = self.get(key)
        self.assertEqual(answer["status"], 200, "the day still reads")
        self.assertTrue(
            all(
                "state" not in act
                for row in answer["payload"]["entries"]
                for act in row["reading"]["acts"]
            ),
            "and every act is left without a word rather than a guess",
        )

        # The word is the read's, never the store's: the act written holds only what the tap left.
        conn = open_rows(self.path)
        try:
            stored = json.loads(
                conn.execute("SELECT reading FROM take WHERE id = ?", (entry_id,)).fetchone()[0]
            )
        finally:
            conn.close()
        self.assertNotIn("state", stored["acts"][0], "nothing about the session's state is stored")

    def test_a_held_question_reads_as_waiting_not_working(self) -> None:
        # Hermes never sets a question on the run's status: the run stays `running` and the question
        # is a pending control, which `sessions.prompts` is what reads. The card asks the same way
        # `/runs/live` does, so a question is a wait rather than work in progress.
        entry_id = self.waiting()
        self.assertEqual(self.tap(entry_id)["status"], 200)
        session = self.act(entry_id)["session"]
        found = takes.entry(self.path, entry_id)
        key = takes.day(found["at"], found["offset"])
        takes.adapter._run_statuses = {
            "run-1": {"run_id": "run-1", "status": "running", "session_id": session}
        }
        asked: List[Dict[str, str]] = []

        def prompts(adapter: Any, run_ids: Dict[str, str]) -> Dict[str, Dict[str, Any]]:
            asked.append(dict(run_ids))
            return {session: {"kind": "question", "count": 1}}

        with mock.patch.object(sessions, "prompts", prompts):
            drawn = [
                act
                for row in self.get(key)["payload"]["entries"]
                if row["id"] == entry_id
                for act in row["reading"]["acts"]
                if act["kind"] == "bot_todo"
            ][0]
        self.assertEqual(asked, [{session: "run-1"}], "the run's prompt is asked for its own run")
        self.assertEqual(drawn.get("state"), "waiting", "a held question waits on the reader")

    def test_a_finished_word_outlives_the_host_s_run_table(self) -> None:
        # The host keeps a finished run for an hour and then sweeps it. The work still finished, and
        # a terminal run never changes, so the word is kept on the act and answered after the sweep.
        entry_id = self.waiting()
        self.assertEqual(self.tap(entry_id)["status"], 200)
        session = self.act(entry_id)["session"]
        found = takes.entry(self.path, entry_id)
        key = takes.day(found["at"], found["offset"])

        def card() -> Dict[str, Any]:
            return [
                act
                for row in self.get(key)["payload"]["entries"]
                if row["id"] == entry_id
                for act in row["reading"]["acts"]
                if act["kind"] == "bot_todo"
            ][0]

        takes.adapter._run_statuses = {
            "run-1": {"run_id": "run-1", "status": "completed", "session_id": session}
        }
        self.assertEqual(card().get("state"), "done", "while the host remembers, the run is done")

        takes.adapter._run_statuses = {}
        self.assertEqual(
            card().get("state"), "done", "a day read after the sweep still answers the work finished"
        )

    def test_a_failed_run_after_a_completed_one_is_stopped(self) -> None:
        # A run book can carry neither stamp, and the newest run is the last the host lists. A
        # completed run earlier in the session must not beat the failed run after it.
        entry_id = self.waiting()
        self.assertEqual(self.tap(entry_id)["status"], 200)
        session = self.act(entry_id)["session"]
        found = takes.entry(self.path, entry_id)
        key = takes.day(found["at"], found["offset"])
        takes.adapter._run_statuses = {
            "run-1": {"status": "completed", "session_id": session},
            "run-2": {"status": "failed", "session_id": session},
        }
        drawn = [
            act
            for row in self.get(key)["payload"]["entries"]
            if row["id"] == entry_id
            for act in row["reading"]["acts"]
            if act["kind"] == "bot_todo"
        ][0]
        self.assertEqual(drawn.get("state"), "stopped", "the newest run is never done over a failure")

    def test_a_dismissed_bot_to_do_starts_nothing(self) -> None:
        entry_id = self.waiting()

        answer = self.tap(entry_id, "dismiss")
        self.assertEqual(answer["status"], 200)
        dismissed = self.act(entry_id)
        self.assertFalse(dismissed["waiting"], "the proposal is put down")
        self.assertTrue(dismissed["dismissed"], "and the entry says it was")
        self.assertNotIn("session", dismissed, "nothing was started")
        self.assertEqual(self.posts, [], "and no run was posted")
        self.assertIsNone(
            chats.one(self.path, takes.session_of(entry_id, 0)), "and no session was minted"
        )
        self.assertEqual(
            self.tap(entry_id)["status"], 409, "a dismissed bot to-do cannot be started later"
        )

    def test_a_post_that_fails_leaves_the_bot_to_do_waiting(self) -> None:
        entry_id = self.waiting()

        async def failing(*args: Any, **kwargs: Any) -> Dict[str, Any]:
            raise outbox.StartError("The API server refused the run.", True)

        with mock.patch.object(outbox, "post", failing):
            with self.assertRaises(outbox.StartError):
                self.tap(entry_id)

        held = self.act(entry_id)
        self.assertTrue(held["waiting"], "a post that failed un-spends the act, as a mission's is")
        self.assertNotIn("session", held, "and keeps no session it never started")

        answer = self.tap(entry_id)
        self.assertEqual(answer["status"], 200, "a later tap spends it")
        self.assertEqual(len(self.posts), 1, "one run, from the tap that worked")
        self.assertEqual(
            self.act(entry_id)["session"],
            self.posts[0]["body"]["session_id"],
            "on the one session the take's act names",
        )


class RunStartedTest(unittest.TestCase):
    """The clock a session's newest run is read by: a stamp the run doesn't carry falls through."""

    def test_a_missing_stamp_falls_through_to_the_one_the_run_carries(self) -> None:
        self.assertEqual(
            takes._run_started({"updated_at": 1750000000}),
            1750000000.0,
            "a run with no created_at is placed by the stamp it does carry",
        )
        self.assertEqual(
            takes._run_started({"created_at": "yesterday", "updated_at": 7}),
            7.0,
            "and one whose stamp is words falls through too",
        )
        self.assertEqual(takes._run_started({"created_at": 3, "updated_at": 7}), 3.0)
        self.assertEqual(takes._run_started({}), 0.0, "a run with neither counts as the oldest")


class WriteActTest(unittest.TestCase):
    """One act of a reading, written where its caller says it stands."""

    def test_an_act_the_reading_no_longer_holds_is_a_refusal_not_a_silent_success(self) -> None:
        conn = mock.Mock()
        reading = {"title": "T", "gist": "G", "acts": [{"kind": "note", "text": "One"}]}
        with self.assertRaises(takes.TakeError):
            takes._write_act(conn, "take-1", reading, 3, state="added")
        self.assertEqual(conn.execute.call_count, 0, "nothing is written for an act that is gone")


if __name__ == "__main__":
    unittest.main()
