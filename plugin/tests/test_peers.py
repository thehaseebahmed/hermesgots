"""Unit tests for host-level Hermes peer management (`plugin/peers.py`).

Run: python3 -m unittest plugin.tests.test_peers -v
"""

from __future__ import annotations

import json
import tempfile
import time
import unittest
from pathlib import Path
from typing import Any, Dict, List
from unittest.mock import patch

from plugin import host_env, peers


class HostPeersTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.home = Path(self.tmp.name)
        peers.clear_profile_cache()

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_env_key_matches_hermes_convention(self) -> None:
        self.assertEqual(peers.env_key("mac-mini"), "HERMES_PEER_MAC_MINI_KEY")
        self.assertEqual(peers.env_key("vps.prod"), "HERMES_PEER_VPS.PROD_KEY")

    def test_env_key_matches_hermes_peer_resolver_when_importable(self) -> None:
        try:
            from hermes_cli.subcommands.peer import _peer_key_env  # type: ignore[import-not-found]
        except ImportError:
            self.skipTest("hermes_cli is not importable here")
        for name in ("mac-mini", "vps.prod", "hermes-ser9.lykoi-mark.ts.net"):
            self.assertEqual(peers.env_key(name), _peer_key_env(name))

    def test_a_dotted_peer_name_finds_the_key_hermes_wrote(self) -> None:
        name = "hermes-ser9.lykoi-mark.ts.net"
        hermes_key = "HERMES_PEER_HERMES_SER9.LYKOI_MARK.TS.NET_KEY"
        legacy_key = "HERMES_PEER_HERMES_SER9_LYKOI_MARK_TS_NET_KEY"
        self.assertNotEqual(hermes_key, legacy_key)
        store: Dict[str, Any] = {"bot_peers": {name: {"url": "https://ser9.ts.net:8642"}}}
        (self.home / "config.yaml").write_text("# stub\n", encoding="utf-8")
        written: Dict[str, str] = {hermes_key: "hermes-key"}

        def read_env(key: str) -> str:
            return written.get(key, "")

        with (
            patch("plugin.config_keys.load", return_value=store),
            patch("plugin.credentials.present", side_effect=lambda key: bool(written.get(key))),
        ):
            listed = peers.list_peers(self.home)
        self.assertEqual(listed[0]["key_set"], True, "the key Hermes reads is the peer's key")

        writes: List[str] = []
        with patch("plugin.credentials.present", return_value=True):
            failed = peers.upsert_peers(
                self.home,
                [{"name": name, "url": "https://ser9.ts.net:8642", "key": "hermes-key"}],
                config_io=(lambda: store, lambda _cfg: None),
                env_writer=lambda _home, key, _value: writes.append(key),
                env_reader=read_env,
            )
        self.assertEqual(failed, {})
        self.assertEqual(writes, [], "a key already under Hermes's name is not rewritten")

        cleared: List[str] = []
        self.assertTrue(
            peers.remove_peer(
                self.home,
                name,
                config_io=(lambda: store, lambda _cfg: None),
                env_writer=lambda _home, key, _value: cleared.append(key),
            )
        )
        self.assertEqual(set(cleared), {hermes_key, legacy_key}, "remove clears both names")

    def test_a_key_under_the_old_collapsed_name_is_still_read(self) -> None:
        name = "hermes-ser9.lykoi-mark.ts.net"
        legacy_key = "HERMES_PEER_HERMES_SER9_LYKOI_MARK_TS_NET_KEY"
        store: Dict[str, Any] = {"bot_peers": {name: {"url": "https://ser9.ts.net:8642"}}}
        (self.home / "config.yaml").write_text("# stub\n", encoding="utf-8")
        written: Dict[str, str] = {legacy_key: "old-key"}

        with (
            patch("plugin.config_keys.load", return_value=store),
            patch("plugin.credentials.present", side_effect=lambda key: bool(written.get(key))),
        ):
            listed = peers.list_peers(self.home)
        self.assertEqual(listed[0]["key_set"], True, "the old collapsed name still counts as set")

        writes: List[str] = []
        failed = peers.upsert_peers(
            self.home,
            [{"name": name, "url": "https://ser9.ts.net:8642", "key": "old-key"}],
            config_io=(lambda: store, lambda _cfg: None),
            env_writer=lambda _home, key, _value: writes.append(key),
            env_reader=lambda key: written.get(key, ""),
        )
        self.assertEqual(failed, {})
        self.assertEqual(writes, [], "a key already under the old collapsed name is not rewritten")

    def test_profile_keys_live_in_gots_env_and_read_the_peer_route(self) -> None:
        own_key = "profile-own-key"
        peer_key = "peer-route-key"
        var = peers.profile_env_key("mac-mini", "reviewer")
        self.assertTrue(var.startswith("GOTS_"))
        self.assertNotIn(var, {peers.env_key("mac-mini"), peers.legacy_env_key("mac-mini")})
        peers.write_profile_key(self.home, "mac-mini", "reviewer", own_key)
        self.assertEqual(
            peers.read_profile_key(lambda key: host_env.read_env(self.home).get(key, ""), "mac-mini", "reviewer"),
            own_key,
        )
        calls: List[tuple] = []

        def fake_post(url: str, headers: Dict[str, str], body: Any, _timeout: float) -> tuple:
            calls.append((url, headers, body))
            if headers.get("Authorization") != f"Bearer {peer_key}":
                return 401, b"{}"
            return 200, b'{"profiles": [{"name": "Reviewer", "api_key": "own-key"}]}'

        rows = peers.fetch_profiles("https://mini.ts.net:8642/", peer_key, http_post=fake_post)
        self.assertEqual(calls[0][0], "https://mini.ts.net:8642/api/plugins/gots/profiles")
        self.assertIsNone(calls[0][2])
        self.assertEqual(peers.profile_key_from(rows, "reviewer"), "own-key")
        self.assertIsNone(peers.fetch_profiles("https://mini.ts.net:8642", peer_key, http_post=lambda *_a: (403, b"")))

    def test_list_peers_names_the_profiles_a_peers_key_reaches(self) -> None:
        url = "https://profiles-read.example.test:8642"
        cfg = {"bot_peers": {"mac-mini": {"url": url}}}
        (self.home / "config.yaml").write_text("# stub\n", encoding="utf-8")
        keys = {peers.env_key("mac-mini"): "peer-route-key-test"}
        calls: List[tuple] = []

        def fake_post(request_url: str, headers: Dict[str, str], body: Any, timeout: float) -> tuple:
            calls.append((request_url, dict(headers), body, timeout))
            rows = [
                {"name": "default", "api_key": "profile-key-one-test"},
                {"name": "no-key", "api_key": ""},
                {"name": "finance", "api_key": "profile-key-two-test"},
            ]
            return 200, json.dumps({"profiles": rows}).encode("utf-8")

        with (
            patch("plugin.config_keys.load", return_value=cfg),
            patch("plugin.credentials.env_lookup", return_value=lambda key: keys.get(key, "")),
            patch("plugin.external_agents._default_http_post", side_effect=fake_post),
        ):
            listed = peers.list_peers(self.home)
        self.assertEqual(listed[0].get("profiles"), ["default", "finance"])
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0][0], f"{url}/api/plugins/gots/profiles")
        self.assertEqual(calls[0][1].get("Authorization"), "Bearer peer-route-key-test")
        self.assertEqual(calls[0][3], peers.PROFILE_LIST_TIMEOUT_S, "the listing read waits a short time")
        self.assertLess(calls[0][3], 10, "not the handoff's long timeout")

    def test_list_peers_answers_no_profiles_when_the_peers_route_refuses_or_fails(self) -> None:
        cases = [
            ("refused", 403, b'{"error": "forbidden"}', None),
            ("unauthorized", 401, b"", None),
            ("malformed", 200, b"not json", None),
            ("wrong-shape", 200, b'{"profiles": "none"}', None),
            ("failed", 200, b"", RuntimeError("peer is away")),
        ]
        for label, status, raw, raises in cases:
            with self.subTest(label=label):
                url = f"https://profiles-{label}.example.test:8642"
                cfg = {"bot_peers": {"mac-mini": {"url": url}}}
                (self.home / "config.yaml").write_text("# stub\n", encoding="utf-8")
                keys = {peers.env_key("mac-mini"): "peer-route-key-test"}

                def fake_post(
                    _url: str,
                    _headers: Dict[str, str],
                    _body: Any,
                    _timeout: float,
                    *,
                    _status: int = status,
                    _raw: bytes = raw,
                    _raises: Any = raises,
                ) -> tuple:
                    if _raises is not None:
                        raise _raises
                    return _status, _raw

                with (
                    patch("plugin.config_keys.load", return_value=cfg),
                    patch("plugin.credentials.env_lookup", return_value=lambda key: keys.get(key, "")),
                    patch("plugin.external_agents._default_http_post", side_effect=fake_post),
                ):
                    listed = peers.list_peers(self.home)
                self.assertEqual(listed[0].get("profiles"), [])

    def test_list_peers_reuses_the_cached_profiles_answer_within_the_ttl(self) -> None:
        url = "https://profiles-cache.example.test:8642"
        cfg = {"bot_peers": {"mac-mini": {"url": url}}}
        (self.home / "config.yaml").write_text("# stub\n", encoding="utf-8")
        keys = {peers.env_key("mac-mini"): "peer-route-key-test"}
        calls: List[tuple] = []

        def fake_post(request_url: str, headers: Dict[str, str], body: Any, timeout: float) -> tuple:
            calls.append((request_url, headers, body, timeout))
            return 200, b'{"profiles": [{"name": "default", "api_key": "profile-key-test"}]}'

        with (
            patch("plugin.config_keys.load", return_value=cfg),
            patch("plugin.credentials.env_lookup", return_value=lambda key: keys.get(key, "")),
            patch("plugin.external_agents._default_http_post", side_effect=fake_post),
        ):
            first = peers.list_peers(self.home)
            second = peers.list_peers(self.home)
        self.assertEqual(first[0].get("profiles"), ["default"])
        self.assertEqual(second[0].get("profiles"), ["default"])
        self.assertEqual(len(calls), 1, "the second listing read the cache")

        later = time.monotonic() + peers.PROFILE_CACHE_TTL_S + 1
        with (
            patch("plugin.config_keys.load", return_value=cfg),
            patch("plugin.credentials.env_lookup", return_value=lambda key: keys.get(key, "")),
            patch("plugin.external_agents._default_http_post", side_effect=fake_post),
            patch("plugin.peers._now", return_value=later),
        ):
            third = peers.list_peers(self.home)
        self.assertEqual(third[0].get("profiles"), ["default"])
        self.assertEqual(len(calls), 2, "a listing after the TTL reads the peer again")

    def test_list_peers_never_reads_profiles_without_a_stored_key(self) -> None:
        url = "https://profiles-nokey.example.test:8642"
        cfg = {"bot_peers": {"mac-mini": {"url": url}}}
        (self.home / "config.yaml").write_text("# stub\n", encoding="utf-8")
        calls: List[tuple] = []

        def fake_post(*args: Any) -> tuple:
            calls.append(args)
            return 200, b'{"profiles": [{"name": "default", "api_key": "profile-key-test"}]}'

        with (
            patch("plugin.config_keys.load", return_value=cfg),
            patch("plugin.credentials.env_lookup", return_value=lambda _key: ""),
            patch("plugin.external_agents._default_http_post", side_effect=fake_post),
        ):
            listed = peers.list_peers(self.home)
        self.assertEqual(listed[0].get("key_set"), False)
        self.assertEqual(listed[0].get("profiles"), [])
        self.assertEqual(calls, [], "no stored key means no read of the peer's profiles route")

    def test_upsert_rejects_env_key_collision_on_hermes_name(self) -> None:
        store: Dict[str, Any] = {"bot_peers": {"a-b": {"url": "https://a.ts.net:8642"}}}
        with self.assertRaises(peers.PeerError) as ctx:
            peers.upsert_peer(
                self.home,
                {"name": "a_b", "url": "https://b.ts.net:8642"},
                config_io=(lambda: dict(store), lambda _c: None),
                env_writer=lambda _h, _k, _v: None,
            )
        self.assertEqual(ctx.exception.status, 409)

    def test_upsert_list_and_remove_peer(self) -> None:
        store: Dict[str, Any] = {}
        env: Dict[str, str] = {}

        def load_cfg() -> Dict[str, Any]:
            return dict(store)

        def save_cfg(cfg: Dict[str, Any]) -> None:
            snapshot = dict(cfg)
            store.clear()
            store.update(snapshot)

        def write_env(_home: Path, k: str, v: str) -> None:
            env[k] = v

        with patch("plugin.credentials.present", return_value=False):
            saved = peers.upsert_peer(
                self.home,
                {"name": "mac-mini", "url": "https://mini.ts.net:8642", "key": "secret-123"},
                config_io=(load_cfg, save_cfg),
                env_writer=write_env,
            )
        self.assertEqual(
            saved,
            {"name": "mac-mini", "url": "https://mini.ts.net:8642", "key_set": True, "enabled": True},
        )
        self.assertEqual(store["bot_peers"]["mac-mini"]["url"], "https://mini.ts.net:8642")
        self.assertEqual(env["HERMES_PEER_MAC_MINI_KEY"], "secret-123")

        (self.home / "config.yaml").write_text("# stub\n", encoding="utf-8")
        with (
            patch("plugin.config_keys.load", return_value=store),
            patch("plugin.credentials.present", return_value=True),
        ):
            listed = peers.list_peers(self.home)
        self.assertEqual(
            listed,
            [
                {
                    "name": "mac-mini",
                    "url": "https://mini.ts.net:8642",
                    "key_set": True,
                    "enabled": True,
                    "profiles": [],
                }
            ],
        )

        with patch("plugin.credentials.present", return_value=True):
            toggled = peers.upsert_peer(
                self.home,
                {"name": "mac-mini", "url": "https://mini.ts.net:8642", "enabled": False},
                config_io=(load_cfg, save_cfg),
                env_writer=write_env,
            )
        self.assertEqual(toggled["enabled"], False)
        self.assertEqual(store["bot_peers"]["mac-mini"]["enabled"], False)

        # Saving without sending `enabled` must report what config holds (still False).
        with patch("plugin.credentials.present", return_value=True):
            resaved = peers.upsert_peer(
                self.home,
                {"name": "mac-mini", "url": "https://mini.ts.net:8642"},
                config_io=(load_cfg, save_cfg),
                env_writer=write_env,
            )
        self.assertEqual(resaved["enabled"], False)
        self.assertEqual(store["bot_peers"]["mac-mini"]["enabled"], False)

        self.assertTrue(
            peers.remove_peer(
                self.home,
                "mac-mini",
                config_io=(load_cfg, save_cfg),
                env_writer=write_env,
            )
        )
        self.assertNotIn("mac-mini", store.get("bot_peers", {}))
        self.assertEqual(env["HERMES_PEER_MAC_MINI_KEY"], "")
        self.assertFalse(
            peers.remove_peer(
                self.home,
                "mac-mini",
                config_io=(load_cfg, save_cfg),
                env_writer=write_env,
            )
        )

    def test_upsert_rejects_plain_http_remote_url(self) -> None:
        with self.assertRaises(peers.PeerError) as ctx:
            peers.upsert_peer(
                self.home,
                {"name": "remote", "url": "http://remote.example.com:8642"},
                config_io=(lambda: {}, lambda _c: None),
                env_writer=lambda _h, _k, _v: None,
            )
        self.assertEqual(ctx.exception.status, 400)

    def test_upsert_rejects_reserved_mcp_name(self) -> None:
        with self.assertRaises(peers.PeerError) as ctx:
            peers.upsert_peer(
                self.home,
                {"name": "mcp", "url": "https://mini.ts.net:8642"},
                config_io=(lambda: {}, lambda _c: None),
                env_writer=lambda _h, _k, _v: None,
            )
        self.assertEqual(ctx.exception.status, 400)

    def _io(self) -> Any:
        store: Dict[str, Any] = {}
        env: Dict[str, str] = {}

        def load_cfg() -> Dict[str, Any]:
            return {k: (dict(v) if isinstance(v, dict) else v) for k, v in store.items()}

        def save_cfg(cfg: Dict[str, Any]) -> None:
            store.clear()
            store.update(cfg)

        def write_env(_home: Path, k: str, v: str) -> None:
            env[k] = v

        return store, env, (load_cfg, save_cfg), write_env

    def test_parse_mesh_refuses_a_bad_body_before_any_write(self) -> None:
        with self.assertRaises(peers.PeerError):
            peers.parse_mesh({"connect": "yes", "peers": []})
        with self.assertRaises(peers.PeerError):
            peers.parse_mesh({"connect": True, "peers": [{"name": "Bad Name!", "url": "https://a"}]})
        connect, rows = peers.parse_mesh({"connect": False, "peers": [{"name": "mini"}]})
        self.assertFalse(connect)
        self.assertEqual(rows, [{"name": "mini"}])

    def test_apply_mesh_connects_then_disconnects_every_peer(self) -> None:
        store, env, io, write_env = self._io()
        connect, rows = peers.parse_mesh(
            {
                "connect": True,
                "peers": [
                    {"name": "mini", "url": "https://mini.ts.net:8642", "key": "k1"},
                    {"name": "vps", "url": "https://vps.example.com", "key": "k2"},
                ],
            }
        )
        with patch("plugin.credentials.present", return_value=False):
            failed = peers.apply_mesh(self.home, connect, rows, config_io=io, env_writer=write_env)
        self.assertEqual(failed, {})
        self.assertEqual(sorted(store["bot_peers"]), ["mini", "vps"])
        self.assertEqual(env["HERMES_PEER_VPS_KEY"], "k2")

        connect, rows = peers.parse_mesh({"connect": False, "peers": [{"name": "mini"}, {"name": "vps"}]})
        failed = peers.apply_mesh(self.home, connect, rows, config_io=io, env_writer=write_env)
        self.assertEqual(failed, {})
        self.assertEqual(store["bot_peers"], {})
        self.assertEqual(env["HERMES_PEER_MINI_KEY"], "")

    def test_apply_mesh_carries_on_past_one_refused_peer(self) -> None:
        store, _env, io, write_env = self._io()
        # A peer already named apart that maps to the same env var is refused; the next still lands.
        store["bot_peers"] = {"mini-a": {"url": "https://x.example.com"}}
        rows = [
            {"name": "mini_a", "url": "https://y.example.com", "key": ""},
            {"name": "vps", "url": "https://vps.example.com", "key": ""},
        ]
        with patch("plugin.credentials.present", return_value=False):
            failed = peers.apply_mesh(self.home, True, rows, config_io=io, env_writer=write_env)
        self.assertEqual(list(failed), ["mini_a"])
        self.assertIn("vps", store["bot_peers"])


    def test_parse_mesh_strips_the_key_the_way_the_one_peer_route_does(self) -> None:
        _connect, rows = peers.parse_mesh(
            {"connect": True, "peers": [{"name": "Mini", "url": "https://mini.ts.net:8642", "key": "  k1 \n"}]}
        )
        self.assertEqual(rows, [{"name": "mini", "url": "https://mini.ts.net:8642", "key": "k1"}])

    def test_a_mesh_reads_and_writes_the_config_once_and_skips_a_key_already_held(self) -> None:
        store, env, io, write_env = self._io()
        loads, saves = [], []
        load, save = io

        def counting_load() -> Dict[str, Any]:
            loads.append(1)
            return load()

        def counting_save(cfg: Dict[str, Any]) -> None:
            saves.append(1)
            save(cfg)

        rows = [
            {"name": "mini", "url": "https://mini.ts.net:8642", "key": "k1"},
            {"name": "vps", "url": "https://vps.example.com", "key": "k2"},
        ]
        held: Dict[str, str] = {}

        def read_env(name: str) -> str:
            return held.get(name, "")

        def writing_env(home: Path, k: str, v: str) -> None:
            held[k] = v
            write_env(home, k, v)

        io2 = (counting_load, counting_save)
        failed = peers.apply_mesh(
            self.home, True, rows, config_io=io2, env_writer=writing_env, env_reader=read_env
        )
        self.assertEqual(failed, {})
        self.assertEqual((len(loads), len(saves)), (1, 1), "four writes became one read and one save")

        writes = []
        failed = peers.apply_mesh(
            self.home,
            True,
            rows,
            config_io=io2,
            env_writer=lambda h, k, v: writes.append(k),
            env_reader=read_env,
        )
        self.assertEqual(failed, {})
        self.assertEqual(writes, [], "a second press rewrites no key")
        self.assertEqual(len(saves), 1, "and saves no config")

    def test_a_disconnect_removes_every_peer_with_one_save(self) -> None:
        store, env, io, write_env = self._io()
        store["bot_peers"] = {"mini": {"url": "https://a.example.com"}, "vps": {"url": "https://b.example.com"}}
        saves = []
        load, save = io
        failed = peers.apply_mesh(
            self.home,
            False,
            [{"name": "mini"}, {"name": "vps"}, {"name": "gone"}],
            config_io=(load, lambda cfg: (saves.append(1), save(cfg))[1]),
            env_writer=write_env,
        )
        self.assertEqual(failed, {}, "a peer already gone is not an error")
        self.assertEqual(store["bot_peers"], {})
        self.assertEqual(len(saves), 1)


if __name__ == "__main__":
    unittest.main()
