"""What the store leaves behind and what ``info`` advertises once Apps are gone (ADR 0113).

Run: python3 -m unittest plugin.tests.test_store -v
"""

from __future__ import annotations

import asyncio
import json
import sqlite3
import unittest
from pathlib import Path

import plugin
from plugin import builds, canvases, sessions, takes
from plugin.store import READING_COUNTS, SCHEMA_VERSION, connect, db_path
from plugin.tests._helpers import FakeWeb, RouteAdapter, route, temp_hermes_home, wire


def tables(path: Path) -> set:
    conn = sqlite3.connect(path)
    try:
        return {row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
    finally:
        conn.close()


def indexes(path: Path) -> set:
    conn = sqlite3.connect(path)
    try:
        return {
            row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type = 'index'")
        }
    finally:
        conn.close()


# The tables a build before the rename kept, as that build created them (v83 to v86): the take under
# the old word, and the day's header either keyed by the day alone (v83, v84) or by the profile and the
# day (v85, v86), which is the table `ramble_days_profiled` became.
OLD_TAKE_COLUMNS = [
    "id TEXT PRIMARY KEY",
    "profile TEXT NOT NULL DEFAULT ''",
    "at INTEGER NOT NULL",
    "offset INTEGER NOT NULL DEFAULT 0",
    "ms INTEGER NOT NULL",
    "stamped INTEGER NOT NULL DEFAULT 0",
    "state TEXT NOT NULL",
    "transcript TEXT",
    "reading TEXT",
    "error TEXT",
    "digest TEXT NOT NULL",
    "created_at INTEGER NOT NULL",
    "updated_at INTEGER NOT NULL",
]

OLD_DAYS = """CREATE TABLE ramble_days (
    profile TEXT NOT NULL DEFAULT '',
    day TEXT NOT NULL,
    header TEXT,
    from_at INTEGER NOT NULL DEFAULT 0,
    at INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (profile, day)
)"""

OLD_DAYS_BY_DAY = """CREATE TABLE ramble_days (
    day TEXT PRIMARY KEY,
    header TEXT,
    from_at INTEGER NOT NULL DEFAULT 0,
    at INTEGER NOT NULL DEFAULT 0
)"""


def as_the_old_build_left_it(
    path: Path,
    *,
    words: str | None = None,
    made: str | None = None,
    digest: str = "d" * 64,
    header: dict | None = None,
    days: str | None = OLD_DAYS,
    drop_new: bool = True,
    reading: bool = True,
) -> None:
    """Open the store as a build before the rename left it: the old tables, its version.

    ``drop_new`` is the whole store of that build — no `take` or `take_days` yet — while False is a
    store this build already migrated, holding both pairs, which is the other way a host reaches this.
    ``reading`` is whether the take table has v84's `reading` column, so a v83 store can be built too.
    ``words`` and ``made`` are one take's transcript and its stored reading, both left out for a store
    that holds no take.
    """
    conn = connect(path)
    try:
        if drop_new:
            conn.execute("DROP TABLE IF EXISTS take")
            conn.execute("DROP TABLE IF EXISTS take_days")
        columns = [one for one in OLD_TAKE_COLUMNS if reading or not one.startswith("reading ")]
        conn.execute(f"CREATE TABLE ramble ({', '.join(columns)})")
        conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS ramble_digest ON ramble (digest)")
        conn.execute("CREATE INDEX IF NOT EXISTS ramble_at ON ramble (profile, at)")
        if days:
            conn.execute(days)
        if words is not None:
            values = {
                "id": "r_old",
                "profile": "",
                "at": 1_750_000_000,
                "offset": 0,
                "ms": 600,
                "stamped": 0,
                "state": "read",
                "transcript": words,
                "reading": made,
                "digest": digest,
                "created_at": 1_750_000_000_000,
                "updated_at": 1_750_000_000_000,
            }
            fields = [one.split(" ")[0] for one in columns if one.split(" ")[0] != "error"]
            conn.execute(
                f"INSERT INTO ramble ({', '.join(fields)})"
                f" VALUES ({', '.join(':' + field for field in fields)})",
                {field: values[field] for field in fields},
            )
        if header is not None:
            conn.execute(
                "INSERT INTO ramble_days (profile, day, header, from_at, at)"
                " VALUES ('', :day, :header, :from_at, :from_at)",
                header,
            )
        conn.execute("PRAGMA user_version = 86")
    finally:
        conn.close()


class AppsAreGone(unittest.TestCase):
    def test_a_v58_store_migrates_with_no_apps_tables(self) -> None:
        path = db_path(temp_hermes_home(self))
        old = connect(path)
        old.execute(
            "CREATE TABLE IF NOT EXISTS apps (id TEXT PRIMARY KEY, title TEXT NOT NULL,"
            " library_version TEXT NOT NULL, created_at INTEGER NOT NULL, builtin_key TEXT,"
            " builtin_version INTEGER, edited INTEGER NOT NULL DEFAULT 0,"
            " hidden INTEGER NOT NULL DEFAULT 0, consent TEXT)"
        )
        old.execute(
            "CREATE TABLE IF NOT EXISTS app_pages (app_id TEXT NOT NULL, page_id TEXT NOT NULL,"
            " position INTEGER NOT NULL, source TEXT NOT NULL, previous_source TEXT,"
            " PRIMARY KEY (app_id, page_id))"
        )
        old.execute("INSERT INTO apps (id, title, library_version, created_at) VALUES ('a', 'A', '1', 1)")
        old.execute("INSERT INTO app_pages VALUES ('a', 'root', 0, '# id: root', NULL)")
        old.execute("INSERT INTO chats (id, at, value) VALUES ('c1', 5, '{}')")
        old.execute("PRAGMA user_version = 58")
        old.close()
        connect(path).close()
        found = tables(path)
        self.assertNotIn("apps", found)
        self.assertNotIn("app_pages", found)
        kept = sqlite3.connect(path)
        try:
            self.assertEqual(kept.execute("PRAGMA user_version").fetchone()[0], SCHEMA_VERSION)
            self.assertEqual(kept.execute("SELECT at FROM chats WHERE id = 'c1'").fetchone()[0], 5)
        finally:
            kept.close()

    def test_a_store_from_before_apps_migrates_with_no_apps_tables(self) -> None:
        path = db_path(temp_hermes_home(self))
        old = connect(path)
        old.execute("DROP TABLE IF EXISTS app_pages")
        old.execute("DROP TABLE IF EXISTS apps")
        old.execute("PRAGMA user_version = 54")
        old.close()
        connect(path).close()
        found = tables(path)
        self.assertNotIn("apps", found)
        self.assertNotIn("app_pages", found)

    def test_a_fresh_store_has_no_apps_tables(self) -> None:
        path = db_path(temp_hermes_home(self))
        connect(path).close()
        self.assertTrue({"apps", "app_pages"}.isdisjoint(tables(path)))

    def test_features_carry_no_apps(self) -> None:
        temp_hermes_home(self)
        app = wire(self, RouteAdapter())
        request = FakeWeb.Request()
        request.match_info, request.headers = {}, {}
        answer = asyncio.run(route(app, plugin.PREFIX + "/info")(request))
        self.assertEqual(answer["status"], 200)
        self.assertNotIn("apps", answer["payload"]["features"])
        self.assertNotIn("apps", answer["payload"])


class ACanvasKeepsItsGrants(unittest.TestCase):
    """A v61 store gains the grants table without losing what its canvases hold."""

    def test_a_v61_store_upgrades_keeping_canvases_versions_and_data(self) -> None:
        path = db_path(temp_hermes_home(self))
        old = connect(path)
        old.execute(
            "INSERT INTO canvases (id, title, session_id, chat_id, version, pinned, archived, at,"
            " created_at) VALUES ('c1', 'Tip', 's1', 'chat-1', 1, 0, 0, 7, 5)"
        )
        old.execute(
            "INSERT INTO canvas_versions (canvas_id, version, html, tools, at)"
            " VALUES ('c1', 1, '<h1>Tip</h1>', '[\"files.search\"]', 7)"
        )
        old.execute(
            "INSERT INTO canvas_docs (canvas_id, collection, id, value, at)"
            " VALUES ('c1', 'notes', 'a', '{\"text\":\"one\"}', 7)"
        )
        # A store of the build before this one: no grants table, and the version it stops at.
        old.execute("DROP TABLE IF EXISTS canvas_grants")
        old.execute("PRAGMA user_version = 61")
        old.close()

        conn = connect(path)
        try:
            self.assertEqual(conn.execute("PRAGMA user_version").fetchone()[0], SCHEMA_VERSION)
            self.assertEqual(
                conn.execute("SELECT title, version FROM canvases WHERE id = 'c1'").fetchone(),
                ("Tip", 1),
            )
            self.assertEqual(
                conn.execute(
                    "SELECT html, tools FROM canvas_versions WHERE canvas_id = 'c1' AND version = 1"
                ).fetchone(),
                ("<h1>Tip</h1>", '["files.search"]'),
            )
            self.assertEqual(
                conn.execute(
                    "SELECT value FROM canvas_docs WHERE canvas_id = 'c1' AND id = 'a'"
                ).fetchone()[0],
                '{"text":"one"}',
            )
        finally:
            conn.close()

        # The answer the user gives is the canvas's, and it is on disk: a reopen still reads it.
        answered = canvases.grant(path, "c1", "files.search", True)
        self.assertEqual(
            {field: answered["grant"][field] for field in ("tool", "allowed")},
            {"tool": "files.search", "allowed": True},
        )
        self.assertEqual(answered["grants"], [answered["grant"]])
        self.assertEqual(
            canvases.current(path, "c1")["grants"], [answered["grant"]]
        )


class ABuildKeepsItsPlanColumns(unittest.TestCase):
    """A v77 store gains the plan columns on its builds, and keeps the builds it holds."""

    def test_a_v77_store_upgrades_keeping_its_builds(self) -> None:
        path = db_path(temp_hermes_home(self))
        old = connect(path)
        old.execute(
            "INSERT INTO canvases (id, title, session_id, chat_id, version, pinned, archived, at,"
            " created_at) VALUES ('c1', 'Tip', 's1', 'chat-1', 1, 0, 0, 7, 5)"
        )
        old.execute(
            "INSERT INTO canvas_builds (id, canvas_id, session_id, phase, requests, summary,"
            " run_id, at, created_at) VALUES ('b1', 'c1', 'canvas-b1', 'open', ?," 
            " NULL, NULL, 7, 5)",
            (json.dumps(["make it blue"]),),
        )
        # A store of the build before this one: no plan columns, and the version it stops at.
        old.execute("ALTER TABLE canvas_builds DROP COLUMN plan")
        old.execute("ALTER TABLE canvas_builds DROP COLUMN wait")
        old.execute("PRAGMA user_version = 77")
        old.close()

        conn = connect(path)
        try:
            self.assertEqual(conn.execute("PRAGMA user_version").fetchone()[0], SCHEMA_VERSION)
            self.assertEqual(
                tuple(
                    conn.execute(
                        "SELECT phase, requests, activity, version FROM canvas_builds "
                        "WHERE id = 'b1'"
                    ).fetchone()
                ),
                # An `open` build of the older store is put where its own wait said it was: this
                # one was building, with no activity line and no version behind it yet.
                ("building", json.dumps(["make it blue"]), None, None),
            )
        finally:
            conn.close()
        # The build the store holds is still the one its canvas reads, and a plan may be filed on it.
        self.assertEqual(builds.of_canvas(path, "c1")["id"], "b1")
        self.assertTrue(
            builds.plan(path, "b1", {"changes": "Blue.", "checks": [], "wait": True})
        )


class ABuildKeepsNoStepsItNeverRecorded(unittest.TestCase):
    """A v81 store gains the steps table, and the builds it holds read with no steps (I6)."""

    def test_a_v81_store_upgrades_and_its_builds_read_with_no_steps(self) -> None:
        path = db_path(temp_hermes_home(self))
        old = connect(path)
        old.execute(
            "INSERT INTO canvases (id, title, session_id, chat_id, version, pinned, archived, at,"
            " created_at) VALUES ('c1', 'Tip', 's1', 'chat-1', 1, 0, 0, 7, 5)"
        )
        old.execute(
            "INSERT INTO canvas_builds (id, canvas_id, session_id, phase, requests, summary,"
            " run_id, at, created_at) VALUES ('b1', 'c1', 'canvas-b1', 'published', ?, 'Done.',"
            " NULL, 9, 5)",
            (json.dumps(["make it blue"]),),
        )
        old.execute("DROP TABLE IF EXISTS canvas_build_steps")
        old.execute("PRAGMA user_version = 81")
        old.close()

        conn = connect(path)
        try:
            self.assertEqual(conn.execute("PRAGMA user_version").fetchone()[0], SCHEMA_VERSION)
            self.assertIn("canvas_build_steps", tables(path))
            self.assertEqual(
                tuple(
                    conn.execute(
                        "SELECT phase, requests, summary FROM canvas_builds WHERE id = 'b1'"
                    ).fetchone()
                ),
                ("published", json.dumps(["make it blue"]), "Done."),
            )
        finally:
            conn.close()
        listed = builds.listing(path, "c1")
        self.assertEqual([one["id"] for one in listed], ["b1"])
        self.assertNotIn("steps", listed[0])


class APreRenameStoreComesAcross(unittest.TestCase):
    """A host that ran the plugin before the rename: its takes and its days come across once.

    The store the reader's Charm reads is `take` and `take_days` now. A host that ran the build before
    it left `ramble` and `ramble_days` behind, and the day it held would be a day the reader could no
    longer open — so the upgrade moves them, and takes the old pair away.
    """

    def test_a_v86_store_answers_the_same_take_and_the_same_header_from_the_new_tables(self) -> None:
        path = db_path(temp_hermes_home(self))
        as_the_old_build_left_it(
            path,
            words="Buy the Ethiopian beans.",
            made=json.dumps({"title": "Beans", "gist": "Buy beans.", "acts": []}),
            header={"day": "2025-06-15", "header": "Beans and a quiet day.", "from_at": 9000000000000},
        )

        connect(path).close()

        conn = sqlite3.connect(path)
        try:
            self.assertEqual(conn.execute("PRAGMA user_version").fetchone()[0], SCHEMA_VERSION)
        finally:
            conn.close()
        self.assertEqual(
            {"ramble", "ramble_days"} & tables(path), set(), "the tables the old word left are gone"
        )
        self.assertEqual(
            {"ramble_digest", "ramble_at"} & indexes(path), set(), "and so is their index"
        )

        take = takes.entry(path, "r_old")
        self.assertEqual(take["transcript"], "Buy the Ethiopian beans.", "the same take")
        self.assertEqual(take["reading"]["title"], "Beans", "with the reading it was given")
        self.assertEqual(
            takes.header(path, "", "2025-06-15"),
            "Beans and a quiet day.",
            "and the same header over the day, answered without the bot being asked again",
        )

    def test_a_row_the_new_table_already_holds_is_left_alone(self) -> None:
        # A store that reached this build already holds the take under its new name, and the phone's
        # second post is one entry by its digest: neither is a second row, and neither is overwritten.
        path = db_path(temp_hermes_home(self))
        conn = connect(path)
        conn.execute(
            "INSERT INTO take (id, profile, at, offset, ms, stamped, state, transcript, reading,"
            " error, digest, created_at, updated_at)"
            " VALUES ('r_new', '', 1750000000, 0, 600, 0, 'read', 'the words', NULL, NULL,"
            " 'same', 1, 2)"
        )
        conn.close()
        as_the_old_build_left_it(
            path, words="the older words", digest="same", drop_new=False
        )

        connect(path).close()

        conn = sqlite3.connect(path)
        try:
            rows = conn.execute("SELECT id, transcript FROM take ORDER BY id").fetchall()
        finally:
            conn.close()
        self.assertEqual(rows, [("r_new", "the words")], "the row the new table held, and no other")
        self.assertNotIn("ramble", tables(path))

    def test_a_v84_store_s_columns_come_across_and_a_missing_one_is_its_default(self) -> None:
        # v83's store has no `reading` on a take and keys its header by the day alone, with no
        # profile: the columns are matched by name, so a column the old table lacks is what the new
        # table says it is by default — no reading, and the empty profile's day.
        path = db_path(temp_hermes_home(self))
        as_the_old_build_left_it(path, words="the words it heard", reading=False, days=OLD_DAYS_BY_DAY)
        conn = sqlite3.connect(path)
        conn.execute(
            "INSERT INTO ramble_days (day, header, from_at, at) VALUES ('2025-06-15', 'Two lines.', 9000000000000, 1)"
        )
        conn.commit()
        conn.close()

        connect(path).close()

        take = takes.entry(path, "r_old")
        self.assertIsNone(take["reading"], "a reply this store never held reads as no reading")
        self.assertEqual(take["transcript"], "the words it heard")
        conn = sqlite3.connect(path)
        try:
            self.assertEqual(
                conn.execute("SELECT profile, day, header FROM take_days").fetchall(),
                [("", "2025-06-15", "Two lines.")],
                "and the day's header is the empty profile's, as every take of that store was",
            )
        finally:
            conn.close()

    def test_a_store_holding_days_profiled_has_its_header_come_across_too(self) -> None:
        # The v85 store that kept the rebuilt table under its build-time name: whichever of the two a
        # store holds is the day's header, and both are gone once it has come across.
        path = db_path(temp_hermes_home(self))
        as_the_old_build_left_it(path, days=None)
        conn = sqlite3.connect(path)
        conn.execute(OLD_DAYS.replace("ramble_days", "ramble_days_profiled"))
        conn.execute(
            "INSERT INTO ramble_days_profiled (profile, day, header, from_at, at)"
            " VALUES ('work', '2025-06-15', 'Two lines.', 9000000000000, 1)"
        )
        conn.commit()
        conn.close()

        connect(path).close()

        conn = sqlite3.connect(path)
        try:
            self.assertEqual(
                conn.execute("SELECT profile, day, header FROM take_days").fetchall(),
                [("work", "2025-06-15", "Two lines.")],
            )
        finally:
            conn.close()
        self.assertNotIn("ramble_days_profiled", tables(path), "the old name goes with the move")

    def test_the_audio_a_pre_rename_store_left_moves_into_the_takes_folder(self) -> None:
        # A take's bytes live under `takes/<id>/`; the build before the rename kept them under
        # `rambles/<id>/`. A heard take's audio is deleted by design, so this is usually empty — the
        # folder is moved for the take whose hearing failed and whose bytes are still there.
        home = temp_hermes_home(self)
        path = db_path(home)
        as_the_old_build_left_it(path)
        left = path.parent / "rambles" / "r_old"
        left.mkdir(parents=True)
        (left / "audio.bin").write_bytes(b"the take as the phone heard it")

        connect(path).close()

        moved = path.parent / "takes" / "r_old" / "audio.bin"
        self.assertEqual(moved.read_bytes(), b"the take as the phone heard it", "the same bytes")
        self.assertFalse((path.parent / "rambles").exists(), "and the old folder is gone with it")


class AFlagKeepsItsStateWhenItIsRenamed(unittest.TestCase):
    """The record's folded-away flag is the reader's "Archived"; a store written before that name
    keeps what it held."""

    def test_a_store_with_the_first_column_name_opens_with_its_state_kept(self) -> None:
        path = db_path(temp_hermes_home(self))
        old = connect(path)
        old.execute("ALTER TABLE canvases RENAME COLUMN archived TO hidden")
        old.execute(
            "INSERT INTO canvases (id, title, session_id, chat_id, version, pinned, hidden, at,"
            " created_at) VALUES ('c1', 'Tip', 's1', 'chat-1', 1, 1, 1, 7, 5)"
        )
        # The build that wrote the first name, opening at the version before this one's.
        old.execute("PRAGMA user_version = 62")
        old.close()

        conn = connect(path)
        try:
            self.assertEqual(
                conn.execute("SELECT pinned, archived FROM canvases WHERE id = 'c1'").fetchone(),
                (1, 1),
            )
        finally:
            conn.close()
        self.assertIs(canvases.current(path, "c1")["archived"], True)


class ADeclaredNameNothingCanCall(unittest.TestCase):
    """The v62 pass: a name the one rule refuses is no declaration, so a row keeps only the rest."""

    def test_a_v61_store_drops_declared_names_nothing_can_call(self) -> None:
        # A name kept from before the rule tightened is a row the options draw and the grant route
        # refuses, so the switch could never be set and consent would be asked for a call that can
        # never be made: the migration filters every version's list, keeping the names it accepts.
        path = db_path(temp_hermes_home(self))
        old = connect(path)
        old.execute(
            "INSERT INTO canvases (id, title, session_id, chat_id, version, pinned, archived, at,"
            " created_at) VALUES ('c1', 'Tip', 's1', 'chat-1', 1, 0, 0, 7, 5)"
        )
        old.execute(
            "INSERT INTO canvas_versions (canvas_id, version, html, tools, at)"
            " VALUES ('c1', 1, '<h1>Tip</h1>', ?, 7)",
            (json.dumps(["todo_list", "files.search", "data.put", "files. search"]),),
        )
        old.execute("DROP TABLE IF EXISTS canvas_grants")
        old.execute("PRAGMA user_version = 61")
        old.close()

        conn = connect(path)
        try:
            self.assertEqual(
                conn.execute(
                    "SELECT tools FROM canvas_versions WHERE canvas_id = 'c1' AND version = 1"
                ).fetchone()[0],
                json.dumps(["files.search"]),
            )
        finally:
            conn.close()
        # And what is left is what the host can grant and the page can call.
        self.assertEqual(canvases.page(path, "c1")["tools"], ["files.search"])


class AV92StoreCountsFromZero(unittest.TestCase):
    def test_a_v92_store_gains_the_research_counts_at_zero_keeping_its_missions(self) -> None:
        path = db_path(temp_hermes_home(self))
        connect(path).close()
        conn = sqlite3.connect(path)
        try:
            for column in READING_COUNTS:
                conn.execute(f"ALTER TABLE research_missions DROP COLUMN {column}")
            conn.execute(
                "INSERT INTO research_missions (id, type, input, title, goal, format, audience, depth, outline, "
                "source_kinds, stage, formats, created_at, updated_at) "
                "VALUES ('m1', 'visit', 'Hurghada', 'Hurghada', '', 'visit', '', '', '[]', '[]', 'delivered', '[]', 1, 1)"
            )
            conn.execute("PRAGMA user_version = 92")
            conn.commit()
        finally:
            conn.close()

        connect(path).close()

        conn = sqlite3.connect(path)
        try:
            self.assertEqual(conn.execute("PRAGMA user_version").fetchone()[0], SCHEMA_VERSION)
            self.assertEqual(
                conn.execute("SELECT searched, refused, unreadable FROM research_missions WHERE id = 'm1'").fetchone(),
                (0, 0, 0),
            )
        finally:
            conn.close()


class AfkIsGone(unittest.TestCase):
    """v104 removes AFK's stored state and keeps every row and table that isn't AFK's."""

    AFK_COLUMNS = (
        "project_id, enabled, at, task, claimed_at, refusal, refused_at, session_id, stalled,"
        " stalled_at, prompt, pick_count, prompt_id"
    )

    def seed_v103(self) -> Path:
        """A store left by schema 103 with rows in AFK's tables and on a session's task column."""
        path = db_path(temp_hermes_home(self))
        connect(path).close()
        conn = sqlite3.connect(path)
        try:
            conn.execute(
                """CREATE TABLE IF NOT EXISTS project_afk (
                       project_id TEXT PRIMARY KEY,
                       enabled INTEGER NOT NULL,
                       at INTEGER NOT NULL,
                       task TEXT,
                       claimed_at INTEGER,
                       refusal TEXT,
                       refused_at INTEGER,
                       session_id TEXT,
                       stalled TEXT,
                       stalled_at INTEGER,
                       prompt TEXT,
                       pick_count INTEGER,
                       prompt_id TEXT
                   )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS holds (
                       project_id TEXT NOT NULL,
                       task TEXT NOT NULL,
                       repo TEXT NOT NULL,
                       number INTEGER NOT NULL,
                       created_at TEXT,
                       claimed_at INTEGER,
                       session_id TEXT,
                       stalled TEXT,
                       stalled_at INTEGER,
                       PRIMARY KEY (project_id, repo, number)
                   )"""
            )
            columns = {row[1] for row in conn.execute("PRAGMA table_info(project_sessions)")}
            if "task" not in columns:
                conn.execute("ALTER TABLE project_sessions ADD COLUMN task TEXT")
            conn.execute(
                f"INSERT INTO project_afk ({self.AFK_COLUMNS})"
                " VALUES ('p1', 1, 1700000000, ?, 1700000100, 'No GitHub.', 1700000200,"
                " 'gots-afk-265', 'failed', 1700000300, 'Work.', 3, 'e-one')",
                (json.dumps({"repo": "o/r", "number": 265}),),
            )
            conn.execute(
                """INSERT INTO holds (project_id, task, repo, number, created_at, claimed_at,
                                      session_id, stalled, stalled_at)
                   VALUES ('p1', ?, 'o/r', 265, '2026-10-01T00:00:00Z', 1700000100,
                           'gots-afk-265', NULL, NULL)""",
                (json.dumps({"repo": "o/r", "number": 265}),),
            )
            conn.execute(
                """INSERT INTO project_sessions (session_id, project_id, repo_root, path, branch,
                                                 mode, plan_pending, created_at, repos, plan_file,
                                                 files_dir, theseus, task)
                   VALUES ('gots-afk-265', 'p1', '/repo', '/repo/wt', 'hermes/afk-265', 'auto', 0,
                           1700000000, '[]', NULL, '/files/afk-265', NULL, ?)""",
                (json.dumps({"repo": "o/r", "number": 265}),),
            )
            conn.execute(
                "INSERT OR REPLACE INTO chats (id, at, deleted, value)"
                " VALUES ('chat-1', 1700000000000, 0, '{\"title\":\"Kept\"}')"
            )
            conn.execute(
                "INSERT OR REPLACE INTO host_settings (key, value) VALUES"
                " ('afk_pick_budget', '5'), ('afk_usage_threshold', '80'),"
                " ('triage_model', '\"m\"')"
            )
            conn.execute("PRAGMA user_version = 103")
            conn.commit()
        finally:
            conn.close()
        return path

    def test_the_upgrade_removes_afk_tables_and_keeps_sessions(self) -> None:
        path = self.seed_v103()
        connect(path).close()

        self.assertNotIn("project_afk", tables(path), "the switch table is gone")
        self.assertNotIn("holds", tables(path), "the holds table is gone")
        conn = sqlite3.connect(path)
        try:
            self.assertEqual(conn.execute("PRAGMA user_version").fetchone()[0], SCHEMA_VERSION)
            columns = {row[1] for row in conn.execute("PRAGMA table_info(project_sessions)")}
            self.assertNotIn("task", columns, "the session's task column is gone")
            self.assertEqual(
                conn.execute(
                    "SELECT project_id, branch, mode, files_dir FROM project_sessions"
                    " WHERE session_id = 'gots-afk-265'"
                ).fetchone(),
                ("p1", "hermes/afk-265", "auto", "/files/afk-265"),
                "the session row survives with its other columns",
            )
            self.assertEqual(
                conn.execute("SELECT value FROM chats WHERE id = 'chat-1'").fetchone(),
                ('{"title":"Kept"}',),
                "another table's rows survive",
            )
            self.assertEqual(
                conn.execute("SELECT key FROM host_settings ORDER BY key").fetchall(),
                [("triage_model",)],
                "only the bot's two AFK settings are deleted",
            )
        finally:
            conn.close()

    def test_a_fresh_store_has_no_afk_tables_or_task_column(self) -> None:
        path = db_path(temp_hermes_home(self))
        connect(path).close()
        self.assertNotIn("project_afk", tables(path))
        self.assertNotIn("holds", tables(path))
        conn = sqlite3.connect(path)
        try:
            columns = {row[1] for row in conn.execute("PRAGMA table_info(project_sessions)")}
            self.assertNotIn("task", columns)
        finally:
            conn.close()


class ANewerSchemaStoreKeepsItsSessionColumns(unittest.TestCase):
    def test_a_newer_schema_version_keeps_its_session_columns(self) -> None:
        path = db_path(temp_hermes_home(self))
        connect(path).close()
        # A build ahead of this one can leave the store at a higher version with a project_sessions
        # row missing a column ``sessions.FIELDS`` reads; connect must still answer ``sessions.read``.
        raw = sqlite3.connect(path)
        try:
            raw.execute("ALTER TABLE project_sessions RENAME TO project_sessions_future")
            raw.execute(
                """CREATE TABLE project_sessions (
                       session_id TEXT PRIMARY KEY,
                       project_id TEXT NOT NULL,
                       repo_root TEXT NOT NULL,
                       path TEXT,
                       branch TEXT,
                       mode TEXT NOT NULL DEFAULT 'auto',
                       plan_pending INTEGER NOT NULL DEFAULT 0,
                       created_at INTEGER NOT NULL,
                       repos TEXT,
                       plan_file TEXT,
                       theseus TEXT
                   )"""
            )
            raw.execute(
                "INSERT INTO project_sessions (session_id, project_id, repo_root, path, branch,"
                " mode, plan_pending, created_at)"
                " VALUES ('s1', 'p1', '/r', '/w', 'hermes/x', 'auto', 0, 1)"
            )
            raw.execute("DROP TABLE project_sessions_future")
            raw.execute(f"PRAGMA user_version = {SCHEMA_VERSION + 1}")
            raw.commit()
        finally:
            raw.close()

        found = sessions.read(path, "s1")
        self.assertEqual(found["session_id"], "s1")
        sessions.set_mode(path, "s1", "plan")
        self.assertEqual(sessions.read(path, "s1")["mode"], "plan")


if __name__ == "__main__":
    unittest.main()
