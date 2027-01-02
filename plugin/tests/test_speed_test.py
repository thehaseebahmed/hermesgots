"""The provider speed test: its figures, its order, its engine over a faked API server, and its routes.

Run: python3 -m unittest plugin.tests.test_speed_test -v
"""

from __future__ import annotations

import asyncio
import shutil
import tempfile
import threading
import time
import unittest
from pathlib import Path
from typing import Any, Dict, List, Optional
from unittest import mock

import plugin
from plugin import outbox, speed_probe, speed_test
from plugin.store import db_path
from plugin.tests._helpers import FakeWeb, RouteAdapter, route, temp_hermes_home, wire

SOLVED = Path(__file__).parent / "fixtures" / "speed_ledger_solved.py"


def call(started: float, first: Optional[float], ended: float, out: int = 100, **more: Any) -> Dict[str, Any]:
    return {
        "started": started,
        "first": first,
        "ended": ended,
        "input": more.get("input", 900),
        "output": out,
        "cache_read": more.get("cache_read", 0),
        "cache_write": more.get("cache_write", 100),
        "reasoning": 0,
        "cache_reported": more.get("cache_reported", True),
        "provider": more.get("provider", "openrouter"),
        "model": more.get("model", "m"),
        "response_model": more.get("response_model", ""),
        "base_url": more.get("base_url", ""),
    }


class FiguresTest(unittest.TestCase):
    def test_a_sessions_figures_come_from_its_calls(self) -> None:
        figures = speed_test._session_figures(
            [call(0, 0.5, 2.5, out=100), call(10, 11.5, 12.5, out=100, cache_read=800, input=100)]
        )
        # First tokens 0.5 s and 1.5 s; 200 tokens over 2 s + 1 s of generation.
        self.assertAlmostEqual(figures["first_token_s"], 1.0)
        self.assertAlmostEqual(figures["tokens_per_s"], 200 / 3)
        # 800 read of 1000 + 1000 prompt tokens.
        self.assertAlmostEqual(figures["cache"], 0.4)

    def test_a_call_that_streamed_nothing_counts_from_its_start_and_says_no_first_token(self) -> None:
        figures = speed_test._session_figures([call(0, None, 4, out=200)])
        self.assertIsNone(figures["first_token_s"])
        self.assertAlmostEqual(figures["tokens_per_s"], 50)

    def test_a_provider_that_reports_no_cache_has_no_cache_figure_rather_than_zero(self) -> None:
        figures = speed_test._session_figures([call(0, 1, 2, cache_reported=False, cache_write=0)])
        self.assertIsNone(figures["cache"])

    def test_no_calls_say_nothing(self) -> None:
        self.assertEqual(
            speed_test._session_figures([]), {"first_token_s": None, "tokens_per_s": None, "cache": None}
        )

    def test_a_summary_takes_job_time_from_passed_sessions_only_and_leaves_fallbacks_out(self) -> None:
        contestant = {
            "provider": "openrouter",
            "model": "m",
            "sessions": [
                {"state": "passed", "started_at": 0, "ended_at": 30, "calls": [call(0, 1, 2)], "cost_usd": 0.01},
                {"state": "passed", "started_at": 0, "ended_at": 50, "calls": [call(0, 2, 3)], "cost_usd": 0.03},
                {"state": "failed", "started_at": 0, "ended_at": 5, "calls": [call(0, 3, 4)]},
                {"state": "passed", "started_at": 0, "ended_at": 900, "calls": [call(0, 9, 10)], "fell_back": True},
                {"state": "running"},
            ],
        }
        found = speed_test.summary(contestant)
        self.assertEqual((found["done"], found["passed"], found["counted"], found["fell_back"]), (4, 2, 3, 1))
        self.assertEqual(found["job_s"], {"median": 40, "min": 30, "max": 50, "n": 2})
        self.assertEqual(found["first_token_s"]["median"], 2)
        self.assertEqual((found["first_token_s"]["min"], found["first_token_s"]["max"]), (1, 3))
        self.assertAlmostEqual(found["cost_usd"], 0.04)

    def test_a_response_model_unlike_the_one_asked_for_is_named(self) -> None:
        contestant = {
            "provider": "openrouter",
            "model": "m",
            "sessions": [{"state": "passed", "calls": [call(0, 1, 2, response_model="m-2026-01-01")]}],
        }
        self.assertEqual(speed_test.summary(contestant)["served_as"], ["m-2026-01-01"])

    def test_a_call_on_another_provider_or_model_is_a_fallback(self) -> None:
        mine = {"provider": "openrouter", "model": "m"}
        self.assertFalse(speed_test.fell_back(mine, [call(0, 1, 2)]))
        self.assertTrue(speed_test.fell_back(mine, [call(0, 1, 2), call(0, 1, 2, provider="anthropic")]))
        self.assertTrue(speed_test.fell_back(mine, [call(0, 1, 2, model="small")]))

    def test_hermes_naming_a_providers_endpoint_custom_is_no_fallback_unless_the_address_moves(self) -> None:
        mine = {"provider": "fast", "model": "m"}
        same = [call(0, 1, 2, provider="custom", base_url="http://a/v1") for _ in range(2)]
        self.assertFalse(speed_test.fell_back(mine, same))
        self.assertFalse(speed_test.fell_back({"provider": "custom:fast", "model": "m"}, same))
        moved = [same[0], call(0, 1, 2, provider="custom", base_url="http://b/v1")]
        self.assertTrue(speed_test.fell_back(mine, moved))


def ran(job: float, first: float = 1, speed: float = 100, cache: Optional[float] = 0.5, state="passed", **more):
    """A finished session with exactly these figures."""
    read = int(1000 * (cache or 0))
    one = call(0, first, first + 1, out=int(speed), input=1000 - read, cache_read=read, cache_write=0,
               cache_reported=cache is not None)
    return {"state": state, "started_at": 0, "ended_at": job, "calls": [one], **more}


def scored(*contestants, held=()):
    test = {"runs": len(contestants[0]), "contestants": [{"provider": str(i), "model": "m", "sessions": list(c)}
                                                         for i, c in enumerate(contestants)]}
    for contestant, n in zip(test["contestants"], held):
        contestant["concurrency"] = {"held": n}
    return speed_test.scores(test)


class ScoreTest(unittest.TestCase):
    def test_a_round_is_each_figure_against_the_rounds_best_by_weight(self) -> None:
        got = scored([ran(20, first=1, speed=100, cache=0.8)], [ran(40, first=2, speed=50, cache=0.2)])
        # Half the best on job, first token and speed (40 + 20 + 20), a quarter on cache (20).
        self.assertEqual(got["rounds"], [{"n": 1, "scores": [100, 45], "best": [0]}])
        self.assertEqual((got["final"], got["won"]), ([100, 45], [1, 0]))
        self.assertEqual(got["weights"], {"job_s": 40, "first_token_s": 20, "tokens_per_s": 20, "cache": 20})

    def test_a_session_that_failed_or_fell_back_scores_nothing_however_quick(self) -> None:
        got = scored([ran(20), ran(20)], [ran(1, state="failed"), ran(1, fell_back=True)])
        self.assertEqual([r["scores"] for r in got["rounds"]], [[100, 0], [100, 0]])
        self.assertEqual(got["final"], [100, 0])

    def test_a_round_waits_for_every_contestant(self) -> None:
        got = scored([ran(20), ran(20)], [ran(40), {"state": "running"}])
        self.assertEqual(got["rounds"][1], {"n": 2, "scores": [None, None], "best": []})
        self.assertEqual(got["won"], [1, 0])
        stopped = scored([ran(20)], [{"state": "stopped"}])
        self.assertEqual(stopped["final"], [None, None])

    def test_a_figure_one_provider_doesnt_report_is_scored_for_nobody(self) -> None:
        got = scored([ran(20, cache=0.9)], [ran(20, cache=None)])
        self.assertEqual(got["rounds"][0]["scores"], [100, 100])
        self.assertEqual(got["rounds"][0]["best"], [0, 1], "a tie is both's")
        self.assertEqual(got["weights"], {"job_s": 50, "first_token_s": 25, "tokens_per_s": 25})

    def test_a_contestant_that_never_passed_takes_no_figure_from_the_others(self) -> None:
        got = scored([ran(20, cache=0.9)], [ran(20, cache=0.9)], [{"state": "error"}], held=(8, 4, None))
        self.assertIn("cache", got["weights"])
        self.assertEqual(got["final"], [100, 92, 0], "85 + 15 × 4/8")
        self.assertEqual(got["weights"]["concurrency"], 15)

    def test_concurrency_counts_once_everyone_with_a_pass_has_it(self) -> None:
        self.assertNotIn("concurrency", scored([ran(20)], [ran(20)], held=(8,))["weights"])

    def test_nobody_passing_has_no_best_and_a_lone_contestant_no_score(self) -> None:
        self.assertEqual(scored([ran(1, state="failed")], [ran(2, state="error")])["rounds"][0]["best"], [])
        self.assertEqual(scored([ran(20)])["final"], [None])


class Provider:
    """A provider that answers ``slots`` requests together, and refuses or queues the rest."""

    def __init__(self, slots: int, queues: bool = False, takes: float = 0.05, stray: int = 0) -> None:
        self.room = threading.Semaphore(slots)
        self.queues, self.takes, self.stray, self.sent = queues, takes, stray, 0
        self.lock = threading.Lock()

    def __call__(self) -> None:
        with self.lock:
            self.sent += 1
            stray = self.sent == self.stray
        if stray or not self.room.acquire(blocking=self.queues):
            error = RuntimeError("Too many requests")
            error.status_code = 429  # type: ignore[attr-defined]
            raise error
        time.sleep(self.takes)
        self.room.release()


class ProbeTest(unittest.TestCase):
    def climb(self, provider, stopped=lambda: False):
        with mock.patch.object(speed_probe, "PAUSE_S", 0), mock.patch.object(speed_probe, "SLOWED_MIN_S", 0.02):
            return asyncio.run(speed_probe.climb(provider, stopped))

    def test_the_climb_ends_at_the_lot_that_is_refused(self) -> None:
        got = self.climb(Provider(8, takes=0.3))
        self.assertEqual((got["held"], got["at"], got["ended"], got["failed"]), (8, 16, "refused", 8))
        self.assertEqual(got["error"], "429 Too many requests")

    def test_a_provider_that_queues_is_held_to_what_it_answers_together(self) -> None:
        for slots in (1, 4):
            got = self.climb(Provider(slots, queues=True, takes=0.1))
            self.assertEqual((got["held"], got["at"], got["ended"]), (slots, slots * 2, "slowed"))

    def test_the_top_is_said_and_one_stray_error_doesnt_end_the_climb(self) -> None:
        got = self.climb(Provider(64, takes=0.3, stray=6))
        self.assertEqual((got["held"], got["ended"]), (32, "top"))

    def test_a_request_that_fails_alone_holds_nothing_and_a_stop_answers_nothing(self) -> None:
        self.assertIsNone(self.climb(Provider(0))["held"])
        self.assertIsNone(self.climb(Provider(8), stopped=lambda: True))

    def test_a_provider_hermes_cant_resolve_is_an_answer_not_a_crash(self) -> None:
        with mock.patch.object(speed_probe, "sender", side_effect=RuntimeError("no key")):
            got = asyncio.run(speed_probe.probe("p", "m", lambda: False))
        self.assertEqual((got["held"], got["error"]), (None, "no key"))


class OrderTest(unittest.TestCase):
    def test_one_at_a_time_is_one_round_robin_lane(self) -> None:
        lanes = speed_test.order({"mode": "one", "runs": 2, "contestants": [{}, {}]})
        self.assertEqual(lanes, [[(0, 0), (1, 0), (0, 1), (1, 1)]])

    def test_side_by_side_is_a_lane_per_contestant(self) -> None:
        lanes = speed_test.order({"mode": "side", "runs": 2, "contestants": [{}, {}]})
        self.assertEqual(lanes, [[(0, 0), (0, 1)], [(1, 0), (1, 1)]])


class HookTest(unittest.TestCase):
    def test_only_a_watched_speed_test_session_is_kept(self) -> None:
        speed_test._calls["speedtest-a"] = []
        self.addCleanup(speed_test._calls.pop, "speedtest-a", None)
        usage = {"input_tokens": 10, "output_tokens": 5, "cache_read_tokens": 3, "cache_reported": True}
        speed_test.record(session_id="speedtest-a", started_at=1.0, first_chunk_at=1.2, ended_at=2.0, usage=usage,
                          provider="p", model="m", response_model="m-x")
        speed_test.record(session_id="gots-chat", started_at=1.0, usage=usage)
        speed_test.record(session_id="speedtest-unwatched", started_at=1.0, usage=usage)
        speed_test.record(session_id="speedtest-a", usage="garbage")
        kept = speed_test._calls["speedtest-a"]
        self.assertEqual(len(kept), 2)
        self.assertEqual((kept[0]["first"], kept[0]["output"], kept[0]["cache_read"]), (1.2, 5, 3))
        self.assertEqual(kept[0]["response_model"], "m-x")


class CreateTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.path = db_path(Path(self.dir.name))
        self.addCleanup(speed_test._engines.clear)

    def test_a_body_that_isnt_a_test_is_refused_in_words(self) -> None:
        one = {"provider": "p", "model": "m"}
        for body in (None, {}, {"contestants": []}, {"contestants": [{"provider": "p"}]},
                     {"contestants": [one, one]}, {"contestants": [one], "runs": 0},
                     {"contestants": [one], "runs": 11}, {"contestants": [one], "runs": True},
                     {"contestants": [one], "mode": "all"}, {"contestants": [one], "probe": 1},
                     {"contestants": [{"provider": "p", "model": str(n)} for n in range(7)]}):
            with self.assertRaises(speed_test.Refused, msg=repr(body)):
                speed_test.create(self.path, body)
        self.assertEqual(speed_test.tests(self.path), [])

    def test_a_test_starts_queued_and_a_second_is_refused_while_it_runs(self) -> None:
        made = speed_test.create(self.path, {"contestants": [{"provider": "p", "model": "m"}], "runs": 3})
        shown = speed_test.test(self.path, made["id"])
        self.assertEqual((shown["state"], shown["done"], shown["total"]), ("running", 0, 3))
        with self.assertRaises(speed_test.Refused) as refused:
            speed_test.create(self.path, {"contestants": [{"provider": "p", "model": "m"}]})
        self.assertEqual(refused.exception.status, 409)

    def test_a_running_test_no_engine_works_reads_as_interrupted(self) -> None:
        made = speed_test.create(self.path, {"contestants": [{"provider": "p", "model": "m"}], "runs": 2})
        speed_test._engines.clear()  # as after a restart
        shown = speed_test.test(self.path, made["id"])
        self.assertEqual(shown["state"], "interrupted")
        self.assertEqual({s["state"] for s in shown["contestants"][0]["sessions"]}, {"stopped"})

    def test_a_running_test_cant_be_removed_but_a_finished_one_can(self) -> None:
        made = speed_test.create(self.path, {"contestants": [{"provider": "p", "model": "m"}], "runs": 1})
        with self.assertRaises(speed_test.Refused):
            speed_test.remove(self.path, made["id"])
        speed_test._engines.clear()
        speed_test.remove(self.path, made["id"])
        self.assertEqual(speed_test.tests(self.path), [])

    def test_an_id_with_a_path_in_it_is_no_test(self) -> None:
        with self.assertRaises(speed_test.Refused) as refused:
            speed_test.test(self.path, "../gots")
        self.assertEqual(refused.exception.status, 404)


class FakeServer:
    """The API server's run statuses, and an agent that works the folder it is pointed at."""

    def __init__(self, agent) -> None:
        self._run_statuses: Dict[str, Dict[str, Any]] = {}
        self.agent = agent
        self.cwds: Dict[str, str] = {}
        self.bodies: List[Dict[str, Any]] = []
        self.deleted: List[str] = []

    async def post(self, adapter, profile, path, body, authorization=None, idempotency_key=None):
        if path.endswith("/stop"):
            run_id = path.split("/")[3]
            self._run_statuses[run_id]["status"] = "cancelled"
            return {}
        self.bodies.append(body)
        run_id = f"run-{len(self.bodies)}"
        now = time.time()
        self._run_statuses[run_id] = {"run_id": run_id, "status": "running", "created_at": now, "updated_at": now}
        asyncio.get_running_loop().call_later(0.01, self.finish, run_id, body)
        return {"run_id": run_id}

    def finish(self, run_id: str, body: Dict[str, Any]) -> None:
        status = self.agent(Path(self.cwds[body["session_id"]]), body)
        self._run_statuses[run_id].update(status, updated_at=time.time() + 0.5)

    async def forget(self, adapter, profile, session_id, authorization):
        self.deleted.append(session_id)


class EngineTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.path = db_path(Path(self.dir.name))
        self.path.parent.mkdir(parents=True)
        self.addCleanup(speed_test._engines.clear)
        speed_test.POLL_S, poll = 0.01, speed_test.POLL_S
        self.addCleanup(setattr, speed_test, "POLL_S", poll)

    def run_test(self, agent, contestants, runs=2, mode="one", stop_after=None, probe=False) -> Dict[str, Any]:
        server = FakeServer(agent)
        self.server = server

        def apply_cwd(session_id, cwd):
            server.cwds[session_id] = cwd

        async def main():
            made = await asyncio.to_thread(
                speed_test.create, self.path, {"contestants": contestants, "runs": runs, "mode": mode, "probe": probe}
            )
            speed_test.spawn(server, self.path, made["id"], None, "Bearer k")
            engine = speed_test._engines[speed_test._key(self.path, made["id"])]
            if stop_after is not None:
                await asyncio.sleep(stop_after)
                speed_test.stop(self.path, made["id"])
            await engine
            return made["id"]

        with mock.patch.object(outbox, "post", server.post), \
                mock.patch.object(speed_test.sessions, "apply_cwd", apply_cwd), \
                mock.patch.object(speed_test.sessions, "_clear_cwd", lambda _id: None), \
                mock.patch.object(speed_test.host_runs, "forget_session", server.forget):
            test_id = asyncio.run(main())
        return speed_test.test(self.path, test_id)

    @staticmethod
    def solver(provider="openrouter", model="m"):
        def agent(folder: Path, body: Dict[str, Any]) -> Dict[str, Any]:
            shutil.copy(SOLVED, folder / "ledger.py")
            now = time.time()
            speed_test.record(session_id=body["session_id"], started_at=now - 2, first_chunk_at=now - 1.5,
                              ended_at=now - 1, usage={"input_tokens": 500, "output_tokens": 50},
                              provider=provider, model=model)
            return {"status": "completed", "output": "DONE"}

        return agent

    def test_every_session_runs_on_its_own_provider_is_checked_and_cleaned_up(self) -> None:
        shown = self.run_test(self.solver(), [{"provider": "openrouter", "model": "m"}, {"provider": "other", "model": "m"}])
        self.assertEqual(shown["state"], "finished")
        self.assertEqual((shown["done"], shown["total"]), (4, 4))
        # Round robin, each on its own provider and model.
        self.assertEqual([b["provider"] for b in self.server.bodies], ["openrouter", "other", "openrouter", "other"])
        self.assertTrue(all(b["model"] == "m" and b["session_id"].startswith("speedtest-") for b in self.server.bodies))
        first = shown["contestants"][0]
        self.assertEqual(first["summary"]["passed"], 2)
        self.assertEqual(first["summary"]["counted"], 2)
        self.assertAlmostEqual(first["summary"]["first_token_s"]["median"], 0.5, places=3)
        self.assertIn("checks passed", first["sessions"][0]["check"])
        # The solver's calls all said openrouter, so the other contestant's sessions fell back.
        self.assertEqual(shown["contestants"][1]["summary"]["fell_back"], 2)
        # Nothing left on the host but the record.
        self.assertFalse((self.path.parent / "speed-work").exists() and any((self.path.parent / "speed-work").rglob("*.py")))
        self.assertEqual(sorted(self.server.deleted), sorted(b["session_id"] for b in self.server.bodies))

    def test_a_session_that_says_done_over_a_broken_module_fails(self) -> None:
        def liar(folder: Path, body: Dict[str, Any]) -> Dict[str, Any]:
            return {"status": "completed", "output": "DONE"}

        shown = self.run_test(liar, [{"provider": "p", "model": "m"}], runs=1)
        session = shown["contestants"][0]["sessions"][0]
        self.assertEqual(session["state"], "failed")
        self.assertIn("NotImplementedError", session["check"])

    def test_a_failed_run_is_an_error_in_the_hosts_words(self) -> None:
        def broken(folder: Path, body: Dict[str, Any]) -> Dict[str, Any]:
            return {"status": "failed", "error": "401 bad key"}

        shown = self.run_test(broken, [{"provider": "p", "model": "m"}], runs=1)
        session = shown["contestants"][0]["sessions"][0]
        self.assertEqual((session["state"], session["error"]), ("error", "401 bad key"))

    def test_a_stop_ends_the_running_session_and_leaves_the_rest(self) -> None:
        def slow(folder: Path, body: Dict[str, Any]) -> Dict[str, Any]:
            return {"status": "running"}

        shown = self.run_test(slow, [{"provider": "p", "model": "m"}], runs=3, stop_after=0.1)
        self.assertEqual(shown["state"], "stopped")
        self.assertEqual([s["state"] for s in shown["contestants"][0]["sessions"]], ["stopped"] * 3)
        self.assertEqual(len(self.server.bodies), 1)

    def test_the_probe_follows_the_sessions_and_is_kept_by_contestant(self) -> None:
        sent: List[Any] = []

        async def probe(provider, model, stopped):
            sent.append((provider, len(self.server.bodies)))
            return {"held": 4 if provider == "openrouter" else 8, "at": 16, "ended": "refused"}

        two = [{"provider": "openrouter", "model": "m"}, {"provider": "other", "model": "m"}]
        with mock.patch.object(speed_probe, "probe", probe):
            shown = self.run_test(self.solver(), two, runs=1, probe=True)
        self.assertEqual(sent, [("openrouter", 2), ("other", 2)], "after both sessions, in turn")
        self.assertEqual([c["concurrency"]["held"] for c in shown["contestants"]], [4, 8])
        self.assertIsNone(shown["probing"])

    def test_side_by_side_runs_every_lane(self) -> None:
        agent = self.solver()
        shown = self.run_test(agent, [{"provider": "openrouter", "model": "m"}, {"provider": "openrouter", "model": "n"}],
                              runs=2, mode="side")
        self.assertEqual((shown["done"], shown["state"]), (4, "finished"))


class RouteTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.app = wire(self, RouteAdapter())
        self.addCleanup(speed_test._engines.clear)

    def call(self, path: str, method: str, body=None, **match):
        request = FakeWeb.Request()
        request.match_info, request.headers, request.query = match, {}, {}
        request.json = mock.AsyncMock(return_value=body)
        return asyncio.run(route(self.app, plugin.PREFIX + path, method)(request))

    def test_the_feature_is_advertised(self) -> None:
        info = self.call("/info", "GET")
        self.assertIn("speed_test", info["payload"]["features"])

    def test_an_empty_list_then_a_refusal_in_words(self) -> None:
        self.assertEqual(self.call("/speed-tests", "GET")["payload"]["tests"], [])
        refused = self.call("/speed-tests", "POST", {"contestants": []})
        self.assertEqual(refused["status"], 400)

    def test_an_unknown_test_is_a_404(self) -> None:
        self.assertEqual(self.call("/speed-tests/{test_id}", "GET", test_id="nope")["status"], 404)


if __name__ == "__main__":
    unittest.main()
