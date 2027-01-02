"""Host-scoped batch reads: one request answers several served profiles by slug.

A host on thirty profiles used to make thirty `runs/live` and thirty `/api/jobs` polls, which
exceeds the WebView's six connections. `GET /api/plugins/gots/host/runs/live` and
`GET /api/plugins/gots/host/jobs` answer the named served profiles in one read, keyed by profile
slug, with each profile's runs under its own ownership and its jobs from its own cron store
(ADR 0369). They are default-profile routes, refused on `/p/<profile>` paths and non-default stores.

Run: python3 -m unittest plugin.tests.test_host_batch -v
"""

from __future__ import annotations

import asyncio
import contextvars
import sys
import unittest
from pathlib import Path
from types import ModuleType
from typing import Any, Dict, List, Tuple
from unittest import mock

import plugin
from plugin import link
from plugin.store import db_path
from plugin.tests._helpers import FakeWeb, RouteAdapter, route, temp_hermes_home, wire

HOST_RUNS = plugin.PREFIX + "/host/runs/live"
HOST_JOBS = plugin.PREFIX + "/host/jobs"


class Query:
    """The little of ``request.query`` a batch handler reads: one parameter repeated, and one flag."""

    def __init__(self, given: List[Tuple[str, str]] = ()) -> None:
        self.given = list(given)

    def getall(self, name: str, default: Any = None) -> List[str]:
        found = [one for key, one in self.given if key == name]
        return found or ([] if default is None else default)

    def get(self, name: str, default: Any = None) -> Any:
        for key, one in self.given:
            if key == name:
                return one
        return default


class HostBatch(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.root = temp_hermes_home(self)
        (self.root / "profiles").mkdir(exist_ok=True)
        self.alpha = self.make_profile("alpha")
        self.beta = self.make_profile("beta")
        self.served(self.root, self.alpha, self.beta)

        self.api_profile: contextvars.ContextVar = contextvars.ContextVar(
            "gots-test-api-profile", default=None
        )
        self.home_override: contextvars.ContextVar = contextvars.ContextVar(
            "gots-test-home-override", default=None
        )
        self.secret = contextvars.ContextVar("gots-test-secret-scope", default=None)

        constants = ModuleType("hermes_constants")

        def hermes_home() -> str:
            return self.home_override.get() or str(self.root)

        setattr(constants, "get_hermes_home", hermes_home)
        setattr(constants, "set_hermes_home_override", lambda home: self.home_override.set(home))
        setattr(constants, "get_hermes_home_override", lambda: self.home_override.get())
        setattr(constants, "reset_hermes_home_override", lambda token: self.home_override.reset(token))
        self.constants = constants

        secrets = ModuleType("agent.secret_scope")
        setattr(
            secrets,
            "current_secret_scope",
            lambda: (self.secret.get() or {}).get("scope"),
        )
        setattr(
            secrets,
            "current_secret_scope_home",
            lambda: (self.secret.get() or {}).get("home"),
        )
        setattr(secrets, "build_profile_secret_scope", lambda home: {"home": str(home)})
        setattr(
            secrets,
            "set_secret_scope",
            lambda scope, profile_home=None: self.secret.set({"scope": scope, "home": profile_home}),
        )
        setattr(secrets, "reset_secret_scope", lambda token: self.secret.reset(token))
        agent = ModuleType("agent")
        setattr(agent, "secret_scope", secrets)

        gateway = ModuleType("gateway")
        setattr(gateway, "__path__", [])
        platforms = ModuleType("gateway.platforms")
        setattr(platforms, "__path__", [])

        gateway_api = ModuleType("gateway.platforms.api_server")
        setattr(gateway_api, "_api_request_profile", self.api_profile)
        setattr(platforms, "api_server", gateway_api)
        setattr(gateway, "platforms", platforms)

        entries = ModuleType("cron.jobs")
        self.cron_calls: List[Tuple[str, bool]] = []
        self.cron_rows = {
            str(self.root): [
                {
                    "id": "default-on",
                    "name": "Default morning",
                    "schedule": {"kind": "cron", "expr": "0 8 * * *", "display": "Every day"},
                    "prompt": "Run",
                    "deliver": "gots",
                    "skills": [],
                    "enabled": True,
                    "state": "scheduled",
                    "next_run_at": "2027-01-02T08:00:00Z",
                },
                {
                    "id": "default-off",
                    "name": "Default paused",
                    "schedule": {"kind": "interval", "minutes": 30},
                    "prompt": "Wait",
                    "deliver": "local",
                    "skills": [],
                    "enabled": False,
                    "state": "paused",
                    "next_run_at": None,
                },
            ],
            str(self.alpha): [
                {
                    "id": "alpha-hourly",
                    "name": "Alpha hourly",
                    "schedule": {"kind": "interval", "minutes": 60},
                    "prompt": "Check",
                    "deliver": "gots",
                    "skills": [],
                    "enabled": True,
                    "state": "scheduled",
                    "next_run_at": "2027-01-01T22:00:00Z",
                }
            ],
            str(self.beta): [],
        }

        def list_jobs(include_disabled: bool = False) -> List[Dict[str, Any]]:
            home = hermes_home()
            self.cron_calls.append((home, include_disabled))
            rows = [dict(row) for row in self.cron_rows.get(home, [])]
            if not include_disabled:
                rows = [row for row in rows if row.get("enabled", True)]
            return rows

        setattr(entries, "list_jobs", list_jobs)
        cron = ModuleType("cron")
        setattr(cron, "jobs", entries)
        setattr(cron, "__path__", [])

        planted = mock.patch.dict(
            sys.modules,
            {
                "hermes_constants": constants,
                "agent": agent,
                "agent.secret_scope": secrets,
                "gateway": gateway,
                "gateway.platforms": platforms,
                "gateway.platforms.api_server": gateway_api,
                "cron": cron,
                "cron.jobs": entries,
            },
        )
        planted.start()
        self.addCleanup(planted.stop)

        self.adapter = RouteAdapter()
        self.adapter._run_statuses = {
            "run-default": {"status": "running", "session_id": "sess-default"},
            "run-alpha": {
                "status": "waiting_for_approval",
                "session_id": "sess-alpha",
                "approval": {"command": "pytest"},
            },
            "run-beta": {"status": "running", "session_id": "sess-beta"},
            "run-stray": {"status": "running", "session_id": "sess-stray"},
        }
        self.adapter._run_owners = {
            "run-default": "default",
            "run-alpha": "alpha",
            "run-beta": "beta",
            "run-stray": "someone-else",
        }
        self.adapter._run_idempotency_scope = lambda _request: self.api_profile.get() or "default"
        self.app = wire(self, self.adapter)

    def make_profile(self, name: str) -> Path:
        home = self.root / "profiles" / name
        home.mkdir(parents=True, exist_ok=True)
        return home

    def served(self, *homes: Path) -> None:
        patcher = mock.patch.object(link, "served_homes", return_value=list(homes))
        patcher.start()
        self.addCleanup(patcher.stop)

    def request(self, *query: Tuple[str, str], match: Any = None) -> Any:
        request = FakeWeb.Request()
        request.query = Query(query)
        request.headers = {}
        request.match_info = dict(match or {})
        return request

    async def test_host_batch_answers_each_profile(self) -> None:
        runs_handler = route(self.app, HOST_RUNS, "GET")
        jobs_handler = route(self.app, HOST_JOBS, "GET")
        asked = (("profile", "default"), ("profile", "alpha"), ("profile", "ghost"))

        runs = await runs_handler(self.request(*asked))
        self.assertEqual(runs["status"], 200)
        self.assertEqual(runs["payload"]["object"], "gots.host_runs")
        profiles = runs["payload"]["profiles"]
        self.assertEqual(list(profiles), ["default", "alpha"], "an unserved name is skipped")

        default = profiles["default"]
        self.assertEqual(default["object"], "gots.runs")
        self.assertEqual(default["sessions"], {"sess-default": "running"})
        self.assertEqual(default["run_ids"], {"sess-default": "run-default"})
        self.assertEqual(default["waiting"], {})

        alpha = profiles["alpha"]
        self.assertEqual(alpha["object"], "gots.runs")
        self.assertEqual(alpha["sessions"], {"sess-alpha": "waiting_for_approval"})
        self.assertEqual(alpha["run_ids"], {"sess-alpha": "run-alpha"})
        self.assertEqual(
            alpha["waiting"], {"sess-alpha": {"kind": "approval", "command": "pytest"}}
        )
        for answer in profiles.values():
            self.assertNotIn("sess-stray", answer["sessions"], "an unowned run is never answered")

        jobs = await jobs_handler(self.request(*asked))
        self.assertEqual(jobs["status"], 200)
        self.assertEqual(jobs["payload"]["object"], "gots.host_jobs")
        answered = jobs["payload"]["profiles"]
        self.assertEqual(list(answered), ["default", "alpha"])
        self.assertEqual(
            [job["id"] for job in answered["default"]["jobs"]],
            ["default-on"],
            "a disabled job is left out unless asked for",
        )
        self.assertEqual(
            [job["id"] for job in answered["alpha"]["jobs"]],
            ["alpha-hourly"],
        )
        self.assertEqual(
            {home for home, _asked in self.cron_calls},
            {str(self.root), str(self.alpha)},
            "each profile's jobs are read from that profile's own home",
        )

        jobs_all = await jobs_handler(
            self.request(*asked, ("include_disabled", "true"))
        )
        self.assertEqual(jobs_all["status"], 200)
        self.assertEqual(
            [job["id"] for job in jobs_all["payload"]["profiles"]["default"]["jobs"]],
            ["default-on", "default-off"],
            "include_disabled reaches each profile's cron store",
        )
        self.assertIn((str(self.root), True), self.cron_calls)
        self.assertIn((str(self.alpha), True), self.cron_calls)

        info_handler = route(self.app, plugin.PREFIX + "/info", "GET")
        info = await info_handler(self.request())
        self.assertIn("host_batch", info["payload"]["features"])

    async def test_host_batch_refuses_a_named_profile(self) -> None:
        runs_handler = route(self.app, HOST_RUNS, "GET")
        jobs_handler = route(self.app, HOST_JOBS, "GET")
        self.assertFalse(getattr(runs_handler, "gots_mirror", True), "the host batch is not mirrored")
        self.assertFalse(getattr(jobs_handler, "gots_mirror", True), "the host batch is not mirrored")

        for handler in (runs_handler, jobs_handler):
            named = await handler(self.request(("profile", "alpha"), match={"profile": "alpha"}))
            self.assertEqual(named["status"], 403)
            self.assertIn("default profile", named["payload"]["error"]["message"])

        mirrored = [
            (path, refuse)
            for _method, path, refuse in self.app.router.added
            if "/p/{profile}/host/" in path
        ]
        self.assertTrue(mirrored, "a /p/<profile>/host path answers rather than 404s")
        for path, refuse in mirrored:
            answer = await refuse(self.request(match={"profile": "alpha", "rest": "jobs"}))
            self.assertEqual(answer["status"], 403, path)

        info_handler = route(self.app, plugin.PREFIX + "/info", "GET")
        with mock.patch.object(self.constants, "get_hermes_home", lambda: str(self.alpha)):
            refused_runs = await runs_handler(self.request(("profile", "default")))
            refused_jobs = await jobs_handler(self.request(("profile", "default")))
            self.assertEqual(refused_runs["status"], 403, "a non-default store serves no host batch")
            self.assertEqual(refused_jobs["status"], 403, "a non-default store serves no host batch")
            named_info = await info_handler(self.request())
            self.assertNotIn("host_batch", named_info["payload"]["features"])


if __name__ == "__main__":
    unittest.main()
