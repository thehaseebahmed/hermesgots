"""A bot's phone through DroidPod: pairing by Device Flow, the tools, the hold, the phone drawn and
driven, and a chat that waited for the phone sent on. DroidPod is a small HTTP server in the test that
answers its OAuth and MCP endpoints with DroidPod 1.3.1's recorded tool list and answers.

Run: python3 -m unittest plugin.tests.test_phone -v
"""

from __future__ import annotations

import base64
import http.server
import json
import threading
import unittest
import urllib.parse
from typing import Any, Dict, List
from unittest import mock

from plugin import outbox, phone, phone_focus, phone_tools, phone_view, push
from plugin.host_env import read_env
from plugin.store import db_path
from plugin.tests._helpers import make_fake_agent, temp_hermes_home

JPEG = base64.b64encode(b"\xff\xd8\xff\xe0" + b"0" * 32).decode()
CHAT = "gots-chat-1"
TREE = ('screen: package=com.android.calculator2 screen_on=true is_locked=false ime_visible=false truncated=false nodes=2\n'
        '[1] Button "7" #digit_7 clickable [0,1200,360,1400]\n'
        '[2] EditText "Search" editable [40,100,1040,200]')


class DroidPod:
    """Answers as DroidPod 1.3.1 does: discovery, registration, Device Flow, refresh and ``/mcp``."""

    def __init__(self, test: unittest.TestCase) -> None:
        self.calls: List[Dict[str, Any]] = []
        self.tokens = {"access": "tok-1", "refresh": "ref-1"}
        self.approved = False
        self.declined = False
        self.sessions: List[str] = []
        self.unauthorized: List[str] = []
        self.results: Dict[str, Dict[str, Any]] = {}
        self.tools = json.loads(phone_tools.CONTRACT.read_text(encoding="utf-8"))["result"]["tools"]
        pod = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def send(self, status: int, body: Any, headers: Dict[str, str] = None) -> None:
                raw = json.dumps(body).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                for key, value in (headers or {}).items():
                    self.send_header(key, value)
                self.end_headers()
                self.wfile.write(raw)

            def do_GET(self) -> None:  # noqa: N802 -- the stdlib's name
                if self.path == "/.well-known/oauth-authorization-server":
                    base = pod.origin
                    return self.send(200, {
                        "issuer": base,
                        "registration_endpoint": f"{base}/oauth/register",
                        "device_authorization_endpoint": f"{base}/oauth/device",
                        "token_endpoint": f"{base}/oauth/token",
                    })
                self.send(404, {})

            def do_POST(self) -> None:  # noqa: N802 -- the stdlib's name
                raw = self.rfile.read(int(self.headers["Content-Length"]))
                if self.path == "/oauth/register":
                    pod.calls.append({"register": json.loads(raw)})
                    return self.send(201, {"client_id": "client-1"})
                form = dict(urllib.parse.parse_qsl(raw.decode())) if self.path.startswith("/oauth/") else {}
                if self.path == "/oauth/device":
                    pod.calls.append({"device": form})
                    return self.send(200, {
                        "device_code": "dev-secret", "user_code": "ABCD-EFGH-IJKL",
                        "verification_uri": f"{pod.origin}/oauth/device",
                        "verification_uri_complete": f"{pod.origin}/oauth/device?user_code=ABCD",
                        "expires_in": 600, "interval": 1,
                    })
                if self.path == "/oauth/token":
                    pod.calls.append({"token": form})
                    if form.get("grant_type") == "refresh_token":
                        if form.get("refresh_token") != pod.tokens["refresh"]:
                            return self.send(400, {"error": "invalid_grant"})
                        pod.tokens = {"access": "tok-2", "refresh": "ref-2"}
                        return self.send(200, {"access_token": "tok-2", "refresh_token": "ref-2"})
                    if pod.declined:
                        return self.send(400, {"error": "access_denied"})
                    if not pod.approved:
                        return self.send(400, {"error": "authorization_pending"})
                    return self.send(200, {"access_token": pod.tokens["access"], "refresh_token": pod.tokens["refresh"]})
                if self.path == "/mcp":
                    if self.headers.get("Authorization") != f"Bearer {pod.tokens['access']}":
                        pod.unauthorized.append(self.headers.get("Authorization") or "")
                        return self.send(401, {"error": "invalid_token"})
                    message = json.loads(raw)
                    pod.sessions.append(self.headers.get("Mcp-Session-Id") or "")
                    if "id" not in message:
                        self.send_response(202)
                        self.end_headers()
                        return
                    if message["method"] == "initialize":
                        return self.send(200, {"jsonrpc": "2.0", "id": message["id"], "result": {
                            "protocolVersion": "2025-06-18", "serverInfo": {"name": "droidpod", "version": "1.3.1"},
                        }}, {"Mcp-Session-Id": "s-1"})
                    if message["method"] == "tools/list":
                        return self.send(200, {"jsonrpc": "2.0", "id": message["id"], "result": {"tools": pod.tools}})
                    name, args = message["params"]["name"], message["params"].get("arguments") or {}
                    pod.calls.append({"tool": name, "arguments": args})
                    return self.send(200, {"jsonrpc": "2.0", "id": message["id"], "result": pod.tool(name, args)})
                self.send(404, {})

            def log_message(self, *_args: Any) -> None:
                pass

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, args=(0.02,), daemon=True).start()
        test.addCleanup(self.server.server_close)
        test.addCleanup(self.server.shutdown)
        self.origin = f"http://127.0.0.1:{self.server.server_address[1]}"

    def text(self, payload: Dict[str, Any], is_error: bool = False) -> Dict[str, Any]:
        answer: Dict[str, Any] = {"content": [{"type": "text", "text": json.dumps(payload)}]}
        if is_error:
            answer["isError"] = True
        return answer

    def tool(self, name: str, args: Dict[str, Any] = None) -> Dict[str, Any]:
        if name in self.results:
            return self.results[name]
        if name.startswith("phone_"):
            # DroidPod 1.x answers a removed 0.x tool with a preflight legacy_tool result; nothing runs.
            return self.text({"ok": False, "stage": "preflight", "executed": False, "calls": 0,
                              "mutating_calls": 0, "outcome": "not_sent", "error_code": "legacy_tool",
                              "error": "Removed 0.x tool.",
                              "hint": "DroidPod 1.0 uses run, help, screenshot, status, scripts, release."}, True)
        if name == "status":
            return self.text({"api_version": "1.0", "screen_on": True, "is_locked": True,
                              "foreground_package": "launcher", "model": "Pixel 4",
                              "screen_size": [1080, 2340],
                              "issues": [{"code": "battery_optimized", "user_action": "x"}], "last_actions": []})
        if name == "screenshot":
            meta = {"image_width": 360, "image_height": 780, "screen_width": 1080, "screen_height": 2340,
                    "screenshot_id": "shot-1", "package": "com.android.calculator2"}
            return {"content": [{"type": "image", "data": JPEG, "mimeType": "image/jpeg"},
                                {"type": "text", "text": json.dumps(meta)}]}
        if name == "request_control":
            return self.text({"outcome": "sent", "state": "pending", "url": f"{self.origin}/take#invite-1",
                              "expires_in": 300, "message": "Share this link."})
        if name == "release":
            return self.text({"released": True})
        if name == "help":
            return self.text({"namespaces": ["phone"], "guides": ["guide:phone"]})
        if name == "run":
            code = str((args or {}).get("code") or "")
            mutating = any(method in code for method in (
                "phone.click", "phone.type", "phone.scroll", "phone.drag", "phone.pinch", "phone.key",
                "phone.globalAction", "phone.openApp", "phone.openUrl", "phone.notificationAction",
                "phone.replyNotification", "phone.clipboard",
            ))
            if mutating:
                result: Dict[str, Any] = {"outcome": "sent",
                                          "screen": {"format": "compact", "tree": TREE,
                                                     "package": "com.android.calculator2", "screen_on": True,
                                                     "is_locked": False, "ime_visible": False, "truncated": False,
                                                     "node_count": 2, "windows": []}}
            elif "phone.read" in code:
                result = {"package": "com.android.calculator2", "screen_on": True, "is_locked": False,
                          "nodes": [{"node_id": 1, "class": "Button", "text": "7", "bounds": [0, 1200, 360, 1400],
                                     "enabled": True}],
                          "truncated": False, "node_count": 1, "windows": []}
            else:
                result = {"outcome": "not_sent"}
            return self.text({"ok": True, "stage": "execute", "executed": True, "calls": 1 if mutating else 0,
                              "mutating_calls": 1 if mutating else 0,
                              "outcome": "sent" if mutating else "not_sent",
                              "result": result, "logs": [], "outputs": {}})
        return self.text({"ok": False, "error_code": "unknown_tool"})

    def sent(self, name: str) -> List[Dict[str, Any]]:
        return [one["arguments"] for one in self.calls if one.get("tool") == name]

    def wire_calls(self) -> List[str]:
        return [str(one["tool"]) for one in self.calls if "tool" in one]


class PhoneCase(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.path = db_path(self.home)
        self.pod = DroidPod(self)
        self.pushed: List[Any] = []
        self.watched: List[Any] = []
        agent = make_fake_agent(lambda key: read_env(self.home).get(key, ""))
        agent.start()
        self.addCleanup(agent.stop)
        for target, name, value in (
            (phone, "SCHEMES", ("https", "http")),
            (phone, "_sessions", {}),
            (phone_view, "_frames", {}),
            (phone_focus, "_trees", {}),
            (phone_focus, "_shots", {}),
            (phone_focus, "_screens", {}),
            (phone_focus, "_points", {}),
            (phone_view, "_status", {}),
            (phone_view, "FRAME_KEEP_S", -1),
            (push, "_gots_chat", lambda _path, session: str(session).startswith("gots-")),
            (push, "notify", lambda *args, **kw: self.pushed.append((args[0], args[1], kw["body"]))),
            (outbox, "watch", lambda *args, **_k: self.watched.append(args)),
        ):
            patcher = mock.patch.object(target, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def pair(self) -> Dict[str, Any]:
        """Pairs with the work the thread would run kept, then runs it once the owner approved."""
        kept: List[Any] = []
        answer = phone.pair(self.path, self.home, self.pod.origin + "/mcp", "Gots", start=kept.append)
        self.pod.approved = True
        with mock.patch.object(threading.Event, "wait", lambda *_a: False):
            kept[0]()
        return answer

    def tool(self, name: str, session: str = CHAT, **args: Any) -> Any:
        return json.loads(phone_tools.handler(name)(args, task_id=session))

    def queued(self, session: str = CHAT) -> List[str]:
        return [item["text"] for item in outbox.read(self.path, session)["items"]]


class PairingTest(PhoneCase):
    def test_pairing_shows_the_code_and_keeps_the_token_in_the_bots_env(self) -> None:
        answer = self.pair()
        self.assertEqual(answer["status"], phone.PAIRING)
        self.assertEqual(answer["pairing"]["user_code"], "ABCD-EFGH-IJKL")
        self.assertTrue(answer["pairing"]["verify_url"].startswith(self.pod.origin + "/"))
        self.assertEqual(phone.state_of(self.path)["status"], phone.READY)
        env = read_env(self.home)
        self.assertEqual((env[phone.TOKEN_ENV], env[phone.REFRESH_ENV]), ("tok-1", "ref-1"))
        # The device code and the tokens are kept nowhere a screen reads.
        self.assertNotIn("dev-secret", json.dumps(phone.settings(self.path)))
        self.assertNotIn("tok-1", json.dumps(phone.settings(self.path)))
        self.assertEqual(self.pod.calls[1]["device"]["scope"], phone.SCOPE)

    def test_a_declined_pairing_says_so_and_keeps_nothing(self) -> None:
        kept: List[Any] = []
        phone.pair(self.path, self.home, self.pod.origin, "Gots", start=kept.append)
        self.pod.declined = True
        with mock.patch.object(threading.Event, "wait", lambda *_a: False):
            kept[0]()
        state = phone.state_of(self.path)
        self.assertEqual((state["status"], state["failed"]), (phone.NOT_PAIRED, "declined"))
        self.assertNotIn(phone.TOKEN_ENV, read_env(self.home))

    def test_an_address_that_is_not_https_is_refused(self) -> None:
        with mock.patch.object(phone, "SCHEMES", ("https",)):
            with self.assertRaises(phone.Refused) as caught:
                phone.pair(self.path, self.home, self.pod.origin, "Gots", start=lambda _w: None)
        self.assertEqual(caught.exception.code, "bad_address")

    def test_an_address_with_a_port_nobody_can_read_is_refused(self) -> None:
        for port in ("notaport", "99999"):
            with self.assertRaises(phone.Refused) as caught:
                phone.origin_of(f"https://pod.tail1234.ts.net:{port}/mcp")
            self.assertEqual(caught.exception.code, "bad_address")

    def test_endpoints_on_another_origin_are_refused(self) -> None:
        with mock.patch.object(phone, "_send", wraps=phone._send) as sent:
            sent.side_effect = lambda url, *a: phone._Answer(200, {}, json.dumps({
                "issuer": self.pod.origin, "registration_endpoint": "https://evil.example/register",
                "device_authorization_endpoint": f"{self.pod.origin}/oauth/device",
                "token_endpoint": f"{self.pod.origin}/oauth/token",
            }).encode())
            with self.assertRaises(phone.Refused) as caught:
                phone.pair(self.path, self.home, self.pod.origin, "Gots", start=lambda _w: None)
        self.assertEqual(caught.exception.code, "not_droidpod")

    def test_unpairing_forgets_the_phone_and_its_token(self) -> None:
        self.pair()
        phone.unpair(self.path, self.home)
        self.assertEqual(phone.state_of(self.path)["status"], phone.NOT_PAIRED)
        self.assertEqual(read_env(self.home).get(phone.TOKEN_ENV), "")


class ToolsTest(PhoneCase):
    def test_a_bot_with_no_phone_has_no_phone_tools(self) -> None:
        self.assertEqual(phone_tools.before_tool("phone_run")["code"], phone.NOT_PAIRED)
        self.assertEqual(self.tool("phone_status")["code"], phone.NOT_PAIRED)
        self.pair()
        self.assertIsNone(phone_tools.before_tool("phone_run"))

    def test_the_schemas_come_from_droidpods_recorded_contract(self) -> None:
        self.assertEqual(phone_tools.TOOLS, {"phone_run", "phone_help", "phone_status", "phone_screenshot",
                                             "phone_release", "phone_handoff"})
        listed = {tool["name"] for tool in self.pod.tools}
        self.assertTrue(set(phone_tools.WIRE.values()) <= listed)
        self.assertNotIn("phone_update", phone_tools.TOOLS)
        self.assertNotIn("phone_files", phone_tools.TOOLS)
        self.assertNotIn("phone_click", phone_tools.TOOLS)
        run = phone_tools.SCHEMAS["phone_run"]["parameters"]
        self.assertNotIn("target", run["properties"])
        self.assertNotIn("name", run["properties"])
        self.assertNotIn("task_id", run["properties"])
        self.assertEqual(run["required"], ["code"])
        self.assertNotIn("target", phone_tools.SCHEMAS["phone_screenshot"]["parameters"]["properties"])
        self.assertNotIn("page", phone_tools.SCHEMAS["phone_screenshot"]["parameters"]["properties"])
        self.assertNotIn("target", phone_tools.SCHEMAS["phone_release"]["parameters"]["properties"])
        flat = json.dumps(phone_tools.SCHEMAS)
        self.assertNotIn('"if"', flat)
        self.assertNotIn('"pattern"', flat)
        self.assertIn("phone_handoff", phone_tools.TOOLS)

    def test_a_bot_tap_travels_in_a_phone_run(self) -> None:
        self.pair()
        answer = self.tool("phone_run", code='return phone.click("7")', args={"label": "7"})
        self.assertEqual(answer["outcome"], "sent")
        self.assertTrue(answer["ok"])
        self.assertEqual(self.pod.sent("run"), [{"target": "phone", "code": 'return phone.click("7")',
                                                 "args": {"label": "7"}}])
        self.assertEqual(self.pod.sent("status"), [])
        self.tool("phone_status")
        self.assertEqual(self.pod.sent("status"), [{}])
        self.assertEqual(self.pod.wire_calls(), ["run", "status"])
        self.assertEqual(self.pod.sessions[-1], "s-1")

    def test_a_phone_status_call_uses_the_status_tool(self) -> None:
        self.pair()
        self.assertEqual(self.tool("phone_status")["model"], "Pixel 4")
        self.assertEqual(self.pod.wire_calls(), ["status"])

    def test_a_screenshot_is_kept_on_the_host(self) -> None:
        self.pair()
        answer = self.tool("phone_screenshot")
        self.assertTrue(answer["path"].endswith(".jpg"))
        self.assertEqual(answer["screenshot_id"], "shot-1")
        self.assertEqual(self.pod.sent("screenshot")[-1]["target"], "phone")
        self.pod.results["screenshot"] = {"content": [{"type": "image", "data": "bm90IGEganBlZw=="}]}
        self.assertEqual(self.tool("phone_screenshot")["code"], "bad_capture")

    def test_an_expired_token_is_refreshed_once(self) -> None:
        self.pair()
        self.pod.tokens = {"access": "tok-new", "refresh": "ref-1"}
        self.assertEqual(self.tool("phone_status")["model"], "Pixel 4")
        self.assertEqual(read_env(self.home)[phone.TOKEN_ENV], "tok-2")

    def test_a_revoked_phone_says_pair_again(self) -> None:
        self.pair()
        self.pod.tokens = {"access": "tok-new", "refresh": "ref-other"}
        self.assertEqual(self.tool("phone_status")["code"], phone.SIGNED_OUT)

    def test_the_owners_take_control_is_its_own_code(self) -> None:
        self.pair()
        self.pod.results["run"] = {"isError": True, "content": [
            {"type": "text", "text": json.dumps({"ok": False, "outcome": "unknown", "error_code": "owner_control"})}]}
        self.assertEqual(self.tool("phone_run", code='return phone.click("7")')["code"], phone.OWNER)


class HoldTest(PhoneCase):
    def setUp(self) -> None:
        super().setUp()
        self.pair()

    def test_a_held_phone_refuses_the_bot_and_sends_it_on_when_given_back(self) -> None:
        phone_view.control(self.path, self.home, "human")
        self.assertEqual(self.tool("phone_run", code='return phone.click("7")')["code"], "phone_held")
        self.assertEqual(self.pod.sent("run"), [])
        resumed = phone_view.control(self.path, self.home, "bot")["resumed"]
        self.assertEqual(resumed, [CHAT])
        self.assertEqual(self.queued(), ["I’m done on the phone. Carry on."])

    def test_a_handoff_pushes_the_ask_and_waits_for_the_phone(self) -> None:
        answer = self.tool("phone_handoff", message="Unlock   the phone.")
        self.assertTrue(answer["waiting"])
        self.assertEqual(self.pushed, [("question", CHAT, "Unlock the phone.")])
        self.assertEqual(phone_view.state(self.path, self.home)["waiting"]["message"], "Unlock the phone.")
        phone_view.control(self.path, self.home, "human")
        self.assertEqual(phone_view.control(self.path, self.home, "bot")["resumed"], [CHAT])

    def test_a_handoff_outside_a_chat_is_refused(self) -> None:
        self.assertEqual(self.tool("phone_handoff", session="cron-1", message="Sign in")["code"], "no_chat")

    def test_using_the_phone_again_settles_the_ask(self) -> None:
        self.tool("phone_handoff", message="Sign in.")
        self.tool("phone_screenshot")
        self.assertIsNotNone(phone.shown(self.path)["waiting"])
        self.tool("phone_run", code='return phone.click("7")')
        self.assertIsNone(phone.shown(self.path)["waiting"])

    def test_a_read_only_phone_run_keeps_the_ask(self) -> None:
        self.tool("phone_handoff", message="Sign in.")
        self.tool("phone_run", code="return phone.read()")
        self.assertIsNotNone(phone.shown(self.path)["waiting"])


class ViewTest(PhoneCase):
    def setUp(self) -> None:
        super().setUp()
        self.pair()

    def test_the_state_says_how_the_phone_is(self) -> None:
        state = phone_view.state(self.path, self.home)
        self.assertEqual((state["status"], state["model"], state["control"]), (phone.READY, "Pixel 4", "bot"))
        self.assertIs(state["locked"], True)
        self.assertEqual(state["issues"], ["battery_optimized"])
        self.assertEqual(self.pod.wire_calls()[-1], "status")

    def test_owner_control_arrives_on_a_plain_status_answer(self) -> None:
        self.pod.results["status"] = self.pod.text({"owner_control": True})
        state = phone_view.state(self.path, self.home)
        self.assertEqual(state["status"], phone.OWNER)

    def test_a_frame_carries_both_sizes_and_is_not_sent_twice(self) -> None:
        drawn = phone_view.frame(self.path, self.home)
        self.assertEqual((drawn["width"], drawn["screen_width"], drawn["image"]), (360, 1080, JPEG))
        self.assertIsNone(phone_view.frame(self.path, self.home, drawn["id"])["image"])
        self.assertEqual(self.pod.sent("screenshot")[-1]["target"], "phone")

    def test_a_tap_is_taken_only_while_held_and_sent_in_screen_pixels(self) -> None:
        tap = {"type": "tap", "x": 180, "y": 390, "width": 360, "height": 780, "screen_width": 1080,
               "screen_height": 2340}
        with self.assertRaises(phone.Refused) as caught:
            phone_view.act(self.path, self.home, tap)
        self.assertEqual(caught.exception.code, "not_held")
        phone_view.control(self.path, self.home, "human")
        self.assertEqual(phone_view.act(self.path, self.home, tap)["outcome"], "sent")
        sent = self.pod.sent("run")[-1]
        self.assertEqual(sent["target"], "phone")
        self.assertEqual(sent["args"], {"x": 540, "y": 1170, "long_click": False})
        self.assertIn("phone.click", sent["code"])
        self.assertIn("return_tree: false", sent["code"])
        phone_view.act(self.path, self.home, {"type": "nav", "action": "home"})
        self.assertEqual(self.pod.sent("run")[-1]["args"], {"action": "home"})
        self.assertIn("phone.globalAction", self.pod.sent("run")[-1]["code"])

    def test_focus_learns_the_screen_size_from_a_status_call(self) -> None:
        phone_view.state(self.path, self.home)
        self.tool("phone_run", code="return phone.click({x: args.x, y: args.y})", args={"x": 540, "y": 1170})
        self.assertEqual(phone_focus.focus(self.path)["x"], 0.5)
        self.assertEqual(phone_focus.focus(self.path)["y"], 0.5)

    def test_a_frame_says_where_the_bot_last_touched(self) -> None:
        self.assertIsNone(phone_view.frame(self.path, self.home)["focus"])
        self.tool("phone_run", code="return phone.click({x: args.x, y: args.y})", args={"x": 540, "y": 1170})
        focus = phone_view.frame(self.path, self.home)["focus"]
        self.assertEqual((focus["x"], focus["y"]), (0.5, 0.5))
        # A node of the compact tree DroidPod sent last, by its id or by what it says.
        self.tool("phone_run", code="return phone.click({node_id: 1})")
        self.assertEqual(phone_view.frame(self.path, self.home)["focus"]["y"], round(1300 / 2340, 4))
        self.tool("phone_run", code='return phone.type(args.text, {target: {text: args.label}})',
                  args={"text": "pizza", "label": "Search"})
        self.assertEqual(phone_view.frame(self.path, self.home)["focus"]["x"], 0.5)
        # A point in a screenshot's own pixels is scaled to the screen it was taken of.
        self.tool("phone_run", code='return phone.click({x: args.x, y: args.y, coord_space: "screenshot", screenshot_id: args.id})',
                  args={"x": 90, "y": 195, "id": "shot-1"})
        focus = phone_view.frame(self.path, self.home)["focus"]
        self.assertEqual((focus["x"], focus["y"]), (0.25, 0.25))
        # A capture of part of the screen maps some other way: its pixels name no place.
        for part in ({"center_x": 540, "center_y": 1170, "zoom": 4}, {"crop": {"x": 0, "y": 0, "width": 9, "height": 9}}):
            phone_focus._shots.clear()
            self.tool("phone_screenshot", **part)
            self.tool("phone_run", code='return phone.click({x: args.x, y: args.y, coord_space: "screenshot", screenshot_id: args.id})',
                      args={"x": 180, "y": 390, "id": "shot-1"})
            self.assertEqual(phone_view.frame(self.path, self.home)["focus"]["x"], 0.25)
        # A call that names no place keeps the last one.
        self.tool("phone_run", code='return phone.key("back")')
        self.assertEqual(phone_view.frame(self.path, self.home)["focus"]["x"], 0.25)
        phone.unpair(self.path, self.home)
        self.assertIsNone(phone_focus.focus(self.path))

    def test_take_control_is_the_phones_own_page(self) -> None:
        self.assertEqual(phone_view.owner(self.path, self.home)["url"], f"{self.pod.origin}/take#invite-1")
        self.assertEqual(self.pod.sent("request_control")[-1], {"target": "phone"})
        self.pod.results["request_control"] = {"content": [
            {"type": "text", "text": json.dumps({"url": "https://evil.example/take"})}]}
        with self.assertRaises(phone.Refused):
            phone_view.owner(self.path, self.home)


if __name__ == "__main__":
    unittest.main()
