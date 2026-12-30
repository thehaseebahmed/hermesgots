"""The host credential a signed-in account gives a bot profile: routes, storage and clearing.

Run: python3 -m unittest plugin.tests.test_host_account -v
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import stat
import threading
import unittest
from unittest import mock

import plugin
from plugin import host_account, link, push
from plugin.store import db_path
from plugin.tests._helpers import FakeWeb, RouteAdapter, route, temp_hermes_home, wire

HOST_ID = "3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b"
ACCOUNT = plugin.PREFIX + "/account"
INFO = plugin.PREFIX + "/info"


class HostAccountTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.path = db_path(self.home)
        self.adapter = RouteAdapter()
        self.app = wire(self, self.adapter)

    def call(self, path: str, method: str, body: object = None) -> dict:
        request = FakeWeb.Request()
        request.match_info = {}
        request.headers = {}
        request.query = {}
        request.path = path
        request.json = mock.AsyncMock(return_value=body or {})
        request.text = mock.AsyncMock(return_value=json.dumps(body or {}))
        return asyncio.run(route(self.app, path, method)(request))

    def test_the_account_routes_store_read_and_delete_the_host_credential(self) -> None:
        before = self.call(ACCOUNT, "GET")
        self.assertEqual(before["status"], 200)
        self.assertFalse(before["payload"]["linked"])
        self.assertIsNone(before["payload"]["hostId"])

        written = self.call(
            ACCOUNT,
            "POST",
            {
                "site": "https://app.hermesgots.dev/",
                "hostId": HOST_ID,
                "token": "mh_abc123",
            },
        )
        self.assertEqual(written["status"], 200, written)
        self.assertEqual(
            written["payload"],
            {
                "object": "gots.account",
                "linked": True,
                "hostId": HOST_ID,
                "site": "https://app.hermesgots.dev",
            },
        )
        stored = host_account.load_state(self.home)
        self.assertEqual(stored["site"], "https://app.hermesgots.dev")
        self.assertEqual(stored["hostId"], HOST_ID)
        self.assertEqual(stored["token"], "mh_abc123")
        self.assertEqual(
            stored["botId"],
            hashlib.sha256(f"{HOST_ID}:default".encode("utf-8")).hexdigest()[:16],
        )
        mode = stat.S_IMODE(os.stat(host_account.state_path(self.home)).st_mode)
        self.assertEqual(mode, 0o600, "the credential is owner-only from the first byte")

        read = self.call(ACCOUNT, "GET")
        self.assertTrue(read["payload"]["linked"])
        self.assertEqual(read["payload"]["hostId"], HOST_ID)
        self.assertNotIn("token", read["payload"], "a read never hands the token back")
        self.assertTrue(push.registry_ready(self.path))

        removed = self.call(ACCOUNT, "DELETE")
        self.assertEqual(removed["status"], 200)
        self.assertEqual(removed["payload"], {"object": "gots.account", "linked": False})
        self.assertFalse(host_account.state_path(self.home).exists())
        self.assertFalse(push.registry_ready(self.path))

    def test_the_plugin_advertises_registry_push_only_while_it_holds_a_host_credential(self) -> None:
        def info() -> dict:
            request = FakeWeb.Request()
            request.match_info, request.headers, request.query = {}, {}, {}
            request.path = INFO
            return asyncio.run(route(self.app, INFO, "GET")(request))

        self.assertNotIn("registry_push", info()["payload"]["features"])
        host_account.write(self.home, "https://app.hermesgots.dev", HOST_ID, "mh_abc123")
        self.assertIn("registry_push", info()["payload"]["features"])
        self.assertTrue(push.registry_ready(self.path))

    def test_account_profile_rides_with_the_credential_and_device_enrollment(self) -> None:
        profile = {
            "name": "Ada Lovelace",
            "email": "ada@example.com",
            "pictureUrl": "https://avatars.githubusercontent.com/u/583231?v=4",
            "provider": "github",
            "accountId": "acc-1",
            "unexpected": "dropped",
        }
        written = self.call(
            ACCOUNT,
            "POST",
            {
                "site": "https://app.hermesgots.dev/",
                "hostId": HOST_ID,
                "token": "mh_abc123",
                "profile": profile,
            },
        )
        self.assertEqual(written["status"], 200, written)
        self.assertEqual(
            written["payload"]["profile"],
            {
                "name": "Ada Lovelace",
                "email": "ada@example.com",
                "pictureUrl": "https://avatars.githubusercontent.com/u/583231?v=4",
                "provider": "github",
                "accountId": "acc-1",
            },
        )
        self.assertEqual(host_account.load_state(self.home)["profile"], written["payload"]["profile"])
        self.assertEqual(self.call(ACCOUNT, "GET")["payload"]["profile"], written["payload"]["profile"])

        answer = {
            "token": "md_" + "a" * 48,
            "deviceId": "device-a",
            "accountId": "acc-1",
            "devices": 1,
        }
        with mock.patch.object(link, "call", return_value=answer) as call:
            enrolled = self.call(ACCOUNT + "/device", "POST", {"deviceId": "device-a"})
        self.assertEqual(enrolled["status"], 200, enrolled)
        self.assertEqual(
            enrolled["payload"],
            {
                "object": "gots.account",
                "linked": True,
                "site": "https://app.hermesgots.dev",
                "hostId": HOST_ID,
                "token": answer["token"],
                "deviceId": "device-a",
                "accountId": "acc-1",
                "profile": written["payload"]["profile"],
            },
        )
        self.assertNotIn("token", self.call(ACCOUNT, "GET")["payload"], "a read never hands the host token back")
        call.assert_called_once()
        args, kwargs = call.call_args
        self.assertEqual(args[:3], ("https://app.hermesgots.dev", "POST", "host-device"))
        self.assertEqual(kwargs["token"], "mh_abc123")
        self.assertEqual(
            kwargs["body"],
            {
                "deviceId": "device-a",
                "provider": "github",
                "pictureUrl": "https://avatars.githubusercontent.com/u/583231?v=4",
            },
        )

    def test_a_refused_device_enrollment_clears_the_stored_account(self) -> None:
        host_account.write(
            self.home,
            "https://app.hermesgots.dev",
            HOST_ID,
            "mh_abc123",
            {"name": "Ada Lovelace", "provider": "github"},
        )
        error = link.LinkError("This host isn't linked", 401)
        with mock.patch.object(link, "call", side_effect=error):
            refused = self.call(ACCOUNT + "/device", "POST", {"deviceId": "device-a"})
        self.assertEqual(refused["status"], 401)
        self.assertEqual(host_account.load_state(self.home), {})
        self.assertFalse(host_account.state_path(self.home).exists())

    def test_a_stale_enrollment_refusal_keeps_a_newer_stored_credential(self) -> None:
        async def scenario() -> None:
            host_account.write(
                self.home,
                "https://app.hermesgots.dev",
                HOST_ID,
                "mh_old",
                {"name": "Ada Lovelace"},
            )
            captured = threading.Event()
            release = threading.Event()

            def stale_refusal(*args, **kwargs):
                captured.set()
                release.wait(5)
                raise link.LinkError("This host isn't linked", 401)

            request = FakeWeb.Request()
            request.match_info = {}
            request.headers = {}
            request.query = {}
            request.path = ACCOUNT + "/device"
            request.json = mock.AsyncMock(return_value={"deviceId": "device-a"})
            request.text = mock.AsyncMock(return_value='{"deviceId": "device-a"}')
            with mock.patch.object(link, "call", stale_refusal):
                handler = route(self.app, ACCOUNT + "/device", "POST")
                task = asyncio.create_task(handler(request))
                while not captured.is_set():
                    await asyncio.sleep(0.01)
                host_account.write(
                    self.home,
                    "https://app.hermesgots.dev",
                    HOST_ID,
                    "mh_new",
                    {"name": "Ada Lovelace"},
                )
                release.set()
                answer = await task
            self.assertEqual(answer["status"], 401)
            self.assertEqual(host_account.load_state(self.home)["token"], "mh_new")

        asyncio.run(scenario())

    def test_a_refused_relay_clears_the_stored_host_credential(self) -> None:
        host_account.write(self.home, "https://app.hermesgots.dev", HOST_ID, "mh_abc123")
        state = host_account.load(self.path)
        with mock.patch.object(link, "call", side_effect=link.LinkError("Host isn't linked", 401)):
            self.assertIsNone(push._post_relay(self.path, state, "push", {}, "push"))
        self.assertEqual(host_account.load_state(self.home), {})
        self.assertFalse(host_account.state_path(self.home).exists())


if __name__ == "__main__":
    unittest.main()
