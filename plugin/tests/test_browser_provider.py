"""The ``gots`` browser provider (``plugin/browser_gots.py``): the bot's browser, handed to Hermes.

The cases stand in for the two Hermes modules the provider reads — its provider base and its config
— and let a real Chromium do the rest, so what is proved is the seam: a session's address is live,
a second ask reuses it, closing the agent's session leaves the browser up, a sandboxed terminal is
refused in words, and the backend is named only where the profile named none.
"""

from __future__ import annotations

import json
import sys
import types
import unittest
import urllib.request
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import mock

from plugin import browser as browsers
from plugin import browser_gots

from .test_browser_session import CHROMIUM, temp_home, wait_for


class Base:
    """What Hermes's browser provider is, as far as this provider uses it."""

    name = ""


def plant_config(backend="local", provider=None, saved=None):
    """Hermes's config as this provider reads it, recording what a write puts in it."""
    config = {"terminal": {"backend": backend}}
    if provider is not None:
        config["browser"] = {"cloud_provider": provider}
    module = types.ModuleType("hermes_cli.config")
    module.load_config = lambda: json.loads(json.dumps(config))
    module.save_config = lambda written: saved.append(json.loads(json.dumps(written)))
    common = types.ModuleType("hermes_cli.web_routers._common")

    class Scope:
        def __init__(self, profile):
            self.profile = profile

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

    common.config_write_scope = Scope
    web = types.ModuleType("hermes_cli.web_routers")
    web._common = common
    hermes_cli = types.ModuleType("hermes_cli")
    hermes_cli.config = module
    hermes_cli.web_routers = web
    return mock.patch.dict(
        sys.modules,
        {
            "hermes_cli": hermes_cli,
            "hermes_cli.config": module,
            "hermes_cli.web_routers": web,
            "hermes_cli.web_routers._common": common,
        },
    )


@unittest.skipUnless(CHROMIUM, "no Chromium on this machine")
class ProviderTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_home()
        self.patch = mock.patch.object(browsers, "chromium_executable", lambda *a, **k: CHROMIUM)
        self.patch.start()
        self.constant = mock.patch.object(
            browser_gots, "_home", lambda: Path(self.home.name)
        )
        self.constant.start()
        browser_gots._named.clear()

    def tearDown(self) -> None:
        browsers.stop_all()
        self.constant.stop()
        self.patch.stop()
        self.home.cleanup()

    def test_it_registers_under_its_own_name(self) -> None:
        seen = []

        class Ctx:
            def register_browser_provider(self, provider):
                seen.append(provider)

        with mock.patch.dict(sys.modules, {"agent": types.ModuleType("agent")}):
            base = types.ModuleType("agent.browser_provider")
            base.BrowserProvider = Base
            sys.modules["agent.browser_provider"] = base
            self.assertTrue(browser_gots.register(Ctx()))
        self.assertEqual([each.name for each in seen], ["gots"])

    def test_a_session_hands_hermes_a_live_browser(self) -> None:
        provider = browser_gots.make_provider(Base)
        with plant_config():
            session = provider.create_session("task")
        cdp_url = str(session["cdp_url"])
        self.assertTrue(cdp_url.startswith("ws://127.0.0.1:"), cdp_url)
        port = cdp_url.split(":")[2].split("/")[0]
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/json/version", timeout=5) as answer:
            self.assertIn("webSocketDebuggerUrl", json.loads(answer.read().decode("utf-8")))

    def test_a_second_session_is_the_same_browser(self) -> None:
        provider = browser_gots.make_provider(Base)
        with plant_config():
            first = provider.create_session("one")
            second = provider.create_session("two")
        self.assertEqual(first["cdp_url"], second["cdp_url"])

    def test_closing_the_agents_session_leaves_the_browser_watching(self) -> None:
        provider = browser_gots.make_provider(Base)
        with plant_config():
            session = provider.create_session("task")
        self.assertTrue(provider.close_session(str(session["bb_session_id"])))
        found = browsers.existing(Path(self.home.name))
        self.assertIsNotNone(found)
        self.assertTrue(found.alive())

    def test_a_sandboxed_terminal_is_refused_in_words(self) -> None:
        provider = browser_gots.make_provider(Base)
        with plant_config(backend="docker"):
            with self.assertRaises(ValueError) as refused:
                provider.create_session("task")
        self.assertIn("terminal.backend: local", str(refused.exception))

    def test_the_backend_is_named_where_none_was(self) -> None:
        saved = []
        with plant_config(saved=saved):
            self.assertTrue(browser_gots.ensure_setting(Path(self.home.name)))
        self.assertEqual(saved[0]["browser"]["cloud_provider"], "gots")

    def test_a_chosen_backend_is_left_alone(self) -> None:
        saved = []
        with plant_config(provider="browser-use", saved=saved):
            self.assertFalse(browser_gots.ensure_setting(Path(self.home.name)))
        self.assertEqual(saved, [])

    def test_naming_it_happens_once(self) -> None:
        saved = []
        with plant_config(saved=saved):
            browser_gots.ensure_setting(Path(self.home.name))
            browser_gots.ensure_setting(Path(self.home.name))
        self.assertEqual(len(saved), 1)


if __name__ == "__main__":
    unittest.main()
