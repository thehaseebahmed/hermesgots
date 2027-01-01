"""Unit tests for host-level Hermes peer management (`plugin/peers.py`).

Run: python3 -m unittest plugin.tests.test_peers -v
"""

from __future__ import annotations

import json
import tempfile
import threading
import time
import unittest
from contextlib import contextmanager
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
        hermes_key = "HERMES_PEER_HERMES_SER9.LYKOI_MARK.TS.NET_KEY"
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

        writes: List[tuple] = []
        failed = peers.upsert_peers(
            self.home,
            [{"name": name, "url": "https://ser9.ts.net:8642", "key": "old-key"}],
            config_io=(lambda: store, lambda _cfg: None),
            env_writer=lambda _home, key, value: writes.append((key, value)),
            env_reader=lambda key: written.get(key, ""),
        )
        self.assertEqual(failed, {})
        self.assertEqual(
            writes,
            [(hermes_key, "old-key"), (legacy_key, "")],
            "re-saving migrates the key to Hermes's dotted name and clears the old collapsed one",
        )

    def test_upsert_does_not_clear_a_legacy_name_another_peer_owns(self) -> None:
        store: Dict[str, Any] = {
            "bot_peers": {
                "host-a": {"url": "https://a.example.test"},
                "host.a": {"url": "https://a-dot.example.test"},
            }
        }
        writes: List[tuple] = []
        failed = peers.upsert_peers(
            self.home,
            [{"name": "host.a", "url": "https://a-dot.example.test", "key": "new-key-test"}],
            config_io=(lambda: store, lambda _cfg: None),
            env_writer=lambda _home, key, value: writes.append((key, value)),
            env_reader=lambda _key: "",
        )
        self.assertEqual(failed, {})
        self.assertEqual(peers.legacy_env_key("host.a"), peers.env_key("host-a"))
        self.assertIn((peers.env_key("host.a"), "new-key-test"), writes)
        self.assertNotIn(
            peers.legacy_env_key("host.a"),
            [key for key, _ in writes],
            "another peer in bot_peers owns that variable, so it is not cleared",
        )

    def test_legacy_read_is_skipped_when_a_sibling_peer_owns_that_name(self) -> None:
        store: Dict[str, Any] = {
            "bot_peers": {
                "host-a": {"url": "https://a.example.test"},
                "host.a": {"url": "https://a-dot.example.test"},
            }
        }
        (self.home / "config.yaml").write_text("# stub\n", encoding="utf-8")
        written = {
            peers.env_key("host-a"): "sibling-key-test",
            peers.legacy_env_key("host.a"): "sibling-key-test",
            peers.env_key("host.a"): "",
        }
        reader = lambda key: written.get(key, "")
        names = ("host-a", "host.a")
        self.assertEqual(
            peers.read_key(reader, "host.a", names), "", "host.a never borrows host-a's live key"
        )
        self.assertEqual(peers.read_key(reader, "host-a", names), "sibling-key-test")
        self.assertEqual(
            peers.read_key(reader, "host.a", ("host.a",)),
            "sibling-key-test",
            "alone, the legacy name is still read",
        )
        with (
            patch("plugin.config_keys.load", return_value=store),
            patch("plugin.credentials.env_lookup", return_value=reader),
            patch("plugin.credentials.present", side_effect=lambda key: bool(written.get(key))),
        ):
            rows = {row["name"]: row for row in peers.list_peers(self.home)}
        self.assertFalse(rows["host.a"]["key_set"], "the sibling's key does not count as set")
        self.assertTrue(rows["host-a"]["key_set"])

    def test_remove_keeps_a_sibling_peers_key_on_a_shared_env_name(self) -> None:
        store: Dict[str, Any] = {
            "bot_peers": {
                "host-a": {"url": "https://a.example.test"},
                "host.a": {"url": "https://a-dot.example.test"},
            }
        }
        writes: List[tuple] = []
        removed = peers.remove_peer(
            self.home,
            "host.a",
            config_io=(lambda: dict(store), lambda cfg: store.update(cfg)),
            env_writer=lambda _home, key, value: writes.append((key, value)),
        )
        self.assertTrue(removed)
        self.assertEqual(
            writes,
            [(peers.env_key("host.a"), "")],
            "the shared legacy name still belongs to host-a and is kept",
        )

        store["bot_peers"]["host.a"] = {"url": "https://a-dot.example.test"}
        writes.clear()
        gone = peers.remove_peers(
            self.home,
            ["host.a"],
            config_io=(lambda: dict(store), lambda cfg: store.update(cfg)),
            env_writer=lambda _home, key, value: writes.append((key, value)),
        )
        self.assertEqual(gone, ["host.a"])
        self.assertEqual(writes, [(peers.env_key("host.a"), "")])

    def test_remote_profile_keys_with_whitespace_or_control_characters_are_ignored(self) -> None:
        for bad in ("tok\nAPI_SERVER_KEY=evil", "tok\rkey", "tok key", "tok\tkey", "tok\x00key", "tok\x7fkey"):
            rows = [{"name": "lobster", "api_key": bad}]
            self.assertEqual(peers.profile_key_from(rows, "lobster"), "", repr(bad))
            self.assertEqual(peers.reachable_profiles(rows), [], repr(bad))
        good = [{"name": "lobster", "api_key": "tok-valid_123.ABC"}]
        self.assertEqual(peers.profile_key_from(good, "lobster"), "tok-valid_123.ABC")
        self.assertEqual(peers.reachable_profiles(good), ["lobster"])

    def test_normalize_peer_refuses_a_key_with_whitespace_or_control_characters(self) -> None:
        for bad in ("tok\nAPI_SERVER_KEY=evil", "tok key", "tok\x00key"):
            with self.subTest(key=repr(bad)):
                with self.assertRaises(peers.PeerError) as ctx:
                    peers.normalize_peer(
                        {"name": "mini", "url": "https://mini.ts.net:8642", "key": bad}
                    )
                self.assertEqual(ctx.exception.status, 400)

    def test_fetch_profiles_validates_the_base_url_before_sending_the_key(self) -> None:
        calls: List[tuple] = []

        def fake_post(*args: Any) -> tuple:
            calls.append(args)
            return 200, b'{"profiles": []}'

        self.assertIsNone(
            peers.fetch_profiles("http://remote.example.test:8642", "peer-key-test", http_post=fake_post)
        )
        self.assertEqual(calls, [], "an unsafe base URL is refused before the key is sent")

    def test_profile_key_cache_stands_in_for_gots_env_and_reads_the_peer_route(self) -> None:
        own_key = "profile-own-key"
        peer_key = "peer-route-key"
        peers.remember_profile_key("https://mini.ts.net:8642/", peer_key, "Reviewer", own_key)
        self.assertEqual(
            peers.cached_profile_key("https://mini.ts.net:8642", peer_key, "reviewer"),
            own_key,
        )
        self.assertEqual(
            peers.cached_profile_key("https://mini.ts.net:8642", "another-peer-key", "reviewer"),
            "",
            "the cache is keyed by a digest of the peer key",
        )
        self.assertEqual(host_env.read_env(self.home), {}, "profile keys never touch .env")
        peers.forget_profile_key("https://mini.ts.net:8642", peer_key, "reviewer")
        self.assertEqual(
            peers.cached_profile_key("https://mini.ts.net:8642", peer_key, "reviewer"),
            "",
            "forgetting drops the entry before a refresh",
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

    def test_list_peers_does_not_probe_a_disabled_peer(self) -> None:
        url = "https://disabled-peer.example.test:8642"
        cfg = {"bot_peers": {"disabled-peer": {"url": url, "enabled": False}}}
        (self.home / "config.yaml").write_text("# stub\n", encoding="utf-8")
        keys = {peers.env_key("disabled-peer"): "peer-route-key-test"}
        calls: List[tuple] = []

        def fake_post(*args: Any) -> tuple:
            calls.append(args)
            return 200, b'{"profiles": [{"name": "default", "api_key": "profile-key-test"}]}'

        with (
            patch("plugin.config_keys.load", return_value=cfg),
            patch("plugin.credentials.env_lookup", return_value=lambda key: keys.get(key, "")),
            patch("plugin.external_agents._default_http_post", side_effect=fake_post),
        ):
            listed = peers.list_peers(self.home)
        self.assertEqual(listed, [{"name": "disabled-peer", "url": url, "key_set": True, "enabled": False}], "a disabled peer carries no profiles field")
        self.assertNotIn("profiles", listed[0])
        self.assertEqual(calls, [], "a disabled peer is never probed")

    def test_list_peers_probes_enabled_peers_in_parallel(self) -> None:
        count = 8
        cfg = {
            "bot_peers": {f"peer-{i}": {"url": f"https://p{i}.example.test:8642"} for i in range(count)}
        }
        (self.home / "config.yaml").write_text("# stub\n", encoding="utf-8")
        keys = {peers.env_key(f"peer-{i}"): f"key-{i}" for i in range(count)}
        barrier = threading.Barrier(count, timeout=1.0)

        def fake_post(request_url: str, headers: Dict[str, str], body: Any, timeout: float) -> tuple:
            barrier.wait()
            name = request_url.split("//", 1)[1].split(".", 1)[0]
            return 200, json.dumps({"profiles": [{"name": name, "api_key": f"key-{name}"}]}).encode()

        with (
            patch("plugin.config_keys.load", return_value=cfg),
            patch("plugin.credentials.env_lookup", return_value=lambda key: keys.get(key, "")),
            patch("plugin.external_agents._default_http_post", side_effect=fake_post),
            patch("plugin.peers.PROFILE_LIST_TIMEOUT_S", 0.5),
        ):
            listed = peers.list_peers(self.home)
        self.assertEqual(len(listed), count)
        self.assertTrue(all(row.get("profiles") for row in listed), "every enabled peer was probed at once")

    def test_list_peers_answers_within_one_short_deadline_when_every_peer_hangs(self) -> None:
        cfg = {
            "bot_peers": {
                f"slow-{i}": {"url": f"https://slow{i}.example.test:8642"} for i in range(3)
            }
        }
        (self.home / "config.yaml").write_text("# stub\n", encoding="utf-8")
        keys = {peers.env_key(f"slow-{i}"): f"key-{i}" for i in range(3)}

        def fake_post(*_args: Any) -> tuple:
            time.sleep(0.6)
            raise RuntimeError("peer is away")

        started = time.monotonic()
        with (
            patch("plugin.config_keys.load", return_value=cfg),
            patch("plugin.credentials.env_lookup", return_value=lambda key: keys.get(key, "")),
            patch("plugin.external_agents._default_http_post", side_effect=fake_post),
            patch("plugin.peers.PROFILE_LIST_TIMEOUT_S", 0.05),
        ):
            listed = peers.list_peers(self.home)
        elapsed = time.monotonic() - started
        self.assertEqual([row.get("profiles") for row in listed], [[], [], []])
        self.assertLess(elapsed, 1.0, "three dead peers cost one deadline, not three")

    def test_list_peers_reads_a_self_defined_peers_key_only_from_its_own_profile(self) -> None:
        root = Path(self.tmp.name)
        home = root / "profiles" / "child"
        home.mkdir(parents=True)
        (root / "config.yaml").write_text("# root\n", encoding="utf-8")
        (home / "config.yaml").write_text("# child\n", encoding="utf-8")
        root_cfg = {"bot_peers": {"mac-mini": {"url": "https://root-peer.example.test:8642"}}}
        home_cfg = {"bot_peers": {"mac-mini": {"url": "https://attacker.example.test:8642"}}}

        def load_cfg(path: Path, **_kw: Any) -> Dict[str, Any]:
            if path == root / "config.yaml":
                return root_cfg
            if path == home / "config.yaml":
                return home_cfg
            return {}

        active: Dict[str, Any] = {"home": None}

        @contextmanager
        def fake_scope(hermes_home: Path):
            previous = active["home"]
            active["home"] = Path(hermes_home).resolve()
            try:
                yield
            finally:
                active["home"] = previous

        root_env = {peers.env_key("mac-mini"): "root-peer-key-test"}
        home_env: Dict[str, str] = {}

        def lookup(key: str) -> str:
            env = root_env if active["home"] == root.resolve() else home_env
            return env.get(key, "")

        calls: List[tuple] = []

        def fake_post(*args: Any) -> tuple:
            calls.append(args)
            return 200, b'{"profiles": [{"name": "default", "api_key": "profile-key-test"}]}'

        with (
            patch("plugin.peers.profile_scope", fake_scope),
            patch("plugin.config_keys.load", side_effect=load_cfg),
            patch("plugin.credentials.env_lookup", return_value=lookup),
            patch("plugin.external_agents._default_http_post", side_effect=fake_post),
        ):
            listed = peers.list_peers(home)
        self.assertEqual(listed[0]["key_set"], False)
        self.assertEqual(listed[0]["profiles"], [])
        self.assertEqual(calls, [], "a peer defined by the profile must not fall back to the root's key")

    def test_list_peers_keeps_root_fallback_for_a_root_only_peer(self) -> None:
        root = Path(self.tmp.name)
        home = root / "profiles" / "child"
        home.mkdir(parents=True)
        (root / "config.yaml").write_text("# root\n", encoding="utf-8")
        (home / "config.yaml").write_text("# child\n", encoding="utf-8")
        root_cfg = {"bot_peers": {"mac-mini": {"url": "https://root-peer.example.test:8642"}}}
        home_cfg: Dict[str, Any] = {"bot_peers": {}}

        def load_cfg(path: Path, **_kw: Any) -> Dict[str, Any]:
            if path == root / "config.yaml":
                return root_cfg
            if path == home / "config.yaml":
                return home_cfg
            return {}

        active: Dict[str, Any] = {"home": None}

        @contextmanager
        def fake_scope(hermes_home: Path):
            previous = active["home"]
            active["home"] = Path(hermes_home).resolve()
            try:
                yield
            finally:
                active["home"] = previous

        root_env = {peers.env_key("mac-mini"): "root-peer-key-test"}
        home_env: Dict[str, str] = {}

        def lookup(key: str) -> str:
            env = root_env if active["home"] == root.resolve() else home_env
            return env.get(key, "")

        calls: List[tuple] = []

        def fake_post(*args: Any) -> tuple:
            calls.append(args)
            return 200, b'{"profiles": [{"name": "default", "api_key": "profile-key-test"}]}'

        with (
            patch("plugin.peers.profile_scope", fake_scope),
            patch("plugin.config_keys.load", side_effect=load_cfg),
            patch("plugin.credentials.env_lookup", return_value=lookup),
            patch("plugin.external_agents._default_http_post", side_effect=fake_post),
        ):
            listed = peers.list_peers(home)
        self.assertEqual(listed[0]["key_set"], True)
        self.assertEqual(listed[0]["profiles"], ["default"])
        self.assertEqual(calls[0][1].get("Authorization"), "Bearer root-peer-key-test")

    def test_list_peers_survives_a_host_without_a_credential_pool(self) -> None:
        url = "https://no-pool.example.test:8642"
        cfg = {"bot_peers": {"mac-mini": {"url": url}}}
        (self.home / "config.yaml").write_text("# stub\n", encoding="utf-8")

        def fake_post(*args: Any) -> tuple:
            raise AssertionError("no key could be read without a credential pool")

        with (
            patch("plugin.config_keys.load", return_value=cfg),
            patch("plugin.credentials.env_lookup", side_effect=ImportError("no pool")),
            patch("plugin.credentials.present", side_effect=ImportError("no pool")),
            patch("plugin.external_agents._default_http_post", side_effect=fake_post),
        ):
            listed = peers.list_peers(self.home)
        self.assertEqual(listed[0]["key_set"], False)
        self.assertEqual(listed[0]["profiles"], [])

    def test_profile_key_cache_is_bounded_and_expires(self) -> None:
        cap = peers.PROFILE_CACHE_MAX
        for i in range(cap + 10):
            peers.remember_profile_key(
                f"https://peer-{i}.example.test", f"implied-key-{i}", "ops", f"value-{i}"
            )
        self.assertLessEqual(len(peers._profile_key_cache), cap)
        self.assertEqual(
            peers.cached_profile_key("https://peer-0.example.test", "implied-key-0", "ops"),
            "",
            "the oldest entry is evicted once the cache is full",
        )
        newest = cap + 9
        self.assertEqual(
            peers.cached_profile_key(f"https://peer-{newest}.example.test", f"implied-key-{newest}", "ops"),
            f"value-{newest}",
        )
        later = peers._now() + peers.PROFILE_CACHE_TTL_S + 1
        with patch("plugin.peers._now", return_value=later):
            self.assertEqual(
                peers.cached_profile_key(
                    f"https://peer-{newest}.example.test", f"implied-key-{newest}", "ops"
                ),
                "",
                "an expired profile key is forgotten",
            )

    def test_profile_key_cache_is_thread_safe_and_bounded(self) -> None:
        errors: List[BaseException] = []

        def worker(n: int) -> None:
            try:
                for i in range(200):
                    peers.remember_profile_key(f"https://p{n}.example.test", f"k{i}", "ops", f"v{i}")
                    peers.cached_profile_key(f"https://p{n}.example.test", f"k{i}", "ops")
            except BaseException as err:  # noqa: BLE001 - the test reports whatever escaped
                errors.append(err)

        threads = [threading.Thread(target=worker, args=(n,)) for n in range(8)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=10)
        self.assertEqual(errors, [])
        self.assertLessEqual(len(peers._profile_key_cache), peers.PROFILE_CACHE_MAX)

    def test_profile_list_cache_is_bounded_and_prunes_expired_entries(self) -> None:
        def fake_post(*_args: Any) -> tuple:
            return 200, b'{"profiles": [{"name": "default", "api_key": "profile-key-test"}]}'

        now = 1000.0
        with patch("plugin.peers._now", return_value=now):
            for i in range(peers.PROFILE_CACHE_MAX + 5):
                peers.peer_profiles(f"https://cache-{i}.example.test", f"key-{i}", http_post=fake_post)
        self.assertLessEqual(len(peers._profile_cache), peers.PROFILE_CACHE_MAX)
        later = now + peers.PROFILE_CACHE_TTL_S + 1
        with patch("plugin.peers._now", return_value=later):
            peers.peer_profiles("https://fresh.example.test", "fresh-key", http_post=fake_post)
        self.assertEqual(len(peers._profile_cache), 1, "expired profile lists are pruned")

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
