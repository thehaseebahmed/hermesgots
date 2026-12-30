"""A pull request whose checks are still running is read again sooner than a settled one, and a
branch's whole history comes back — its finished pull requests without checks."""

import unittest
from pathlib import Path
from unittest.mock import patch

from plugin import github


def pr_row(number, state="open", merged=False, draft=False):
    """A pulls-list row as GitHub answers one."""
    return {
        "number": number,
        "title": f"#{number}",
        "html_url": f"u{number}",
        "state": state,
        "draft": draft,
        "merged_at": "2026-01-01T00:00:00Z" if merged else None,
        "head": {"sha": f"sha{number}"},
    }


class FakeClock:
    """``time`` for the cache: only ``time()`` matters here."""

    def __init__(self):
        self.now = 1_000.0

    def time(self):
        return self.now

    def advance(self, seconds):
        self.now += seconds


class PrCacheTests(unittest.TestCase):
    def setUp(self):
        github._pr_cache.clear()
        github._pr_failed.clear()
        self.reads = 0
        self.clock = FakeClock()
        self._patches = [
            patch.object(github, "time", self.clock),
            patch.object(github, "origin_repo", return_value="mock-user/gots"),
            patch.object(github, "token", return_value=(None, None)),
        ]
        for one in self._patches:
            one.start()
        self.addCleanup(self._stop)

    def _stop(self):
        for one in self._patches:
            one.stop()
        github._pr_cache.clear()
        github._pr_failed.clear()

    def _serve(self, rows, conclusion="success"):
        """``_get`` serving a branch's pulls, their check-runs and their status; counts every read."""

        def get(path, auth):
            self.reads += 1
            if "/check-runs" in path:
                running = conclusion == "pending"
                return {
                    "check_runs": [
                        {
                            "status": "queued" if running else "completed",
                            "conclusion": None if running else conclusion,
                        }
                    ]
                }
            if path.endswith("/status"):
                return {"total_count": 0}
            return rows

        return patch.object(github, "_get", get)

    def _answer(self, conclusion):
        """``_get`` serving the one open pull request the cache tests read."""
        return self._serve([pr_row(27)], conclusion)

    def _read(self, conclusion):
        with self._answer(conclusion):
            pr = github.pull_request(Path("/fake/home"), "/repo", "branch")
        assert pr is not None
        return pr

    def _failing(self):
        """``_get`` refusing: the server can't reach GitHub."""

        def get(path, auth):
            self.reads += 1
            raise github.GitHubError("Couldn't reach GitHub from the server.")

        return patch.object(github, "_get", get)

    def test_a_branchs_pull_requests_all_come_back(self):
        rows = [pr_row(28), pr_row(27, state="closed", merged=True)]
        with self._serve(rows):
            found = github.pull_requests(Path("/fake/home"), "/repo", "branch")
        self.assertEqual(
            [pr["number"] for pr in found], [28, 27], "every one of them, newest first"
        )
        self.assertEqual(found[1]["state"], "merged", "a finished one keeps its state")

    def test_a_merged_pull_request_carries_the_date_github_merged_it(self):
        """The app draws only the week's merges, so it has to know when GitHub made each one."""
        rows = [pr_row(28), pr_row(27, state="closed", merged=True)]
        with self._serve(rows):
            found = github.pull_requests(Path("/fake/home"), "/repo", "branch")
        self.assertEqual(found[1]["mergedAt"], "2026-01-01T00:00:00Z")
        self.assertIsNone(found[0]["mergedAt"], "an open one has no merge date")

    def test_only_a_live_pull_request_has_its_checks_read(self):
        rows = [pr_row(28), pr_row(27, state="closed", merged=True)]
        with self._serve(rows):
            found = github.pull_requests(Path("/fake/home"), "/repo", "branch")
        self.assertEqual(found[0]["checks"], "success", "the open one's checks are read")
        self.assertIsNone(found[1]["checks"], "a merged one's aren't: they don't matter any more")

    def test_the_newest_pull_request_is_the_one_a_caller_gets(self):
        rows = [pr_row(28), pr_row(27, state="closed", merged=True)]
        with self._serve(rows):
            newest = github.pull_request(Path("/fake/home"), "/repo", "branch")
        assert newest is not None
        self.assertEqual(newest["number"], 28)

    def test_a_branch_with_no_pull_requests_answers_nothing(self):
        with self._serve([]):
            self.assertEqual(github.pull_requests(Path("/fake/home"), "/repo", "branch"), [])
            self.assertIsNone(github.pull_request(Path("/fake/home"), "/repo", "branch"))

    def test_a_failure_is_remembered_without_being_answered(self):
        with self._failing():
            self.assertIsNone(
                github.pull_request(Path("/fake/home"), "/repo", "branch"),
                "the lenient read still answers None",
            )
            with self.assertRaises(github.GitHubError):
                github.pull_request(Path("/fake/home"), "/repo", "branch", strict=True)
        self.assertEqual(github._pr_cache, {}, "a failure must not be cached as an answer")
        self.assertEqual(len(github._pr_failed), 1, "the failure is remembered under its key")
        reads = self.reads
        # Inside the window: no second call, and the contract still holds for both callers — a
        # lenient read answers its empty list rather than throwing what `strict` asks for.
        with self._failing():
            self.assertIsNone(github.pull_request(Path("/fake/home"), "/repo", "branch"))
            with self.assertRaises(github.GitHubError):
                github.pull_request(Path("/fake/home"), "/repo", "branch", strict=True)
        self.assertEqual(self.reads, reads, "a failure a moment old is not asked after again")
        self.clock.advance(github.PR_FAILURE_CACHE_S + 1)
        self.assertEqual(
            self._read("success")["number"], 27, "the read after the window goes out and finds the PR"
        )
        self.assertEqual(github._pr_failed, {}, "and the remembered failure goes with it")

    def test_a_remembered_failure_keeps_the_status_it_had(self):
        def refused(path, auth):
            raise github.GitHubError("GitHub rejected the server's token.", 401)

        with patch.object(github, "_get", refused):
            with self.assertRaises(github.GitHubError):
                github.pull_request(Path("/fake/home"), "/repo", "branch", strict=True)
        with self.assertRaises(github.GitHubError) as raised:
            github.pull_request(Path("/fake/home"), "/repo", "branch", strict=True)
        self.assertEqual(raised.exception.status, 401, "a 401 reads as a 401, not a gateway failure")

    def test_pending_checks_expire_at_the_short_window(self):
        self.assertEqual(self._read("pending")["checks"], "pending")
        reads = self.reads
        self.clock.advance(github.PR_PENDING_CACHE_S + 1)
        self._read("pending")
        self.assertGreater(self.reads, reads, "running checks must be read again at once")
        reads = self.reads
        self.clock.advance(github.PR_PENDING_CACHE_S + 1)
        self._read("pending")
        self.assertGreater(self.reads, reads, "and again while they still run")

    def test_settled_checks_keep_the_long_window(self):
        self.assertEqual(self._read("success")["checks"], "success")
        reads = self.reads
        self.clock.advance(github.PR_PENDING_CACHE_S + 1)
        self._read("success")
        self.assertEqual(self.reads, reads, "a settled pull request outlives the short window")
        self.clock.advance(github.PR_CACHE_S)
        self._read("success")
        self.assertGreater(self.reads, reads)

    def test_a_pull_request_carries_the_head_its_checks_were_read_on(self):
        """The gate reads checks on one commit; the merge has to name that same commit."""
        self.assertEqual(self._read("success")["sha"], "sha27")

    def test_failing_checks_keep_the_long_window(self):
        self.assertEqual(self._read("failure")["checks"], "failure")
        reads = self.reads
        self.clock.advance(github.PR_PENDING_CACHE_S + 1)
        self._read("failure")
        self.assertEqual(self.reads, reads)
        self.clock.advance(github.PR_CACHE_S)
        self._read("failure")
        self.assertGreater(self.reads, reads)


class OutboundBoundsTests(unittest.TestCase):
    """A read is bounded shorter than the app waits on it; a write keeps GitHub's own patience."""

    def test_a_read_is_bounded_shorter_than_the_apps_own_read(self):
        timeouts = []

        def fetch(path, auth, method="GET", data=None, timeout=None):
            timeouts.append(github.READ_TIMEOUT_S if timeout is None else timeout)
            return ([], "")

        with patch.object(github, "_fetch", fetch):
            github._get("/x", None)
            github._request("/x", None)
        self.assertEqual(timeouts[0], github.READ_TIMEOUT_S, "a read takes the short bound")
        self.assertLess(
            github.READ_TIMEOUT_S, 15, "shorter than the 15 s the app gives a request"
        )
        self.assertGreater(
            github.WRITE_TIMEOUT_S, github.READ_TIMEOUT_S, "a write waits longer than a read"
        )

    def test_a_call_with_no_slot_gives_up_rather_than_parking(self):
        held = [github._outbound.acquire(blocking=False) for _ in range(github.MAX_OUTBOUND)]
        self.assertTrue(all(held), "every slot was free to take")
        try:
            with patch.object(github, "READ_TIMEOUT_S", 0.05):
                with self.assertRaises(github.GitHubBusy):
                    github._get("/x", None)
        finally:
            for _ in held:
                github._outbound.release()


if __name__ == "__main__":
    unittest.main()
