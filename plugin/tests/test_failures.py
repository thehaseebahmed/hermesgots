"""What a chat's last failed turn ended with, and who is told about it.

Hermes closes a turn it gave up on with one notice in the transcript for every failure, and keeps
the provider's own words out of it: the words ride the run's ending, which only the device watching
the run sees. The turn's own end keeps them here, so a second device — or this one the next morning
— reads the reason rather than the notice.

Run: python3 -m unittest plugin.tests.test_failures -v
"""

from __future__ import annotations

import asyncio
import sqlite3
import tempfile
import unittest
from pathlib import Path
from typing import Any, Dict
from unittest import mock

import plugin
from plugin import failures, sessions
from plugin.store import db_path
from plugin.tests._helpers import FakeWeb, RouteAdapter, route, temp_hermes_home, wire


class FakeAdapter:
    """Stands in for the API server: its pollable run statuses are all this reads."""

    def __init__(self, *runs: Dict[str, Any]) -> None:
        self._run_statuses = {run["run_id"]: run for run in runs}


def run(status: str = "failed", error: Any = "Provider refused the key.", **extra: Any) -> Dict[str, Any]:
    return {"run_id": extra.pop("run_id", "run_1"), "status": status, "error": error, **extra}


class ReasonOf(unittest.TestCase):
    def test_the_newest_failed_run_of_the_session_says_why(self):
        adapter = FakeAdapter(
            run(run_id="run_1", session_id="s", updated_at=100, error="Old reason."),
            run(run_id="run_2", session_id="s", updated_at=200, error="Usage is spent."),
        )
        self.assertEqual(failures.reason_of(adapter, "s"), ("Usage is spent.", 200))

    def test_a_run_that_finished_says_nothing(self):
        adapter = FakeAdapter(run(status="completed", session_id="s", updated_at=200))
        self.assertIsNone(failures.reason_of(adapter, "s"))

    def test_a_failure_with_no_words_is_left_to_the_notice(self):
        adapter = FakeAdapter(run(session_id="s", updated_at=200, error="agent run failed"))
        self.assertIsNone(failures.reason_of(adapter, "s"))

    def test_a_failure_that_is_not_a_string_is_left_to_the_notice(self):
        adapter = FakeAdapter(run(session_id="s", updated_at=200, error={"code": "bad_key"}))
        self.assertIsNone(failures.reason_of(adapter, "s"))

    def test_another_sessions_run_is_not_mine(self):
        adapter = FakeAdapter(run(session_id="other", updated_at=200))
        self.assertIsNone(failures.reason_of(adapter, "s"))

    def test_an_adapter_without_run_statuses_answers_nothing(self):
        self.assertIsNone(failures.reason_of(object(), "s"))


class Store(unittest.TestCase):
    def setUp(self):
        self.home = Path(tempfile.mkdtemp())

    def test_a_failure_reads_back(self):
        path = self.home / "gots.db"
        failures.write(path, "s", "Usage is spent.", 1_800_000_000)
        self.assertEqual(
            failures.read(path, "s"),
            {
                "text": "Usage is spent.",
                "at": 1_800_000_000,
                "failure_class": None,
                "failure_retryable": None,
                "failure_resets_at": None,
                "failure_attempts": None,
            },
        )

    def test_the_classified_fields_read_back_beside_the_words(self):
        path = self.home / "gots.db"
        failures.write(
            path,
            "s",
            "429 from the provider",
            1_800_000_000,
            {
                "failure_class": "rate_limit",
                "failure_retryable": True,
                "failure_resets_at": 1_800_000_720,
                "failure_attempts": 3,
            },
        )
        found = failures.read(path, "s")
        self.assertEqual(found["text"], "429 from the provider")
        self.assertEqual(found["failure_class"], "rate_limit")
        self.assertIs(found["failure_retryable"], True)
        self.assertEqual(found["failure_resets_at"], 1_800_000_720)
        self.assertEqual(found["failure_attempts"], 3)

    def test_a_retryable_false_reads_back_as_a_bool(self):
        path = self.home / "gots.db"
        failures.write(
            path,
            "s",
            "Invalid key",
            100,
            {"failure_class": "auth_permanent", "failure_retryable": False},
        )
        self.assertIs(failures.read(path, "s")["failure_retryable"], False)

    def test_a_store_from_before_the_columns_keeps_its_row_and_gains_them(self):
        path = self.home / "gots.db"
        old = sqlite3.connect(path)
        old.execute(
            "CREATE TABLE session_failures (session_id TEXT PRIMARY KEY, text TEXT NOT NULL, at INTEGER NOT NULL)"
        )
        old.execute("INSERT INTO session_failures (session_id, text, at) VALUES ('s', 'Usage is spent.', 100)")
        old.execute("PRAGMA user_version = 100")
        old.commit()
        old.close()

        found = failures.read(path, "s")
        self.assertEqual(
            found,
            {
                "text": "Usage is spent.",
                "at": 100,
                "failure_class": None,
                "failure_retryable": None,
                "failure_resets_at": None,
                "failure_attempts": None,
            },
            "the existing row survives, with the new fields empty",
        )
        failures.write(
            path,
            "s",
            "Rate limited",
            200,
            {"failure_class": "rate_limit", "failure_retryable": True},
        )
        self.assertEqual(failures.read(path, "s")["failure_class"], "rate_limit")

    def test_the_newest_failure_replaces_the_one_before(self):
        path = self.home / "gots.db"
        failures.write(path, "s", "First.", 100)
        failures.write(path, "s", "Second.", 200)
        self.assertEqual(failures.read(path, "s")["text"], "Second.")

    def test_a_cleared_session_keeps_nothing(self):
        path = self.home / "gots.db"
        failures.write(path, "s", "Usage is spent.", 100)
        failures.clear(path, "s")
        self.assertIsNone(failures.read(path, "s"))

    def test_a_store_that_was_never_written_answers_nothing(self):
        self.assertIsNone(failures.read(self.home / "absent.db", "s"))


class Hook(unittest.TestCase):
    def setUp(self):
        self.path = Path(tempfile.mkdtemp()) / "gots.db"
        self.path.touch()
        self.adapter = FakeAdapter(run(session_id="s", updated_at=200, error="Usage is spent."))
        self.patches = [
            mock.patch.object(sessions, "_paths", lambda: (self.path, self.path.parent)),
            mock.patch.object(sessions, "adapter", self.adapter),
            mock.patch.object(sessions, "record_for", lambda *_: {"session_id": "s"}),
        ]
        for patch in self.patches:
            patch.start()

    def tearDown(self):
        for patch in self.patches:
            patch.stop()

    def end(self, **flags):
        failures.after_run(session_id="s", platform="api_server", **flags)

    def test_a_failed_turn_keeps_what_its_run_ended_with(self):
        self.end(completed=False, failed=True, interrupted=False)
        self.assertEqual(failures.read(self.path, "s")["text"], "Usage is spent.")

    def test_a_stopped_turn_keeps_nothing(self):
        self.end(completed=False, failed=True, interrupted=True)
        self.assertIsNone(failures.read(self.path, "s"))

    def test_a_turn_that_finished_keeps_nothing(self):
        self.end(completed=True, failed=False, interrupted=False)
        self.assertIsNone(failures.read(self.path, "s"))

    def test_a_session_that_is_not_one_of_the_apps_chats_keeps_nothing(self):
        with mock.patch.object(sessions, "record_for", lambda *_: None):
            self.end(completed=False, failed=True, interrupted=False)
        self.assertIsNone(failures.read(self.path, "s"))

    def test_a_hook_that_cannot_read_the_runs_never_raises(self):
        with mock.patch.object(sessions, "adapter", object()):
            self.end(completed=False, failed=True, interrupted=False)
        self.assertIsNone(failures.read(self.path, "s"))

    def test_a_provider_failure_keeps_its_classified_fields(self):
        self.end(
            completed=False,
            failed=True,
            interrupted=False,
            failure_class="rate_limit",
            failure_retryable=True,
            failure_resets_at=1_800_000_720,
            failure_attempts=2,
        )
        found = failures.read(self.path, "s")
        self.assertEqual(found["text"], "Usage is spent.")
        self.assertEqual(found["failure_class"], "rate_limit")
        self.assertIs(found["failure_retryable"], True)
        self.assertEqual(found["failure_resets_at"], 1_800_000_720)
        self.assertEqual(found["failure_attempts"], 2)

    def test_a_wordless_failure_with_a_class_keeps_the_class_and_no_words(self):
        self.adapter._run_statuses = {
            "run_1": {
                "run_id": "run_1",
                "status": "failed",
                "session_id": "s",
                "error": "agent run failed",
                "updated_at": 200,
            }
        }
        self.end(
            completed=False,
            failed=True,
            interrupted=False,
            failure_class="auth_permanent",
            failure_retryable=False,
        )
        found = failures.read(self.path, "s")
        self.assertEqual(found["text"], "")
        self.assertEqual(found["failure_class"], "auth_permanent")
        self.assertIs(found["failure_retryable"], False)
        self.assertIsInstance(found["at"], int)

    def test_success_and_interruption_keep_no_fields(self):
        self.end(
            completed=True,
            failed=False,
            interrupted=False,
            failure_class="rate_limit",
            failure_retryable=True,
        )
        self.assertIsNone(failures.read(self.path, "s"))
        self.end(
            completed=False,
            failed=True,
            interrupted=True,
            failure_class="rate_limit",
            failure_retryable=True,
        )
        self.assertIsNone(failures.read(self.path, "s"))

    def test_a_failure_without_a_class_leaves_the_fields_empty(self):
        self.end(completed=False, failed=True, interrupted=False)
        found = failures.read(self.path, "s")
        self.assertEqual(found["text"], "Usage is spent.")
        self.assertIsNone(found["failure_class"])
        self.assertIsNone(found["failure_retryable"])
        self.assertIsNone(found["failure_resets_at"])
        self.assertIsNone(found["failure_attempts"])

    def test_a_class_that_is_not_a_short_identifier_is_dropped(self):
        self.end(
            completed=False,
            failed=True,
            interrupted=False,
            failure_class="401 Provider said: your key sk_live_abc is invalid\n",
            failure_retryable=True,
            failure_resets_at=1_800_000_720,
            failure_attempts=1,
        )
        found = failures.read(self.path, "s")
        self.assertEqual(found["text"], "Usage is spent.", "the words still fall back as before")
        self.assertIsNone(found["failure_class"])
        self.assertIsNone(found["failure_retryable"])
        self.assertIsNone(found["failure_resets_at"])
        self.assertIsNone(found["failure_attempts"])

    def test_wrongly_typed_field_values_are_dropped(self):
        self.end(
            completed=False,
            failed=True,
            interrupted=False,
            failure_class="rate_limit",
            failure_retryable="yes",
            failure_resets_at=True,
            failure_attempts="3",
        )
        found = failures.read(self.path, "s")
        self.assertEqual(found["failure_class"], "rate_limit")
        self.assertIsNone(found["failure_retryable"])
        self.assertIsNone(found["failure_resets_at"])
        self.assertIsNone(found["failure_attempts"])


class Route(unittest.TestCase):
    """The failure route carries the four typed fields beside the words, null where absent."""

    def setUp(self):
        self.home = temp_hermes_home(self)
        self.app = wire(self, RouteAdapter())

    def get(self, session_id: str) -> Dict[str, Any]:
        request = FakeWeb.Request()
        request.headers = {}
        request.query = {}
        request.match_info = {"session_id": session_id}
        handler = route(self.app, plugin.PREFIX + "/sessions/{session_id}/failure", "GET")
        return asyncio.run(handler(request))

    def test_a_failure_reads_back_with_nullable_fields(self):
        failures.write(
            db_path(self.home),
            "gots-1",
            "429 from the provider",
            1_800_000_000,
            {
                "failure_class": "rate_limit",
                "failure_retryable": True,
                "failure_resets_at": 1_800_000_720,
                "failure_attempts": 3,
            },
        )
        answer = self.get("gots-1")
        self.assertEqual(answer["status"], 200)
        self.assertEqual(
            answer["payload"],
            {
                "object": "gots.failure",
                "session_id": "gots-1",
                "text": "429 from the provider",
                "at": 1_800_000_000,
                "failure_class": "rate_limit",
                "failure_retryable": True,
                "failure_resets_at": 1_800_000_720,
                "failure_attempts": 3,
            },
        )

    def test_an_unknown_session_answers_nulls(self):
        answer = self.get("absent")
        self.assertEqual(
            answer["payload"],
            {
                "object": "gots.failure",
                "session_id": "absent",
                "text": None,
                "at": None,
                "failure_class": None,
                "failure_retryable": None,
                "failure_resets_at": None,
                "failure_attempts": None,
            },
        )
