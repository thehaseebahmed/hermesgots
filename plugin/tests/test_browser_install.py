"""Where a Chromium comes from (``plugin/browser.py``) and who is allowed to fetch one
(``plugin/browser_gots.py``).

A host with no Chromium cannot show the browser, and the plugin's job on that host is to ask
Hermes's own launcher to install one — once, off the thread that answers the app, and never on a
host whose terminal is a sandbox, since the browser's port is unreachable from there and the
download would be one nobody can drive. What is proved here is that seam: the ask, the once, the
sandbox that is refused before it starts, and the reason that reaches the app's pane.
"""

from __future__ import annotations

import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

from plugin import browser as browsers
from plugin import browser_gots

from .test_browser_provider import plant_config
from .test_browser_session import wait_for


def launcher(answer=None, raises: Exception | None = None, package: str = "browser"):
    """Hermes's launcher where this Hermes keeps it, recording every ask.

    ``browser.launcher`` is where every Hermes since 0.23.6 keeps it; ``tools.browser_launcher`` is
    where it lived before, and the plugin still asks there.
    """
    asked = []

    def chromium_ready():
        asked.append(True)
        if raises is not None:
            raise raises
        return answer

    name = "launcher" if package == "browser" else "browser_launcher"
    module = types.ModuleType(f"{package}.{name}")
    module.chromium_ready = chromium_ready
    parent = types.ModuleType(package)
    setattr(parent, name, module)
    other = "tools" if package == "browser" else "browser"
    other_name = "browser_launcher" if other == "tools" else "launcher"
    patched = mock.patch.dict(
        sys.modules,
        {package: parent, f"{package}.{name}": module, other: None, f"{other}.{other_name}": None},
    )
    return asked, patched


class InstallTest(unittest.TestCase):
    """Asking Hermes for the Chromium, at most once."""

    def setUp(self) -> None:
        browsers._install_tried = False

    def tearDown(self) -> None:
        browsers._install_tried = False

    def test_a_host_that_has_one_asks_nobody(self) -> None:
        asked, patched = launcher()
        with mock.patch.object(browsers, "chromium_executable", lambda: "/usr/bin/chromium"), patched:
            self.assertEqual(browsers.install_chromium(), "/usr/bin/chromium")
        self.assertEqual(asked, [], "an installed browser is not installed again")

    def test_a_host_without_one_asks_hermes_once(self) -> None:
        asked, patched = launcher()
        with mock.patch.object(browsers, "chromium_executable", lambda: None), patched:
            self.assertIsNone(browsers.install_chromium())
            self.assertIsNone(browsers.install_chromium())
        self.assertEqual(len(asked), 1, "a download is asked for once per process, whatever it does")

    def test_the_launchers_path_is_taken_as_found(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            found = Path(folder) / "chrome"
            found.write_text("", encoding="utf-8")
            asked, patched = launcher(answer=str(found))
            with mock.patch.object(browsers, "chromium_executable", lambda: None), patched:
                self.assertEqual(browsers.install_chromium(), str(found))
        self.assertEqual(len(asked), 1)

    def test_hermes_today_keeps_its_launcher_under_browser(self) -> None:
        # Its answer is (ready, hint) now: the disk, read again, is what says a browser landed.
        asked, patched = launcher(answer=(True, ""))

        def after():
            return "/usr/bin/chromium" if asked else None

        with mock.patch.object(browsers, "chromium_executable", after), patched:
            self.assertEqual(browsers.install_chromium(), "/usr/bin/chromium")
        self.assertEqual(len(asked), 1, "the launcher under browser/ is the one asked")

    def test_an_older_hermes_keeps_its_launcher_under_tools(self) -> None:
        asked, patched = launcher(package="tools")
        with mock.patch.object(browsers, "chromium_executable", lambda: None), patched:
            self.assertIsNone(browsers.install_chromium())
        self.assertEqual(len(asked), 1, "the launcher under tools/ is still asked")

    def test_a_launcher_that_fails_leaves_the_host_as_it_was(self) -> None:
        asked, patched = launcher(raises=RuntimeError("no network"))
        with mock.patch.object(browsers, "chromium_executable", lambda: None), patched:
            self.assertIsNone(browsers.install_chromium())
        self.assertEqual(len(asked), 1, "a failure is still the one ask")


class GateTest(unittest.TestCase):
    """Who may start that download, and what the host says about itself meanwhile."""

    def setUp(self) -> None:
        browser_gots._installing = False
        browsers._install_tried = False
        browsers._install_started = False
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)

    def tearDown(self) -> None:
        browser_gots._installing = False
        browsers._install_tried = False
        browsers._install_started = False

    def test_a_sandboxed_host_never_downloads_a_browser(self) -> None:
        asked, patched = launcher()
        with plant_config(backend="docker"), mock.patch.object(
            browsers, "chromium_executable", lambda: None
        ), mock.patch.object(browsers, "install_chromium", lambda: asked.append(True)), patched:
            why = browser_gots.gate()
        self.assertIn('"docker" sandbox', str(why), "the reason names the place the terminal runs")
        self.assertEqual(asked, [], "a browser the port can't reach is not worth downloading")

    def test_a_local_host_without_one_starts_the_download_beside_the_answer(self) -> None:
        asked, patched = launcher()
        found = [None]

        def install():
            asked.append(True)
            found[0] = "/usr/bin/chromium"
            return found[0]

        with plant_config(), mock.patch.object(
            browsers, "chromium_executable", lambda: found[0]
        ), mock.patch.object(browsers, "install_chromium", install), patched:
            self.assertEqual(browser_gots.gate(), "no Chromium on this host")
            self.assertTrue(wait_for(lambda: found[0] is not None), "the download runs beside the answer")
            self.assertIsNone(browser_gots.gate(), "the read after it lands is the yes")
        self.assertEqual(len(asked), 1)

    def test_the_download_is_started_once(self) -> None:
        asked, patched = launcher()

        def install():
            asked.append(True)

        with plant_config(), mock.patch.object(
            browsers, "chromium_executable", lambda: None
        ), mock.patch.object(browsers, "install_chromium", install), patched:
            browser_gots.gate()
            browser_gots.gate()
            self.assertTrue(wait_for(lambda: len(asked) == 1), "the one download started")
        self.assertEqual(len(asked), 1, "a second read while it runs starts nothing")


if __name__ == "__main__":
    unittest.main()
