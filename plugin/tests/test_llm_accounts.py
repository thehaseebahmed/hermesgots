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
START_ANSWER: Dict[str, Any] = {
    "session_id": "sid-1",
    "flow": "device_code",
    "user_code": "ABCD-1234",
    "verification_url": "https://portal.nousresearch.com/device?code=ABCD-1234",
    "expires_in": 600,
    "poll_interval": 5,
}
POLL_ANSWER: Dict[str, Any] = {
    "session_id": "sid-1",
    "status": "pending",
    "reason": None,
    "error_message": None,
    "account_email": None,
    "retryable": None,
    "retry_after": None,
    "expires_at": 1900000000.0,
}


class Refused(Exception):
    """FastAPI's HTTPException as the host raises it: a status and a sentence."""

    def __init__(self, status_code: int, detail: str) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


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
    start_error: Optional[Exception] = None,
    poll_error: Optional[Exception] = None,
    poll_answer: Optional[Dict[str, Any]] = None,
    clears: bool = True,
) -> Any:
    """Plant the host's dashboard OAuth modules, with the rows and states a case hands in.

    Returns a ``patch.dict`` for ``sys.modules`` carrying the planted ``oauth`` module and its
    ``calls`` log on the patch itself. The session registry is a real dict with a lock, so the
    cancel and poll cases act on the same shape the host's workers write.
    """
    listed = catalog() if rows is None else rows
    by_id = statuses() if state is None else state
    hint_of = {"nous": None, "openai-codex": CODEX_HINT} if hints is None else hints
    calls: Dict[str, List[Any]] = {"start": [], "poll": [], "cleared": [], "invalidated": []}

    oauth = ModuleType("hermes_cli.web_routers.oauth")
    oauth._build_oauth_catalog = lambda: listed
    oauth._resolve_provider_status = lambda provider_id, status_fn=None: dict(
        by_id.get(provider_id, {"logged_in": False})
    )
    oauth._oauth_provider_disconnect_hint = lambda provider, status: hint_of.get(provider.get("id"))
    oauth._oauth_sessions = {}
    oauth._oauth_sessions_lock = threading.Lock()

    async def _start(provider_id: str, profile: Optional[str] = None) -> Dict[str, Any]:
        calls["start"].append((provider_id, profile))
        if start_error is not None:
            raise start_error
        return dict(START_ANSWER)

    async def _poll(
        provider_id: str,
        session_id: str,
        profile: Optional[str] = None,
        wait: float = 0,
    ) -> Dict[str, Any]:
        calls["poll"].append((provider_id, session_id, profile, wait))
        if poll_error is not None:
            raise poll_error
        return dict(POLL_ANSWER if poll_answer is None else poll_answer)

    oauth._start_device_code_flow = _start
    oauth.poll_oauth_session = _poll

    routers = ModuleType("hermes_cli.web_routers")
    routers.oauth = oauth
    auth = ModuleType("hermes_cli.auth")

    def _clear(provider_id: str) -> bool:
        calls["cleared"].append(provider_id)
        if not clears:
            return False
        by_id[provider_id] = {"logged_in": False, "account_tier": None, "free_tier": False}
        return True

    auth.clear_provider_auth = _clear
    auth.invalidate_nous_auth_status_cache = lambda: calls["invalidated"].append("nous")
    hermes = ModuleType("hermes_cli")
    hermes.web_routers = routers
    hermes.auth = auth
    patch = mock.patch.dict(
        sys.modules,
        {
            "hermes_cli": hermes,
            "hermes_cli.web_routers": routers,
            "hermes_cli.web_routers.oauth": oauth,
            "hermes_cli.auth": auth,
        },
    )
    patch.oauth = oauth
    patch.calls = calls
    return patch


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


class StartTest(unittest.TestCase):
    """A sign-in started, polled and cancelled through the host's own session machinery."""

    def test_start_answers_the_host_code_and_link(self) -> None:
        planted = host_oauth()
        with planted:
            session = asyncio.run(llm_accounts.start("nous"))
        self.assertEqual(
            session,
            {
                "session_id": "sid-1",
                "user_code": "ABCD-1234",
                "verification_url": "https://portal.nousresearch.com/device?code=ABCD-1234",
                "expires_in": 600,
                "poll_interval": 5,
            },
        )
        self.assertEqual(planted.calls["start"], [("nous", None)])

    def test_start_refuses_an_unknown_provider(self) -> None:
        planted = host_oauth()
        with planted:
            with self.assertRaises(ValueError) as refused:
                asyncio.run(llm_accounts.start("mystery"))
        self.assertIn("mystery", str(refused.exception))
        self.assertEqual(planted.calls["start"], [], "the host starter stays unasked")

    def test_start_refuses_a_provider_on_another_flow(self) -> None:
        with host_oauth():
            with self.assertRaises(ValueError) as refused:
                asyncio.run(llm_accounts.start("anthropic"))
        self.assertIn("doesn't sign in with a code", str(refused.exception))

    def test_start_answers_the_host_refusal_sentence(self) -> None:
        planted = host_oauth(start_error=Refused(400, "device auth is off on this Portal"))
        with planted:
            with self.assertRaises(ValueError) as refused:
                asyncio.run(llm_accounts.start("nous"))
        self.assertEqual(str(refused.exception), "device auth is off on this Portal")

    def test_poll_answers_the_host_session_status(self) -> None:
        answer = {**POLL_ANSWER, "status": "approved", "account_email": "a@example.com"}
        planted = host_oauth(poll_answer=answer)
        with planted:
            session = asyncio.run(llm_accounts.poll("nous", "sid-1", 25))
        self.assertEqual(session["status"], "approved")
        self.assertEqual(session["account_email"], "a@example.com")
        self.assertNotIn("handoff", session, "the session carries the display fields alone")
        self.assertEqual(planted.calls["poll"], [("nous", "sid-1", None, 25.0)])

    def test_poll_answers_the_host_refusal_sentence(self) -> None:
        planted = host_oauth(poll_error=Refused(404, "Session not found or expired"))
        with planted:
            with self.assertRaises(ValueError) as refused:
                asyncio.run(llm_accounts.poll("nous", "sid-9"))
        self.assertEqual(str(refused.exception), "Session not found or expired")

    def test_cancel_marks_the_session_cancelled(self) -> None:
        planted = host_oauth()
        with planted:
            held = {"status": "pending"}
            planted.oauth._oauth_sessions["sid-1"] = held
            self.assertTrue(llm_accounts.cancel("sid-1"))
            self.assertTrue(held["cancelled"])
            self.assertNotIn("sid-1", planted.oauth._oauth_sessions)
            self.assertFalse(llm_accounts.cancel("sid-1"), "a stale Cancel is not a refusal")

    def test_cancel_refuses_no_session_named(self) -> None:
        with host_oauth():
            with self.assertRaises(ValueError):
                llm_accounts.cancel("")


class DisconnectTest(unittest.TestCase):
    """Signing out one provider account through the host's own disconnect rules."""

    def test_a_hint_refuses_the_disconnect(self) -> None:
        hint = "Signed in through the default profile; disconnect it there."
        planted = host_oauth(hints={"nous": hint, "openai-codex": None})
        with planted:
            with self.assertRaises(ValueError) as refused:
                llm_accounts.disconnect("nous")
        self.assertEqual(str(refused.exception), hint)
        self.assertEqual(planted.calls["cleared"], [], "no writer is asked for a hinted login")

    def test_disconnect_clears_the_provider_and_answers_the_list(self) -> None:
        planted = host_oauth()
        with planted:
            block = llm_accounts.disconnect("nous")
        self.assertEqual(planted.calls["cleared"], ["nous"])
        self.assertEqual(planted.calls["invalidated"], ["nous"])
        nous = next(row for row in block["accounts"] if row["id"] == "nous")
        self.assertFalse(nous["status"]["logged_in"])
        self.assertEqual([row["id"] for row in block["accounts"]], ["nous", "openai-codex"])

    def test_disconnect_refuses_no_stored_credentials(self) -> None:
        planted = host_oauth(clears=False)
        with planted:
            with self.assertRaises(ValueError) as refused:
                llm_accounts.disconnect("nous")
        self.assertIn("No stored credentials were removed for Nous Portal", str(refused.exception))

    def test_disconnect_refuses_an_unknown_provider(self) -> None:
        planted = host_oauth()
        with planted:
            with self.assertRaises(ValueError) as refused:
                llm_accounts.disconnect("mystery")
        self.assertIn("mystery", str(refused.exception))
        self.assertEqual(planted.calls["cleared"], [])

    def test_disconnect_refuses_a_provider_on_another_flow(self) -> None:
        with host_oauth():
            with self.assertRaises(ValueError) as refused:
                llm_accounts.disconnect("anthropic")
        self.assertIn("doesn't sign in with a code", str(refused.exception))

    def test_disconnect_answers_501_without_host_support(self) -> None:
        with mock.patch.dict(
            sys.modules, {"hermes_cli": None, "hermes_cli.web_routers.oauth": None}
        ):
            with self.assertRaises(ImportError):
                llm_accounts.disconnect("nous")


class RouteTest(unittest.TestCase):
    def setUp(self) -> None:
        temp_hermes_home(self)
        # Where Hermes is installed, its real api_server module runs aiohttp's middleware
        # decorators against this suite's aiohttp stand-in when the routes mirror for profiles;
        # CI installs no Hermes, so the import fails cleanly there. Plant that same absence here,
        # so the case behaves the same whether the host running the suite has Hermes or not.
        host_gateway = mock.patch.dict(
            sys.modules,
            {
                "gateway": None,
                "gateway.platforms": None,
                "gateway.platforms.api_server": None,
            },
        )
        host_gateway.start()
        self.addCleanup(host_gateway.stop)
        self.app = wire(self, RouteAdapter())

    def call(
        self,
        path: str,
        body: Optional[Dict[str, Any]] = None,
        query: Optional[Dict[str, str]] = None,
        method: Optional[str] = None,
        params: Optional[Dict[str, str]] = None,
    ) -> Dict[str, Any]:
        request = FakeWeb.Request()
        request.match_info, request.headers = dict(params or {}), {}
        request.query = dict(query or {})

        async def read() -> Optional[Dict[str, Any]]:
            return body

        request.json = read
        method = method or ("POST" if body is not None else None)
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

    def test_the_start_route_answers_a_session(self) -> None:
        planted = host_oauth()
        with planted:
            started = self.call(
                "/llm-providers/accounts/{target}/start", method="POST", params={"target": "nous"}
            )
        self.assertEqual(started["status"], 200)
        self.assertEqual(started["payload"]["object"], "gots.llm_accounts.session")
        self.assertEqual(started["payload"]["session"]["user_code"], "ABCD-1234")
        self.assertEqual(
            started["payload"]["session"]["verification_url"],
            "https://portal.nousresearch.com/device?code=ABCD-1234",
        )
        self.assertEqual(planted.calls["start"], [("nous", None)])

    def test_the_start_route_refuses_an_unknown_provider(self) -> None:
        with host_oauth():
            refused = self.call(
                "/llm-providers/accounts/{target}/start",
                method="POST",
                params={"target": "mystery"},
            )
        self.assertEqual(refused["status"], 400)
        self.assertIn("mystery", refused["payload"]["error"]["message"])

    def test_the_poll_route_answers_the_session_status(self) -> None:
        answer = {**POLL_ANSWER, "status": "approved", "account_email": "a@example.com"}
        planted = host_oauth(poll_answer=answer)
        with planted:
            polled = self.call(
                "/llm-providers/accounts/{target}/poll/{session}",
                method="GET",
                params={"target": "nous", "session": "sid-1"},
                query={"wait": "25"},
            )
        self.assertEqual(polled["status"], 200)
        self.assertEqual(polled["payload"]["object"], "gots.llm_accounts.session")
        self.assertEqual(polled["payload"]["session"]["status"], "approved")
        self.assertEqual(polled["payload"]["session"]["account_email"], "a@example.com")
        self.assertEqual(planted.calls["poll"], [("nous", "sid-1", None, 25.0)])

    def test_the_cancel_route_answers_ok(self) -> None:
        planted = host_oauth()
        with planted:
            planted.oauth._oauth_sessions["sid-1"] = {"status": "pending"}
            cancelled = self.call(
                "/llm-providers/accounts/sessions/{session}",
                method="DELETE",
                params={"session": "sid-1"},
            )
        self.assertEqual(cancelled["status"], 200)
        self.assertTrue(cancelled["payload"]["ok"])
        self.assertNotIn("sid-1", planted.oauth._oauth_sessions)

    def test_the_disconnect_route_answers_the_fresh_list(self) -> None:
        planted = host_oauth()
        with planted:
            cleared = self.call(
                "/llm-providers/accounts/{target}",
                method="DELETE",
                params={"target": "nous"},
            )
        self.assertEqual(cleared["status"], 200)
        self.assertEqual(cleared["payload"]["object"], "gots.llm_accounts")
        nous = next(row for row in cleared["payload"]["accounts"] if row["id"] == "nous")
        self.assertFalse(nous["status"]["logged_in"])
        self.assertEqual(planted.calls["cleared"], ["nous"])

    def test_the_disconnect_route_answers_a_hint_as_400(self) -> None:
        hint = "Signed in through the default profile; disconnect it there."
        with host_oauth(hints={"nous": hint, "openai-codex": None}):
            refused = self.call(
                "/llm-providers/accounts/{target}",
                method="DELETE",
                params={"target": "nous"},
            )
        self.assertEqual(refused["status"], 400)
        self.assertEqual(refused["payload"]["error"]["message"], hint)
