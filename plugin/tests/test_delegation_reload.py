"""Liveness after a plugin reload splits the host's observer from its HTTP routes.

A reload evicts this plugin's ``plugin.delegation`` module and loads a second copy whose hooks
attach the typed subagent observer. The HTTP routes stay bound to the first copy, which reads the
observer state shared across module copies, so ``/runs/live`` and a session's agent list see the
new copy's children rather than draw a working Code session and its sub-agents as Idle.

Run: python3 -m unittest plugin.tests.test_delegation_reload -v
"""

from __future__ import annotations

import importlib.util
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from plugin import delegation
from plugin.tests.test_delegation_observer import Home, ObserverContext

DELEGATION_SOURCE = Path(delegation.__file__)


class ReloadTest(Home):
    """The route copy answers a reloaded host's child from the shared observer state."""

    def test_a_reloaded_copy_reports_the_child_the_new_copy_observed(self) -> None:
        self.session("s")
        self.session("c1", "s", delegate_from="s")

        spec = importlib.util.spec_from_file_location("plugin.delegation_reloaded", DELEGATION_SOURCE)
        self.assertIsNotNone(spec)
        reloaded = importlib.util.module_from_spec(spec)
        sys.modules[reloaded.__name__] = reloaded
        self.addCleanup(sys.modules.pop, reloaded.__name__, None)
        spec.loader.exec_module(reloaded)

        context = ObserverContext()
        self.assertTrue(reloaded.register_observer(context), "the new copy did not attach the observer")
        homes = mock.patch.object(
            reloaded, "current_home_key", return_value=delegation.home_key(self.home)
        )
        homes.start()
        self.addCleanup(homes.stop)

        context.observers[0](
            SimpleNamespace(
                phase="start",
                parent_session_id="s",
                parent_turn_id="t",
                child_session_id="c1",
                child_role="leaf",
                status=None,
                duration_ms=None,
            )
        )
        evicted = mock.patch.dict(sys.modules, {delegation.__name__: reloaded})
        evicted.start()
        self.addCleanup(evicted.stop)

        self.assertEqual(delegation.live_sessions(self.home), {"s": 1})
        found = delegation.children(self.home, "s", set())
        self.assertEqual([(child["id"], child["status"]) for child in found], [("c1", "running")])


if __name__ == "__main__":
    unittest.main()
