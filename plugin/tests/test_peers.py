"""Unit tests for host-level Hermes peer management (`plugin/peers.py`).

Run: python3 -m unittest plugin.tests.test_peers -v
"""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from typing import Any, Dict
from unittest.mock import patch

from plugin import peers


class HostPeersTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.home = Path(self.tmp.name)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_env_key_matches_hermes_convention(self) -> None:
        self.assertEqual(peers.env_key("mac-mini"), "HERMES_PEER_MAC_MINI_KEY")
        self.assertEqual(peers.env_key("vps.prod"), "HERMES_PEER_VPS_PROD_KEY")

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
            [{"name": "mac-mini", "url": "https://mini.ts.net:8642", "key_set": True, "enabled": True}],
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

    def test_upsert_rejects_env_key_collision(self) -> None:
        store: Dict[str, Any] = {"bot_peers": {"a.b": {"url": "https://a.ts.net:8642"}}}
        with self.assertRaises(peers.PeerError) as ctx:
            peers.upsert_peer(
                self.home,
                {"name": "a-b", "url": "https://b.ts.net:8642"},
                config_io=(lambda: dict(store), lambda _c: None),
                env_writer=lambda _h, _k, _v: None,
            )
        self.assertEqual(ctx.exception.status, 409)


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
        store["bot_peers"] = {"mini.a": {"url": "https://x.example.com"}}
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
