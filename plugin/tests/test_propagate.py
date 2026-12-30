"""Gots arming the profiles a multiplexed host serves, from `default` (plugin/propagate.py).

Run: python3 -m unittest plugin.tests.test_propagate -v
"""

from __future__ import annotations

import os
import sys
import tempfile
import types
import unittest
from pathlib import Path
from typing import Any, Dict, List, Optional
from unittest.mock import patch

from plugin import host_env, link, platform_gots, propagate
from plugin.tests import _host

SOURCE_VERSION = "0.157.0"


def _manifest(version: str) -> str:
    return f'name: gots\nversion: "{version}"\n'


class PropagateTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.default = Path(self.tmp.name) / "hermes"
        self.default.mkdir(parents=True)
        source = propagate.plugin_dir(self.default)
        source.mkdir(parents=True)
        (source / "plugin.yaml").write_text(_manifest(SOURCE_VERSION), encoding="utf-8")
        (source / "__init__.py").write_text("# gots\n", encoding="utf-8")
        self.configs: Dict[Path, Dict[str, Any]] = {}
        self.calls: Dict[str, Any] = {}
        self.patcher, self.calls, _ = _host.hermes({"plugins": {}}, others=self.configs)
        self.patcher.start()
        self.addCleanup(self.patcher.stop)
        self.configs[self.default / "config.yaml"] = {
            "plugins": {"enabled": ["gots"], "disabled": []},
            "platforms": {"gots": {"enabled": True}},
        }

    def profile(self, name: str, *, enabled: Optional[List[str]] = None,
                disabled: Optional[List[str]] = None) -> Path:
        """A named profile home with its own config.yaml, as Hermes keeps one."""
        home = self.default / "profiles" / name
        (home / "config.yaml").parent.mkdir(parents=True, exist_ok=True)
        self.configs[home / "config.yaml"] = {
            "plugins": {"enabled": list(enabled or []), "disabled": list(disabled or [])},
            "platforms": {"gots": {"enabled": False}},
        }
        return home

    def env(self, home: Path) -> Dict[str, str]:
        return host_env.read_env(home)

    def test_propagate_single_profile(self) -> None:
        with self.subTest("a fresh profile is linked, allowed, turned on and given its channel"):
            coder = self.profile("coder", enabled=[])
            result = propagate.converge(coder, self.default)
            target = propagate.plugin_dir(coder)
            self.assertEqual(result["outcome"], "changed")
            self.assertEqual(result["plugin"], propagate.LINKED)
            self.assertTrue(target.is_symlink())
            self.assertEqual(target.resolve(), propagate.plugin_dir(self.default).resolve())
            config = self.configs[coder / "config.yaml"]
            self.assertEqual(config["plugins"]["enabled"], ["gots"])
            self.assertIs(config["platforms"]["gots"]["enabled"], True)
            self.assertEqual(self.env(coder).get(platform_gots.HOME_ENV_VAR), platform_gots.HOME_CHANNEL)

        with self.subTest("a second run takes nothing and keeps the link it found"):
            self.calls["write"].clear()
            again = propagate.converge(coder, self.default)
            self.assertEqual(again["outcome"], propagate.UNCHANGED)
            self.assertEqual(again["took"], [])
            self.assertEqual(self.calls["write"], [])
            self.assertTrue(target.is_symlink())

        with self.subTest("a stale copy is swapped for the link"):
            writer = self.profile("writer", enabled=["gots"])
            stale = propagate.plugin_dir(writer)
            stale.mkdir(parents=True)
            (stale / "plugin.yaml").write_text(_manifest("0.100.0"), encoding="utf-8")
            (stale / "old.py").write_text("# an older plugin\n", encoding="utf-8")
            replaced = propagate.converge(writer, self.default)
            self.assertEqual(replaced["plugin"], propagate.REPLACED)
            self.assertTrue(stale.is_symlink())
            self.assertFalse((stale / "old.py").exists())

        with self.subTest("a profile that lists gots as disabled is left exactly as it was"):
            alpha = self.profile("alpha", enabled=[], disabled=["gots"])
            refused = propagate.converge(alpha, self.default)
            self.assertEqual(refused["outcome"], "skipped")
            self.assertEqual(refused["reason"], "disabled")
            self.assertFalse(propagate.plugin_dir(alpha).exists())
            self.assertEqual(self.configs[alpha / "config.yaml"]["plugins"]["enabled"], [])
            self.assertNotIn(platform_gots.HOME_ENV_VAR, self.env(alpha))

        with self.subTest("gots's own home is never a target"):
            self.assertEqual(
                propagate.converge(self.default, self.default)["reason"], "same directory"
            )

    def test_a_source_without_a_manifest_arms_nothing(self) -> None:
        bare = Path(self.tmp.name) / "bare"
        (bare / "plugins" / "gots").mkdir(parents=True)
        coder = self.profile("coder")
        result = propagate.converge(coder, bare)
        self.assertEqual(result["outcome"], "refused")
        self.assertFalse(propagate.plugin_dir(coder).exists())
        self.assertEqual(self.configs[coder / "config.yaml"]["plugins"]["enabled"], [])

    def test_only_the_default_profile_propagates(self) -> None:
        coder = self.profile("coder")
        other = self.profile("other")
        refused = propagate.propagate([coder, other], source=coder)
        self.assertEqual(refused["refused"], "only the default profile propagates Gots")
        self.assertEqual(refused["changed"], [])
        self.assertFalse(propagate.plugin_dir(coder).exists())
        # A host has `hermes_constants`; CI has no Hermes at all, so the module is planted rather than
        # patched by name (which imports it, and fails where it does not exist).
        constants = types.ModuleType("hermes_constants")
        constants.get_hermes_home = lambda: str(coder)  # type: ignore[attr-defined]
        with patch.dict(sys.modules, {"hermes_constants": constants}):
            self.assertIn("refused", propagate.propagate([other]))

    def test_a_host_that_refuses_symlinks_gets_a_copy_that_follows_defaults_version(self) -> None:
        coder = self.profile("coder")
        source = propagate.plugin_dir(self.default)
        (source / "__pycache__").mkdir()
        (source / "__pycache__" / "gots.pyc").write_bytes(b"bytecode")
        with patch.object(Path, "symlink_to", side_effect=OSError("no symlinks here")):
            first = propagate.converge(coder, self.default)
        target = propagate.plugin_dir(coder)
        self.assertEqual(first["plugin"], propagate.COPIED)
        self.assertFalse(target.is_symlink())
        self.assertEqual(propagate.manifest_version(target), SOURCE_VERSION)
        self.assertTrue((target / "plugin.yaml").is_file())
        self.assertFalse((target / "__pycache__").exists())
        # A copy nobody re-copies keeps whatever was written into it; that is the probe for "unchanged".
        (target / "kept.txt").write_text("kept\n", encoding="utf-8")
        with patch.object(Path, "symlink_to", side_effect=OSError("no symlinks here")):
            second = propagate.converge(coder, self.default)
            self.assertEqual(second["plugin"], propagate.UNCHANGED)
            self.assertTrue((target / "kept.txt").exists())
            (source / "plugin.yaml").write_text(_manifest("0.158.0"), encoding="utf-8")
            third = propagate.converge(coder, self.default)
        self.assertEqual(third["plugin"], propagate.COPIED)
        self.assertEqual(propagate.manifest_version(target), "0.158.0")
        self.assertFalse((target / "kept.txt").exists())


    def test_propagate_served_batch(self) -> None:
        coder = self.profile("coder", enabled=[])
        writer = self.profile("writer", enabled=["gots"])
        alpha = self.profile("alpha", enabled=[], disabled=["gots"])
        summary = propagate.propagate([self.default, coder, writer, alpha], source=self.default)
        self.assertEqual(summary["changed"], ["coder", "writer"])
        self.assertEqual(summary["unchanged"], [])
        self.assertEqual(summary["skipped"], {"alpha": "disabled"})
        self.assertEqual(summary["failed"], {})
        # `default` is never in the loop: it is the source every other profile is linked to.
        self.assertNotIn("default", summary["changed"] + summary["unchanged"])
        self.assertNotIn("default", summary["skipped"])
        self.assertTrue(propagate.plugin_dir(coder).is_symlink())
        self.assertTrue(propagate.plugin_dir(writer).is_symlink())
        self.assertFalse(propagate.plugin_dir(alpha).exists())
        # A second pass has nothing left to do anywhere.
        again = propagate.propagate([self.default, coder, writer, alpha], source=self.default)
        self.assertEqual(again["changed"], [])
        self.assertEqual(again["unchanged"], ["coder", "writer"])

    def test_one_unwritable_profile_does_not_stop_the_others(self) -> None:
        coder = self.profile("coder", enabled=[])
        writer = self.profile("writer", enabled=[])
        broken = self.default / "profiles" / "broken"
        broken.parent.mkdir(parents=True, exist_ok=True)
        broken.write_text("a profile home that is not a directory\n", encoding="utf-8")
        with self.assertLogs("plugin.propagate", level="WARNING") as logs:
            summary = propagate.propagate([coder, broken, writer], source=self.default)
        self.assertTrue(any("broken" in line for line in logs.output))
        self.assertEqual(summary["changed"], ["coder", "writer"])
        self.assertEqual(list(summary["failed"]), ["broken"])
        self.assertTrue(summary["failed"]["broken"])
        self.assertTrue(propagate.plugin_dir(coder).is_symlink())
        self.assertTrue(propagate.plugin_dir(writer).is_symlink())



    def test_a_copy_that_cannot_be_removed_is_moved_aside_not_lost(self) -> None:
        """A read-only file in an old copy must not cost the profile its plugin."""
        coder = self.profile("coder", enabled=["gots"])
        target = propagate.plugin_dir(coder)
        (target / "lib").mkdir(parents=True)
        (target / "plugin.yaml").write_text(_manifest("0.100.0"), encoding="utf-8")
        (target / "lib" / "helper.py").write_text("# old\n", encoding="utf-8")
        os.chmod(target / "lib", 0o555)
        try:
            result = propagate.converge(coder, self.default)
        finally:
            os.chmod(target, 0o755) if target.is_dir() and not target.is_symlink() else None
        self.assertEqual(result["outcome"], "changed")
        self.assertTrue(target.is_symlink())
        self.assertEqual(propagate.manifest_version(target), SOURCE_VERSION)

    def test_a_swap_that_fails_leaves_no_second_plugin_beside_the_real_one(self) -> None:
        """Hermes reads every manifest under `plugins/`, so a failed run must leave nothing there."""
        coder = self.profile("coder", enabled=["gots"])
        target = propagate.plugin_dir(coder)
        target.mkdir(parents=True)
        (target / "plugin.yaml").write_text(_manifest("0.100.0"), encoding="utf-8")
        with patch.object(Path, "rename", side_effect=OSError("no space left on device")):
            with self.assertRaises(OSError):
                propagate.converge(coder, self.default)
        self.assertEqual(sorted(one.name for one in target.parent.iterdir()), ["gots"])
        self.assertEqual(propagate.manifest_version(target), "0.100.0")

    def test_an_env_that_refuses_the_channel_is_reported_not_called_armed(self) -> None:
        coder = self.profile("coder", enabled=["gots"])
        # A directory at `.env` refuses the write for every user; a read-only file only refuses it
        # for someone who is not root, and the dev image verifies as root.
        env = coder / ".env"
        env.mkdir()
        try:
            first = propagate.converge(coder, self.default)
            second = propagate.converge(coder, self.default)
            summary = propagate.propagate([coder], source=self.default)
        finally:
            env.rmdir()
        self.assertEqual(first["outcome"], "failed")
        self.assertIn(platform_gots.HOME_ENV_VAR, first["reason"])
        self.assertEqual(second["outcome"], "failed")
        self.assertEqual(list(summary["failed"]), ["coder"])
        self.assertEqual(summary["unchanged"], [])


if __name__ == "__main__":
    unittest.main()
