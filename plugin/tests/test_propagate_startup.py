"""The gateway's startup pass arms the profiles it serves, off the loop (plugin/__init__.py).

Run: python3 -m unittest plugin.tests.test_propagate_startup -v
"""

from __future__ import annotations

import sys
import tempfile
import threading
import types
import unittest
from pathlib import Path
from typing import Any, Dict, List
from unittest.mock import patch

import plugin
from plugin import host_env, link, platform_gots, propagate
from plugin.tests import _host
from plugin.tests._helpers import RouteAdapter, wire


class StartupPropagationTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.default = Path(self.tmp.name) / "hermes"
        source = propagate.plugin_dir(self.default)
        source.mkdir(parents=True)
        (source / "plugin.yaml").write_text('name: gots\nversion: "0.157.0"\n', encoding="utf-8")
        self.coder = self.default / "profiles" / "coder"
        self.coder.mkdir(parents=True)
        configs: Dict[Path, Dict[str, Any]] = {
            self.default / "config.yaml": {
                "plugins": {"enabled": ["gots"], "disabled": []},
                "platforms": {"gots": {"enabled": True}},
            },
            self.coder / "config.yaml": {
                "plugins": {"enabled": [], "disabled": []},
                "platforms": {"gots": {"enabled": False}},
            },
        }
        self.configs = configs
        patcher, self.calls, _ = _host.hermes({"plugins": {}}, others=configs)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.served = patch.object(link, "served_homes", return_value=[self.default, self.coder])
        self.served.start()
        self.addCleanup(self.served.stop)
        # The propagation reads the profile this process runs as when it is given no source, and CI has
        # no Hermes to import that from: the module is planted, as the plugin's other tests do.
        constants = types.ModuleType("hermes_constants")
        constants.get_hermes_home = lambda: str(self.default)  # type: ignore[attr-defined]
        planted = patch.dict(sys.modules, {"hermes_constants": constants})
        planted.start()
        self.addCleanup(planted.stop)

    async def test_startup_propagates_profiles(self) -> None:
        seen: Dict[str, Any] = {}
        real = propagate.propagate

        def spy(*args: Any, **kwargs: Any) -> Dict[str, Any]:
            seen["thread"] = threading.current_thread()
            return real(*args, **kwargs)

        with patch.object(propagate, "propagate", spy):
            with self.assertLogs("plugin", level="INFO") as logs:
                summary = await plugin.arm_served_profiles(RouteAdapter())

        self.assertEqual(summary["changed"], ["coder"])
        # The YAML and filesystem work is off the event loop's own thread, so the first turn is not
        # waiting behind nine profiles' writes.
        self.assertIsNot(seen["thread"], threading.current_thread())
        # A profile armed now loads Gots on the next gateway start, and the log says so.
        self.assertTrue(any("restart" in line for line in logs.output))
        self.assertIn("coder", "\n".join(logs.output))
        self.assertTrue(propagate.plugin_dir(self.coder).is_symlink())
        self.assertEqual(self.configs[self.coder / "config.yaml"]["plugins"]["enabled"], ["gots"])
        self.assertIs(self.configs[self.coder / "config.yaml"]["platforms"]["gots"]["enabled"], True)
        self.assertEqual(
            host_env.read_env(self.coder).get(platform_gots.HOME_ENV_VAR), platform_gots.HOME_CHANNEL
        )

        with patch.object(propagate, "propagate", spy):
            with self.assertNoLogs("plugin", level="INFO"):
                again = await plugin.arm_served_profiles(RouteAdapter())
        self.assertEqual(again["changed"], [])
        self.assertEqual(again["unchanged"], ["coder"])

    def test_registration_arms_nothing(self) -> None:
        """The pass belongs to startup: a write inside `register(ctx)` deadlocks Hermes's loader."""
        calls: List[Any] = []
        real = propagate.propagate

        def spy(*args: Any, **kwargs: Any) -> Dict[str, Any]:
            calls.append(args)
            return real(*args, **kwargs)

        with patch.object(propagate, "propagate", spy):
            app = wire(self, RouteAdapter())
        self.assertEqual(calls, [])
        self.assertEqual(len(app.cleanup_ctx), 1)
        self.assertEqual(self.configs[self.coder / "config.yaml"]["plugins"]["enabled"], [])


if __name__ == "__main__":
    unittest.main()
