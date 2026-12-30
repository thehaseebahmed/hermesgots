"""The repositories a session's worktrees are made in: the ones it names, and no others.

The first call narrows the project's git folders to the paths it was given; after that the session's
own record is the set, so a later turn never adds a worktree the session did not start with.

Run: python3 -m unittest plugin.tests.test_workspace_repos -v
"""

from __future__ import annotations

import os
import shutil
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from plugin import sessions
from plugin.store import connect, db_path
from plugin.tests._helpers import stub_projects_db


class WorkspaceReposTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.home = Path(self.tmp.name)
        self.db = db_path(self.home)
        self.made: list[str] = []
        self.primary = self.folder("gots", primary=True)
        self.app = self.folder("gots-app")
        self.docs = self.folder("docs")
        self.project = SimpleNamespace(
            id="p1", archived=False, folders=[self.primary, self.app, self.docs]
        )
        # _project reads projects.db, and the stub answers only when the file it names exists.
        (self.home / "projects.db").write_bytes(b"")
        for patcher in (
            stub_projects_db([self.project]),
            mock.patch.object(sessions, "_repo_name", lambda root: Path(root).name),
            mock.patch.object(sessions, "_create_worktree", self.make_tree),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def folder(self, name: str, primary: bool = False) -> SimpleNamespace:
        path = self.home / name
        (path / ".git").mkdir(parents=True)
        return SimpleNamespace(path=str(path), is_primary=primary)

    def make_tree(self, root: str, name: str, auth: object = None) -> dict:
        tree = Path(root) / ".worktrees" / name
        tree.mkdir(parents=True)
        self.made.append(root)
        return {"path": str(tree), "branch": f"hermes/{name}"}

    def ensure(self, session_id: str, repos: list[str] | None = None, mode: object = None) -> dict:
        return sessions.ensure(
            self.db, self.home, session_id, "p1", None, mode, repos=repos
        )

    def repository_roots(self, session_id: str) -> list[str]:
        record = sessions.read(self.db, session_id)
        assert record is not None
        return [repo["repo_root"] for repo in record["repos"]]

    def test_a_session_starts_only_in_the_repositories_it_names(self) -> None:
        # Named the way the app names them: a path with a `..` in it and one with a trailing slash
        # both match the project's own folder once normalised.
        chosen = [
            str(self.home / "gots-app" / ".." / "gots-app"),
            str(self.docs.path) + os.sep,
        ]
        record = self.ensure("gots-1", repos=chosen)
        self.assertEqual(
            [repo["name"] for repo in record["repos"]], ["gots-app", "docs"]
        )
        self.assertEqual(
            self.repository_roots("gots-1"), [str(self.app.path), str(self.docs.path)]
        )
        self.assertEqual(self.made, [str(self.app.path), str(self.docs.path)])
        self.assertFalse(
            (Path(self.primary.path) / ".worktrees").exists(),
            "a repository the session did not name was left alone",
        )

    def test_a_second_turn_never_makes_a_tree_for_a_repository_left_out(self) -> None:
        self.ensure("gots-1", repos=[self.app.path, self.docs.path])
        made = list(self.made)
        self.ensure("gots-1")
        self.assertEqual(
            self.repository_roots("gots-1"), [str(self.app.path), str(self.docs.path)]
        )
        self.assertEqual(self.made, made, "a later turn added no worktree")
        self.assertFalse((Path(self.primary.path) / ".worktrees").exists())

    def test_no_list_at_all_takes_every_repository_of_the_project(self) -> None:
        record = self.ensure("gots-1")
        self.assertEqual(
            [repo["repo_root"] for repo in record["repos"]],
            [str(self.primary.path), str(self.app.path), str(self.docs.path)],
        )
        self.assertEqual(
            self.made,
            [str(self.primary.path), str(self.app.path), str(self.docs.path)],
        )

    def test_a_list_naming_no_repository_of_the_project_is_refused(self) -> None:
        with self.assertRaises(ValueError) as raised:
            self.ensure("gots-1", repos=[str(self.home / "elsewhere")])
        self.assertIn("elsewhere is not a repository of this project.", str(raised.exception))
        self.assertIsNone(sessions.read(self.db, "gots-1"))
        self.assertEqual(self.made, [], "nothing was made for a refused choice")

    def test_a_repository_taken_out_before_the_send_is_refused_not_dropped(self) -> None:
        # The plan's risk: a repository removed from the project between the pick and the send must
        # leave the message unsent with the host's words, not start the session in what is left.
        self.project.folders = [self.primary, self.app]
        with self.assertRaises(ValueError) as raised:
            self.ensure("gots-1", repos=[self.app.path, self.docs.path])
        self.assertIn("docs is not a repository of this project.", str(raised.exception))
        self.assertIsNone(sessions.read(self.db, "gots-1"))
        self.assertEqual(self.made, [])

    def test_a_later_list_naming_an_unknown_folder_is_inert(self) -> None:
        # The app keeps asking with its own copy of the set on every turn; a copy that names a folder
        # this project never had must not refuse a turn the record has already answered. Only a first
        # call is checked, because only a first call is the one that decides.
        self.ensure("gots-1", repos=[self.app.path])
        made = list(self.made)
        elsewhere = str(self.home / "elsewhere")
        (self.home / "elsewhere" / ".git").mkdir(parents=True)
        record = self.ensure("gots-1", repos=[self.app.path, elsewhere])
        self.assertEqual(
            [repo["repo_root"] for repo in record["repos"]],
            [str(self.app.path)],
            "the record's set stands",
        )
        self.assertEqual(self.made, made, "and no tree was made for the unknown folder")

    def test_an_empty_list_is_refused(self) -> None:
        with self.assertRaises(ValueError) as raised:
            self.ensure("gots-1", repos=[])
        self.assertIn(
            "None of the chosen folders is a repository of this project.",
            str(raised.exception),
        )
        self.assertIsNone(sessions.read(self.db, "gots-1"))
        self.assertEqual(self.made, [])

    def test_a_session_started_with_no_mode_records_auto(self) -> None:
        record = self.ensure("gots-1")
        self.assertEqual(record["mode"], "auto")

    def test_a_start_that_names_a_mode_keeps_it(self) -> None:
        record = self.ensure("gots-1", mode="accept_edits")
        self.assertEqual(record["mode"], "accept_edits")

    def test_a_legacy_mode_is_stored_as_the_one_it_reads_as(self) -> None:
        self.ensure("gots-1", mode="theseus")
        with closing(connect(self.db)) as conn:
            stored = conn.execute(
                "SELECT mode FROM project_sessions WHERE session_id = ?", ("gots-1",)
            ).fetchone()[0]
        self.assertEqual(stored, "auto")

    def test_a_row_older_builds_wrote_reads_as_auto(self) -> None:
        self.ensure("gots-1", mode="auto")
        with closing(connect(self.db)) as conn:
            conn.execute(
                "UPDATE project_sessions SET mode = 'theseus' WHERE session_id = ?", ("gots-1",)
            )
        self.assertEqual(sessions.read(self.db, "gots-1")["mode"], "auto")

    def test_a_mode_the_plugin_cannot_read_is_kept_not_promoted(self) -> None:
        self.ensure("gots-1", mode="plan")
        with closing(connect(self.db)) as conn:
            conn.execute("UPDATE project_sessions SET mode = '' WHERE session_id = ?", ("gots-1",))
        # A later start in a session whose tree went missing rebuilds it and writes the mode back.
        for tree in Path(self.made[0]).glob(".worktrees/*"):
            shutil.rmtree(tree)
        self.ensure("gots-1")
        with closing(connect(self.db)) as conn:
            stored = conn.execute(
                "SELECT mode FROM project_sessions WHERE session_id = ?", ("gots-1",)
            ).fetchone()[0]
        self.assertEqual(stored, "", "the row keeps what it held; nothing turns it into Auto")

    def test_a_fresh_table_starts_at_the_shared_default(self) -> None:
        with closing(connect(self.db)) as conn:
            ddl = conn.execute(
                "SELECT sql FROM sqlite_master WHERE name = 'project_sessions'"
            ).fetchone()[0]
        self.assertIn(f"DEFAULT '{sessions.DEFAULT_MODE}'", ddl)

    def test_a_mode_that_is_not_a_word_is_refused(self) -> None:
        with self.assertRaises(ValueError):
            self.ensure("gots-1", mode=["auto"])
        with self.assertRaises(ValueError):
            sessions.set_mode(self.db, "gots-1", {"m": "auto"})


if __name__ == "__main__":
    unittest.main()
