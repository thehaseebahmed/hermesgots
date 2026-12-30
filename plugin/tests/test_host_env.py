"""The profile-side plugin switches Gots turns on for a profile it did not install itself.

Run: python3 -m unittest plugin.tests.test_host_env -v
"""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from typing import Any, Dict

from plugin import host_env
from plugin.tests import _host


class PluginFlagsTest(unittest.TestCase):
    """``plugins.enabled`` is the allow-list, ``plugins.disabled`` the deny-list that wins over it."""

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.home = Path(self.tmp.name)
        self.addCleanup(self.tmp.cleanup)
        self.config_path = self.home / "config.yaml"
        self.config: Dict[str, Any] = {
            "plugins": {"enabled": ["other"], "disabled": []},
            "platforms": {"gots": {"enabled": False}},
        }
        patcher, self.calls, self.config = _host.hermes(self.config)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_host_config_plugin_flags(self) -> None:
        with self.subTest("a profile that lists gots as disabled"):
            self.config["plugins"]["disabled"] = ["gots"]
            self.assertTrue(host_env.plugin_disabled(self.home))

        with self.subTest("the enable helper refuses that profile"):
            self.assertFalse(host_env.enable_plugin(self.home))
            self.assertEqual(self.calls["write"], [])
            self.assertEqual(self.config["plugins"]["enabled"], ["other"])

        with self.subTest("a profile that has it on is left alone"):
            self.config["plugins"]["disabled"] = []
            self.config["plugins"]["enabled"] = ["other", "gots"]
            self.assertFalse(host_env.enable_plugin(self.home))
            self.assertEqual(self.calls["write"], [])

        with self.subTest("a profile without it gains it"):
            self.config["plugins"]["enabled"] = ["other"]
            self.assertTrue(host_env.enable_plugin(self.home))
            self.assertEqual(self.config["plugins"]["enabled"], ["other", "gots"])

        with self.subTest("one dotted key is written, so the file's comments and order survive"):
            # Hermes's round-trip writer owns comment and order preservation; what this helper owes it
            # is a single dotted key carrying the whole list, never a dumped document.
            self.assertEqual(
                self.calls["write"],
                [(self.config_path, "plugins.enabled", ["other", "gots"])],
            )

    def test_each_home_is_read_from_its_own_config(self) -> None:
        sibling = self.home / "profiles" / "other" / "config.yaml"
        patcher, _, _ = _host.hermes(
            self.config, others={sibling: {"plugins": {"enabled": ["gots"], "disabled": []}}}
        )
        patcher.start()
        self.addCleanup(patcher.stop)
        self.config["plugins"]["disabled"] = ["gots"]
        self.assertTrue(host_env.plugin_disabled(self.home))
        self.assertFalse(host_env.plugin_disabled(sibling.parent))


    def test_a_malformed_enabled_key_is_replaced_not_split_into_letters(self) -> None:
        """`plugins.enabled: gots` is a string, not a list: iterating it writes g, o, t, s."""
        self.config["plugins"]["enabled"] = "gots"
        self.assertTrue(host_env.enable_plugin(self.home))
        self.assertEqual(self.config["plugins"]["enabled"], ["gots"])

if __name__ == "__main__":
    unittest.main()
