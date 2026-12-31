"""One reminder: a chat with a todo list that has worked a stretch of tool calls without writing it is
refused, at a fixed interval, until it writes one — and the note that refuses it asks for the update
and for the plan's hygiene together.

The level API is the host's route kept for a cached app; its tests stay beside the hook's, since
nothing reads the value any more (ADR 0194).

Run: python3 -m unittest plugin.tests.test_progress -v
"""

from __future__ import annotations

import json
import sqlite3
import unittest
from pathlib import Path
from typing import Any, Dict, List, Optional

from plugin import progress
from plugin.store import db_path, put_setting
from plugin.tests._helpers import Context, js_constant, plant_list, temp_hermes_home

SESSION = "gots-abc"
TURN = "turn-1"
OTHER_SESSION = "gots-1a2b3c4d5e6f"
CHILD_SESSION = "sess_c0ffee"
FIXTURE = (
    Path(__file__).resolve().parents[2] / "app" / "scripts" / "progress-reminder-fixture.ts"
)

A_LIST = [
    {"id": "1", "content": "Read the code", "status": "completed"},
    {"id": "2", "content": "Change it", "status": "in_progress"},
]


class ReminderTest(unittest.TestCase):
    """A chat with a list is refused at the interval, up to three times, and never without one."""

    def setUp(self) -> None:
        for table in (progress._calls, progress._refusals, progress._has_list):
            table.clear()
            self.addCleanup(table.clear)
        self.home = temp_hermes_home(self)
        self.store = db_path(self.home)

    def plant(
        self,
        session: str = SESSION,
        todos: Optional[List[Dict[str, Any]]] = None,
        tool_name: str = "todo_list",
    ) -> None:
        """A chat that already has a list: the row Hermes writes for a todo call."""
        plant_list(self.home, session, A_LIST if todos is None else todos, tool_name)

    def sessions(self, rows: List[tuple]) -> None:
        """Hermes's own store, with the parent links compression and a delegation leave behind."""
        conn = sqlite3.connect(self.home / "state.db")
        conn.execute(
            "CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, parent_session_id TEXT,"
            " end_reason TEXT, model_config TEXT, source TEXT)"
        )
        conn.executemany(
            "INSERT OR REPLACE INTO sessions"
            " (id, parent_session_id, end_reason, model_config, source) VALUES (?, ?, ?, ?, ?)",
            rows,
        )
        conn.commit()
        conn.close()

    def compress(self, parent: str, child: str) -> None:
        self.sessions([(parent, None, "compression", None, None), (child, parent, None, None, None)])

    def call(
        self, tool: str = "read_file", session: str = SESSION, turn: str = TURN,
        result: Any = None, status: Optional[str] = None,
        cancellation: Optional[Dict[str, str]] = None,
    ) -> Optional[Dict[str, str]]:
        blocked = progress.before_tool(
            tool_name=tool, args={}, task_id=session, session_id=session, turn_id=turn
        )
        progress.after_tool(
            tool_name=tool, args={}, result="{}" if result is None else result, task_id=session,
            session_id=session, turn_id=turn, status="blocked" if blocked else status,
            cancellation=cancellation,
        )
        return blocked

    def spend(self, count: int = progress.CALLS_PER_CHECKPOINT, session: str = SESSION,
              turn: str = TURN) -> None:
        for _ in range(count):
            self.assertIsNone(self.call(session=session, turn=turn))

    def write(self, todos: List[Dict[str, Any]] = A_LIST, session: str = SESSION,
              turn: str = TURN) -> Optional[Dict[str, str]]:
        return self.call(
            tool="todo_list", session=session, turn=turn,
            result=json.dumps({"revision": 2, "todos": todos}),
        )

    def test_a_run_with_a_list_is_refused_after_the_interval(self) -> None:
        self.plant()
        self.spend()
        blocked = self.call()
        self.assertEqual(blocked, {"action": "block", "message": progress.REMINDER})

    def test_a_run_with_no_list_is_never_refused(self) -> None:
        # Bots plan of their own accord; a chat with no plan has nothing to keep current.
        for _ in range(progress.CALLS_PER_CHECKPOINT + 10):
            self.assertIsNone(self.call())

    def test_writing_the_list_starts_the_stretch_over(self) -> None:
        self.plant()
        self.spend()
        self.assertIsNotNone(self.call())
        self.assertIsNone(self.write())
        self.spend()
        self.assertIsNotNone(self.call())

    def test_a_list_written_during_the_run_counts_without_the_store(self) -> None:
        self.assertIsNone(self.write())
        self.spend()
        self.assertIsNotNone(self.call())

    def test_clearing_the_list_stops_the_ask(self) -> None:
        # An empty write is a plan cleared, not a list to keep current.
        self.plant()
        self.assertIsNone(self.write(todos=[]))
        for _ in range(progress.CALLS_PER_CHECKPOINT + 10):
            self.assertIsNone(self.call())

    def test_three_refusals_then_the_call_runs(self) -> None:
        # A model that will not write its list loses the ask, never the run.
        self.plant()
        self.spend()
        for _ in range(progress.MAX_REFUSALS):
            self.assertIsNotNone(self.call())
        self.assertIsNone(self.call())
        # The stretch started over on the call that was let through: it is the first of the new one.
        self.assertEqual(progress._calls[SESSION][TURN], 1)
        self.spend(progress.CALLS_PER_CHECKPOINT - 1)
        self.assertIsNotNone(self.call())

    def test_a_blocked_call_is_not_counted(self) -> None:
        self.plant()
        self.spend()
        for _ in range(progress.MAX_REFUSALS):
            self.assertIsNotNone(self.call())
        self.assertEqual(progress._calls[SESSION][TURN], progress.CALLS_PER_CHECKPOINT)

    def test_a_call_cancelled_before_it_started_is_not_counted(self) -> None:
        # A stop can cancel a call that never reached its tool (Hermes 1.0.5+: status "cancelled",
        # cancellation.phase "not_started"): nothing ran, so the stretch must not grow.
        self.plant()
        self.spend(progress.CALLS_PER_CHECKPOINT - 1)
        for _ in range(3):
            self.assertIsNone(self.call(
                status="cancelled", cancellation={"issuer": "user", "phase": "not_started"},
            ))
        self.assertEqual(progress._calls[SESSION][TURN], progress.CALLS_PER_CHECKPOINT - 1)
        self.assertIsNone(self.call())
        self.assertIsNotNone(self.call())

    def test_a_call_cancelled_in_flight_counts(self) -> None:
        # One cut short while its tool was running did become work the user waited on.
        self.plant()
        self.spend(progress.CALLS_PER_CHECKPOINT - 1)
        self.assertIsNone(self.call(
            status="cancelled", cancellation={"issuer": "user", "phase": "in_flight"},
        ))
        self.assertIsNotNone(self.call())

    def test_the_list_call_itself_is_never_refused(self) -> None:
        self.plant()
        self.spend()
        self.assertIsNone(self.write())

    def test_a_new_turn_starts_at_zero(self) -> None:
        self.plant()
        self.spend()
        progress.turn_started(session_id=SESSION, turn_id="turn-2")
        self.assertIsNone(self.call(turn="turn-2"))

    def test_a_repeat_turn_start_leaves_a_spent_stretch_alone(self) -> None:
        self.plant()
        self.spend()
        progress.turn_started(session_id=SESSION, turn_id=TURN)
        self.assertIsNotNone(self.call())

    def test_words_do_not_restart_the_stretch(self) -> None:
        # The words are optional, so nothing about them may move the plan's clock: the hook that used
        # to reset on a reply carrying text is gone (ADR 0194).
        self.assertFalse(hasattr(progress, "after_model_call"))

    def test_two_sessions_are_counted_apart(self) -> None:
        self.plant()
        self.spend()
        self.assertIsNone(self.call(session="gots-other"))

    def test_every_gots_session_follows_the_same_rule(self) -> None:
        self.plant(session=OTHER_SESSION)
        self.spend(session=OTHER_SESSION)
        self.assertIsNotNone(self.call(session=OTHER_SESSION))

    def test_a_session_that_is_not_gots_is_left_alone(self) -> None:
        self.plant(session="20261029_101500_ab12cd")
        for _ in range(progress.CALLS_PER_CHECKPOINT + 1):
            self.assertIsNone(self.call(session="20261029_101500_ab12cd"))

    def test_a_compressed_chats_list_is_found_through_its_ancestor(self) -> None:
        # Compression moves the chat onto a child session; the plan written before it is still the
        # chat's.
        self.plant()
        self.compress(SESSION, CHILD_SESSION)
        self.spend(session=CHILD_SESSION)
        self.assertIsNotNone(self.call(session=CHILD_SESSION))

    def test_an_unreadable_store_asks_nothing(self) -> None:
        (self.home / "state.db").mkdir()
        for _ in range(progress.CALLS_PER_CHECKPOINT + 5):
            self.assertIsNone(self.call())

    def test_a_subagents_session_is_left_alone(self) -> None:
        # A delegated child's reply reaches its parent rather than the user, so it is asked nothing,
        # even holding a list of its own: its `_delegate_from` fork stops the walk to the chat.
        self.sessions([
            ("gots-abc", None, "compression", None, None),
            ("sess_de1e", "gots-abc", None, '{"_delegate_from": "gots-abc"}', "subagent"),
        ])
        self.plant("sess_de1e")
        for _ in range(progress.CALLS_PER_CHECKPOINT + 1):
            self.assertIsNone(self.call(session="sess_de1e"))

    def test_the_tables_do_not_grow_without_bound(self) -> None:
        # A chat that only ever writes its list never touches the call count, so the prune is per
        # table: one gate on the calls would leave the others growing for as long as the process runs.
        for index in range(progress.KEEP_SESSIONS + 10):
            self.write(session=f"gots-{index}")
        for table in (progress._calls, progress._refusals, progress._has_list):
            self.assertLessEqual(len(table), progress.KEEP_SESSIONS)

    def test_a_bridged_write_counts_as_a_list(self) -> None:
        # A host whose agent has no direct todo tool writes through the bridge, and the transcript
        # keeps that name; the payload is the todo tool's own, revision beside its list.
        self.plant("gots-br1dge", tool_name="tool_call")
        self.spend(session="gots-br1dge")
        self.assertIsNotNone(self.call(session="gots-br1dge"))

    def test_a_store_that_could_not_be_read_is_looked_at_again(self) -> None:
        # One failed read must not become a verdict for the process: the transcript was never seen,
        # so the next due call looks again rather than never asking.
        (self.home / "state.db").mkdir()
        self.spend()
        self.assertIsNone(self.call())
        (self.home / "state.db").rmdir()
        self.plant()
        self.assertIsNotNone(self.call())

    def test_the_level_no_longer_changes_the_interval(self) -> None:
        # Off used to turn the reminder down and Chatty used to halve the interval; neither does
        # anything now (ADR 0194).
        for level in ("off", "chatty"):
            put_setting(self.store, progress.LEVEL_KEY, level)
            with self.subTest(level=level):
                progress._calls.clear()
                progress._refusals.clear()
                self.plant()
                self.spend()
                self.assertIsNotNone(self.call())

    def test_the_reminder_is_registered_ahead_of_plan_modes_block(self) -> None:
        # Hermes resolves a pre-tool call by the first block a hook returns, so the reminder has to
        # be asked before plan mode's own block or it is never read (the call is refused either way).
        from plugin import register, sessions

        context = Context()
        register(context)
        asked = context.hooks["pre_tool_call"]
        self.assertLess(asked.index(progress.before_tool), asked.index(sessions.before_tool))
        self.assertIn(progress.after_tool, context.hooks["post_tool_call"])
        self.assertIn(progress.turn_started, context.hooks["pre_llm_call"])
        self.assertNotIn(progress.after_tool, context.hooks["post_api_request"])

    def test_the_note_opens_with_the_pinned_header(self) -> None:
        # The app draws nothing for the call a reminder refuses by this opening alone, so the header
        # is a shape the plugin owns (ADR 0068).
        self.assertTrue(progress.REMINDER.startswith(f"{progress.REMINDER_HEADER}:"))
        self.assertNotIn("\n", progress.REMINDER)

    def test_the_note_asks_for_the_update_and_names_the_tool(self) -> None:
        note = progress.REMINDER
        self.assertIn("Reply with a short update", note)
        self.assertIn("`todo_list`", note)
        self.assertIn("make this tool call again", note)

    def test_the_note_says_the_reply_is_not_the_turns_last(self) -> None:
        # Text and no tool call is Hermes's final answer; the ordering is the fix (ADR 0073).
        note = progress.REMINDER
        self.assertIn("this is not your last turn", note)
        self.assertLess(note.index("this is not your last turn"), note.index("`todo_list`"))

    def test_the_note_carries_the_hygiene(self) -> None:
        # A plan written out of order is as stale as one not written (ADR 0194).
        note = progress.REMINDER
        self.assertIn("one item in progress", note)
        self.assertIn("run in parallel", note)
        self.assertIn("the order you are working", note)
        self.assertIn("skipped", note)
        self.assertIn("cancelled", note)
        self.assertIn("only once its check has passed", note)
        self.assertIn("pick up on the way", note)

    def test_the_note_says_it_is_internal(self) -> None:
        self.assertIn("internal", progress.REMINDER)
        self.assertIn("don't mention it", progress.REMINDER)

    def test_the_note_carries_no_count(self) -> None:
        self.assertNotIn(str(progress.CALLS_PER_CHECKPOINT), progress.REMINDER)

    def test_the_interval_and_the_cap_are_the_hosts(self) -> None:
        self.assertEqual(progress.CALLS_PER_CHECKPOINT, 25)
        self.assertEqual(progress.MAX_REFUSALS, 3)


class LevelTest(unittest.TestCase):
    """The route's vocabulary, kept for a cached app whose read and write still land."""

    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.store = db_path(self.home)

    def test_a_bot_that_chose_nothing_reads_as_normal(self) -> None:
        self.assertEqual(progress.level(self.store), progress.DEFAULT_LEVEL)

    def test_a_store_from_before_the_four_names_reads_as_chatty(self) -> None:
        put_setting(self.store, progress.LEVEL_KEY, "frequent")
        self.assertEqual(progress.level(self.store), "chatty")

    def test_an_older_apps_write_is_stored_under_the_name_this_host_holds(self) -> None:
        self.assertEqual(progress.set_level(self.store, "frequent"), "chatty")

    def test_a_value_the_host_does_not_know_reads_as_normal(self) -> None:
        put_setting(self.store, progress.LEVEL_KEY, "loud")
        self.assertEqual(progress.level(self.store), progress.DEFAULT_LEVEL)

    def test_an_unreadable_store_raises(self) -> None:
        broken = db_path(self.home)
        broken.parent.mkdir(parents=True, exist_ok=True)
        broken.mkdir()
        with self.assertRaises(Exception):
            progress.level(broken)

    def test_an_unknown_level_is_refused_rather_than_stored(self) -> None:
        with self.assertRaises(ValueError):
            progress.set_level(self.store, "shouty")
        self.assertEqual(progress.level(self.store), progress.DEFAULT_LEVEL)

    def test_two_bots_keep_their_own(self) -> None:
        other = temp_hermes_home(self)
        progress.set_level(self.store, "off")
        progress.set_level(db_path(other), "chatty")
        self.assertEqual(progress.level(self.store), "off")
        self.assertEqual(progress.level(db_path(other)), "chatty")

    def test_the_record_names_the_level(self) -> None:
        self.assertEqual(
            progress.record("chatty"), {"object": progress.OBJECT, "level": "chatty"}
        )


class FixtureTest(unittest.TestCase):
    """The app's own copy of the note, held to the plugin's."""

    def test_the_fixture_holds_the_note_word_for_word(self) -> None:
        # The device's developer view draws this note and nine app assertions compare against it, so a
        # stale copy proves round-tripping of text no host writes.
        self.assertEqual(js_constant(FIXTURE.read_text(), "NOTE"), progress.REMINDER)


if __name__ == "__main__":
    unittest.main()
