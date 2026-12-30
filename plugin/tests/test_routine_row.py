"""A routine's answer written into a chat as the bot's own message, once, and held while it is busy."""

import tempfile
import time
import unittest
from unittest import mock
from pathlib import Path

from plugin import routine_row
from plugin.store import connect, db_path

JOB = "job-1"
RUN = "local-run-1"
SESSION = "local-main"
TEXT = "The tide turns at 06:40."


class FakeHost:
    """Hermes's session store at the boundary the write uses: one transcript, and the append itself."""

    def __init__(self) -> None:
        self.rows = []
        self.raises = None

    def get_messages(self, session_id, include_ancestors=False, include_compacted=False):
        return list(self.rows)

    def append_message(self, session_id, role, content=None, display_kind=None,
                       display_metadata=None, **kwargs):
        if self.raises is not None:
            raise self.raises
        self.rows.append({"session_id": session_id, "role": role, "content": content,
                          "display_kind": display_kind, "display_metadata": display_metadata})
        return len(self.rows)


class Row(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.home = Path(self.tmp.name)
        self.path = db_path(self.home)
        connect(self.path).close()
        self.host = FakeHost()

    def _write(self, **kwargs):
        return routine_row.write(self.path, SESSION, TEXT, JOB, RUN, self.host, **kwargs)

    def test_the_write_adds_an_assistant_row_marked_as_a_routines(self) -> None:
        self.assertEqual(self._write(busy=False), routine_row.WRITTEN)
        self.assertEqual(len(self.host.rows), 1)
        row = self.host.rows[0]
        self.assertEqual(row["session_id"], SESSION)
        self.assertEqual(row["role"], "assistant", "the bot's own message, not the user's")
        self.assertEqual(row["display_kind"], routine_row.DISPLAY_KIND)
        self.assertEqual(row["content"], TEXT)
        self.assertEqual(row["display_metadata"]["routine"], routine_row.key_of(JOB, RUN))

    def test_a_second_write_of_one_execution_adds_no_second_row(self) -> None:
        self.assertEqual(self._write(busy=False), routine_row.WRITTEN)
        self.assertEqual(self._write(busy=False), routine_row.EXISTS)
        self.assertEqual(len(self.host.rows), 1)

    def test_a_chat_whose_turn_is_live_holds_the_row(self) -> None:
        # Hermes's own append does not refuse a busy chat, so the lease is read first: the row waits
        # rather than landing inside a turn the host is still writing.
        self.assertEqual(self._write(busy=True), routine_row.HELD)
        self.assertEqual(self.host.rows, [], "nothing is written into a live turn")
        routine_row.hold(self.path, SESSION, TEXT, JOB, RUN)
        self.assertEqual([row["key"] for row in routine_row.held(self.path)],
                         [routine_row.key_of(JOB, RUN)])
        # The turn ends, and the tick writes what was held.
        with mock.patch.object(routine_row, "leased", lambda home, session: False):
            self.assertEqual(routine_row.drain(self.path, self.host), 1)
        self.assertEqual(len(self.host.rows), 1)
        self.assertEqual(routine_row.held(self.path), [], "the queue is empty once it landed")

    def test_a_row_that_waited_a_day_is_dropped(self) -> None:
        stale = int(time.time() * 1000) - routine_row.MAX_HELD_MS - 1000
        routine_row.hold(self.path, SESSION, TEXT, JOB, RUN, at=stale)
        self.assertEqual(routine_row.held(self.path)[0]["at"], stale)
        self.assertEqual(routine_row.drain(self.path, self.host), 0, "a day's wait is nobody's answer")
        self.assertEqual(routine_row.held(self.path), [])

    def test_a_row_a_busy_chat_still_owes_is_kept_past_a_few_ticks(self) -> None:
        routine_row.hold(self.path, SESSION, TEXT, JOB, RUN)
        for _ in range(12):
            routine_row.drain(self.path, self.host)
        self.assertEqual(len(routine_row.held(self.path)), 1, "a busy chat still owes its answer")

    def test_a_write_the_store_refuses_is_failed_rather_than_held(self) -> None:
        self.host.raises = RuntimeError("session row is gone")
        self.assertEqual(self._write(busy=False), routine_row.FAILED)

    def test_a_transcript_that_already_holds_the_row_is_left_alone(self) -> None:
        self.host.rows = [{"display_kind": routine_row.DISPLAY_KIND,
                           "display_metadata": {"routine": routine_row.key_of(JOB, RUN)}}]
        self.assertEqual(self._write(busy=False), routine_row.EXISTS)
        self.assertEqual(len(self.host.rows), 1)


if __name__ == "__main__":
    unittest.main()
