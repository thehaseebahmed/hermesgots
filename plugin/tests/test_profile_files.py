"""The bot's own files, read and written from its profile: `SOUL.md`, `memories/USER.md`,
`memories/MEMORY.md`, and nothing else.

The route takes a file's id, never a path, so the table of ids is the whole address space — these
drive that table over a throwaway home and read the files back off the disk.

Run: python3 -m unittest plugin.tests.test_profile_files -v
"""

from __future__ import annotations

import os
import threading
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from plugin import profile_files
from plugin.profile_files import FILES, MAX_BYTES, Refused, read, remove, write


class ProfileFiles(unittest.TestCase):
    def setUp(self) -> None:
        self.folder = TemporaryDirectory()
        self.home = Path(self.folder.name)

    def tearDown(self) -> None:
        self.folder.cleanup()

    def test_a_profile_with_nothing_written_reads_three_empty_files(self) -> None:
        files = read(self.home)
        self.assertEqual([one["id"] for one in files], [one[0] for one in FILES])
        self.assertEqual([one["text"] for one in files], ["", "", ""], "nothing written yet")
        self.assertEqual([one["modified"] for one in files], [None, None, None], "and no clock")
        self.assertFalse((self.home / "memories").exists(), "reading writes nothing")

    def test_a_write_lands_and_reads_back_with_its_words_and_its_clock(self) -> None:
        written = write(self.home, "soul", "You are Sparrow, and you are kind.")
        self.assertEqual(written["id"], "soul")
        self.assertEqual(written["text"], "You are Sparrow, and you are kind.")
        self.assertTrue(written["modified"], "a written file knows when")
        self.assertEqual(
            (self.home / "SOUL.md").read_text(encoding="utf-8"),
            "You are Sparrow, and you are kind.",
            "and the file on the host is the words the app sent",
        )
        self.assertEqual(read(self.home)[0]["text"], "You are Sparrow, and you are kind.")

    def test_a_write_makes_the_memories_folder_it_needs(self) -> None:
        write(self.home, "memory", "The reader prefers short answers.")
        self.assertEqual(
            (self.home / "memories" / "MEMORY.md").read_text(encoding="utf-8"),
            "The reader prefers short answers.",
        )

    def test_nothing_outside_the_three_files_is_read_or_written(self) -> None:
        for named in ("../../etc/passwd", "SOUL.md", "/etc/passwd", "memories/../SOUL.md", None, 7):
            with self.assertRaises(Refused, msg=f"{named!r} is not one of the bot's files"):
                write(self.home, named, "hello")
        self.assertFalse((self.home / "SOUL.md").exists(), "and no file was made on the way")

    def test_a_write_past_the_cap_is_refused_and_the_file_keeps_its_last_words(self) -> None:
        write(self.home, "user", "as it was")
        with self.assertRaises(Refused):
            write(self.home, "user", "x" * (MAX_BYTES + 1))
        self.assertEqual(read(self.home)[1]["text"], "as it was", "the last whole write stands")

    def test_removing_a_file_leaves_it_empty_and_removing_it_again_is_the_same_answer(self) -> None:
        write(self.home, "user", "The reader is Jack.")
        files = remove(self.home, "user")
        self.assertEqual(files[1]["text"], "", "the file reads as empty once it is gone")
        self.assertIsNone(files[1]["modified"], "and holds no clock")
        self.assertFalse((self.home / "memories" / "USER.md").exists(), "nothing is left on the host")
        self.assertEqual(remove(self.home, "user")[1]["text"], "", "removing it again is not a refusal")
        with self.assertRaises(Refused):
            remove(self.home, "../SOUL.md")

    def test_a_file_written_as_something_other_than_text_is_refused(self) -> None:
        with self.assertRaises(Refused):
            write(self.home, "soul", {"words": "not a string"})
        self.assertFalse((self.home / "SOUL.md").exists())

    def test_two_saves_of_one_file_at_once_leave_one_whole_text(self) -> None:
        first, second = "A" * 40_000, "B" * 40_000
        errors: list[BaseException] = []

        def save(text: str) -> None:
            try:
                write(self.home, "soul", text)
            except BaseException as why:  # noqa: BLE001 - the test reports what the writer raised
                errors.append(why)

        for _ in range(20):
            threads = [threading.Thread(target=save, args=(first,)), threading.Thread(target=save, args=(second,))]
            for one in threads:
                one.start()
            for one in threads:
                one.join()

        self.assertEqual(errors, [], "no save was refused: the file is the bot's either way")
        text = (self.home / "SOUL.md").read_text(encoding="utf-8")
        self.assertIn(text, (first, second), "the file is one of the two, never a blend of both")
        self.assertEqual(
            [one.name for one in self.home.iterdir() if one.name.startswith(".SOUL.md.")],
            [],
            "and no half-written copy was left beside it",
        )

    def test_an_empty_text_is_a_file_emptied_rather_than_a_refusal(self) -> None:
        write(self.home, "soul", "something")
        write(self.home, "soul", "")
        self.assertEqual((self.home / "SOUL.md").read_text(encoding="utf-8"), "")
        self.assertEqual(read(self.home)[0]["text"], "")
        self.assertTrue(profile_files.path_of(self.home, "soul").exists(), "the file stays")

    @unittest.skipIf(os.geteuid() == 0, "a root process reads through a file's permissions")
    def test_a_file_that_cannot_be_read_is_refused_rather_than_answered_empty(self) -> None:
        # A soul nobody may read is not an empty soul: answering it as empty would offer a blank card
        # over words nobody saw, and the next save would write over them.
        (self.home / "SOUL.md").write_text("Mine.", encoding="utf-8")
        (self.home / "SOUL.md").chmod(0o000)
        try:
            with self.assertRaises(Refused):
                read(self.home)
        finally:
            (self.home / "SOUL.md").chmod(0o600)

    def test_a_folder_where_the_soul_belongs_is_refused_rather_than_answered_empty(self) -> None:
        # Root reads through a file's permissions, so the development image cannot build the case
        # above; a folder at the file's place fails to read for every user, and answers the same way.
        (self.home / "SOUL.md").mkdir()
        with self.assertRaises(Refused):
            read(self.home)

    def test_a_file_that_is_not_text_says_so_rather_than_failing_the_route(self) -> None:
        (self.home / "SOUL.md").write_bytes(b"\xff\xfe not text")
        with self.assertRaises(Refused):
            read(self.home)

    def test_a_soul_written_as_an_unencodable_string_is_refused(self) -> None:
        with self.assertRaises(Refused):
            write(self.home, "soul", "\ud800")

    def test_a_link_inside_the_home_is_read_through_and_a_save_replaces_it(self) -> None:
        shared = self.home / "shared-soul.md"
        shared.write_text("Shared.", encoding="utf-8")
        (self.home / "SOUL.md").symlink_to(shared)
        self.assertEqual(read(self.home)[0]["text"], "Shared.", "read through the link")
        write(self.home, "soul", "Mine now.")
        self.assertFalse((self.home / "SOUL.md").is_symlink(), "the save leaves a file, not a link")
        self.assertEqual((self.home / "SOUL.md").read_text(encoding="utf-8"), "Mine now.")

    def test_a_link_leading_out_of_the_home_is_refused_read_or_written(self) -> None:
        outside = TemporaryDirectory()
        self.addCleanup(outside.cleanup)
        elsewhere = Path(outside.name) / "soul.md"
        elsewhere.write_text("Not mine.", encoding="utf-8")
        (self.home / "SOUL.md").symlink_to(elsewhere)
        with self.assertRaises(Refused):
            read(self.home)
        with self.assertRaises(Refused):
            write(self.home, "soul", "Mine now.")
        self.assertEqual(elsewhere.read_text(encoding="utf-8"), "Not mine.", "left alone")

    def test_a_memories_folder_that_leads_out_of_the_home_is_refused(self) -> None:
        outside = TemporaryDirectory()
        self.addCleanup(outside.cleanup)
        (self.home / "memories").symlink_to(Path(outside.name), target_is_directory=True)
        with self.assertRaises(Refused):
            write(self.home, "user", "The reader is Jack.")
        self.assertEqual(list(Path(outside.name).iterdir()), [], "nothing written elsewhere")

