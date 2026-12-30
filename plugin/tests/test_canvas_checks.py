"""Run: python3 -m unittest plugin.tests.test_canvas_checks -v
"""

from __future__ import annotations

import asyncio
import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import ModuleType
from unittest import mock
from unittest.mock import patch

import plugin
from plugin import canvas_checks
from plugin import headless
from plugin.tests._helpers import (
    FakePage,
    FakeWeb,
    RouteAdapter,
    plant_chromium,
    plant_pages,
    plant_runner,
    route,
    take_chromium_away,
    temp_hermes_home,
    wire,
)

# A draft a build would hand a check: a page that reads its canvas's data and counts a tap.
PAGE = """<!DOCTYPE html>
<html><head><title>Tracker</title></head>
<body><div id="count">0</div><button id="plus">Add one</button>
<script>
var n = 0;
document.getElementById("plus").addEventListener("click", function () {
  n += 1;
  document.getElementById("count").textContent = String(n);
});
window.canvas.data.list("tasks").then(function (rows) {
  document.getElementById("count").textContent = String(rows.length);
});
</script></body></html>"""

# The canvas's data, as a snapshot a check is answered from.
DATA = {"tasks": [{"collection": "tasks", "id": "a", "doc": {"title": "one"}, "at": 1}]}

# The tests a build's plan filed: one that passes, and one the page breaks.
TESTS = [
    {"name": "the counter reads the snapshot", "script": "return 1"},
    {"name": "the page breaks it", "script": "throw new Error('the page broke it')"},
]


def page_answer(request):
    """What the harness page answers for a page that breaks one of its tests: the tests the request
    carries, the one whose script throws answered with what it threw, and the page's own console."""
    tests = []
    for one in request["tests"]:
        broken = "throw" in one["script"]
        tests.append(
            {
                "name": one["name"],
                "ok": not broken,
                "error": "the page broke it" if broken else None,
            }
        )
    return {"tests": tests, "console": ["error: the page said something"]}


class ProbeTest(unittest.TestCase):
    def test_a_host_with_chromium_reads_ready(self) -> None:
        with plant_chromium():
            self.assertIsNone(canvas_checks.available())

    def test_a_host_with_no_chromium_reads_not_ready_with_the_reason(self) -> None:
        with take_chromium_away():
            reason = canvas_checks.available()
        self.assertEqual(reason, canvas_checks.NO_CHROMIUM)
        self.assertIn("Chromium", reason)

    def test_the_agents_browser_is_not_what_the_probe_reads(self) -> None:
        # ADR 0267: Hermes's agent browser follows the agent's terminal into its sandbox, and on a
        # cloud sandbox refuses outright. A host whose agent browser says no can still draw a
        # canvas, because the drawing is the plugin's own Chromium on the gateway.
        tools = ModuleType("tools")
        cli = ModuleType("tools.browser_use_cli")
        cli.browser_exec = lambda *args, **kwargs: json.dumps({"error": "refused"})
        cli.browser_exec_available = lambda: False
        tools.browser_use_cli = cli
        with patch.dict(sys.modules, {"tools": tools, "tools.browser_use_cli": cli}), plant_chromium():
            self.assertIsNone(canvas_checks.available())


class AdvertisedTest(unittest.TestCase):
    def setUp(self) -> None:
        temp_hermes_home(self)
        self.app = wire(self, RouteAdapter())

    def call(self, path: str, method: str = "GET", body: dict | None = None, **match: str) -> dict:
        request = FakeWeb.Request()
        request.match_info, request.headers = match, {}
        request.json = mock.AsyncMock(return_value=body)
        return asyncio.run(route(self.app, plugin.PREFIX + path, method)(request))

    def test_info_advertises_canvas_checks_only_where_the_layer_is_found(self) -> None:
        for found, listed in ((True, True), (False, False)):
            with self.subTest(found=found):
                with patch.object(canvas_checks, "available", return_value=None if found else "no"):
                    features = self.call("/info")["payload"]["features"]
                    self.assertEqual("canvas_checks" in features, listed)


class CheckTest(unittest.TestCase):
    """The runner over the plugin's own headless Chromium: what it hands the page, and what it answers."""

    def setUp(self) -> None:
        self.folder = Path(tempfile.mkdtemp())
        self.addCleanup(lambda: __import__("shutil").rmtree(self.folder, ignore_errors=True))

    def run_check(self, answer=None, **kwargs):
        # The layer the runner calls into, planted whole: `plant_runner` already carries the
        # availability check the probe reads, so a second plant would only take the entry point away.
        planted = plant_runner(answer)
        self.addCleanup(planted.stop)
        with planted:
            return canvas_checks.check(PAGE, DATA, TESTS, self.folder, **kwargs), planted

    def test_a_page_that_breaks_a_test_answers_it_failing_and_shoots_four_ways(self) -> None:
        report, _ = self.run_check(page_answer)
        self.assertTrue(report.ran, report.reason)
        # One test passes, one fails with the words the page gave, and the console's errors ride
        # beside them.
        self.assertEqual(
            report.tests,
            [
                {"name": "the counter reads the snapshot", "ok": True, "error": None},
                {"name": "the page breaks it", "ok": False, "error": "the page broke it"},
            ],
        )
        self.assertEqual(report.console, ["error: the page said something"])
        self.assertFalse(report.passing)
        # G8: a phone and a tablet, in the reader's light and dark mode — four screenshots, each
        # named for the drawing it was taken at.
        self.assertEqual(
            [(shot.width, shot.mode) for shot in report.shots],
            [(390, "light"), (390, "dark"), (768, "light"), (768, "dark")],
        )
        for shot in report.shots:
            self.assertTrue(Path(shot.path).is_file(), f"{shot.path} was not written")

    def test_a_line_only_a_later_drawing_logs_is_kept_and_a_repeated_one_is_said_once(self) -> None:
        # The first drawing alone carries the tests, so a tablet's or the dark mode's own error is
        # heard only if the other three are listened to as well.
        drawn: list = []

        def answer(request):
            drawn.append(request)
            own = ["error: only on a tablet"] if len(drawn) == 3 else []
            return {"tests": [], "console": ["warn: everywhere", *own]}

        report, _ = self.run_check(answer)
        self.assertEqual(report.console, ["warn: everywhere", "error: only on a tablet"])

    def test_a_page_whose_tests_all_pass_answers_them_passing(self) -> None:
        report, _ = self.run_check(lambda request: {"tests": [
            {"name": one["name"], "ok": True, "error": None} for one in request["tests"]
        ], "console": []})
        self.assertTrue(report.passing)
        self.assertEqual(len(report.tests), 2)

    def test_the_runner_hands_the_page_the_document_the_snapshot_and_the_tests(self) -> None:
        report, planted = self.run_check(page_answer)
        self.assertTrue(report.ran, report.reason)
        # One drawing for the whole check, in one browser, bounded by the check's own time.
        self.assertEqual(len(planted.pages), 1)
        page = planted.pages[0]
        self.assertEqual(page.timeout_s, canvas_checks.CHECK_TIMEOUT_S)
        # The harness page is opened as a local file, once.
        self.assertEqual(page.calls[0], ("open", canvas_checks.HARNESS.as_uri()))
        # The four drawings, each at its own size and mode, the request whole in the first and the
        # tests left out of the other three, which are drawn only to be shot.
        checks = page.requests("window.canvasHarness.check")
        self.assertEqual([mode for _request, mode in checks], ["light", "dark", "light", "dark"])
        self.assertEqual(
            checks[0][0], {"html": PAGE, "data": DATA, "tests": TESTS, "foreign": False}
        )
        for request, _mode in checks[1:]:
            self.assertEqual(request["tests"], [])
            self.assertEqual(request["html"], PAGE)
        self.assertEqual(
            [one[1:] for one in page.calls if one[0] == "emulate"],
            [(width, height, mode, 1) for width, height, mode in canvas_checks.DRAWINGS],
        )
        # And the harness is closed before the browser goes.
        self.assertEqual(page.calls[-1], ("evaluate", "window.canvasHarness.close()"))

    def test_a_widget_is_shot_at_twice_the_pixels_in_light_and_dark(self) -> None:
        report, planted = self.run_check(page_answer, widget_html="<p>7</p>", widget_size="2x2")
        self.assertTrue(report.ran, report.reason)
        page = planted.pages[0]
        widgets = page.requests("window.canvasHarness.renderWidget")
        self.assertEqual(
            widgets,
            [
                ({"html": "<p>7</p>", "data": DATA, "foreign": False, "size": "2x2"}, "light"),
                ({"html": "<p>7</p>", "data": DATA, "foreign": False, "size": "2x2"}, "dark"),
            ],
        )
        self.assertEqual([one for one in page.calls if one[0] == "emulate"][-1][4], 2)
        self.assertEqual(
            [(shot.label, shot.mode) for shot in report.shots[4:]], [("2x2", "light"), ("2x2", "dark")]
        )
        for shot in report.shots:
            self.assertTrue(Path(shot.path).is_file(), f"{shot.path} was not written")

    def test_a_foreign_page_is_checked_under_the_foreign_policy(self) -> None:
        # The app draws a foreign page with no https images (ADR 0178); its check draws it the same
        # way, so a build is never judged on a page the reader will not see.
        report, planted = self.run_check(page_answer, foreign=True)
        self.assertTrue(report.ran, report.reason)
        checks = planted.pages[0].requests("window.canvasHarness.check")
        self.assertTrue(all(request["foreign"] is True for request, _mode in checks))

    def test_a_host_with_no_browser_answers_the_reason_and_no_shots(self) -> None:
        with take_chromium_away():
            report = canvas_checks.check(PAGE, DATA, TESTS, self.folder)
        self.assertFalse(report.ran)
        self.assertEqual(report.reason, canvas_checks.NO_CHROMIUM)
        self.assertEqual(report.shots, [])

    def test_a_plugin_with_no_harness_answers_the_reason(self) -> None:
        with plant_chromium(), patch.object(canvas_checks, "HARNESS", self.folder / "gone.html"):
            report = canvas_checks.check(PAGE, DATA, TESTS, self.folder)
        self.assertEqual(report.reason, canvas_checks.NO_HARNESS)
        self.assertEqual(report.shots, [])

    def test_a_page_that_throws_is_answered_rather_than_raised(self) -> None:
        thrown = FakePage(raises=headless.HeadlessError("The page threw: ReferenceError: x"))
        with plant_pages(thrown):
            report = canvas_checks.check(PAGE, DATA, TESTS, self.folder)
        self.assertEqual(report.reason, "The page threw: ReferenceError: x")
        self.assertEqual(report.shots, [])

    def test_a_drawing_out_of_time_answers_the_reason(self) -> None:
        with plant_pages(FakePage(raises=headless.HeadlessTimeout("late"))):
            report = canvas_checks.check(PAGE, DATA, TESTS, self.folder)
        self.assertEqual(report.reason, canvas_checks.TIMED_OUT)

    def test_a_browser_that_raises_anything_else_is_answered_rather_than_raised(self) -> None:
        with plant_pages(FakePage(raises=OSError("the browser is gone"))):
            report = canvas_checks.check(PAGE, DATA, TESTS, self.folder)
        self.assertEqual(report.reason, canvas_checks.FAILED)

    def test_a_check_the_harness_answers_unreadably_answers_the_reason(self) -> None:
        with plant_pages(FakePage(lambda request: "not a report")):
            report = canvas_checks.check(PAGE, DATA, TESTS, self.folder)
        self.assertEqual(report.reason, canvas_checks.NO_ANSWER)


if __name__ == "__main__":
    unittest.main()
