"""A repository leaving a project ends the sessions of it nothing was ever sent in.

The rule reads the project's chat records and Hermes's own store: a record whose clock never moved
past the one it was made at, holding no message, is a draft. The sweep ends each one the way the
daily sweep does (``end_session``), so the chat is a tombstone every device keeps, Hermes's session
is gone and the attachments folder with it.

Run: python3 -m unittest plugin.tests.test_repo_drafts -v
"""

from __future__ import annotations

import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from plugin import chats, cleanup, repos, sessions
from plugin.store import db_path
from plugin.tests._helpers import stub_projects_db, temp_hermes_home


def draft(session: str, **value) -> dict:
    """A chat record of the project's, made and never moved past it."""
    return {
        "hermesSessionId": session,
        "projectId": "p1",
        "createdAt": 1_000,
        "updatedAt": 1_000,
        **value,
    }


def records(*entries) -> dict:
    return {entry["hermesSessionId"]: {"at": 1, "value": entry} for entry in entries}


class DraftRuleTests(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)

    def found(self, made, messages: object = False) -> dict:
        with mock.patch.object(cleanup, "_has_messages", return_value=messages):
            return cleanup._draft_chats(made, "p1", self.home)

    def test_a_draft_of_the_project_is_found(self) -> None:
        self.assertEqual(self.found(records(draft("gots-1"))), {"gots-1": "gots-1"})

    def test_another_projects_draft_is_not(self) -> None:
        self.assertEqual(self.found(records(draft("gots-1", projectId="p2"))), {})

    def test_a_saved_draft_goes_too(self) -> None:
        # The daily sweep spares a saved draft; a project that changed under it does not.
        self.assertEqual(
            self.found(records(draft("gots-1", draftAt=1_001, draftText="half a thought"))),
            {"gots-1": "gots-1"},
        )

    def test_a_session_that_moved_is_not_a_draft(self) -> None:
        self.assertEqual(self.found(records(draft("gots-1", updatedAt=1_001))), {})

    def test_a_session_holding_a_message_is_kept(self) -> None:
        self.assertEqual(self.found(records(draft("gots-1")), messages=True), {})

    def test_a_session_that_cannot_be_checked_is_kept(self) -> None:
        self.assertEqual(self.found(records(draft("gots-1")), messages=None), {})

    def test_a_tombstoned_record_is_nothing_to_end(self) -> None:
        self.assertEqual(self.found({"gots-1": {"at": 2, "deleted": True}}), {})

    def test_a_bots_main_is_never_a_draft_of_a_project(self) -> None:
        self.assertEqual(self.found(records(draft("gots-1", main=True))), {})

    def test_a_record_naming_no_session_is_left_alone(self) -> None:
        self.assertEqual(self.found({"a": {"at": 1, "value": {"projectId": "p1"}}}), {})


class EndProjectDraftsTests(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.path = db_path(self.home)
        self.db = mock.Mock()
        for entry in (
            draft("gots-1"),
            draft("gots-2", updatedAt=1_500),
            draft("gots-3", projectId="p2"),
        ):
            chats.merge(self.path, {entry["hermesSessionId"]: {"at": 1, "value": entry}})

    def test_the_projects_drafts_are_ended_and_nothing_else_is(self) -> None:
        with mock.patch.object(cleanup, "_has_messages", return_value=False):
            done = cleanup.end_project_drafts(self.path, "p1", self.home, self.db)
        self.assertEqual(done, {"deleted": 1, "kept": 0})
        kept = chats.read(self.path)
        self.assertTrue(kept["gots-1"].get("deleted"), "the draft's chat is a tombstone")
        self.assertFalse(kept["gots-2"].get("deleted"), "a session that moved stays")
        self.assertFalse(kept["gots-3"].get("deleted"), "another project's draft stays")
        self.assertEqual(self.db.delete_session.call_args_list, [mock.call("gots-1")])

    def test_a_draft_the_host_never_opened_needs_no_removal(self) -> None:
        with (
            mock.patch.object(cleanup, "_has_messages", return_value=False),
            mock.patch.object(sessions, "read", return_value=None),
            mock.patch.object(sessions, "remove") as remove,
        ):
            done = cleanup.end_project_drafts(self.path, "p1", self.home, self.db)
        remove.assert_not_called()
        self.assertEqual(done, {"deleted": 1, "kept": 0})

    def test_a_draft_whose_tree_is_kept_is_a_session_with_work_in_it(self) -> None:
        with (
            mock.patch.object(cleanup, "_has_messages", return_value=False),
            mock.patch.object(sessions, "read", return_value={"repos": []}),
            mock.patch.object(sessions, "remove", return_value={"removed": False, "kept": []}),
        ):
            done = cleanup.end_project_drafts(self.path, "p1", self.home, self.db)
        self.assertEqual(done, {"deleted": 0, "kept": 1})
        self.assertFalse(chats.read(self.path)["gots-1"].get("deleted"), "its chat stays")

    def test_a_store_that_was_never_made_ends_nothing(self) -> None:
        nowhere = Path(self.home) / "no.db"
        done = cleanup.end_project_drafts(nowhere, "p1", self.home, self.db)
        self.assertEqual(done, {"deleted": 0, "kept": 0})


class RepoRemovalTests(unittest.TestCase):
    """The removal itself ends them, so the work lands with the app closed."""

    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.folder = SimpleNamespace(path=str(self.home / "app"), is_primary=True)
        (self.home / "app" / ".git").mkdir(parents=True)
        self.project = SimpleNamespace(id="p1", archived=False, folders=[self.folder])
        (self.home / "projects.db").write_bytes(b"")
        self.dropped: list[tuple[str, str]] = []
        self.db = mock.Mock()

    def remove(self, repo: str) -> bool:
        with (
            stub_projects_db(
                [self.project],
                get_project=lambda conn, project_id: self.project,
                remove_folder=lambda conn, project_id, path: self.dropped.append(
                    (project_id, path)
                ),
            ),
            mock.patch.object(repos.github, "origin_repo", lambda path: "acme/app"),
            mock.patch.object(repos.cleanup, "end_project_drafts") as self.ended,
        ):
            return repos.remove(self.home, "p1", repo, self.db)

    def test_a_repository_that_leaves_ends_the_projects_drafts(self) -> None:
        self.assertTrue(self.remove("acme/app"))
        self.assertEqual(self.dropped, [("p1", self.folder.path)], "the folder left the project")
        self.ended.assert_called_once_with(db_path(self.home), "p1", self.home, self.db)

    def test_a_repository_the_project_has_not_got_ends_nothing(self) -> None:
        self.assertFalse(self.remove("acme/other"))
        self.ended.assert_not_called()


if __name__ == "__main__":
    unittest.main()
