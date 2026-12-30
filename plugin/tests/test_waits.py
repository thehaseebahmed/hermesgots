"""``runs/live`` says how long a prompt still waits, and which ones nobody answered in time.

Run: python3 -m unittest plugin.tests.test_waits -v
"""

from __future__ import annotations

import time
import unittest
from pathlib import Path
from types import ModuleType, SimpleNamespace
from typing import Any, Dict
from unittest import mock

from plugin import sessions, waits

HOST_HOOKS = {"platform": "api_server", "request_id": "r1", "prompt": "Which?"}
# The home the planted Hermes answers with, so what ran out is this profile's.
HOME = Path("/nonexistent")


class WaitsTest(unittest.TestCase):
    def setUp(self) -> None:
        waits._ends.clear()
        waits._ran_out.clear()
        constants = ModuleType("hermes_constants")
        constants.get_hermes_home = lambda: "/nonexistent"  # type: ignore[attr-defined]
        for patch in (
            mock.patch.dict("sys.modules", {"hermes_constants": constants}),
            # A compressed chat's prompt is filed under the session the chat began as.
            mock.patch.object(sessions, "chat_root", lambda _home, sid: sid.removesuffix("-child")),
        ):
            patch.start()
            self.addCleanup(patch.stop)

    def end(self, **over: Any) -> None:
        waits.resolved(**{**HOST_HOOKS, "kind": "clarify", "session_id": "s_1", "outcome": "timed_out", **over})

    def test_a_question_ends_when_its_profile_says(self) -> None:
        with mock.patch.object(waits.clarify, "_timeout", return_value=90.0):
            before = int(time.time() * 1000)
            waits.opened(kind="clarify", prompt_id="p1", session_id="s_1", params={})
        self.assertAlmostEqual(waits.ends_at({"prompt_id": "p1"}), before + 90_000, delta=2_000)
        waits.closed(kind="clarify", prompt_id="p1", reason="settled")
        self.assertIsNone(waits.ends_at({"prompt_id": "p1"}))

    def test_a_question_without_a_limit_says_nothing_of_time(self) -> None:
        with mock.patch.object(waits.clarify, "_timeout", return_value=None):
            waits.opened(kind="clarify", prompt_id="p1", session_id="s_1", params={})
        self.assertIsNone(waits.ends_at({"prompt_id": "p1"}))

    def test_hermes_own_stamp_is_taken_as_it_is(self) -> None:
        self.assertEqual(waits.ends_at({"prompt_id": "p2", "deadline_at": 1700.5}), 1_700_500)

    def test_an_unanswered_prompt_is_kept_under_its_chat(self) -> None:
        self.end(session_id="s_1-child")
        self.end(kind="approval", session_id="s_2", outcome="timeout")
        kept = waits.ran_out(HOME)
        self.assertEqual({key: one["kind"] for key, one in kept.items()}, {"s_1": "question", "s_2": "approval"})

    def test_only_a_wait_nobody_answered_ran_out(self) -> None:
        for outcome in ("submitted", "once", "deny", "cancelled", "undelivered", "notify_failed", "error"):
            self.end(outcome=outcome)
        self.end(kind="sudo", outcome="timeout")
        self.assertEqual(waits.ran_out(HOME), {})

    def test_an_answer_later_in_the_chat_clears_what_ran_out(self) -> None:
        self.end()
        self.end(kind="approval", outcome="cancelled")
        self.assertIn("s_1", waits.ran_out(HOME), "a stopped turn answers nothing")
        self.end(kind="approval", outcome="once")
        self.assertEqual(waits.ran_out(HOME), {})

    def test_another_profile_reads_none_of_it(self) -> None:
        self.end()
        self.assertEqual(waits.ran_out(Path("/nonexistent/profiles/work")), {})
        self.assertIn("s_1", waits.ran_out(HOME))

    def test_a_day_later_it_is_let_go(self) -> None:
        self.end()
        self.assertEqual(waits.ran_out(HOME, int(time.time() * 1000) + waits.KEEP_MS + 5_000), {})


class LimitTest(unittest.TestCase):
    """The limit reaches the row's reason, whichever account of the wait names it."""

    def prompts(self, *held: Dict[str, Any]) -> Dict[str, Dict[str, Any]]:
        module = ModuleType("gateway.platforms.api_server_authority_runs")
        module.run_projection = lambda _adapter, _run: {"pending_controls": list(held)}  # type: ignore[attr-defined]
        names = {name: ModuleType(name) for name in ("gateway", "gateway.platforms")}
        with mock.patch.dict("sys.modules", {**names, module.__name__: module}):
            return sessions.prompts(None, {"s_1": "run-1"})

    def test_the_soonest_question_is_the_limit(self) -> None:
        asked = self.prompts(
            {"kind": "clarify", "prompt_id": "a", "deadline_at": 200.0},
            {"kind": "clarify", "prompt_id": "b", "deadline_at": 100.0},
        )
        self.assertEqual(asked, {"s_1": {"kind": "question", "count": 2, "ends_at": 100_000}})

    def test_a_wait_the_runs_status_names_gets_its_limit_too(self) -> None:
        status = {"status": "waiting_for_approval", "session_id": "s_1", "approval": {"command": "ls"}}
        adapter = SimpleNamespace(_run_statuses={"run-1": status})
        with mock.patch.object(sessions, "chat_session", lambda _home, sid, _roots: sid):
            found = sessions.waiting(
                adapter,
                Path("/nonexistent/gots.db"),
                Path("/nonexistent"),
                asked=self.prompts({"kind": "approval", "prompt_id": "a", "command": "ls", "deadline_at": 100.0}),
            )
        self.assertEqual(found, {"s_1": {"kind": "approval", "command": "ls", "ends_at": 100_000}})


if __name__ == "__main__":
    unittest.main()
