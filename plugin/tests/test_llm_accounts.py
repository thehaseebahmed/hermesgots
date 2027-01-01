"""Tests for a bot's provider accounts (``plugin/llm_accounts.py``).

The page is the host's own dashboard OAuth catalog filtered to the device-code providers, each
row carrying the host's login state word, its tier and its disconnect hint, and nothing else of
the login. These assert that the list is the catalog's device-code rows, that a non-device-code
provider is no row, that a hint rides the row, and that a host without the catalog advertises no
feature and answers 501.

Run: python3 -m unittest plugin.tests.test_llm_accounts -v
"""

from __future__ import annotations

import asyncio
import sys
import threading
import unittest
from types import ModuleType
from typing import Any, Dict, List, Optional
from unittest import mock

import plugin
from plugin import llm_accounts
from plugin.tests._helpers import FakeWeb, RouteAdapter, route, temp_hermes_home, wire

CODEX_HINT = "Signed in through the default profile; disconnect it there."


def catalog() -> List[Dict[str, Any]]:
    """The host's OAuth catalog as ``_build_oauth_catalog`` answers it: two device-code rows and
    two providers on other flows."""
    return [
        {"id": "nous", "name": "Nous Portal", "flow": "device_code", "status_fn": None},
        {"id": "openai-codex", "name": "ChatGPT or Codex Subscription", "flow": "device_code"},
        {"id": "anthropic", "name": "Anthropic Account", "flow": "external"},
        {"id": "qwen-oauth", "name": "Qwen", "flow": "external"},
    ]


def statuses() -> Dict[str, Dict[str, Any]]:
    return {
        "nous": {
            "logged_in": True,
            "account_tier": "pro",
            "free_tier": False,
            "token_preview": "…abc123",
        },
        "openai-codex": {"logged_in": False, "account_tier": None, "free_tier": False},
    }


def host_oauth(
    *,
    rows: Optional[List[Dict[str, Any]]] = None,
    state: Optional[Dict[str, Dict[str, Any]]] = None,
    hints: Optional[Dict[str, Optional[str]]] = None,
) -> Any:
    """Plant the host's dashboard OAuth modules, with the rows and states a case hands in.

    Returns a ``patch.dict`` for ``sys.modules``. The session registry is a real dict with a lock,
    so the cancel and poll cases act on the same shape the host's workers write.
    """
    listed = catalog() if rows is None else rows
    by_id = statuses() if state is None else state
    hint_of = {"nous": None, "openai-codex": CODEX_HINT} if hints is None else hints

    oauth = ModuleType("hermes_cli.web_routers.oauth")
    oauth._build_oauth_catalog = lambda: listed
    oauth._resolve_provider_status = lambda provider_id, status_fn=None: dict(
        by_id.get(provider_id, {"logged_in": False})
    )
    oauth._oauth_provider_disconnect_hint = lambda provider, status: hint_of.get(provider.get("id"))
    oauth._oauth_sessions = {}
    oauth._oauth_sessions_lock = threading.Lock()

    routers = ModuleType("hermes_cli.web_routers")
    routers.oauth = oauth
    auth = ModuleType("hermes_cli.auth")
    auth.clear_provider_auth = lambda provider_id: True
    auth.invalidate_nous_auth_status_cache = lambda: None
    hermes = ModuleType("hermes_cli")
    hermes.web_routers = routers
    hermes.auth = auth
    return mock.patch.dict(
        sys.modules,
        {
            "hermes_cli": hermes,
            "hermes_cli.web_routers": routers,
            "hermes_cli.web_routers.oauth": oauth,
            "hermes_cli.auth": auth,
        },
    )


class ReadTest(unittest.TestCase):
    """The read: the host's device-code account providers, each with its login state."""

    def test_the_read_lists_device_code_providers_with_their_status(self) -> None:
        with host_oauth():
            block = llm_accounts.read()
        self.assertEqual([row["id"] for row in block["accounts"]], ["nous", "openai-codex"])
        nous = block["accounts"][0]
        self.assertEqual(nous["name"], "Nous Portal")
        self.assertEqual(
            nous["status"], {"logged_in": True, "account_tier": "pro", "free_tier": False}
        )
        self.assertEqual(
            block["accounts"][1]["status"],
            {"logged_in": False, "account_tier": None, "free_tier": False},
        )

    def test_a_non_device_code_provider_is_no_row(self) -> None:
        with host_oauth():
            ids = [row["id"] for row in llm_accounts.read()["accounts"]]
        self.assertNotIn("anthropic", ids)
        self.assertNotIn("qwen-oauth", ids)

    def test_a_disconnect_hint_rides_the_row(self) -> None:
        with host_oauth():
            rows = {row["id"]: row for row in llm_accounts.read()["accounts"]}
        self.assertEqual(rows["openai-codex"]["hint"], CODEX_HINT)
        self.assertIsNone(rows["nous"]["hint"])

    def test_a_token_never_leaves_the_host(self) -> None:
        with host_oauth():
            block = llm_accounts.read()
        self.assertNotIn("token_preview", str(block), "no preview and no token rides the row")

    def test_the_feature_is_off_without_the_host_catalog(self) -> None:
        with mock.patch.dict(
            sys.modules, {"hermes_cli": None, "hermes_cli.web_routers.oauth": None}
        ):
            self.assertIsNotNone(llm_accounts.available())
            self.assertEqual([], plugin._advertised(llm_accounts.FEATURES))
            with self.assertRaises(ImportError):
                llm_accounts.read()


class RouteTest(unittest.TestCase):
    def setUp(self) -> None:
        temp_hermes_home(self)
        self.app = wire(self, RouteAdapter())

    def call(
        self,
        path: str,
        body: Optional[Dict[str, Any]] = None,
        query: Optional[Dict[str, str]] = None,
    ) -> Dict[str, Any]:
        request = FakeWeb.Request()
        request.match_info, request.headers = {}, {}
        request.query = dict(query or {})

        async def read() -> Optional[Dict[str, Any]]:
            return body

        request.json = read
        method = "POST" if body is not None else None
        return asyncio.run(route(self.app, plugin.PREFIX + path, method)(request))

    def test_the_accounts_route_answers_the_block(self) -> None:
        with host_oauth():
            read = self.call("/llm-providers/accounts")
            advertised = self.call("/info")["payload"]["features"]
        self.assertEqual(read["status"], 200)
        self.assertEqual(read["payload"]["object"], "gots.llm_accounts")
        self.assertEqual(
            [row["id"] for row in read["payload"]["accounts"]], ["nous", "openai-codex"]
        )
        self.assertIn("llm_accounts", advertised)
