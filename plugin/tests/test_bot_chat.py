"""A turn the Bot Chat's owner runs, published onto the run the app follows.

Run: python3 -m unittest plugin.tests.test_bot_chat -v
"""

from __future__ import annotations

import asyncio
import threading
import unittest
from unittest import mock

from plugin import bot_chat as bc


def setUpModule() -> None:
    """Plants the host contract this module imports lazily, as CI runs with no Hermes checkout.

    ``bot_chat._respond`` imports ``gateway.session_contract`` when it answers a prompt, and a test
    machine that has the host on its path imports the real classes instead (the harness's own rule:
    plant a lazily imported host module before calling the function that imports it).
    """
    try:
        import gateway.session_contract  # noqa: F401
    except ImportError:
        import sys
        from collections import namedtuple

        contract = mock.MagicMock()
        contract.SessionActor = namedtuple(
            "SessionActor", "subject profile_id capabilities transport_id")
        contract.SessionRef = namedtuple("SessionRef", "profile_id session_id")
        gateway = sys.modules.get("gateway") or mock.MagicMock()
        gateway.session_contract = contract
        sys.modules["gateway"] = gateway
        sys.modules["gateway.session_contract"] = contract


class Stream:
    """One run's event stream, as the API server keeps it: `put_nowait` is the whole contract."""

    def __init__(self) -> None:
        self.events: list = []

    def put_nowait(self, event) -> None:
        self.events.append(event)

    def named(self, name: str) -> list:
        return [event for event in self.events if event.get("event") == name]


class Loop:
    """The event loop's one verb this module uses, run inline so a test reads as one pass."""

    def call_soon_threadsafe(self, callback, *args) -> None:
        callback(*args)


class Controls:
    """The live session's pending prompts, in the shape ``PendingControls`` holds them."""

    def __init__(self) -> None:
        self.pending: dict = {}

    def add(self, prompt: dict, route: str = "agent:main:local:dm:local-1") -> None:
        self.pending[prompt["prompt_id"]] = (route, prompt)

    def drop(self, prompt_id: str) -> None:
        self.pending.pop(prompt_id, None)

    def snapshot(self, session_id: str, generation: int):
        return tuple(prompt for _, prompt in self.pending.values())


class Events:
    """The live session's event stream: observers are handed every frame under the lock."""

    def __init__(self) -> None:
        self.lock = threading.RLock()
        self.observers: set = set()

    def publish(self, event_type: str, payload: dict, generation: int = 3) -> None:
        frame = {"params": {"type": event_type, "payload": payload,
                            "execution_generation": generation}}
        with self.lock:
            for observe in list(self.observers):
                observe(frame)


class Live:
    """A live session, holding only what Hermes's ``LiveSession`` holds. It names no running turn: that
    is the authority's ``executing``, and a field invented here once hid that no host has it."""

    def __init__(self) -> None:
        self.controls = Controls()
        self.event_stream = Events()
        self.subscribers: dict = {}
        self.parked: set = set()
        # The owner a local session belongs to, which is the subject an answer acts as.
        self.source = mock.Mock(user_id="uid:1000")


class Authority:
    """The session authority: the turn each session runs, and attach, respond, detach."""

    profile_id = "default"

    def __init__(self, live: Live, session_id: str = "s_1") -> None:
        self.sessions = {session_id: live}
        self.executing = {session_id: 3}
        self.answered: list = []
        self.attached: list = []
        self.live = live
        self.viewers = live.subscribers
        self.pending_closes: dict = {}
        self.orphan_closes: dict = {}
        self.closed: list = []

    async def attach(self, actor, ref, history=True):
        self.attached.append((actor, ref))
        self.actor = actor
        subscription = f"sub-{len(self.attached)}"
        self.viewers[subscription] = actor
        # Hermes calls off a waiting close, and a vanished viewer's timer, for whoever attaches.
        self.pending_closes.pop(ref.session_id, None)
        self.orphan_closes.pop(ref.session_id, None)
        return mock.Mock(subscription_id=subscription)

    async def detach(self, actor, subscription_id, **ending):
        assert self.viewers.pop(subscription_id) == actor
        if not self.viewers and ending:
            self.closed.append(ending)

    def desktop(self, subscription: str = "desktop"):
        """A viewer of the reader's own, attached beside whatever the plugin has."""
        self.viewers[subscription] = mock.Mock(capabilities=bc.ANSWERS, transport_id="ws-1")

    def answerable(self, capability: str) -> bool:
        """Whether Hermes would ask now: a prompt with no viewer to answer it is declined unasked."""
        return any(capability in actor.capabilities for actor in self.viewers.values())

    async def respond(self, actor, ref, generation, prompt_id, response, *, kind="approval"):
        self.answered.append({"prompt_id": prompt_id, "response": response, "kind": kind,
                              "generation": generation})


class Adapter:
    """The API server adapter: the run tables this module reads and writes."""

    def __init__(self, run_id: str = "run_1", session_id: str = "s_1") -> None:
        self._loop = Loop()
        self._run_statuses = {
            run_id: {"status": "running", "session_id": session_id, "delivery_id": "dlv-1"}
        }
        self._run_streams = {run_id: Stream()}
        self._run_approval_sessions = {run_id: run_id}

    def _set_run_status(self, run_id, status, **fields):
        statuses = self._run_statuses
        current = statuses.get(run_id, {})
        current.update({"status": status, **fields})
        if status != "waiting_for_approval":
            current.pop("approval", None)
        statuses[run_id] = current
        return current

    @property
    def status(self):
        return next(iter(self._run_statuses.values()))

    @property
    def stream(self):
        return next(iter(self._run_streams.values()))


def approval(prompt_id: str = "req-1", command: str = "rm -rf /tmp/x", **fields) -> dict:
    prompt = {
        "kind": "approval",
        "prompt_id": prompt_id,
        "execution_generation": 3,
        "command": command,
        "description": "Delete the old logs",
        "choices": ["once", "session", "always", "deny"],
    }
    prompt.update(fields)
    return prompt


def question(prompt_id: str = "cl-1", text: str = "Which logs count as old?") -> dict:
    return {
        "kind": "clarify",
        "prompt_id": prompt_id,
        "execution_generation": 3,
        "question": text,
        "choices": ["Older than 90 days", "Older than a year"],
    }


class ProjectionTest(unittest.TestCase):
    def setUp(self) -> None:
        self.live = Live()
        self.authority = Authority(self.live)
        self.adapter = Adapter()
        patcher = mock.patch.object(bc, "serving", lambda adapter, session: (self.authority, self.live))
        patcher.start()
        self.addCleanup(patcher.stop)
        self.addCleanup(self.clean)

    def clean(self) -> None:
        with bc._lock:
            held = list(bc._live.values())
        for projection in held:
            bc._release(projection)
        with bc._lock:
            bc._live.clear()
            bc._failed.clear()
            bc._leaving.clear()

    def test_a_delivered_approval_rides_the_run_and_is_answered_through_it(self) -> None:
        self.live.controls.add(approval())
        bc.sweep(self.adapter)

        [event] = self.adapter.stream.named("approval.request")
        self.assertEqual(event["run_id"], "run_1")
        self.assertEqual(event["command"], "rm -rf /tmp/x")
        self.assertEqual(event["description"], "Delete the old logs")
        self.assertEqual(event["choices"], ["once", "session", "always", "deny"])
        self.assertIn("timestamp", event)
        self.assertEqual(self.adapter.status["status"], "waiting_for_approval")

    def test_a_delivered_approval_rides_the_run_in_the_apps_prompt_shape(self) -> None:
        self.live.controls.add(approval())
        bc.sweep(self.adapter)

        [event] = self.adapter.stream.named("approval.request")
        self.assertEqual(event["kind"], "approval")
        self.assertEqual(event["prompt_id"], "req-1")
        self.assertEqual(event["execution_generation"], 3)
        self.assertEqual(event["request_id"], "req-1", "an older client keeps its field")
        self.assertEqual(self.adapter.status["approval"]["prompt_id"], "req-1")

    def test_a_delivered_approval_carries_the_hosts_context(self) -> None:
        self.live.controls.add(approval(
            choices=["once", "session", "deny"],
            why="Asked because approvals are set to Manual.",
            runs_on="docker",
            boundary={"host": "tool_host", "availability": "configured",
                      "mounts": {"scope": "listed", "paths": ["/workspace"]},
                      "network": {"policy": "on"}},
            effect={"action": "send", "recipients": ["alice@example.com"],
                    "account": "work@example.com", "reversible": False, "unreadable": []},
        ))
        bc.sweep(self.adapter)

        [event] = self.adapter.stream.named("approval.request")
        self.assertEqual(event["why"], "Asked because approvals are set to Manual.")
        self.assertEqual(event["runs_on"], "docker")
        self.assertEqual(event["boundary"]["network"], {"policy": "on"})
        self.assertEqual(event["effect"]["recipients"], ["alice@example.com"])
        self.assertEqual(event["choices"], ["once", "session", "deny"])
        self.assertFalse(event["allow_permanent"], "Always not offered is said in the legacy fields too")
        self.assertTrue(event["allow_session"])
        self.assertEqual(self.adapter.status["approval"]["why"], event["why"], "the status carries it too")

    def test_a_field_the_prompt_does_not_carry_is_not_published(self) -> None:
        self.live.controls.add(approval(
            rule_proposal={"kind": "command_patterns", "scope": "profile",
                           "pattern_keys": ["recursive delete"]},
        ))
        bc.sweep(self.adapter)

        [event] = self.adapter.stream.named("approval.request")
        self.assertNotIn("rule_proposal", event, "Hermes's prompt and status carry no rule proposal")

    def test_an_approval_without_the_new_fields_keeps_the_old_shape(self) -> None:
        self.live.controls.add(approval())
        bc.sweep(self.adapter)

        [event] = self.adapter.stream.named("approval.request")
        for missing in ("why", "runs_on", "boundary", "effect", "rule_proposal"):
            self.assertNotIn(missing, event)
        self.assertTrue(event["allow_permanent"], "an unmentioned choice keeps Hermes's default")
        self.assertTrue(event["allow_session"])

    def test_a_delivered_question_rides_the_run_as_one_question(self) -> None:
        self.live.controls.add(question())
        bc.sweep(self.adapter)

        [event] = self.adapter.stream.named("clarify.request")
        self.assertEqual(event["clarify_id"], "cl-1")
        [one] = event["questions"]
        self.assertEqual(one["id"], "cl-1")
        self.assertEqual(one["question"], "Which logs count as old?")
        self.assertEqual(one["choices"], ["Older than 90 days", "Older than a year"])

    def test_a_delivered_question_rides_the_run_in_the_apps_prompt_shape(self) -> None:
        self.live.controls.add(question())
        bc.sweep(self.adapter)

        [event] = self.adapter.stream.named("clarify.request")
        self.assertEqual(event["kind"], "clarify")
        self.assertEqual(event["prompt_id"], "cl-1")
        self.assertEqual(event["execution_generation"], 3)
        self.assertEqual(event["question"], "Which logs count as old?")
        self.assertEqual(event["choices"], ["Older than 90 days", "Older than a year"])
        self.assertFalse(event["multi_select"])
        self.assertEqual(event["clarify_id"], "cl-1", "an older client keeps its field")
        self.assertEqual(self.adapter.status["clarify"]["prompt_id"], "cl-1")

    def test_a_prompt_is_published_once_however_often_the_sweep_runs(self) -> None:
        self.live.controls.add(approval())
        for _ in range(3):
            bc.sweep(self.adapter)
        self.assertEqual(len(self.adapter.stream.named("approval.request")), 1)

    def test_a_settled_prompt_leaves_the_run_working_again(self) -> None:
        self.live.controls.add(approval())
        bc.sweep(self.adapter)
        self.live.controls.drop("req-1")
        bc.sweep(self.adapter)

        self.assertEqual(len(self.adapter.stream.named("approval.responded")), 1)
        self.assertEqual(self.adapter.status["status"], "running")
        self.assertNotIn("approval", self.adapter.status)

    def test_a_settled_question_clears_its_own_field(self) -> None:
        self.live.controls.add(question())
        bc.sweep(self.adapter)
        self.assertEqual(self.adapter.status["clarify"]["clarify_id"], "cl-1")
        self.live.controls.drop("cl-1")
        bc.sweep(self.adapter)
        self.assertEqual(len(self.adapter.stream.named("clarify.responded")), 1)
        self.assertIsNone(self.adapter.status.get("clarify"))

    def test_a_delivered_turns_writing_and_calls_ride_its_run(self) -> None:
        # The turn claimed before the projection attached (the sweep is up to a tick behind): its
        # frames must still ride the run.
        bc.sweep(self.adapter)
        self.live.event_stream.publish("message.delta", {"text": "Looking at the logs"})
        self.live.event_stream.publish("message.interim", {"text": "Two files"})
        self.live.event_stream.publish("tool.start", {"name": "terminal", "context": "ls /var/log"})
        self.live.event_stream.publish("tool.complete", {"name": "terminal", "result": "ok",
                                                         "is_error": False})

        self.assertEqual(self.adapter.stream.named("message.delta")[0]["delta"], "Looking at the logs")
        self.assertEqual(self.adapter.stream.named("message.interim")[0]["text"], "Two files")
        self.assertEqual(self.adapter.stream.named("tool.started")[0]["tool"], "terminal")
        self.assertEqual(self.adapter.stream.named("tool.started")[0]["preview"], "ls /var/log")
        self.assertEqual(self.adapter.stream.named("tool.completed")[0]["preview"], "ok")

    def test_a_session_frame_no_run_carries_reaches_no_run(self) -> None:
        bc.sweep(self.adapter)
        self.live.event_stream.publish("todo.updated", {"todos": [], "revision": 1})
        self.live.event_stream.publish("message.complete", {"text": "done"})
        self.assertEqual(self.adapter.stream.events, [])

    def test_an_older_turns_writing_reaches_no_run(self) -> None:
        # A frame of a turn the chat has already drawn is not this reply's.
        bc.sweep(self.adapter)
        self.live.event_stream.publish("message.start", {"row": 1}, generation=4)
        self.live.event_stream.publish("message.delta", {"text": "the turn before"}, generation=3)
        self.live.event_stream.publish("message.delta", {"text": "this turn's"}, generation=4)
        self.assertEqual([event["delta"] for event in self.adapter.stream.named("message.delta")],
                         ["this turn's"])

    def test_a_turn_that_opens_after_the_projection_is_the_one_it_follows(self) -> None:
        self.authority.executing.clear()
        bc.sweep(self.adapter)
        self.live.event_stream.publish("message.start", {"row": 1}, generation=7)
        self.live.event_stream.publish("message.delta", {"text": "fresh"}, generation=7)
        self.assertEqual(self.adapter.stream.named("message.delta")[0]["delta"], "fresh")

    def test_a_run_that_ended_is_let_go_of(self) -> None:
        bc.sweep(self.adapter)
        self.assertEqual(len(self.live.event_stream.observers), 1)
        self.adapter._run_statuses["run_1"] = {"status": "completed", "session_id": "s_1",
                                               "delivery_id": "dlv-1"}
        bc.sweep(self.adapter)
        self.assertEqual(self.live.event_stream.observers, set())
        self.assertEqual(bc._live, {})

    def test_an_ordinary_api_runs_own_stream_is_left_alone(self) -> None:
        self.adapter._run_statuses["run_1"] = {"status": "running", "session_id": "gots-1"}
        self.live.controls.add(approval())
        bc.sweep(self.adapter)
        self.assertEqual(self.adapter.stream.events, [])
        self.assertEqual(bc._live, {})

    def test_a_session_nothing_serves_is_left_alone(self) -> None:
        with mock.patch.object(bc, "serving", lambda adapter, session: None):
            bc.sweep(self.adapter)
        self.assertEqual(self.adapter.stream.events, [])
        self.assertEqual(bc._live, {})

    def test_a_finished_runs_status_is_never_put_back_to_work(self) -> None:
        # The projection can settle a prompt a moment after the receipt ended the run: the host's
        # ending is what stands.
        self.adapter._set_run_status("run_1", "completed", output="done")
        bc._set_status(self.adapter, "run_1", "running", clarify=None)
        self.assertEqual(self.adapter.status["status"], "completed")

    def test_the_list_reads_the_wait_it_reports(self) -> None:
        self.live.controls.add(approval())
        bc.sweep(self.adapter)
        self.assertEqual(bc.prompts("s_1"), {"kind": "approval", "command": "rm -rf /tmp/x"})
        self.assertIsNone(bc.prompts("another-session"))

    def test_the_projection_answers_a_prompt_its_run_holds(self) -> None:
        self.live.controls.add(question())
        bc.sweep(self.adapter)
        found = bc.projection_of("run_1")
        self.assertIsNotNone(found)
        assert found is not None
        self.assertEqual(found["status"], "waiting_for_approval")
        self.assertEqual([prompt["prompt_id"] for prompt in found["pending_controls"]], ["cl-1"])
        self.assertIsNone(bc.projection_of("run_2"))


    def test_a_run_has_a_viewer_who_can_answer_while_it_lasts(self) -> None:
        # Hermes declines a delivered turn's question, and its job card, where nobody could answer.
        async def body():
            bc.sweep(self.adapter)
            await bc._attend()
            during = (self.authority.answerable("session:respond"),
                      self.authority.answerable("session:approve"))
            bc.sweep(self.adapter)
            await bc._attend()
            attached = len(self.authority.viewers)
            self.adapter._run_statuses["run_1"]["status"] = "completed"
            bc.sweep(self.adapter)
            await bc._attend()
            return during, attached

        during, attached = asyncio.run(body())
        self.assertEqual(during, (True, True))
        self.assertEqual(attached, 1, "one viewer for the run, however often it is swept")
        self.assertEqual(self.authority.viewers, {}, "a run that ended leaves nobody attached")
        self.assertEqual(self.authority.actor.subject, "uid:1000", "it attaches as the chat's owner")

    def attend(self) -> None:
        async def body():
            bc.sweep(self.adapter)
            await bc._attend()

        asyncio.run(body())

    def test_the_viewer_leaves_with_the_turn(self) -> None:
        self.attend()
        self.authority.executing.clear()
        self.attend()
        self.assertEqual(self.authority.viewers, {}, "the run is still listed, its turn is over")
        self.assertEqual(self.authority.closed, [], "leaving closes nothing nobody asked to close")

    def test_the_viewer_makes_way_for_one_who_can_answer(self) -> None:
        # The last viewer's close is what ends a chat, so the plugin's must not outlast it.
        self.attend()
        self.authority.desktop()
        self.attend()
        self.assertEqual(list(self.authority.viewers), ["desktop"])
        self.attend()
        self.assertEqual(list(self.authority.viewers), ["desktop"])

    def test_a_close_waiting_for_the_turn_still_happens(self) -> None:
        for close, ending in (
            (mock.Mock(reason="tui_close", reset_to=None), {"end_reason": "tui_close"}),
            (mock.Mock(reason="tui_close", reset_to="s_2"),
             {"end_reason": "tui_close", "reset_to": "s_2"}),
        ):
            with self.subTest(ending=ending):
                self.authority.closed.clear()
                self.authority.executing["s_1"] = 3
                self.authority.pending_closes["s_1"] = close
                self.attend()
                self.assertTrue(self.authority.answerable("session:respond"))
                self.authority.executing.clear()
                self.attend()
                self.assertEqual(self.authority.closed, [ending])

    def test_a_vanished_viewers_timer_is_started_again(self) -> None:
        self.authority.orphan_closes["s_1"] = object()
        self.attend()
        self.authority.executing.clear()
        self.attend()
        self.assertEqual(self.authority.closed, [{"orphaned": True}])

    def test_the_viewer_is_nobody_watching(self) -> None:
        # Hermes runs a background result as a billed turn in an archived chat somebody watches.
        self.attend()
        self.assertEqual(self.live.parked, set(self.authority.viewers))

    def test_an_answer_being_posted_does_not_send_the_viewer_away(self) -> None:
        self.attend()
        self.authority.viewers["answer"] = mock.Mock(
            capabilities=bc.ANSWERS, transport_id=bc.CONTROL + "1")
        self.attend()
        self.assertEqual(len(self.authority.viewers), 2)

    def test_a_viewer_a_host_refuses_is_tried_again(self) -> None:
        attach = self.authority.attach

        async def refuses(*_args, **_kwargs):
            raise RuntimeError("storage_unavailable")

        async def body():
            bc.sweep(self.adapter)
            self.authority.attach = refuses
            await bc._attend()
            self.authority.attach = attach
            await bc._attend()

        asyncio.run(body())
        self.assertEqual(len(self.authority.viewers), 1)

    def test_a_turns_start_is_swept_at_once(self) -> None:
        async def body():
            with mock.patch.object(bc, "TICK_SECONDS", 60):
                self.adapter._run_statuses["run_1"]["status"] = "completed"
                task = asyncio.ensure_future(bc.run(self.adapter))
                await asyncio.sleep(0)
                self.adapter._run_statuses["run_1"]["status"] = "running"
                self.assertIsNone(bc.on_turn(session_id="s_1"))
                for _ in range(20):
                    await asyncio.sleep(0)
                task.cancel()

        with mock.patch.object(bc, "_loop", None), mock.patch.object(bc, "_wake", None):
            asyncio.run(body())
        self.assertTrue(self.authority.answerable("session:respond"))

    def test_a_question_just_answered_no_longer_reads_as_open(self) -> None:
        # A held form answers the call's questions in turn, and looks again before the next sweep.
        self.live.controls.add(question())
        bc.sweep(self.adapter)
        self.live.controls.drop("cl-1")
        self.live.controls.add(question("cl-2", "Delete them now?"))

        async def body():
            bc._live["run_1"].loop = asyncio.get_running_loop()
            return bc.projection_of("run_1")

        found = asyncio.run(body())
        self.assertEqual([prompt["prompt_id"] for prompt in found["pending_controls"]], ["cl-2"])

    def test_a_read_off_the_loop_publishes_nothing(self) -> None:
        # Two routes read a session's prompts on a worker thread. What a run publishes is the loop's.
        bc.sweep(self.adapter)
        self.live.controls.add(question())

        async def body():
            bc._live["run_1"].loop = asyncio.get_running_loop()
            return await asyncio.to_thread(bc.projection_of, "run_1")

        with mock.patch.object(bc, "wake") as woken:
            found = asyncio.run(body())
        self.assertEqual(found["pending_controls"], [])
        self.assertEqual(self.adapter.stream.events, [])
        woken.assert_called_once_with()

    def test_a_turns_start_is_registered(self) -> None:
        from plugin import register
        from plugin.tests.test_progress import Context

        context = Context()
        register(context)
        self.assertIn(bc.on_turn, context.hooks["pre_llm_call"])


class SteerTest(unittest.TestCase):
    """A steer of a delivered turn, handed to the session its run is only a receipt for."""

    def setUp(self) -> None:
        self.live = Live()
        self.authority = Authority(self.live)
        self.adapter = Adapter()
        self.taken: list = []
        self.answer: dict = {"status": "queued"}

        async def correct(connection, ref, params, *, verb):
            self.taken.append((connection, ref, params, verb))
            return self.answer

        controls = mock.MagicMock(correct=correct)
        for patcher in (
            mock.patch.dict("sys.modules", {"gateway.session_busy_controls": controls}),
            mock.patch.object(bc, "serving", lambda adapter, session: (self.authority, self.live)),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)

    def steer(self):
        return asyncio.run(bc.steer(self.adapter, self.adapter.status, "check the logs too"))

    def test_the_running_turn_takes_the_words(self) -> None:
        self.assertIsNone(self.steer())
        [(connection, ref, params, verb)] = self.taken
        self.assertEqual(verb, "steer")
        self.assertEqual(params, {"text": "check the logs too", "execution_generation": 3})
        self.assertEqual(ref.session_id, "s_1")
        self.assertEqual(connection.actor.subject, "uid:1000")
        self.assertIn("session:control", connection.actor.capabilities)

    def test_a_turn_that_does_not_take_them_says_so(self) -> None:
        self.answer = {"status": "rejected"}
        self.assertIsInstance(self.steer(), str)

    def test_a_chat_running_nothing_is_not_steered(self) -> None:
        self.authority.executing.clear()
        self.assertIsInstance(self.steer(), str)
        self.assertEqual(self.taken, [])

    def test_a_chat_no_authority_here_serves_is_not_steered(self) -> None:
        with mock.patch.object(bc, "serving", lambda adapter, session: None):
            self.assertIsInstance(self.steer(), str)
        self.assertEqual(self.taken, [])


class ApprovalAnswerTest(unittest.TestCase):
    def setUp(self) -> None:
        self.live = Live()
        self.authority = Authority(self.live)
        self.adapter = Adapter()
        self.live.controls.add(approval())
        with mock.patch.object(bc, "serving", lambda adapter, session: (self.authority, self.live)):
            bc.sweep(self.adapter)
        self.addCleanup(self.clean)

    def clean(self) -> None:
        with bc._lock:
            held = list(bc._live.values())
        for projection in held:
            bc._release(projection)
        with bc._lock:
            bc._live.clear()
            bc._leaving.clear()

    def test_an_approval_is_answered_as_the_sessions_owner(self) -> None:
        # A Bot Chat is a local session: the authority refuses a write from anyone but its owner.
        self.assertTrue(asyncio.run(bc.answer_approval("run_1", "once")))
        [given] = self.authority.answered
        self.assertEqual(given["kind"], "approval")
        self.assertEqual(given["response"], {"choice": "once"})
        self.assertEqual(self.authority.actor.subject, "uid:1000")
        self.assertNotIn("session:operator", self.authority.actor.capabilities,
                         "an owner needs no operator grant")

    def test_an_owner_a_host_does_not_name_writes_as_an_operator(self) -> None:
        self.live.source = None

        async def body():
            return await bc.answer_approval("run_1", "deny")

        with mock.patch.object(bc, "_owner", lambda *_: None):
            self.assertTrue(asyncio.run(body()))
        self.assertEqual(self.authority.actor.subject, "api")
        self.assertIn("session:operator", self.authority.actor.capabilities)

    def test_a_choice_hermes_does_not_take_answers_nothing(self) -> None:
        self.assertFalse(asyncio.run(bc.answer_approval("run_1", "sometimes")))
        self.assertEqual(self.authority.answered, [])

    def test_a_run_this_module_does_not_hold_answers_nothing(self) -> None:
        self.assertFalse(asyncio.run(bc.answer_approval("run_9", "once")))

    def test_a_card_of_several_jobs_is_allowed_with_the_jobs_it_lists(self) -> None:
        # Hermes refuses an allow that doesn't name them, and the card would wait out its limit.
        self.live.controls.drop("req-1")
        self.live.controls.add(approval("req-2", jobs=[{"index": 1, "name": "a"},
                                                       {"index": 2, "name": "b"}]))
        bc.sweep(self.adapter)
        self.assertTrue(asyncio.run(bc.answer_approval("run_1", "once")))
        self.assertTrue(asyncio.run(bc.answer_approval("run_1", "deny")))
        self.assertEqual([given["response"] for given in self.authority.answered],
                         [{"choice": "once", "include": [1, 2]}, {"choice": "deny"}])

    def test_an_answered_approval_settles_as_its_choice(self) -> None:
        self.assertTrue(asyncio.run(bc.answer_approval("run_1", "once")))
        self.live.controls.drop("req-1")
        bc.sweep(self.adapter)
        self.assertEqual(self.adapter.stream.named("approval.responded")[0]["choice"], "once")
        [settled] = self.adapter.stream.named("approval.settled")
        self.assertEqual(settled["prompt_id"], "req-1")
        self.assertEqual(settled["execution_generation"], 3)

    def test_an_approval_nobody_answered_settles_as_expired(self) -> None:
        self.live.controls.drop("req-1")
        bc.sweep(self.adapter)
        self.assertEqual(self.adapter.stream.named("approval.responded")[0]["choice"], "expired")

    def test_the_trays_press_falls_through_with_no_loop(self) -> None:
        with mock.patch.object(bc, "_loop", None):
            self.assertFalse(bc.answer_soon("run_1", "once"))


class RestrictedApprovalAnswerTest(unittest.TestCase):
    """A prompt whose host offered fewer answers than Hermes's four."""

    def setUp(self) -> None:
        self.live = Live()
        self.authority = Authority(self.live)
        self.adapter = Adapter()
        self.live.controls.add(approval(choices=["once", "deny"]))
        with mock.patch.object(bc, "serving", lambda adapter, session: (self.authority, self.live)):
            bc.sweep(self.adapter)
        self.addCleanup(self.clean)

    def clean(self) -> None:
        with bc._lock:
            held = list(bc._live.values())
        for projection in held:
            bc._release(projection)
        with bc._lock:
            bc._live.clear()
            bc._leaving.clear()

    def test_a_choice_the_prompt_did_not_offer_answers_nothing(self) -> None:
        self.assertFalse(asyncio.run(bc.answer_approval("run_1", "always")))
        self.assertEqual(self.authority.answered, [], "the choice the card would not draw settles nothing")
        self.assertTrue(asyncio.run(bc.answer_approval("run_1", "once")), "an offered choice still answers")
        self.assertEqual(self.authority.answered[0]["response"], {"choice": "once"})


class AnswerTest(unittest.TestCase):
    def setUp(self) -> None:
        self.live = Live()
        self.authority = Authority(self.live)
        self.adapter = Adapter()
        self.live.controls.add(question(), route="unused")
        with mock.patch.object(bc, "serving", lambda adapter, session: (self.authority, self.live)):
            bc.sweep(self.adapter)
        self.addCleanup(self.clean)

    def clean(self) -> None:
        with bc._lock:
            held = list(bc._live.values())
        for projection in held:
            bc._release(projection)
        with bc._lock:
            bc._live.clear()
            bc._leaving.clear()

    def test_an_answer_reaches_the_prompt_through_the_authority(self) -> None:
        async def body():
            return await bc.answer(self.adapter, "run_1", "cl-1", "Older than 90 days")

        self.assertTrue(asyncio.run(body()))
        [given] = self.authority.answered
        self.assertEqual(given["kind"], "clarify")
        self.assertEqual(given["prompt_id"], "cl-1")
        self.assertEqual(given["response"], {"answer": "Older than 90 days"})
        self.assertEqual(given["generation"], 3, "the prompt is answered in the generation it opened in")
        self.assertTrue(self.authority.attached, "an answer is a viewer's, so the actor subscribes first")

    def test_an_answer_for_a_prompt_this_module_does_not_hold_falls_through(self) -> None:
        async def body():
            return await bc.answer(self.adapter, "run_1", "someone-elses", "x")

        self.assertFalse(asyncio.run(body()))
        self.assertEqual(self.authority.answered, [])

    def test_the_forms_answer_is_taken_for_the_open_question(self) -> None:
        async def body():
            return await bc.answer_body(self.adapter, "run_1", "cl-1",
                                        {"cl-1": "Older than 90 days"}, "submitted")

        self.assertEqual(asyncio.run(body()), "cl-1")
        self.assertEqual(self.authority.answered[0]["response"], {"answer": "Older than 90 days"})

    def test_a_multi_select_answer_goes_as_one_string(self) -> None:
        async def body():
            return await bc.answer_body(self.adapter, "run_1", "cl-1",
                                        {"cl-1": ["Older than 90 days", "Older than a year"]}, "submitted")

        self.assertEqual(asyncio.run(body()), "cl-1")
        self.assertEqual(self.authority.answered[0]["response"],
                         {"answer": "Older than 90 days, Older than a year"})

    def test_a_cancelled_form_sends_hermes_own_skip(self) -> None:
        async def body():
            return await bc.answer_body(self.adapter, "run_1", "cl-1", {}, "cancelled")

        self.assertEqual(asyncio.run(body()), "cl-1")
        self.assertEqual(self.authority.answered[0]["response"], {"answer": bc.SKIPPED})

    def test_an_answered_question_settles_with_its_answer(self) -> None:
        asyncio.run(bc.answer_body(self.adapter, "run_1", "cl-1",
                                  {"cl-1": "Older than 90 days"}, "submitted"))
        self.live.controls.drop("cl-1")
        bc.sweep(self.adapter)
        [event] = self.adapter.stream.named("clarify.responded")
        self.assertEqual(event["answers"], {"cl-1": "Older than 90 days"})
        self.assertEqual(event["outcome"], "submitted")
        [settled] = self.adapter.stream.named("clarify.settled")
        self.assertEqual(settled["prompt_id"], "cl-1")
        self.assertEqual(settled["execution_generation"], 3)

    def test_a_form_for_another_question_answers_nothing(self) -> None:
        async def body():
            return await bc.answer_body(self.adapter, "run_1", "cl-9", {"cl-1": "x"}, "submitted")

        self.assertIsNone(asyncio.run(body()))
        self.assertEqual(self.authority.answered, [])


class HookTest(unittest.TestCase):
    def test_the_hooks_and_the_sweep_never_raise(self) -> None:
        # Both run inside Hermes's own machinery: a hook's failure is not the host's to meet.
        bc.on_prompt(session_id="s_1")
        bc.on_prompt(session_id="s_1", kind="clarify")
        bc.wake()


if __name__ == "__main__":
    unittest.main()
