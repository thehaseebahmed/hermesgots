from __future__ import annotations

import asyncio
import json
import socket
import sqlite3
import threading
import time
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock
from typing import Any, Optional

import plugin
from plugin import sync
from plugin.store import SCHEMA_VERSION, connect, db_path
from plugin.tests._helpers import FakeWeb, RouteAdapter, route, temp_hermes_home, wire

GROUP_PATH = plugin.PREFIX + "/sync/group"
JOIN_PATH = plugin.PREFIX + "/sync/group/join"
MEMBERS_PATH = plugin.PREFIX + "/sync/members"
DOCS_PATH = plugin.PREFIX + "/sync/docs/{name}"


def closed_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


class SyncGroupTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.path = db_path(self.home)
        self.adapter = RouteAdapter()
        self.app = wire(self, self.adapter)

    def call(
        self,
        method: str,
        path: str,
        *,
        payload: Any = None,
        raw: Optional[bytes] = None,
        profile: Optional[str] = None,
    ) -> Any:
        body = raw if raw is not None else (
            b"" if payload is None else json.dumps(payload).encode("utf-8")
        )
        handler = route(self.app, path, method)
        request = FakeWeb.Request()
        request.query = {}
        request.headers = {}
        request.match_info = {}
        if profile is not None:
            request.match_info["profile"] = profile
        request.body = body
        request.content_length = len(body)
        answer = asyncio.run(handler(request))
        if not isinstance(answer, dict):
            return {"status": answer.status, "payload": answer.body}
        return answer

    def get_group(self, **kwargs: Any) -> Any:
        return self.call("GET", GROUP_PATH, **kwargs)

    def post_group(self, **kwargs: Any) -> Any:
        return self.call("POST", GROUP_PATH, **kwargs)

    def join(self, payload: Any, **kwargs: Any) -> Any:
        return self.call("POST", JOIN_PATH, payload=payload, **kwargs)

    def post_member(self, payload: Any, **kwargs: Any) -> Any:
        return self.call("POST", MEMBERS_PATH, payload=payload, **kwargs)

    def delete_member(self, payload: Any, **kwargs: Any) -> Any:
        return self.call("DELETE", MEMBERS_PATH, payload=payload, **kwargs)

    def test_group_is_minted_once_and_get_never_writes(self) -> None:
        fresh = self.get_group()
        self.assertEqual(fresh["status"], 200)
        self.assertEqual(fresh["payload"], {"hostId": None, "group": None})
        self.assertFalse(self.path.exists(), "GET /sync/group never writes")

        minted = self.post_group()
        self.assertEqual(minted["status"], 200)
        host_id = minted["payload"]["hostId"]
        group = minted["payload"]["group"]
        self.assertIsInstance(host_id, str)
        self.assertTrue(host_id)
        self.assertIsInstance(group, str)
        self.assertTrue(group)
        self.assertEqual(self.get_group()["payload"], {"hostId": host_id, "group": group})

        again = self.post_group()
        self.assertEqual(again["status"], 200)
        self.assertEqual(again["payload"], {"hostId": host_id, "group": group})

    def test_member_host_refuses_to_become_a_sync_server(self) -> None:
        server = "http://sync.example:8642"
        with mock.patch.object(sync, "call_members", return_value=[], create=True):
            joined = self.join(
                {"group": "group-a", "syncServer": server, "address": "https://member.example"}
            )
        self.assertEqual(joined["status"], 200)

        refused = self.post_group()
        self.assertEqual(refused["status"], 409)
        self.assertEqual(refused["payload"]["error"]["code"], sync.CODE_ANOTHER_GROUP)
        self.assertEqual(refused["payload"]["syncServer"], server)
        self.assertEqual(
            self.get_group()["payload"],
            {"hostId": joined["payload"]["hostId"], "group": "group-a"},
        )

    def test_join_stores_the_member_record_and_calls_the_sync_server(self) -> None:
        server = "http://sync.example:8642"
        address = "https://member.example:8642"
        members = [
            {
                "hostId": "host-from-server",
                "name": "Member",
                "address": address,
            }
        ]
        with mock.patch.object(sync, "call_members", return_value=members, create=True) as called:
            joined = self.join(
                {"group": "group-a", "syncServer": server, "address": address}
            )
        self.assertEqual(joined["status"], 200)
        host_id = joined["payload"]["hostId"]
        self.assertTrue(host_id)
        self.assertEqual(joined["payload"]["group"], "group-a")
        self.assertEqual(joined["payload"]["peers"], members)

        call = called.call_args
        args = call.args
        self.assertEqual(args[0], server)
        payload = args[1]
        self.assertEqual(payload["group"], "group-a")
        self.assertEqual(payload["hostId"], host_id)
        self.assertEqual(payload["address"], address)
        self.assertIsInstance(payload["name"], str)
        self.assertTrue(payload["name"])

        self.assertEqual(
            self.get_group()["payload"], {"hostId": host_id, "group": "group-a"}
        )

        with mock.patch.object(sync, "call_members", return_value=[], create=True):
            again = self.join(
                {"group": "group-a", "syncServer": server, "address": address}
            )
        self.assertEqual(again["status"], 200)
        self.assertEqual(again["payload"]["hostId"], host_id)
        self.assertEqual(self.get_group()["payload"]["group"], "group-a")

    def test_join_refuses_another_group_id(self) -> None:
        server = "http://sync.example:8642"
        with mock.patch.object(sync, "call_members", return_value=[], create=True):
            self.join(
                {"group": "group-a", "syncServer": server, "address": "https://member.example"}
            )
        with mock.patch.object(sync, "call_members", return_value=[], create=True) as called:
            refused = self.join(
                {
                    "group": "group-b",
                    "syncServer": "http://other.example:8642",
                    "address": "https://member.example",
                }
            )
        self.assertEqual(refused["status"], 409)
        self.assertEqual(refused["payload"]["error"]["code"], sync.CODE_ANOTHER_GROUP)
        self.assertEqual(refused["payload"]["syncServer"], server)
        self.assertFalse(called.called)
        self.assertEqual(self.get_group()["payload"]["group"], "group-a")

    def test_join_succeeds_when_the_sync_server_is_unreachable(self) -> None:
        server = f"http://127.0.0.1:{closed_port()}"
        joined = self.join(
            {"group": "group-a", "syncServer": server, "address": "https://member.example"}
        )
        self.assertEqual(joined["status"], 200)
        self.assertEqual(joined["payload"]["peers"], [])
        self.assertEqual(joined["payload"]["group"], "group-a")
        self.assertTrue(joined["payload"]["hostId"])
        self.assertEqual(self.get_group()["payload"]["group"], "group-a")

    def test_join_succeeds_when_the_sync_server_is_slow(self) -> None:
        listener = socket.socket()
        listener.bind(("127.0.0.1", 0))
        listener.listen(1)
        port = listener.getsockname()[1]
        release = threading.Event()

        def stall() -> None:
            try:
                connection, _ = listener.accept()
            except OSError:
                return
            try:
                release.wait(2)
            finally:
                connection.close()

        thread = threading.Thread(target=stall, daemon=True)
        thread.start()
        try:
            with mock.patch.object(sync, "MEMBERS_TIMEOUT_S", 0.05, create=True):
                started = time.monotonic()
                joined = self.join(
                    {
                        "group": "group-a",
                        "syncServer": f"http://127.0.0.1:{port}",
                        "address": "https://member.example",
                    }
                )
                elapsed = time.monotonic() - started
        finally:
            release.set()
            listener.close()
            thread.join(1)
        self.assertEqual(joined["status"], 200)
        self.assertEqual(joined["payload"]["peers"], [])
        self.assertLess(elapsed, 1.0, "a slow sync server does not hold the join")

    def test_members_route_records_member_and_answers_the_member_list(self) -> None:
        self.assertEqual(self.post_group()["status"], 200)
        group = self.get_group()["payload"]["group"]
        self.adapter.denied = {"status": 401, "payload": {"error": {"message": "Unauthorized"}}}

        first = {
            "group": group,
            "hostId": "host-1",
            "name": "One",
            "address": "https://one.example",
        }
        recorded = self.post_member(first)
        self.assertEqual(recorded["status"], 200)
        self.assertEqual(recorded["payload"], {"members": [{
            "hostId": "host-1", "name": "One", "address": "https://one.example"
        }]})

        second = {
            "group": group,
            "hostId": "host-2",
            "name": "Two",
            "address": "https://two.example",
        }
        both = self.post_member(second)
        self.assertEqual(both["status"], 200)
        self.assertEqual(
            both["payload"]["members"],
            [
                {"hostId": "host-1", "name": "One", "address": "https://one.example"},
                {"hostId": "host-2", "name": "Two", "address": "https://two.example"},
            ],
        )

        updated = self.post_member({**first, "name": "Renamed"})
        self.assertEqual(updated["status"], 200)
        self.assertEqual(updated["payload"]["members"][0]["name"], "Renamed")
        self.assertEqual(len(updated["payload"]["members"]), 2)

    def test_members_route_refuses_a_wrong_group_and_never_returns_documents(self) -> None:
        self.assertEqual(self.post_group()["status"], 200)
        group = self.get_group()["payload"]["group"]
        sync.write(self.path, "bots", {"bot-1": {"name": "Secret"}})

        refused = self.post_member(
            {
                "group": "not-this-group",
                "hostId": "host-1",
                "name": "One",
                "address": "https://one.example",
            }
        )
        self.assertEqual(refused["status"], 404)
        self.assertEqual(refused["payload"]["error"]["code"], sync.CODE_UNKNOWN_GROUP)

        accepted = self.post_member(
            {
                "group": group,
                "hostId": "host-1",
                "name": "One",
                "address": "https://one.example",
            }
        )
        self.assertEqual(accepted["status"], 200)
        self.assertEqual(set(accepted["payload"]), {"members"})
        self.assertNotIn("Secret", json.dumps(accepted["payload"]))
        self.assertEqual(sync.read(self.path, "bots")["data"], {"bot-1": {"name": "Secret"}})

    def test_members_route_refuses_a_host_that_is_not_the_sync_server(self) -> None:
        refused = self.post_member(
            {
                "group": "group-a",
                "hostId": "host-1",
                "name": "One",
                "address": "https://one.example",
            }
        )
        self.assertEqual(refused["status"], 404)

        with mock.patch.object(
            sync, "call_members", return_value=[{"hostId": "x", "name": "X", "address": "https://x.example"}],
            create=True,
        ):
            self.join(
                {"group": "group-a", "syncServer": "http://sync.example", "address": "https://member.example"}
            )
        refused_again = self.post_member(
            {
                "group": "group-a",
                "hostId": "host-1",
                "name": "One",
                "address": "https://one.example",
            }
        )
        self.assertEqual(refused_again["status"], 404)

    def test_join_requires_the_group_and_valid_addresses(self) -> None:
        for payload in (
            None,
            {},
            {"group": "", "syncServer": "http://sync.example", "address": "https://member.example"},
            {"group": "group-a", "syncServer": "not-a-url", "address": "https://member.example"},
            {"group": "group-a", "syncServer": "http://sync.example", "address": "not-a-url"},
        ):
            answer = self.join(payload)
            self.assertEqual(answer["status"], 400, repr(payload))
        self.assertFalse(self.path.exists(), "a refused join writes nothing")

    def test_delete_member_removes_the_member_and_answers_the_remaining_list(self) -> None:
        self.assertEqual(self.post_group()["status"], 200)
        group = self.get_group()["payload"]["group"]
        self.post_member(
            {
                "group": group,
                "hostId": "host-1",
                "name": "One",
                "address": "https://one.example",
            }
        )
        self.post_member(
            {
                "group": group,
                "hostId": "host-2",
                "name": "Two",
                "address": "https://two.example",
            }
        )

        removed = self.delete_member({"group": group, "hostId": "host-1"})
        self.assertEqual(removed["status"], 200)
        self.assertEqual(
            removed["payload"],
            {
                "members": [
                    {"hostId": "host-2", "name": "Two", "address": "https://two.example"}
                ]
            },
        )

        again = self.delete_member({"group": group, "hostId": "host-1"})
        self.assertEqual(again["status"], 200)
        self.assertEqual(again["payload"], removed["payload"])

    def test_delete_member_refuses_a_wrong_group_and_a_fresh_host(self) -> None:
        fresh = self.delete_member({"group": "group-a", "hostId": "host-1"})
        self.assertEqual(fresh["status"], 404)
        self.assertEqual(fresh["payload"]["error"]["code"], sync.CODE_UNKNOWN_GROUP)
        self.assertFalse(self.path.exists(), "a refused removal writes nothing")

        self.assertEqual(self.post_group()["status"], 200)
        group = self.get_group()["payload"]["group"]
        self.post_member(
            {
                "group": group,
                "hostId": "host-1",
                "name": "One",
                "address": "https://one.example",
            }
        )
        wrong = self.delete_member({"group": "not-this-group", "hostId": "host-1"})
        self.assertEqual(wrong["status"], 404)
        self.assertEqual(wrong["payload"]["error"]["code"], sync.CODE_UNKNOWN_GROUP)
        kept = self.post_member(
            {
                "group": group,
                "hostId": "host-1",
                "name": "One",
                "address": "https://one.example",
            }
        )
        self.assertEqual(len(kept["payload"]["members"]), 1)

    def test_delete_member_refuses_a_member_host(self) -> None:
        with mock.patch.object(sync, "call_members", return_value=[], create=True):
            self.join(
                {
                    "group": "group-a",
                    "syncServer": "http://sync.example",
                    "address": "https://member.example",
                }
            )
        refused = self.delete_member({"group": "group-a", "hostId": "host-1"})
        self.assertEqual(refused["status"], 404)
        self.assertEqual(refused["payload"]["error"]["code"], sync.CODE_UNKNOWN_GROUP)

    def test_delete_member_requires_a_valid_host_id(self) -> None:
        self.assertEqual(self.post_group()["status"], 200)
        group = self.get_group()["payload"]["group"]
        for payload in (
            {"group": group},
            {"group": group, "hostId": ""},
            {"group": group, "hostId": 1},
            {},
        ):
            answer = self.delete_member(payload)
            self.assertEqual(answer["status"], 400, repr(payload))

    def test_group_routes_require_the_bearer_key(self) -> None:
        self.adapter.denied = {"status": 401, "payload": {"error": {"message": "Unauthorized"}}}
        self.assertEqual(self.get_group()["status"], 401)
        self.assertEqual(self.post_group()["status"], 401)
        self.assertEqual(
            self.join(
                {"group": "g", "syncServer": "http://sync.example", "address": "https://m.example"}
            )["status"],
            401,
        )
        self.assertEqual(self.delete_member({"group": "g", "hostId": "h"})["status"], 401)

    def test_group_and_members_routes_refuse_a_profile_scoped_request(self) -> None:
        self.assertEqual(self.get_group(profile="alpha")["status"], 403)
        self.assertEqual(self.post_group(profile="alpha")["status"], 403)
        self.assertEqual(
            self.join(
                {"group": "g", "syncServer": "http://sync.example", "address": "https://m.example"},
                profile="alpha",
            )["status"],
            403,
        )
        self.assertEqual(
            self.post_member(
                {
                    "group": "g",
                    "hostId": "h",
                    "name": "N",
                    "address": "https://m.example",
                },
                profile="alpha",
            )["status"],
            403,
        )
        self.assertEqual(
            self.delete_member({"group": "g", "hostId": "h"}, profile="alpha")["status"],
            403,
        )
        self.assertFalse(self.path.exists(), "nothing was written")

    def test_a_named_profile_gateway_refuses_group_and_keyless_member_routes(self) -> None:
        tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(tmp.cleanup)
        home = Path(tmp.name) / "profiles" / "alpha"
        home.mkdir(parents=True)
        (home / "config.yaml").write_text("gateway: {}\n", encoding="utf-8")
        constants = types.ModuleType("hermes_constants")
        constants.get_hermes_home = lambda: str(home)  # type: ignore[attr-defined]
        with mock.patch.dict(sys.modules, {"hermes_constants": constants}):
            self.assertEqual(self.get_group()["status"], 403)
            self.assertEqual(self.post_group()["status"], 403)
            self.assertEqual(
                self.post_member(
                    {
                        "group": "g",
                        "hostId": "h",
                        "name": "N",
                        "address": "https://m.example",
                    }
                )["status"],
                403,
            )
        self.assertFalse(db_path(home).exists(), "nothing was written under the named profile")

    def test_the_mirror_does_not_mirror_the_group_or_members_routes(self) -> None:
        mirrored = [
            path for _, path, _ in self.app.router.added if "/p/{profile}/sync/" in path
        ]
        self.assertEqual(mirrored, [f"{plugin.PREFIX}/p/{{profile}}/sync/{{rest:.*}}"])
        for path in (GROUP_PATH, JOIN_PATH, MEMBERS_PATH):
            self.assertNotIn(path, mirrored)
        for method, path, _ in self.app.router.added:
            self.assertFalse(path.startswith(f"{plugin.PREFIX}/p/{{profile}}/sync/group"))
            self.assertFalse(path.startswith(f"{plugin.PREFIX}/p/{{profile}}/sync/members"))
        deleted = [
            handler
            for method, path, handler in self.app.router.added
            if method == "DELETE" and path == MEMBERS_PATH
        ]
        self.assertEqual(len(deleted), 1)
        self.assertFalse(getattr(deleted[0], "gots_mirror", True))

    def test_the_store_migrates_sync_group_tables_and_keeps_existing_documents(self) -> None:
        # The version this feature landed at, and every later one: a later schema keeps the table.
        self.assertGreaterEqual(SCHEMA_VERSION, 99)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        legacy = sqlite3.connect(self.path)
        try:
            legacy.execute(
                "CREATE TABLE sync_docs (name TEXT PRIMARY KEY, data TEXT NOT NULL,"
                " etag TEXT NOT NULL, updated_at INTEGER NOT NULL)"
            )
            legacy.execute(
                "INSERT INTO sync_docs (name, data, etag, updated_at) VALUES (?, ?, ?, ?)",
                ("bots", json.dumps({"kept": True}), "etag-1", 1),
            )
            legacy.execute("PRAGMA user_version = 98")
            legacy.commit()
        finally:
            legacy.close()

        self.assertEqual(sync.read(self.path, "bots")["data"], {"kept": True})
        conn = connect(self.path)
        try:
            version = conn.execute("PRAGMA user_version").fetchone()[0]
            group_columns = {row[1] for row in conn.execute("PRAGMA table_info(sync_group)")}
            member_columns = {row[1] for row in conn.execute("PRAGMA table_info(sync_members)")}
        finally:
            conn.close()
        self.assertGreaterEqual(version, 99)
        self.assertEqual(
            group_columns, {"host_id", "group_id", "sync_server", "updated_at"}
        )
        self.assertEqual(
            member_columns, {"group_id", "host_id", "name", "address", "updated_at"}
        )


if __name__ == "__main__":
    unittest.main()
