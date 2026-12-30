"""Automations: what turning one on allows, who may open them, and a run of its steps.

Run: python3 -m unittest plugin.tests.test_automations -v
"""

from __future__ import annotations

import asyncio
import contextvars
import unittest
from pathlib import Path
from types import ModuleType
from typing import Any, Dict, List, Optional
from unittest import mock

import plugin
from plugin import automation_calls, automations
from plugin.store import db_path
from plugin.tests._helpers import FakeWeb, RouteAdapter, route, temp_hermes_home, wire


def tool_step(step_id: str = "s1", to: Optional[str] = None, **more: Any) -> Dict[str, Any]:
    return {
        "id": step_id,
        "kind": "tool",
        "title": "Look",
        "bot": "default",
        "source": "mcp",
        "server": "files",
        "tool": "look",
        "inputs": {},
        "paths": [{"id": "on", "name": "", "to": to}],
        **more,
    }


def by_hand(*steps: Dict[str, Any]) -> Dict[str, Any]:
    return {"name": "Tidy up", "when": {"kind": "hand"}, "first": steps[0]["id"], "steps": list(steps)}


class AutomationCase(unittest.TestCase):
    """A host with two bots, its MCP allow lists kept in memory and its tools answered by the case."""

    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.path = db_path(self.home)
        self.bots = {"default": self.home, "coder": self.home / "profiles" / "coder"}
        self.allowed: Dict[Path, List[str]] = {home: [] for home in self.bots.values()}
        self.calls: List[Any] = []
        self.answers: Dict[str, Any] = {}
        for target, name, stand_in in (
            (automation_calls, "allowed_servers", lambda home: list(self.allowed[home])),
            (automation_calls, "allow_servers", self.allowed.__setitem__),
            (automation_calls, "call", self.call),
        ):
            patched = mock.patch.object(target, name, stand_in)
            patched.start()
            self.addCleanup(patched.stop)

    def call(self, home: Path, step: Dict[str, Any], arguments: Dict[str, Any], call_id: str) -> Any:
        self.calls.append((home, step["tool"], arguments))
        answer = self.answers.get(step["tool"], "ok")
        if isinstance(answer, Exception):
            raise answer
        return answer(arguments) if callable(answer) else answer

    def made(self, body: Dict[str, Any], on: bool = True) -> Dict[str, Any]:
        held = automations.create(self.path, body)
        return automations.set_on(self.path, self.bots, held["id"], True) if on else held

    def ran(self, automation: Dict[str, Any]) -> Dict[str, Any]:
        run_id = automations.begin(self.path, automation["id"], "hand")
        automations.work(self.path, self.bots, run_id)
        return automations.read_run(self.path, run_id)


class PermissionTest(AutomationCase):
    def test_turning_on_allows_the_servers_in_it_and_no_others(self) -> None:
        self.allowed[self.home] = ["written-by-hand"]
        held = self.made(by_hand(tool_step("s1", "s2"), tool_step("s2", bot="coder", server="mail")))
        self.assertEqual(self.allowed[self.home], ["written-by-hand", "files"])
        self.assertEqual(self.allowed[self.bots["coder"]], ["mail"])

        automations.set_on(self.path, self.bots, held["id"], False)
        self.assertEqual(self.allowed[self.home], ["written-by-hand"])
        self.assertEqual(self.allowed[self.bots["coder"]], [])

    def test_turning_off_keeps_a_server_another_automation_still_uses(self) -> None:
        first, second = self.made(by_hand(tool_step())), self.made(by_hand(tool_step()))
        automations.set_on(self.path, self.bots, first["id"], False)
        self.assertEqual(self.allowed[self.home], ["files"])
        automations.remove(self.path, self.bots, second["id"])
        self.assertEqual(self.allowed[self.home], [])

    def test_a_server_the_user_allowed_is_never_taken_back(self) -> None:
        self.allowed[self.home] = ["files"]
        held = self.made(by_hand(tool_step()))
        automations.set_on(self.path, self.bots, held["id"], False)
        self.assertEqual(self.allowed[self.home], ["files"])

    def test_an_edit_that_needs_more_turns_it_off_and_one_that_does_not_leaves_it_on(self) -> None:
        held = self.made(by_hand(tool_step()))
        same = automations.update(self.path, self.bots, held["id"], by_hand(tool_step(title="Look again")))
        self.assertTrue(same["on"])
        more = automations.update(self.path, self.bots, held["id"], by_hand(tool_step(server="mail")))
        self.assertFalse(more["on"])
        self.assertEqual(self.allowed[self.home], [])

    def test_an_automation_that_is_off_does_not_run(self) -> None:
        held = self.made(by_hand(tool_step()), on=False)
        with self.assertRaises(automations.Refused) as refused:
            automations.begin(self.path, held["id"], "hand")
        self.assertEqual(refused.exception.status, 409)

    def test_one_with_no_steps_or_an_unknown_bot_cannot_be_turned_on(self) -> None:
        empty = self.made({"name": "New", "when": {"kind": "hand"}, "first": "", "steps": []}, on=False)
        gone = self.made(by_hand(tool_step(bot="nobody")), on=False)
        for held in (empty, gone):
            with self.assertRaises(automations.Refused):
                automations.set_on(self.path, self.bots, held["id"], True)


class RunTest(AutomationCase):
    def test_a_step_runs_as_the_bot_that_owns_it_and_keeps_what_it_returned(self) -> None:
        self.answers["look"] = {"found": 2}
        inputs = {"where": {"from": "value", "value": "/notes"}}
        run = self.ran(self.made(by_hand(tool_step(bot="coder", inputs=inputs))))
        self.assertEqual(self.calls, [(self.bots["coder"], "look", {"where": "/notes"})])
        self.assertEqual((run["state"], run["steps"][0]["result"]), ("done", {"found": 2}))

    def test_two_runs_of_one_automation_do_not_overlap(self) -> None:
        held = self.made(by_hand(tool_step()))
        automations.begin(self.path, held["id"], "hand")
        with self.assertRaises(automations.Refused) as refused:
            automations.begin(self.path, held["id"], "hand")
        self.assertEqual(refused.exception.status, 409)

    def test_a_run_passes_an_earlier_result_to_the_next_step(self) -> None:
        self.answers.update(find={"files": [{"name": "a.md"}]}, text='{"size": 3}')
        steps = [
            tool_step("s1", "s2", tool="find"),
            tool_step("s2", "s3", tool="text"),
            tool_step("s3", inputs={
                "name": {"from": "step", "step": "s1", "field": "files.0.name"},
                "size": {"from": "step", "step": "s2", "field": "size"},
                "all": {"from": "step", "step": "s1"},
            }),
        ]
        run = self.ran(self.made(by_hand(*steps)))
        self.assertEqual(run["state"], "done")
        self.assertEqual(self.calls[-1][2], {"name": "a.md", "size": 3, "all": {"files": [{"name": "a.md"}]}})

    def test_a_failed_step_stops_the_run_and_keeps_the_error(self) -> None:
        self.answers["broken"] = automation_calls.StepFailed("No such file")
        run = self.ran(self.made(by_hand(tool_step("s1", "s2", tool="broken"), tool_step("s2"))))
        self.assertEqual((run["state"], run["error"]), ("failed", "No such file"))
        self.assertEqual([(step["step_id"], step["state"], step["error"]) for step in run["steps"]], [("s1", "failed", "No such file")])

    def test_a_field_the_result_does_not_have_fails_the_step_and_calls_nothing(self) -> None:
        self.answers["find"] = {"files": []}
        inputs = {"name": {"from": "step", "step": "s1", "field": "files.0.name"}}
        run = self.ran(self.made(by_hand(tool_step("s1", "s2", tool="find"), tool_step("s2", tool="read", inputs=inputs))))
        self.assertEqual((run["state"], [call[1] for call in self.calls]), ("failed", ["find"]))
        self.assertIn("files.0.name", run["error"])

    def test_a_step_missing_a_required_input_blocks_turning_it_on(self) -> None:
        held = self.made(by_hand(tool_step(required=["where"])), on=False)
        self.assertEqual(automations.one(self.path, self.bots, held["id"])["needs"], {"s1": "Needs where"})
        with self.assertRaises(automations.Refused):
            automations.set_on(self.path, self.bots, held["id"], True)
        filled = tool_step(required=["where"], inputs={"where": {"from": "value", "value": "/notes"}})
        automations.update(self.path, self.bots, held["id"], by_hand(filled))
        self.assertTrue(automations.set_on(self.path, self.bots, held["id"], True)["on"])

    def test_an_input_from_a_step_that_is_not_there_is_unfinished(self) -> None:
        held = self.made(by_hand(tool_step(inputs={"where": {"from": "step", "step": "gone"}})), on=False)
        self.assertEqual(automations.one(self.path, self.bots, held["id"])["needs"], {"s1": "Needs where"})

    def test_a_result_past_the_bound_is_cut_in_the_store_and_whole_for_the_next_step(self) -> None:
        self.answers["find"] = "x" * (automations.MAX_RESULT + 10)
        run = self.ran(self.made(by_hand(tool_step("s1", "s2", tool="find"), tool_step("s2", inputs={"all": {"from": "step", "step": "s1"}}))))
        self.assertEqual((run["steps"][0]["cut"], len(run["steps"][0]["result"])), (True, automations.MAX_RESULT))
        self.assertEqual(len(self.calls[-1][2]["all"]), automations.MAX_RESULT + 10)

    def test_turning_it_off_stops_the_run_before_its_next_step(self) -> None:
        held = self.made(by_hand(tool_step("s1", "s2", tool="first"), tool_step("s2", tool="second")))
        self.answers["first"] = lambda _: automations.set_on(self.path, self.bots, held["id"], False) and "ok"
        run = self.ran(held)
        self.assertEqual((run["state"], [call[1] for call in self.calls]), ("stopped", ["first"]))


class RouteTest(AutomationCase):
    def setUp(self) -> None:
        super().setUp()
        self.app = wire(self, RouteAdapter())

    def ask(self, method: str, path: str, body: Any = None, **match: str) -> Dict[str, Any]:
        request = FakeWeb.Request()
        request.match_info = match
        request.headers = {}
        request.json = mock.AsyncMock(return_value=body)
        return asyncio.run(route(self.app, f"{plugin.PREFIX}/automations{path}", method)(request))

    def test_only_the_main_profiles_key_opens_automations(self) -> None:
        made = self.ask("POST", "", by_hand(tool_step()))
        self.assertEqual(made["status"], 201)
        for method, path in (("GET", ""), ("POST", ""), ("POST", "/{automation_id}/on"), ("POST", "/{automation_id}/run")):
            refused = self.ask(method, path, {"on": True}, profile="coder", automation_id="x")
            self.assertEqual(refused["status"], 403, (method, path))
        self.assertEqual(self.calls, [])

    def test_one_is_made_turned_on_and_run_over_its_routes(self) -> None:
        made = self.ask("POST", "", by_hand(tool_step()))["payload"]["automation"]
        self.assertEqual(self.ask("POST", "/{automation_id}/run", {}, automation_id=made["id"])["status"], 409)
        on = self.ask("POST", "/{automation_id}/on", {"on": True}, automation_id=made["id"])
        self.assertTrue(on["payload"]["automation"]["on"])
        with mock.patch.object(automations, "spawn", automations.work):
            begun = self.ask("POST", "/{automation_id}/run", {}, automation_id=made["id"])
        self.assertEqual(begun["status"], 202)
        run = self.ask("GET", "/runs/{run_id}", run_id=begun["payload"]["run"]["id"])["payload"]["run"]
        self.assertEqual((run["state"], run["steps"][0]["result"]), ("done", "ok"))


class UnattendedTest(unittest.TestCase):
    """Hermes runs a dangerous command with no session bound, and blocks it on an unattended one."""

    def test_a_built_in_tool_is_called_with_the_session_bound_as_unattended(self) -> None:
        platform = contextvars.ContextVar("platform", default="")
        seen: List[str] = []
        session = ModuleType("gateway.session_context")
        session.set_session_vars = lambda **kwargs: platform.set(kwargs["platform"])
        session.get_session_env = lambda name, default="": platform.get() or default
        with mock.patch.dict("sys.modules", {"gateway": ModuleType("gateway"), "gateway.session_context": session}):
            automation_calls.unattended("call-1", lambda: seen.append(platform.get()))
        self.assertEqual(seen, [automation_calls.UNATTENDED_PLATFORM])
        self.assertEqual(platform.get(), "")

    def test_nothing_is_called_on_a_host_that_cannot_bind_it(self) -> None:
        work = mock.Mock()
        with mock.patch.dict("sys.modules", {"gateway": None, "gateway.session_context": None}):
            with self.assertRaises(automation_calls.StepFailed):
                automation_calls.unattended("call-1", work)
        work.assert_not_called()


class CatalogueTest(unittest.TestCase):
    """The tools a step can be made from, over a Hermes whose servers and tools the case plants."""

    SCHEMA = {"type": "object", "properties": {"word": {"type": "string"}}, "required": ["word"]}

    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.bots = {"default": self.home, "coder": self.home / "profiles" / "coder"}
        self.servers = [
            {"name": "files", "enabled": True, "state": "on"},
            {"name": "mail", "enabled": True, "state": "failed", "reason": "No such command"},
            {"name": "new", "enabled": True, "state": "on"},
            {"name": "old", "enabled": False, "state": "off"},
        ]
        self.cached = {"files": [{"name": "look", "description": "Looks", "schema": self.SCHEMA}]}
        self.ctx = mock.Mock()
        self.ctx.call_mcp.return_value = {"ok": True, "result": "ok"}
        for target, name, stand_in in (
            (automation_calls, "built_in_tools", lambda: [{"name": "terminal", "description": "Runs", "parameters": self.SCHEMA}]),
            (automation_calls.mcp, "read", lambda profile: self.servers),
            (automation_calls.mcp, "tool_schemas", lambda profile, server: self.cached.get(server)),
            (automation_calls, "_connect", self.connect),
            (automation_calls, "_contexts", {automation_calls.home_key(self.home): self.ctx}),
        ):
            patched = mock.patch.object(target, name, stand_in)
            patched.start()
            self.addCleanup(patched.stop)

    def connect(self, server: str) -> None:
        if server == "new":
            self.cached["new"] = [{"name": "fresh", "description": "", "schema": self.SCHEMA}]

    def test_the_tools_list_has_every_switched_on_tool_of_every_bot(self) -> None:
        bots = automation_calls.catalogue(self.bots)
        self.assertEqual([bot["bot"] for bot in bots], ["default", "coder"])
        for bot in bots:
            groups = {group.get("server") or group["source"]: group for group in bot["groups"]}
            self.assertEqual(
                {name: group["state"] for name, group in groups.items()},
                {"files": "ready", "mail": "failed", "new": "not_read", "builtin": "ready"},
            )
            self.assertEqual(groups["files"]["tools"][0]["schema"], self.SCHEMA)
            self.assertEqual(groups["builtin"]["tools"][0], {"name": "terminal", "description": "Runs", "schema": self.SCHEMA})
            self.assertEqual(groups["mail"]["reason"], "No such command")

    def test_reading_a_servers_tools_connects_it_and_answers_its_group(self) -> None:
        group = automation_calls.read_tools(self.bots, "coder", "new")
        self.assertEqual((group["state"], [tool["name"] for tool in group["tools"]]), ("ready", ["fresh"]))

    def test_a_tool_the_user_left_out_of_a_server_is_not_called(self) -> None:
        with self.assertRaises(automation_calls.StepFailed):
            automation_calls._call_server(self.home, "files", "delete", {})
        self.ctx.call_mcp.assert_not_called()
        self.assertEqual(automation_calls._call_server(self.home, "files", "look", {"word": "a"}), "ok")

    def test_one_bot_that_cannot_be_read_does_not_hide_the_others(self) -> None:
        read = mock.Mock(side_effect=[automation_calls.mcp.McpError("No", 501), self.servers])
        with mock.patch.object(automation_calls.mcp, "read", read):
            first, second = automation_calls.catalogue(self.bots)
        self.assertEqual([group["source"] for group in first["groups"]], ["builtin"])
        self.assertEqual(len(second["groups"]), 4)


if __name__ == "__main__":
    unittest.main()
