"""Tests for the bot's reading of a take (``plugin/take_reading.py``).

One call to the profile's own model reads the transcript, the day's earlier entries and the acts it
may name, and answers a shape the plugin holds to in code: a title, a gist and at most three acts.
The three free acts — a todo, a note, a message drafted into a chat and left unsent — are done as
the reading lands; a mission is held as one proposal with its words, waiting for a tap.

Hermes's model client isn't on a test run's path, so each case stands in for ``ctx.llm`` the way
``test_meetings`` does, and a take's words are heard by the dictation speech model's own stub
(``test_takes.speech``).
"""

from __future__ import annotations

import unittest
from types import SimpleNamespace
from typing import Any, Dict, List
from unittest import mock

from plugin import chats, takes, take_reading
from plugin.store import open_rows
from plugin.tests.test_takes import FakeLlm, RouteCase, ogg, speech


class ReadingTest(RouteCase):
    def setUp(self) -> None:
        super().setUp()
        self.llm = FakeLlm()
        model = mock.patch.object(take_reading, "ctx", SimpleNamespace(llm=self.llm))
        model.start()
        self.addCleanup(model.stop)

    def heard(self, words: str = "Buy more coffee.", *, frames: int = 30, at: int = 1750000000, offset: int = 0) -> str:
        """One take posted and heard into ``words``, as step 6 leaves it."""
        speech(self, words)
        entry = self.post(ogg(frames), at=at, offset=offset, ms=frames * 20)["payload"]["entry"]
        self.assertEqual(takes.hear(self.path, entry["id"])["state"], "heard")
        return entry["id"]

    def read(self, answer: Any, **kwargs: Any) -> Dict[str, Any]:
        """One entry heard, then read with ``answer`` as the model's one reply."""
        self.llm.answers.append(answer)
        return takes.read(self.path, self.heard(**kwargs))

    def test_a_reading_files_a_user_to_do_and_a_note_and_a_mission_waits_for_one_tap(self) -> None:
        # A user to-do is added by a run of the bot's own, which this case does not post: it reads
        # the reading, and `test_takes.UserTodoTest` drives the add itself.
        added: List[Dict[str, Any]] = []
        held_add = mock.patch.object(
            takes, "_add", lambda path, profile, entry_id, act: added.append(act)
        )
        held_add.start()
        self.addCleanup(held_add.stop)
        found = self.read(
            {
                "title": " More coffee ",
                "gist": " The office ran out. ",
                "acts": [
                    {"kind": "user_todo", "text": "Buy more coffee."},
                    {"kind": "note", "title": "Coffee", "text": "The office ran out on Friday."},
                    {"kind": "mission", "text": "Which local roasters deliver on a Saturday?"},
                ],
            }
        )
        self.assertEqual(found["state"], "read")
        self.assertEqual(found["transcript"], "Buy more coffee.")
        reading = found["reading"]
        self.assertEqual(reading["title"], "More coffee", "the title is the model's words, tidied")
        self.assertEqual(reading["gist"], "The office ran out.")
        self.assertEqual(
            [act["kind"] for act in reading["acts"]], ["user_todo", "note", "mission"]
        )
        todo, note, mission = reading["acts"]
        self.assertEqual(todo["text"], "Buy more coffee.")
        self.assertEqual(note["title"], "Coffee")
        self.assertEqual(note["text"], "The office ran out on Friday.")
        self.assertTrue(mission["waiting"], "a mission is a proposal waiting for one tap")
        self.assertFalse(todo.get("waiting") or note.get("waiting"), "the three free acts are done")
        self.assertEqual(
            [act["text"] for act in added],
            ["Buy more coffee."],
            "the user to-do is the one act a run is posted for",
        )
        self.assertEqual(len(self.llm.calls), 1, "one take is one model call")
        call = self.llm.calls[0]
        self.assertEqual(call["purpose"], "gots.takes.reading")
        self.assertIn("Buy more coffee.", call["input"][0]["text"])
        self.assertIn("user_todo", call["system_prompt"])
        self.assertIn("mission", call["system_prompt"])

        again = takes.read(self.path, found["id"])
        self.assertEqual(again["reading"], reading, "a read entry answers the reading it holds")
        self.assertEqual(len(self.llm.calls), 1, "and is not read a second time")
        self.assertEqual(len(added), 1, "nor is its to-do added a second time")

    def test_an_act_of_a_kind_the_reading_does_not_know_is_dropped_and_the_entry_still_files(self) -> None:
        found = self.read(
            {
                "title": "Call the plumber",
                "gist": "The sink is leaking.",
                "acts": [
                    {"kind": "call", "text": "Phone the plumber."},
                    {"kind": "note", "title": "Coffee", "text": "Buy more coffee."},
                ],
            }
        )
        self.assertEqual(found["state"], "read", "the entry files even when an act has no door")
        self.assertEqual(found["transcript"], "Buy more coffee.")
        self.assertEqual([act["kind"] for act in found["reading"]["acts"]], ["note"])

    def test_a_reading_that_is_not_the_shape_is_kept_as_no_reading_at_all(self) -> None:
        for index, answer in enumerate(
            (
                {"title": "No gist and no acts"},
                ["not", "an", "object"],
                {"title": "T", "gist": "G", "acts": "none"},
            )
        ):
            with self.subTest(answer=answer):
                found = self.read(answer, frames=30 + index, at=1750000000 + index * 60)
                self.assertEqual(found["state"], "read")
                self.assertIsNone(found["reading"], "an answer that is not the shape is no reading")
                self.assertEqual(found["transcript"], "Buy more coffee.", "the words stay the entry's")

    def test_a_fourth_act_past_the_three_is_dropped(self) -> None:
        found = self.read(
            {
                "title": "Four things",
                "gist": "More than a reading may do.",
                "acts": [
                    {"kind": "note", "title": f"Item {n}", "text": f"Item {n}"} for n in range(4)
                ],
            }
        )
        self.assertEqual([act["text"] for act in found["reading"]["acts"]], ["Item 0", "Item 1", "Item 2"])

    def test_a_field_past_its_bound_is_refused_and_the_reading_keeps_the_rest(self) -> None:
        found = self.read(
            {
                "title": "Two acts",
                "gist": "One of them is too long.",
                "acts": [
                    {"kind": "note", "title": "Long", "text": "x" * (take_reading.MAX_ACT + 1)},
                    {"kind": "note", "title": "Kept", "text": "This one fits."},
                ],
            }
        )
        self.assertEqual([act["kind"] for act in found["reading"]["acts"]], ["note"])

    def test_a_title_or_gist_past_its_bound_is_cut_and_the_acts_are_kept(self) -> None:
        found = self.read(
            {
                "title": "T" * (take_reading.MAX_TITLE + 20),
                "gist": "G" * (take_reading.MAX_GIST + 20),
                "acts": [{"kind": "note", "title": "Coffee", "text": "Buy more coffee."}],
            }
        )
        self.assertIsNotNone(found["reading"], "a long sentence about the take is still a reading")
        self.assertEqual(
            len(found["reading"]["title"]), take_reading.MAX_TITLE, "the title is cut"
        )
        self.assertEqual(
            len(found["reading"]["gist"]), take_reading.MAX_GIST, "and so is the gist"
        )
        self.assertEqual(
            [act["kind"] for act in found["reading"]["acts"]],
            ["note"],
            "and every act the model proposed is kept",
        )

    def test_a_message_is_drafted_into_a_chat_and_left_unsent(self) -> None:
        chats.merge(
            self.path,
            {"chat-1": {"at": 1000, "value": {"title": "Planning", "hermesSessionId": "s-1"}}},
        )
        found = self.read(
            {
                "title": "Tell Ada",
                "gist": "The plan moved.",
                "acts": [{"kind": "draft", "chat": "chat-1", "text": "The plan moved to Friday."}],
            }
        )
        self.assertEqual([act["kind"] for act in found["reading"]["acts"]], ["draft"])
        self.assertIn("Planning", self.llm.calls[0]["system_prompt"], "the reading is told which chats")
        held = chats.one(self.path, "chat-1")["value"]
        self.assertEqual(held["draftText"], "The plan moved to Friday.")
        self.assertIsInstance(held["draftAt"], int)
        conn = open_rows(self.path)
        try:
            waiting = conn.execute("SELECT COUNT(*) FROM outbox").fetchone()[0]
        finally:
            conn.close()
        self.assertEqual(waiting, 0, "a draft is left unsent, so nothing is queued for a run")

    def test_a_draft_into_a_chat_the_bot_does_not_hold_is_dropped(self) -> None:
        found = self.read(
            {
                "title": "Nobody to tell",
                "gist": "The chat is not one of the bot's.",
                "acts": [{"kind": "draft", "chat": "gone", "text": "Hello?"}],
            }
        )
        self.assertEqual(found["reading"]["acts"], [])

    def test_a_reading_names_each_act_s_kind_and_keeps_one_act_waiting(self) -> None:
        """Five kinds, one wait: each act keeps its kind, and a second waiting act is dropped.

        One reading holds at most three acts, so the five kinds are named over answers of two or
        three; the last reading is stored on the entry, and the prompt it was given is checked there.
        """
        known = {"chat-1": "Planning"}

        def acts_of(answers: Any, chats: Any = None) -> Any:
            reading = take_reading.check(
                {"title": "A day", "gist": "Some words.", "acts": answers}, chats
            )
            self.assertIsNotNone(reading, "an answer of that shape is a reading")
            return reading["acts"]

        free = acts_of(
            [
                {"kind": "user_todo", "text": "Take the deposit to the bank."},
                {"kind": "bot_todo", "text": "Find a good cafe open tonight."},
                {"kind": "note", "title": "Bank", "text": "The branch shuts at four."},
            ]
        )
        self.assertEqual([act["kind"] for act in free], ["user_todo", "bot_todo", "note"])
        self.assertFalse(free[0].get("waiting"), "a user to-do is added as the reading lands")
        self.assertTrue(free[1]["waiting"], "a bot to-do waits for the reader's tap")
        self.assertEqual(free[2]["title"], "Bank", "a note keeps its own field")

        rest = acts_of(
            [
                {"kind": "draft", "chat": "chat-1", "text": "The branch shuts at four."},
                {"kind": "mission", "text": "Which bank pays the best rate?"},
            ],
            known,
        )
        self.assertEqual([act["kind"] for act in rest], ["draft", "mission"])
        self.assertEqual(rest[0]["chat"], "chat-1", "a draft keeps the chat it names")
        self.assertTrue(rest[1]["waiting"], "a mission still waits")

        for first, second in (
            ("bot_todo", "mission"),
            ("mission", "bot_todo"),
            ("bot_todo", "bot_todo"),
        ):
            with self.subTest(first=first, second=second):
                held = acts_of(
                    [
                        {"kind": first, "text": "The first act."},
                        {"kind": second, "text": "The second act."},
                    ]
                )
                self.assertEqual(
                    [act["kind"] for act in held],
                    [first],
                    "one act that waits per reading, of either kind",
                )

        self.assertEqual(
            [
                act["kind"]
                for act in acts_of(
                    [
                        {"kind": "call", "text": "Phone the plumber."},
                        {"kind": "user_todo", "text": "Take the deposit to the bank."},
                    ]
                )
            ],
            ["user_todo"],
            "an unknown kind is still dropped",
        )

        found = self.read(
            {
                "title": "The bank and a cafe",
                "gist": "One errand is the reader's and one is the bot's.",
                "acts": [
                    {"kind": "user_todo", "text": "Take the deposit to the bank."},
                    {"kind": "bot_todo", "text": "Find a good cafe open tonight."},
                ],
            }
        )
        reading = found["reading"]
        self.assertEqual([act["kind"] for act in reading["acts"]], ["user_todo", "bot_todo"])
        self.assertTrue(reading["acts"][1]["waiting"], "the bot to-do is kept waiting on the entry")
        system = self.llm.calls[0]["system_prompt"]
        for kind in ("user_todo", "bot_todo", "note", "draft", "mission"):
            self.assertIn(kind, system, "the prompt names every kind the reading may name")
        self.assertIn("finding, checking, writing", system, "and says what the bot does itself")
        self.assertIn("hands", system, "and what needs the reader")
        self.assertIn("accounts", system)
        self.assertIn("question worth researching", system, "and what is a mission")

    def test_a_second_user_to_do_is_dropped_because_one_run_adds_the_take(self) -> None:
        """One take is added by one run, so its reading holds one user to-do, whatever it named.

        The add's report finds the act the take's key was written on — the first one — so a second
        would never be added at all, and its card would say ``Adding…`` until the deadline turned
        that into a failure nobody could have prevented.
        """
        reading = take_reading.check(
            {
                "title": "Two errands",
                "gist": "Two things only the reader can do.",
                "acts": [
                    {"kind": "user_todo", "text": "Take the deposit to the bank."},
                    {"kind": "user_todo", "text": "Post the parcel."},
                    {"kind": "note", "title": "Bank", "text": "The branch shuts at four."},
                ],
            }
        )
        self.assertIsNotNone(reading)
        self.assertEqual(
            [act["text"] for act in reading["acts"]],
            ["Take the deposit to the bank.", "The branch shuts at four."],
            "the first user to-do is kept, the second dropped, and the rest of the reading stands",
        )

    def test_todo_is_no_kind_a_reading_may_name(self) -> None:
        """``todo`` is the word the kinds were before the split: stored rows keep it, none names it.

        A reading is stored as the model's answer validated here, so a kind taken out of the table
        is one no new reading can carry — and the app's own card for it stays, for the rows a
        device already holds (`charm.tsx`).
        """
        self.assertNotIn("todo", take_reading.KINDS)
        self.assertNotIn("todo", take_reading.ACTS, "so it is not a kind the schema offers")
        self.assertNotIn(
            "todo",
            take_reading.READING_SCHEMA["properties"]["acts"]["items"]["properties"]["kind"]["enum"],
            "and it is not in the enum the model is asked to answer from",
        )
        reading = take_reading.check(
            {"title": "T", "gist": "G", "acts": [{"kind": "todo", "text": "Buy more coffee."}]}
        )
        self.assertIsNotNone(reading)
        self.assertEqual(reading["acts"], [], "a kind nothing writes is not an act")

    def test_the_day_s_earlier_entries_are_read_with_the_take(self) -> None:
        first = self.heard("The coffee order is late.", frames=30, at=1750000000)
        self.assertIsNotNone(first)
        second = self.heard("It arrived.", frames=31, at=1750000060)
        self.llm.answers.append({"title": "Coffee", "gist": "It arrived.", "acts": []})
        takes.read(self.path, second)
        payload = self.llm.calls[0]["input"][0]["text"]
        self.assertIn("The coffee order is late.", payload, "the day's earlier take is context")
        self.assertIn("It arrived.", payload, "and the take being read is the point")

    def test_a_model_that_fails_leaves_the_entry_read_with_no_reading(self) -> None:
        found = self.read(RuntimeError("the model is away"))
        self.assertEqual(found["state"], "read")
        self.assertIsNone(found["reading"])
        self.assertEqual(found["transcript"], "Buy more coffee.")


if __name__ == "__main__":
    unittest.main()
