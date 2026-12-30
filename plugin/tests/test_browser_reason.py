"""What the plugin's ``info`` says about a host that cannot show a browser (``browser_reason``).

The app's pane can only name the address on its own. The reason the host had — no Chromium, or a
terminal in a sandbox the browser's port can't be reached from — rides with the answer, so the pane
can say what to fix; a host that can show one says nothing at all.
"""

from __future__ import annotations

import asyncio
import unittest
from unittest import mock

import plugin
from plugin import browser as browsers
from plugin import browser_gots

from ._helpers import FakeWeb, RouteAdapter, route, temp_hermes_home, wire


class BrowserReasonTest(unittest.TestCase):
    def info(self) -> dict:
        """The plugin's ``info`` answer, read off a wired app the way the API server reads it."""
        temp_hermes_home(self)
        app = wire(self, RouteAdapter())
        request = FakeWeb.Request()
        request.match_info, request.headers = {}, {}
        answer = asyncio.run(route(app, plugin.PREFIX + "/info")(request))
        self.assertEqual(answer["status"], 200)
        return answer["payload"]

    def test_a_sandboxed_host_says_its_terminal_is_one(self) -> None:
        with mock.patch.object(browser_gots, "_terminal_backend", lambda: "docker"):
            found = self.info()
        self.assertNotIn("browser", found["features"], "a sandboxed terminal offers no browser")
        self.assertIn('"docker" sandbox', str(found.get("browser_reason")))

    def test_a_host_without_a_chromium_says_so(self) -> None:
        with mock.patch.object(browser_gots, "_terminal_backend", lambda: "local"), mock.patch.object(
            browsers, "chromium_executable", lambda: None
        ):
            found = self.info()
        self.assertNotIn("browser", found["features"])
        self.assertEqual(found.get("browser_reason"), "no Chromium on this host")

    def test_a_host_that_can_show_one_says_nothing(self) -> None:
        with mock.patch.object(browser_gots, "FEATURES", (("browser", lambda: None),)), mock.patch.object(
            browser_gots, "gate", lambda: None
        ):
            found = self.info()
        self.assertIn("browser", found["features"])
        self.assertIsNone(found.get("browser_reason"), "a host that can show one has no excuse to give")


if __name__ == "__main__":
    unittest.main()
