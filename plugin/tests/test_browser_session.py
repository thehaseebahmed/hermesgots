"""The bot's browser, exercised against a real Chromium (``plugin/browser.py``).

A launch, an address, a JPEG of the page, a tap that lands, text that reaches a field, and a stop.
The cases skip where the machine has no Chromium — CI has none, a host running Hermes does. Which
page the phone is shown is decided off the socket alone, so those cases run anywhere.
"""

from __future__ import annotations

import json
import os
import shutil
import threading
import time
import unittest
import urllib.request
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any, Dict, List
from unittest import mock

from plugin import browser as browsers
from plugin import browser_sessions


def temp_home() -> TemporaryDirectory:
    """A home the browser writes into.

    Chromium may still be letting go of its profile when a test ends, and a directory it is still
    touching a moment later must not fail a case that passed.
    """
    return TemporaryDirectory(ignore_cleanup_errors=True)


def chromium_on_this_machine():
    """A Chromium the test can start: the env's, a Playwright cache's, or the PATH's."""
    roots = [
        os.environ.get("PLAYWRIGHT_BROWSERS_PATH", ""),
        str(Path.home() / "pw-browsers"),
        str(Path.home() / ".cache" / "ms-playwright"),
    ]
    for root in roots:
        if not root or not os.path.isdir(root):
            continue
        for pattern in ("chromium*/**/chrome", "chromium*/**/chrome-headless-shell"):
            found = sorted(Path(root).glob(pattern), reverse=True)
            if found:
                return str(found[0])
    return shutil.which("chromium") or shutil.which("google-chrome") or ""


CHROMIUM = chromium_on_this_machine()


def wait_for(check, timeout=10.0):
    """Poll until ``check`` answers something truthy; answer it, or None when time runs out."""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        found = check()
        if found:
            return found
        time.sleep(0.05)
    return None


PAGE = (
    "data:text/html,<body onload=\"document.title='ready-' + Math.random()\" "
    "style='margin:0;background:%23336699'>"
    "<button id=b onclick=\"document.title='hit'\" "
    "style='position:fixed;inset:0;width:100%25;height:100%25'>tap</button>"
    "<input id=i aria-label=Email oninput='document.title=this.value' autofocus "
    "style='position:fixed;top:0;left:0;width:100%25;height:40px'>"
    "</body>"
)


@unittest.skipUnless(CHROMIUM, "no Chromium on this machine")
class BrowserTest(unittest.TestCase):
    """One browser for the class: a launch is the slow part, and each case drives it in turn."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.home = temp_home()
        cls.patch = mock.patch.object(browsers, "chromium_executable", lambda *a, **k: CHROMIUM)
        cls.patch.start()
        cls.browser = browsers.Browser(Path(cls.home.name))
        cls.browser.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.browser.stop()
        cls.patch.stop()
        cls.home.cleanup()

    def test_it_answers_on_its_cdp_url(self) -> None:
        cdp_url = self.browser.cdp_url()
        self.assertTrue(cdp_url.startswith("ws://127.0.0.1:"), cdp_url)
        port = cdp_url.split(":")[2].split("/")[0]
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/json/version", timeout=5) as answer:
            found = json.loads(answer.read().decode("utf-8"))
        self.assertIn("webSocketDebuggerUrl", found)

    def test_one_bot_gets_one_browser(self) -> None:
        first = browsers.browser_for(Path(self.home.name))
        second = browsers.browser_for(Path(self.home.name))
        self.assertIs(first, second)
        self.assertIs(first, self.browser)

    def open_page(self, page: str = PAGE) -> None:
        """Go to ``page`` and wait until it has loaded, not merely painted.

        The page names itself in its title as it loads, stamped so no earlier load of it can answer
        for this one: the newest frame arrives a moment before the document is ready to take input,
        and a tap sent between the two is dropped by the browser rather than by the page.
        """
        before = self.browser.state()["title"]
        self.browser.act({"type": "go", "url": page})
        self.assertTrue(
            wait_for(lambda: self.browser.state()["url"].startswith("data:text/html")),
            "the page never became the address",
        )
        self.assertTrue(
            wait_for(
                lambda: self.browser.state()["title"].startswith("ready-")
                and self.browser.state()["title"] != before
            ),
            "the page never loaded",
        )

    def test_the_phone_gets_a_jpeg_of_the_page(self) -> None:
        self.open_page()
        frame = self.browser.frame()
        self.assertEqual(frame[:2], b"\xff\xd8", "a screencast frame is a JPEG")
        self.assertGreater(len(frame), 100)

    def test_the_state_names_the_page(self) -> None:
        self.open_page()
        state = self.browser.state()
        self.assertGreater(state["viewport"]["w"], 0)
        self.assertEqual(state["control"], browsers.BOT)

    def test_the_page_is_a_laptop_screen_at_720p(self) -> None:
        """16:9 and at least 720p: the page a reader is handed is a standard window, not a phone's.

        A phone's 390x844 made every site serve its narrow layout to the bot and left the frame too
        small to read once it was drawn on one; the phone scrolls sideways over this one instead.
        """
        self.open_page()
        viewport = self.browser.state()["viewport"]
        self.assertEqual((viewport["w"], viewport["h"]), (1280, 720))

    def test_a_tap_lands_in_the_page(self) -> None:
        self.open_page()
        self.browser.act({"type": "click", "x": 0.5, "y": 0.5})
        title = wait_for(lambda: self.browser.state()["title"] == "hit" and "hit")
        self.assertEqual(title, "hit", "the tap never reached the button")

    def test_a_tap_answers_the_field_it_landed_in(self) -> None:
        """What the phone opens its typing dialog from: the field a tap focused, and its name.

        A page that focused nothing to type in — a link, a button, the page's own body — answers no
        field, so a reader's tap on it stays the one thing it looks like.
        """
        self.open_page()
        found = self.browser.act({"type": "click", "x": 0.5, "y": 0.02})
        self.assertEqual(found["focus"], {"label": "Email", "multiline": False})
        nothing = self.browser.act({"type": "click", "x": 0.5, "y": 0.5})
        self.assertIsNone(nothing["focus"], "a button is nothing to type into")

    def test_a_page_a_session_lands_on_is_what_its_row_says(self) -> None:
        """The row the profile's Browser tab draws: the task, and the page the turn went to."""
        landed = PAGE.replace("%23336699", "%23993366")
        found = self.browser.state()
        self.browser.asked("task-landed", str(found.get("url") or ""), str(found.get("title") or ""))
        self.open_page(landed)
        row = wait_for(
            lambda: next(
                (
                    one
                    for one in browser_sessions.recent(Path(self.home.name))
                    if one.get("id") == "task-landed" and "%23993366" in one.get("url", "")
                ),
                None,
            )
        )
        self.assertIsNotNone(row, "the page the turn went to never settled its row")
        self.assertTrue(row["url"].startswith("data:text/html"), row)

    def test_typed_text_reaches_a_field(self) -> None:
        self.open_page()
        self.browser.act({"type": "click", "x": 0.5, "y": 0.02})
        self.browser.act({"type": "text", "text": "hello"})
        title = wait_for(lambda: self.browser.state()["title"] == "hello" and "hello")
        self.assertEqual(title, "hello", "the text never reached the field")

    def test_a_browser_whose_last_page_closed_opens_a_blank_one(self) -> None:
        """A browser with no page draws nothing and takes no tap: it opens a fresh blank one.

        A reader can close the only tab the bot had, from the profile's list, and a browser that then
        answers nothing would leave the screen empty until the browser was stopped (ADR 0228).
        """
        self.open_page()
        with self.browser._lock:
            open_tabs = list(self.browser._targets)
        for one in open_tabs:
            self.browser.close_tab(one)
        self.assertTrue(wait_for(lambda: self.browser._targets), "the browser opened a page again")
        self.assertTrue(
            wait_for(lambda: self.browser._session_id not in (None, "attaching")),
            "and the pump attached to it",
        )
        # The screen's next tap is taken rather than refused after a timeout.
        self.assertIn("focus", self.browser.act({"type": "click", "x": 0.5, "y": 0.5}))

    def test_a_closed_browser_forgets_the_tabs_it_had(self) -> None:
        """A new process has no tabs: an id from the last one is no page to report closing."""
        self.open_page()
        with self.browser._lock:
            before = list(self.browser._targets)
        self.assertTrue(before, "the browser had a page")
        self.browser.stop()
        self.browser.start()
        self.assertFalse(
            self.browser.close_tab(before[0]), "a tab of the process before is not there to close"
        )

    def test_a_tap_takes_its_own_answer_and_no_other_taps(self) -> None:
        """Two taps in flight: the first's answer can never open a dialog for the second.

        A reader can tap a link and a field faster than two round trips, so an answer is kept with
        the number of the tap it is about; a tap whose answer belongs to another reads as nothing to
        type into, which is the safe way round (ADR 0228).
        """
        # The page is what the pump attaches to; a case that ran first has to open one itself.
        self.open_page()
        with self.browser._lock:
            self.browser._focus_seq += 1
            first = self.browser._focus_seq
            self.browser._focus_waits[first] = threading.Event()
            self.browser._pending[9_001] = f"focus:{first}"
            self.browser._focus_seq += 1
            second = self.browser._focus_seq
            self.browser._focus_waits[second] = threading.Event()
            self.browser._pending[9_002] = f"focus:{second}"
        # The page answers the field's tap first and the link's after, in the other order.
        self.browser._handle(
            {"id": 9_002, "result": {"result": {"value": '{"label": "Email", "multiline": false}'}}}
        )
        self.browser._handle({"id": 9_001, "result": {"result": {"value": ""}}})
        self.assertEqual(self.browser._field(first), None, "the tap that landed nowhere opens nothing")
        self.assertEqual(self.browser._field(second)["label"], "Email")

    def test_a_tap_read_while_another_is_in_flight_waits_for_its_own(self) -> None:
        """Two taps at once: each waits on its own answer, however long the other takes.

        One slot for the tap in flight would let the second tap drop the first's wait, so the tap the
        reader made first would read as nothing to type into before the page had answered it.
        """
        self.open_page()
        asked: List[str] = []

        def fake_send(method: str, params: Any = None, purpose: str = "", session: Any = None) -> Any:
            asked.append(purpose)
            return None

        with mock.patch.object(self.browser, "_send", fake_send):
            first = self.browser._watch_focus(self.browser._session_id or "")
            second = self.browser._watch_focus(self.browser._session_id or "")
        self.assertEqual(asked, [f"focus:{first}", f"focus:{second}"])
        with self.browser._lock:
            self.browser._pending[9_011] = f"focus:{first}"
            self.browser._pending[9_012] = f"focus:{second}"

        answered: List[Optional[Dict[str, Any]]] = []
        reader = threading.Thread(target=lambda: answered.append(self.browser._field(first)))
        reader.start()
        # A tap still waiting for its own answer is a reader still blocked: the second tap's arrival
        # must not have released it with nothing.
        reader.join(0.2)
        self.assertTrue(reader.is_alive(), "the first tap is still waiting for its own answer")
        self.assertEqual(answered, [], "and did not read another tap's answer")

        self.browser._handle(
            {"id": 9_011, "result": {"result": {"value": '{"label": "Search", "multiline": false}'}}}
        )
        reader.join(5)
        self.assertEqual(answered, [{"label": "Search", "multiline": False}])
        self.browser._handle(
            {"id": 9_012, "result": {"result": {"value": '{"label": "Email", "multiline": false}'}}}
        )
        self.assertEqual(self.browser._field(second)["label"], "Email")

    def test_control_is_taken_and_given_back(self) -> None:
        self.assertEqual(self.browser.control(browsers.HUMAN)["control"], browsers.HUMAN)
        self.assertTrue(self.browser.human_holds())
        self.assertEqual(self.browser.control(browsers.BOT)["control"], browsers.BOT)
        self.assertFalse(self.browser.human_holds())

    def test_a_registry_browser_is_stopped_by_stop_all(self) -> None:
        other = browsers.browser_for(Path(self.home.name) / "another")
        other.start()
        browsers.stop_all()
        self.assertFalse(other.alive())
        self.assertIsNone(browsers.existing(Path(self.home.name) / "another"))
        # The class's own browser went with it; bring it back for the remaining cases.
        browser = browsers.browser_for(Path(self.home.name))
        browser.start()
        self.assertTrue(browser.alive())
        type(self).browser = browser


class RecordingSocket:
    """The browser's socket, recorded: these cases ask what the pump decided, not what Chrome drew."""

    def __init__(self) -> None:
        self.sent: List[Dict[str, Any]] = []

    def send(self, raw: str) -> None:
        self.sent.append(json.loads(raw))

    def close(self) -> None:
        pass


class FollowTest(unittest.TestCase):
    """Which page the phone draws, and which page a session's row says, off a socket no browser
    answers (``Browser._handle``).

    Hermes's browser harness opens a tab of its own on the browser it shares with the plugin, so the
    page the phone was left on is not the page the bot works in: the pump follows the newest page, and
    lets the last one go before it attaches, so one screencast feeds the screen at a time. The row the
    profile's Browser tab draws is the task's, and it takes the first page that task lands on.
    """

    def setUp(self) -> None:
        self.home = temp_home()
        self.browser = browsers.Browser(Path(self.home.name))
        self.socket = RecordingSocket()
        self.browser._ws = self.socket

    def tearDown(self) -> None:
        self.home.cleanup()

    def sent(self, method: str) -> List[Dict[str, Any]]:
        return [message for message in self.socket.sent if message.get("method") == method]

    def page(self, target: str) -> None:
        """A page target appearing, as Chrome announces one."""
        self.browser._handle(
            {
                "method": "Target.targetCreated",
                "params": {"targetInfo": {"type": "page", "targetId": target}},
            }
        )

    def answered(self, session: str) -> None:
        """Answer the last attach the pump sent, as Chrome does, with the session it minted."""
        attach = self.sent("Target.attachToTarget")[-1]
        self.browser._handle({"id": attach["id"], "result": {"sessionId": session}})

    def test_a_page_the_bot_opens_is_the_page_the_phone_draws(self) -> None:
        self.page("blank")
        self.answered("S1")
        self.assertEqual(self.browser._session_id, "S1")

        self.page("shopping")
        self.assertEqual(
            [message["method"] for message in self.socket.sent[-2:]],
            ["Target.detachFromTarget", "Target.attachToTarget"],
            "the page left behind is let go before the new one is attached",
        )
        self.assertEqual(self.sent("Target.detachFromTarget")[-1]["params"]["sessionId"], "S1")
        self.assertEqual(self.sent("Target.attachToTarget")[-1]["params"]["targetId"], "shopping")

        self.answered("S2")
        self.assertEqual(self.browser._session_id, "S2")
        self.assertEqual(
            self.sent("Page.startScreencast")[-1]["sessionId"], "S2", "and the new page is what is drawn"
        )

    def test_a_target_that_is_not_a_page_leaves_the_page_alone(self) -> None:
        self.page("blank")
        self.answered("S1")
        sent = len(self.socket.sent)
        self.browser._handle(
            {
                "method": "Target.targetCreated",
                "params": {"targetInfo": {"type": "worker", "targetId": "worker-1"}},
            }
        )
        self.assertEqual(len(self.socket.sent), sent, "a worker is no page to show")
        self.assertEqual(self.browser._session_id, "S1")

    def test_the_page_that_closed_gives_way_to_the_newest_left(self) -> None:
        self.page("one")
        self.answered("S1")
        self.page("two")
        self.answered("S2")
        self.browser._handle({"method": "Target.targetDestroyed", "params": {"targetId": "two"}})
        self.assertEqual(self.sent("Target.attachToTarget")[-1]["params"]["targetId"], "one")

    def test_a_session_row_takes_the_page_the_turn_goes_to(self) -> None:
        with mock.patch.object(browser_sessions, "record", return_value=True) as record:
            self.browser.asked("task-7", "https://found.example/", "Found")
            # the pump reads the page the turn found: that is already its row, and the page a turn
            # before this one left behind must never be this turn's label
            self.browser._note("https://found.example/", "Found")
            self.browser._note("https://next.example/", "Next")
            self.browser._note("https://later.example/", "Later")
        self.assertEqual(
            record.call_args_list,
            [
                mock.call(self.browser.home, "task-7", "https://found.example/", "Found"),
                mock.call(self.browser.home, "task-7", "https://next.example/", "Next"),
            ],
            "the ask is the row, the first page the turn goes to settles it, and nothing after",
        )

    def test_a_page_that_is_no_page_settles_no_row(self) -> None:
        with mock.patch.object(browser_sessions, "record", return_value=True) as record:
            self.browser.asked("task-8")
            self.browser._note("about:blank", "")
        self.assertEqual(
            record.call_args_list,
            [mock.call(self.browser.home, "task-8", "", "")],
            "a blank page is not a page the turn went to",
        )

    def test_a_browser_nothing_asked_for_records_no_row(self) -> None:
        with mock.patch.object(browser_sessions, "record") as record:
            self.browser._note("https://example.com/", "Example")
            self.browser._note("about:blank", "")
        record.assert_not_called()
