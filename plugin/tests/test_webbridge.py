"""Kimi WebBridge's setting and status: the address a bot keeps, how the daemon answers, and the
route pair that reads and writes both. The daemon is a small HTTP server in the test, answering each
way a real one (or the tunnel in front of it) does.

Run: python3 -m unittest plugin.tests.test_webbridge -v
"""

from __future__ import annotations

import asyncio
import http.server
import json
import tempfile
import threading
import unittest
from pathlib import Path
from typing import Any, Optional
from unittest import mock

import plugin
from plugin import webbridge
from plugin.store import db_path
from plugin.tests._helpers import FakeWeb, RouteAdapter, route, temp_hermes_home, wire


class FakeDaemon:
    """Answers ``GET /status`` with whatever the test sets: a status code and a body."""

    def __init__(self, test: unittest.TestCase) -> None:
        self.code = 200
        self.body: bytes = b""
        daemon = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self) -> None:  # noqa: N802 -- the stdlib's name
                if self.path != "/status":
                    self.send_response(404)
                    self.end_headers()
                    return
                self.send_response(daemon.code)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(daemon.body)

            def log_message(self, *_args: Any) -> None:
                pass

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        test.addCleanup(self.server.server_close)
        test.addCleanup(self.server.shutdown)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"

    def says(self, said: Optional[dict] = None, code: int = 200, raw: Optional[bytes] = None) -> None:
        self.code = code
        self.body = raw if raw is not None else json.dumps(said or {}).encode()


class AddressTest(unittest.TestCase):
    def test_https_anywhere_and_http_on_loopback_are_kept(self) -> None:
        for typed, kept in (
            ("https://web-bridge.example.ts.net", "https://web-bridge.example.ts.net"),
            ("https://Bridge.Example.net:8443/", "https://bridge.example.net:8443"),
            ("http://127.0.0.1:10086", "http://127.0.0.1:10086"),
            ("  http://localhost:12086/ ", "http://localhost:12086"),
            ("http://[::1]:10086", "http://[::1]:10086"),
        ):
            self.assertEqual(webbridge.address(typed), kept, typed)

    def test_plain_http_off_loopback_is_refused_as_insecure(self) -> None:
        for typed in ("http://192.168.1.20:10086", "http://bridge.example.net", "http://10.0.0.1"):
            with self.assertRaises(webbridge.AddressRefused) as refused:
                webbridge.address(typed)
            self.assertEqual(refused.exception.code, "insecure_address", typed)

    def test_anything_but_a_bare_web_address_is_refused(self) -> None:
        for typed in (
            "",
            "   ",
            None,
            42,
            "bridge.example.net",
            "ftp://127.0.0.1",
            "https://",
            "https://bridge.example.net/command",
            "https://bridge.example.net?x=1",
            "https://user:pass@bridge.example.net",
            "http://127.0.0.1:notaport",
        ):
            with self.assertRaises(webbridge.AddressRefused, msg=repr(typed)) as refused:
                webbridge.address(typed)
            self.assertEqual(refused.exception.code, "bad_address", repr(typed))


class SettingTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.path = db_path(Path(self.dir.name))

    def test_off_at_the_default_address_until_set(self) -> None:
        self.assertEqual(
            webbridge.settings(self.path),
            {"mode": "builtin", "url": webbridge.DEFAULT_URL, "scripts": False},
        )

    def test_a_write_is_read_back_and_null_puts_the_default_back(self) -> None:
        held = webbridge.save(self.path, {"mode": "alongside", "url": "https://b.example.ts.net/"})
        self.assertEqual(held, {"mode": "alongside", "url": "https://b.example.ts.net", "scripts": False})
        held = webbridge.save(self.path, {"mode": "webbridge", "scripts": True, "url": None})
        self.assertEqual(held, {"mode": "webbridge", "url": webbridge.DEFAULT_URL, "scripts": True})

    def test_a_refused_field_writes_nothing_from_the_same_request(self) -> None:
        webbridge.save(self.path, {"url": "https://b.example.ts.net"})
        with self.assertRaises(webbridge.AddressRefused):
            webbridge.save(self.path, {"mode": "webbridge", "url": "http://192.168.1.2"})
        for body in ({"mode": "on"}, {"mode": True}, {"scripts": 1}, None, []):
            with self.assertRaises(webbridge.Refused, msg=repr(body)) as refused:
                webbridge.save(self.path, body)
            self.assertEqual(refused.exception.code, "bad_request", repr(body))
            self.assertNotIsInstance(refused.exception, webbridge.AddressRefused, repr(body))
        self.assertEqual(
            webbridge.settings(self.path),
            {"mode": "builtin", "url": "https://b.example.ts.net", "scripts": False},
        )

    def test_a_row_that_isnt_the_shape_or_a_store_that_cant_be_read_is_off(self) -> None:
        from plugin.store import put_setting

        for held in ("on", ["on"], {"mode": "all", "url": "http://10.0.0.1", "scripts": 1}):
            put_setting(self.path, webbridge.SETTING, held)
            self.assertEqual(
                webbridge.settings(self.path),
                {"mode": "builtin", "url": webbridge.DEFAULT_URL, "scripts": False},
                repr(held),
            )
        with mock.patch("plugin.store.get_setting", side_effect=OSError("locked")):
            self.assertEqual(webbridge.settings(self.path)["mode"], "builtin")


class ProbeTest(unittest.TestCase):
    def setUp(self) -> None:
        self.daemon = FakeDaemon(self)

    def state(self) -> str:
        return webbridge.probe(self.daemon.url, timeout=2)["state"]

    def test_each_answer_is_its_own_state(self) -> None:
        self.daemon.says({"running": True, "extension_connected": True, "version": "v2.0.21"})
        answer = webbridge.probe(self.daemon.url, timeout=2)
        self.assertEqual((answer["state"], answer["version"], answer["update"]), ("ready", "v2.0.21", False))
        self.daemon.says({"running": True, "extension_connected": False})
        self.assertEqual(self.state(), "no_extension")
        self.daemon.says({"running": False})
        self.assertEqual(self.state(), "daemon_down")

    def test_a_proxy_in_front_of_a_dead_daemon_reads_as_down(self) -> None:
        for code in (502, 503, 504):
            self.daemon.says(code=code, raw=b"")
            self.assertEqual(self.state(), "daemon_down", code)
        self.daemon.says(raw=b"")
        self.assertEqual(self.state(), "daemon_down")

    def test_something_else_answering_is_not_webbridge(self) -> None:
        self.daemon.says(raw=b"<html>hello</html>")
        self.assertEqual(self.state(), "not_webbridge")
        self.daemon.says({"ok": True})
        self.assertEqual(self.state(), "not_webbridge")
        self.daemon.says(code=404, raw=b"")
        self.assertEqual(self.state(), "not_webbridge")

    def test_an_update_notice_rides_with_the_state(self) -> None:
        self.daemon.says({"running": True, "extension_connected": True, "update_available": {"x": 1}})
        self.assertTrue(webbridge.probe(self.daemon.url, timeout=2)["update"])

    def test_nobody_listening_is_unreachable(self) -> None:
        url = self.daemon.url
        self.daemon.server.shutdown()
        self.daemon.server.server_close()
        self.assertEqual(webbridge.probe(url, timeout=2)["state"], "unreachable")


class ProbeRefusesTest(unittest.TestCase):
    def test_an_address_the_setting_would_refuse_is_never_opened(self) -> None:
        with mock.patch.object(webbridge.urllib.request, "urlopen") as opened:
            for url in ("", "http://[", "file:///etc/passwd", "http://192.168.1.2:10086"):
                self.assertEqual(webbridge.probe(url)["state"], "unreachable", url)
        opened.assert_not_called()


class AsksTest(unittest.TestCase):
    def test_only_webbridge_in_use_asks_and_a_switch_alone_never_does(self) -> None:
        url = "https://b.example.ts.net"
        on = {"mode": "webbridge", "url": url, "scripts": False}
        self.assertFalse(webbridge.asks({**on, "mode": "builtin"}), "a bot that doesn't use it")
        self.assertTrue(webbridge.asks({**on, "mode": "alongside"}), "a read while it is in use")
        self.assertTrue(webbridge.asks(on, {**on, "url": webbridge.DEFAULT_URL}), "a new address")
        self.assertTrue(webbridge.asks(on, {**on, "mode": "builtin"}), "switched on")
        self.assertFalse(webbridge.asks({**on, "scripts": True}, on), "a switch alone")
        self.assertFalse(webbridge.asks({**on, "mode": "builtin"}, on), "switched off")


class RouteTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.app = wire(self, RouteAdapter())
        self.daemon = FakeDaemon(self)
        self.daemon.says({"running": True, "extension_connected": False, "version": "v2.0.21"})

    def call(self, method: str, body: Any = None, path: str = "/webbridge") -> dict:
        request = FakeWeb.Request()
        request.match_info, request.headers, request.query = {}, {}, {}
        request.json = mock.AsyncMock(return_value=body)
        return asyncio.run(route(self.app, plugin.PREFIX + path, method)(request))

    def test_the_user_takes_the_chrome_over_and_gives_it_back(self) -> None:
        self.addCleanup(webbridge._holds.clear)
        self.assertFalse(webbridge.human_holds(db_path(self.home)))
        taken = self.call("POST", {"control": "human"}, "/webbridge/control")["payload"]
        self.assertEqual(taken["object"], "gots.webbridge.control")
        self.assertEqual(taken["control"], "human")
        self.assertGreater(taken["since"], 0)
        self.assertTrue(webbridge.human_holds(db_path(self.home)))
        again = self.call("POST", {"control": "human"}, "/webbridge/control")["payload"]
        self.assertEqual(again["since"], taken["since"])
        self.assertEqual(self.call("POST", {"control": "bot"}, "/webbridge/control")["payload"]["control"], "bot")
        self.assertFalse(webbridge.human_holds(db_path(self.home)))

    def test_the_view_routes_answer_a_frame_url_admit_its_token_and_refuse_input_until_held(self) -> None:
        self.addCleanup(webbridge._holds.clear)
        self.call("POST", {"mode": "alongside", "url": self.daemon.url})
        # No WebBridge task yet: nothing to draw, and no frame address to fetch.
        seen = self.call("GET", None, "/webbridge/view")["payload"]
        self.assertEqual((seen["object"], seen["alive"], seen["frame_url"]), ("gots.webbridge.view", False, ""))
        self.assertEqual((seen["reason"], seen["control"]), ("no_task", "bot"))
        refused = self.call("POST", {"group": "gots-t", "action": {"type": "click", "x": 0, "y": 0}}, "/webbridge/input")
        self.assertEqual((refused["status"], refused["payload"]["error"]["code"]), (409, "not_held"))
        refused = self.call("POST", {"group": "gots-t", "action": {"type": "reload"}}, "/webbridge/input")
        self.assertEqual((refused["status"], refused["payload"]["error"]["code"]), (409, "no_page"))
        refused = self.call("POST", {"action": {"type": "nope"}}, "/webbridge/input")
        self.assertEqual((refused["status"], refused["payload"]["error"]["code"]), (400, "bad_request"))
        request = FakeWeb.Request()
        request.match_info, request.headers, request.query = {}, {}, {"token": "wrong"}
        frame = asyncio.run(route(self.app, plugin.PREFIX + "/webbridge/frame", "GET")(request))
        self.assertEqual(frame["status"], 403)

    def test_a_control_that_is_neither_holder_is_a_400_with_its_code(self) -> None:
        for body in ({"control": "someone"}, {}, None):
            answered = self.call("POST", body, "/webbridge/control")
            self.assertEqual(answered["status"], 400, body)
            self.assertEqual(answered["payload"]["error"]["code"], "bad_control", body)

    def test_it_answers_the_setting_with_how_the_daemon_is(self) -> None:
        first = self.call("GET")["payload"]
        self.assertEqual(first["object"], "gots.webbridge")
        self.assertEqual(first["mode"], "builtin")
        self.assertEqual(first["default_url"], webbridge.DEFAULT_URL)
        self.assertIsNone(first["status"], "a built-in-only bot asks no daemon")
        answered = self.call("POST", {"mode": "alongside", "url": self.daemon.url})["payload"]
        self.assertEqual(answered["mode"], "alongside")
        self.assertEqual(answered["url"], self.daemon.url)
        self.assertEqual(answered["status"]["state"], "no_extension")
        self.assertEqual(self.call("GET")["payload"]["url"], self.daemon.url)
        self.assertEqual(self.call("GET")["payload"]["status"]["state"], "no_extension")
        # A switch saved alone waits on no daemon: it answers with no status at all.
        self.daemon.server.server_close()
        self.assertIsNone(self.call("POST", {"scripts": True})["payload"]["status"])
        # The app sends every field each time; only what moved counts.
        whole = {"mode": "alongside", "url": self.daemon.url, "scripts": False}
        self.assertIsNone(self.call("POST", whole)["payload"]["status"])

    def test_a_refused_address_is_a_400_with_its_code(self) -> None:
        answered = self.call("POST", {"url": "http://192.168.1.2:10086"})
        self.assertEqual(answered["status"], 400)
        self.assertEqual(answered["payload"]["error"]["code"], "insecure_address")
        self.assertEqual(self.call("POST", None)["payload"]["error"]["code"], "bad_request")

    def test_the_feature_is_advertised(self) -> None:
        request = FakeWeb.Request()
        request.match_info, request.headers, request.query = {}, {}, {}
        info = asyncio.run(route(self.app, plugin.PREFIX + "/info", "GET")(request))
        self.assertIn("webbridge", info["payload"]["features"])
        self.assertIn("webbridge_control", info["payload"]["features"])
        self.assertIn("webbridge_view", info["payload"]["features"])


if __name__ == "__main__":
    unittest.main()
