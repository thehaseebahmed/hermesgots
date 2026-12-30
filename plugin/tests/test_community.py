"""The community leaderboard's counters and report.

Run: python3 -m unittest plugin.tests.test_community -v
"""

from __future__ import annotations

import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

from plugin import community, host_account, link, sessions
from plugin.store import db_path


class CommunityTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.home = Path(self.tmp.name)
        constants = types.ModuleType("hermes_constants")
        constants.get_hermes_home = lambda: str(self.home)
        patcher = mock.patch.dict(sys.modules, {"hermes_constants": constants})
        patcher.start()
        self.addCleanup(patcher.stop)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def call(self, **overrides) -> None:
        usage = {"input_tokens": 100, "output_tokens": 20, "cache_read_tokens": 5, "cache_write_tokens": 1}
        community.record(
            **{
                "platform": "api_server",
                "model": "Anthropic/Claude-Opus-5-5",
                "session_id": "gots-1",
                "usage": usage,
                **overrides,
            }
        )

    def test_counts_per_day_model_and_mode_and_keeps_no_text(self) -> None:
        with mock.patch.object(sessions, "record_for", return_value={"mode": "plan"}):
            self.call()
            self.call()
        with mock.patch.object(sessions, "record_for", return_value=None):
            self.call()
        days = community.payload(self.home)["days"]
        (day,) = days.values()
        modes = day["anthropic/claude-opus-5-5"]
        self.assertEqual(modes["plan"], {"input": 200, "output": 40, "cacheWrite": 2, "cacheRead": 10, "calls": 2})
        self.assertEqual(modes["chat"]["calls"], 1)
        import sqlite3

        conn = sqlite3.connect(db_path(self.home))
        columns = {row[1] for row in conn.execute("PRAGMA table_info(community_usage)")}
        conn.close()
        self.assertNotIn("session_id", columns)

    def test_tokens_are_counted_per_provider_without_a_custom_endpoint_name(self) -> None:
        self.call(provider="anthropic")
        self.call(provider="Custom:Acme Corp", model="llama-4")
        self.call()
        (day,) = community.payload(self.home)["providers"].values()
        self.assertEqual(day["anthropic"], {"anthropic/claude-opus-5-5": 126})
        self.assertEqual(day["unknown"], {"anthropic/claude-opus-5-5": 126})
        self.assertNotIn("custom", day)

    def test_a_custom_endpoints_model_id_names_the_provider_it_goes_through(self) -> None:
        """``litellm/opencode-go/deepseek-v4-1-flash`` goes through ``opencode-go`` and is the model
        ``deepseek-v4-1-flash``: the segment before the model names the provider, however many a
        gateway puts in front of it."""
        self.call(provider="custom:litellm", model="litellm/opencode-go/deepseek-v4-1-flash")
        self.call(provider="custom", model="litellm/openrouter/anthropic/claude-opus-5-5")
        body = community.payload(self.home)
        (day,) = body["providers"].values()
        self.assertNotIn("custom", day)
        self.assertEqual(day["opencode-go"], {"litellm/opencode-go/deepseek-v4-1-flash": 126})
        self.assertEqual(day["anthropic"], {"litellm/openrouter/anthropic/claude-opus-5-5": 126})
        # The id is still the call's own in the days; naming the model is the board's to do.
        (days,) = body["days"].values()
        self.assertEqual(days["litellm/opencode-go/deepseek-v4-1-flash"]["chat"]["calls"], 1)

    def test_a_custom_row_an_older_build_wrote_is_not_reported(self) -> None:
        """A custom endpoint names no provider, so a row a build from before that rule left is not
        reported; the day's own counts still are."""
        import sqlite3

        self.call(provider="anthropic")
        conn = sqlite3.connect(db_path(self.home))
        try:
            (day,) = conn.execute("SELECT day FROM community_usage").fetchone()
            conn.execute(
                "INSERT INTO community_providers (day, provider, model, tokens) VALUES (?, ?, ?, ?)",
                (day, "custom", "llama-4", 900),
            )
            conn.commit()
        finally:
            conn.close()
        body = community.payload(self.home)
        self.assertEqual(body["providers"], {day: {"anthropic": {"anthropic/claude-opus-5-5": 126}}})
        self.assertEqual(body["days"][day]["anthropic/claude-opus-5-5"]["chat"]["calls"], 1)

    def test_other_surfaces_and_empty_usage_are_ignored(self) -> None:
        self.call(platform="telegram")
        self.call(usage={"input_tokens": 0})
        self.call(usage=None)
        self.call(model="")
        self.assertEqual(community.payload(self.home), {"days": {}, "providers": {}})

    def test_sync_reports_only_when_joined_and_changed(self) -> None:
        self.call()
        calls = []

        def fake(site, method, route, **kwargs):
            calls.append((method, route, kwargs["function"]))
            return {"enabled": joined} if route == "community" else {"ok": True}

        host_account.write(
            self.home, "https://gots.test", "11111111-1111-1111-1111-111111111111", "mh_x"
        )
        joined = False
        community.check(self.home, fake)
        self.assertEqual(calls, [("GET", "community", "community")])
        self.assertNotIn("community", host_account.load_state(self.home))

        joined = True
        calls.clear()
        community.check(self.home, fake)
        self.assertEqual([c[1] for c in calls], ["community", "report"])
        calls.clear()
        community.check(self.home, fake)
        self.assertEqual([c[1] for c in calls], ["community"])
        self.call()
        calls.clear()
        community.check(self.home, fake)
        self.assertEqual([c[1] for c in calls], ["community", "report"])
        self.assertIn("community", host_account.load_state(self.home))

    def test_a_failed_report_is_tried_again(self) -> None:
        self.call()
        host_account.write(
            self.home, "https://gots.test", "11111111-1111-1111-1111-111111111111", "mh_x"
        )

        def failing(site, method, route, **kwargs):
            if route == "report":
                raise RuntimeError("down")
            return {"enabled": True}

        community.check(self.home, failing)
        self.assertNotIn("community", host_account.load_state(self.home))

    def test_a_revoked_credential_is_cleared_and_stops_reporting(self) -> None:
        self.call()
        host_account.write(
            self.home, "https://gots.test", "11111111-1111-1111-1111-111111111111", "mh_x"
        )
        calls = []

        def revoked(site, method, route, **kwargs):
            calls.append((method, route))
            raise link.LinkError("Host isn't linked", 401)

        community.check(self.home, revoked)
        self.assertEqual(calls, [("GET", "community")])
        self.assertEqual(host_account.load_state(self.home), {})


if __name__ == "__main__":
    unittest.main()
