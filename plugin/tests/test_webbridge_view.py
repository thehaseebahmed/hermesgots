"""The phone's view of the user's Chrome: what a read asks the daemon, the frame and its token, and
every input — sent only while the user holds the browser, and never as a page script unless the
bot's page scripts are on. The daemon is a small HTTP server in the test, answering ``cdp`` by method.

Run: python3 -m unittest plugin.tests.test_webbridge_view -v
"""

from __future__ import annotations

import base64
import http.server
import json
import threading
import time
import unittest
from typing import Any, Dict, List

from plugin import browser_sessions, webbridge, webbridge_view
from plugin.store import db_path
from plugin.tests._helpers import temp_hermes_home

JPEG = b"\xff\xd8\xff\xe0" + b"0" * 32


class CdpDaemon:
    """Answers ``POST /command``: ``cdp`` by its method, everything else as a success."""

    def __init__(self, test: unittest.TestCase) -> None:
        self.calls: List[Dict[str, Any]] = []
        self.by_method: Dict[str, Any] = {
            "Page.getNavigationHistory": {
                "currentIndex": 1,
                "entries": [
                    {"id": 7, "url": "https://shop.example.com/", "title": "Shop"},
                    {"id": 8, "url": "https://shop.example.com/login", "title": "Sign in"},
                ],
            },
            "Page.getLayoutMetrics": {"cssLayoutViewport": {"clientWidth": 1280, "clientHeight": 720}},
            "Page.captureScreenshot": {"data": base64.b64encode(JPEG).decode()},
        }
        self.evaluate: Any = {"value": ""}
        daemon = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_POST(self) -> None:  # noqa: N802 -- the stdlib's name
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                daemon.calls.append(body)
                if body["action"] == "cdp":
                    data = daemon.by_method.get(body["args"]["method"], {})
                elif body["action"] == "evaluate":
                    data = daemon.evaluate
                else:
                    data = {"success": True}
                raw = json.dumps({"ok": True, "data": data}).encode()
                self.send_response(200)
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

    def methods(self) -> List[str]:
        return [c["args"]["method"] if c["action"] == "cdp" else c["action"] for c in self.calls]


class ViewTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.path = db_path(self.home)
        self.daemon = CdpDaemon(self)
        self.addCleanup(webbridge._holds.clear)
        self.addCleanup(webbridge_view._views.clear)
        webbridge.save(self.path, {"mode": "alongside", "url": self.daemon.url})

    def task(self, task: str, at: float) -> None:
        browser_sessions.record(self.home, f"webbridge:{task}", "https://shop.example.com/", "", at=at, browser="webbridge")

    def read(self, session: Any = None) -> Dict[str, Any]:
        return webbridge_view.state(self.path, self.home, session)

    def test_a_bot_that_doesnt_use_chrome_draws_nothing_and_asks_nothing(self) -> None:
        webbridge.save(self.path, {"mode": "builtin"})
        seen = self.read()
        self.assertEqual((seen["alive"], seen["reason"]), (False, "webbridge_off"))
        self.assertEqual(seen["control"], "bot", "the holder is told even where nothing is drawn")
        self.assertEqual(self.daemon.calls, [])

    def test_no_webbridge_task_yet_draws_nothing_and_asks_nothing(self) -> None:
        seen = self.read()
        self.assertEqual((seen["alive"], seen["reason"]), (False, "no_task"))
        self.assertEqual(self.daemon.calls, [])

    def test_a_daemon_that_isnt_answering_is_a_reason_not_a_refusal(self) -> None:
        self.task("t", time.time())
        webbridge.save(self.path, {"url": "http://127.0.0.1:9"})
        webbridge.hold(self.path, "human")
        seen = self.read()
        self.assertFalse(seen["alive"])
        self.assertIn(seen["reason"], ("unreachable", "daemon_down"))
        self.assertEqual(seen["control"], "human", "the user can still hand it back")

    def test_a_read_follows_the_newest_task_or_the_one_named_without_a_script(self) -> None:
        now = time.time()
        self.task("older", now - 60)
        self.task("newer", now)
        seen = self.read()
        self.assertTrue(seen["alive"])
        self.assertEqual((seen["url"], seen["title"]), ("https://shop.example.com/login", "Sign in"))
        self.assertEqual(seen["viewport"], {"w": 1280, "h": 720})
        self.assertEqual(seen["group"], "gots-newer")
        self.assertEqual({c["session"] for c in self.daemon.calls}, {"gots-newer"})
        self.assertEqual(self.read("webbridge:older")["group"], "gots-older")
        self.assertNotIn("evaluate", self.daemon.methods(), "no script runs in the user's page")

    def test_a_page_size_is_measured_once_for_a_while(self) -> None:
        self.task("t", time.time())
        self.read()
        self.read()
        self.assertEqual(self.daemon.methods().count("Page.getLayoutMetrics"), 1)
        self.assertEqual(self.daemon.methods().count("Page.getNavigationHistory"), 2)

    def test_a_read_that_names_a_task_never_draws_another(self) -> None:
        now = time.time()
        self.task("a", now - 5)
        self.task("b", now)
        one, two = self.read("webbridge:a"), self.read("webbridge:b")
        self.assertNotEqual(one["token"], two["token"], "each group has its own token")
        self.assertEqual(webbridge_view.admits(self.path, one["token"]), "gots-a")
        self.assertEqual(webbridge_view.admits(self.path, two["token"]), "gots-b")
        webbridge_view.frame(self.path, "gots-a")
        webbridge_view.frame(self.path, "gots-b")
        self.assertEqual({c["session"] for c in self.daemon.calls if c["args"]["method"] == "Page.captureScreenshot"},
                         {"gots-a", "gots-b"})

    def test_the_frame_is_admitted_by_its_token_and_kept_for_a_moment(self) -> None:
        self.task("t", time.time())
        token = self.read()["token"]
        self.assertEqual(webbridge_view.admits(self.path, token), "gots-t")
        self.assertIsNone(webbridge_view.admits(self.path, "not-it"))
        self.assertIsNone(webbridge_view.admits(self.path, ""))
        self.assertEqual(webbridge_view.frame(self.path, "gots-t"), JPEG)
        self.assertEqual(webbridge_view.frame(self.path, "gots-t"), JPEG)
        self.assertEqual(self.daemon.methods().count("Page.captureScreenshot"), 1, "a second ask is the kept frame")

    def test_readers_asking_together_cost_one_capture(self) -> None:
        self.task("t", time.time())
        self.read()
        answers: List[bytes] = []
        threads = [threading.Thread(target=lambda: answers.append(webbridge_view.frame(self.path, "gots-t")))
                   for _ in range(6)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual(answers, [JPEG] * 6)
        self.assertEqual(self.daemon.methods().count("Page.captureScreenshot"), 1)

    def test_a_frame_for_a_group_with_no_view_is_refused_not_made(self) -> None:
        with self.assertRaises(webbridge_view.ViewRefused) as refused:
            webbridge_view.frame(self.path, "gots-nobody")
        self.assertEqual(refused.exception.code, "no_page")
        self.assertEqual(webbridge_view._views.get(str(self.path), {}), {}, "a frame can't mint a view")

    def test_a_bot_keeps_a_few_views_and_drops_the_least_recent(self) -> None:
        for n in range(webbridge_view.MAX_VIEWS + 2):
            webbridge_view._view(self.path, f"gots-{n}")
        held = webbridge_view._views[str(self.path)]
        self.assertEqual(len(held), webbridge_view.MAX_VIEWS)
        self.assertNotIn("gots-0", held)
        self.assertIn(f"gots-{webbridge_view.MAX_VIEWS + 1}", held)

    def test_a_capture_that_isnt_a_jpeg_is_refused(self) -> None:
        self.task("t", time.time())
        self.read()
        self.daemon.by_method["Page.captureScreenshot"] = {"data": base64.b64encode(b"<html>").decode()}
        with self.assertRaises(webbridge_view.ViewRefused) as refused:
            webbridge_view.frame(self.path, "gots-t")
        self.assertEqual(refused.exception.code, "bad_capture")

    def test_only_the_calls_the_view_needs_reach_the_daemon(self) -> None:
        with self.assertRaises(webbridge_view.ViewRefused) as refused:
            webbridge_view._cdp(self.daemon.url, "gots-t", "Runtime.evaluate", {"expression": "1"})
        self.assertEqual(refused.exception.code, "bad_request")
        self.assertEqual(self.daemon.calls, [])

    def test_page_input_waits_for_the_user_to_hold_chrome(self) -> None:
        self.task("t", time.time())
        self.read()
        before = len(self.daemon.calls)
        for action in ({"type": "click", "x": 0.5, "y": 0.5}, {"type": "scroll", "dy": 5},
                       {"type": "text", "text": "x"}, {"type": "key", "key": "Enter"}):
            with self.assertRaises(webbridge_view.ViewRefused) as refused:
                webbridge_view.act(self.path, "gots-t", action)
            self.assertEqual(refused.exception.code, "not_held", action)
        self.assertEqual(len(self.daemon.calls), before, "nothing reached the page")

    def test_the_address_bar_works_without_the_hold(self) -> None:
        self.task("t", time.time())
        self.read()
        self.daemon.calls.clear()
        webbridge_view.act(self.path, "gots-t", {"type": "go", "url": "https://example.com/"})
        webbridge_view.act(self.path, "gots-t", {"type": "back"})
        webbridge_view.act(self.path, "gots-t", {"type": "reload"})
        self.assertEqual(
            self.daemon.methods(),
            ["Page.navigate", "Page.getNavigationHistory", "Page.navigateToHistoryEntry", "Page.reload"],
        )

    def test_input_goes_to_the_group_a_read_named_and_no_other(self) -> None:
        self.task("t", time.time())
        self.read()
        webbridge.hold(self.path, "human")
        for group in ("gots-other", None, 5):
            with self.assertRaises(webbridge_view.ViewRefused) as refused:
                webbridge_view.act(self.path, group, {"type": "scroll", "dy": 5})
            self.assertEqual(refused.exception.code, "no_page", group)

    def test_a_tap_lands_at_its_fraction_of_the_page_and_answers_no_field_with_scripts_off(self) -> None:
        self.task("t", time.time())
        self.read()
        webbridge.hold(self.path, "human")
        self.daemon.calls.clear()
        answer = webbridge_view.act(self.path, "gots-t", {"type": "click", "x": 0.5, "y": 0.25})
        self.assertIsNone(answer["focus"])
        events = [c["args"]["params"] for c in self.daemon.calls]
        self.assertEqual([e["type"] for e in events], ["mouseMoved", "mousePressed", "mouseReleased"])
        self.assertEqual((events[1]["x"], events[1]["y"]), (640.0, 180.0))
        self.assertNotIn("evaluate", self.daemon.methods())

    def test_with_scripts_on_a_tap_answers_the_field_it_focused(self) -> None:
        webbridge.save(self.path, {"scripts": True})
        self.task("t", time.time())
        self.assertTrue(self.read()["fields"], "the screen is told a tap can answer a field")
        webbridge.hold(self.path, "human")
        self.daemon.evaluate = {"value": json.dumps({"label": "Email", "multiline": False})}
        answer = webbridge_view.act(self.path, "gots-t", {"type": "click", "x": 0.1, "y": 0.1})
        self.assertEqual(answer["focus"], {"label": "Email", "multiline": False})

    def test_text_and_keys_are_cdp_events_and_bad_input_is_named(self) -> None:
        self.task("t", time.time())
        self.read()
        webbridge.hold(self.path, "human")
        self.daemon.calls.clear()
        webbridge_view.act(self.path, "gots-t", {"type": "text", "text": "hello"})
        webbridge_view.act(self.path, "gots-t", {"type": "key", "key": "Enter"})
        self.assertEqual(self.daemon.methods(), ["Input.insertText", "Input.dispatchKeyEvent", "Input.dispatchKeyEvent"])
        back_before = self.daemon.calls[:]
        webbridge_view.act(self.path, "gots-t", {"type": "back"})
        step = next(c for c in self.daemon.calls if c not in back_before and c["args"]["method"] == "Page.navigateToHistoryEntry")
        self.assertEqual(step["args"]["params"], {"entryId": 7}, "back is the entry before, not a script")
        for bad, code in (({"type": "key", "key": "F13"}, "bad_request"),
                          ({"type": "click", "x": "left"}, "bad_request"),
                          ({"type": "go", "url": "file:///etc/passwd"}, "bad_address"),
                          ({"type": "launch"}, "bad_request")):
            with self.assertRaises(webbridge_view.ViewRefused) as refused:
                webbridge_view.act(self.path, "gots-t", bad)
            self.assertEqual(refused.exception.code, code, bad)


class SessionsTest(unittest.TestCase):
    def test_a_browser_filter_is_taken_before_the_limit(self) -> None:
        home = temp_hermes_home(self)
        now = time.time()
        browser_sessions.record(home, "webbridge:old", "https://a.example/", "", at=now - 100, browser="webbridge")
        for n in range(5):
            browser_sessions.record(home, f"turn-{n}", "https://b.example/", "", at=now - n)
        rows = browser_sessions.recent(home, 3, browser="webbridge")
        self.assertEqual([row["id"] for row in rows], ["webbridge:old"])


if __name__ == "__main__":
    unittest.main()
