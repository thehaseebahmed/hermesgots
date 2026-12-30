"""``runs/live`` says when each chat's run ended, so a dot can't be faked by a poll's gap.

The app's unread dot means "there is something to read or answer": the bot's words, a question or
approval, or the run's end. A run that is still working over its calls is none of those, so the app
must not infer an end from a session leaving ``runs/live``: a host's answer can miss a session for a
moment, and an end that lands while the app is closed is never seen at all. The host knows when a run
really finished — it is the moment its notice goes out — so ``alerts`` keeps that moment and
``runs/live`` answers it beside the run maps.

Run: python3 -m unittest plugin.tests.test_run_ends -v
"""

from __future__ import annotations

import asyncio
import sqlite3
import sys
import tempfile
import time
import unittest
from contextlib import closing
from pathlib import Path
from types import ModuleType
from typing import Any, Dict
from unittest import mock

import plugin
from plugin import alerts, chats, delegation, push, sessions
from plugin.profile_scope import home_key
from plugin.store import connect, db_path
from plugin.tests._helpers import FakeWeb, RouteAdapter, route, wire

def state_db(home: Path, rows: list) -> None:
    """A Hermes ``state.db`` with these sessions: ``(id, parent, end_reason, source)``."""
    with closing(sqlite3.connect(home / "state.db")) as conn:
        conn.execute(
            "CREATE TABLE sessions (id TEXT PRIMARY KEY, parent_session_id TEXT, end_reason TEXT,"
            " model_config TEXT, source TEXT)"
        )
        conn.executemany(
            "INSERT INTO sessions VALUES (?, ?, ?, NULL, ?)",
            [(row[0], row[1], row[2], row[3] if len(row) > 3 else "api_server") for row in rows],
        )
        conn.commit()


def main_state_db(home: Path, rows: list) -> None:
    """A Hermes ``state.db`` whose ``main-abc`` row is the profile's Bot Chat: ``(id, parent, end_reason, source)``.

    Main is Hermes's own session, so it carries no id of the app's: what makes it a chat is the row
    Hermes titles ``Bot Chat``, which is the row ``sessions.is_chat`` walks an ancestry to.
    """
    with closing(sqlite3.connect(home / "state.db")) as conn:
        conn.execute(
            "CREATE TABLE sessions (id TEXT PRIMARY KEY, parent_session_id TEXT, end_reason TEXT,"
            " model_config TEXT, source TEXT, title TEXT, hidden INTEGER, archived INTEGER,"
            " started_at REAL)"
        )
        conn.executemany(
            "INSERT INTO sessions (id, parent_session_id, end_reason, source, title, hidden, archived,"
            " started_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            [
                (
                    row[0],
                    row[1],
                    row[2],
                    row[3] if len(row) > 3 else "api_server",
                    chats.BOT_CHAT_TITLE if row[0] == "main-abc" else None,
                    1,
                    0,
                    1_700_000_000.0,
                )
                for row in rows
            ],
        )
        conn.commit()


class EndedTest(unittest.TestCase):
    """The moment a run finished, kept where ``runs/live`` can answer it."""

    def setUp(self) -> None:
        alerts._held.clear()
        alerts._replies.clear()
        alerts._ended.clear()
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.home = Path(self.tmp.name)
        self.path = db_path(self.home)
        connect(self.path).close()
        self.told: list = []
        for patcher in (
            mock.patch.object(
                push,
                "notify",
                lambda kind, sid, path=None, body=None, **_: self.told.append((kind, sid, body)),
            ),
            mock.patch.object(alerts.sessions, "_paths", lambda: (self.path, self.home)),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)

    def start(self, session: str = "gots-1") -> None:
        alerts.turn_started(session_id=session, platform="api_server")

    def end(self, session: str = "gots-1", **flags: bool) -> None:
        alerts.turn_finished(session_id=session, platform="api_server", **flags)

    def at_rest(self, subagents: int = 0):
        live = {"gots-1": subagents} if subagents else {}
        return (
            mock.patch.object(delegation, "live_sessions", lambda home: live),
            mock.patch.object(delegation, "waking_sessions", lambda home: {}),
        )

    def test_another_profile_is_answered_none_of_this_ones_ends(self) -> None:
        other = self.home / "profiles" / "work"
        alerts._note_end("gots-mine", self.home)
        alerts._note_end("gots-theirs", other)
        self.assertEqual(list(alerts.ended_runs(self.home)), ["gots-mine"])
        self.assertEqual(list(alerts.ended_runs(other)), ["gots-theirs"])

    def test_a_pass_tells_only_its_own_profiles_held_runs(self) -> None:
        other = self.home / "profiles" / "work"
        alerts._hold("gots-theirs", other, "done")
        with mock.patch.object(alerts, "_busy", return_value={}), mock.patch.object(
            alerts.push, "notify"
        ) as notify:
            self.assertEqual(alerts.tell_finished(self.path, self.home), 0)
        notify.assert_not_called()
        self.assertIn("gots-theirs", alerts._held)

    def test_a_finished_turn_records_its_end(self) -> None:
        self.start()
        at_rest, waking = self.at_rest()
        before = int(time.time() * 1000)
        with at_rest, waking:
            self.end(completed=True)
        ends = alerts.ended_runs(self.home)
        self.assertEqual(list(ends), ["gots-1"])
        self.assertGreaterEqual(ends["gots-1"], before, "the moment the turn ended")

    def test_a_failed_turn_records_its_end(self) -> None:
        # "Either successfully or due to an error or whatever": a failed turn is over all the same.
        self.start()
        at_rest, waking = self.at_rest()
        with at_rest, waking:
            self.end(completed=False, failed=True)
        self.assertEqual(list(alerts.ended_runs(self.home)), ["gots-1"])

    def test_a_turn_the_reader_stopped_records_no_end(self) -> None:
        """A run the reader stopped is not news: nothing came back that they did not ask to stop.

        The dot is for work that finished while they were away, and a stop is the one end they
        caused — so it is never dated, and never dots a chat, on this device or another.
        """
        self.start()
        at_rest, waking = self.at_rest()
        with at_rest, waking:
            self.end(completed=False, failed=True, interrupted=True)
        self.assertEqual(list(alerts.ended_runs(self.home)), [], "a stopped run leaves no end to dot")

    def test_an_end_is_kept_under_the_session_the_chat_began_as(self) -> None:
        # Compression moves a chat on to a child session; the app only knows the id it began with.
        state_db(self.home, [("gots-1", None, "compression"), ("c1", "gots-1", None)])
        self.start("c1")
        at_rest, waking = self.at_rest()
        with at_rest, waking:
            self.end("c1", completed=True)
        self.assertEqual(list(alerts.ended_runs(self.home)), ["gots-1"])

    def test_a_subagents_turn_is_filed_under_the_chat(self) -> None:
        # A delegated child is a fork off the chat and keeps its own id, so its turn ending must land
        # on the chat's key — never on the child's, which no chat's record names, and which would
        # also spend one of the bounded slots a chat's own end needs.
        state_db(
            self.home,
            [("gots-1", None, None, "api_server"), ("kid", "gots-1", None, "subagent")],
        )
        self.start("kid")
        at_rest, waking = self.at_rest()
        with at_rest, waking:
            self.end("kid", completed=True)
        self.assertEqual(list(alerts.ended_runs(self.home)), ["gots-1"])

    def test_a_subagents_turn_off_main_is_filed_under_main(self) -> None:
        # Main's id is the host's own, with no prefix on it, so a fork off Main has no prefixed
        # ancestor to walk to: the end must still land on Main, the session that chat began as,
        # rather than on the fork's id, which no chat's record names.
        main_state_db(
            self.home,
            [("main-abc", None, None, "api_server"), ("kid2", "main-abc", None, "subagent")],
        )
        self.start("kid2")
        at_rest, waking = self.at_rest()
        with at_rest, waking:
            self.end("kid2", completed=True)
        self.assertEqual(list(alerts.ended_runs(self.home)), ["main-abc"])

    def test_a_turn_in_main_ends_on_the_gateways_own_surface(self) -> None:
        """Main is the host's Bot Chat, a local session the gateway's owner runs: a turn the app sent
        there ends as ``desktop``'s, not ``api_server``'s, and its end and its news are still Main's.

        Listening only to the API server left Main with no end at all, so Lineup's Bots list and the
        sidebar never dotted a bot whose Main had a reply waiting (seen on a real host 2026-12-24).
        """
        main_state_db(self.home, [("main-abc", None, None, "desktop")])
        alerts.turn_started(session_id="main-abc", platform="desktop")
        alerts.after_llm(session_id="main-abc", platform="desktop", assistant_response="All done.")
        at_rest, waking = self.at_rest()
        with at_rest, waking:
            alerts.turn_finished(session_id="main-abc", platform="desktop", completed=True)
        self.assertEqual(list(alerts.ended_runs(self.home)), ["main-abc"])
        self.assertEqual(self.told, [("run_done", "main-abc", "All done.")])

    def test_another_surfaces_turn_is_not_a_chats_unless_it_is_mains(self) -> None:
        # A session the app minted runs on the API server; the same id ended by another surface,
        # and a session that is no chat's at all, stay out — only Main is let in from elsewhere.
        main_state_db(self.home, [("main-abc", None, None, "desktop"), ("cli-1", None, None, "cli")])
        at_rest, waking = self.at_rest()
        with at_rest, waking:
            alerts.turn_finished(session_id="gots-1", platform="telegram", completed=True)
            alerts.turn_finished(session_id="cli-1", platform="cli", completed=True)
        self.assertEqual(alerts.ended_runs(self.home), {})
        self.assertEqual(self.told, [])

    def test_a_run_held_over_live_subagents_ends_when_they_are_gone(self) -> None:
        self.start()
        at_rest, waking = self.at_rest(subagents=1)
        with at_rest, waking:
            self.end(completed=True)
        self.assertEqual(alerts.ended_runs(self.home), {}, "the run still works")
        at_rest, waking = self.at_rest()
        with at_rest, waking:
            alerts.tell_finished(self.path, self.home)
        self.assertEqual(list(alerts.ended_runs(self.home)), ["gots-1"])

    def test_an_end_older_than_the_window_is_not_answered(self) -> None:
        # A chat the reader left days ago is history, not news the app should dot on.
        now = int(time.time() * 1000)
        with alerts._lock:
            alerts._ended[(home_key(self.home), "old")] = now - alerts.ENDED_KEEP_MS - 1
        self.assertEqual(alerts.ended_runs(self.home, now), {})
        self.assertEqual(alerts._ended, {}, "and it is let go as it is read")


class RunsLiveEndsTest(unittest.TestCase):
    """``runs/live`` carrying the field, always present so an app can tell an old plugin apart."""

    def setUp(self) -> None:
        alerts._ended.clear()
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.home = Path(self.tmp.name)
        constants = ModuleType("hermes_constants")
        constants.get_hermes_home = lambda: str(self.home)
        planting = mock.patch.dict(sys.modules, {"hermes_constants": constants})
        planting.start()
        self.addCleanup(planting.stop)
        self.adapter = RouteAdapter()
        self.app = wire(self, self.adapter)

    def live(self) -> Dict[str, Any]:
        handler = route(self.app, plugin.PREFIX + "/runs/live")
        request = FakeWeb.Request()
        request.match_info, request.headers = {}, {}
        answer = asyncio.run(handler(request))
        self.assertEqual(answer["status"], 200)
        return answer["payload"]

    def test_runs_live_carries_the_ends_it_knows(self) -> None:
        with alerts._lock:
            alerts._ended[(home_key(self.home), "gots-1")] = int(time.time() * 1000)
        self.assertEqual(list(self.live()["ended"]), ["gots-1"])

    def test_runs_live_carries_the_field_with_nothing_ended(self) -> None:
        self.assertEqual(self.live()["ended"], {})


if __name__ == "__main__":
    unittest.main()
