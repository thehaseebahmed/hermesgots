"""Every route and hook that asks Hermes for a session store works on Hermes 1.0.6.

These call the wired routes against an adapter that only exposes ``_ensure_store_async`` and
``_ensure_store``, the shape Hermes 1.0.6's API server builds. The wrapper carries the current
store's repositories to the plugin's readers and writers.

Run: python3 -m unittest plugin.tests.test_host_sessions_callers -v
"""

from __future__ import annotations

import asyncio
import json
import sys
import types
import unittest
from types import SimpleNamespace
from unittest import mock

import plugin
from plugin import cleanup, context, outbox
from plugin.store import connect, db_path
from plugin.tests._helpers import FakeWeb, route, stub_projects_db, temp_hermes_home, wire
from plugin.tests.test_host_sessions import CurrentAdapter, CurrentStore


def asked_todo() -> dict:
    return {
        "role": "assistant",
        "tool_calls": [{"id": "c1", "function": {"name": "todo_list", "arguments": "{}"}}],
    }


def answered_todo() -> dict:
    return {
        "role": "tool",
        "tool_call_id": "c1",
        "content": json.dumps(
            {"revision": 2, "todos": [{"id": "1", "content": "ship the fix", "status": "in_progress"}]}
        ),
    }


class CallerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.store = CurrentStore(self.home)
        self.adapter = CurrentAdapter(self.store)
        self.app = wire(self, self.adapter)

    def call(self, path: str, method: str = "GET", body=None, **match):
        request = FakeWeb.Request()
        request.match_info = dict(match)
        request.headers = {}
        request.query = {}
        request.json = mock.AsyncMock(return_value=body)
        return asyncio.run(route(self.app, plugin.PREFIX + path, method)(request))

    def test_session_todos_follows_compression_on_the_current_store(self) -> None:
        self.store.lineage.targets["gots-parent"] = "gots-child"
        self.store.messages.rows["gots-child"] = [asked_todo(), answered_todo()]
        answer = self.call("/sessions/{session_id}/todos", session_id="gots-parent")
        self.assertEqual(answer["status"], 200)
        self.assertEqual(answer["payload"]["session_id"], "gots-child")
        self.assertEqual(answer["payload"]["todos"][0]["content"], "ship the fix")

    def test_session_context_follows_compression_on_the_current_store(self) -> None:
        self.store.lineage.targets["gots-parent"] = "gots-child"
        context.record(
            platform="api_server",
            session_id="gots-child",
            usage={"prompt_tokens": 1200, "output_tokens": 30},
            context_length=200_000,
            model="m",
            provider="p",
        )
        answer = self.call("/sessions/{session_id}/context", session_id="gots-parent")
        self.assertEqual(answer["status"], 200)
        self.assertEqual(answer["payload"]["session_id"], "gots-child")
        self.assertEqual(answer["payload"]["prompt_tokens"], 1200)

    def test_projects_last_active_reads_the_current_store_cwds(self) -> None:
        connect(db_path(self.home)).close()
        (self.home / "projects.db").write_bytes(b"")
        folder = self.home / "repo"
        folder.mkdir()
        project = SimpleNamespace(
            id="p1",
            slug="p1",
            name="Repo",
            description=None,
            created_at=1,
            archived=False,
            agents=(),
            folders=[SimpleNamespace(path=str(folder), label="Repo", is_primary=True)],
        )
        self.store.sessions.cwds = (SimpleNamespace(cwd=str(folder), sessions=1, last_active=42.0),)
        with stub_projects_db([project]):
            answer = self.call("/projects")
        self.assertEqual(answer["status"], 200)
        rows = answer["payload"]["projects"]
        self.assertEqual(rows[0]["id"], "p1")
        self.assertEqual(rows[0]["last_active"], 42.0)

    def test_outbox_resolves_the_live_tip_on_the_current_store(self) -> None:
        self.store.lineage.targets["gots-1"] = "gots-2"
        ids = asyncio.run(outbox.session_ids(self.adapter, "gots-1"))
        self.assertEqual(ids, {"gots-1", "gots-2"})

    def test_cleanup_delete_uses_the_current_store(self) -> None:
        path = db_path(self.home)
        connect(path).close()
        removed = []
        media = types.ModuleType("gateway.session_ingress_media")
        media.native_inputs_root = lambda: self.home / "media"
        gateway = types.ModuleType("gateway")
        gateway.__path__ = []
        retention = types.ModuleType("session_retention")
        retention.after_sessions_removed = lambda *args, **kwargs: removed.append((args, kwargs))
        with mock.patch.dict(
            sys.modules,
            {
                "gateway": gateway,
                "gateway.session_ingress_media": media,
                "session_retention": retention,
            },
        ):
            cleanup.end_session(
                path, "chat-1", "gots-1", self.home, plugin.host_sessions.open_sync(self.adapter)
            )
        self.assertEqual(self.store.sessions.deleted, [("gots-1", True, str(self.home / "media"))])
        self.assertEqual(removed[0][0][0], self.store)
