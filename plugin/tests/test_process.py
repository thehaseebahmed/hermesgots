"""One copy of Gots per process (ADR 0341).

Run: python3 -m unittest plugin.tests.test_process -v
"""

from __future__ import annotations

import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

import plugin
from plugin import process


def copy(name: str, version: str = "1.0.0") -> types.ModuleType:
    """A loaded copy of the plugin, as Hermes imports one per profile."""
    module = types.ModuleType(name)
    module.VERSION = version
    module._register = mock.Mock(name=f"{name}._register")
    sys.modules[name] = module
    return module


class PrimaryTest(unittest.TestCase):
    def setUp(self) -> None:
        self.slot = sys.modules.pop(process.SLOT, None)
        self.names: list = []
        self.addCleanup(self.restore)

    def restore(self) -> None:
        for name in self.names:
            sys.modules.pop(name, None)
        sys.modules.pop(process.SLOT, None)
        if self.slot is not None:
            sys.modules[process.SLOT] = self.slot

    def copy(self, name: str, version: str = "1.0.0") -> types.ModuleType:
        self.names.append(name)
        return copy(name, version)

    def test_the_first_copy_claims_the_process_and_later_copies_get_it(self) -> None:
        first = self.copy("hermes_plugins.gots_t")
        second = self.copy("hermes_plugins.gots_t__home_abc")
        self.assertIs(process.primary(first, "1.0.0"), first)
        self.assertIs(process.primary(second, "1.0.0"), first)
        self.assertIs(process.primary(first, "1.0.0"), first)

    def test_a_copy_of_another_version_runs_on_its_own(self) -> None:
        first = self.copy("hermes_plugins.gots_t")
        stale = self.copy("hermes_plugins.gots_t__home_abc", "0.9.0")
        process.primary(first, "1.0.0")
        with self.assertLogs(process.logger, "WARNING"):
            self.assertIs(process.primary(stale, "0.9.0"), stale)
        # And it never takes the claim from the copy of the other version.
        later = self.copy("hermes_plugins.gots_t__home_def")
        self.assertIs(process.primary(later, "1.0.0"), first)

    def test_an_older_copy_registering_first_does_not_stop_the_others_sharing(self) -> None:
        stale = self.copy("hermes_plugins.gots_t", "0.9.0")
        process.primary(stale, "0.9.0")
        first = self.copy("hermes_plugins.gots_t__home_abc")
        second = self.copy("hermes_plugins.gots_t__home_def")
        with self.assertLogs(process.logger, "WARNING"):
            self.assertIs(process.primary(first, "1.0.0"), first)
        self.assertIs(process.primary(second, "1.0.0"), first)

    def test_a_claim_whose_copy_was_evicted_goes_to_the_next(self) -> None:
        first = self.copy("hermes_plugins.gots_t")
        process.primary(first, "1.0.0")
        sys.modules.pop(first.__name__)
        reloaded = self.copy("hermes_plugins.gots_t")
        self.assertIs(process.primary(reloaded, "1.0.0"), reloaded)

    def test_register_hands_a_later_profile_to_the_first_copy(self) -> None:
        first = self.copy("hermes_plugins.gots_t", plugin.VERSION)
        process.primary(first, plugin.VERSION)
        ctx = object()
        with mock.patch.object(plugin, "_register") as own:
            plugin.register(ctx)
        first._register.assert_called_once_with(ctx)
        own.assert_not_called()


class KeptTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.home = Path(self.dir.name) / "home"
        self.other = self.home / "profiles" / "work"
        self.other.mkdir(parents=True)

    def offer(self, kept: process.Kept, home: Path, ctx: object) -> bool:
        with mock.patch.object(process, "_home", return_value=home):
            return kept.offer(ctx)

    def test_the_first_profiles_context_is_kept(self) -> None:
        kept = process.Kept()
        first, second = object(), object()
        self.assertTrue(self.offer(kept, self.home, first))
        self.assertFalse(self.offer(kept, self.other, second))
        self.assertIs(kept.ctx, first)

    def test_the_same_profile_registering_again_replaces_its_own(self) -> None:
        kept = process.Kept()
        first, again = object(), object()
        self.offer(kept, self.home, first)
        self.assertTrue(self.offer(kept, self.home, again))
        self.assertIs(kept.ctx, again)
