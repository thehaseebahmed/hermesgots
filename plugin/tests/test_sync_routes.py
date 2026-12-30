from __future__ import annotations

import asyncio
import json
import sqlite3
import sys
import tempfile
import types
import unittest
from pathlib import Path
from typing import Any
from unittest.mock import patch

import plugin
from plugin.store import SCHEMA_VERSION, connect, db_path
from plugin.tests._helpers import FakeWeb, RouteAdapter, route, temp_hermes_home, wire

DOCS_PATH = plugin.PREFIX + "/sync/docs/{name}"
DOCUMENTS = ("bots", "prompts", "settings", "shares", "code", "appearance")
MAX_BYTES = 1024 * 1024


def make_request(
    name: str,
    body: bytes = b"",
    *,
    profile: str | None = None,
    content_length: int | None = None,
) -> Any:
    request = FakeWeb.Request()
    request.query = {}
    request.headers = {}
    request.match_info = {"name": name}
    if profile is not None:
        request.match_info["profile"] = profile
    request.body = body
    request.content_length = len(body) if content_length is None else content_length
    return request


class SyncRoutesTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.path = db_path(self.home)
        self.adapter = RouteAdapter()
        self.app = wire(self, self.adapter)

    def call(
        self,
        method: str,
        name: str,
        *,
        payload: Any = None,
        raw: bytes | None = None,
        profile: str | None = None,
        content_length: int | None = None,
    ) -> Any:
        body = raw if raw is not None else (
            b"" if payload is None else json.dumps(payload).encode("utf-8")
        )
        handler = route(self.app, DOCS_PATH, method)
        request = make_request(
            name, body, profile=profile, content_length=content_length
        )
        answer = asyncio.run(handler(request))
        if not isinstance(answer, dict):
            return {"status": answer.status, "payload": answer.body}
        return answer

    def get(self, name: str, **kwargs: Any) -> Any:
        return self.call("GET", name, **kwargs)

    def put(self, name: str, payload: Any = None, **kwargs: Any) -> Any:
        return self.call("PUT", name, payload=payload, **kwargs)

    def delete(self, name: str, **kwargs: Any) -> Any:
        return self.call("DELETE", name, **kwargs)

    def test_document_routes_keep_the_etag_contract_on_the_default_profile(self) -> None:
        missing = self.get("bots")
        self.assertEqual(missing["status"], 404)

        data = {"bot-1": {"name": "Helper"}}
        created = self.put("bots", {"data": data})
        self.assertEqual(created["status"], 200)
        etag = created["payload"]["etag"]
        self.assertIsInstance(etag, str)
        self.assertTrue(etag, "a write mints an etag")

        conflict = self.put("bots", {"data": {"bot-1": {"name": "Other"}}})
        self.assertEqual(conflict["status"], 412)

        read = self.get("bots")
        self.assertEqual(read["status"], 200)
        self.assertEqual(read["payload"], {"etag": etag, "data": data})

        stale = self.put("bots", {"data": {"bot-1": {"name": "Stale"}}, "etag": "not-it"})
        self.assertEqual(stale["status"], 412)
        self.assertEqual(self.get("bots")["payload"]["data"], data)

        updated = {"bot-1": {"name": "Helper"}, "bot-2": {"name": "Writer"}}
        saved = self.put("bots", {"data": updated, "etag": etag})
        self.assertEqual(saved["status"], 200)
        new_etag = saved["payload"]["etag"]
        self.assertNotEqual(new_etag, etag)
        self.assertEqual(self.get("bots")["payload"], {"etag": new_etag, "data": updated})

        deleted = self.delete("bots")
        self.assertEqual(deleted["status"], 204)
        self.assertEqual(self.get("bots")["status"], 404)
        self.assertEqual(self.delete("bots")["status"], 204, "delete is idempotent")

    def test_sync_routes_refuse_a_profile_scoped_request(self) -> None:
        for method in ("GET", "PUT", "DELETE"):
            answer = self.call(
                method, "bots", payload={"data": {"x": 1}}, profile="alpha"
            )
            self.assertEqual(answer["status"], 403, f"{method} to a named profile")
            self.assertIn("error", answer["payload"])
        self.assertEqual(self.get("bots")["status"], 404, "nothing was written")

    def test_sync_route_handlers_carry_non_mirrored_metadata(self) -> None:
        sync_routes = [
            (method, path, handler)
            for method, path, handler in self.app.router.added
            if path.startswith(plugin.PREFIX + "/sync/")
        ]
        self.assertTrue(sync_routes)
        for _, path, handler in sync_routes:
            self.assertFalse(getattr(handler, "gots_mirror", True), path)

    def test_the_mirror_refuses_sync_paths_for_named_profiles(self) -> None:
        mirrored = [
            (method, path, handler)
            for method, path, handler in self.app.router.added
            if "/p/{profile}/sync/" in path
        ]
        self.assertTrue(mirrored, "a named profile's sync path answers rather than 404s")
        for _, path, handler in mirrored:
            request = FakeWeb.Request()
            request.query = {}
            request.headers = {}
            request.match_info = {"profile": "alpha", "name": "bots"}
            answer = asyncio.run(handler(request))
            self.assertEqual(answer["status"], 403, path)

    def test_write_accepts_post_and_put_alias(self) -> None:
        posted = self.call("POST", "bots", payload={"data": {"x": 1}})
        self.assertEqual(posted["status"], 200)
        etag = posted["payload"]["etag"]
        self.assertEqual(self.get("bots")["payload"], {"etag": etag, "data": {"x": 1}})
        put = self.call("PUT", "bots", payload={"data": {"x": 2}, "etag": etag})
        self.assertEqual(put["status"], 200)
        self.assertEqual(self.get("bots")["payload"]["data"], {"x": 2})

    def test_a_named_profile_gateway_does_not_serve_sync_or_advertise_it(self) -> None:
        tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(tmp.cleanup)
        home = Path(tmp.name) / "profiles" / "alpha"
        home.mkdir(parents=True)
        (home / "config.yaml").write_text("gateway: {}\n", encoding="utf-8")
        constants = types.ModuleType("hermes_constants")
        constants.get_hermes_home = lambda: str(home)  # type: ignore[attr-defined]
        with patch.dict(sys.modules, {"hermes_constants": constants}):
            answer = self.put("bots", {"data": {"x": 1}})
            self.assertEqual(answer["status"], 403, "a standalone named-profile gateway serves no sync")
            self.assertFalse(db_path(home).exists(), "nothing was written under the named profile")
            request = FakeWeb.Request()
            request.query = {}
            request.headers = {}
            request.match_info = {}
            info_handler = route(self.app, plugin.PREFIX + "/info", "GET")
            info = asyncio.run(info_handler(request))
            self.assertNotIn("sync_host", info["payload"]["features"])

    def test_only_the_five_documents_are_served(self) -> None:
        for name in DOCUMENTS:
            saved = self.put(name, {"data": {"ok": name}})
            self.assertEqual(saved["status"], 200, name)
            self.assertEqual(self.get(name)["payload"]["data"], {"ok": name})
            self.assertEqual(self.delete(name)["status"], 204)
        for name in ("vault", "inbox", "reads", "unknown"):
            self.assertEqual(self.get(name)["status"], 400, f"GET {name}")
            self.assertEqual(self.put(name, {"data": {"x": 1}})["status"], 400, f"PUT {name}")
            self.assertEqual(self.delete(name)["status"], 400, f"DELETE {name}")

    def test_put_requires_a_json_object_data_and_string_etag(self) -> None:
        self.assertEqual(self.put("bots", raw=b"{")["status"], 400)
        self.assertEqual(self.put("bots", raw=b"[]")["status"], 400)
        for data in (None, [], "text", 5, True):
            self.assertEqual(self.put("bots", {"data": data})["status"], 400, repr(data))
        for etag in (None, 5, [], {}):
            self.assertEqual(
                self.put("bots", {"data": {"x": 1}, "etag": etag})["status"],
                400,
                repr(etag),
            )

    def test_put_above_one_mib_is_refused(self) -> None:
        raw = json.dumps({"data": {"text": "a" * MAX_BYTES}}).encode("utf-8")
        self.assertGreater(len(raw), MAX_BYTES)
        answer = self.put("bots", raw=raw, content_length=0)
        self.assertEqual(answer["status"], 413)
        self.assertEqual(self.get("bots")["status"], 404)

    def test_documents_are_stored_as_plaintext_json(self) -> None:
        data = {"bot-1": {"name": "Plain", "address": "https://host.example"}}
        self.assertEqual(self.put("bots", {"data": data})["status"], 200)
        conn = sqlite3.connect(self.path)
        try:
            row = conn.execute("SELECT data FROM sync_docs WHERE name = ?", ("bots",)).fetchone()
        finally:
            conn.close()
        self.assertIsNotNone(row)
        self.assertEqual(json.loads(row[0]), data)

    def test_the_bearer_check_runs_before_any_read_or_write(self) -> None:
        self.adapter.denied = {"status": 401, "payload": {"error": {"message": "Unauthorized"}}}
        for method in ("GET", "PUT", "DELETE"):
            answer = self.call(method, "bots", payload={"data": {"x": 1}})
            self.assertEqual(answer["status"], 401)
        self.assertEqual(self.get("bots")["status"], 401, "still denied")

    def test_info_advertises_sync_host(self) -> None:
        request = FakeWeb.Request()
        request.query = {}
        request.headers = {}
        request.match_info = {}
        handler = route(self.app, plugin.PREFIX + "/info", "GET")
        answer = asyncio.run(handler(request))
        self.assertEqual(answer["status"], 200)
        self.assertIn("sync_host", answer["payload"]["features"])

    def test_a_store_migrated_for_sync_holds_the_sync_docs_table(self) -> None:
        # The version this feature landed at, and every later one: a later schema keeps the table.
        self.assertGreaterEqual(SCHEMA_VERSION, 99)
        conn = connect(self.path)
        try:
            version = conn.execute("PRAGMA user_version").fetchone()[0]
            columns = {row[1] for row in conn.execute("PRAGMA table_info(sync_docs)")}
        finally:
            conn.close()
        self.assertGreaterEqual(version, 99)
        self.assertEqual(columns, {"name", "data", "etag", "updated_at"})


if __name__ == "__main__":
    unittest.main()
