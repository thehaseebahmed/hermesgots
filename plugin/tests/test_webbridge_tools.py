"""The ``webbridge_*`` tools: what each mode lets a bot use, what each tool sends the daemon, and every
way a call is refused, each by its code. The daemon is a small HTTP server in the test.

Run: python3 -m unittest plugin.tests.test_webbridge_tools -v
"""

from __future__ import annotations

import base64
import http.server
import json
import threading
import unittest
from pathlib import Path
from unittest import mock
from typing import Any, Dict, List, Optional

from plugin import browser_sessions, webbridge, webbridge_tools
from plugin.store import db_path
from plugin.tests._helpers import temp_hermes_home

JPEG = b"\xff\xd8\xff\xe0" + b"0" * 32
PDF = b"%PDF-1.7\n" + b"0" * 32


class CommandDaemon:
    """Answers ``POST /command`` with what the test queued for each action, recording every call."""

    def __init__(self, test: unittest.TestCase) -> None:
        self.calls: List[Dict[str, Any]] = []
        self.answers: Dict[str, Any] = {}
        self.status = 200
        daemon = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_POST(self) -> None:  # noqa: N802 -- the stdlib's name
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                daemon.calls.append(body)
                answer = daemon.answers.get(body["action"], {"ok": True, "data": {"success": True}})
                raw = answer if isinstance(answer, bytes) else json.dumps(answer).encode()
                self.send_response(daemon.status)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(raw)

            def log_message(self, *_args: Any) -> None:
                pass

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        test.addCleanup(self.server.server_close)
        test.addCleanup(self.server.shutdown)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"


class ToolsTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.path = db_path(self.home)
        self.daemon = CommandDaemon(self)

    def mode(self, mode: str, scripts: bool = False) -> None:
        webbridge.save(self.path, {"mode": mode, "url": self.daemon.url, "scripts": scripts})

    def call(self, name: str, args: Optional[Dict[str, Any]] = None, task: str = "task-1") -> Dict[str, Any]:
        return json.loads(webbridge_tools.handler(name)(args or {}, task_id=task))

    # Which tools a mode leaves a bot.

    def test_the_built_in_mode_refuses_every_webbridge_tool_and_sends_nothing(self) -> None:
        self.mode("builtin")
        for name in webbridge_tools.TOOLS:
            self.assertEqual(self.call(name)["code"], "webbridge_off", name)
            self.assertEqual(webbridge_tools.before_tool(name)["action"], "block", name)
            self.assertIn(webbridge_tools.before_tool(name)["code"], ("webbridge_off", "browser_off"))
        self.assertIsNone(webbridge_tools.before_tool("browser_exec"))
        self.assertEqual(self.daemon.calls, [])

    def test_alongside_leaves_both_browsers(self) -> None:
        self.mode("alongside")
        for name in (*webbridge_tools.TOOLS, *webbridge_tools.BUILTIN_TOOLS):
            self.assertIsNone(webbridge_tools.before_tool(name), name)

    def test_webbridge_alone_switches_the_built_in_browser_off(self) -> None:
        self.mode("webbridge")
        for name in webbridge_tools.BUILTIN_TOOLS:
            self.assertEqual(webbridge_tools.before_tool(name)["action"], "block", name)
            self.assertIn(webbridge_tools.before_tool(name)["code"], ("webbridge_off", "browser_off"))
        self.assertIsNone(webbridge_tools.before_tool("webbridge_navigate"))
        self.assertIsNone(webbridge_tools.before_tool("terminal"))

    def test_a_user_holding_their_chrome_keeps_every_webbridge_tool_out_and_sends_nothing(self) -> None:
        self.addCleanup(webbridge._holds.clear)
        self.mode("alongside", scripts=True)
        webbridge.hold(self.path, "human")
        for name in webbridge_tools.TOOLS:
            self.assertEqual(webbridge_tools.before_tool(name)["code"], "webbridge_held", name)
            self.assertEqual(self.call(name, {"url": "https://example.com", "text": "x"})["code"], "webbridge_held", name)
        self.assertEqual(self.daemon.calls, [])
        self.assertIsNone(webbridge_tools.before_tool("browser_exec"))
        webbridge.hold(self.path, "bot")
        self.assertIsNone(webbridge_tools.before_tool("webbridge_navigate"))
        self.call("webbridge_snapshot")
        self.assertEqual([call["action"] for call in self.daemon.calls], ["snapshot"])

    def test_the_hold_comes_before_the_scripts_switch_on_both_gates(self) -> None:
        self.addCleanup(webbridge._holds.clear)
        self.mode("alongside", scripts=False)
        webbridge.hold(self.path, "human")
        self.assertEqual(self.call("webbridge_eval", {"code": "1"})["code"], "webbridge_held")
        self.assertEqual(webbridge_tools.before_tool("webbridge_eval")["code"], "webbridge_held")
        webbridge.hold(self.path, "bot")
        self.assertEqual(self.call("webbridge_eval", {"code": "1"})["code"], "scripts_off")
        self.assertEqual(self.daemon.calls, [])

    def test_a_hold_that_cant_be_read_keeps_the_tools_out(self) -> None:
        self.mode("alongside")
        with mock.patch.object(webbridge_tools, "_human_holds", side_effect=RuntimeError("store")):
            self.assertEqual(webbridge_tools.before_tool("webbridge_navigate")["code"], "webbridge_held")
            self.assertIsNone(webbridge_tools.before_tool("browser_exec"))

    def test_a_switched_off_tool_is_refused_as_off_even_while_the_user_holds_chrome(self) -> None:
        self.addCleanup(webbridge._holds.clear)
        self.mode("builtin")
        webbridge.hold(self.path, "human")
        self.assertEqual(webbridge_tools.before_tool("webbridge_navigate")["code"], "webbridge_off")
        self.assertEqual(self.call("webbridge_navigate")["code"], "webbridge_off")

    def test_an_agent_is_built_with_only_the_tools_its_mode_allows(self) -> None:
        def agent() -> Any:
            names = ["browser_exec", "browser_cdp", "webbridge_navigate", "terminal"]
            return type("Agent", (), {
                "tools": [{"type": "function", "function": {"name": n}} for n in names],
                "valid_tool_names": set(names),
            })()

        for mode, kept in (
            ("builtin", {"browser_exec", "browser_cdp", "terminal"}),
            ("alongside", {"browser_exec", "browser_cdp", "webbridge_navigate", "terminal"}),
            ("webbridge", {"webbridge_navigate", "terminal"}),
        ):
            self.mode(mode)
            built = agent()
            webbridge_tools.trim_agent(built)
            self.assertEqual(built.valid_tool_names, kept, mode)
            self.assertEqual({t["function"]["name"] for t in built.tools}, kept, mode)

    # What a tool sends.

    def test_navigate_sends_the_tasks_group_and_records_the_browser_tabs_row(self) -> None:
        self.mode("alongside")
        self.daemon.answers["navigate"] = {"ok": True, "data": {"success": True, "url": "https://x.example/", "tabId": 7}}
        answered = self.call("webbridge_navigate", {"url": "https://x.example", "new_tab": True, "group_title": "Shop"})
        self.assertEqual(answered["tabId"], 7)
        sent = self.daemon.calls[-1]
        self.assertEqual(sent["action"], "navigate")
        self.assertEqual(sent["session"], "gots-task-1")
        self.assertEqual(sent["args"], {"url": "https://x.example", "newTab": True, "group_title": "Shop"})
        row = browser_sessions.recent(self.home)[0]
        self.assertEqual((row["id"], row["url"], row["browser"]), ("webbridge:task-1", "https://x.example/", "webbridge"))
        # A navigate with no task writes no row.
        webbridge_tools.handler("webbridge_navigate")({"url": "https://y.example"})
        self.assertEqual(len(browser_sessions.recent(self.home)), 1)

    def test_each_task_has_its_own_group(self) -> None:
        self.mode("alongside")
        self.call("webbridge_snapshot", task="a")
        self.call("webbridge_snapshot", task="b/../c")
        self.assertEqual([c["session"] for c in self.daemon.calls], ["gots-a", "gots-bc"])

    def test_wait_needs_something_to_wait_for(self) -> None:
        self.mode("alongside")
        self.assertEqual(self.call("webbridge_wait", {"frame": "any"})["code"], "bad_request")
        self.call("webbridge_wait", {"text": "Added to cart"})
        self.assertEqual(self.daemon.calls[-1]["args"], {"text": "Added to cart"})

    def test_a_screenshot_is_kept_on_this_host_from_cdp(self) -> None:
        self.mode("alongside")
        self.daemon.answers["cdp"] = {"ok": True, "data": {"data": base64.b64encode(JPEG).decode()}}
        answered = self.call("webbridge_screenshot")
        self.assertTrue(Path(answered["path"]).read_bytes().startswith(b"\xff\xd8"))
        self.assertTrue(answered["path"].startswith(str(self.home / "plugin-data" / "gots" / "webbridge")))
        self.assertEqual(self.daemon.calls[-1]["args"]["method"], "Page.captureScreenshot")
        second = self.call("webbridge_screenshot")["path"]
        self.assertNotEqual(second, answered["path"], "two captures never share a name")
        self.assertEqual(Path(second).parent.name, "gots-task-1", "the task's own folder")
        self.daemon.answers["close_session"] = {"ok": True, "data": {}}
        self.call("webbridge_session_close")
        self.assertFalse(Path(second).parent.exists(), "closing the group deletes its captures")

    def test_a_capture_that_isnt_what_was_asked_for_is_refused(self) -> None:
        self.mode("alongside")
        self.daemon.answers["cdp"] = {"ok": True, "data": {"data": base64.b64encode(JPEG).decode()}}
        self.assertEqual(self.call("webbridge_pdf_save")["code"], "bad_capture")
        self.daemon.answers["cdp"] = {"ok": True, "data": {"data": "not base64!"}}
        self.assertEqual(self.call("webbridge_screenshot")["code"], "bad_capture")
        self.daemon.answers["cdp"] = {"ok": True, "data": {"data": base64.b64encode(PDF).decode()}}
        self.assertTrue(Path(self.call("webbridge_pdf_save")["path"]).read_bytes().startswith(b"%PDF-"))

    # Page scripts.

    def test_page_scripts_are_refused_until_the_owner_turns_them_on(self) -> None:
        self.mode("webbridge")
        for name, args in (
            ("webbridge_eval", {"code": "1"}),
            ("webbridge_cdp", {"method": "Input.dispatchKeyEvent"}),
            ("webbridge_network", {"cmd": "list"}),
        ):
            self.assertEqual(self.call(name, args)["code"], "scripts_off", name)
        # One element's capture reads its box by a script, so it is refused too: no script runs.
        self.assertEqual(self.call("webbridge_screenshot", {"selector": "#cart"})["code"], "scripts_off")
        self.assertEqual(self.daemon.calls, [])
        self.mode("webbridge", scripts=True)
        self.daemon.answers["evaluate"] = {"ok": True, "data": {"type": "number", "value": 2}}
        self.assertEqual(self.call("webbridge_eval", {"code": "1+1"})["value"], 2)

    # Failures, each by its code.

    def test_the_daemons_own_code_comes_through(self) -> None:
        self.mode("alongside")
        self.daemon.answers["snapshot"] = {
            "ok": False,
            "error": {"code": "extension_not_connected", "message": "Open Chrome."},
        }
        answered = self.call("webbridge_snapshot")
        self.assertEqual((answered["code"], answered["error"]), ("extension_not_connected", "Open Chrome."))

    def test_a_tunnel_in_front_of_a_dead_daemon_reads_as_down(self) -> None:
        self.mode("alongside")
        self.daemon.status = 502
        self.daemon.answers["snapshot"] = b""
        self.assertEqual(self.call("webbridge_snapshot")["code"], "daemon_down")
        self.daemon.status = 200
        self.assertEqual(self.call("webbridge_snapshot")["code"], "daemon_down")

    def test_something_else_answering_is_not_webbridge(self) -> None:
        self.mode("alongside")
        self.daemon.answers["snapshot"] = b"<html></html>"
        self.assertEqual(self.call("webbridge_snapshot")["code"], "not_webbridge")
        self.daemon.answers["snapshot"] = {"data": 1}
        self.assertEqual(self.call("webbridge_snapshot")["code"], "not_webbridge")

    def test_nobody_listening_is_unreachable(self) -> None:
        self.mode("alongside")
        self.daemon.server.shutdown()
        self.daemon.server.server_close()
        self.assertEqual(self.call("webbridge_snapshot")["code"], "unreachable")


class RegisterTest(unittest.TestCase):
    def test_every_tool_is_registered_in_the_gots_toolset_by_its_schemas_name(self) -> None:
        seen: List[Dict[str, Any]] = []
        ctx = type("Ctx", (), {"register_tool": lambda self, **kw: seen.append(kw)})()
        self.assertTrue(webbridge_tools.register(ctx))
        self.assertEqual({one["name"] for one in seen}, set(webbridge_tools.TOOLS))
        for one in seen:
            self.assertEqual(one["toolset"], "gots")
            self.assertEqual(one["schema"]["name"], one["name"])
            self.assertTrue(one["name"].startswith("webbridge_"))


if __name__ == "__main__":
    unittest.main()
