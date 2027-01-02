"""Automations: what turning one on allows, who may open them, and a run of its steps.

Run: python3 -m unittest plugin.tests.test_automations -v
"""

from __future__ import annotations

import asyncio
import contextvars
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import ModuleType
from typing import Any, Dict, List, Optional
from unittest import mock

import plugin
from plugin import automation_ask, automation_calls, automation_code, automations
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


def code_step(code: str, step_id: str = "s1", to: Optional[str] = None, **inputs: Any) -> Dict[str, Any]:
    return {
        "id": step_id,
        "kind": "code",
        "title": "Work it out",
        "code": code,
        "inputs": inputs,
        "paths": [{"id": "on", "name": "", "to": to}],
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

    def broken(self, *homes: Path) -> Any:
        """Those bots' ``config.yaml`` can't be read, for as long as the block lasts."""

        def allowed(home: Path) -> List[str]:
            if home in homes:
                raise automation_calls.mcp.McpError("Fix its config.yaml first.", 409)
            return list(self.allowed[home])

        return mock.patch.object(automation_calls, "allowed_servers", allowed)

    def test_a_server_that_could_not_be_taken_back_is_taken_back_later(self) -> None:
        for away in ("off", "removed"):
            with self.subTest(away):
                held = self.made(by_hand(tool_step()))
                with self.broken(self.home):
                    if away == "off":
                        self.assertFalse(automations.set_on(self.path, self.bots, held["id"], False)["on"])
                    else:
                        automations.remove(self.path, self.bots, held["id"])
                    automations.tick(self.path, self.bots)
                self.assertEqual(self.allowed[self.home], ["files"])
                automations.tick(self.path, self.bots)
                self.assertEqual(self.allowed[self.home], [])

    def test_a_turn_on_one_bot_refused_leaves_nothing_allowed_in_the_others(self) -> None:
        held = self.made(by_hand(tool_step("s1", "s2", bot="coder", server="mail"), tool_step("s2")), on=False)
        with self.broken(self.home), self.assertRaises(automation_calls.mcp.McpError):
            automations.set_on(self.path, self.bots, held["id"], True)
        self.assertFalse(automations.one(self.path, self.bots, held["id"])["on"])
        self.assertEqual(self.allowed, {self.home: [], self.bots["coder"]: []})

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

    def test_a_run_waits_for_the_step_a_stopped_one_left_at_work(self) -> None:
        held = self.made(by_hand(tool_step()))
        refused: List[int] = []

        def slow(_: Any) -> str:
            automations.set_on(self.path, self.bots, held["id"], False)
            automations.set_on(self.path, self.bots, held["id"], True)
            with self.assertRaises(automations.Refused) as again:
                automations.begin(self.path, held["id"], "hand")
            refused.append(again.exception.status)
            return "ok"

        self.answers["look"] = slow
        self.assertEqual((self.ran(held)["state"], refused), ("stopped", [409]))
        self.answers["look"] = "ok"
        self.assertEqual(self.ran(held)["state"], "done")

    def test_a_save_made_from_an_older_copy_is_refused(self) -> None:
        held = self.made(by_hand(tool_step()), on=False)
        newer = automations.update(self.path, self.bots, held["id"], by_hand(tool_step(title="Phone")), held["updated_at"])
        self.assertGreater(newer["updated_at"], held["updated_at"])
        for write in (
            lambda: automations.update(self.path, self.bots, held["id"], by_hand(tool_step()), held["updated_at"]),
            lambda: automations.set_on(self.path, self.bots, held["id"], True, held["updated_at"]),
        ):
            with self.assertRaises(automations.Refused) as refused:
                write()
            self.assertEqual((refused.exception.status, refused.exception.code), (409, automations.CHANGED))
        now = automations.one(self.path, self.bots, held["id"])
        self.assertEqual((now["steps"][0]["title"], now["on"]), ("Phone", False))
        self.assertTrue(automations.set_on(self.path, self.bots, held["id"], True, now["updated_at"])["on"])

    def test_a_step_no_screen_could_draw_is_refused(self) -> None:
        for wrong in ({"bot": {}}, {"server": []}, {"tool": 3}, {"required": "where"}, {"required": [1]}, {"title": {}},
                      {"inputs": {"a": {"from": "step", "step": []}}}, {"paths": [{"id": [], "to": None}]}):
            with self.assertRaises(automations.Refused, msg=str(wrong)):
                automations.create(self.path, by_hand(tool_step(**wrong)), self.bots)
        self.assertEqual(automations.every(self.path, self.bots), [])

    def test_a_run_is_read_with_the_start_of_a_long_result_and_the_rest_when_asked(self) -> None:
        self.answers["find"] = [{"line": "é" * automations.PREVIEW}, 2]
        run = self.ran(self.made(by_hand(tool_step(tool="find"))))
        step = run["steps"][0]
        self.assertEqual((step["more"], step["count"], len(step["result"])), (True, 2, automations.PREVIEW))
        whole = automations.read_step(self.path, run["id"], str(step["seq"]))
        self.assertEqual((whole["result"], "more" in whole), (self.answers["find"], False))
        with self.assertRaises(automations.Refused):
            automations.read_step(self.path, "another-run", str(step["seq"]))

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
        kept = automations.read_step(self.path, run["id"], str(run["steps"][0]["seq"]))
        self.assertEqual((kept["cut"], len(kept["result"])), (True, automations.MAX_RESULT))
        self.assertEqual(len(self.calls[-1][2]["all"]), automations.MAX_RESULT + 10)

    def test_turning_it_off_stops_the_run_before_its_next_step(self) -> None:
        held = self.made(by_hand(tool_step("s1", "s2", tool="first"), tool_step("s2", tool="second")))
        self.answers["first"] = lambda _: automations.set_on(self.path, self.bots, held["id"], False) and "ok"
        run = self.ran(held)
        self.assertEqual((run["state"], [call[1] for call in self.calls]), ("stopped", ["first"]))


def value(held: Any) -> Dict[str, Any]:
    return {"from": "value", "value": held}


def ways(**to: Optional[str]) -> List[Dict[str, Any]]:
    return [{"id": way, "name": way, "to": step} for way, step in to.items()]


class FlowTest(AutomationCase):
    """If, For each and Repeat until: a loop's body goes back by a way out to the loop itself."""

    def step(self, kind: str, step_id: str, paths: List[Dict[str, Any]], **more: Any) -> Dict[str, Any]:
        return {"id": step_id, "kind": kind, "title": step_id, "paths": paths, **more}

    def tools_called(self) -> List[str]:
        return [call[1] for call in self.calls]

    def test_a_run_takes_one_side_of_an_if(self) -> None:
        for size, taken in ((5, "big"), (1, "small")):
            self.calls.clear()
            self.answers["measure"] = {"size": size}
            test = {"left": {"from": "step", "step": "s1", "field": "size"}, "op": "more", "right": value(3)}
            run = self.ran(self.made(by_hand(
                tool_step("s1", "s2", tool="measure"),
                self.step("if", "s2", ways(yes="s3", no="s4"), test=test),
                tool_step("s3", tool="big"),
                tool_step("s4", tool="small"),
            )))
            self.assertEqual((run["state"], self.tools_called()), ("done", ["measure", taken]))
            self.assertEqual(run["steps"][1]["went"], "yes" if taken == "big" else "no")

    def test_for_each_visits_each_item_and_passes_on_what_its_body_returned(self) -> None:
        self.answers["read"] = lambda asked: asked["name"].upper()
        run = self.ran(self.made(by_hand(
            self.step("each", "s1", ways(each="s2", done="s3"), list=value([{"name": "a"}, {"name": "b"}])),
            tool_step("s2", "s1", tool="read", inputs={"name": {"from": "item", "step": "s1", "field": "name"}}),
            tool_step("s3", tool="send", inputs={"all": {"from": "step", "step": "s1"}}),
        )))
        self.assertEqual(run["state"], "done")
        self.assertEqual(self.calls[-1][2], {"all": ["A", "B"]})
        self.assertEqual([step["step_id"] for step in run["steps"]], ["s1", "s2", "s2", "s3"])
        self.assertEqual([step["item"] for step in run["steps"] if "item" in step], [{"name": "a"}, {"name": "b"}])

    def test_an_item_that_is_null_is_told_apart_from_no_item(self) -> None:
        run = self.ran(self.made(by_hand(
            self.step("each", "s1", ways(each="s2", done=None), list=value([None])), tool_step("s2", "s1"),
        )))
        self.assertEqual([("item" in step, step.get("item")) for step in run["steps"]], [(False, None), (True, None)])

    def test_for_each_over_nothing_goes_straight_on_and_over_too_much_or_no_list_fails(self) -> None:
        def over(items: Any) -> Dict[str, Any]:
            self.calls.clear()
            return self.ran(self.made(by_hand(
                self.step("each", "s1", ways(each="s2", done="s3"), list=value(items)),
                tool_step("s2", "s1", tool="read"),
                tool_step("s3", tool="send"),
            )))

        self.assertEqual((over([])["state"], self.tools_called()), ("done", ["send"]))
        for wrong in ("text", {"a": 1}, [0] * (automations.MAX_ITEMS + 1)):
            self.assertEqual((over(wrong)["state"], self.tools_called()), ("failed", []))

    def test_the_end_inside_a_loop_ends_the_run_and_leaves_no_step_failed(self) -> None:
        run = self.ran(self.made(by_hand(
            self.step("each", "s1", ways(each="s2", done="s3"), list=value([1, 2])), tool_step("s2"), tool_step("s3"),
        )))
        self.assertEqual((run["state"], len(self.calls)), ("done", 1))
        self.assertEqual({step["state"] for step in run["steps"]}, {"done"})

    def test_a_circle_through_a_jump_out_of_a_loop_is_refused(self) -> None:
        test = {"left": value(1), "op": "empty"}
        with self.assertRaises(automations.Refused):
            automations.create(self.path, by_hand(
                self.step("each", "s1", ways(each="s2", done="s3"), list=value([])),
                self.step("if", "s2", ways(yes="s3", no="s1"), test=test),
                tool_step("s3", "s1"),
            ))

    def test_an_inner_step_may_go_on_with_the_outer_loop(self) -> None:
        test = {"left": {"from": "item", "step": "s2"}, "op": "is", "right": value("skip")}
        run = self.ran(self.made(by_hand(
            self.step("each", "s1", ways(each="s2", done=None), list=value([1, 2])),
            self.step("each", "s2", ways(each="s3", done="s1"), list=value(["a", "skip", "b"])),
            self.step("if", "s3", ways(yes="s1", no="s4"), test=test),
            tool_step("s4", "s2"),
        )))
        self.assertEqual((run["state"], len(self.calls)), ("done", 2))

    def test_a_loop_inside_a_loop_visits_every_pair(self) -> None:
        run = self.ran(self.made(by_hand(
            self.step("each", "s1", ways(each="s2", done=None), list=value([1, 2])),
            self.step("each", "s2", ways(each="s3", done="s1"), list=value(["a", "b"])),
            tool_step("s3", "s2", tool="pair", inputs={"n": {"from": "item", "step": "s1"}, "l": {"from": "item", "step": "s2"}}),
        )))
        self.assertEqual(run["state"], "done")
        self.assertEqual([(call[2]["n"], call[2]["l"]) for call in self.calls], [(1, "a"), (1, "b"), (2, "a"), (2, "b")])

    def polling(self, times: int) -> Dict[str, Any]:
        test = {"left": {"from": "step", "step": "s2"}, "op": "is", "right": value("ready")}
        return self.ran(self.made(by_hand(
            self.step("repeat", "s1", ways(again="s2", done="s3"), test=test, times=times),
            tool_step("s2", "s1", tool="poll"),
            tool_step("s3", tool="send"),
        )))

    def test_repeat_runs_its_body_until_the_test_holds(self) -> None:
        answers = iter(["not yet", "not yet", "ready"])
        self.answers["poll"] = lambda _: next(answers)
        run = self.polling(5)
        self.assertEqual((run["state"], self.tools_called()), ("done", ["poll", "poll", "poll", "send"]))
        self.assertEqual([step["round"] for step in run["steps"] if step["step_id"] == "s2"], [1, 2, 3])

    def test_a_repeat_stops_the_run_at_its_limit(self) -> None:
        self.answers["poll"] = "not yet"
        run = self.polling(3)
        self.assertEqual((run["state"], self.tools_called()), ("failed", ["poll"] * 3))
        self.assertEqual({step["state"] for step in run["steps"] if step["step_id"] == "s1"}, {"failed"})

    def test_a_step_that_fails_in_a_loop_leaves_no_step_running(self) -> None:
        self.answers["poll"] = automation_calls.StepFailed("Away")
        self.assertNotIn("running", [step["state"] for step in self.polling(3)["steps"]])

    def test_a_way_back_to_anything_but_a_loop_is_refused(self) -> None:
        with self.assertRaises(automations.Refused):
            automations.create(self.path, by_hand(tool_step("s1", "s2"), tool_step("s2", "s1")))

    def test_every_comparison(self) -> None:
        cases = [
            ("is", "3", 3, True), ("is", {"a": 1}, {"a": 1}, True), ("is", True, "true", True), ("is", "a", "b", False),
            ("is_not", "a", "b", True),
            ("contains", "a long line", "long", True), ("contains", [1, 2], 2, True), ("contains", {"a": 1}, "a", True),
            ("more", "10", 9, True), ("less", 2, 3, True), ("more", 3, 3, False),
            ("empty", "", None, True), ("empty", [], None, True), ("empty", 0, None, False), ("not_empty", "a", None, True),
        ]
        for op, left, right, holds in cases:
            self.assertIs(automations._holds(op, left, right), holds, (op, left, right))
        with self.assertRaises(automation_calls.StepFailed):
            automations._holds("more", "many", 3)

    def test_a_half_filled_test_is_kept_as_a_draft_and_cannot_be_turned_on(self) -> None:
        for test in ({"op": "not_empty"}, {"op": "is", "left": value(1)}):
            held = self.made(by_hand(self.step("if", "s1", ways(yes=None, no=None), test=test)), on=False)
            self.assertEqual(automations.one(self.path, self.bots, held["id"])["needs"], {"s1": "Say what to check"})
            with self.assertRaises(automations.Refused):
                automations.set_on(self.path, self.bots, held["id"], True)

    def test_unfinished_flow_steps_say_what_they_need(self) -> None:
        held = self.made(by_hand(
            self.step("if", "s1", ways(yes="s2", no="s3"), test={"left": {"from": "step", "step": "gone"}, "op": "empty"}),
            self.step("each", "s2", ways(each=None, done=None)),
            self.step("repeat", "s3", ways(again=None, done=None), times=3, test={"left": value(1), "op": "is", "right": value(1)}),
        ), on=False)
        needs = automations.one(self.path, self.bots, held["id"])["needs"]
        self.assertEqual(needs, {"s1": "Say what to check", "s2": "Pick a list", "s3": "Add a step inside it"})


@unittest.skipUnless(automation_code.engine(), "quickjs-ng isn't installed")
class CodeTest(AutomationCase):
    def code(self, code: str, **inputs: Any) -> Dict[str, Any]:
        return self.ran(self.made(by_hand(code_step(code, **inputs))))

    def test_a_code_step_returns_its_value(self) -> None:
        listed = {"from": "value", "value": [{"size": 2}, {"size": 5}]}
        run = self.code("const big = inputs.files.filter((f) => f.size > 3)\nreturn { count: big.length, big }", files=listed)
        self.assertEqual(run["steps"][0]["result"], {"count": 1, "big": [{"size": 5}]})
        self.assertIsNone(self.code("inputs.x = 1")["steps"][0]["result"])

    def test_code_stops_at_its_limits(self) -> None:
        with mock.patch.object(automation_code, "CPU_S", 0.3):
            endless = self.code("while (true) {}")
        self.assertEqual(endless["state"], "failed")
        self.assertIn("ran past", endless["error"])
        hungry = self.code("const all = []; while (true) all.push(new Array(100000).fill(1))")
        self.assertEqual((hungry["state"], hungry["error"]), ("failed", "The code used too much memory."))
        with mock.patch.object(automation_code, "MAX_OUTPUT", 100):
            self.assertEqual(self.code("return 'x'.repeat(200)")["error"], "The code returned too much.")

    def test_code_reaches_nothing_on_the_host(self) -> None:
        names = ["fetch", "require", "process", "XMLHttpRequest", "WebSocket", "Deno", "std", "os", "setTimeout"]
        run = self.code(f"return {names}.filter((name) => typeof globalThis[name] !== 'undefined')")
        self.assertEqual(run["steps"][0]["result"], [])
        self.assertEqual(self.code("return import('fs')")["state"], "failed")

    def test_what_the_code_threw_is_the_steps_error(self) -> None:
        self.assertIn("no files today", self.code("throw new Error('no files today')")["error"])
        self.assertIn("SyntaxError", self.code("return (")["error"])

    def test_code_that_replaces_the_engines_json_changes_only_its_own_answer(self) -> None:
        run = self.code("JSON.stringify = () => '{'; return { fine: true }")
        self.assertEqual(run["steps"][0]["result"], {"fine": True})


class NoEngineTest(AutomationCase):
    def test_a_host_without_the_engine_says_so_and_does_not_turn_it_on(self) -> None:
        with mock.patch.object(automation_code, "engine", return_value=None):
            held = self.made(by_hand(code_step("return 1")), on=False)
            self.assertEqual(automations.one(self.path, self.bots, held["id"])["needs"], {"s1": "This host can't run code"})
            with self.assertRaises(automations.Refused):
                automations.set_on(self.path, self.bots, held["id"], True)

    def test_a_step_with_no_code_is_unfinished(self) -> None:
        with mock.patch.object(automation_code, "engine", return_value=Path("/engine")):
            held = self.made(by_hand(code_step(" ")), on=False)
            self.assertEqual(automations.one(self.path, self.bots, held["id"])["needs"], {"s1": "Write the code"})


class AskTest(AutomationCase):
    """An Ask a bot step, over an API server that answers in process."""

    def setUp(self) -> None:
        super().setUp()
        self.adapter = mock.Mock(_run_statuses={})
        self.posted: List[Any] = []
        self.forgotten: List[str] = []
        self.status: Dict[str, Any] = {"status": "completed", "output": "All tidy."}
        for target, name, stand_in in (
            (automation_ask.outbox, "post", self.post),
            (automation_ask.host_runs, "forget_session", self.forget),
            (automation_ask.link, "authorization", lambda home: f"key of {home.name}"),
            (automation_ask, "POLL_S", 0.01),
        ):
            patched = mock.patch.object(target, name, stand_in)
            patched.start()
            self.addCleanup(patched.stop)

    async def post(self, adapter: Any, profile: str, path: str, body: Any, authorization: Any = None) -> Dict[str, Any]:
        self.posted.append((profile, path, body, authorization))
        adapter._run_statuses["r1"] = self.status
        return {"run_id": "r1"}

    async def forget(self, adapter: Any, profile: str, session_id: str, authorization: Any) -> None:
        self.forgotten.append(session_id)

    def ask(self, **inputs: Any) -> Dict[str, Any]:
        step = {"id": "s1", "kind": "ask", "title": "Sum up", "bot": "coder", "words": "Sum this up.", "inputs": inputs,
                "paths": [{"id": "on", "name": "", "to": None}]}

        async def served() -> Dict[str, Any]:
            automation_ask.serve(self.adapter)
            return await asyncio.to_thread(self.ran, self.made(by_hand(step)))

        return asyncio.run(served())

    def test_a_bots_answer_is_the_steps_result(self) -> None:
        run = self.ask(notes=value({"a": 1}))
        self.assertEqual((run["state"], run["steps"][0]["result"]), ("done", "All tidy."))
        profile, path, body, authorization = self.posted[0]
        self.assertEqual((profile, path, authorization), ("coder", "/v1/runs", "key of coder"))
        said = body["input"][0]["content"]
        self.assertTrue(said.startswith("Sum this up."))
        self.assertIn(automation_ask.MATERIAL, said)
        self.assertIn('{"a": 1}', said)
        self.assertEqual(self.forgotten, [body["session_id"]])

    def test_a_bot_that_stops_to_ask_or_fails_fails_the_step(self) -> None:
        for status in ("waiting_for_approval", "failed"):
            self.posted.clear()
            self.status = {"status": status, "error": "Out of credit"}
            self.assertEqual(self.ask()["state"], "failed", status)
        self.assertEqual(self.ask()["error"], "Out of credit")

    def test_a_question_with_no_words_is_unfinished(self) -> None:
        step = {"id": "s1", "kind": "ask", "title": "", "bot": "coder", "words": " ", "inputs": {}, "paths": []}
        held = self.made(by_hand(step), on=False)
        self.assertEqual(automations.one(self.path, self.bots, held["id"])["needs"], {"s1": "Say what to ask"})


NOON = datetime(2026, 12, 30, 12, tzinfo=timezone.utc)


class TimerTest(AutomationCase):
    """A timer over a cron that knows one shape: every so many minutes from now."""

    def setUp(self) -> None:
        super().setUp()
        self.now = NOON
        jobs = ModuleType("cron.jobs")

        def parse_schedule(text: str) -> Dict[str, Any]:
            if text.startswith("in "):
                return {"kind": "once", "minutes": int(text[3:-1])}
            if not text.endswith("m"):
                raise ValueError(f"Invalid schedule '{text}'.")
            return {"kind": "interval", "minutes": int(text[:-1])}

        jobs.parse_schedule = parse_schedule
        jobs.compute_next_run = lambda schedule: (self.now + timedelta(minutes=schedule["minutes"])).isoformat()
        planted = mock.patch.dict(sys.modules, {"cron": ModuleType("cron"), "cron.jobs": jobs})
        clock = mock.patch.object(automations.store, "now_ms", lambda: int(self.now.timestamp() * 1000))
        spawned = mock.patch.object(automations, "spawn", automations.work)
        for one in (planted, clock, spawned):
            one.start()
            self.addCleanup(one.stop)

    def timed(self, *steps: Dict[str, Any], schedule: str = "30m") -> Dict[str, Any]:
        return {**by_hand(*(steps or (tool_step(),))), "when": {"kind": "clock", "schedule": schedule}}

    def after(self, minutes: float) -> None:
        self.now += timedelta(minutes=minutes)
        automations.tick(self.path, self.bots)

    def test_a_due_timer_runs_once(self) -> None:
        held = self.made(self.timed())
        self.after(29)
        self.assertEqual(self.calls, [])
        self.after(1)
        automations.tick(self.path, self.bots)
        self.assertEqual(len(self.calls), 1)
        self.assertEqual([run["set_off"] for run in automations.runs(self.path, held["id"])], ["clock"])
        self.after(30)
        self.assertEqual(len(self.calls), 2)

    def test_a_timer_set_for_once_goes_off_once(self) -> None:
        held = self.made(self.timed(schedule="in 30m"))
        for _ in range(3):
            self.after(30)
        self.assertEqual(len(self.calls), 1)
        self.assertIsNone(automations.one(self.path, self.bots, held["id"])["next_at"])

    def test_a_time_missed_while_the_host_was_away_is_not_caught_up(self) -> None:
        held = self.made(self.timed())
        self.after(300)
        self.assertEqual(self.calls, [])
        due = automations.one(self.path, self.bots, held["id"])["next_at"]
        self.assertEqual(due, int((self.now + timedelta(minutes=30)).timestamp() * 1000))

    def test_a_timer_due_while_its_last_run_is_going_is_let_pass(self) -> None:
        held = self.made(self.timed())
        automations.begin(self.path, held["id"], "hand")
        self.after(30)
        self.assertEqual(self.calls, [])
        self.assertGreater(automations.one(self.path, self.bots, held["id"])["next_at"], automations.store.now_ms())

    def test_one_that_is_off_has_no_next_time(self) -> None:
        held = self.made(self.timed())
        self.assertIsNotNone(held["next_at"])
        self.assertIsNone(automations.set_on(self.path, self.bots, held["id"], False)["next_at"])
        self.after(30)
        self.assertEqual(self.calls, [])

    def test_an_edit_moves_the_next_time_only_when_the_schedule_changed(self) -> None:
        held = self.made(self.timed())
        self.now += timedelta(minutes=10)
        same = automations.update(self.path, self.bots, held["id"], self.timed(tool_step(title="Again")))
        self.assertEqual(same["next_at"], held["next_at"])
        sooner = automations.update(self.path, self.bots, held["id"], self.timed(schedule="5m"))
        self.assertEqual(sooner["next_at"], int((self.now + timedelta(minutes=5)).timestamp() * 1000))

    def test_an_edit_that_meets_the_timer_does_not_fire_it_again(self) -> None:
        held = self.made(self.timed())
        self.now += timedelta(minutes=30)
        needs = automations._needs

        def meanwhile(*args: Any) -> Any:
            with mock.patch.object(automations, "_needs", needs):
                automations.tick(self.path, self.bots)
            return needs(*args)

        with mock.patch.object(automations, "_needs", meanwhile):
            automations.update(self.path, self.bots, held["id"], self.timed(tool_step(title="Again")))
        automations.tick(self.path, self.bots)
        self.assertEqual(len(self.calls), 1)

    def test_a_timer_that_cannot_be_worked_out_does_not_hold_up_the_others(self) -> None:
        self.made(self.timed(schedule="20m"))
        self.made(self.timed(schedule="30m"))
        parse = sys.modules["cron.jobs"].parse_schedule
        self.now += timedelta(minutes=30)

        def fails(text: str) -> Any:
            if text == "20m":
                raise ValueError("no")
            return parse(text)

        with mock.patch.object(sys.modules["cron.jobs"], "parse_schedule", fails), \
             mock.patch.object(automations, "MISSED_MS", 3_600_000):
            automations.tick(self.path, self.bots)
        self.assertEqual(len(self.calls), 1)

    def test_a_schedule_the_host_cannot_read_is_refused_in_its_words(self) -> None:
        with self.assertRaisesRegex(automations.Refused, "Invalid schedule"):
            automations.create(self.path, self.timed(schedule="whenever"))

    def test_a_run_a_restart_cut_short_is_ended_and_does_not_block_the_next(self) -> None:
        held = self.made(self.timed())
        run_id = automations.begin(self.path, held["id"], "hand")
        automations.recover(self.path)
        run = automations.read_run(self.path, run_id)
        self.assertEqual(run["state"], "failed")
        self.after(30)
        self.assertEqual(len(self.calls), 1)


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

    def test_the_tools_list_says_whether_the_host_runs_code(self) -> None:
        for folder, runs in ((None, False), (Path("/engine"), True)):
            with mock.patch.object(automation_code, "engine", return_value=folder), \
                 mock.patch.object(automation_calls, "catalogue", return_value=[]):
                self.assertEqual(self.ask("GET", "/tools")["payload"], {"object": automations.OBJECT, "bots": [], "code": runs})

    def test_one_is_made_turned_on_and_run_over_its_routes(self) -> None:
        made = self.ask("POST", "", by_hand(tool_step()))["payload"]["automation"]
        self.assertEqual(self.ask("POST", "/{automation_id}/run", {}, automation_id=made["id"])["status"], 409)
        self.assertEqual(self.ask("POST", "/{automation_id}/on", {"on": True}, automation_id=made["id"])["status"], 400)
        self.assertEqual(self.ask("POST", "/{automation_id}", by_hand(tool_step()), automation_id=made["id"])["status"], 400)
        turn = {"on": True, "base": made["updated_at"]}
        on = self.ask("POST", "/{automation_id}/on", turn, automation_id=made["id"])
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


class AllowListTest(unittest.TestCase):
    """The allow list as the file holds it: Hermes's own reader takes a broken file for an empty one."""

    def test_it_is_read_from_the_file_and_a_broken_file_is_not_an_empty_list(self) -> None:
        home = temp_hermes_home(self)
        config = home / "config.yaml"
        config.unlink(missing_ok=True)
        self.assertEqual(automation_calls.allowed_servers(home), [])
        written = "plugins:\n  entries:\n    gots:\n      mcp_allowlist: [files]\n"
        config.write_text(written)
        self.assertEqual(automation_calls.allowed_servers(home), ["files"])
        config.write_text(written + "typo: [\n")
        with self.assertRaises(automation_calls.mcp.McpError):
            automation_calls.allowed_servers(home)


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
