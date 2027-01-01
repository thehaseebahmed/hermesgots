"""Unit and route tests for pending project clone dismissal and slug validation (`plugin/clones.py`).

Run: python3 -m unittest plugin.tests.test_clones -v
"""

from __future__ import annotations

import asyncio
import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

import plugin
from plugin import clones
from plugin.store import connect, db_path
from plugin.tests._helpers import FakeWeb, RouteAdapter, route, temp_hermes_home, wire


def _insert_clone(home: Path, slug: str, status: str = "failed") -> None:
    conn = connect(db_path(home))
    try:
        conn.execute(
            "INSERT INTO project_clones (slug, name, description, repos, status, error, created_at,"
            " updated_at) VALUES (?, ?, NULL, ?, ?, NULL, 1, 1)",
            (slug, slug, json.dumps([]), status),
        )
        conn.commit()
    finally:
        conn.close()


class CloneDismissValidationTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.base = Path(self.tmp.name)
        self.home = self.base / "hermes"
        self.projects = self.home / "projects"
        self.projects.mkdir(parents=True)
        self.sibling = self.base / "sibling"
        self.sibling.mkdir()
        (self.sibling / "keep.txt").write_text("keep", encoding="utf-8")
        self.victim = self.base / "victim"
        self.victim.mkdir()
        (self.victim / "keep.txt").write_text("keep", encoding="utf-8")
        self.real_project = self.projects / "real-app"
        self.real_project.mkdir()
        (self.real_project / "keep.txt").write_text("keep", encoding="utf-8")

    def test_invalid_and_traversal_slugs_are_rejected_without_touching_disk(self) -> None:
        bad_slugs = [
            "",
            "..",
            ".",
            "../sibling",
            "../../victim",
            str(self.victim),
            "-foo",
            ".foo",
            "a/b",
            "a\\b",
            "UPPER",
            "has space",
            "has\x00null",
        ]
        for slug in bad_slugs:
            with self.subTest(slug=slug):
                self.assertFalse(clones.dismiss(self.home, slug))
                self.assertIsNone(clones.retry(self.home, slug))
        self.assertTrue(self.home.exists())
        self.assertTrue(self.projects.exists())
        self.assertTrue((self.sibling / "keep.txt").exists())
        self.assertTrue((self.victim / "keep.txt").exists())
        self.assertTrue((self.real_project / "keep.txt").exists())

    def test_missing_pending_row_does_not_delete_existing_project_folder(self) -> None:
        self.assertFalse(clones.dismiss(self.home, "real-app"))
        self.assertTrue((self.real_project / "keep.txt").exists())

    def test_symlink_project_folder_is_refused_even_with_pending_row(self) -> None:
        link_path = self.projects / "link-proj"
        link_path.symlink_to(self.victim)
        _insert_clone(self.home, "link-proj")

        self.assertFalse(clones.dismiss(self.home, "link-proj"))
        self.assertTrue(link_path.is_symlink())
        self.assertTrue((self.victim / "keep.txt").exists())

    def test_legitimate_pending_clone_row_and_folder_are_removed(self) -> None:
        folder = self.projects / "demo-app"
        folder.mkdir()
        (folder / "partial.txt").write_text("x", encoding="utf-8")
        _insert_clone(self.home, "demo-app")

        self.assertTrue(clones.dismiss(self.home, "demo-app"))
        self.assertFalse(folder.exists())
        self.assertEqual(clones.pending(self.home), [])
        self.assertTrue((self.real_project / "keep.txt").exists())

    def test_folder_rejects_invalid_slug_and_symlink_escape(self) -> None:
        with self.assertRaises(ValueError):
            clones._folder(self.home, "..")
        with self.assertRaises(ValueError):
            clones._folder(self.home, str(self.victim))
        link_path = self.projects / "link-proj"
        link_path.symlink_to(self.victim)
        with self.assertRaises(ValueError):
            clones._folder(self.home, "link-proj")


class DeleteProjectRouteTest(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.projects = self.home / "projects"
        self.projects.mkdir(parents=True, exist_ok=True)
        self.real_project = self.projects / "real-app"
        self.real_project.mkdir()
        (self.real_project / "keep.txt").write_text("keep", encoding="utf-8")
        self.app = wire(self, RouteAdapter())

    def _remove(self, project_id: str) -> dict:
        request = FakeWeb.Request()
        request.match_info = {"project_id": project_id}
        request.headers = {}
        request.query = {}
        handler = route(self.app, plugin.PREFIX + "/projects/{project_id}/remove", "POST")
        return asyncio.run(handler(request))

    def test_route_refuses_traversal_empty_and_missing_pending_ids(self) -> None:
        for project_id in ("pending-", "pending-..", "pending-../..", "pending-real-app"):
            with self.subTest(project_id=project_id):
                answer = self._remove(project_id)
                self.assertEqual(answer["status"], 404)
        self.assertTrue(self.home.exists())
        self.assertTrue((self.real_project / "keep.txt").exists())

    def test_route_removes_existing_pending_clone(self) -> None:
        folder = self.projects / "demo-app"
        folder.mkdir()
        _insert_clone(self.home, "demo-app")

        answer = self._remove("pending-demo-app")
        self.assertEqual(answer["status"], 200)
        self.assertFalse(folder.exists())


if __name__ == "__main__":
    unittest.main()
