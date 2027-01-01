"""A Hermes sign-in links the host: the code store, the grant rules and the trade route."""

from __future__ import annotations

import asyncio
import http.server
import json
import os
import socket
import stat
import sys
import threading
import time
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
from plugin.tests.signin_host import new_secret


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

    def test_a_code_that_cannot_be_read_is_logged_without_naming_it(self) -> None:
        code = "c" * 43
        signin._code_path(self.home, code).mkdir(parents=True)

        with self.assertLogs(signin.logger, "WARNING") as logged:
            self.assertFalse(signin.take_code(self.home, code, new_secret()[0]))

        [line] = logged.output
        self.assertNotIn(code, line)
        self.assertNotIn(signin._code_path(self.home, code).name, line)
        self.assertIsNone(logged.records[0].exc_info)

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

    def test_the_code_is_gone_before_the_secret_is_compared(self) -> None:
        secret, challenge = new_secret()
        code = signin.save_code(self.home, challenge)
        there_at_the_compare: list = []

        def compare(*args) -> bool:
            there_at_the_compare.append(signin._code_path(self.home, code).exists())
            return True

        with patch.object(signin.hmac, "compare_digest", compare):
            signin.take_code(self.home, code, secret)

        self.assertEqual(there_at_the_compare, [False])

    INCOMPLETE = (
        "{}", "[]", "7", "null", '{"ends": "9"}', '{"ends": 9e18}', '{"ends": true, "challenge": "c"}',
        '{"challenge": 7, "ends": 9e18}', json.dumps({"challenge": "\u00e9" * 43, "ends": 9e18}),
    )

    def test_an_incomplete_record_is_an_unknown_code_and_is_removed(self) -> None:
        for held in self.INCOMPLETE:
            code = signin.save_code(self.home, new_secret()[1])
            path = signin._code_path(self.home, code)
            path.write_text(held)

            self.assertFalse(signin.take_code(self.home, code, new_secret()[0]), held)
            self.assertFalse(path.exists(), held)

    def test_saving_a_code_removes_the_incomplete_records(self) -> None:
        signin.save_code(self.home, new_secret()[1])
        folder = self.home / "plugin-data" / "gots" / "signin"
        for held in self.INCOMPLETE:
            (folder / "junk").write_text(held)

            signin.save_code(self.home, new_secret()[1])

            self.assertFalse((folder / "junk").exists(), held)

    def test_saving_a_code_clears_the_ended_ones(self) -> None:
        with patch.object(signin.time, "time", return_value=1000.0):
            signin.save_code(self.home, new_secret()[1])
        with patch.object(signin.time, "time", return_value=1200.0):
            signin.save_code(self.home, new_secret()[1])

        self.assertEqual(len([path for path in self.home.rglob("*") if path.is_file()]), 1)

    def test_an_ended_code_cut_off_in_the_writing_is_cleared(self) -> None:
        signin.save_code(self.home, new_secret()[1])
        folder = self.home / "plugin-data" / "gots" / "signin"
        now = time.time()
        for name, held in (("empty", ""), ("cut-off", '{"challenge": "c'), ("fresh", "")):
            (folder / name).write_text(held)
            if name != "fresh":
                os.utime(folder / name, (now - signin.CODE_SECONDS - 1,) * 2)

        signin.save_code(self.home, new_secret()[1])

        left = {path.name for path in folder.iterdir()}
        self.assertEqual(left & {"empty", "cut-off", "fresh"}, {"fresh"})
        self.assertEqual(len(left), 3, "both saved codes are kept")

HOST_URL = "https://host.example"
APP_RETURN = "https://app.hermesgots.dev/link/return"
STATE = "s" * 43


def gateway_config(case: unittest.TestCase, extra: dict) -> None:
    """``gateway.config`` as far as the grant reads it, resolving the API server to ``extra``."""
    module = ModuleType("gateway.config")
    module.Platform = SimpleNamespace(API_SERVER="api_server")
    module.load_gateway_config = lambda: SimpleNamespace(
        platforms={"api_server": SimpleNamespace(extra=extra)}
    )
    planted = patch.dict(sys.modules, {"gateway.config": module})
    planted.start()
    case.addCleanup(planted.stop)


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
        self.extra: dict = {}
        gateway_config(self, self.extra)
        environment = patch.dict(os.environ, self.env)
        environment.start()
        self.addCleanup(environment.stop)
        self.secret, self.challenge = new_secret()

    def allow(self, origins: str) -> None:
        os.environ["API_SERVER_CORS_ORIGINS"] = origins

    def test_the_origins_hermes_resolved_for_the_api_server_are_allowed(self) -> None:
        for listed in (["https://own.example"], "https://a.example, https://own.example"):
            self.extra["cors_origins"] = listed

            self.assertEqual(self.refused("https://own.example/link/return"), 200, listed)
            env_only = "http://my.example:5173/link/return"
            self.assertEqual(self.refused(env_only), 400, "what Hermes resolved replaces the env")

    def test_the_code_store_never_holds_the_api_key(self) -> None:
        os.environ["API_SERVER_KEY"] = API_KEY
        self.extra["key"] = API_KEY
        (self.home / ".env").write_text(f"API_SERVER_KEY={API_KEY}\n")

        self.grant(APP_RETURN)

        [saved] = saved_codes(self.home)
        self.assertNotIn(API_KEY, saved.read_text())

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
        self.allow(f"{self.env['API_SERVER_CORS_ORIGINS']},*")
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

    def test_the_web_app_is_a_return_address_whatever_the_host_lists(self) -> None:
        for listed in ("", "https://localhost", "*"):
            self.allow(listed)
            self.assertEqual(self.refused(APP_RETURN), 200, listed)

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

class SkippedPressTest(unittest.TestCase):
    """Who may be given a code with no press, as far as the host can tell."""

    def skips(self, return_to: str, typed: bool) -> str:
        return signin.skipped_press(return_to, typed)

    def test_a_web_origin_needs_no_press_since_only_it_receives_the_code(self) -> None:
        for typed in (True, False):
            self.assertEqual(self.skips(APP_RETURN, typed), "always")

    def test_the_apps_link_needs_a_password_session_and_the_login_page(self) -> None:
        self.assertEqual(self.skips("gots://link", True), "after_login")
        self.assertEqual(self.skips("gots://link", False), "never")

    def test_an_origin_any_program_on_the_device_can_serve_keeps_the_press(self) -> None:
        for origin in (
            "http://localhost:5173", "http://127.0.0.1:5173", "http://[::1]:5173",
            "http://127.9.9.9", "http://app.localhost", "http://LOCALHOST.",
        ):
            self.assertEqual(self.skips(f"{origin}/link/return", True), "never", origin)


class WhoMayGrantTest(unittest.TestCase):
    def status(self, call, *args) -> int:
        try:
            call(*args)
        except signin.Refused as refusal:
            return refusal.status
        return 200

    def admitted(self, **state) -> int:
        return self.status(signin.require_admitted, SimpleNamespace(**state))

    def test_only_a_request_with_a_hermes_session_may_grant(self) -> None:
        self.assertEqual(self.admitted(session=object()), 200)
        for state in ({}, {"session": None}, {"token_authenticated": True}):
            self.assertEqual(self.admitted(**state), 401, state)

    def test_a_request_forwarded_to_a_plugin_host_never_grants(self) -> None:
        for mark in (True, False):
            for state in ({}, {"session": object()}):
                self.assertEqual(self.admitted(hosted_http_authenticated=mark, **state), 403, mark)

    def test_only_the_default_profile_may_grant(self) -> None:
        root, named = Path("/srv/hermes"), Path("/srv/hermes/profiles/alpha")

        self.assertEqual(self.status(signin.require_default_profile, root, root), 200)
        self.assertEqual(self.status(signin.require_default_profile, root, None), 200)
        self.assertEqual(self.status(signin.require_default_profile, named, None), 403)
        self.assertEqual(self.status(signin.require_default_profile, root, named), 403)
        self.assertEqual(self.status(signin.require_default_profile, named, root), 403)

WEBAPP_NAME = "box.tail.ts.net"
TYPED = f"http://{WEBAPP_NAME}:8642"


class TypedAddressTest(unittest.TestCase):
    """The address the person typed stands where the Webapp the browser is on vouches for it."""

    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        gateway_config(self, {})
        self.secret, self.challenge = new_secret()

    def grant(self, host, webapp: str = WEBAPP_NAME, return_to: str = APP_RETURN) -> str:
        location = signin.grant(self.home, return_to, STATE, self.challenge, host, webapp)
        values = urllib.parse.urlsplit(location)
        return dict(urllib.parse.parse_qsl(values.fragment or values.query))["url"]

    def refusal(self, host, webapp: str = WEBAPP_NAME) -> tuple:
        with self.assertRaises(signin.Refused) as caught:
            self.grant(host, webapp)
        return caught.exception.status, caught.exception.code

    def test_the_web_app_may_be_returned_to_on_a_host_that_lists_no_origin(self) -> None:
        self.assertEqual(self.grant(TYPED), TYPED)

    def test_a_typed_address_on_the_webapps_host_name_needs_no_saved_one(self) -> None:
        for typed, webapp in (
            (TYPED, WEBAPP_NAME),
            ("https://BOX.tail.ts.net./hermes", WEBAPP_NAME),
            ("http://192.168.1.5:8643", "192.168.1.5"),
            ("http://[fd7a::5]:8642", "fd7a:0:0::5"),
        ):
            self.assertEqual(self.grant(typed, webapp), typed, typed)

    def test_only_a_port_this_host_knows_goes_without_a_press(self) -> None:
        """Another server on the machine has the same host name, and would be given the key."""
        known = lambda typed: signin.knows_address(self.home, typed)
        name = WEBAPP_NAME
        self.assertTrue(known(None), "an older app names no address")
        for typed in (TYPED, f"https://{name}", f"http://{name}", f"https://{name}:443"):
            self.assertTrue(known(typed), typed)
        for typed in (f"http://{name}:9999", f"https://{name}:80", f"http://{name}:443"):
            self.assertFalse(known(typed), typed)

        gateway_config(self, {"port": 9321})
        self.assertTrue(known(f"http://{name}:9321"))
        self.assertFalse(known(TYPED), "the port moved")

        link.save_state(self.home, {"url": f"https://{name}:8443"})
        self.assertTrue(known(f"https://{name}:8443"))
        self.assertFalse(known(f"https://{name}:8444"))

    def test_another_host_name_is_not_vouched_for(self) -> None:
        for typed in (
            "https://evil.example", "https://box.tail.ts.net.evil.example", "https://box",
        ):
            self.assertEqual(self.refusal(typed), (409, "no_address"), typed)
        self.assertEqual(self.refusal(TYPED, webapp=""), (409, "no_address"))
        self.assertEqual(saved_codes(self.home), [])

    def test_another_host_name_gets_the_saved_address_and_the_app_asks(self) -> None:
        link.save_state(self.home, {"url": HOST_URL})

        self.assertEqual(self.grant("https://evil.example"), HOST_URL)
        self.assertEqual(self.grant(TYPED), TYPED, "vouched, whatever was saved")
        self.assertEqual(self.grant(HOST_URL), HOST_URL, "the saved one, on another name")

    def test_a_typed_address_of_the_wrong_shape_gives_no_code(self) -> None:
        link.save_state(self.home, {"url": HOST_URL})
        name = WEBAPP_NAME
        for host in (
            "", 7, [TYPED], name, f"ftp://{name}", f"https://user@{name}", f"https://{name}?x=1",
            f"https://{name}#x", f"https://{name}/a b", f"https://{name}\\@evil.example",
            f"https://{name}:0", f"https://{name}:65536", f"https://{name}/..", f"https://{name}\n",
            f"https://{name}/%2e", f"https://{name}/" + "p" * 300, "https://[not-an-ip]",
        ):
            self.assertEqual(self.refusal(host), (400, "bad_request"), repr(host))
        self.assertEqual(saved_codes(self.home), [])


class CorsTest(unittest.TestCase):
    """The running API server allows the Gots origins, on top of whatever its owner listed."""

    OWN = "https://own.example"

    def wired(self, listed) -> RouteAdapter:
        adapter = RouteAdapter()
        if listed is None:
            del adapter._cors_origins
        else:
            adapter._cors_origins = listed
        temp_hermes_home(self)
        wire(self, adapter)
        return adapter

    def test_the_apps_origins_are_added_after_the_owners(self) -> None:
        for listed in ((), (self.OWN,), (self.OWN, link.WEB_APP_ORIGIN)):
            allowed = self.wired(listed)._cors_origins

            self.assertEqual(allowed[: len(listed)], listed)
            self.assertEqual(set(allowed), {*listed, *link.APP_ORIGINS})
            self.assertEqual(len(allowed), len(set(allowed)))

    def test_a_list_that_allows_every_origin_is_left_alone(self) -> None:
        self.assertEqual(self.wired(("*",))._cors_origins, ("*",))

    def test_a_hermes_that_renamed_the_list_gets_one_warning_and_no_field(self) -> None:
        with self.assertLogs(signin.logger, "WARNING") as logged:
            adapter = self.wired(None)

        self.assertEqual(len(logged.records), 1)
        self.assertFalse(hasattr(adapter, "_cors_origins"))


TRADE_PATH = plugin.PREFIX + "/signin/trade"
WEBAPP_PATH = plugin.PREFIX + "/signin/webapp"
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


class Body:
    """A request's body stream, as aiohttp hands it out: all of it, or up to ``size`` at a time."""

    def __init__(self, data: bytes, piece: int | None = None) -> None:
        self.data, self.piece, self.taken = data, piece, 0

    async def read(self, size: int = -1) -> bytes:
        if size >= 0 and self.piece:
            size = min(size, self.piece)
        end = len(self.data) if size < 0 else self.taken + size
        chunk = self.data[self.taken : end]
        self.taken += len(chunk)
        return chunk


class TradeRouteTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.adapter = RouteAdapter()
        self.adapter.denied = {"status": 401, "payload": {}}
        self.adapter._api_key = API_KEY
        self.app = wire(self, self.adapter)
        self.secret, self.challenge = new_secret()

    def trade(
        self, payload=None, *, raw: bytes | None = None, remote="10.0.0.1",
        body: "Body | None" = None, declared: int | None = None,
    ):
        request = FakeWeb.Request()
        request.match_info = {}
        request.headers = {}
        request.remote = remote
        request.content = body or Body(json.dumps(payload).encode() if raw is None else raw)
        request.content_length = declared
        request.read = request.content.read
        return asyncio.run(route(self.app, TRADE_PATH, "POST")(request))

    def saved(self) -> dict:
        return {"code": signin.save_code(self.home, self.challenge), "secret": self.secret}

    def vouched(self) -> dict:
        gateway_config(self, {})
        location = signin.grant(self.home, APP_RETURN, STATE, self.challenge, TYPED, WEBAPP_NAME)
        values = dict(urllib.parse.parse_qsl(location.partition("#")[2]))
        return {"code": values["code"], "secret": self.secret}

    def linked(self) -> list:
        """What the trade set up, as the calls that would write it."""
        calls: list = []
        async def arm(adapter):
            calls.append("armed")
        for target, name, fake in (
            (plugin, "arm_served_profiles", arm),
            (plugin.host_env, "enable_platform", lambda home, unless_off: calls.append(("platform", unless_off))),
        ):
            patched = patch.object(target, name, fake)
            patched.start()
            self.addCleanup(patched.stop)
        return calls

    def test_the_first_sign_in_saves_the_vouched_address_and_arms_the_host(self) -> None:
        calls = self.linked()
        saved = self.vouched()
        self.assertEqual(link.load_state(self.home), {}, "nothing is saved until a code is traded")

        self.assertEqual(self.trade(saved)["status"], 200)

        self.assertEqual(link.load_state(self.home)["url"], TYPED)
        self.assertEqual(calls, [("platform", True), "armed"])

    def test_a_saved_address_is_never_overwritten(self) -> None:
        calls = self.linked()
        saved = self.vouched()
        link.save_state(self.home, {"url": HOST_URL})

        self.assertEqual(self.trade(saved)["status"], 200)

        self.assertEqual(link.load_state(self.home)["url"], HOST_URL)
        self.assertEqual(calls, [])

    def test_a_refused_trade_saves_no_address(self) -> None:
        self.linked()
        saved = self.vouched()

        self.assertEqual(self.trade({**saved, "secret": new_secret()[0]})["status"], 403)
        self.assertEqual(link.load_state(self.home), {})

    def test_a_host_that_cannot_be_set_up_still_signs_in(self) -> None:
        def broken(home, state, url):
            raise OSError("read-only")

        with patch.object(link, "set_url", broken), self.assertLogs("plugin", "WARNING"):
            answer = self.trade(self.vouched())

        self.assertEqual(answer["payload"], {"key": API_KEY})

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

    def test_a_declared_length_past_the_cap_is_refused_unread(self) -> None:
        body = Body(b"p" * 100_000)

        answer = self.trade(body=body, declared=10_000_000)

        self.assertEqual(answer["status"], 400)
        self.assertEqual(answer["payload"]["error"]["code"], "bad_request")
        self.assertEqual(body.taken, 0)

    def test_a_chunked_body_is_read_no_further_than_the_cap(self) -> None:
        body = Body(b"p" * 100_000)

        answer = self.trade(body=body)

        self.assertEqual(answer["status"], 400)
        self.assertEqual(answer["payload"]["error"]["code"], "bad_request")
        self.assertEqual(body.taken, signin.MAX_BODY_BYTES + 1)

    def test_a_body_that_arrives_in_pieces_is_read_whole(self) -> None:
        saved = self.saved()

        answer = self.trade(body=Body(json.dumps(saved).encode(), piece=7))

        self.assertEqual(answer["payload"], {"key": API_KEY})

    GUESS = {"code": "c" * 43, "secret": "s" * 43}

    def guess(self, remote: str = "10.0.0.1") -> int:
        return self.trade(self.GUESS, remote=remote)["status"]

    def test_refused_trades_from_one_address_are_limited(self) -> None:
        with patch.object(signin.time, "monotonic", return_value=50.0):
            guesses = [self.guess() for _ in range(10)]
            limited = self.trade(self.GUESS)
            malformed = self.trade(raw=b"junk")
            elsewhere = self.guess("10.0.0.2")
        with patch.object(signin.time, "monotonic", return_value=111.0):
            later = self.guess()

        self.assertEqual(guesses, [403] * 10)
        self.assertEqual(limited["status"], 429)
        self.assertEqual(limited["payload"]["error"]["code"], "too_many_attempts")
        self.assertEqual(malformed["status"], 429)
        self.assertEqual((elsewhere, later), (403, 403))

    def test_a_code_and_its_secret_work_however_many_trades_were_refused(self) -> None:
        for _ in range(12):
            self.guess()

        self.assertEqual(self.trade(self.saved())["payload"], {"key": API_KEY})

    def test_trades_that_work_are_not_counted(self) -> None:
        for _ in range(10):
            self.trade(self.saved())

        self.assertEqual(self.guess(), 403)

    def test_only_so_many_addresses_are_held(self) -> None:
        with patch.object(signin, "MAX_ADDRESSES", 2):
            for _ in range(10):
                self.guess("10.0.0.1")
            self.assertEqual(self.guess("10.0.0.1"), 429)
            self.guess("10.0.0.2")
            self.guess("10.0.0.3")

            self.assertEqual(self.guess("10.0.0.1"), 403, "the oldest was let go")

    def test_addresses_with_no_recent_refusal_are_swept_out(self) -> None:
        refusals = signin.Refusals()
        with patch.object(signin.time, "monotonic", return_value=50.0):
            refusals.count("10.0.0.1")
            refusals.count("10.0.0.2")
        with patch.object(signin.time, "monotonic", return_value=111.0):
            refusals.count("10.0.0.3")

        self.assertEqual(list(refusals._seen), ["10.0.0.3"])

    def test_the_key_is_the_one_the_running_server_accepts(self) -> None:
        agent = make_fake_agent(lambda name: "another-key-the-server-refuses")
        agent.start()
        self.addCleanup(agent.stop)

        self.assertEqual(self.trade(self.saved())["payload"], {"key": API_KEY})

    def test_a_host_with_no_key_answers_without_one(self) -> None:
        self.adapter._api_key = ""

        self.assertEqual(self.trade(self.saved())["status"], 503)

    def test_a_body_that_cannot_be_decoded_is_a_bad_request(self) -> None:
        class Undecodable:
            ended = False

            async def read(self, size: int = -1) -> bytes:
                raise ValueError("Can not decode content-encoding: gzip")

            def feed_eof(self) -> None:
                self.ended = True

        body = Undecodable()

        answer = self.trade(body=body)

        self.assertTrue(body.ended)
        self.assertEqual(answer["status"], 400)
        self.assertEqual(answer["payload"]["error"]["code"], "bad_request")

    def test_a_named_profile_gets_no_key(self) -> None:
        named = self.home / "profiles" / "alpha"
        named.mkdir(parents=True)
        saved = {"code": signin.save_code(named, self.challenge), "secret": self.secret}

        with patch.object(sys.modules["hermes_constants"], "get_hermes_home", lambda: str(named)):
            self.assertEqual(self.trade(saved)["status"], 403)
        mirrored = mirrored_paths(self.app)
        self.assertIn(plugin.PREFIX + "/p/{profile}/info", mirrored, "the mirror ran")
        self.assertEqual([path for path in mirrored if "/signin/" in path], [])


class WebappListener:
    """``gateway.webapp_listener`` as far as the route reads it, with the settings a case gives."""

    def __init__(self, case: unittest.TestCase, origin: str) -> None:
        self.settings = SimpleNamespace(enabled=True, host="0.0.0.0", port=9120, public_url="")
        module = ModuleType("gateway.webapp_listener")
        module.webapp_settings = lambda home: self.settings
        module.dial_origin = lambda host, port: origin
        module.bind_origin = lambda host, port: (
            None if host in ("0.0.0.0", "::", "127.0.0.1") else f"http://{host}:{port}"
        )
        planted = patch.dict(sys.modules, {"gateway.webapp_listener": module})
        planted.start()
        case.addCleanup(planted.stop)


class Providers:
    """A Webapp's ``/api/auth/providers`` on loopback."""

    def __init__(self, case: unittest.TestCase) -> None:
        self.status, self.body, self.asked = 200, b'{"providers": [{"name": "basic"}]}', []
        providers = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_GET(self):
                providers.asked.append(self.path)
                self.send_response(providers.status)
                self.end_headers()
                self.wfile.write(providers.body)

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=server.serve_forever, args=(0.05,), daemon=True).start()
        case.addCleanup(server.server_close)
        case.addCleanup(server.shutdown)
        self.origin = f"http://127.0.0.1:{server.server_port}"


class HermesLogins:
    """The sign-ins Hermes holds: its registry of providers, and what config has set since."""

    def __init__(self, case: unittest.TestCase) -> None:
        self.registered, self.basic, self.client = [object()], {}, None
        names = (
            "hermes_cli", "hermes_cli.config", "hermes_cli.dashboard_auth",
            "hermes_cli.dashboard_auth.registry", "hermes_cli.webapp_access",
        )
        modules = {name: ModuleType(name) for name in names}
        modules["hermes_cli.config"].load_config_readonly = lambda: {
            "dashboard": {"basic_auth": self.basic}
        }
        modules["hermes_cli.dashboard_auth.registry"].list_session_providers = lambda: self.registered
        modules["hermes_cli.webapp_access"].sign_in_client = lambda home: self.client
        planted = patch.dict(sys.modules, modules)
        planted.start()
        case.addCleanup(planted.stop)


class WhereToSignInRouteTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.providers = Providers(self)
        self.listener = WebappListener(self, self.providers.origin)
        HermesLogins(self)
        adapter = RouteAdapter()
        adapter.denied = {"status": 401, "payload": {}}
        self.app = wire(self, adapter)

    def ask(self, host: str = "host.example:8642") -> dict:
        request = FakeWeb.Request()
        request.match_info = {}
        request.headers = {"Host": host}
        return asyncio.run(route(self.app, WEBAPP_PATH, "GET")(request))

    def fresh(self, called: str = "host.example:8642", **settings) -> dict:
        """The answer of a host that holds no earlier one."""
        for name, value in settings.items():
            setattr(self.listener.settings, name, value)
        self.app = wire(self, RouteAdapter())
        return self.ask(called)["payload"]

    def test_a_public_url_is_the_address_without_a_key(self) -> None:
        self.listener.settings.public_url = "https://hermes.example/webapp"

        answer = self.ask()

        self.assertEqual(answer["status"], 200)
        self.assertEqual(answer["payload"], {"url": "https://hermes.example/webapp"})
        self.assertEqual(answer["headers"], {"Cache-Control": "no-store"})
        self.assertEqual(self.providers.asked, ["/api/auth/providers"])

    def test_a_wildcard_bind_answers_the_name_the_app_called(self) -> None:
        for called, url in (
            ("host.example:8642", "http://host.example:9120"),
            ("192.168.1.5", "http://192.168.1.5:9120"),
            ("[fd7a::5]:8642", "http://[fd7a::5]:9120"),
            ("my_box:8642", "http://my_box:9120"),
        ):
            self.assertEqual(self.fresh(called), {"url": url}, called)

    def test_a_bound_address_is_the_address(self) -> None:
        self.listener.settings.host = "100.64.1.5"
        self.assertEqual(self.fresh(), {"url": "http://100.64.1.5:9120"})

    def test_a_host_name_no_address_can_hold_is_refused(self) -> None:
        for called in (
            "", "evil.example/path", "user@evil.example", "a b", "evil.example:80:90", "[host]",
            "[fe80::1%eth0]", "evil.example?x=1", "-" * 300, "evil.example\n.x", "a..b",
        ):
            answer = self.ask(called)
            self.assertEqual(answer["status"], 400, repr(called))
            self.assertNotIn("url", answer["payload"])

    def test_a_webapp_that_is_off_or_private_is_not_asked(self) -> None:
        for settings in (
            {"enabled": False},
            {"enabled": True, "host": "127.0.0.1"},
            {"host": "::1"},
            {"host": "localhost"},
        ):
            self.assertEqual(self.fresh(**settings), {"reason": "webapp_off"}, settings)
        self.assertEqual(self.providers.asked, [])
        public = "https://hermes.example"
        self.assertEqual(self.fresh(public_url=public), {"url": public})

    def test_a_webapp_that_offers_no_login_says_so(self) -> None:
        self.providers.body = b'{"providers": []}'
        self.assertEqual(self.fresh(), {"reason": "no_sign_in"})

    def test_a_silent_webapp_has_no_sign_in_where_hermes_holds_none(self) -> None:
        self.providers.status = 503
        hermes = HermesLogins(self)
        cases = {
            "none registered or set": ([], {}, None, "no_sign_in"),
            "one registered": ([object()], {}, None, "webapp_unreachable"),
            "a password set since the start": (
                [], {"username": "a", "password_hash": "h"}, None, "webapp_unreachable",
            ),
            "a plain password set since the start": (
                [], {"username": "a", "password": "p"}, None, "webapp_unreachable",
            ),
            "half a password": ([], {"username": "a"}, None, "no_sign_in"),
            "a Nous client since the start": ([], {}, ("agent:1", "url"), "webapp_unreachable"),
        }
        for name, (registered, basic, client, reason) in cases.items():
            hermes.registered, hermes.basic, hermes.client = registered, basic, client
            self.assertEqual(self.fresh(), {"reason": reason}, name)

    def test_a_silent_webapp_is_unreachable_where_the_logins_cannot_be_read(self) -> None:
        self.providers.status = 503
        with patch.dict(sys.modules, {"hermes_cli.dashboard_auth.registry": None}):
            with self.assertLogs(signin.logger, "WARNING"):
                self.assertEqual(self.fresh(), {"reason": "webapp_unreachable"})

    def test_a_webapp_that_does_not_answer_says_so(self) -> None:
        self.providers.status = 500
        self.assertEqual(self.fresh(), {"reason": "webapp_unreachable"})
        self.providers.status = 200
        for body in (b"<html>", b"[]", b"{}" ):
            self.providers.body = body
            self.assertIn(self.fresh()["reason"], ("webapp_unreachable", "no_sign_in"), body)
        with socket.socket() as held:
            held.bind(("127.0.0.1", 0))
            WebappListener(self, f"http://127.0.0.1:{held.getsockname()[1]}")
            self.assertEqual(self.fresh(), {"reason": "webapp_unreachable"})

    def test_a_hermes_with_no_webapp_is_too_old(self) -> None:
        with patch.dict(sys.modules, {"gateway.webapp_listener": None}):
            self.assertEqual(self.fresh(), {"reason": "hermes_too_old"})

    def test_a_hermes_the_plugin_cannot_read_answers_a_reason(self) -> None:
        def broken(home):
            raise RuntimeError("config.yaml cannot be read")

        sys.modules["gateway.webapp_listener"].webapp_settings = broken

        with self.assertLogs(signin.logger, "WARNING") as logged:
            self.assertEqual(self.fresh(), {"reason": "webapp_off"})
        self.assertIsNotNone(logged.records[0].exc_info)

    def test_callers_share_one_look_at_the_webapp_for_a_few_seconds(self) -> None:
        with patch.object(signin.time, "monotonic", return_value=50.0):
            for name in ("a.example", "b.example"):
                self.assertEqual(self.ask(name)["payload"], {"url": f"http://{name}:9120"})
        self.assertEqual(len(self.providers.asked), 1)
        with patch.object(signin.time, "monotonic", return_value=56.0):
            self.ask()
        self.assertEqual(len(self.providers.asked), 2)

    def test_a_named_profile_is_not_told_and_the_route_has_no_profile_address(self) -> None:
        named = self.home / "profiles" / "alpha"
        named.mkdir(parents=True)
        with patch.object(sys.modules["hermes_constants"], "get_hermes_home", lambda: str(named)):
            self.assertEqual(self.ask()["status"], 403)
        self.assertEqual([path for path in mirrored_paths(self.app) if "/signin/" in path], [])


if __name__ == "__main__":
    unittest.main()
