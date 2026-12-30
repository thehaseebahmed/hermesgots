"""The plugin's load, kept inside Hermes's own deadline: a register() or an import that overruns
it costs the bot its routes — the loader skips a plugin whose load overruns
``plugins.load_timeout_seconds`` (10 s by default in `hermes_cli/plugins_loader.py`) and sweeps
everything it registered, and the app's bot sits on Polling (2026-12-13: register() wrote a config
default at load, the write waited on the env bridge the gateway's config load was still building,
and the load never returned; the write moved to first use and the plugin loads in seconds again).

Three guards, one per way that failure comes back:

- an import budget: a clean process imports the plugin inside the budget;
- a load budget: a clean process imports the plugin and register()s it inside the budget — the
  production shape, and the bar is the loader's own deadline, so a pass here is a pass in
  production;
- a config-write canary: no config write opens during register(). The deadlock above was exactly
  that, and the canary records the attempt rather than raising past a guard's own except, so the
  verdict is the record, not the propagation.

Both budgets default to 10 s — the loader's default deadline — and take an env override
(``GOTS_IMPORT_BUDGET_SECONDS``, ``GOTS_LOAD_BUDGET_SECONDS``) for a machine genuinely slower
than that; a 2026 dev box imports in ~1.3 s and loads in ~1.5 s, and an 8-core container host
imports in ~4 s, so the margin is real, and the failures that matter — a deadlock, a blocking
call, an import that keeps growing — all break the budget.
"""

from __future__ import annotations

import importlib
import os
import subprocess
import sys
import threading
import types
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch

import plugin
from plugin.tests import _helpers

ROOT = Path(__file__).resolve().parents[2]

# Where a config write surfaces during register(): the settings routes' write scope, where this
# Hermes has one, and the save every config write lands in. A path that reaches either at load
# time is the class of failure these tests exist for, whichever module opens it.
WRITE_SCOPE = "hermes_cli.web_routers._common.config_write_scope"
SAVE_CONFIG = "hermes_cli.config.save_config"


def _budget(name: str, default: float) -> float:
    """The budget in seconds: the env override when it parses, else the default."""
    try:
        return float(os.environ.get(name) or default)
    except ValueError:
        return default


class _Forbid(Exception):
    """Raised at a forbidden write, for the writer's own guard to swallow; the record is the verdict."""


def _forbid(hits: list, name: str):
    def record(*args: object, **kwargs: object) -> None:
        hits.append(name)
        raise _Forbid(name)

    return record


class _NoOp:
    """A context manager that does nothing, for a patch whose target this Hermes doesn't carry."""

    def __enter__(self) -> None:
        return None

    def __exit__(self, *exc: object) -> bool:
        return False


def _write_scope_patch(hits: list):
    """The write scope's canary, or a no-op where this Hermes has no such module to open it.

    A Hermes without ``hermes_cli.web_routers._common`` cannot write through the scope either —
    the plugin's own import guard says so — so the save_config canary is the one it carries.
    """
    try:
        importlib.import_module("hermes_cli.web_routers._common")
    except Exception:
        return _NoOp()
    return patch(WRITE_SCOPE, _forbid(hits, WRITE_SCOPE), create=True)


class ImportBudgetTest(TestCase):
    def test_a_fresh_import_comes_back_within_the_budget(self) -> None:
        """A clean process imports the plugin inside the budget; one that cannot, cannot load."""
        budget = _budget("GOTS_IMPORT_BUDGET_SECONDS", 10.0)
        code = "import time; t = time.perf_counter(); import plugin; print(time.perf_counter() - t)"
        try:
            run = subprocess.run(
                [sys.executable, "-c", code],
                cwd=ROOT,
                capture_output=True,
                text=True,
                timeout=budget,
            )
        except subprocess.TimeoutExpired:
            self.fail(f"importing the plugin did not finish in {budget:.0f}s")
        self.assertEqual(run.returncode, 0, run.stderr[-400:])
        seconds = float(run.stdout.strip().splitlines()[-1])
        self.assertLess(
            seconds, budget, f"the plugin imports in {seconds:.1f}s; the budget is {budget:.0f}s"
        )


class _CanaryContext(_helpers.Context):
    """The suite's Context plus the one registrar the browser half asks for: without it
    ``browser_gots.register`` answers False and the write never had a chance to happen."""

    def __init__(self) -> None:
        super().__init__()
        self.providers: list = []

    def register_browser_provider(self, provider: object) -> None:
        self.providers.append(provider)


def _agent_modules() -> dict:
    """A Hermes whose ``agent.browser_provider`` is a bare base, as the browser tests plant theirs."""
    agent = types.ModuleType("agent")
    base = types.ModuleType("agent.browser_provider")
    setattr(base, "BrowserProvider", type("BrowserProvider", (), {}))
    return {"agent": agent, "agent.browser_provider": base}


class LoadBudgetTest(TestCase):
    def test_a_fresh_load_comes_back_within_the_budget(self) -> None:
        """Import and register together — production's shape — inside the loader's own deadline.

        Nothing is patched away: the whole load the gateway performs is the thing measured, so a
        config read or a download thread it starts counts against the same wall clock.
        """
        budget = _budget("GOTS_LOAD_BUDGET_SECONDS", 10.0)
        code = (
            "import time; t = time.perf_counter(); import plugin; "
            "from plugin.tests import _helpers; plugin.register(_helpers.Context()); "
            "print(time.perf_counter() - t)"
        )
        try:
            run = subprocess.run(
                [sys.executable, "-c", code],
                cwd=ROOT,
                capture_output=True,
                text=True,
                timeout=budget,
            )
        except subprocess.TimeoutExpired:
            self.fail(f"loading the plugin did not finish in {budget:.0f}s")
        self.assertEqual(run.returncode, 0, run.stderr[-400:])
        seconds = float(run.stdout.strip().splitlines()[-1])
        self.assertLess(
            seconds, budget, f"the plugin loads in {seconds:.1f}s; the budget is {budget:.0f}s"
        )

    def test_register_writes_no_config(self) -> None:
        """No config write opens during register(): one at load waits on the config load itself.

        The deadlock of 2026-12-13 was register() writing the browser default through the settings
        routes' write scope. The canary records the attempt instead of raising past the writer's
        own guard, so the assertion is the empty record. The Chromium offer is patched away here
        (a download is environment I/O, not the write class under test); the load-budget test
        above runs it unpatched.
        """
        budget = _budget("GOTS_LOAD_BUDGET_SECONDS", 10.0)
        hits: list[str] = []
        finished = threading.Event()

        def register() -> None:
            plugin.browser_gots._named.clear()
            try:
                with _write_scope_patch(hits), patch(
                    SAVE_CONFIG, _forbid(hits, SAVE_CONFIG), create=True
                ), patch.dict(sys.modules, _agent_modules()), patch.object(
                    plugin.browser_gots,
                    "_start_install",
                    lambda: None,
                ), patch.object(
                    # ensure_setting stops before the write on a host with no Chromium; a stubbed
                    # one keeps the canary able to see the write on every machine.
                    plugin.browser_gots.browsers,
                    "chromium_executable",
                    lambda: "/usr/bin/chromium",
                ):
                    plugin.register(_CanaryContext())
            finally:
                finished.set()

        # Daemon, so a reintroduced hang fails the test rather than stalling the suite.
        threading.Thread(target=register, daemon=True, name="gots-load-canary").start()
        self.assertTrue(finished.wait(budget), f"register() did not come back in {budget:.0f}s")
        self.assertEqual(hits, [], "register() opened a config write: " + ", ".join(hits))
