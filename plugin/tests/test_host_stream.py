"""The one change stream a host serves for every profile it runs.

A host on thirty profiles used to need thirty streams, which exceeds the WebView's six connections.
`GET /api/plugins/gots/host/events` opens once with the default profile's key and carries every
served profile's content-free change notices, each frame naming its profile slug, cursor and optional
session id, with one opaque `since` token holding one cursor per profile (ADR 0369).

Run: python3 -m unittest plugin.tests.test_host_stream -v
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import sys
import unittest
from pathlib import Path
from types import ModuleType
from typing import Any, Dict, List, Tuple
from unittest import mock

import plugin
from plugin import events, link, push, stream
from plugin.store import connect, db_path
from plugin.tests._helpers import FakeWeb, RouteAdapter, route, temp_hermes_home, wire

HOST_EVENTS = plugin.PREFIX + "/host/events"


class FakeTitleStore:
    """The slice of a Hermes session store the title watcher asks."""

    def get_session_title(self, session_id: str) -> Any:
        return None


class FakeTransport:
    def __init__(self) -> None:
        self.closing = False

    def is_closing(self) -> bool:
        return self.closing


class RecordingResponse:
    """An SSE response that keeps every frame the host stream writes."""

    made: List["RecordingResponse"] = []

    def __init__(self, *, status: int = 200, headers: Any = None, **extra: Any) -> None:
        self.status = status
        self.headers = dict(headers or {})
        self.body = bytearray()
        self.prepared = False
        RecordingResponse.made.append(self)

    async def prepare(self, request: Any) -> None:
        self.prepared = True

    async def write(self, data: bytes) -> int:
        self.body.extend(data)
        return len(data)

    def frames(self) -> List[Tuple[str, Dict[str, Any]]]:
        frames: List[Tuple[str, Dict[str, Any]]] = []
        for block in self.body.decode("utf-8").split("\n\n"):
            event = None
            payload = None
            for line in block.strip().splitlines():
                if line.startswith("event: "):
                    event = line[len("event: "):]
                elif line.startswith("data: "):
                    payload = json.loads(line[len("data: "):])
            if event is not None:
                frames.append((event, payload))
        return frames


class HostStream(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.root = temp_hermes_home(self)
        (self.root / "profiles").mkdir(exist_ok=True)
        self.adapter = RouteAdapter()
        self.adapter.session_db = FakeTitleStore()
        self.app = wire(self, self.adapter)
        RecordingResponse.made = []
        self.responses = RecordingResponse.made
        self.stream_tasks: List[asyncio.Task] = []
        self.watch_tasks: List[asyncio.Task] = []
        self.watch_calls: List[Tuple[str, Path, Path]] = []
        self.cron_seen: List[str] = []

        for name, value in (
            ("TICK_SECONDS", 0.02),
            ("PING_SECONDS", 9999),
            ("CRON_SECONDS", 9999),
            ("_profile_watchers", {}),
        ):
            patcher = mock.patch.object(stream, name, value, create=True)
            patcher.start()
            self.addCleanup(patcher.stop)

        async def cron_mark(path: Path) -> Any:
            self.cron_seen.append(str(path))
            return None

        def fake_titles(path: Path, db: Any, home: Path) -> asyncio.Task:
            self.watch_calls.append(("titles", path, home))
            task = asyncio.ensure_future(asyncio.sleep(9999))
            self.watch_tasks.append(task)
            return task

        def fake_config(path: Path, home: Path) -> asyncio.Task:
            self.watch_calls.append(("config", path, home))
            task = asyncio.ensure_future(asyncio.sleep(9999))
            self.watch_tasks.append(task)
            return task

        for target, name, value in (
            (stream, "cron_mark", cron_mark),
            (stream, "watch_titles", fake_titles),
            (stream, "watch_config", fake_config),
            (FakeWeb, "StreamResponse", RecordingResponse),
        ):
            patcher = mock.patch.object(target, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.addAsyncCleanup(self.stop)

    def make_profile(self, name: str) -> Path:
        home = self.root / "profiles" / name
        home.mkdir(parents=True, exist_ok=True)
        return home

    def served(self, *homes: Path) -> None:
        patcher = mock.patch.object(link, "served_homes", return_value=list(homes))
        patcher.start()
        self.addCleanup(patcher.stop)

    def request(
        self,
        *,
        since: Any = None,
        device: str = "phone-1",
        match: Any = None,
    ) -> Any:
        request = FakeWeb.Request()
        request.query = {}
        if since is not None:
            request.query["since"] = since
        if device is not None:
            request.query["device"] = device
        request.headers = {}
        request.match_info = dict(match or {})
        request.transport = FakeTransport()
        return request

    async def until(self, done, what: str) -> None:
        for _ in range(500):
            if done():
                return
            await asyncio.sleep(0.01)
        for task in self.stream_tasks:
            if task.done() and not task.cancelled() and task.exception() is not None:
                self.fail(f"{what}: the stream failed with {task.exception()!r}")
        self.fail(what)

    async def stop(self) -> None:
        for task in [*self.stream_tasks, *self.watch_tasks]:
            task.cancel()
        await asyncio.gather(*self.stream_tasks, *self.watch_tasks, return_exceptions=True)

    async def open_stream(
        self, since: Any = None, device: str = "phone-1"
    ) -> Tuple[RecordingResponse, Any, asyncio.Task]:
        handler = route(self.app, HOST_EVENTS, "GET")
        request = self.request(since=since, device=device)
        before = len(self.responses)
        task = asyncio.ensure_future(handler(request))
        self.stream_tasks.append(task)
        await self.until(
            lambda: len(self.responses) > before
            and any(name == "hello" for name, _ in self.responses[-1].frames()),
            "the host stream never said hello",
        )
        return self.responses[-1], request, task

    async def test_host_stream_carries_each_served_profile(self) -> None:
        alpha = self.make_profile("alpha")
        beta = self.make_profile("beta")
        homes = (self.root, alpha, beta)
        self.served(*homes)

        response, _request, _task = await self.open_stream()
        frames = response.frames()
        self.assertEqual(frames[0][0], "hello")
        hello = frames[0][1]
        self.assertEqual(hello["profiles"], ["default", "alpha", "beta"])
        self.assertEqual(set(hello["cursors"]), {"default", "alpha", "beta"})
        self.assertIsInstance(hello["since"], str)
        self.assertTrue(hello["since"])

        expected = [(db_path(home), home) for home in homes]
        self.assertEqual(
            [(path, home) for kind, path, home in self.watch_calls if kind == "titles"],
            expected,
            "each served home starts a title check",
        )
        self.assertEqual(
            [(path, home) for kind, path, home in self.watch_calls if kind == "config"],
            expected,
            "each served home starts a settings check",
        )
        self.assertEqual(
            sorted(self.cron_seen),
            sorted(str(db_path(home)) for home in homes),
            "each served home checks cron",
        )
        await self.until(
            lambda: all(push._on_screen(db_path(home), "phone-1") for home in homes),
            "the device was never marked watching every covered profile",
        )

        events.note("projects", path=db_path(self.root), force=True)
        events.note("session", "session_alpha", path=db_path(alpha), force=True)
        events.note("runs", "run_beta", path=db_path(beta), force=True)
        await self.until(
            lambda: {"projects", "session", "runs"} <= {name for name, _ in response.frames()},
            "the host stream never carried every served profile",
        )
        by_kind = {
            name: data
            for name, data in response.frames()
            if name in {"projects", "session", "runs"}
        }
        self.assertEqual(by_kind["projects"]["profile"], "default")
        self.assertNotIn("session_id", by_kind["projects"])
        self.assertEqual(by_kind["projects"]["cursor"], 1)
        self.assertEqual(by_kind["session"]["profile"], "alpha")
        self.assertEqual(by_kind["session"]["session_id"], "session_alpha")
        self.assertEqual(by_kind["session"]["cursor"], 1)
        self.assertEqual(by_kind["runs"]["profile"], "beta")
        self.assertEqual(by_kind["runs"]["session_id"], "run_beta")
        self.assertEqual(by_kind["runs"]["cursor"], 1)
        for name in ("projects", "session", "runs"):
            self.assertIsInstance(by_kind[name]["since"], str)

    async def test_host_stream_refuses_a_named_profile(self) -> None:
        alpha = self.make_profile("alpha")
        self.served(self.root, alpha)
        handler = route(self.app, HOST_EVENTS, "GET")
        self.assertFalse(getattr(handler, "gots_mirror", True), "the host stream is not mirrored")

        named = await handler(self.request(match={"profile": "alpha"}))
        self.assertEqual(named["status"], 403)
        self.assertIn("default profile", named["payload"]["error"]["message"])

        mirrored = [
            (path, refuse)
            for _method, path, refuse in self.app.router.added
            if "/p/{profile}/host/" in path
        ]
        self.assertTrue(mirrored, "a /p/<profile>/host path answers rather than 404s")
        for path, refuse in mirrored:
            answer = await refuse(self.request(match={"profile": "alpha", "rest": "events"}))
            self.assertEqual(answer["status"], 403, path)

        info_handler = route(self.app, plugin.PREFIX + "/info", "GET")
        info = await info_handler(self.request())
        self.assertIn("host_events", info["payload"]["features"])

        constants = ModuleType("hermes_constants")
        setattr(constants, "get_hermes_home", lambda: str(alpha))
        with mock.patch.dict(sys.modules, {"hermes_constants": constants}):
            refused = await handler(self.request())
            self.assertEqual(refused["status"], 403, "a non-default store serves no host stream")
            named_info = await info_handler(self.request())
            self.assertNotIn("host_events", named_info["payload"]["features"])

    async def test_host_stream_resumes_each_profile_and_resets_only_the_pruned_one(self) -> None:
        p1 = self.make_profile("p1")
        p2 = self.make_profile("p2")
        p3 = self.make_profile("p3")
        self.served(self.root, p1, p2, p3)

        first, _request, first_task = await self.open_stream()
        token = first.frames()[0][1]["since"]
        self.assertIsInstance(token, str)
        first_task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await first_task

        events.note("chats", path=db_path(p1), force=True)
        events.note("chats", path=db_path(p1), force=True)
        events.note("chats", path=db_path(p1), force=True)
        events.note("projects", path=db_path(p2), force=True)
        events.note("runs", "run_three", path=db_path(p3), force=True)
        conn = connect(db_path(p1))
        try:
            conn.execute("DELETE FROM events WHERE id < (SELECT MAX(id) FROM events)")
        finally:
            conn.close()

        second, _request, _task = await self.open_stream(since=token)
        await self.until(
            lambda: any(name == "reset" for name, _ in second.frames())
            and any(name == "projects" for name, _ in second.frames())
            and any(name == "runs" for name, _ in second.frames()),
            "the resumed host stream never reset the pruned profile and caught up the rest",
        )
        frames = second.frames()
        resets = [data for name, data in frames if name == "reset"]
        self.assertEqual(len(resets), 1, "only the profile that fell out of its table resets")
        self.assertEqual(resets[0]["profile"], "p1")
        self.assertEqual(resets[0]["cursor"], 3)
        self.assertEqual([data for name, data in frames if name == "chats"], [])
        projects = [data for name, data in frames if name == "projects"]
        self.assertEqual(len(projects), 1)
        self.assertEqual(projects[0]["profile"], "p2")
        self.assertEqual(projects[0]["cursor"], 1)
        runs = [data for name, data in frames if name == "runs"]
        self.assertEqual(len(runs), 1)
        self.assertEqual(runs[0]["profile"], "p3")
        self.assertEqual(runs[0]["session_id"], "run_three")
        self.assertEqual(runs[0]["cursor"], 1)

    async def test_a_slow_profile_does_not_hold_up_a_healthy_sibling(self) -> None:
        alpha = self.make_profile("alpha")
        self.served(self.root, alpha)
        alpha_path = db_path(alpha)
        real_read_since = events.read_since

        def read_since(path, cursor):
            if str(path) == str(alpha_path):
                import time

                time.sleep(1.5)
            return real_read_since(path, cursor)

        with mock.patch.object(events, "read_since", read_since):
            response, _request, _task = await self.open_stream()
            events.note("projects", path=db_path(self.root), force=True)
            await self.until(
                lambda: any(name == "projects" for name, _ in response.frames()),
                "a healthy profile's frame waited on a slow sibling profile",
            )
            projects = [data for name, data in response.frames() if name == "projects"]
            self.assertEqual(projects[0]["profile"], "default")

    async def test_reconnect_reuses_started_watchers_without_reopening_stores(self) -> None:
        alpha = self.make_profile("alpha")
        homes = (self.root, alpha)
        self.served(*homes)
        opened = []
        real_open = stream.host_sessions.open_async

        async def count_open(adapter):
            opened.append(adapter)
            return await real_open(adapter)

        with mock.patch.object(stream.host_sessions, "open_async", count_open):
            first, _request, first_task = await self.open_stream()
            self.assertTrue(any(name == "hello" for name, _ in first.frames()))
            first_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await first_task
            calls = len(self.watch_calls)
            opened_before = len(opened)
            second, _request, _task = await self.open_stream()
            self.assertTrue(any(name == "hello" for name, _ in second.frames()))
            await asyncio.sleep(0.05)
            self.assertEqual(len(self.watch_calls), calls, "watchers already run for every home")
            self.assertEqual(len(opened), opened_before, "no store is reopened for running watchers")


if __name__ == "__main__":
    unittest.main()
