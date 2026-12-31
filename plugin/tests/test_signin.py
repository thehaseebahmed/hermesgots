"""A Hermes sign-in links the host: the code store, the grant rules and the trade route."""

from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import os
import secrets
import stat
import sys
import unittest
import urllib.parse
from contextvars import ContextVar
from pathlib import Path
from types import ModuleType, SimpleNamespace
from unittest.mock import patch

import plugin
from plugin import link, signin
from plugin.tests._helpers import (
    FakeWeb,
    RouteAdapter,
    make_fake_agent,
    route,
    temp_hermes_home,
    wire,
)


def new_secret() -> tuple[str, str]:
    """A secret and its challenge, made the way the app makes them."""
    secret = secrets.token_urlsafe(32)
    digest = hashlib.sha256(secret.encode("ascii")).digest()
    return secret, base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")


class CodeStoreTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)

    def test_a_saved_code_is_taken_once_with_its_secret(self) -> None:
        secret, challenge = new_secret()
        code = signin.save_code(self.home, challenge)

        self.assertRegex(code, r"^[A-Za-z0-9_-]{43}$")
        self.assertTrue(signin.take_code(self.home, code, secret))
        self.assertFalse(signin.take_code(self.home, code, secret), "a code works once")

    def test_a_wrong_secret_spends_the_code(self) -> None:
        secret, challenge = new_secret()
        code = signin.save_code(self.home, challenge)

        self.assertFalse(signin.take_code(self.home, code, new_secret()[0]))
        self.assertFalse(signin.take_code(self.home, code, secret))

    def test_a_code_ends_after_two_minutes(self) -> None:
        secret, challenge = new_secret()
        with patch.object(signin.time, "time", return_value=1000.0):
            late = signin.save_code(self.home, challenge)
            in_time = signin.save_code(self.home, challenge)
        with patch.object(signin.time, "time", return_value=1119.0):
            self.assertTrue(signin.take_code(self.home, in_time, secret))
        with patch.object(signin.time, "time", return_value=1121.0):
            self.assertFalse(signin.take_code(self.home, late, secret))

    def test_the_store_is_owner_only_and_holds_hashes_alone(self) -> None:
        secret, challenge = new_secret()
        old = os.umask(0)
        self.addCleanup(os.umask, old)
        code = signin.save_code(self.home, challenge)

        files = [path for path in self.home.rglob("*") if path.is_file()]
        self.assertEqual(len(files), 1)
        self.assertEqual(stat.S_IMODE(files[0].stat().st_mode), 0o600)
        self.assertEqual(stat.S_IMODE(files[0].parent.stat().st_mode), 0o700)
        held = files[0].name + files[0].read_text()
        self.assertNotIn(code, held)
        self.assertNotIn(secret, held)

    def test_saving_a_code_clears_the_ended_ones(self) -> None:
        with patch.object(signin.time, "time", return_value=1000.0):
            signin.save_code(self.home, new_secret()[1])
        with patch.object(signin.time, "time", return_value=1200.0):
            signin.save_code(self.home, new_secret()[1])

        self.assertEqual(len([path for path in self.home.rglob("*") if path.is_file()]), 1)

HOST_URL = "https://host.example"
APP_RETURN = "https://app.hermesgots.dev/link/return"
STATE = "s" * 43


def saved_codes(home) -> list:
    return [path for path in (home / "plugin-data" / "gots" / "signin").glob("*")]


class GrantTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        link.save_state(self.home, {"url": HOST_URL})
        self.env = {
            "API_SERVER_CORS_ORIGINS": ",".join(
                (*link.APP_ORIGINS, "http://my.example:5173", "null")
            )
        }
        agent = make_fake_agent(lambda name: self.env.get(name, ""))
        agent.start()
        self.addCleanup(agent.stop)
        self.secret, self.challenge = new_secret()

    def grant(self, return_to: str) -> str:
        return signin.grant(self.home, return_to, STATE, self.challenge)

    def test_a_web_return_carries_the_code_in_the_fragment(self) -> None:
        for return_to in (APP_RETURN, "http://my.example:5173/link/return"):
            location = urllib.parse.urlsplit(self.grant(return_to))

            self.assertEqual(f"{location.scheme}://{location.netloc}{location.path}", return_to)
            self.assertEqual(location.query, "")
            values = dict(urllib.parse.parse_qsl(location.fragment))
            self.assertEqual(set(values), {"code", "state", "url"})
            self.assertEqual((values["state"], values["url"]), (STATE, HOST_URL))
            self.assertTrue(signin.take_code(self.home, values["code"], self.secret))

    def test_a_native_return_carries_the_code_in_the_query(self) -> None:
        location = self.grant("gots://link")

        self.assertTrue(location.startswith("gots://link?"), location)
        values = dict(urllib.parse.parse_qsl(location.partition("?")[2]))
        self.assertEqual((values["state"], values["url"]), (STATE, HOST_URL))
        self.assertTrue(signin.take_code(self.home, values["code"], self.secret))

    def refused(self, return_to: str) -> int:
        try:
            self.grant(return_to)
        except signin.Refused as refusal:
            return refusal.status
        return 200

    def test_the_host_refuses_a_return_address_it_does_not_allow(self) -> None:
        self.env["API_SERVER_CORS_ORIGINS"] += ",*"
        refused = [
            "https://evil.example/link/return",
            *(f"{origin}/link/return" for origin in link.SHELL_ORIGINS),
            "*/link/return",
            "null/link/return",
            "https://app.hermesgots.dev",
            "https://app.hermesgots.dev/link/return?next=1",
            "https://app.hermesgots.dev/elsewhere",
            "https://app.hermesgots.dev.evil.example/link/return",
            "gots://link?key=1",
            "gots://other",
            "",
        ]
        for return_to in refused:
            self.assertEqual(self.refused(return_to), 400, return_to)
        self.assertEqual(saved_codes(self.home), [])

    def test_the_web_app_is_refused_where_the_host_does_not_allow_it(self) -> None:
        self.env["API_SERVER_CORS_ORIGINS"] = "https://localhost"
        self.assertEqual(self.refused(APP_RETURN), 400)
        self.env["API_SERVER_CORS_ORIGINS"] = "*"
        self.assertEqual(self.refused(APP_RETURN), 200)

    def test_a_host_with_no_saved_address_gives_no_code(self) -> None:
        link.save_state(self.home, {})

        self.assertEqual(self.refused(APP_RETURN), 409)
        self.assertEqual(saved_codes(self.home), [])

    def test_a_return_address_that_is_no_string_gives_no_code(self) -> None:
        for return_to in (None, 7, [APP_RETURN], {APP_RETURN: 1}):
            self.assertEqual(self.refused(return_to), 400, repr(return_to))

    def test_a_state_or_challenge_of_the_wrong_shape_gives_no_code(self) -> None:
        good = {"state": STATE, "challenge": self.challenge}
        bad = {
            "state": [None, 7, "", "short", "s" * 129, "s" * 20 + "&"],
            "challenge": [None, "", "c" * 42, "c" * 44, "c" * 42 + "=", "c" * 42 + "\n"],
        }
        for name, values in bad.items():
            for value in values:
                with self.assertRaises(signin.Refused, msg=f"{name}={value!r}") as caught:
                    signin.grant(self.home, APP_RETURN, **{**good, name: value})
                self.assertEqual(caught.exception.status, 400)
        self.assertEqual(saved_codes(self.home), [])

class WhoMayGrantTest(unittest.TestCase):
    def status(self, call, *args) -> int:
        try:
            call(*args)
        except signin.Refused as refusal:
            return refusal.status
        return 200

    def admitted(self, isolation: str = "in_process", **state) -> int:
        return self.status(signin.require_admitted, SimpleNamespace(**state), isolation)

    def test_only_a_request_hermes_admitted_may_grant(self) -> None:
        self.assertEqual(self.admitted(session=object()), 200)
        self.assertEqual(self.admitted("host", hosted_http_authenticated=True), 200)
        for state in ({}, {"session": None}, {"hosted_http_authenticated": False},
                      {"hosted_http_authenticated": "yes"}, {"token_authenticated": True}):
            self.assertEqual(self.admitted("host", **state), 401, state)

    def test_a_forwarded_admission_counts_only_where_plugins_run_in_a_host(self) -> None:
        # Hermes also forwards a named profile's Webapp to the default profile's plugin host, with
        # the profile it selected taken off the request.
        self.assertEqual(self.admitted("in_process", hosted_http_authenticated=True), 401)
        self.assertEqual(self.admitted("", hosted_http_authenticated=True), 401)

    def test_only_the_default_profile_may_grant(self) -> None:
        root, named = Path("/srv/hermes"), Path("/srv/hermes/profiles/alpha")

        self.assertEqual(self.status(signin.require_default_profile, root, root), 200)
        self.assertEqual(self.status(signin.require_default_profile, root, None), 200)
        self.assertEqual(self.status(signin.require_default_profile, named, None), 403)
        self.assertEqual(self.status(signin.require_default_profile, root, named), 403)
        self.assertEqual(self.status(signin.require_default_profile, named, root), 403)

TRADE_PATH = plugin.PREFIX + "/signin/trade"
API_KEY = "k" * 64


def mirrored_paths(app) -> list:
    """What Hermes would serve under ``/p/<profile>``: the plugin's mirror, over the wired routes."""
    routes = [
        SimpleNamespace(method=method, resource=SimpleNamespace(canonical=path), handler=handler)
        for method, path, handler in app.router.added
    ]
    mirrored: list = []
    router = SimpleNamespace(
        routes=lambda: routes, add_route=lambda method, path, handler: mirrored.append(path)
    )
    api_server = ModuleType("gateway.platforms.api_server")
    api_server._api_request_profile = ContextVar("api_request_profile", default=None)
    with patch.dict(sys.modules, {"gateway.platforms.api_server": api_server}):
        plugin.mirror_for_profiles(SimpleNamespace(router=router), FakeWeb())
    return mirrored


class TradeRouteTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.env = {"API_SERVER_KEY": API_KEY}
        agent = make_fake_agent(lambda name: self.env.get(name, ""))
        agent.start()
        self.addCleanup(agent.stop)
        adapter = RouteAdapter()
        adapter.denied = {"status": 401, "payload": {}}
        self.app = wire(self, adapter)
        self.secret, self.challenge = new_secret()

    def trade(self, payload=None, *, raw: bytes | None = None, remote="10.0.0.1"):
        request = FakeWeb.Request()
        request.match_info = {}
        request.headers = {}
        request.remote = remote
        request.body = json.dumps(payload).encode() if raw is None else raw
        return asyncio.run(route(self.app, TRADE_PATH, "POST")(request))

    def saved(self) -> dict:
        return {"code": signin.save_code(self.home, self.challenge), "secret": self.secret}

    def test_a_code_and_its_secret_trade_for_the_key_without_a_key(self) -> None:
        answer = self.trade(self.saved())

        self.assertEqual(answer["status"], 200)
        self.assertEqual(answer["payload"], {"key": API_KEY})
        self.assertEqual(answer["headers"], {"Cache-Control": "no-store"})

    def test_a_used_unknown_or_wrongly_guessed_code_gets_one_refusal(self) -> None:
        used = self.saved()
        self.trade(used)
        guessed = self.saved()
        answers = [
            self.trade(used),
            self.trade({"code": "c" * 43, "secret": self.secret}),
            self.trade({**guessed, "secret": new_secret()[0]}),
            self.trade(guessed),
        ]

        for answer in answers:
            self.assertEqual(answer["status"], 403)
            self.assertEqual(answer["payload"]["error"]["code"], "code_refused")
            self.assertNotIn(API_KEY, json.dumps(answer))

    def test_a_body_of_the_wrong_shape_is_refused_and_spends_nothing(self) -> None:
        saved = self.saved()
        for raw in (
            b"", b"not json", b"[]", b"\xff", b"[" * 1024, json.dumps({**saved, "secret": 7}).encode(),
            json.dumps({**saved, "code": "../" + "c" * 40}).encode(),
            json.dumps({**saved, "secret": "\u00e9" * 43}).encode(),
            json.dumps({**saved, "padding": "p" * 2000}).encode(),
        ):
            self.assertEqual(self.trade(raw=raw)["status"], 400, raw[:40])
        self.assertEqual(self.trade(saved)["status"], 200)

    def test_attempts_from_one_address_are_limited(self) -> None:
        saved = self.saved()
        with patch.object(signin.time, "monotonic", return_value=50.0):
            guesses = [
                self.trade({"code": "c" * 43, "secret": "s" * 43})["status"] for _ in range(10)
            ]
            limited = self.trade(saved)
            elsewhere = self.trade({"code": "c" * 43, "secret": "s" * 43}, remote="10.0.0.2")
        with patch.object(signin.time, "monotonic", return_value=111.0):
            later = self.trade(self.saved())

        self.assertEqual(guesses, [403] * 10)
        self.assertEqual(limited["status"], 429)
        self.assertEqual(elsewhere["status"], 403)
        self.assertEqual(later["status"], 200)

    def test_a_host_with_no_key_answers_without_one(self) -> None:
        self.env["API_SERVER_KEY"] = ""

        self.assertEqual(self.trade(self.saved())["status"], 503)

    def test_a_named_profile_gets_no_key(self) -> None:
        named = self.home / "profiles" / "alpha"
        named.mkdir(parents=True)
        saved = {"code": signin.save_code(named, self.challenge), "secret": self.secret}

        with patch.object(sys.modules["hermes_constants"], "get_hermes_home", lambda: str(named)):
            self.assertEqual(self.trade(saved)["status"], 403)
        mirrored = mirrored_paths(self.app)
        self.assertIn(plugin.PREFIX + "/p/{profile}/info", mirrored, "the mirror ran")
        self.assertEqual([path for path in mirrored if "/signin/" in path], [])


if __name__ == "__main__":
    unittest.main()
