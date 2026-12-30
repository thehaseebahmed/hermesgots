"""Delegated children tracked through Hermes's typed subagent observer.

On a host that offers ``ctx.register_subagent_observer`` (Hermes v1.0.8), the observer reports each
child's start and stop as a typed event, and the plugin keeps that live set in memory instead of
importing core's private registry on every poll. A host without the observer (v1.0.4) still reads
the registry ladder, and a card's Stop still calls core's per-child ``interrupt_subagent`` because
the observer reports lifecycle only.

Run: python3 -m unittest plugin.tests.test_delegation_observer -v
"""

from __future__ import annotations

import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path
from types import ModuleType, SimpleNamespace
from typing import Any, Dict, List
from unittest import mock

import plugin
from plugin import delegation
from plugin.tests._helpers import Context, FakeWeb, plant_subagent_registry


class ObserverContext(Context):
    """A host context that offers the typed observer, recording what its ``register`` handed it."""

    def __init__(self) -> None:
        super().__init__()
        self.observers: List[Any] = []

    def register_subagent_observer(self, callback: Any) -> None:
        self.observers.append(callback)


class State(unittest.TestCase):
    """Keeps the shared observer state as each case found it."""

    def setUp(self) -> None:
        self.state = delegation._observer_state
        self.was_attached = self.state.attached
        self.was_observed = dict(self.state.observed)
        self.was_homes = dict(self.state.homes)
        self.was_stopped = set(self.state.stopped)
        self.was_contexts = dict(self.state.contexts)
        self.was_reported = delegation._registry_homes_reported
        self.was_broken = set(delegation._broken_registry_homes)
        self.state.attached = False
        self.state.contexts.clear()
        with self.state.lock:
            self.state.observed.clear()
            self.state.homes.clear()
            self.state.stopped.clear()
        delegation._registry_homes_reported = False
        delegation._broken_registry_homes = set()
        self.addCleanup(self.restore)

    def restore(self) -> None:
        self.state.attached = self.was_attached
        with self.state.lock:
            self.state.observed.clear()
            self.state.observed.update(self.was_observed)
            self.state.homes.clear()
            self.state.homes.update(self.was_homes)
            self.state.stopped.clear()
            self.state.stopped.update(self.was_stopped)
        self.state.contexts.clear()
        self.state.contexts.update(self.was_contexts)
        delegation._registry_homes_reported = self.was_reported
        delegation._broken_registry_homes = self.was_broken

    def use_observer(self) -> ObserverContext:
        context = ObserverContext()
        self.assertTrue(delegation.register_observer(context), "the observer did not attach")
        return context


class Home(State):
    """A home with a ``state.db`` carrying sessions and messages, and a parent and child rows."""

    def setUp(self) -> None:
        super().setUp()
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.home = Path(self.tmp.name)
        self.conn = sqlite3.connect(self.home / "state.db")
        self.addCleanup(self.conn.close)
        self.conn.execute(
            "CREATE TABLE sessions (id TEXT PRIMARY KEY, model TEXT, model_config TEXT, parent_session_id TEXT,"
            " started_at REAL, ended_at REAL, end_reason TEXT, tool_call_count INTEGER DEFAULT 0, source TEXT)"
        )
        self.conn.execute(
            "CREATE TABLE messages (id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT,"
            " tool_calls TEXT, finish_reason TEXT)"
        )
        self.clock = 0.0
        # The observer files a child's start under the host's ambient home; the case reads from
        # its temp home, so bind the hook's home to the one the fixture built.
        homes = mock.patch.object(
            delegation, "current_home_key", return_value=delegation.home_key(self.home)
        )
        homes.start()
        self.addCleanup(homes.stop)

    def session(self, sid: str, parent: str | None = None, *, delegate_from: str | None = None,
                ended: bool = False, reason: str | None = None) -> None:
        self.clock += 1
        config = f'{{"_delegate_from": "{delegate_from}"}}' if delegate_from else None
        self.conn.execute(
            "INSERT INTO sessions VALUES (?, 'm', ?, ?, ?, ?, ?, 0, NULL)",
            (sid, config, parent, self.clock, self.clock if ended else None, reason),
        )
        self.conn.commit()

    def event(self, phase: str, child: str, parent: str, **extra: Any) -> SimpleNamespace:
        fields: Dict[str, Any] = {
            "phase": phase, "parent_session_id": parent, "parent_turn_id": "turn-1",
            "child_session_id": child, "child_role": "leaf", "status": None, "duration_ms": None,
        }
        fields.update(extra)
        return SimpleNamespace(**fields)

    def close_child(self, sid: str, reason: str = "agent_close") -> None:
        self.conn.execute(
            "UPDATE sessions SET ended_at = ?, end_reason = ? WHERE id = ?", (self.clock + 1, reason, sid)
        )
        self.conn.commit()


class ObservedTest(Home):
    """The observer's start and stop drive a child's liveness, with no registry probe."""

    def test_a_child_is_listed_only_for_the_profile_it_started_in(self) -> None:
        other = Path(self.home) / "profiles" / "work"
        with mock.patch.object(delegation._observer_state, "attached", True), mock.patch.object(
            delegation, "current_home_key", return_value=delegation.home_key(other)
        ):
            delegation.observed(self.event("start", "c-work", "s-work"))
            self.assertEqual(delegation.live_sessions(self.home), {})
            self.assertEqual(delegation.live_sessions(other), {"s-work": 1})

    def test_observer_start_and_stop_drive_the_child_card(self) -> None:
        self.session("s")
        self.session("c1", "s", delegate_from="s")
        context = self.use_observer()

        context.observers[0](self.event("start", "c1", "s"))
        with mock.patch.object(delegation, "_registry_module", side_effect=AssertionError("probed the registry")):
            found = delegation.children(self.home, "s", set())
            self.assertEqual([(child["id"], child["status"]) for child in found], [("c1", "running")])
            self.assertEqual(delegation.live_sessions(self.home), {"s": 1})

        self.close_child("c1")
        context.observers[0](self.event("stop", "c1", "s", status="completed", duration_ms=250))
        with mock.patch.object(delegation, "_registry_module", side_effect=AssertionError("probed the registry")):
            found = delegation.children(self.home, "s", set())
            self.assertEqual([(child["id"], child["status"]) for child in found], [("c1", "done")])
            self.assertEqual(delegation.live_sessions(self.home), {})

    def test_an_observed_child_whose_row_still_open_after_stop_reads_stopped(self) -> None:
        self.session("s")
        self.session("c1", "s", delegate_from="s")
        context = self.use_observer()
        context.observers[0](self.event("start", "c1", "s"))
        self.assertEqual(delegation.children(self.home, "s", set())[0]["status"], "running")
        context.observers[0](self.event("stop", "c1", "s", status="interrupted", duration_ms=30))
        self.assertEqual(delegation.children(self.home, "s", set())[0]["status"], "stopped")
        self.assertEqual(delegation.live_sessions(self.home), {})

    def test_a_compressed_child_stop_tip_clears_the_observed_entry(self) -> None:
        # Compression rotates a child's session id, so its stop names the tip while its start
        # named the first segment; the next look follows the lineage and drops the entry.
        self.session("s")
        self.session("c1", "s", delegate_from="s", ended=True, reason="compression")
        self.session("c1b", "c1", delegate_from="s")
        context = self.use_observer()
        context.observers[0](self.event("start", "c1", "s"))
        self.assertEqual(delegation.live_sessions(self.home), {"s": 1})
        self.close_child("c1b", "agent_close")
        context.observers[0](self.event("stop", "c1b", "s", status="completed", duration_ms=40))
        self.assertEqual(delegation.live_sessions(self.home), {})
        found = delegation.children(self.home, "s", set())
        self.assertEqual([(child["id"], child["status"]) for child in found], [("c1", "done")])

    def test_a_compressed_child_stop_leaves_a_live_sibling_running(self) -> None:
        self.session("s")
        self.session("c1", "s", delegate_from="s", ended=True, reason="compression")
        self.session("c1b", "c1", delegate_from="s")
        self.session("c2", "s", delegate_from="s")
        context = self.use_observer()
        context.observers[0](self.event("start", "c1", "s"))
        context.observers[0](self.event("start", "c2", "s"))
        self.assertEqual(delegation.live_sessions(self.home), {"s": 2})
        self.close_child("c1b", "agent_close")
        context.observers[0](self.event("stop", "c1b", "s", status="completed", duration_ms=40))
        found = {child["id"]: child["status"] for child in delegation.children(self.home, "s", set())}
        self.assertEqual(found, {"c1": "done", "c2": "running"})
        self.assertEqual(delegation.live_sessions(self.home), {"s": 1})

    def test_a_stop_tip_is_kept_until_the_compression_row_appears(self) -> None:
        # A poll between the stop and the continuation row's write must not forget the tip: the
        # next poll has the lineage and drops the entry.
        self.session("s")
        self.session("c1", "s", delegate_from="s")
        context = self.use_observer()
        context.observers[0](self.event("start", "c1", "s"))
        context.observers[0](self.event("stop", "c1b", "s", status="completed", duration_ms=20))
        self.assertEqual(delegation.live_sessions(self.home), {"s": 1})
        self.assertIn("c1b", delegation._stopped_children)
        self.conn.execute("UPDATE sessions SET ended_at = 2, end_reason = 'compression' WHERE id = 'c1'")
        self.conn.execute(
            "INSERT INTO sessions VALUES ('c1b', 'm', '{\"_delegate_from\": \"s\"}', 'c1', 2, NULL, NULL, 0, NULL)"
        )
        self.conn.commit()
        self.assertEqual(delegation.live_sessions(self.home), {})
        self.assertNotIn("c1b", delegation._stopped_children)

    def test_observer_answers_with_no_registry_module_at_all(self) -> None:
        # A host whose private registry module is missing or moved: the observer still tells the
        # plugin which children run, without the import failure warning the ladder would log.
        self.session("s")
        self.session("c1", "s", delegate_from="s")
        context = self.use_observer()
        context.observers[0](self.event("start", "c1", "s"))
        absent = {"agent.subagents.registry": None, "tools.delegate_tool_registry": None}
        with mock.patch.dict(sys.modules, absent):
            with self.assertNoLogs("plugin.delegation", level="WARNING"):
                self.assertEqual(delegation.children(self.home, "s", set())[0]["status"], "running")
                self.assertEqual(delegation.live_sessions(self.home), {"s": 1})

    def test_an_observed_callback_never_raises(self) -> None:
        self.session("s")
        self.session("c1", "s", delegate_from="s")
        context = self.use_observer()

        class Broken:
            @property
            def phase(self) -> str:
                raise RuntimeError("host payload broke")

        for event in (None, object(), Broken(), SimpleNamespace(phase="start", child_session_id=object())):
            delegation.observed(event)
        context.observers[0](self.event("start", "c1", "s"))
        delegation.observed(SimpleNamespace(phase="other", child_session_id="c1"))
        self.assertEqual(delegation.live_sessions(self.home), {"s": 1})

    def test_without_the_observer_the_registry_answers_as_before(self) -> None:
        self.session("s")
        self.session("c1", "s", delegate_from="s")
        registry = ModuleType("tools.delegate_tool_registry")
        registry.interrupt_subagent = lambda agent_id: False
        registry._active_subagents = {
            "sa-c1": {"agent": SimpleNamespace(session_id="c1"), "owner_agent_session_id": "s"}
        }
        patching = plant_subagent_registry(registry)
        patching.start()
        self.addCleanup(patching.stop)
        self.assertFalse(delegation._observer_state.attached)
        self.assertEqual(delegation.children(self.home, "s", set())[0]["status"], "running")
        self.assertEqual(delegation.live_sessions(self.home), {"s": 1})


class WarningTest(State):
    """The "more than one registry answers" warning is retired on an observer host."""

    def _both_homes(self) -> Dict[str, Any]:
        def home() -> ModuleType:
            module = ModuleType("registry")
            module._active_subagents = {}
            module.interrupt_subagent = lambda agent_id: False
            return module

        return {
            "agent.subagents.registry": home(),
            "tools.delegate_tool_registry": home(),
        }

    def test_observer_host_does_not_log_the_ambiguity_warning(self) -> None:
        self.use_observer()
        with mock.patch.dict(sys.modules, self._both_homes()):
            with self.assertNoLogs("plugin.delegation", level="WARNING"):
                module = delegation._registry_module("_active_subagents", "interrupt_subagent")
        self.assertEqual(module is not None, True)

    def test_a_host_without_the_observer_still_logs_the_ambiguity_warning(self) -> None:
        with mock.patch.dict(sys.modules, self._both_homes()):
            with self.assertLogs("plugin.delegation", level="WARNING") as logged:
                delegation._registry_module("_active_subagents", "interrupt_subagent")
        said = "\n".join(logged.output)
        self.assertIn("more than one subagent registry answers", said)


class RegisterTest(State):
    """``plugin.register`` hands the observer to a host that offers it and keeps the old path."""

    def setUp(self) -> None:
        super().setUp()
        aiohttp = ModuleType("aiohttp")
        aiohttp.web = FakeWeb()
        wiring = mock.patch.dict(sys.modules, {"aiohttp": aiohttp, "aiohttp.web": aiohttp.web})
        wiring.start()
        self.addCleanup(wiring.stop)
        install = mock.patch.object(plugin.browser_gots, "_start_install", lambda: None)
        install.start()
        self.addCleanup(install.stop)
        drawing = mock.patch.object(plugin.browser, "start_install", lambda *args, **kwargs: None)
        drawing.start()
        self.addCleanup(drawing.stop)

    def test_register_attaches_the_observer_and_keeps_the_stop_id_hook(self) -> None:
        context = ObserverContext()
        plugin.register(context)
        self.assertEqual(context.observers, [delegation.observed])
        self.assertIn(delegation.started, context.hooks.get("subagent_start", []))
        self.assertTrue(delegation._observer_state.attached)

    def test_register_observer_attaches_once_and_a_refusal_leaves_the_fallback(self) -> None:
        class Refuses:
            def register_subagent_observer(self, callback: Any) -> None:
                raise RuntimeError("host refused the observer")

        self.assertFalse(delegation.register_observer(Refuses()))
        self.assertFalse(delegation._observer_state.attached)
        context = ObserverContext()
        self.assertTrue(delegation.register_observer(context))
        self.assertTrue(delegation.register_observer(context))
        self.assertEqual(len(context.observers), 1)
        context.observers[0](SimpleNamespace(phase="start", child_session_id="c1", parent_session_id="s"))
        context.observers[0](SimpleNamespace(phase="stop", child_session_id="c1", parent_session_id="s"))
        self.assertEqual(delegation._stopped_children, set())

    def test_register_keeps_the_start_hook_on_a_host_without_the_observer(self) -> None:
        context = Context()
        plugin.register(context)
        self.assertEqual(context.hooks.get("subagent_start"), [delegation.started])
        self.assertFalse(delegation._observer_state.attached)


class StopTest(Home):
    """A card's Stop still ends the child when the observer supplies the liveness."""

    def setUp(self) -> None:
        super().setUp()
        self.stopped: List[str] = []
        self.records: Dict[str, Any] = {}

        def interrupt_subagent(agent_id: str) -> bool:
            if agent_id not in self.records:
                return False
            self.stopped.append(agent_id)
            self.records.pop(agent_id)
            return True

        registry = ModuleType("agent.subagents.registry")
        registry.interrupt_subagent = interrupt_subagent
        registry._active_subagents = self.records
        patching = plant_subagent_registry(registry, at="agent.subagents.registry")
        patching.start()
        self.addCleanup(patching.stop)

    def test_stop_still_ends_a_child_under_the_observer(self) -> None:
        self.session("s")
        self.session("c1", "s", delegate_from="s")
        self.records["sa-c1"] = {"agent": SimpleNamespace(session_id="c1"), "owner_agent_session_id": "s"}
        context = self.use_observer()
        context.observers[0](self.event("start", "c1", "s"))
        delegation.started(parent_session_id="s", child_session_id="c1", child_subagent_id="sa-c1")

        answer = delegation.stop(self.home, "s", "c1")
        self.assertTrue(answer["stopped"])
        self.assertEqual(self.stopped, ["sa-c1"])

        context.observers[0](self.event("stop", "c1", "s", status="interrupted", duration_ms=20))
        self.close_child("c1", "cancelled")
        found = delegation.children(self.home, "s", set())
        self.assertEqual([(child["id"], child["status"]) for child in found], [("c1", "stopped")])
        self.assertEqual(delegation.live_sessions(self.home), {})

    def test_stop_finds_a_child_the_start_hook_never_saw(self) -> None:
        self.session("s")
        self.session("c1", "s", delegate_from="s")
        self.records["sa-9"] = {"agent": SimpleNamespace(session_id="c1"), "owner_agent_session_id": "s"}
        context = self.use_observer()
        context.observers[0](self.event("start", "c1", "s"))
        self.assertTrue(delegation.stop(self.home, "s", "c1")["stopped"])
        self.assertEqual(self.stopped, ["sa-9"])

    def test_stop_all_under_the_observer_stops_the_observed_child(self) -> None:
        self.session("s")
        self.session("c1", "s", delegate_from="s")
        self.records["sa-c1"] = {"agent": SimpleNamespace(session_id="c1"), "owner_agent_session_id": "s"}
        context = self.use_observer()
        context.observers[0](self.event("start", "c1", "s"))
        delegation.started(parent_session_id="s", child_session_id="c1", child_subagent_id="sa-c1")
        answer = delegation.stop_all(self.home, "s", set())
        self.assertEqual(answer["stopped"], 1)
        self.assertEqual([row["id"] for row in answer["agents"]], ["c1"])
        self.assertEqual(self.stopped, ["sa-c1"])

    def test_a_stopped_run_under_the_observer_stops_the_child_it_started(self) -> None:
        class Adapter:
            _run_statuses = {"run-1": {"status": "stopping", "session_id": "s", "created_at": 0}}

        self.session("s")
        self.session("c1", "s", delegate_from="s")
        self.records["sa-c1"] = {"agent": SimpleNamespace(session_id="c1"), "owner_agent_session_id": "s"}
        context = self.use_observer()
        context.observers[0](self.event("start", "c1", "s"))
        delegation.started(parent_session_id="s", child_session_id="c1", child_subagent_id="sa-c1")
        self.assertEqual(delegation.sweep_stops(Adapter(), [self.home]), ["c1"])
        self.assertEqual(self.stopped, ["sa-c1"])


if __name__ == "__main__":
    unittest.main()
