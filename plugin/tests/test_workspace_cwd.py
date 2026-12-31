"""A code session's worktree is the cwd on its Hermes session row.

Hermes 1.0.6 hands plugins a storage handle through ``_ensure_store_async`` instead of the old
session store lookup. The row has to carry the worktree so Hermes groups the session under its
project and the project's own reads see it.

Run: python3 -m unittest plugin.tests.test_workspace_cwd -v
"""

from __future__ import annotations

import asyncio
import unittest
from types import SimpleNamespace
from unittest import mock

import plugin
from plugin import sessions
from plugin.store import db_path
from plugin.tests._helpers import FakeWeb, route, temp_hermes_home, wire


class SessionsRepo:
    """The slice of Hermes's current session repository the plugin writes."""

    def __init__(self) -> None:
        self.rows: dict = {}

    def update_cwd(self, session_id, cwd, git_branch=None, git_repo_root=None, *, replace_git_meta=False):
        row = self.rows.get(session_id)
        if row is None or not cwd:
            return None
        row["cwd"] = cwd
        row["git_branch"] = git_branch
        row["git_repo_root"] = git_repo_root
        row["git_metadata_generation"] = row.get("git_metadata_generation", 0) + 1
        return row["git_metadata_generation"]


class CurrentStore:
    """A Hermes 1.0.6 storage handle, without the retired session store method."""

    def __init__(self, home) -> None:
        self.sessions = SessionsRepo()
        self.scope = SimpleNamespace(profile_dir=home)


class CurrentAdapter:
    """The API server adapter as Hermes 1.0.6 builds it: only the storage interface."""

    def __init__(self, store) -> None:
        self._store = store
        self.asked = 0

    def _check_auth(self, request):
        return None

    async def _ensure_store_async(self):
        self.asked += 1
        return self._store

    def _ensure_store(self):
        self.asked += 1
        return self._store


class WorkspaceStampTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.store = CurrentStore(self.home)
        self.store.sessions.rows["gots-1"] = {"title": "Fix the stamp", "cwd": None}
        self.adapter = CurrentAdapter(self.store)
        self.app = wire(self, self.adapter)
        self.record = {
            "session_id": "gots-1",
            "project_id": "p1",
            "repo_root": "/work/repo",
            "path": "/work/repo/.worktrees/swift-waffle-60b1",
            "branch": "hermes/swift-waffle-60b1",
            "mode": "auto",
            "plan_pending": 0,
            "created_at": 1,
            "repos": [],
            "plan_file": None,
            "files_dir": "/work/repo/files/swift-waffle-60b1",
            "task": None,
        }
        for patcher in (
            mock.patch.object(sessions, "ensure", return_value=self.record),
            mock.patch.object(sessions, "apply_cwd"),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)

    def test_the_workspace_route_stamps_the_worktree_cwd(self) -> None:
        request = FakeWeb.Request()
        request.match_info = {"session_id": "gots-1"}
        request.headers = {}
        request.json = mock.AsyncMock(return_value={"project_id": "p1"})
        answer = asyncio.run(
            route(self.app, plugin.PREFIX + "/sessions/{session_id}/workspace", "POST")(request)
        )
        self.assertEqual(answer["status"], 200)
        row = self.store.sessions.rows["gots-1"]
        self.assertEqual(row["cwd"], self.record["path"])
        self.assertEqual(row["git_branch"], self.record["branch"])
        self.assertEqual(row["git_repo_root"], self.record["repo_root"])

    def test_the_turn_end_hook_stamps_the_worktree_cwd(self) -> None:
        path = db_path(self.home)
        sessions._upsert(
            path,
            "gots-1",
            "p1",
            [
                {
                    "name": "o/repo",
                    "repo_root": self.record["repo_root"],
                    "path": self.record["path"],
                    "branch": self.record["branch"],
                }
            ],
            "auto",
            None,
        )
        sessions.after_run(session_id="gots-1", completed=True)
        row = self.store.sessions.rows["gots-1"]
        self.assertEqual(row["cwd"], self.record["path"])

    def test_the_turn_start_hook_stamps_the_worktree_cwd(self) -> None:
        path = db_path(self.home)
        sessions._upsert(
            path,
            "gots-1",
            "p1",
            [
                {
                    "name": "o/repo",
                    "repo_root": self.record["repo_root"],
                    "path": self.record["path"],
                    "branch": self.record["branch"],
                }
            ],
            "auto",
            None,
        )
        sessions.before_llm(session_id="gots-1")
        row = self.store.sessions.rows["gots-1"]
        self.assertEqual(row["cwd"], self.record["path"])
