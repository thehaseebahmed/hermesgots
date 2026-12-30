"""Project usage tests: the per-model split against a throwaway Hermes store.

Exercises ``_fit``/``_scale`` directly and ``usage()`` end to end against a
throwaway SQLite ``state.db``, with ``hermes_cli.projects_db`` stubbed out (the
plugin only ever sees it on a real Hermes host).

Run: python3 -m unittest plugin.tests.test_projects -v
"""

from __future__ import annotations

import asyncio
import sqlite3
import sys
import threading
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from types import ModuleType, SimpleNamespace
from typing import Any, Dict, List, Optional, Tuple
from unittest.mock import AsyncMock, patch

import plugin
from plugin.projects import USAGE_COLUMNS, _fit, _scale, usage
from plugin.tests._helpers import (
    FakeWeb,
    RouteAdapter,
    route,
    stub_projects_db,
    temp_hermes_home,
    wire,
)


class FakeFolder:
    def __init__(self, path: str) -> None:
        self.path = path


class FakeProject:
    def __init__(self, folders: List[FakeFolder]) -> None:
        self.folders = folders


SESSIONS_DDL = """
CREATE TABLE sessions (
    id TEXT,
    cwd TEXT,
    parent_session_id TEXT,
    input_tokens INT,
    output_tokens INT,
    cache_read_tokens INT,
    cache_write_tokens INT,
    actual_cost_usd REAL,
    estimated_cost_usd REAL,
    model TEXT,
    title TEXT,
    started_at REAL,
    last_activity_at REAL
)
"""

MODEL_USAGE_DDL = """
CREATE TABLE session_model_usage (
    session_id TEXT,
    model TEXT,
    input_tokens INT,
    output_tokens INT,
    cache_read_tokens INT,
    cache_write_tokens INT,
    estimated_cost_usd REAL,
    task TEXT
)
"""

FOLDER = "/work/project"


class UsageStore:
    """A throwaway Hermes home: projects.db plus a state.db we fill by hand."""

    def __init__(self, with_model_table: bool = True) -> None:
        self.tmp = TemporaryDirectory()
        self.home = Path(self.tmp.name)
        (self.home / "projects.db").write_text("placeholder")
        self.conn = sqlite3.connect(self.home / "state.db")
        self.conn.execute(SESSIONS_DDL)
        if with_model_table:
            self.conn.execute(MODEL_USAGE_DDL)

    def add_session(
        self,
        session_id: str,
        *,
        cwd: str = FOLDER,
        parent: Optional[str] = None,
        input_tokens: int = 0,
        output_tokens: int = 0,
        cache_read_tokens: int = 0,
        cache_write_tokens: int = 0,
        actual_cost: Optional[float] = None,
        estimated_cost: Optional[float] = None,
        model: str = "model-a",
        title: Optional[str] = None,
        started_at: float = 1.0,
        last_activity_at: float = 2.0,
    ) -> None:
        self.conn.execute(
            "INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                session_id,
                cwd,
                parent,
                input_tokens,
                output_tokens,
                cache_read_tokens,
                cache_write_tokens,
                actual_cost,
                estimated_cost,
                model,
                title,
                started_at,
                last_activity_at,
            ),
        )
        # usage() reads state.db through its own connection: uncommitted rows are
        # invisible to it.
        self.conn.commit()

    def add_model_usage(
        self,
        session_id: str,
        model: str,
        *,
        input_tokens: int = 0,
        output_tokens: int = 0,
        cache_read_tokens: int = 0,
        cache_write_tokens: int = 0,
        cost: float = 0.0,
        task: str = "",
    ) -> None:
        self.conn.execute(
            "INSERT INTO session_model_usage VALUES (?,?,?,?,?,?,?,?)",
            (
                session_id,
                model,
                input_tokens,
                output_tokens,
                cache_read_tokens,
                cache_write_tokens,
                cost,
                task,
            ),
        )
        self.conn.commit()

    def usage(self) -> Dict[str, Any]:
        project = FakeProject([FakeFolder(FOLDER)])
        with stub_projects_db(get_project=lambda conn, project_id: project):
            return usage(self.home, "p1")

    def close(self) -> None:
        self.conn.close()
        self.tmp.cleanup()


def _models_of(result: Dict[str, Any]) -> Dict[str, Dict[str, Any]]:
    """Thread id -> {model name -> {token columns, cost_usd}}."""
    threads: Dict[str, Dict[str, Dict[str, Any]]] = {}
    for thread in result["threads"]:
        models: Dict[str, Dict[str, Any]] = {}
        for entry in thread["models"]:
            models[entry["model"]] = {
                **{c: entry[c] for c in USAGE_COLUMNS},
                "cost_usd": entry["cost_usd"],
            }
        threads[thread["id"]] = models
    return threads


def _shares(counts: List[int], cost: Optional[float]) -> Dict[str, Dict[str, Any]]:
    return {"m": {"counts": list(counts), "cost": cost}}


class TestFitScale(unittest.TestCase):
    """The reconciliation helpers on their own."""

    def test_scale_distributes_the_target_exactly(self) -> None:
        shares = {
            "model-a": {"counts": [5000, 0, 0, 0], "cost": 0.0},
            "model-b": {"counts": [1000, 0, 0, 0], "cost": 0.0},
        }
        _scale(shares, 0, 6000, 1000)
        self.assertEqual([s["counts"][0] for s in shares.values()], [833, 167])
        self.assertEqual(sum(s["counts"][0] for s in shares.values()), 1000)

    def test_fit_shortfall_goes_to_the_sessions_own_model(self) -> None:
        shares = {
            "model-a": {"counts": [40, 2, 0, 0], "cost": 0.8},
            "model-b": {"counts": [30, 3, 0, 0], "cost": 0.2},
        }
        _fit(shares, [80, 5, 0, 0], 1.0, "model-b")
        # 10 input short (no output short): the session's own model, model-b, takes them.
        self.assertEqual(shares["model-a"]["counts"], [40, 2, 0, 0])
        self.assertEqual(shares["model-b"]["counts"], [40, 3, 0, 0])
        self.assertAlmostEqual(shares["model-a"]["cost"], 0.8)
        self.assertAlmostEqual(shares["model-b"]["cost"], 0.2)

    def test_fit_excess_scaled_back_proportionally(self) -> None:
        shares = {
            "model-a": {"counts": [600, 0, 0, 0], "cost": 0.6},
            "model-b": {"counts": [400, 0, 0, 0], "cost": 0.4},
        }
        _fit(shares, [500, 0, 0, 0], 0.5, "model-a")
        self.assertEqual([s["counts"][0] for s in shares.values()], [300, 200])
        self.assertAlmostEqual(sum(s["counts"][0] for s in shares.values()), 500)
        self.assertAlmostEqual(sum(s["cost"] for s in shares.values()), 0.5)

    def test_fit_zero_session_cost_zeroes_the_shares(self) -> None:
        shares = {"model-a": {"counts": [500, 5, 0, 0], "cost": 0.7}}
        _fit(shares, [500, 5, 0, 0], 0.0, "model-a")
        self.assertEqual(shares["model-a"]["counts"], [500, 5, 0, 0])
        self.assertEqual(shares["model-a"]["cost"], 0.0)

    def test_fit_unknown_session_cost_stays_unknown(self) -> None:
        shares = {"model-a": {"counts": [500, 0, 0, 0], "cost": 0.7}}
        _fit(shares, [500, 0, 0, 0], None, "model-a")
        # cost is None: the split must never name a cost the total doesn't.
        self.assertEqual(shares["model-a"]["counts"], [500, 0, 0, 0])
        self.assertEqual(shares["model-a"]["cost"], 0.0)


class TestUsage(unittest.TestCase):
    """The whole route against a throwaway store."""

    def setUp(self) -> None:
        self.store = UsageStore()

    def tearDown(self) -> None:
        self.store.close()

    def test_clean_per_call_split(self) -> None:
        """A session that switched models mid-way splits by the per-call rows."""
        self.store.add_session(
            "s1", input_tokens=80000, output_tokens=4000, cache_write_tokens=500,
            estimated_cost=1.5, model="model-b",
        )
        self.store.add_model_usage("s1", "model-a", input_tokens=50000, output_tokens=1000, cache_write_tokens=500, cost=0.4)
        self.store.add_model_usage("s1", "model-b", input_tokens=30000, output_tokens=3000, cost=1.1)
        result = self.store.usage()
        threads = _models_of(result)
        self.assertEqual(
            threads["s1"],
            {
                "model-a": {"input_tokens": 50000, "output_tokens": 1000, "cache_read_tokens": 0, "cache_write_tokens": 500, "cost_usd": 0.4},
                "model-b": {"input_tokens": 30000, "output_tokens": 3000, "cache_read_tokens": 0, "cache_write_tokens": 0, "cost_usd": 1.1},
            },
        )
        self.assertEqual(result["sessions"], 1)

    def test_pre_table_fallback_one_model_per_session(self) -> None:
        """Without session_model_usage the session row is the whole story."""
        store = UsageStore(with_model_table=False)
        try:
            store.add_session("s1", input_tokens=10000, output_tokens=2000, estimated_cost=0.9)
            project = FakeProject([FakeFolder(FOLDER)])
            with stub_projects_db(get_project=lambda conn, project_id: project):
                result = usage(store.home, "p1")
            threads = _models_of(result)
            self.assertEqual(
                threads["s1"],
                {"model-a": {"input_tokens": 10000, "output_tokens": 2000, "cache_read_tokens": 0, "cache_write_tokens": 0, "cost_usd": 0.9}},
            )
        finally:
            store.close()

    def test_shortfall_lands_on_the_sessions_own_model(self) -> None:
        """A token shortfall (queued delta, pre-table counters) goes to the session's model."""
        self.store.add_session("s1", input_tokens=70000, output_tokens=5000, estimated_cost=2.0, model="model-b")
        self.store.add_model_usage("s1", "model-a", input_tokens=40000, output_tokens=2000, cost=0.8)
        result = self.store.usage()
        threads = _models_of(result)
        self.assertEqual(threads["s1"]["model-a"]["input_tokens"], 40000)
        self.assertEqual(threads["s1"]["model-b"]["input_tokens"], 30000)
        self.assertAlmostEqual(threads["s1"]["model-a"]["cost_usd"], 0.8)
        self.assertAlmostEqual(threads["s1"]["model-b"]["cost_usd"], 1.2)

    def test_excess_scaled_back_proportionally(self) -> None:
        """Per-call rows outrunning the session row are scaled back in proportion."""
        self.store.add_session("s1", input_tokens=1000, output_tokens=100, estimated_cost=0.1)
        self.store.add_model_usage("s1", "model-a", input_tokens=5000, output_tokens=500, cost=0.9)
        result = self.store.usage()
        threads = _models_of(result)
        self.assertEqual(threads["s1"]["model-a"]["input_tokens"], 1000)
        self.assertEqual(threads["s1"]["model-a"]["output_tokens"], 100)
        self.assertAlmostEqual(threads["s1"]["model-a"]["cost_usd"], 0.1)
        self.assertEqual(result["input_tokens"], 1000)

    def test_compression_children_fold_into_the_root(self) -> None:
        """A compressed session's child row joins its parent, auxiliary calls counted."""
        self.store.add_session("s1", input_tokens=10000, output_tokens=1000, estimated_cost=0.5, title="P")
        self.store.add_session("s1c", parent="s1", input_tokens=20000, output_tokens=2000, estimated_cost=1.0, model="model-b")
        self.store.add_model_usage("s1", "model-a", input_tokens=10000, output_tokens=1000, cost=0.5)
        self.store.add_model_usage("s1c", "model-b", input_tokens=15000, output_tokens=1500, cost=0.7)
        self.store.add_model_usage("s1c", "model-b", input_tokens=5000, output_tokens=500, cost=0.3, task="compression")
        result = self.store.usage()
        threads = _models_of(result)
        self.assertEqual(len(result["threads"]), 1)
        self.assertEqual(
            threads["s1"],
            {
                "model-a": {"input_tokens": 10000, "output_tokens": 1000, "cache_read_tokens": 0, "cache_write_tokens": 0, "cost_usd": 0.5},
                "model-b": {"input_tokens": 20000, "output_tokens": 2000, "cache_read_tokens": 0, "cache_write_tokens": 0, "cost_usd": 1.0},
            },
        )
        self.assertEqual(result["sessions"], 1)

    def test_answer_is_the_fifty_most_recent_threads(self) -> None:
        """A year-old project answers its 50 newest threads, and totals every one of them.

        The five oldest sessions carry nearly all of the project's tokens and cost, so a route
        that summed only the threads it answers would come back with a fraction of the totals,
        while one that answered every thread would ship a payload the sheet throws away.
        """
        oldest = [f"s{n}" for n in range(5)]
        # s53 and s54 are the newest moment, so the thread id says which of the pair comes first.
        activity = [float(n) for n in range(53)] + [54.0, 54.0]
        for n, last_active in enumerate(activity):
            old = n < 5
            self.store.add_session(
                f"s{n}",
                input_tokens=(1_000_000 if old else 1000) + n,
                output_tokens=10,
                estimated_cost=10.0 if old else 0.01,
                last_activity_at=last_active,
            )
        result = self.store.usage()
        ids = [thread["id"] for thread in result["threads"]]
        self.assertEqual(result["sessions"], 55)
        self.assertEqual(len(ids), 50)
        self.assertEqual([thread_id for thread_id in ids if thread_id in oldest], [])
        # Newest first, the id breaking a tie.
        self.assertEqual(ids, ["s53", "s54"] + [f"s{n}" for n in range(52, 4, -1)])
        active = [thread["last_active"] for thread in result["threads"]]
        self.assertEqual(active, sorted(active, reverse=True))
        # The totals are the project's spend, not the window's: all 55 sessions count.
        self.assertEqual(result["input_tokens"], sum((1_000_000 if n < 5 else 1000) + n for n in range(55)))
        self.assertEqual(result["output_tokens"], 55 * 10)
        self.assertAlmostEqual(result["cost_usd"], 5 * 10.0 + 50 * 0.01)

    def test_zero_usage_session_contributes_nothing(self) -> None:
        """A zero-usage session is still a session, but adds no models and no cost."""
        self.store.add_session("s1", estimated_cost=None)
        self.store.add_model_usage("s1", "model-a", input_tokens=50, output_tokens=5, cost=0.2)
        result = self.store.usage()
        threads = _models_of(result)
        # Stray per-call rows on a zero session row scale to nothing, and their
        # cost must not survive either: the split can never outrun the total.
        self.assertEqual(threads, {"s1": {}})
        self.assertEqual(result["sessions"], 1)
        self.assertIsNone(result["cost_usd"])


class TestZeroCostVsUnknownCost(unittest.TestCase):
    """The regression this file exists for: a known 0.0 cost is not an unknown one."""

    def setUp(self) -> None:
        self.store = UsageStore()

    def tearDown(self) -> None:
        self.store.close()

    def test_zero_cost_session_reports_zero_not_none(self) -> None:
        """A free session (real tokens, zero cost) reports cost_usd 0.0, not None.

        A None cost_usd reads as "unknown cost" on the app side and triggers the
        partial/"+" indicator, so a genuinely free session would wrongly show as
        "cost unknown" instead of $0.00.
        """
        self.store.add_session("s1", input_tokens=50000, output_tokens=5000, actual_cost=0.0, model="local-model")
        self.store.add_model_usage("s1", "local-model", input_tokens=50000, output_tokens=5000, cost=0.0)
        result = self.store.usage()
        threads = _models_of(result)
        self.assertEqual(threads["s1"]["local-model"]["input_tokens"], 50000)
        self.assertEqual(threads["s1"]["local-model"]["cost_usd"], 0.0)
        self.assertEqual(result["cost_usd"], 0.0)

    def test_unknown_cost_session_reports_none(self) -> None:
        """A session with no cost figure at all keeps cost_usd None (unknown)."""
        self.store.add_session("s1", input_tokens=50000, output_tokens=5000, actual_cost=None, estimated_cost=None, model="local-model")
        self.store.add_model_usage("s1", "local-model", input_tokens=50000, output_tokens=5000, cost=0.0)
        result = self.store.usage()
        threads = _models_of(result)
        self.assertEqual(threads["s1"]["local-model"]["input_tokens"], 50000)
        self.assertIsNone(threads["s1"]["local-model"]["cost_usd"])
        self.assertIsNone(result["cost_usd"])

    def test_zero_cost_share_after_reconciliation(self) -> None:
        """A share that reconciles to exactly 0.0 still reports 0.0, not None.

        Even when the per-call rows carry a nonzero cost, if the session row
        says the cost was zero, the scaled-back share is a genuine 0.0 and must
        be reported as such.
        """
        self.store.add_session("s1", input_tokens=50000, output_tokens=5000, actual_cost=0.0, model="local-model")
        self.store.add_model_usage("s1", "local-model", input_tokens=50000, output_tokens=5000, cost=0.7)
        result = self.store.usage()
        threads = _models_of(result)
        self.assertEqual(threads["s1"]["local-model"]["cost_usd"], 0.0)
        self.assertEqual(result["cost_usd"], 0.0)


class SharedProjects(ModuleType):
    """A v1.0.8 ``hermes_cli.projects_db``: one host store shared by its profiles.

    Records every call and answers only the projects visible to the requested profile.
    """

    def __init__(self, root: Path, profile: str = "scout", projects: Optional[List[Any]] = None) -> None:
        super().__init__("hermes_cli.projects_db")
        self.root = root
        self.profile = profile
        self.projects = list(projects or [])
        self.calls: List[Tuple[str, Dict[str, Any]]] = []
        self._slugify = lambda name: str(name).strip().lower().replace(" ", "-")

    def projects_db_path(self, home: Path) -> Path:
        return self.root / "projects.db"

    def shared_projects_root(self, home: Path) -> Tuple[Path, str]:
        return self.root, self.profile

    def set_project_agents(
        self, conn: Any, project_id: str, agents: Any, *, profile: Optional[str] = None
    ) -> Any:
        self.calls.append(
            (
                "set_project_agents",
                {"project_id": project_id, "agents": list(agents), "profile": profile},
            )
        )
        project = next((p for p in self.projects if p.id == project_id), None)
        if project is not None:
            project.agents = sorted(set(agents))
            return project
        return None

    def connect_closing(self, db_path: Optional[Path] = None, *, profile: Optional[str] = None, migrate: bool = True):
        self.calls.append(("connect", {"db_path": db_path, "profile": profile, "migrate": migrate}))
        return _FakeConnection()

    def _visible(self, profile: Optional[str], project: Any) -> bool:
        return project is not None and profile in getattr(project, "agents", [])

    def list_projects(self, conn: Any, *, include_archived: bool = False, profile: Optional[str] = None):
        self.calls.append(
            ("list_projects", {"include_archived": include_archived, "profile": profile})
        )
        return [p for p in self.projects if self._visible(profile, p)]

    def get_project(self, conn: Any, project_id: str, *, profile: Optional[str] = None):
        self.calls.append(("get_project", {"project_id": project_id, "profile": profile}))
        found = next((p for p in self.projects if p.id == project_id), None)
        return found if self._visible(profile, found) else None

    def create_project(self, conn: Any, **kwargs: Any) -> str:
        self.calls.append(("create_project", dict(kwargs)))
        return "p_new"

    def update_project(self, conn: Any, project_id: str, *, profile: Optional[str] = None, **kwargs: Any) -> bool:
        self.calls.append(("update_project", {"project_id": project_id, "profile": profile, **kwargs}))
        return True

    def archive_project(self, conn: Any, project_id: str, *, profile: Optional[str] = None) -> bool:
        self.calls.append(("archive_project", {"project_id": project_id, "profile": profile}))
        return True

    def delete_project(self, conn: Any, project_id: str, *, profile: Optional[str] = None) -> bool:
        self.calls.append(("delete_project", {"project_id": project_id, "profile": profile}))
        return True

    def remove_folder(self, conn: Any, project_id: str, path: str, *, profile: Optional[str] = None) -> bool:
        self.calls.append(("remove_folder", {"project_id": project_id, "path": path, "profile": profile}))
        return True

    def add_folder(self, conn: Any, project_id: str, path: str, **kwargs: Any) -> str:
        self.calls.append(("add_folder", {"project_id": project_id, "path": path, **kwargs}))
        return path


class _FakeConnection:
    def __enter__(self) -> "_FakeConnection":
        return self

    def __exit__(self, *args: object) -> bool:
        return False


def _project(agents: Optional[List[str]] = None, folders: Optional[List[Any]] = None) -> Any:
    fields = dict(
        id="p1",
        slug="gots",
        name="Gots",
        description="The app",
        created_at=10,
        archived=False,
        folders=folders
        if folders is not None
        else [SimpleNamespace(path="/w/gots", label=None, is_primary=True, added_at=1)],
    )
    if agents is not None:
        fields["agents"] = agents
    return SimpleNamespace(**fields)


def _shared_modules(stub: SharedProjects) -> Dict[str, Any]:
    module = ModuleType("hermes_cli")
    profiles = ModuleType("hermes_cli.profiles")
    profiles.list_profile_names = lambda: ["default", "scout"]
    module.projects_db = stub
    module.profiles = profiles
    return {
        "hermes_cli": module,
        "hermes_cli.projects_db": stub,
        "hermes_cli.profiles": profiles,
    }


def _old_modules(pdb: ModuleType) -> Dict[str, Any]:
    module = ModuleType("hermes_cli")
    module.projects_db = pdb
    return {"hermes_cli": module, "hermes_cli.projects_db": pdb}


class TestProjectStore(unittest.TestCase):
    """The plugin's one reader of where Hermes keeps Projects, and which agent a home is."""

    def setUp(self) -> None:
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.host = Path(self.tmp.name) / "host"
        self.home = self.host / "profiles" / "scout"
        self.home.mkdir(parents=True)
        self.host.mkdir(parents=True, exist_ok=True)

    def test_an_old_host_keeps_the_per_home_file_and_passes_no_profile(self) -> None:
        """A pre-sharing Hermes has no host store and no profile scoping to pass."""
        from plugin import projectstore

        pdb = ModuleType("hermes_cli.projects_db")
        opened: List[Tuple[Any, Dict[str, Any]]] = []

        def connect_closing(db_path: Path) -> _FakeConnection:
            opened.append((db_path, {}))
            return _FakeConnection()

        pdb.connect_closing = connect_closing
        with patch.dict(sys.modules, _old_modules(pdb)):
            self.assertEqual(projectstore.db_path(self.home), self.home / "projects.db")
            self.assertIsNone(projectstore.profile(self.home))
            self.assertEqual(projectstore.scoped(self.home), {})
            with projectstore.connect(self.home):
                pass
        self.assertEqual(opened, [(self.home / "projects.db", {})])

    def test_a_helper_without_a_home_argument_keeps_the_fallback(self) -> None:
        """v1.0.4's ``projects_db_path()`` reads its own home, so Gots keeps the home it was given."""
        from plugin import projectstore

        pdb = ModuleType("hermes_cli.projects_db")
        pdb.projects_db_path = lambda: Path("/some/other/home/projects.db")
        with patch.dict(sys.modules, _old_modules(pdb)):
            self.assertEqual(projectstore.db_path(self.home), self.home / "projects.db")

    def test_the_shared_host_store_and_the_homes_agent_are_read_from_hermes(self) -> None:
        from plugin import projectstore

        stub = SharedProjects(self.host, profile="scout")
        expected = self.host / "projects.db"
        with patch.dict(sys.modules, _shared_modules(stub)):
            self.assertEqual(projectstore.db_path(self.home), expected)
            self.assertEqual(projectstore.profile(self.home), "scout")
            self.assertEqual(projectstore.scoped(self.home), {"profile": "scout"})
            self.assertTrue(projectstore.has_agents())

    def test_connect_opens_the_host_store_scoped_to_the_homes_profile(self) -> None:
        from plugin import projectstore

        stub = SharedProjects(self.host, profile="scout")
        with patch.dict(sys.modules, _shared_modules(stub)):
            with projectstore.connect(self.home):
                pass
        connect = next(kwargs for name, kwargs in stub.calls if name == "connect")
        self.assertEqual(connect["db_path"], self.host / "projects.db")
        self.assertEqual(connect["profile"], "scout")

    def test_the_projects_answer_carries_the_attached_agents(self) -> None:
        """A shared host's project lists its agents; a pre-sharing project carries none."""
        from plugin import projects

        shared = SharedProjects(self.host, profile="scout", projects=[_project(["default", "scout"])])
        (self.host / "projects.db").write_text("x")
        with patch.dict(sys.modules, _shared_modules(shared)):
            rows = projects.read(self.home, None)
        self.assertEqual([row["id"] for row in rows], ["p1"])
        self.assertEqual(rows[0]["agents"], ["default", "scout"])
        listed = next(kwargs for name, kwargs in shared.calls if name == "list_projects")
        self.assertEqual(listed["profile"], "scout")

        old_project = _project()
        (self.home / "projects.db").write_text("x")
        with stub_projects_db(projects=[old_project]):
            old_rows = projects.read(self.home, None)
        self.assertEqual(old_rows[0]["agents"], [])

    def test_sessions_and_library_read_projects_under_the_homes_profile(self) -> None:
        from plugin import library, sessions

        project = _project(
            ["scout"],
            folders=[SimpleNamespace(path=str(self.home / "work" / "gots"), label=None, is_primary=True, added_at=1)],
        )
        stub = SharedProjects(self.host, profile="scout", projects=[project])
        (self.host / "projects.db").write_text("x")
        with patch.dict(sys.modules, _shared_modules(stub)):
            self.assertEqual(list(sessions.projects(self.home)), ["p1"])
            root, folder = library._library_dir(self.home, {"project_id": "p1", "branch": "s1"})
        self.assertEqual(root, self.home / "work" / "gots")
        self.assertEqual(folder, root / "files" / "s1")
        self.assertEqual(
            [kwargs["profile"] for name, kwargs in stub.calls if name == "list_projects"],
            ["scout", "scout"],
        )

    def test_a_new_project_attaches_the_creating_agent_only(self) -> None:
        from plugin import clones

        stub = SharedProjects(self.host, profile="scout")
        clone = {"slug": "gots", "name": "Gots", "description": "The app", "repos": []}
        with patch.dict(sys.modules, _shared_modules(stub)):
            clones._finish(self.home, clone, threading.Event())
        created = next(kwargs for name, kwargs in stub.calls if name == "create_project")
        self.assertEqual(created["profile"], "scout")
        self.assertNotIn("agents", created)

    def test_a_slug_taken_on_another_agent_is_reserved_for_the_folder(self) -> None:
        """Hermes's slug column is host-wide, so a slug another agent owns is unavailable."""
        from plugin import projects

        other = _project(["default"])
        stub = SharedProjects(self.host, profile="scout", projects=[other])
        (self.host / "projects.db").write_text("x")
        with patch.dict(sys.modules, _shared_modules(stub)):
            slug = projects._folder_slug(self.home, self.host / "projects", "Gots")
        self.assertEqual(slug, "gots-2")
        listed = [kwargs["profile"] for name, kwargs in stub.calls if name == "list_projects"]
        self.assertEqual(listed, ["scout", "default", "scout"])

    def test_setting_project_agents_passes_the_homes_profile_and_chosen_agents(self) -> None:
        from plugin import projects

        stub = SharedProjects(self.host, profile="scout", projects=[_project(["scout"])])
        (self.host / "projects.db").write_text("x")
        with patch.dict(sys.modules, _shared_modules(stub)):
            self.assertTrue(projects.set_agents(self.home, "p1", ["default", "scout", "default"]))
            self.assertFalse(projects.set_agents(self.home, "missing", ["default"]))
            with self.assertRaises(ValueError):
                projects.set_agents(self.home, "p1", [])
            with self.assertRaises(ValueError):
                projects.set_agents(self.home, "p1", "scout")
            with self.assertRaises(ValueError):
                projects.set_agents(self.home, "p1", ["", "scout"])
        changed = [
            kwargs for name, kwargs in stub.calls if name == "set_project_agents"
        ]
        self.assertEqual(changed, [{"project_id": "p1", "agents": ["default", "scout"], "profile": "scout"}])
        got = next(kwargs for name, kwargs in stub.calls if name == "get_project")
        self.assertEqual(got["profile"], "scout")

    def test_setting_project_agents_needs_a_host_that_shares_projects(self) -> None:
        from plugin import projects

        pdb = ModuleType("hermes_cli.projects_db")
        pdb.get_project = lambda conn, project_id, **kw: SimpleNamespace(id="p1", agents=["scout"])
        with patch.dict(sys.modules, _old_modules(pdb)):
            with self.assertRaises(ImportError):
                projects.set_agents(self.home, "p1", ["scout"])

    def test_editing_and_removing_a_project_pass_the_homes_profile(self) -> None:
        from plugin import projects

        stub = SharedProjects(self.host, profile="scout", projects=[_project(["scout"])])
        (self.host / "projects.db").write_text("x")
        with patch.dict(sys.modules, _shared_modules(stub)):
            self.assertTrue(projects.update(self.home, "p1", "Renamed", None, archived=True))
            self.assertTrue(projects.remove(self.home, "p1"))
        for name in ("get_project", "update_project", "archive_project", "delete_project"):
            kwargs = next(kw for called, kw in stub.calls if called == name)
            self.assertEqual(kwargs["profile"], "scout", name)


class ProjectsFeatureTests(unittest.TestCase):
    """What `/info` advertises about projects, wired through the plugin's own route."""

    def _features(self, pdb: ModuleType) -> List[str]:
        temp_hermes_home(self)
        module = ModuleType("hermes_cli")
        module.projects_db = pdb
        with patch.dict(
            sys.modules,
            {
                "hermes_cli": module,
                "hermes_cli.projects_db": pdb,
                "gateway": None,
                "gateway.platforms": None,
                "gateway.platforms.api_server": None,
            },
        ):
            app = wire(self, RouteAdapter())
            request = FakeWeb.Request()
            request.match_info, request.headers = {}, {}
            answer = asyncio.run(route(app, plugin.PREFIX + "/info")(request))
        self.assertEqual(answer["status"], 200)
        return answer["payload"]["features"]

    def test_the_feature_says_whether_the_host_shares_projects_and_their_agents(self) -> None:
        shared = SharedProjects(Path(self.id().replace(" ", "_")))
        self.assertIn("project_agents", self._features(shared))

        old = ModuleType("hermes_cli.projects_db")
        old.connect_closing = lambda db_path: _FakeConnection()
        self.assertNotIn("project_agents", self._features(old))

    def test_the_agents_route_sets_the_chosen_agents_on_the_project(self) -> None:
        temp_hermes_home(self)
        shared = SharedProjects(Path(self.id().replace(" ", "_")), projects=[_project(["scout"])])
        module = ModuleType("hermes_cli")
        profiles = ModuleType("hermes_cli.profiles")
        profiles.list_profile_names = lambda: ["default", "scout"]
        module.projects_db = shared
        module.profiles = profiles
        with patch.dict(
            sys.modules,
            {
                "hermes_cli": module,
                "hermes_cli.projects_db": shared,
                "hermes_cli.profiles": profiles,
                "agent": None,
                "gateway": None,
                "gateway.platforms": None,
                "gateway.platforms.api_server": None,
            },
        ):
            app = wire(self, RouteAdapter())
            request = FakeWeb.Request()
            request.match_info = {"project_id": "p1"}
            request.headers = {}
            request.json = AsyncMock(return_value={"agents": ["default", "scout"]})
            answer = asyncio.run(route(app, plugin.PREFIX + "/projects/{project_id}/agents")(request))
        self.assertEqual(answer["status"], 200)
        self.assertEqual(answer["payload"], {"object": "gots.project", "id": "p1"})
        changed = next(kw for name, kw in shared.calls if name == "set_project_agents")
        self.assertEqual(changed, {"project_id": "p1", "agents": ["default", "scout"], "profile": "scout"})


if __name__ == "__main__":
    unittest.main()
