"""The session-store wrapper keeps every Gots caller on Hermes 1.0.6's storage handle.

Hermes 1.0.6 exposes the store through ``_ensure_store_async`` / ``_ensure_store`` and its
repositories. Callers still pass a single store object around, so the wrapper in
``plugin.host_sessions`` adapts that object without the callers knowing which host generation they
run on.

Run: python3 -m unittest plugin.tests.test_host_sessions -v
"""

from __future__ import annotations

import sys
import types
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from plugin import host_sessions


class CurrentMessages:
    """Hermes's current message repository, as far as Gots reads it."""

    def __init__(self, rows=None) -> None:
        self.rows = rows or {}
        self.requests = []

    def read_conversation(self, session_id, request=None):
        self.requests.append((session_id, request))
        return [
            SimpleNamespace(as_openai_message=lambda row=row: dict(row))
            for row in self.rows.get(session_id, [])
        ]


class CurrentLineage:
    def __init__(self, targets=None) -> None:
        self.targets = targets or {}
        self.asked = []

    def resolve_resume_target(self, session_id):
        self.asked.append(session_id)
        return self.targets.get(session_id, session_id)


class CurrentSessions:
    def __init__(self) -> None:
        self.rows = {}
        self.cwds = ()
        self.deleted = []

    def update_cwd(self, session_id, cwd, git_branch=None, git_repo_root=None, *, replace_git_meta=False):
        row = self.rows.get(session_id)
        if row is None:
            return None
        row.update(cwd=cwd, git_branch=git_branch, git_repo_root=git_repo_root)
        return 1

    def get(self, session_id):
        return self.rows.get(session_id)

    def get_title(self, session_id):
        row = self.rows.get(session_id)
        return getattr(row, "title", None) if row is not None else None

    def distinct_session_cwds(self, *, include_archived=False):
        return self.cwds

    def delete(self, session_id, *, refuse_guarded=False, media_root=""):
        self.deleted.append((session_id, refuse_guarded, media_root))
        self.rows.pop(session_id, None)
        return (session_id,)


class CurrentStore:
    def __init__(self, home=None) -> None:
        self.sessions = CurrentSessions()
        self.messages = CurrentMessages()
        self.lineage = CurrentLineage()
        self.scope = SimpleNamespace(profile_dir=home or Path("/tmp"))


class CurrentAdapter:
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


class LegacyDb:
    """An older SessionDB's methods, as the plugin called them before Hermes 1.0.6."""

    def __init__(self) -> None:
        self.deleted = []
        self.history = []
        self.title = "old title"

    def get_messages_as_conversation(self, session_id, include_ancestors=False):
        return self.history

    def resolve_resume_session_id(self, session_id):
        return "legacy-" + session_id

    def get_session_title(self, session_id):
        return self.title

    def delete_session(self, session_id):
        self.deleted.append(session_id)

    def distinct_session_cwds(self, include_archived=False):
        return [{"cwd": "/old", "sessions": 1, "last_active": 2.0}]


class OpenTests(unittest.IsolatedAsyncioTestCase):
    async def test_the_current_store_wins_when_the_old_lookup_is_absent(self) -> None:
        store = CurrentStore()
        store.sessions.rows["s1"] = {"cwd": None}
        adapter = CurrentAdapter(store)
        opened = await host_sessions.open_async(adapter)
        self.assertIsInstance(opened, host_sessions.SessionStore)
        self.assertEqual(adapter.asked, 1)
        self.assertTrue(opened.update_cwd("s1", "/work", "hermes/s1", "/repo"))

    def test_a_hook_reads_the_current_store_through_ensure_store(self) -> None:
        store = CurrentStore()
        adapter = CurrentAdapter(store)
        opened = host_sessions.open_sync(adapter)
        self.assertIsNotNone(opened)
        self.assertEqual(adapter.asked, 1)

    def test_an_old_host_falls_back_to_the_session_db_override(self) -> None:
        legacy = LegacyDb()
        adapter = SimpleNamespace(_session_db=legacy)
        opened = host_sessions.open_sync(adapter)
        self.assertEqual(opened.get_session_title("s1"), "old title")
        opened.delete_session("s1")
        self.assertEqual(legacy.deleted, ["s1"])


class WrapperTests(unittest.TestCase):
    def setUp(self) -> None:
        self.store = CurrentStore()
        self.wrapped = host_sessions.SessionStore(self.store)

    def test_update_cwd_writes_through_the_session_repository(self) -> None:
        self.store.sessions.rows["s1"] = {"cwd": None}
        self.assertTrue(self.wrapped.update_cwd("s1", "/work/tree", "hermes/s1", "/work/repo"))
        self.assertEqual(
            self.store.sessions.rows["s1"],
            {"cwd": "/work/tree", "git_branch": "hermes/s1", "git_repo_root": "/work/repo"},
        )

    def test_resolve_resume_session_id_follows_compression(self) -> None:
        self.store.lineage.targets["parent"] = "child"
        self.assertEqual(self.wrapped.resolve_resume_session_id("parent"), "child")
        self.assertEqual(self.store.lineage.asked, ["parent"])
        self.assertEqual(self.wrapped.resolve_resume_session_id("plain"), "plain")

    def test_get_session_title_reads_the_current_row(self) -> None:
        self.store.sessions.rows["s1"] = SimpleNamespace(title="Fix the stamp")
        self.assertEqual(self.wrapped.get_session_title("s1"), "Fix the stamp")
        self.assertIsNone(host_sessions.SessionStore(CurrentStore()).get_session_title("s1"))

    def test_messages_include_ancestors_through_the_current_repository(self) -> None:
        self.store.messages.rows["s1"] = [
            {"role": "user", "content": "hi"},
            {"role": "assistant", "content": "hello"},
        ]
        messages_mod = types.ModuleType("persistence.conversation.messages")

        class ConversationRequest:
            def __init__(self, include_lineage=False):
                self.include_lineage = include_lineage

        messages_mod.ConversationRequest = ConversationRequest
        persistence = types.ModuleType("persistence")
        persistence.__path__ = []
        conversation = types.ModuleType("persistence.conversation")
        conversation.__path__ = []
        with mock.patch.dict(
            sys.modules,
            {
                "persistence": persistence,
                "persistence.conversation": conversation,
                "persistence.conversation.messages": messages_mod,
            },
        ):
            rows = self.wrapped.get_messages_as_conversation("s1", include_ancestors=True)
        self.assertEqual(rows[1]["content"], "hello")
        session_id, request = self.store.messages.requests[-1]
        self.assertEqual(session_id, "s1")
        self.assertTrue(request.include_lineage)

    def test_distinct_session_cwds_become_plain_rows(self) -> None:
        self.store.sessions.cwds = (
            SimpleNamespace(cwd="/work/a", sessions=2, last_active=9.0),
            {"cwd": "/work/b", "sessions": 1, "last_active": 4.0},
        )
        self.assertEqual(
            self.wrapped.distinct_session_cwds(),
            [
                {"cwd": "/work/a", "sessions": 2, "last_active": 9.0},
                {"cwd": "/work/b", "sessions": 1, "last_active": 4.0},
            ],
        )

    def test_delete_session_uses_the_current_store_and_post_delete_hook(self) -> None:
        removed = []
        media = types.ModuleType("gateway.session_ingress_media")
        media.native_inputs_root = lambda: Path("/tmp/media")
        gateway = types.ModuleType("gateway")
        gateway.__path__ = []
        retention = types.ModuleType("session_retention")

        def after_sessions_removed(store, profile_dir, ids, *, reason, primary=None, sessions_dir=None):
            removed.append((store, profile_dir, ids, reason, primary, sessions_dir))

        retention.after_sessions_removed = after_sessions_removed
        with mock.patch.dict(
            sys.modules,
            {
                "gateway": gateway,
                "gateway.session_ingress_media": media,
                "session_retention": retention,
            },
        ):
            self.assertTrue(self.wrapped.delete_session("s1"))
        self.assertEqual(self.store.sessions.deleted, [("s1", True, "/tmp/media")])
        self.assertEqual(removed[0][2], ("s1",))
        self.assertEqual(removed[0][3], "delete")

    def test_legacy_delete_and_reads_stay_on_an_old_host(self) -> None:
        legacy = LegacyDb()
        legacy.history = [{"role": "user", "content": "hi"}]
        wrapped = host_sessions.SessionStore(legacy)
        self.assertEqual(wrapped.get_messages_as_conversation("s1", include_ancestors=True), legacy.history)
        self.assertEqual(wrapped.resolve_resume_session_id("s1"), "legacy-s1")
        self.assertEqual(wrapped.distinct_session_cwds()[0]["cwd"], "/old")
        wrapped.delete_session("s1")
        self.assertEqual(legacy.deleted, ["s1"])

    def test_update_cwd_still_writes_through_a_legacy_execute_write(self) -> None:
        writes = []

        def execute_write(run):
            class Cursor:
                rowcount = 1

            class Conn:
                def execute(self, sql, params):
                    writes.append((sql, params))
                    return Cursor()

            return run(Conn())

        wrapped = host_sessions.SessionStore(SimpleNamespace(_execute_write=execute_write))
        self.assertTrue(wrapped.update_cwd("s1", "/work", "hermes/s1", "/repo"))
        self.assertIn("UPDATE sessions SET cwd = ?", writes[0][0])
        self.assertEqual(writes[0][1], ("/work", "hermes/s1", "/repo", "s1"))
