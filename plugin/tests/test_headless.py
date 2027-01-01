"""Run: python3 -m unittest plugin.tests.test_headless -v

The plugin's own headless Chromium (ADR 0267): what the probe answers, how one tab is driven over
CDP, and, where this machine has a Chromium, a real drawing of the harness page.
"""

from __future__ import annotations

import base64
import http.server
import inspect
import json
import shutil
import struct
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from typing import Any, Callable, Dict, List, Tuple
from unittest.mock import patch

from plugin import canvas_checks, canvases, headless
from plugin import browser as browsers

PNG = b"\x89PNG\r\n\x1a\n" + b"\0" * 8
WEBSOCKETS = headless._has_websockets()


def scratch(case: unittest.TestCase) -> Path:
    """A folder of the test's own, gone after it."""
    folder = Path(tempfile.mkdtemp())
    case.addCleanup(shutil.rmtree, folder, True)
    return folder


class FakeSocket:
    """A browser's CDP socket: each command answered by ``answer``, which hands back the messages
    the browser would send for it (its reply, and any events), in order."""

    def __init__(self, answer: Callable[[Dict[str, Any]], List[Dict[str, Any]]]) -> None:
        self.sent: List[Dict[str, Any]] = []
        self.inbox: List[str] = []
        self._answer = answer

    def send(self, raw: str) -> None:
        message = json.loads(raw)
        self.sent.append(message)
        self.inbox.extend(json.dumps(one) for one in self._answer(message))

    def recv(self, timeout: float = 0) -> str:
        if not self.inbox:
            raise TimeoutError
        return self.inbox.pop(0)

    def close(self) -> None:
        pass


def browser_like(message: Dict[str, Any]) -> List[Dict[str, Any]]:
    """What a Chromium answers each command a drawing sends, the load event landing before the
    navigation's own reply the way a fast page's does."""
    ident, method = message["id"], message["method"]
    session = message.get("sessionId", "")
    if method == "Target.createTarget":
        return [{"id": ident, "result": {"targetId": "T1"}}]
    if method == "Target.attachToTarget":
        return [{"method": "Target.attachedToTarget", "params": {}}, {"id": ident, "result": {"sessionId": "S1"}}]
    if method == "Page.navigate":
        return [
            {"method": "Page.loadEventFired", "params": {}, "sessionId": session},
            {"id": ident, "result": {"frameId": "F1"}, "sessionId": session},
        ]
    if method == "Runtime.evaluate":
        expression = message["params"]["expression"]
        if "throws" in expression:
            return [{"id": ident, "result": {"result": {}, "exceptionDetails": {
                "text": "Uncaught", "exception": {"description": "Error: it threw"}}}}]
        return [{"id": ident, "result": {"result": {"type": "object", "value": {"echo": expression}}}}]
    if method == "Page.captureScreenshot":
        return [{"id": ident, "result": {"data": base64.b64encode(PNG).decode("ascii")}}]
    if method == "Emulation.setDeviceMetricsOverride" and message["params"]["width"] < 0:
        return [{"id": ident, "error": {"code": -32602, "message": "Invalid width"}}]
    return [{"id": ident, "result": {}}]


class ProbeTest(unittest.TestCase):
    def setUp(self) -> None:
        for name in ("_install_started", "_install_tried"):
            patcher = patch.object(browsers, name, False)
            patcher.start()
            self.addCleanup(patcher.stop)

    def test_a_host_with_chromium_and_websockets_can_draw(self) -> None:
        with patch.object(headless, "_has_websockets", return_value=True), patch.object(
            headless, "executable", return_value="/usr/bin/chromium"
        ):
            self.assertIsNone(headless.available())

    def asked_for_chromium(self, websockets: bool) -> Tuple[List[str], int]:
        with patch.object(headless, "_has_websockets", return_value=websockets), patch.object(
            headless, "executable", return_value=None
        ), patch.object(browsers, "install_chromium") as install:
            said = [headless.available(), headless.available()]
            deadline = time.monotonic() + 5
            while not install.called and time.monotonic() < deadline:
                time.sleep(0.01)
            return said, install.call_count

    def test_a_host_with_no_chromium_says_so_and_asks_hermes_for_one_once(self) -> None:
        said, asked = self.asked_for_chromium(websockets=True)
        self.assertEqual(said, [headless.NO_CHROMIUM, headless.NO_CHROMIUM])
        # The install runs off the reading thread, once a process, whatever the terminal backend.
        self.assertEqual(asked, 1)

    def test_a_host_with_neither_names_websockets_and_still_asks_for_chromium(self) -> None:
        said, asked = self.asked_for_chromium(websockets=False)
        self.assertEqual(said, [headless.NO_WEBSOCKETS, headless.NO_WEBSOCKETS])
        self.assertEqual(asked, 1)

    def test_a_host_with_no_websockets_says_so(self) -> None:
        with patch.object(headless, "_has_websockets", return_value=False), patch.object(
            headless, "executable", return_value="/usr/bin/chromium"
        ):
            self.assertEqual(headless.available(), headless.NO_WEBSOCKETS)

    def test_the_network_is_proxied_away(self) -> None:
        self.assertEqual(headless.network_flags(), (
            f"--proxy-server=http://{headless.NOWHERE}", "--proxy-bypass-list=<-loopback>",
        ))


class PageTest(unittest.TestCase):
    """One tab over a browser-level CDP socket: sessions, events and answers."""

    def page(self, answer=browser_like, timeout_s: float = 5.0) -> tuple[headless.Page, FakeSocket]:
        socket = FakeSocket(answer)
        page = headless.Page(socket, time.monotonic() + timeout_s)
        page.attach()
        return page, socket

    def test_attach_opens_a_tab_and_drives_it_by_its_session(self) -> None:
        page, socket = self.page()
        self.assertEqual([one["method"] for one in socket.sent], [
            "Target.createTarget", "Target.attachToTarget", "Page.enable",
        ])
        self.assertNotIn("sessionId", socket.sent[0])
        self.assertTrue(socket.sent[1]["params"]["flatten"])
        self.assertEqual(socket.sent[2]["sessionId"], "S1")

    def test_open_waits_for_the_load_even_when_it_lands_before_the_reply(self) -> None:
        page, socket = self.page()
        page.open("http://127.0.0.1:1/token/harness.html")
        self.assertEqual(socket.sent[-1]["params"]["url"], "http://127.0.0.1:1/token/harness.html")
        self.assertEqual(socket.inbox, [])

    def test_a_page_that_doesnt_open_says_why(self) -> None:
        def refusing(message):
            if message["method"] == "Page.navigate":
                return [{"id": message["id"], "result": {"errorText": "net::ERR_CONNECTION_REFUSED"}}]
            return browser_like(message)

        page, _ = self.page(refusing)
        with self.assertRaisesRegex(headless.HeadlessError, "ERR_CONNECTION_REFUSED"):
            page.open("http://127.0.0.1:1/")

    def test_emulate_sets_the_size_the_scale_and_the_colour_scheme(self) -> None:
        page, socket = self.page()
        page.emulate(170, 170, "dark", 2)
        metrics, media = socket.sent[-2], socket.sent[-1]
        self.assertEqual(metrics["params"], {"width": 170, "height": 170, "deviceScaleFactor": 2, "mobile": False})
        self.assertEqual(media["params"]["features"], [{"name": "prefers-color-scheme", "value": "dark"}])

    def test_call_hands_each_argument_over_as_json_and_awaits_it(self) -> None:
        page, socket = self.page()
        answer = page.call("window.canvasHarness.renderWidget", {"html": "<p>\"hi\"</p>", "foreign": False}, "light")
        sent = socket.sent[-1]["params"]
        self.assertTrue(sent["awaitPromise"])
        self.assertTrue(sent["returnByValue"])
        self.assertEqual(
            sent["expression"],
            'window.canvasHarness.renderWidget({"html": "<p>\\"hi\\"</p>", "foreign": false}, "light")',
        )
        self.assertEqual(answer, {"echo": sent["expression"]})

    def test_a_page_that_throws_raises_with_its_words(self) -> None:
        page, _ = self.page()
        with self.assertRaisesRegex(headless.HeadlessError, "Error: it threw"):
            page.evaluate("throws()")

    def test_a_refused_command_raises_with_the_browsers_words(self) -> None:
        page, _ = self.page()
        with self.assertRaisesRegex(headless.HeadlessError, "Invalid width"):
            page.emulate(-1, 1, "light")

    def test_a_screenshot_lands_where_it_was_asked_for(self) -> None:
        page, _ = self.page()
        target = scratch(self) / "shot.png"
        page.screenshot(target)
        self.assertEqual(target.read_bytes(), PNG)

    def test_a_kept_value_is_sent_once_and_named_after(self) -> None:
        page, socket = self.page()
        kept = page.keep("__gotsCheck", {"html": "<p>big</p>", "data": {}})
        page.call("window.canvasHarness.check", kept.over(tests=[]), "light")
        handed, called = (one["params"]["expression"] for one in socket.sent[-2:])
        self.assertEqual(handed, 'globalThis["__gotsCheck"] = {"html": "<p>big</p>", "data": {}}; undefined')
        self.assertEqual(
            called,
            'window.canvasHarness.check(Object.assign({}, globalThis["__gotsCheck"], {"tests": []}), "light")',
        )
        self.assertNotIn("big", called)

    def test_a_frame_that_isnt_cdp_is_an_error_not_a_wait(self) -> None:
        page, socket = self.page()
        socket._answer = lambda message: []
        socket.inbox.append("not json")
        started = time.monotonic()
        with self.assertRaisesRegex(headless.HeadlessError, "isn't CDP") as raised:
            page.evaluate("1")
        self.assertNotIsInstance(raised.exception, headless.HeadlessTimeout)
        self.assertLess(time.monotonic() - started, 1)

    def test_a_browser_that_never_answers_runs_out_of_time(self) -> None:
        page, socket = self.page()
        socket._answer = lambda message: []
        page._deadline = time.monotonic() + 0.05
        with self.assertRaises(headless.HeadlessTimeout):
            page.evaluate("1")

    def test_a_drawing_past_its_deadline_raises_before_it_waits(self) -> None:
        page, _ = self.page()
        page._deadline = time.monotonic() - 1
        with self.assertRaises(headless.HeadlessTimeout):
            page.evaluate("1")


# A stand-in for Chromium: a process that takes Chromium's flags, writes the DevTools port file into
# its profile the way Chromium does, and answers CDP over a real websocket with ``browser_like``.
# It proves the launch, the socket and the clean-up without a browser on the machine. ``behaviour``
# is how it misbehaves: never listening, listening without a handshake, or hanging on a page that
# asks it to and shrugging off a polite stop.
STAND_IN = """
import base64, json, signal, socket, sys, time
from pathlib import Path
from typing import Any, Dict, List
from websockets.sync.server import serve

PNG = {png!r}
BEHAVIOUR = {behaviour!r}
{answer}

profile = Path(next(arg.split("=", 1)[1] for arg in sys.argv if arg.startswith("--user-data-dir=")))
(profile / "argv.json").write_text(json.dumps(sys.argv))
if {refuse_sandbox!r} and "--no-sandbox" not in sys.argv:
    sys.exit("No usable sandbox!")
if BEHAVIOUR == "silent":
    time.sleep(600)
if BEHAVIOUR == "no_handshake":
    listener = socket.socket()
    listener.bind(("127.0.0.1", 0))
    listener.listen()
    (profile / "DevToolsActivePort").write_text(f"{{listener.getsockname()[1]}}\\n/devtools/browser/fake\\n")
    held = [listener.accept() for _ in range(3)]
    time.sleep(600)
if BEHAVIOUR == "hang":
    signal.signal(signal.SIGTERM, signal.SIG_IGN)

def answer(socket):
    for raw in socket:
        message = json.loads(raw)
        if BEHAVIOUR == "hang" and "hang" in message.get("params", {{}}).get("expression", ""):
            time.sleep(600)
        for one in browser_like(message):
            socket.send(json.dumps(one))

with serve(answer, "127.0.0.1", 0) as server:
    port = server.socket.getsockname()[1]
    (profile / "DevToolsActivePort").write_text(f"{{port}}\\n/devtools/browser/fake\\n")
    server.serve_forever()
"""


@unittest.skipUnless(WEBSOCKETS, "no websockets sync client on this machine")
class LaunchTest(unittest.TestCase):
    """``headless.page`` end to end over a real socket, with a stand-in for the browser."""

    def setUp(self) -> None:
        self.profiles: List[Path] = []
        made = tempfile.mkdtemp

        def recorded(*args: Any, **kwargs: Any) -> str:
            found = made(*args, **kwargs)
            self.profiles.append(Path(found))
            return found

        patcher = patch.object(headless.tempfile, "mkdtemp", side_effect=recorded)
        patcher.start()
        self.addCleanup(patcher.stop)

    def stand_in(self, refuse_sandbox: bool = False, behaviour: str = "") -> Any:
        script = scratch(self) / "chromium"
        answer = inspect.getsource(browser_like)
        script.write_text(
            f"#!{sys.executable}\n"
            + STAND_IN.format(png=PNG, answer=answer, refuse_sandbox=refuse_sandbox, behaviour=behaviour),
            encoding="utf-8",
        )
        script.chmod(0o755)
        return patch.object(headless, "executable", return_value=str(script))

    def browser_profiles(self) -> List[Path]:
        return [one for one in self.profiles if one.name.startswith("gots-render-")]

    def assertGone(self) -> None:
        self.assertEqual(len(self.browser_profiles()), 1)
        self.assertFalse(self.browser_profiles()[0].exists())

    def test_a_drawing_launches_draws_and_leaves_nothing_behind(self) -> None:
        target = scratch(self) / "w.png"
        with self.stand_in():
            with headless.page(20) as drawing:
                argv = json.loads((self.browser_profiles()[0] / "argv.json").read_text())
                drawing.open("http://127.0.0.1:1/token/harness.html")
                drawing.emulate(170, 170, "light", 2)
                self.assertEqual(drawing.call("window.go", {"a": 1}), {"echo": 'window.go({"a": 1})'})
                drawing.screenshot(target)
        self.assertEqual(target.read_bytes(), PNG)
        # The browser is launched off the network.
        for flag in headless.network_flags():
            self.assertIn(flag, argv)
        self.assertGone()

    def test_a_kernel_that_refuses_the_sandbox_gets_the_bypass(self) -> None:
        with self.stand_in(refuse_sandbox=True):
            with headless.page(20) as drawing:
                self.assertEqual(drawing.evaluate("1"), {"echo": "1"})

    def test_a_host_with_no_chromium_raises_the_reason(self) -> None:
        with patch.object(headless, "executable", return_value=None):
            with self.assertRaisesRegex(headless.HeadlessError, "No Chromium"):
                with headless.page(5):
                    pass

    def assertRunsOutOfTime(self, behaviour: str, inside: Callable[[headless.Page], Any] = lambda page: None) -> None:
        started = time.monotonic()
        with self.stand_in(behaviour=behaviour):
            with self.assertRaises(headless.HeadlessTimeout):
                with headless.page(1) as drawing:
                    inside(drawing)
        # A second over the drawing's own time at most: the stop is a kill, not a wait.
        self.assertLess(time.monotonic() - started, 1 + headless.STOP_GRACE_S + 1.5)
        self.assertGone()

    def test_a_browser_that_never_listens_runs_out_of_the_drawings_time(self) -> None:
        self.assertRunsOutOfTime("silent")

    def test_a_browser_that_never_finishes_the_handshake_runs_out_of_time(self) -> None:
        self.assertRunsOutOfTime("no_handshake")

    def test_a_hung_page_is_stopped_without_waiting_on_the_browser(self) -> None:
        self.assertRunsOutOfTime("hang", lambda drawing: drawing.evaluate("hang()"))


CHROMIUM = browsers.chromium_executable()


def png_size(path: Path) -> tuple[int, int]:
    with open(path, "rb") as handle:
        head = handle.read(24)
    return struct.unpack(">II", head[16:24])


class Counted(http.server.ThreadingHTTPServer):
    """A loopback server that answers every path with ``page`` and counts each path it was asked."""

    def __init__(self, page: str = "<!DOCTYPE html><title>ok</title>") -> None:
        self.hits: List[str] = []
        served = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self) -> None:
                served.hits.append(self.path)
                body = page.encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "text/html")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *args: Any) -> None:
                pass

        super().__init__(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.serve_forever, daemon=True).start()

    @property
    def origin(self) -> str:
        return f"127.0.0.1:{self.server_address[1]}"

    def stop(self) -> None:
        self.shutdown()
        self.server_close()


def canvas(body: str, before_head: str = "") -> str:
    """A whole canvas document, as the harness draws only those: ``before_head`` lands ahead of its
    ``<head>``, where the frame's policy has not been parsed yet."""
    return f"<!DOCTYPE html>{before_head}<html><head><title>c</title></head><body>{body}</body></html>"


READY = "<script>window.canvas.widgetReady()</script>"


@unittest.skipUnless(CHROMIUM and WEBSOCKETS, "no Chromium (or no websockets) on this machine")
class RealChromiumTest(unittest.TestCase):
    """The real thing: the checked-in harness page drawn by a real Chromium, with no Hermes at all."""

    def setUp(self) -> None:
        self.folder = scratch(self)

    def served(self, page: str = "<!DOCTYPE html><title>ok</title>") -> Counted:
        server = Counted(page)
        self.addCleanup(server.stop)
        return server

    def settle(self, server: Counted, at_least: int = 0) -> List[str]:
        """What ``server`` was asked once its page's requests had their chance to land."""
        deadline = time.monotonic() + 2
        while time.monotonic() < deadline and len(server.hits) < max(at_least, 1):
            time.sleep(0.05)
        return list(server.hits)

    def test_a_widget_draws_at_its_size_from_the_harness_and_says_ready(self) -> None:
        size = "2x2"
        width, height = canvases.WIDGET_VIEWPORTS[size]
        request = {"html": canvas("<div style='font:32px sans-serif'>7 tasks</div>" + READY),
                   "data": {}, "partial": False, "foreign": False, "size": size}
        with headless.page(60) as drawing:
            drawing.emulate(width, height, "dark", 1)
            drawing.open(canvas_checks.HARNESS.as_uri())
            answer = drawing.call("window.canvasHarness.renderWidget", request, "dark")
            drawing.screenshot(self.folder / "w.png")
        self.assertEqual(png_size(self.folder / "w.png"), (width, height))
        self.assertTrue(answer["ready"], answer)

    def test_a_check_runs_the_tests_and_shoots_four_ways(self) -> None:
        tests = [
            {"name": "passes", "script": "return 1"},
            {"name": "throws", "script": "throw new Error('nope')"},
        ]
        report = canvas_checks.check(canvas("<p>hi</p>"), {}, tests, self.folder)
        self.assertTrue(report.ran, report.reason)
        self.assertEqual([one["ok"] for one in report.tests], [True, False])
        self.assertEqual(
            [(shot.width, shot.mode) for shot in report.shots],
            [(width, mode) for width, _height, mode in canvas_checks.DRAWINGS],
        )
        for shot, (width, height, _mode) in zip(report.shots, canvas_checks.DRAWINGS):
            self.assertEqual(png_size(Path(shot.path)), (width, height))

    def test_a_script_ahead_of_the_head_reaches_nothing_on_the_host(self) -> None:
        # Both layers are proved separately: a bare page with no harness policy proves the browser's
        # own network block stops requests (positive control first, with network_flags removed), and
        # the harness rejects a document with markup ahead of <head> even with the network open.
        host = self.served()
        reach = (f"<script>fetch('http://{host.origin}/fetch');"
                 f"new Image().src = 'http://{host.origin}/image'</script>")
        probe = self.folder / "probe.html"
        probe.write_text(f"<!DOCTYPE html><html><head><title>p</title></head><body>{reach}</body></html>")
        with patch.object(headless, "network_flags", lambda: ()):
            with headless.page(60) as drawing:
                drawing.open(probe.as_uri())
                self.assertTrue(self.settle(host), "with the network let through, the probe is heard")
        host.hits.clear()
        with headless.page(60) as drawing:
            drawing.open(probe.as_uri())
            self.assertEqual(self.settle(host), [])
        with patch.object(headless, "network_flags", lambda: ()):
            report = canvas_checks.check(
                canvas("<p>hi</p>", before_head=reach), {}, [], self.folder / "open"
            )
        self.assertFalse(report.ran, "script ahead of <head> is rejected by the harness parser")
        self.assertEqual(self.settle(host), [])


if __name__ == "__main__":
    unittest.main()
