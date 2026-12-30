"""A routine's run is the app's news without a chat record.

A run writes in a session of its own, which the app never minted. Its kind is not a chat's, so the
push no longer looks for a chat record, admits it against no chat, and opens no store to decide.

Run: python3 -m unittest plugin.tests.test_push -v
"""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from unittest import mock

from plugin import notice, push, sessions
from plugin.store import db_path

RUN = "cron_job-1_99"


class RoutineRunIsNews(unittest.TestCase):
    def setUp(self):
        self.home = Path(tempfile.mkdtemp())
        self.path = db_path(self.home)
        # A device that would be told, with no push service to tell it through.
        self.thread = mock.patch.object(push, "threading", mock.Mock())
        self.thread.start()
        self.addCleanup(self.thread.stop)
        reachable = mock.patch.object(push, "reachable", lambda path: True)
        reachable.start()
        self.addCleanup(reachable.stop)
        push._last.clear()

    def _announced(self):
        """The sessions a push was started for, in the order the pushes were taken."""
        return [call.kwargs["args"][2] for call in push.threading.Thread.call_args_list]

    def test_a_runs_session_is_announced_without_a_chat_record(self):
        self.assertTrue(push.notify("routine_message", RUN, path=self.path))
        self.assertEqual(self._announced(), [RUN])

    def test_the_run_is_not_admitted_as_a_chat(self):
        with mock.patch.object(sessions, "_open_state") as store:
            self.assertTrue(push.notify("routine_message", RUN, path=self.path))
        store.assert_not_called()

    def test_the_kind_is_not_a_session_kind(self):
        self.assertNotIn("routine_message", notice.SESSION_KINDS)

    def test_its_notice_is_about_no_chat(self):
        notice_of_run = push._notice(self.path, "routine_message", RUN, None, "The tide turns.", None)
        self.assertEqual(notice_of_run.conversation, {})
