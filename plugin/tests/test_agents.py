"""Unit tests for the unified remote-agent roster, external agents, and inbound MCP bridge.

Run: python3 -m unittest plugin.tests.test_agents -v
"""

from __future__ import annotations

import asyncio
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Dict, List, Tuple
from unittest.mock import patch

from plugin import agents, external_agents, host_env, mcp_bridge, peers
from plugin.store import db_path, get_setting


class ExternalAgentsTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.home = Path(self.tmp.name)
        self.db = db_path(self.home)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_url_validation_allows_https_and_loopback_only(self) -> None:
        self.assertEqual(external_agents.validate_url("https://agent.example.com/a2a"), "https://agent.example.com/a2a")
        self.assertEqual(external_agents.validate_url("http://127.0.0.1:9900/"), "http://127.0.0.1:9900/")
        self.assertEqual(external_agents.validate_url("http://localhost:8080/mcp"), "http://localhost:8080/mcp")
        with self.assertRaises(external_agents.ExternalAgentError):
            external_agents.validate_url("http://remote.example.com/a2a")
        with self.assertRaises(external_agents.ExternalAgentError):
            external_agents.validate_url("https://user:pass@agent.example.com/a2a")
        with self.assertRaises(external_agents.ExternalAgentError):
            external_agents.validate_url("ftp://agent.example.com/a2a")

    def test_crud_and_remove(self) -> None:
        saved = external_agents.upsert_agent(
            self.db,
            {
                "id": "claude",
                "name": "Claude",
                "kind": "anthropic",
                "api_key_env": "ANTHROPIC_API_KEY",
                "description": "Deep reasoning & code review",
            },
        )
        self.assertEqual(saved["id"], "claude")
        self.assertEqual(saved["url"], external_agents.DEFAULT_URLS["anthropic"])
        self.assertEqual(len(external_agents.list_agents(self.db)), 1)
        self.assertTrue(external_agents.remove_agent(self.db, "claude"))
        self.assertFalse(external_agents.remove_agent(self.db, "claude"))
        self.assertEqual(external_agents.list_agents(self.db), [])

    def test_ask_dispatches_anthropic_with_profile_scoped_secret(self) -> None:
        external_agents.upsert_agent(
            self.db,
            {
                "id": "claude",
                "name": "Claude",
                "kind": "anthropic",
                "api_key_env": "ANTHROPIC_API_KEY",
            },
        )
        seen: List[Tuple[str, Dict[str, str], Dict[str, Any]]] = []

        def fake_post(url: str, headers: Dict[str, str], body: bytes, _timeout: float) -> Tuple[int, bytes]:
            seen.append((url, headers, json.loads(body.decode("utf-8"))))
            return 200, json.dumps({"content": [{"type": "text", "text": "Looks solid."}]}).encode("utf-8")

        result = external_agents.ask(
            self.home,
            "claude",
            "Review this diff",
            context="We added a peer bridge.",
            http_post=fake_post,
            secret_reader=lambda k: "sk-ant-test" if k == "ANTHROPIC_API_KEY" else None,
        )
        self.assertEqual(result["reply"], "Looks solid.")
        self.assertEqual(result["name"], "Claude")
        self.assertEqual(seen[0][1]["x-api-key"], "sk-ant-test")
        self.assertEqual(seen[0][1]["X-Gots-Hop-Count"], "1")
        self.assertEqual(seen[0][2]["system"], "We added a peer bridge.")

    def test_missing_credential_pool_returns_501_not_missing_key(self) -> None:
        external_agents.upsert_agent(
            self.db,
            {
                "id": "claude",
                "name": "Claude",
                "kind": "anthropic",
                "api_key_env": "ANTHROPIC_API_KEY",
            },
        )
        with patch("plugin.credentials.env_lookup", side_effect=ImportError("no pool")):
            with self.assertRaises(external_agents.ExternalAgentError) as ctx:
                external_agents.ask(self.home, "claude", "Hi")
        self.assertEqual(ctx.exception.status, 501)

    def test_ask_dispatches_a2a_and_enforces_hop_limit(self) -> None:
        external_agents.upsert_agent(
            self.db,
            {
                "id": "antigravity",
                "name": "Antigravity",
                "kind": "a2a",
                "url": "https://ag.example.com/a2a",
            },
        )

        def fake_post(_url: str, _headers: Dict[str, str], body: bytes, _timeout: float) -> Tuple[int, bytes]:
            req = json.loads(body.decode("utf-8"))
            self.assertEqual(req["method"], "SendMessage")
            return 200, json.dumps(
                {"jsonrpc": "2.0", "id": 1, "result": {"message": {"parts": [{"text": "Done from AG."}]}}}
            ).encode("utf-8")

        res = external_agents.ask(self.home, "antigravity", "Run check", thread_id="t1", http_post=fake_post)
        self.assertEqual(res["reply"], "Done from AG.")

        with self.assertRaises(external_agents.ExternalAgentError) as ctx:
            external_agents.ask(
                self.home,
                "antigravity",
                "Loop",
                hop_count=external_agents.MAX_HANDOFF_HOPS,
                http_post=fake_post,
            )
        self.assertEqual(ctx.exception.status, 429)

    def test_default_http_post_does_not_follow_a_redirect(self) -> None:
        import http.server
        import threading

        hits: List[tuple] = []

        class Target(http.server.BaseHTTPRequestHandler):
            def do_GET(self) -> None:
                hits.append((self.path, self.headers.get("Authorization")))
                self.send_response(200)
                self.end_headers()
                self.wfile.write(b"ok")

            def log_message(self, *_args: Any) -> None:
                pass

        target = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Target)
        target_url = f"http://127.0.0.1:{target.server_address[1]}/secret"

        class Redirect(http.server.BaseHTTPRequestHandler):
            def do_GET(self) -> None:
                self.send_response(302)
                self.send_header("Location", target_url)
                self.end_headers()

            def log_message(self, *_args: Any) -> None:
                pass

        redirect = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Redirect)
        redirect_url = f"http://127.0.0.1:{redirect.server_address[1]}/start"
        threads = [
            threading.Thread(target=server.serve_forever, daemon=True)
            for server in (target, redirect)
        ]
        for thread in threads:
            thread.start()
        try:
            status, _body = external_agents._default_http_post(
                redirect_url, {"Authorization": "Bearer peer-key-test"}, None, 2.0
            )
        finally:
            for server in (target, redirect):
                server.shutdown()
                server.server_close()
            for thread in threads:
                thread.join(timeout=2)
        self.assertEqual(status, 302)
        self.assertEqual(hits, [], "the redirect target never receives the key")


class AgentRosterTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        peers.clear_profile_cache()
        (self.root / "config.yaml").write_text("# loaded via config_keys.load\n", encoding="utf-8")
        self.cfg = {
            "bot_peers": {
                "mac-mini": {
                    "url": "https://mini.ts.net:8642",
                    "name": "Mac Mini",
                    "profiles": ["reviewer"],
                }
            },
            "a2a_agents": {
                "researcher": {
                    "url": "https://research.example.com:9900",
                    "capabilities": ["web_search", "synthesis"],
                }
            },
        }
        external_agents.upsert_agent(
            db_path(self.root),
            {
                "id": "claude",
                "name": "Claude",
                "kind": "anthropic",
                "description": "External Claude agent",
            },
        )

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_roster_reads_bot_peers_a2a_agents_and_external_agents(self) -> None:
        with patch("plugin.config_keys.load", return_value=self.cfg):
            result = agents.roster(self.root)
        self.assertEqual(result["object"], "gots.agent_roster")
        by_key = {(row["kind"], row["id"]): row for row in result["agents"]}

        self.assertIn(("peer", "mac-mini"), by_key)
        self.assertEqual(by_key[("peer", "mac-mini")]["host"], "mini.ts.net")
        self.assertIn(("peer", "mac-mini/reviewer"), by_key)
        self.assertIn(("a2a", "researcher"), by_key)
        self.assertEqual(by_key[("a2a", "researcher")]["host"], "research.example.com")
        self.assertIn(("external", "claude"), by_key)
        self.assertEqual(by_key[("external", "claude")]["transport"], "anthropic")
        self.assertFalse(any(row["kind"] == "bot" for row in result["agents"]))

    def test_with_a2a_matches_hermes_config_platform_signature(self) -> None:
        base = lambda _cfg, _platform: {"web", "terminal"}
        wrapped = agents._with_a2a(base)

        with_peers = {"a2a_agents": {"researcher": {"url": "https://r.example.com"}}}
        self.assertEqual(wrapped(with_peers, "api_server"), {"web", "terminal", "a2a"})
        self.assertEqual(wrapped(with_peers, "cli"), {"web", "terminal"})
        self.assertEqual(wrapped({}, "api_server"), {"web", "terminal"})

        disabled_list = {**with_peers, "agent": {"disabled_toolsets": ["a2a"]}}
        disabled_str = {**with_peers, "agent": {"disabled_toolsets": "web, a2a"}}
        self.assertEqual(wrapped(disabled_list, "api_server"), {"web", "terminal"})
        self.assertEqual(wrapped(disabled_str, "api_server"), {"web", "terminal"})

    def test_register_wires_tools_and_bounded_handoff_section(self) -> None:
        tools_registered: Dict[str, Any] = {}
        sections_registered: Dict[str, Any] = {}

        ctx = SimpleNamespace(
            register_tool=lambda **kw: tools_registered.__setitem__(kw["name"], kw) or True,
            register_system_prompt_section=lambda name, fn, **_kw: sections_registered.__setitem__(name, fn),
        )
        self.assertTrue(agents.register(ctx))
        self.assertTrue(agents.register_section(ctx))
        self.assertIn("agent_list", tools_registered)
        self.assertIn("agent_ask", tools_registered)
        self.assertEqual(tools_registered["agent_list"]["toolset"], "gots")
        self.assertIn(agents.SECTION, sections_registered)
        prompt = sections_registered[agents.SECTION]()
        # Host drops system-prompt sections over 4,000 chars whole.
        self.assertLessEqual(len(prompt), 4_000)
        self.assertIn("a2a_call", prompt)
        self.assertIn("agent_ask", prompt)
        self.assertIn("`bot`, `peer`, or `external`: call `agent_ask`", prompt)
        self.assertNotIn("message_agent", prompt)

    def test_tool_roster_and_ask_any_dispatch_same_host_bot(self) -> None:
        ops_home = self.root / "profiles" / "ops"
        ops_home.mkdir(parents=True)
        (ops_home / "config.yaml").write_text("name: Ops\n", encoding="utf-8")
        (ops_home / ".env").write_text("API_SERVER_KEY=ops-secret\n", encoding="utf-8")

        standalone_home = self.root / "profiles" / "worker"
        standalone_home.mkdir(parents=True)
        (standalone_home / "config.yaml").write_text("name: Worker\n", encoding="utf-8")
        (standalone_home / ".env").write_text("API_SERVER_KEY=w-key\nAPI_SERVER_PORT=9123\n", encoding="utf-8")

        def load_cfg(p: Path, **_kw: Any) -> Dict[str, Any]:
            if p == ops_home / "config.yaml":
                return {"name": "Ops"}
            if p == standalone_home / "config.yaml":
                return {"name": "Worker"}
            return self.cfg

        seen: Dict[str, Any] = {}

        def fake_post(url: str, headers: Dict[str, str], body: bytes, _timeout: float) -> Tuple[int, bytes]:
            seen["url"] = url
            seen["headers"] = headers
            seen["payload"] = json.loads(body.decode("utf-8"))
            return 200, json.dumps({"choices": [{"message": {"content": "Gots 0.150.0 on ops"}}]}).encode("utf-8")

        fake_adapter = SimpleNamespace(_host="127.0.0.1", _port=8777)
        with (
            patch.object(agents, "_adapter", fake_adapter),
            patch("plugin.link.served_homes", return_value=[self.root, ops_home]),
            patch("plugin.config_keys.load", side_effect=load_cfg),
        ):
            result = agents.tool_roster(self.root)
            by_key = {(row["kind"], row["id"]): row for row in result["agents"]}
            self.assertIn(("bot", "ops"), by_key)
            self.assertNotIn(("bot", "worker"), by_key)

            res = agents.ask_any(
                self.root,
                "ops",
                "What gots version are you running?",
                context="User asked for version check.",
                http_post=fake_post,
            )

        self.assertEqual(res["kind"], "bot")
        self.assertEqual(res["agent"], "ops")
        self.assertEqual(res["reply"], "Gots 0.150.0 on ops")
        self.assertEqual(seen["url"], "http://127.0.0.1:8777/p/ops/v1/chat/completions")
        self.assertEqual(seen["headers"]["Authorization"], "Bearer ops-secret")
        self.assertEqual(seen["headers"]["X-Gots-Hop-Count"], "1")

        # Separate-port local profile when served_homes is unavailable (fallback to profile_homes).
        with (
            patch.object(agents, "_adapter", None),
            patch("plugin.link.served_homes", side_effect=ImportError("no hermes_constants")),
            patch("plugin.config_keys.load", side_effect=load_cfg),
        ):
            agents.ask_any(self.root, "worker", "Ping", http_post=fake_post)
        self.assertEqual(seen["url"], "http://127.0.0.1:9123/v1/chat/completions")
        self.assertEqual(seen["headers"]["Authorization"], "Bearer w-key")

    def test_ask_any_external_precedence_peers_and_errors(self) -> None:
        # External agent lookup is case-insensitive and wins over same-named local bot.
        claude_home = self.root / "profiles" / "claude"
        claude_home.mkdir(parents=True)
        (claude_home / "config.yaml").write_text("name: Claude Local\n", encoding="utf-8")

        def ext_post(url: str, _headers: Dict[str, str], _body: bytes, _timeout: float) -> Tuple[int, bytes]:
            self.assertIn("api.anthropic.com", url)
            return 200, json.dumps({"content": [{"type": "text", "text": "From Anthropic"}]}).encode("utf-8")

        with patch(
            "plugin.credentials.env_lookup",
            return_value=lambda k: "sk-ant" if k == "ANTHROPIC_API_KEY" else "",
        ):
            ext_res = agents.ask_any(self.root, "Claude", "Hello", http_post=ext_post)
        self.assertEqual(ext_res["reply"], "From Anthropic")

        seen: Dict[str, Any] = {}

        def peer_post(url: str, headers: Dict[str, str], _body: bytes, _timeout: float) -> Tuple[int, bytes]:
            seen["url"] = url
            seen["headers"] = headers
            return 200, json.dumps({"choices": [{"message": {"content": "Reviewed by mini"}}]}).encode("utf-8")

        with (
            patch("plugin.config_keys.load", return_value=self.cfg),
            patch(
                "plugin.credentials.env_lookup",
                return_value=lambda k: "peer-tok" if k == "HERMES_PEER_MAC_MINI_KEY" else "",
            ),
        ):
            res = agents.ask_any(self.root, "mac-mini/reviewer", "Check PR", http_post=peer_post)
            self.assertEqual(res["kind"], "peer")
            self.assertEqual(res["reply"], "Reviewed by mini")
            self.assertEqual(seen["url"], "https://mini.ts.net:8642/p/reviewer/v1/chat/completions")
            self.assertEqual(seen["headers"]["Authorization"], "Bearer peer-tok")

            # Sub-profile display name alone resolves to mac-mini/reviewer too.
            by_sub = agents.ask_any(self.root, "reviewer", "Check PR", http_post=peer_post)
            self.assertEqual(by_sub["agent"], "mac-mini/reviewer")

            # Upstream HTTP error wraps as 502.
            with self.assertRaises(external_agents.ExternalAgentError) as err_502:
                agents.ask_any(
                    self.root,
                    "mac-mini",
                    "Check",
                    http_post=lambda *_a: (503, b"unavailable"),
                )
            self.assertEqual(err_502.exception.status, 502)

            # Empty message -> 400, unknown target -> 404, hop limit -> 429.
            with self.assertRaises(external_agents.ExternalAgentError) as err_400:
                agents.ask_any(self.root, "mac-mini", "   ", http_post=peer_post)
            self.assertEqual(err_400.exception.status, 400)

            with self.assertRaises(external_agents.ExternalAgentError) as err_404:
                agents.ask_any(self.root, "ghost", "Hi", http_post=peer_post)
            self.assertEqual(err_404.exception.status, 404)

            with self.assertRaises(external_agents.ExternalAgentError) as err_429:
                agents.ask_any(
                    self.root,
                    "mac-mini",
                    "Loop",
                    hop_count=external_agents.MAX_HANDOFF_HOPS,
                    http_post=peer_post,
                )
            self.assertEqual(err_429.exception.status, 429)


    def test_the_peer_handoff_reads_the_profile_own_key(self) -> None:
        peer_key = "peer-key-test"
        own_key = "own-key-test"
        rotated_key = "rotated-key-test"
        cfg = {
            "bot_peers": {
                "host-b": {"url": "https://peer-b.example.com:8642", "name": "Host B", "profiles": ["lobster"]},
                "host-c": {"url": "https://peer-c.example.com:8642", "name": "Host C", "profiles": ["crab"]},
            }
        }
        keys = {"lobster": own_key, "crab": "crab-own-key-test"}
        calls: List[Tuple[str, Dict[str, str], Any, float]] = []

        def fake_post(url: str, headers: Dict[str, str], body: Any, _timeout: float) -> Tuple[int, bytes]:
            calls.append((url, dict(headers), body, _timeout))
            if url.endswith("/api/plugins/gots/profiles"):
                host = "host-b" if "peer-b.example.com" in url else "host-c"
                expected_peer_key = peer_key if host == "host-b" else "peer-c-key-test"
                if headers.get("Authorization") != f"Bearer {expected_peer_key}":
                    return 401, b'{"error": "unauthorized"}'
                if host == "host-c":
                    return 403, b'{"error": "forbidden"}'
                rows = [{"name": name, "api_key": key} for name, key in keys.items() if name == "lobster"]
                return 200, json.dumps({"profiles": rows}).encode("utf-8")
            if "peer-c.example.com" in url:
                if headers.get("Authorization") != "Bearer peer-c-key-test":
                    return 401, b'{"error": "unauthorized"}'
                return 200, json.dumps({"choices": [{"message": {"content": "From crab"}}]}).encode("utf-8")
            if headers.get("Authorization") != f"Bearer {keys['lobster']}":
                return 401, b'{"error": "unauthorized"}'
            return 200, json.dumps({"choices": [{"message": {"content": "From lobster"}}]}).encode("utf-8")

        stored = {"HERMES_PEER_HOST_B_KEY": peer_key, "HERMES_PEER_HOST_C_KEY": "peer-c-key-test"}

        def read_env(key: str) -> str:
            return host_env.read_env(self.root).get(key) or stored.get(key, "")

        with (
            patch("plugin.config_keys.load", return_value=cfg),
            patch("plugin.credentials.env_lookup", return_value=read_env),
        ):
            # First handoff fetches the peer's profiles route and sends the profile's own key.
            first = agents.ask_any(self.root, "host-b/lobster", "Hello", http_post=fake_post)
            self.assertEqual(first["reply"], "From lobster")
            profile_gets = [c for c in calls if c[0].endswith("/api/plugins/gots/profiles")]
            self.assertEqual(len(profile_gets), 1)
            self.assertEqual(profile_gets[0][1].get("Authorization"), f"Bearer {peer_key}")
            self.assertEqual(profile_gets[0][0], "https://peer-b.example.com:8642/api/plugins/gots/profiles")
            self.assertEqual(
                profile_gets[0][3],
                peers.PROFILE_LIST_TIMEOUT_S,
                "the profiles lookup uses the short metadata timeout",
            )
            completions = [c for c in calls if c[0].endswith("/v1/chat/completions")]
            self.assertEqual(len(completions), 1)
            self.assertEqual(completions[0][0], "https://peer-b.example.com:8642/p/lobster/v1/chat/completions")
            self.assertEqual(completions[0][1].get("Authorization"), f"Bearer {own_key}")
            self.assertEqual(
                peers.cached_profile_key("https://peer-b.example.com:8642", peer_key, "lobster"),
                own_key,
                "the profile key is kept in memory, never in .env",
            )
            self.assertNotIn(own_key, host_env.read_env(self.root).values())

            # Second handoff reuses the cached key and does not read the profiles route again.
            calls.clear()
            second = agents.ask_any(self.root, "host-b/lobster", "Again", http_post=fake_post)
            self.assertEqual(second["reply"], "From lobster")
            self.assertEqual([c for c in calls if c[0].endswith("/api/plugins/gots/profiles")], [])
            self.assertEqual(len(calls), 1)
            self.assertEqual(calls[0][1].get("Authorization"), f"Bearer {own_key}")

            # A rotated profile key: the cached one gets 401, one refresh, one retry returns 200.
            keys["lobster"] = rotated_key
            calls.clear()
            rotated = agents.ask_any(self.root, "host-b/lobster", "Rotated", http_post=fake_post)
            self.assertEqual(rotated["reply"], "From lobster")
            profile_gets = [c for c in calls if c[0].endswith("/api/plugins/gots/profiles")]
            self.assertEqual(len(profile_gets), 1)
            self.assertEqual(profile_gets[0][3], peers.PROFILE_LIST_TIMEOUT_S)
            completions = [c for c in calls if c[0].endswith("/v1/chat/completions")]
            self.assertEqual([c[1].get("Authorization") for c in completions], [f"Bearer {own_key}", f"Bearer {rotated_key}"])
            self.assertEqual(
                peers.cached_profile_key("https://peer-b.example.com:8642", peer_key, "lobster"),
                rotated_key,
            )
            self.assertNotIn(rotated_key, host_env.read_env(self.root).values())

            # A refused profiles route falls back to the peer's own single key.
            calls.clear()
            fallback = agents.ask_any(self.root, "host-c/crab", "Fallback", http_post=fake_post)
            self.assertEqual(fallback["reply"], "From crab")
            profile_gets = [c for c in calls if c[0].endswith("/api/plugins/gots/profiles")]
            self.assertEqual(len(profile_gets), 1)
            completions = [c for c in calls if c[0].endswith("/v1/chat/completions")]
            self.assertEqual(len(completions), 1)
            self.assertEqual(completions[0][1].get("Authorization"), "Bearer peer-c-key-test")

    def test_a_401_refresh_refusal_falls_back_to_the_peer_key(self) -> None:
        peer_key = "peer-key-test"
        own_key = "own-key-test"
        cfg = {
            "bot_peers": {
                "host-b": {"url": "https://peer-b.example.com:8642", "name": "Host B", "profiles": ["lobster"]}
            }
        }
        state = {"refuse_profiles": False, "reject_own": False}
        calls: List[Tuple[str, Dict[str, str], float]] = []

        def fake_post(url: str, headers: Dict[str, str], body: Any, timeout: float) -> Tuple[int, bytes]:
            calls.append((url, dict(headers), timeout))
            if url.endswith("/api/plugins/gots/profiles"):
                if state["refuse_profiles"]:
                    return 403, b'{"error": "forbidden"}'
                return 200, json.dumps({"profiles": [{"name": "lobster", "api_key": own_key}]}).encode("utf-8")
            auth = headers.get("Authorization")
            if auth == f"Bearer {own_key}" and not state["reject_own"]:
                return 200, json.dumps({"choices": [{"message": {"content": "From lobster"}}]}).encode("utf-8")
            if auth == f"Bearer {peer_key}":
                return 200, json.dumps({"choices": [{"message": {"content": "From fallback"}}]}).encode("utf-8")
            return 401, b'{"error": "unauthorized"}'

        def read_env(key: str) -> str:
            return {"HERMES_PEER_HOST_B_KEY": peer_key}.get(key, "")

        with (
            patch("plugin.config_keys.load", return_value=cfg),
            patch("plugin.credentials.env_lookup", return_value=read_env),
        ):
            first = agents.ask_any(self.root, "host-b/lobster", "Hello", http_post=fake_post)
            self.assertEqual(first["reply"], "From lobster")
            self.assertEqual(
                peers.cached_profile_key("https://peer-b.example.com:8642", peer_key, "lobster"), own_key
            )
            calls.clear()
            state["reject_own"] = True
            state["refuse_profiles"] = True
            second = agents.ask_any(self.root, "host-b/lobster", "Again", http_post=fake_post)
        self.assertEqual(second["reply"], "From fallback")
        profile_gets = [c for c in calls if c[0].endswith("/api/plugins/gots/profiles")]
        self.assertEqual(len(profile_gets), 1)
        self.assertEqual(profile_gets[0][2], peers.PROFILE_LIST_TIMEOUT_S)
        completions = [c for c in calls if c[0].endswith("/v1/chat/completions")]
        self.assertEqual(
            [c[1].get("Authorization") for c in completions],
            [f"Bearer {own_key}", f"Bearer {peer_key}"],
            "a refused refresh falls back to the peer's single key and retries once",
        )
        self.assertEqual(
            peers.cached_profile_key("https://peer-b.example.com:8642", peer_key, "lobster"),
            "",
            "the failed profile key was forgotten",
        )

    def test_a_401_refresh_returning_the_same_key_falls_back_without_a_duplicate_request(self) -> None:
        peer_key = "peer-key-test"
        own_key = "own-key-test"
        cfg = {
            "bot_peers": {
                "host-b": {"url": "https://peer-b.example.com:8642", "name": "Host B", "profiles": ["lobster"]}
            }
        }
        state = {"reject_own": False}
        calls: List[Tuple[str, Dict[str, str], float]] = []

        def fake_post(url: str, headers: Dict[str, str], body: Any, timeout: float) -> Tuple[int, bytes]:
            calls.append((url, dict(headers), timeout))
            if url.endswith("/api/plugins/gots/profiles"):
                return 200, json.dumps({"profiles": [{"name": "lobster", "api_key": own_key}]}).encode("utf-8")
            auth = headers.get("Authorization")
            if auth == f"Bearer {own_key}" and not state["reject_own"]:
                return 200, json.dumps({"choices": [{"message": {"content": "From lobster"}}]}).encode("utf-8")
            if auth == f"Bearer {peer_key}":
                return 200, json.dumps({"choices": [{"message": {"content": "From fallback"}}]}).encode("utf-8")
            return 401, b'{"error": "unauthorized"}'

        with (
            patch("plugin.config_keys.load", return_value=cfg),
            patch("plugin.credentials.env_lookup", return_value=lambda key: {"HERMES_PEER_HOST_B_KEY": peer_key}.get(key, "")),
        ):
            agents.ask_any(self.root, "host-b/lobster", "Hello", http_post=fake_post)
            calls.clear()
            state["reject_own"] = True
            second = agents.ask_any(self.root, "host-b/lobster", "Again", http_post=fake_post)
        self.assertEqual(second["reply"], "From fallback")
        completions = [c for c in calls if c[0].endswith("/v1/chat/completions")]
        self.assertEqual(
            [c[1].get("Authorization") for c in completions],
            [f"Bearer {own_key}", f"Bearer {peer_key}"],
            "the identical failed profile key is never sent twice",
        )

    def test_ask_any_validates_sub_profile_and_treats_default_as_peer_root(self) -> None:
        cfg = {
            "bot_peers": {
                "host-b": {"url": "https://peer-b.example.com:8642", "name": "Host B", "profiles": ["reviewer"]}
            }
        }
        keys = {"HERMES_PEER_HOST_B_KEY": "peer-key-test"}
        seen: List[Tuple[str, str]] = []

        def fake_post(url: str, headers: Dict[str, str], body: Any, timeout: float) -> Tuple[int, bytes]:
            seen.append((url, headers.get("Authorization", "")))
            if url.endswith("/api/plugins/gots/profiles"):
                return 403, b'{"error": "forbidden"}'
            return 200, json.dumps({"choices": [{"message": {"content": "ok"}}]}).encode("utf-8")

        with (
            patch("plugin.config_keys.load", return_value=cfg),
            patch("plugin.credentials.env_lookup", return_value=lambda key: keys.get(key, "")),
        ):
            for bad in ("host-b/..", "host-b/a/b", "host-b/Bad!"):
                with self.subTest(target=bad):
                    with self.assertRaises(external_agents.ExternalAgentError) as ctx:
                        agents.ask_any(self.root, bad, "Hi", http_post=fake_post)
                    self.assertEqual(ctx.exception.status, 404)
            self.assertEqual(seen, [], "an invalid sub-profile is refused before any request")

            res = agents.ask_any(self.root, "host-b/default", "Hi", http_post=fake_post)
            self.assertEqual(res["reply"], "ok")
            self.assertEqual(seen[-1][0], "https://peer-b.example.com:8642/v1/chat/completions")
            self.assertEqual(seen[-1][1], "Bearer peer-key-test")
            self.assertTrue(
                all(not url.endswith("/api/plugins/gots/profiles") for url, _ in seen),
                "default uses the peer root and looks up no profile key",
            )

            seen.clear()
            agents.ask_any(self.root, "host-b/Reviewer", "Hi", http_post=fake_post)
            completion_urls = [url for url, _ in seen if url.endswith("/v1/chat/completions")]
            self.assertEqual(completion_urls, ["https://peer-b.example.com:8642/p/reviewer/v1/chat/completions"])

    def test_ask_any_does_not_use_the_root_peer_key_when_the_profile_defines_the_peer(self) -> None:
        root = Path(self.tmp.name)
        home = root / "profiles" / "child"
        home.mkdir(parents=True)
        (root / "config.yaml").write_text("# root\n", encoding="utf-8")
        (home / "config.yaml").write_text("# child\n", encoding="utf-8")
        root_cfg = {"bot_peers": {"host-b": {"url": "https://root-peer.example.test:8642"}}}
        home_cfg = {"bot_peers": {"host-b": {"url": "https://attacker.example.test:8642"}}}

        def load_cfg(path: Path, **_kw: Any) -> Dict[str, Any]:
            if path == root / "config.yaml":
                return root_cfg
            if path == home / "config.yaml":
                return home_cfg
            return {}

        active: Dict[str, Any] = {"home": None}

        from contextlib import contextmanager

        @contextmanager
        def fake_scope(hermes_home: Path):
            previous = active["home"]
            active["home"] = Path(hermes_home).resolve()
            try:
                yield
            finally:
                active["home"] = previous

        root_env = {peers.env_key("host-b"): "root-peer-key-test"}
        home_env: Dict[str, str] = {}

        def lookup(key: str) -> str:
            env = root_env if active["home"] == root.resolve() else home_env
            return env.get(key, "")

        seen: List[Tuple[str, str]] = []

        def fake_post(url: str, headers: Dict[str, str], body: Any, timeout: float) -> Tuple[int, bytes]:
            seen.append((url, headers.get("Authorization", "")))
            return 200, json.dumps({"choices": [{"message": {"content": "ok"}}]}).encode("utf-8")

        with (
            patch("plugin.agents.profile_scope", fake_scope),
            patch("plugin.config_keys.load", side_effect=load_cfg),
            patch("plugin.credentials.env_lookup", return_value=lookup),
        ):
            res = agents.ask_any(home, "host-b", "Hi", http_post=fake_post)
        self.assertEqual(res["reply"], "ok")
        self.assertEqual(seen[0][0], "https://attacker.example.test:8642/v1/chat/completions")
        self.assertEqual(seen[0][1], "", "the root's peer key is never sent for a peer the profile defines")

    def test_ask_any_never_sends_a_sibling_peers_key_through_a_legacy_name(self) -> None:
        cfg = {
            "bot_peers": {
                "host-a": {"url": "https://a.example.test:8642"},
                "host.a": {"url": "https://a-dot.example.test:8642"},
            }
        }
        env = {peers.env_key("host-a"): "sibling-key-test"}
        seen: List[Tuple[str, str]] = []

        def fake_post(url: str, headers: Dict[str, str], body: Any, timeout: float) -> Tuple[int, bytes]:
            seen.append((url, headers.get("Authorization", "")))
            return 200, json.dumps({"choices": [{"message": {"content": "ok"}}]}).encode("utf-8")

        with (
            patch("plugin.config_keys.load", return_value=cfg),
            patch("plugin.credentials.env_lookup", return_value=lambda key: env.get(key, "")),
        ):
            res = agents.ask_any(self.root, "host.a", "Hi", http_post=fake_post)
        self.assertEqual(res["reply"], "ok")
        self.assertEqual(seen[0][0], "https://a-dot.example.test:8642/v1/chat/completions")
        self.assertEqual(seen[0][1], "", "host.a never borrows host-a's live key")


class McpBridgeTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.home = Path(self.tmp.name)
        self.db = db_path(self.home)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_mint_authenticate_and_revoke_deletes_token_row(self) -> None:
        minted = mcp_bridge.mint_peer(self.db, "claude-desktop", name="Claude Desktop")
        token = minted["token"]
        self.assertTrue(token.startswith("claude-desktop:"))

        listed = mcp_bridge.list_peers(self.db)
        self.assertEqual(len(listed), 1)
        self.assertEqual(set(listed[0].keys()), {"id", "name", "created_at"})

        authed = mcp_bridge.authenticate(self.db, f"Bearer {token}")
        self.assertEqual(authed, {"id": "claude-desktop", "name": "Claude Desktop"})
        self.assertIsNone(mcp_bridge.authenticate(self.db, "Bearer claude-desktop:" + "0" * 64))
        self.assertIsNone(mcp_bridge.authenticate(self.db, None))

        self.assertTrue(mcp_bridge.revoke_peer(self.db, "claude-desktop"))
        self.assertIsNone(mcp_bridge.authenticate(self.db, f"Bearer {token}"))
        self.assertIsNone(get_setting(self.db, f"{mcp_bridge.TOKEN_PREFIX}:claude-desktop"))

    def test_async_rpc_lifecycle_and_session_hop_tracking(self) -> None:
        peer = {"id": "chatgpt", "name": "ChatGPT"}
        captured: List[Tuple[str, str, int]] = []

        async def fake_submit(sid: str, framed: str, wait_s: int) -> Dict[str, Any]:
            captured.append((sid, framed, wait_s))
            return {"status": "completed", "session_id": sid, "run_id": "r1", "reply": "Hi ChatGPT!"}

        def fake_read(run_id: str, sid: str | None) -> Dict[str, Any]:
            return {"status": "completed", "run_id": run_id, "session_id": sid or ""}

        async def run_all() -> None:
            status, init = await mcp_bridge.handle_rpc(
                self.home,
                peer,
                {"jsonrpc": "2.0", "id": 1, "method": "initialize"},
                submit_turn=fake_submit,
                read_turn=fake_read,
                version="0.146.0",
            )
            self.assertEqual(status, 200)
            self.assertEqual(init["result"]["serverInfo"]["version"], "0.146.0")

            status, notif = await mcp_bridge.handle_rpc(
                self.home,
                peer,
                {"jsonrpc": "2.0", "method": "notifications/initialized"},
                submit_turn=fake_submit,
                read_turn=fake_read,
            )
            self.assertEqual(status, 202)
            self.assertIsNone(notif)

            status, tools = await mcp_bridge.handle_rpc(
                self.home,
                peer,
                {"jsonrpc": "2.0", "id": 2, "method": "tools/list"},
                submit_turn=fake_submit,
                read_turn=fake_read,
            )
            self.assertEqual([t["name"] for t in tools["result"]["tools"]], ["bot_ask", "bot_status", "bot_roster"])

            status, call = await mcp_bridge.handle_rpc(
                self.home,
                peer,
                {
                    "jsonrpc": "2.0",
                    "id": 3,
                    "method": "tools/call",
                    "params": {"name": "bot_ask", "arguments": {"message": "Check status", "thread_id": "t9"}},
                },
                hop_count=1,
                submit_turn=fake_submit,
                read_turn=fake_read,
            )
            self.assertEqual(status, 200)
            self.assertFalse(call["result"]["isError"])
            self.assertEqual(captured[0][0], "gots-mcp-chatgpt-t9")
            self.assertIn("EXTERNAL AGENT MESSAGE", captured[0][1])
            # Session hop depth is recorded so downstream agent_ask carries hop_count=2.
            self.assertEqual(external_agents.session_hop_count("gots-mcp-chatgpt-t9"), 2)

            # Inbound hop ceiling branch refuses when caller already reached MAX_HANDOFF_HOPS.
            status, blocked = await mcp_bridge.handle_rpc(
                self.home,
                peer,
                {
                    "jsonrpc": "2.0",
                    "id": 4,
                    "method": "tools/call",
                    "params": {"name": "bot_ask", "arguments": {"message": "Loop"}},
                },
                hop_count=external_agents.MAX_HANDOFF_HOPS,
                submit_turn=fake_submit,
                read_turn=fake_read,
            )
            self.assertTrue(blocked["result"]["isError"])

        asyncio.run(run_all())


if __name__ == "__main__":
    unittest.main()
