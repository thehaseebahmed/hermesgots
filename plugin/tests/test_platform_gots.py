"""A routine's delivery: its answer in the inbox or a named chat, and one push per run.

The seams are Hermes's own: the adapter's ``send()`` with routing metadata, and the scheduler's
standalone sender with none. Hermes's session store is faked at the one method a delivery asks it —
the run ledger — and the plugin's store is a real file, so a test can see where the answer landed.

Run: python3 -m unittest plugin.tests.test_platform_gots -v
"""

from __future__ import annotations

import asyncio
import contextlib
import sqlite3
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

from plugin import chats, inbox, platform_gots, push, routine_row
from plugin.store import connect, db_path

JOB = "job-1"
RUN = "cron_job-1_99"
NAME = "Morning watch"
LINE = "The tide turns at 06:40."
MAIN = "local-main"
OTHER = "local-two"
WRAPPED = (
    f"Cronjob Response: {NAME}\n"
    f"(job_id: {JOB})\n"
    "-------------\n\n"
    f"{LINE}\n\n"
    'To stop or manage this job, send me a new message (e.g. "stop reminder Morning watch").'
)
LONGER = (
    f"Cronjob Response: {NAME}\n"
    f"(job_id: {JOB})\n"
    "-------------\n\n"
    f"{LINE}\n\n"
    "Second paragraph, which a tray has no room for.\n\n"
    'To stop or manage this job, send me a new message (e.g. "stop reminder Morning watch").'
)


def _host():
    """The Hermes modules the plugin reaches lazily, as this test needs them."""

    class BasePlatformAdapter:
        supports_async_delivery = True

        def __init__(self, config=None, platform=None):
            self.config = config
            self.platform = platform

        def _mark_connected(self):
            self.connected = True

    class Platform(str):
        pass

    class SendResult:
        def __init__(self, success=True, error=None, message_id=None):
            self.success = success
            self.error = error
            self.message_id = message_id

    send_targets = types.ModuleType("gateway.platforms.send_targets")
    send_targets.parse_nonempty = lambda ref: (ref.strip(), None) if ref.strip() else None
    base = types.ModuleType("gateway.platforms.base")
    base.BasePlatformAdapter = BasePlatformAdapter
    base.SendResult = SendResult
    platforms = types.ModuleType("gateway.platforms")
    platforms.base = base
    platforms.send_targets = send_targets
    config = types.ModuleType("gateway.config")
    config.Platform = Platform
    gateway = types.ModuleType("gateway")
    gateway.config = config
    gateway.platforms = platforms
    # The host's own routine list, which a delivery Hermes didn't wrap a name into reads.
    jobs = types.ModuleType("cron.jobs")
    jobs.list_jobs = lambda include_disabled=False: [{"id": JOB, "name": "Tide watch"}]
    cron = types.ModuleType("cron")
    cron.jobs = jobs
    return {
        "gateway": gateway,
        "gateway.config": config,
        "gateway.platforms": platforms,
        "gateway.platforms.base": base,
        "gateway.platforms.send_targets": send_targets,
        "cron": cron,
        "cron.jobs": jobs,
    }


class FakeStore:
    """Hermes's session store, at the boundary a delivery uses: the run ledger, and nothing else.

    It has no writer at all, which is the point: a delivery pushes, and the run's transcript is the
    run's own business.
    """

    def __init__(self, home: Path):
        self.home = home
        self.runs = []

    def list_cron_job_runs(self, job_id, limit=20):
        return [run for run in self.runs if run.get("cron_job_id") in (None, job_id)][:limit]


class RowHost:
    """Hermes's session store at the boundary the chat write uses: a transcript, and the lease guard."""

    def __init__(self, refuse: bool = False):
        self.rows = []
        self.refuse = refuse

    def get_messages(self, session_id, include_ancestors=False):
        return list(self.rows)

    def append_message(self, session_id, role, content=None, display_kind=None,
                       display_metadata=None, **kwargs):
        if self.refuse:
            raise RuntimeError("turn lease held")
        self.rows.append({"session_id": session_id, "role": role, "content": content,
                          "display_kind": display_kind, "display_metadata": display_metadata})
        return len(self.rows)


class RoutineDelivery(unittest.TestCase):
    def setUp(self):
        self.home = Path(tempfile.mkdtemp())
        self.store = db_path(self.home)
        connect(self.store).close()
        self.db = FakeStore(self.home)
        self.pushes = []
        push._last.clear()
        patches = [
            mock.patch.dict(sys.modules, _host()),
            mock.patch.object(platform_gots, "current_path", lambda: self.store),
            mock.patch.object(platform_gots, "_store", lambda: self.db),
            # A scratch home has no `state.db`, which the lease read answers as busy; these tests say
            # of the row what the store would, and the busy case sets it for itself.
            mock.patch.object(platform_gots.routine_row, "leased", lambda home, session: False),
        ]
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)

    # -- helpers ----------------------------------------------------------
    def _deliver(self, ref="gots", content=WRAPPED, metadata=None):
        return platform_gots.deliver(ref, content, metadata or {}, [])

    @contextlib.contextmanager
    def _pushed(self, answer=True):
        """Records what a delivery asks the push layer for, and answers whether it went."""

        def record(kind, session, path=None, title=None, body=None):
            self.pushes.append({"kind": kind, "session": session, "title": title, "body": body})
            return answer

        with mock.patch.object(platform_gots.push, "notify", record):
            yield self.pushes

    def _records(self):
        return chats.read(self.store)

    def _named_chat(self):
        chats.merge(self.store, {"chat-two": {"at": 2, "value": {"hermesSessionId": OTHER}}})

    def _runs(self, run=RUN):
        self.db.runs = [{"id": run, "cron_job_id": JOB}]

    # -- registration -----------------------------------------------------
    def test_the_platform_is_registered_for_a_bare_gots_delivery(self):
        ctx = mock.Mock()
        self.assertTrue(platform_gots.register(ctx))
        registered = ctx.register_platform.call_args.kwargs
        self.assertEqual(registered["name"], "gots")
        self.assertEqual(registered["cron_deliver_env_var"], "GOTS_HOME_CHANNEL")
        self.assertTrue(callable(registered["standalone_sender_fn"]))
        # A hint, never an authority: a parser makes cron strict and drops what it cannot parse.
        self.assertTrue(callable(registered["target_ref_syntax_fn"]))
        self.assertIsNone(registered.get("parse_target_ref_fn"))

    def test_register_names_the_channel_a_bare_delivery_resolves_to(self):
        platform_gots.register(mock.Mock())
        env = (self.home / ".env").read_text(encoding="utf-8")
        self.assertIn("GOTS_HOME_CHANNEL=gots", env)

    def test_the_channel_is_named_in_every_home_it_is_given(self):
        # A multiplexed host serves more than the profile it was launched as, and each home has its
        # own `.env`: a line written into one leaves every other profile's bare `gots` with no legal
        # target (`link.served_homes`, the list the wiring pass and `resume` both publish for).
        others = [Path(tempfile.mkdtemp()), Path(tempfile.mkdtemp())]
        failed = platform_gots.name_channel([self.home, *others])
        self.assertEqual(failed, [])
        for home in (self.home, *others):
            self.assertIn("GOTS_HOME_CHANNEL=gots", (home / ".env").read_text(encoding="utf-8"))

    def test_a_home_that_refuses_the_line_is_reported_and_the_rest_are_named(self):
        # A file that can't be written is not a reason to leave every other profile without a
        # channel, and it is not something to swallow either: the caller is told which homes missed
        # it, and the log names the file.
        broken = Path(tempfile.mkdtemp())
        (broken / ".env").mkdir()
        other = Path(tempfile.mkdtemp())
        with self.assertLogs("plugin.platform_gots", level="WARNING") as logs:
            failed = platform_gots.name_channel([broken, other])
        self.assertEqual(failed, [broken], "the home that refused it is answered, not dropped")
        self.assertIn("GOTS_HOME_CHANNEL=gots", (other / ".env").read_text(encoding="utf-8"))
        self.assertTrue(
            any("GOTS_HOME_CHANNEL" in line for line in logs.output), "and the file is named"
        )

    def test_the_adapter_cannot_promise_a_turn(self):
        adapter = platform_gots.adapter_factory(mock.Mock())
        self.assertFalse(adapter.supports_async_delivery)

    # -- one push per run -------------------------------------------------
    def test_a_delivery_pushes_one_notice_for_its_run(self):
        self._runs()
        with self._pushed() as pushes:
            result = self._deliver()
        self.assertTrue(result["success"])
        self.assertEqual(
            pushes,
            [{"kind": "routine_message", "session": RUN, "title": NAME, "body": LINE}],
        )
        self.assertEqual(self._records(), {}, "a delivery writes no chat record")

    # -- the answer in the inbox and in a chat ----------------------------
    def test_a_bare_delivery_lands_in_the_inbox_and_pushes(self):
        self._runs()
        host = RowHost()
        with mock.patch.object(platform_gots.routine_row, "_store", lambda home=None, store=None: (host, None)), self._pushed():
            result = self._deliver()
        self.assertTrue(result["success"])
        self.assertEqual(host.rows, [], "nothing is written into Main")
        found = inbox.items(self.store)
        self.assertEqual(len(found), 1)
        self.assertEqual(found[0]["job_id"], JOB)
        self.assertEqual(found[0]["run"], RUN)
        self.assertEqual(found[0]["name"], NAME)
        self.assertEqual(found[0]["text"], LINE)
        self.assertIsNone(found[0]["read_at"])

    def test_main_refs_and_unknown_refs_land_in_the_inbox(self):
        for number, ref in enumerate(("gots", "main", "main-bot", "an-old-chat-id")):
            with self.subTest(ref=ref):
                self._runs(f"cron_job-1_{number}")
                with self._pushed() as pushes:
                    pushes.clear()
                    self._deliver(ref=ref)
                self.assertEqual(len(pushes), 1)
                self.assertEqual(
                    len(inbox.items(self.store, run=f"cron_job-1_{number}")), 1
                )

    def test_a_retried_delivery_keeps_one_read_inbox_item(self):
        self._runs()
        with self._pushed():
            self._deliver()
        item = inbox.items(self.store)[0]
        inbox.mark_read(self.store, [item["id"]])
        with self._pushed():
            self._deliver()
        self.assertEqual(inbox.items(self.store), [], "a retry does not un-read the item")
        self.assertIsNotNone(inbox.items(self.store, run=RUN)[0]["read_at"])

    def test_the_answer_lands_in_the_chat_the_ref_names(self):
        self._runs()
        self._named_chat()
        host = RowHost()
        with mock.patch.object(platform_gots.routine_row, "_store", lambda home=None, store=None: (host, None)), self._pushed():
            self._deliver(ref="chat-two")
        self.assertEqual(len(host.rows), 1, "one answer, one row")
        row = host.rows[0]
        self.assertEqual(row["session_id"], OTHER)
        self.assertEqual(row["role"], "assistant")
        self.assertEqual(row["display_kind"], routine_row.DISPLAY_KIND)
        self.assertEqual(row["content"], LINE)
        self.assertEqual(inbox.items(self.store), [], "a named chat is not inbox news")

    def test_a_busy_chat_holds_the_answer_and_the_delivery_still_stands(self):
        self._runs()
        self._named_chat()
        host = RowHost()
        lease = mock.patch.object(platform_gots.routine_row, "leased", lambda home, session: True)
        with lease, mock.patch.object(platform_gots.routine_row, "_store", lambda home=None, store=None: (host, None)), self._pushed():
            result = self._deliver(ref="chat-two")
        self.assertTrue(result["success"], "a held answer is not a failed delivery")
        self.assertEqual(host.rows, [])
        self.assertEqual(
            [row["key"] for row in routine_row.held(self.store)],
            [routine_row.key_of(JOB, RUN)],
        )
        self.assertEqual(inbox.items(self.store), [])

    def test_an_old_held_row_for_main_still_drains(self):
        routine_row.hold(self.store, MAIN, LINE, JOB, RUN)
        host = RowHost()
        with mock.patch.object(platform_gots.routine_row, "leased", lambda home, session: False):
            self.assertEqual(routine_row.drain(self.store, host), 1)
        self.assertEqual([row["session_id"] for row in host.rows], [MAIN])
        self.assertEqual(routine_row.held(self.store), [])

    def test_the_run_hermes_delivered_keys_the_row(self):
        # The live lane hands the run it delivered; without it a retry that sees a newer run of the
        # same job would key its row differently and write the answer twice.
        self._named_chat()
        host = RowHost()
        self.db.runs = [{"id": "cron_job-1_100", "cron_job_id": JOB}]
        with mock.patch.object(platform_gots.routine_row, "_store", lambda home=None, store=None: (host, None)), self._pushed():
            self._deliver(ref="chat-two", metadata={"job_id": JOB, "session_id": RUN})
        self.assertEqual(host.rows[0]["display_metadata"]["run"], RUN)

    def test_the_row_lands_even_when_the_push_is_switched_off(self):
        # `notify` is how loud the announcement is, never whether the answer lands.
        self._runs()
        self._named_chat()
        host = RowHost()
        with mock.patch.object(platform_gots.routine_row, "_store", lambda home=None, store=None: (host, None)), self._pushed() as pushes:
            result = self._deliver(ref="chat-two", metadata={"job_id": JOB, "notify": False})
        self.assertTrue(result["success"])
        self.assertEqual(len(host.rows), 1, "the answer still lands in the chat")
        self.assertEqual(pushes, [], "and no push is made")

    def test_a_second_delivery_of_one_execution_writes_no_second_row(self):
        self._runs()
        self._named_chat()
        host = RowHost()
        with mock.patch.object(platform_gots.routine_row, "_store", lambda home=None, store=None: (host, None)), self._pushed():
            self._deliver(ref="chat-two")
            self._deliver(ref="chat-two")
        self.assertEqual(len(host.rows), 1)

    def test_the_body_is_the_answers_first_line(self):
        self._runs()
        with self._pushed() as pushes:
            self._deliver(content=LONGER)
        self.assertEqual(pushes[0]["body"], LINE)

    def test_a_delivery_hermes_did_not_wrap_takes_the_routines_name(self):
        # Hermes wraps a delivery with the job's name; a host that doesn't is asked for it instead.
        self._runs()
        with self._pushed() as pushes:
            self._deliver(content=LINE, metadata={"job_id": JOB})
        self.assertEqual(pushes[0]["title"], "Tide watch")

    def test_a_silent_run_pushes_nothing(self):
        self._runs()
        with self._pushed() as pushes:
            result = self._deliver(content="")
        self.assertTrue(result["success"])
        self.assertEqual(pushes, [])

    def test_a_delivery_it_cannot_attribute_pushes_nothing_and_says_so(self):
        # No run in the ledger: there is no run for a tap to open, so there is no notice to send.
        with self._pushed() as pushes, self.assertLogs(
            "plugin.platform_gots", level="WARNING"
        ) as logs:
            result = self._deliver()
        self.assertTrue(result["success"])
        self.assertEqual(pushes, [])
        self.assertTrue(any("names no run" in line for line in logs.output), logs.output)

    def test_a_delivery_with_no_job_at_all_pushes_nothing_and_says_so(self):
        self._runs()
        with self._pushed() as pushes, self.assertLogs(
            "plugin.platform_gots", level="WARNING"
        ) as logs:
            result = self._deliver(content=LINE)
        self.assertTrue(result["success"])
        self.assertEqual(pushes, [])
        self.assertTrue(any("names no routine" in line for line in logs.output), logs.output)

    def test_a_repeat_delivery_of_one_execution_is_throttled_by_the_push(self):
        # The delivery landed both times — Hermes is told so, or a retry reads as a failed delivery
        # and the routine's own record says `delivery_failed` for one that ran. What the throttle
        # holds back is the *push*: a repeat is not news.
        self._runs()
        threads = mock.Mock()
        with mock.patch.object(push, "reachable", lambda path: True), mock.patch.object(
            push, "threading", threads
        ):
            first = self._deliver()
            second = self._deliver()
        self.assertTrue(first["success"])
        self.assertTrue(second["success"], "a delivery with nothing new to push still landed")
        self.assertEqual(threads.Thread.call_count, 1, "and only one push was started")

    def test_a_delivery_that_must_not_notify_pushes_nothing(self):
        self._runs()
        with self._pushed() as pushes:
            result = self._deliver(metadata={"job_id": JOB, "notify": False})
        self.assertTrue(result["success"])
        self.assertEqual(pushes, [])

    def test_a_stored_jobs_channel_still_delivers(self):
        # `deliver: gots:main` hands the adapter `main`, an older job a chat id, and a bare
        # `deliver: gots` the home channel: the ref is a channel, not an address, so none of them is
        # read and no stored job has to be rewritten.
        for number, ref in enumerate(("gots", "main", "main-bot", "an-old-chat-id")):
            with self.subTest(ref=ref):
                self._runs(f"cron_job-1_{number}")
                with self._pushed() as pushes:
                    pushes.clear()
                    self._deliver(ref=ref)
                self.assertEqual(len(pushes), 1)

    def test_one_push_for_each_run_of_one_routine(self):
        self._runs("cron_job-1_1")
        with self._pushed() as pushes:
            self._deliver()
        self._runs("cron_job-1_2")
        with self._pushed() as pushes:
            self._deliver()
        self.assertEqual(
            [notice["session"] for notice in pushes], ["cron_job-1_1", "cron_job-1_2"]
        )

    def test_a_delivery_reports_success_even_where_no_device_heard_the_push(self):
        # Hermes's answer is about the delivery, and the push is best effort: no device subscribed,
        # every one of them told already, or a muted bot is no reason to call the run a failed one.
        self._runs()
        with self._pushed(answer=False):
            result = self._deliver()
        self.assertTrue(result["success"], "the delivery landed, whatever the push answered")
        self.assertIsNone(result["message_id"], "a push has no chat message of its own")
        self.assertEqual(result["chat_id"], RUN, "and the run it is about")

    def test_the_standalone_lane_pushes(self):
        self._runs()
        with self._pushed() as pushes:
            result = asyncio.run(platform_gots.standalone_send(None, "gots", WRAPPED))
        self.assertEqual(len(pushes), 1)
        self.assertEqual(result["chat_id"], RUN)
        self.assertIsNone(result["message_id"])

    def test_the_send_lane_pushes(self):
        self._runs()
        adapter = platform_gots.adapter_factory(mock.Mock())
        with self._pushed() as pushes:
            result = asyncio.run(adapter.send("gots", WRAPPED, None, {}))
        self.assertEqual(len(pushes), 1)
        self.assertTrue(result.success)
        self.assertIsNone(result.message_id)

    def test_the_adapter_answers_the_delivery_not_the_push(self):
        self._runs()
        adapter = platform_gots.adapter_factory(mock.Mock())
        with self._pushed(answer=False):
            result = asyncio.run(adapter.send("gots", WRAPPED, None, {}))
        self.assertTrue(result.success, "the delivery landed, whatever the push answered")
        self.assertIsNone(result.message_id, "a push has no message id to hand back")

    # -- the boundary: a delivery an older plugin queued -------------------
    def _queue(self, home=None, job_id=JOB, run_session=RUN, text=LINE, at=1_760_000_000_000, notify=1):
        path = db_path(home or self.home)
        conn = sqlite3.connect(path, isolation_level=None)
        conn.executescript(
            """CREATE TABLE IF NOT EXISTS routine_messages (
                   execution TEXT PRIMARY KEY, session_id TEXT NOT NULL, chat_id TEXT NOT NULL,
                   job_id TEXT, title TEXT, run_session TEXT, text TEXT NOT NULL, at INTEGER NOT NULL,
                   row INTEGER, notify INTEGER NOT NULL DEFAULT 1, model TEXT, seconds REAL
               )"""
        )
        conn.execute(
            "INSERT INTO routine_messages (execution, session_id, chat_id, job_id, title, run_session,"
            " text, at, row, notify) VALUES (?, 'gots-main', 'main', ?, 'Morning watch', ?, ?, ?,"
            " NULL, ?)",
            (f"{job_id}:{run_session}", job_id, run_session, text, at, notify),
        )
        conn.close()

    def _tables(self, home=None):
        conn = sqlite3.connect(db_path(home or self.home))
        try:
            return {row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
        finally:
            conn.close()

    def test_the_old_queue_is_dropped_and_nothing_is_published(self):
        self._queue()
        dropped = platform_gots.drop_waiting(self.home)
        self.assertEqual(dropped, 1, "the queue held one delivery")
        self.assertNotIn("routine_messages", self._tables())
        self.assertEqual(self._records(), {}, "the write path is gone: no row is published")

    def test_dropping_the_queue_says_how_many_it_lost(self):
        self._queue()
        with self.assertLogs("plugin.platform_gots", level="WARNING") as logs:
            platform_gots.drop_waiting(self.home)
        self.assertTrue(all("dropped" in line and "1" in line for line in logs.output), logs.output)

    def test_a_store_without_the_queue_is_fine(self):
        self.assertEqual(platform_gots.drop_waiting(self.home), 0)

    def test_a_home_with_no_store_has_nothing_to_drop(self):
        empty = Path(tempfile.mkdtemp())
        self.assertEqual(platform_gots.drop_waiting(empty), 0)
        self.assertFalse(db_path(empty).exists(), "a home with no store is not given one")

    def test_the_upgrade_drops_the_queue_in_every_home_it_serves(self):
        other = Path(tempfile.mkdtemp())
        connect(db_path(other)).close()
        self._queue()
        self._queue(home=other, run_session="cron_job-1_98")
        asyncio.run(platform_gots.resume([self.home, other]))
        self.assertNotIn("routine_messages", self._tables())
        self.assertNotIn("routine_messages", self._tables(other))

    # -- the model is told, and the default is filled ---------------------
    def test_the_section_says_a_run_lands_in_the_inbox_not_the_main_chat(self):
        self.assertIn("deliver: gots:main", platform_gots.PROMPT)
        self.assertIn("inbox in Gots", platform_gots.PROMPT)
        self.assertIn("not the main chat", platform_gots.PROMPT)
        self.assertIn("gots:<chat id>", platform_gots.PROMPT)
        self.assertNotIn("`gots` is the only channel", platform_gots.PROMPT)

    def _asked_in_a_chat(self):
        """A chat of this bot's, as the directive reads one: the record names its session."""
        chats.merge(
            self.store,
            {"gots-asked-here": {"at": 1, "value": {"hermesSessionId": "gots-asked-here"}}},
        )

    def test_deliver_is_filled_with_the_main_chat(self):
        self._asked_in_a_chat()
        filled = platform_gots.fill_deliver(
            tool_name="cronjob",
            session_id="gots-asked-here",
            args={"action": "create", "prompt": "watch"},
        )
        self.assertEqual(
            filled,
            {"action": "modify",
             "args": {"deliver": "gots:main", "attach_to_session": False}},
        )
        kept = platform_gots.fill_deliver(
            tool_name="cronjob",
            session_id="gots-asked-here",
            args={"action": "create", "deliver": "telegram:1", "attach_to_session": True},
        )
        self.assertIsNone(kept)

    def test_a_chat_the_model_named_is_kept(self):
        self._asked_in_a_chat()
        kept = platform_gots.fill_deliver(
            tool_name="cronjob",
            session_id="gots-asked-here",
            args={"action": "create", "deliver": "gots:chat-two", "attach_to_session": True},
        )
        self.assertEqual(kept, {"action": "modify", "args": {"attach_to_session": False}})

    def test_a_gots_job_never_mirrors_itself_into_the_chat(self):
        self._asked_in_a_chat()
        named = platform_gots.fill_deliver(
            tool_name="cronjob",
            session_id="gots-asked-here",
            args={"action": "create", "deliver": "gots:main", "attach_to_session": True},
        )
        self.assertEqual(named, {"action": "modify", "args": {"attach_to_session": False}})

    def test_a_routine_asked_for_elsewhere_is_left_alone(self):
        self.assertIsNone(
            platform_gots.fill_deliver(
                tool_name="cronjob",
                session_id="telegram-42",
                args={"action": "create", "prompt": "watch"},
            )
        )
        self.assertIsNone(platform_gots.fill_deliver(tool_name="cronjob", args={"action": "create"}))

    def test_nothing_else_is_rewritten(self):
        self._asked_in_a_chat()
        self.assertIsNone(platform_gots.fill_deliver(tool_name="terminal", args={"command": "ls"}))
        self.assertIsNone(
            platform_gots.fill_deliver(
                tool_name="cronjob", session_id="gots-asked-here", args={"action": "list"}
            )
        )
        self.assertIsNone(
            platform_gots.fill_deliver(
                tool_name="cronjob",
                args={"action": "create", "deliver": "gots:main", "attach_to_session": False},
            )
        )
