"""A Visit a place mission: the brief, the plan, the claims about named things, the venue rule and
the guide written from the ledger.

Run: python3 -m unittest plugin.tests.test_visit -v
"""

from __future__ import annotations

import dataclasses
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from plugin import research

BRIEF = {
    "title": "Visiting Hurghada",
    "place": {"name": "Hurghada", "region": "Red Sea", "country": "Egypt"},
    "covers": ["centre", "places", "food", "stay"],
    "diets": ["halal"],
    "diet_note": "",
    "month": 3,
    "interests": "diving",
    "stay_kinds": ["hotel", "rental"],
    "budget": "mid",
    "stay_note": "",
}
PLAN = {
    "centre": ["El Dahar"],
    "places": ["El Mina Mosque", "Giftun Islands"],
    "food": ["Dishes", "Halal places to eat"],
    "stay": ["Areas", "Hotels"],
}

# Every page the tool checks a passage against, by address.
PAGES = {
    "https://egypt.travel/hurghada": "El Dahar is the oldest part of the town, home to the souk. "
    "El Mina Mosque is the largest mosque in Hurghada, on the seafront. "
    "The Giftun Islands lie a short boat ride offshore and are a protected area.",
    "https://baytsayadeen.example/menu": "All our meat is certified halal by the Red Sea Halal Board. "
    "We grill fish to order.",
    "https://koshary.example": "Everything we serve is halal and there is no alcohol.",
    "https://forum.example/eat": "The grill house is halal, like most places in town. "
    "The Lighthouse is not halal but has great seafood.",
    "https://guide.example/food": "Koshari is rice, lentils and pasta under a tomato sauce.",
    "https://guide.example/stay": "Sakkala suits a first visit, close to the marina. "
    "The Marina Lodge is a boutique hotel by the marina with rooms from 60 dollars.",
}


def claim(section, text, url, snippet, kind="guides", place_kind=None, place=None, diet=None):
    args = {"claim": text, "url": url, "title": "A page", "kind": kind, "snippet": snippet, "section": section}
    if place_kind:
        args.update(place_kind=place_kind, place=place)
    if diet:
        args["diet"] = diet
    return args


class FakeLlm:
    def __init__(self) -> None:
        self.calls: list = []

    def complete_structured(self, **kwargs):
        self.calls.append(kwargs)
        purpose = kwargs["purpose"].rsplit(".", 1)[-1]
        parsed = {
            "brief": BRIEF,
            "outline": PLAN,
            "visit_glance": {"glance": ["Hurghada grew from a fishing village. [c1]"]},
            "visit_centre": {"sections": [{"title": "El Dahar", "paragraphs": ["It is the old town. [c1]"]}]},
            "visit_places": {
                "history": ["The mosque stands on the seafront. [c2]"],
                "places": [
                    {"id": "v1", "kind": "Mosque", "area": "Seafront", "group": "city", "travel": "",
                     "why": ["It is the largest mosque. [c2]"], "history": [], "practical": [],
                     "tags": ["Landmark", "landmark", "Sea views", "Old", "Fourth"], "facts": [], "area_id": "v1"},
                    {"id": "v2", "kind": "Islands", "area": "Offshore", "group": "reach", "travel": "A boat ride",
                     "why": ["They are protected. [c3]"], "history": [], "practical": []},
                    {"id": "v9", "kind": "Made up", "area": "", "group": "city", "travel": "",
                     "why": ["Nobody recorded it."], "history": [], "practical": []},
                ],
            },
            "visit_food": {
                "dishes": [{"id": "d1", "line": ["Rice, lentils and pasta. [c9]"]}],
                "venues": [
                    {"id": "w1", "area": "El Dahar", "cuisine": "Seafood", "price": "$$", "why": ["Grilled fish. [c5]"],
                     "tags": ["Fish"], "facts": [{"kind": "meals", "value": "Fish grilled to order", "claim": "c5"}],
                     "area_id": "zz"},
                    {"id": "w4", "area": "Marina", "cuisine": "Seafood", "price": "$$$", "why": ["Seafood. [c8]"]},
                ],
            },
            "visit_stay": {
                "areas": [{"id": "a1", "suits": "First visits", "why": ["Close to the marina. [c10]"]}],
                "hotels": [{"id": "h1", "kind": "Boutique hotel", "area": "Marina", "price": "cheap",
                            "why": ["By the marina. [c11]"], "practical": ["Rooms from 60 dollars. [c11]"],
                            "tags": ["By the marina"],
                            "facts": [
                                {"kind": "rate", "value": "From 60 dollars", "claim": "c11"},
                                {"kind": "rate", "value": "A second rate", "claim": "c11"},
                                {"kind": "duration", "value": "Close to the marina", "claim": "c10"},
                                {"kind": "price", "value": "Cheap", "claim": "c11"},
                            ],
                            "area_id": "a1"}],
            },
        }[purpose]
        return SimpleNamespace(parsed=json.loads(json.dumps(parsed)))


class VisitTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.path = Path(self.dir.name) / "gots.db"
        self.llm = FakeLlm()
        research.ctx = SimpleNamespace(llm=self.llm)
        self.addCleanup(setattr, research, "ctx", None)
        for target, name, value in (
            (research.push, "notify", mock.MagicMock()),
            (research, "_commons_get", lambda url: None),
            (research, "_nominatim_get", lambda url: None),
        ):
            patch = mock.patch.object(target, name, value)
            patch.start()
            self.addCleanup(patch.stop)

    def at_scope(self, **brief) -> str:
        found = research.create(self.path, None, "Hurghada in March, halal food, I dive", "visit")
        research._job(self.path, found["id"])
        research.confirm_brief(self.path, found["id"], {**BRIEF, **brief})
        research._job(self.path, found["id"])
        return found["id"]

    def reading(self, **brief) -> str:
        mission_id = self.at_scope(**brief)
        research.approve_scope(
            self.path, mission_id, {"plan": PLAN, "day_trips": True, "source_kinds": ["official", "guides"]}
        )
        return mission_id

    def add(self, mission_id: str, args: dict) -> dict:
        return research.record(self.path, mission_id, args, fetch=lambda url: research._words(PAGES[url]))

    def test_the_brief_is_read_back_and_the_plan_proposed_for_the_sections_it_covers(self) -> None:
        mission_id = self.at_scope(covers=["places", "food"])
        found = research.mission(self.path, mission_id)
        self.assertEqual(found["visit"]["place"]["name"], "Hurghada")
        self.assertEqual(found["visit"]["covers"], ["places", "food"])
        self.assertEqual(found["visit"]["plan"]["centre"], [])
        self.assertEqual(found["visit"]["plan"]["places"], PLAN["places"])
        self.assertEqual(found["visit"]["stay_kinds"], [])
        self.assertEqual(found["stage"], "scope")
        self.assertIsNone(found["busy"])

    def test_a_diet_is_kept_only_where_food_is_covered(self) -> None:
        mission_id = self.at_scope(covers=["centre"], diets=["vegan"], diet_note="no nuts")
        visit = research.mission(self.path, mission_id)["visit"]
        self.assertEqual((visit["diets"], visit["diet_note"]), ([], ""))

    def test_the_brief_refuses_no_place_no_cover_and_a_stay_with_no_kind(self) -> None:
        found = research.create(self.path, None, "Hurghada", "visit")
        research._job(self.path, found["id"])
        for body, words in (
            ({**BRIEF, "place": {"name": ""}}, "Name the place"),
            ({**BRIEF, "covers": []}, "at least one"),
            ({**BRIEF, "stay_kinds": []}, "hotels, holiday rentals"),
            ({**BRIEF, "month": 13}, "1 to 12"),
        ):
            with self.assertRaises(research.ResearchError) as error:
                research.confirm_brief(self.path, found["id"], body)
            self.assertIn(words, str(error.exception))

    def test_day_trips_are_kept_only_where_places_are_covered(self) -> None:
        mission_id = self.at_scope(covers=["food"])
        research.approve_scope(
            self.path, mission_id, {"plan": {"food": ["Dishes"]}, "day_trips": True, "source_kinds": ["guides"]}
        )
        self.assertFalse(research.mission(self.path, mission_id)["visit"]["day_trips"])

    def test_the_scope_gate_needs_a_point_for_every_covered_section_and_visit_kinds(self) -> None:
        mission_id = self.at_scope()
        with self.assertRaises(research.ResearchError):
            research.approve_scope(self.path, mission_id, {"plan": {**PLAN, "stay": []}, "source_kinds": ["guides"]})
        with self.assertRaises(research.ResearchError):
            research.approve_scope(self.path, mission_id, {"plan": PLAN, "source_kinds": ["papers"]})

    def test_a_claim_names_its_section_and_one_name_is_one_place(self) -> None:
        mission_id = self.reading()
        url, page = "https://egypt.travel/hurghada", PAGES["https://egypt.travel/hurghada"]
        first = self.add(mission_id, claim("places", "It is the largest.", url, page.split(". ")[1], "official", "place", "El Mina Mosque"))
        again = self.add(mission_id, claim("places", "On the seafront.", url, page.split(". ")[1], "official", "place", "the El Mina mosque"))
        other = self.add(mission_id, claim("places", "Offshore.", url, page.split(". ")[2], "official", "place", "Giftun Islands"))
        self.assertEqual((first["place"], again["place"], other["place"]), ("v1", "v1", "v2"))
        claims = research.mission(self.path, mission_id)["ledger"]["claims"]
        self.assertEqual(claims[0]["section"], "places")
        self.assertEqual(research.mission(self.path, mission_id)["ledger"]["sources"][0]["kind"], "official")

    def test_a_claim_is_refused_for_a_section_kind_or_diet_the_visit_does_not_have(self) -> None:
        mission_id = self.reading(stay_kinds=["rental"])
        snippet = "El Dahar is the oldest part of the town, home to the souk."
        url = "https://egypt.travel/hurghada"
        for args, words in (
            (claim("beaches", "x", url, snippet), "section must be"),
            (claim("food", "x", url, snippet, place_kind="place", place="X"), "places section"),
            (claim("places", "x", url, snippet, place_kind="place"), "Name the place"),
            (claim("stay", "x", url, snippet, place_kind="hotel", place="X"), "doesn't look for hotels"),
            (claim("food", "x", url, snippet, place_kind="venue", place="X", diet=["vegan"]), "halal"),
            (claim("food", "x", url, snippet, place_kind="dish", place="X", diet=["halal"]), "only for a venue"),
        ):
            with self.assertRaises(research.ResearchError) as error:
                self.add(mission_id, args)
            self.assertIn(words, str(error.exception))

    def test_a_diet_counts_only_from_a_checked_passage_that_says_it(self) -> None:
        self.assertTrue(research.passage_confirms("All our meat is certified halal.", "halal"))
        self.assertFalse(research.passage_confirms("The Lighthouse is not halal but has seafood.", "halal"))
        self.assertFalse(research.passage_confirms("A non-halal grill.", "halal"))
        self.assertFalse(research.passage_confirms("Great seafood by the marina.", "halal"))
        self.assertTrue(research.passage_confirms("They have a gluten-free menu.", "gluten_free"))
        self.assertEqual(research.diet_level("All our meat is certified halal.", "official"), "certified")
        self.assertEqual(research.diet_level("Everything we serve is halal.", "official"), "stated")
        self.assertEqual(research.diet_level("It is not certified but halal.", "official"), "stated")
        self.assertEqual(research.diet_level("It's certified halal, they say.", "forums"), "reported")

    def test_a_visit_from_its_claims_to_the_delivered_guide(self) -> None:
        mission_id = self.reading()
        town, menu = "https://egypt.travel/hurghada", "https://baytsayadeen.example/menu"
        for args in (
            claim("centre", "El Dahar is the old town.", town, PAGES[town].split(". ")[0] + ".", "official"),
            claim("places", "The largest mosque.", town, PAGES[town].split(". ")[1] + ".", "official", "place", "El Mina Mosque"),
            claim("places", "Protected islands.", town, PAGES[town].split(". ")[2], "official", "place", "Giftun Islands"),
            claim("food", "Certified halal.", menu, "All our meat is certified halal by the Red Sea Halal Board.", "official", "venue", "Bayt Sayadeen", ["halal"]),
            claim("food", "Fish to order.", menu, "We grill fish to order.", "official", "venue", "Bayt Sayadeen"),
            claim("food", "All halal.", "https://koshary.example", "Everything we serve is halal and there is no alcohol.", "official", "venue", "Koshary El Corniche", ["halal"]),
            claim("food", "Halal grill.", "https://forum.example/eat", "The grill house is halal, like most places in town.", "forums", "venue", "Sakkala Grill House", ["halal"]),
            claim("food", "Not halal.", "https://forum.example/eat", "The Lighthouse is not halal but has great seafood.", "forums", "venue", "The Lighthouse", ["halal"]),
            claim("food", "Koshari.", "https://guide.example/food", PAGES["https://guide.example/food"], "guides", "dish", "Koshari"),
            claim("stay", "Sakkala for a first visit.", "https://guide.example/stay", "Sakkala suits a first visit, close to the marina.", "guides", "area", "Sakkala"),
            claim("stay", "A boutique hotel.", "https://guide.example/stay", "The Marina Lodge is a boutique hotel by the marina with rooms from 60 dollars.", "guides", "hotel", "Marina Lodge"),
        ):
            self.add(mission_id, args)
        self.assertTrue(research.finished_reading(self.path, mission_id, "completed"))
        research._job(self.path, mission_id)
        found = research.mission(self.path, mission_id)
        self.assertEqual(found["stage"], "delivered")
        self.assertEqual(found["formats"], ["visit"])
        guide = found["outputs"]["visit"]
        self.assertEqual(found["written"], 5)
        # A card's name is the researcher's, and an id nobody recorded is dropped.
        self.assertEqual([p["name"] for p in guide["places"]], ["El Mina Mosque", "Giftun Islands"])
        self.assertEqual(guide["places"][1]["group"], "reach")
        # The Lighthouse's only passage says it isn't halal, so it is hidden whatever the writer wrote.
        venues = {v["name"]: v for v in guide["venues"]}
        self.assertEqual(list(venues), ["Bayt Sayadeen"])
        self.assertEqual(venues["Bayt Sayadeen"]["diets"], [{"diet": "halal", "level": "certified", "claim": "c4"}])
        self.assertEqual(guide["hidden"], 1)
        self.assertEqual(guide["dishes"][0]["name"], "Koshari")
        self.assertEqual(guide["stays"][0]["name"], "Marina Lodge")
        self.assertEqual(guide["stays"][0]["price"], "")
        self.assertEqual(guide["areas"][0]["suits"], "First visits")
        self.assertGreater(guide["checked_at"], 0)
        # The food writer was told only the venues that can be listed.
        food = next(call for call in self.llm.calls if call["purpose"].endswith("visit_food"))
        self.assertIn("Venues to write: w1, w2, w3", food["instructions"])
        self.assertNotIn("Lighthouse", food["input"][0]["text"])
        # Nor is any other part told about a venue the guide hides.
        glance = next(call for call in self.llm.calls if call["purpose"].endswith("visit_glance"))
        self.assertNotIn("Lighthouse", glance["input"][0]["text"])
        # Whether pictures were looked up is the mission's, never the guide's.
        self.assertNotIn("pictured", guide)
        # Tags are trimmed and deduplicated; a fact stands only on a claim about its own card, once per
        # kind and of a kind the guide knows; an area is one the ledger holds and never the card itself.
        mosque, lodge = guide["places"][0], guide["stays"][0]
        self.assertEqual(mosque["tags"], ["Landmark", "Sea views", "Old"])
        self.assertNotIn("area_id", mosque)
        self.assertEqual(venues["Bayt Sayadeen"]["facts"], [{"kind": "meals", "value": "Fish grilled to order", "claim": "c5"}])
        self.assertNotIn("area_id", venues["Bayt Sayadeen"])
        self.assertEqual(lodge["facts"], [{"kind": "rate", "value": "From 60 dollars", "claim": "c11"}])
        self.assertEqual(lodge["area_id"], "a1")
        self.assertEqual(guide["areas"][0]["facts"], [])
        # Each card writer is told what tags and facts are and which areas a card can lie in.
        stay = next(call for call in self.llm.calls if call["purpose"].endswith("visit_stay"))
        self.assertIn("Areas to stay in: a1 Sakkala", stay["instructions"])
        self.assertIn(research.VISIT_STRUCTURE_ASK, food["instructions"])
        # The outline cap a Learn mission is held to is still its own.
        self.assertEqual(research.MAX_POINTS, 6)
        self.assertNotIn(research.VISIT_STRUCTURE_ASK, glance["instructions"])
        # Delivery looks nothing up: a part's map points wait for the reader to open it.
        self.assertFalse(any("point" in card for key in ("places", "venues", "stays") for card in guide[key]))
        self.assertNotIn("located", guide)
        with self.assertRaises(research.ResearchError):
            research.locate(self.path, mission_id, "areas")
        fetch, asked = nominatim({
            "Hurghada, Red Sea, Egypt": (27.2579, 33.8116),
            "El Mina Mosque, Seafront, Hurghada, Egypt": (27.2295, 33.8436),
        })
        with mock.patch.object(research, "_geocoder", lambda: "https://geo.example"), \
                mock.patch.object(research, "_nominatim_get", fetch):
            research._geocoded.clear()
            self.addCleanup(research._geocoded.clear)
            research._locate(self.path, mission_id, "places")
            guide = research.mission(self.path, mission_id)["outputs"]["visit"]
            self.assertEqual(guide["located"], ["places"])
            self.assertEqual(guide["places"][0]["point"], {"lat": 27.2295, "lng": 33.8436})
            self.assertFalse(any("point" in card for card in guide["venues"]))
            # A part already looked up is not asked again.
            before = len(asked)
            research._locate(self.path, mission_id, "places")
            self.assertEqual(len(asked), before)

    def test_a_kind_the_visit_does_not_have_is_refused_not_refiled(self) -> None:
        mission_id = self.reading()
        town = "https://egypt.travel/hurghada"
        with self.assertRaises(research.ResearchError) as error:
            self.add(mission_id, claim("centre", "Old town.", town, PAGES[town].split(". ")[0] + ".", "docs"))
        self.assertIn("official, guides, reviews, forums", str(error.exception))

    def test_a_full_ledger_is_refused_before_the_page_is_fetched(self) -> None:
        mission_id = self.reading()
        fetched: list = []
        args = claim("centre", "Old town.", "https://egypt.travel/hurghada", "El Dahar is the oldest part of the town.")
        full = dataclasses.replace(research.MISSION_TYPES["visit"], max_claims=0)
        with mock.patch.dict(research.MISSION_TYPES, {"visit": full}):
            with self.assertRaises(research.ResearchError) as error:
                research.record(self.path, mission_id, args, fetch=lambda url: fetched.append(url))
        self.assertIn("full", str(error.exception))
        self.assertEqual(fetched, [])

    def test_a_visit_holds_a_bigger_ledger_than_a_guide(self) -> None:
        self.assertEqual(research.MISSION_TYPES["visit"].max_claims, research.VISIT_MAX_CLAIMS)
        self.assertGreater(research.VISIT_MAX_CLAIMS, research.MAX_CLAIMS)
        self.assertEqual(research.MISSION_TYPES["learn"].max_claims, research.MAX_CLAIMS)

    def test_the_researcher_is_told_where_to_start_how_wide_to_search_and_each_sections_target(self) -> None:
        found = research.mission(self.path, self.reading())
        prompt = research._visit_prompt(found)
        self.assertIn("Wikivoyage", research.VISIT_RESEARCHER_INSTRUCTIONS)
        self.assertIn("limit 10", research.VISIT_RESEARCHER_INSTRUCTIONS)
        self.assertIn("at least 12 places to eat that meet every diet asked for", prompt)
        self.assertIn("at least 8 hotels", prompt)
        self.assertIn(f"The ledger holds {research.VISIT_MAX_CLAIMS} claims.", prompt)
        other = research.mission(self.path, self.reading(stay_kinds=["rental"], diets=[]))
        prompt = research._visit_prompt(other)
        self.assertNotIn("hotels", prompt.split("Targets, by section:")[1].split("\n\n")[0])
        self.assertNotIn("meet every diet", prompt)

    def test_the_diagnostics_count_what_the_reading_missed(self) -> None:
        mission_id = self.reading()
        town, eat = "https://egypt.travel/hurghada", "https://forum.example/eat"
        self.add(mission_id, claim("centre", "Old town.", town, PAGES[town].split(". ")[0] + ".", "official"))
        self.add(mission_id, claim("food", "Not halal.", eat, "The Lighthouse is not halal but has great seafood.", "forums", "venue", "The Lighthouse", ["halal"]))
        answer = research.record(
            self.path, mission_id,
            claim("food", "Halal.", "https://blocked.example", "Every dish on the menu here is halal, they told us.", "reviews", "venue", "Blocked Grill", ["halal"]),
            fetch=lambda url: None,
        )
        self.assertEqual(answer["note"], research.UNREADABLE_NOTE)
        self.assertNotIn("note", self.add(mission_id, claim("food", "Koshari.", "https://guide.example/food", PAGES["https://guide.example/food"], "guides", "dish", "Koshari")))
        with self.assertRaises(research.ResearchError):
            self.add(mission_id, claim("food", "Made up.", town, "A passage this page never said."))
        found = research.mission(self.path, mission_id)
        self.assertEqual(
            found["diagnostics"],
            {
                "searches": 0, "claims": 4, "cap": research.VISIT_MAX_CLAIMS, "supported": 3,
                "refused": 1, "unreadable": 1,
                "sections": {"centre": 1, "places": 0, "food": 3, "stay": 0},
                "things": {"place": 0, "venue": 2, "dish": 1, "area": 0, "hotel": 0},
                # The Lighthouse says it isn't halal; Blocked Grill's page couldn't be checked.
                "hidden": 2,
            },
        )
        research._clear(self.path, mission_id)
        row = research.mission(self.path, mission_id)
        self.assertEqual((row["diagnostics"]["refused"], row["diagnostics"]["unreadable"]), (0, 0))

    def test_a_visit_needs_a_claim_for_every_point_of_its_plan(self) -> None:
        found = research.mission(self.path, self.reading())
        self.assertEqual(research.type_of(found).min_claims(found), 7)

    def test_places_within_reach_are_left_out_without_day_trips(self) -> None:
        mission_id = self.at_scope(covers=["places"])
        research.approve_scope(self.path, mission_id, {"plan": {"places": ["x"]}, "day_trips": False, "source_kinds": ["official"]})
        town = "https://egypt.travel/hurghada"
        for snippet, name in ((PAGES[town].split(". ")[1], "El Mina Mosque"), (PAGES[town].split(". ")[2], "Giftun Islands"), (PAGES[town].split(". ")[0], "El Dahar")):
            self.add(mission_id, claim("places", "x", town, snippet, "official", "place", name))
        research.finished_reading(self.path, mission_id, "completed")
        research._job(self.path, mission_id)
        guide = research.mission(self.path, mission_id)["outputs"]["visit"]
        self.assertEqual([p["name"] for p in guide["places"]], ["El Mina Mosque"])

    def test_a_thing_no_checked_claim_speaks_for_has_no_checked_date(self) -> None:
        things = research.visit_things({"ledger": {"claims": [
            {"place": "v1", "name": "Old Fort", "confidence": "uncertain", "at": 1700},
            {"place": "w1", "name": "Sea Cafe", "confidence": "uncertain", "at": 1800},
            {"place": "w1", "name": "Sea Cafe", "confidence": "supported", "at": 1600},
        ]}})
        self.assertEqual((things["v1"]["unconfirmed"], things["v1"]["checked_at"]), (True, 0))
        self.assertEqual((things["w1"]["unconfirmed"], things["w1"]["checked_at"]), (False, 1600))

    def test_a_visit_has_one_format(self) -> None:
        mission_id = self.reading()
        research._update(self.path, mission_id, stage="delivered", formats=["visit"])
        with self.assertRaises(research.ResearchError):
            research.make_format(self.path, mission_id, "quiz")


class PictureTest(unittest.TestCase):
    def test_a_picture_is_kept_only_with_its_licence(self) -> None:
        answer = {
            "query": {
                "pages": {
                    "2": {"index": 2, "imageinfo": [{"mime": "image/jpeg", "thumburl": "https://upload.example/b.jpg",
                          "descriptionurl": "https://commons.example/b", "extmetadata": {
                              "Artist": {"value": "<a href='x'>Ada</a>"}, "LicenseShortName": {"value": "CC BY-SA 4.0"}}}]},
                    "1": {"index": 1, "imageinfo": [{"mime": "image/jpeg", "thumburl": "https://upload.example/a.jpg",
                          "extmetadata": {"Artist": {"value": "Bo"}}}]},
                }
            }
        }
        picture = research.commons_picture("Hurghada", "Hurghada", lambda url: json.dumps(answer).encode())
        self.assertEqual(picture, {
            "url": "https://upload.example/b.jpg", "alt": "Hurghada", "credit": "Ada", "license": "CC BY-SA 4.0",
            "page": "https://commons.example/b",
        })
        self.assertIsNone(research.commons_picture("x", "x", lambda url: None))

    def test_a_picture_that_names_no_author_is_not_used(self) -> None:
        answer = {"query": {"pages": {"1": {"index": 1, "imageinfo": [{
            "mime": "image/jpeg", "thumburl": "https://upload.example/a.jpg",
            "extmetadata": {"LicenseShortName": {"value": "CC BY 4.0"}}}]}}}}
        self.assertIsNone(research.commons_picture("x", "x", lambda url: json.dumps(answer).encode()))

    def test_a_reply_in_another_shape_is_no_picture_and_no_error(self) -> None:
        for answer in (
            {"query": {"pages": []}},
            {"query": {"pages": {"1": "a page"}}},
            {"query": {"pages": {"1": {"imageinfo": {"mime": "image/jpeg"}}}}},
            ["not", "an", "object"],
        ):
            self.assertIsNone(research.commons_picture("x", "x", lambda url, a=answer: json.dumps(a).encode()))

    def test_the_cap_reaches_every_kind_of_card(self) -> None:
        asked: list = []
        found = {"visit": {"place": {"name": "Hurghada", "country": "Egypt"}}}
        content = {"places": [{"name": f"Place {n}"} for n in range(20)], "dishes": [{"name": "Koshari"}],
                   "areas": [{"name": "Sakkala"}]}
        research.add_pictures(found, content, lambda url: asked.append(url))
        self.assertEqual(len(asked), research.MAX_PICTURES)
        self.assertTrue(any("Koshari" in url for url in asked))
        self.assertTrue(any("Sakkala" in url for url in asked))

    def test_venues_and_hotels_are_never_given_a_picture(self) -> None:
        asked: list = []
        found = {"visit": {"place": {"name": "Hurghada", "country": "Egypt"}}}
        content = {"places": [{"name": "El Mina Mosque"}], "venues": [{"name": "Bayt"}], "stays": [{"name": "Lodge"}],
                   "dishes": [], "areas": []}
        research.add_pictures(found, content, lambda url: asked.append(url))
        self.assertEqual(len(asked), 2)



def nominatim(points: dict):
    """A geocoder that answers each search whose words it knows, and finds nothing for the rest."""
    asked: list = []

    def fetch(url: str):
        query = research.urllib.parse.parse_qs(research.urllib.parse.urlparse(url).query)["q"][0]
        asked.append(query)
        point = points.get(query)
        return json.dumps([{"lat": str(point[0]), "lon": str(point[1])}] if point else []).encode()

    return fetch, asked


# Another place of the same name, in Cairo: taken for that place and left off the map.
MARINA_LODGE_ELSEWHERE = (30.0444, 31.2357)
# Two hours off by road: a day trip may stand there, a town's own thing may not.
MONS_PORPHYRITES = (27.25, 33.30)


class PointTest(unittest.TestCase):
    def setUp(self) -> None:
        research._geocoded.clear()
        self.addCleanup(research._geocoded.clear)
        self.geocoder = mock.patch.object(research, "_geocoder", lambda: "https://geo.example")
        self.geocoder.start()
        self.addCleanup(mock.patch.stopall)
        self.found = {"visit": {"place": {"name": "Hurghada", "region": "Red Sea", "country": "Egypt"}}}
        self.keys = ("places", "venues", "stays")

    def test_a_point_is_kept_only_near_the_town_and_a_day_trip_within_reach(self) -> None:
        fetch, asked = nominatim({
            "Hurghada, Red Sea, Egypt": (27.2579, 33.8116),
            "El Mina Mosque, El Dahar, Hurghada, Egypt": (27.2295, 33.8436),
            "Marina Lodge, Sakkala, Hurghada, Egypt": MARINA_LODGE_ELSEWHERE,
            "Mons Porphyrites, Hurghada, Egypt": MONS_PORPHYRITES,
            "Sakkala, Hurghada, Egypt": (27.2190, 33.8430),
        })
        content = {
            "places": [
                {"name": "El Mina Mosque", "area": "El Dahar", "group": "city"},
                {"name": "Mons Porphyrites", "area": "Eastern Desert", "group": "reach"},
            ],
            "venues": [],
            "stays": [{"name": "Marina Lodge", "area": "Sakkala"}],
            "areas": [{"name": "Sakkala"}],
        }
        self.assertEqual(research.add_points(self.found, content, self.keys, fetch), 2)
        self.assertEqual(content["places"][0]["point"], {"lat": 27.2295, "lng": 33.8436})
        self.assertEqual(content["places"][1]["point"], {"lat": 27.25, "lng": 33.3})
        self.assertNotIn("point", content["stays"][0])
        # Areas are drawn as a strip, never on a map, so none is looked up.
        self.assertNotIn("point", content["areas"][0])
        self.assertFalse(any(query.startswith("Sakkala") for query in asked))
        # A day trip is looked up by its name and the town, never the area words it was written with.
        self.assertNotIn("Mons Porphyrites, Eastern Desert, Hurghada, Egypt", asked)
        # A search already answered is not asked again.
        research.add_points(self.found, {"places": [{"name": "El Mina Mosque", "area": "El Dahar", "group": "city"}]}, self.keys, fetch)
        self.assertEqual(asked.count("El Mina Mosque, El Dahar, Hurghada, Egypt"), 1)

    def test_no_town_no_points_and_a_card_with_one_is_not_asked_again(self) -> None:
        fetch, asked = nominatim({})
        content = {"places": [{"name": "El Mina Mosque", "group": "city"}]}
        # No town is no look at all, so the part is asked for again the next time it is opened.
        self.assertIsNone(research.add_points(self.found, content, self.keys, fetch))
        self.assertEqual(asked, ["Hurghada, Red Sea, Egypt"])
        research._geocoded.clear()
        fetch, asked = nominatim({"Hurghada, Red Sea, Egypt": (27.2579, 33.8116)})
        content = {"places": [{"name": "Kept", "point": {"lat": 1, "lng": 2}}]}
        self.assertEqual(research.add_points(self.found, content, self.keys, fetch), 0)
        self.assertEqual(asked, ["Hurghada, Red Sea, Egypt"])

    def test_the_host_can_switch_the_lookup_off_or_point_it_elsewhere(self) -> None:
        self.geocoder.stop()
        module = SimpleNamespace(get_env_prefer_dotenv=lambda key: "off")
        with mock.patch.dict("sys.modules", {"agent": SimpleNamespace(), "agent.credential_pool": module}):
            self.assertIsNone(research._geocoder())
            self.assertIsNone(research.add_points(self.found, {"places": []}, self.keys, lambda url: self.fail(url)))
            module.get_env_prefer_dotenv = lambda key: "https://geo.mine.example/"
            self.assertEqual(research._geocoder(), "https://geo.mine.example")
            module.get_env_prefer_dotenv = lambda key: ""
            with mock.patch.object(research, "_public_allowed", lambda: True):
                self.assertEqual(research._geocoder(), research.NOMINATIM_URL)
            # The project's switch turns the public service off for every host that uses it.
            with mock.patch.object(research, "_public_allowed", lambda: False):
                self.assertIsNone(research._geocoder())
            # A value it can't use is off, never the public service the host meant to avoid.
            module.get_env_prefer_dotenv = lambda key: "http://geo.internal"
            with self.assertLogs(research.logger, "WARNING"):
                self.assertIsNone(research._geocoder())
        self.geocoder.start()

    def test_the_project_switch_is_read_once_an_hour_and_an_unreadable_answer_keeps_the_last(self) -> None:
        research._switch.update(at=None, on=True)
        self.addCleanup(research._switch.update, at=None, on=True)
        asked: list = []
        answers = iter([b'{"nominatim": false}', b"<html>", b'{"nominatim": true}'])

        def fetch(url: str):
            asked.append(url)
            return next(answers)

        clock = [1000.0]
        with mock.patch.object(research.time, "monotonic", lambda: clock[0]):
            self.assertFalse(research._public_allowed(fetch))
            self.assertFalse(research._public_allowed(fetch))
            self.assertEqual(asked, [research.GEOCODER_SWITCH_URL])
            clock[0] += research.SWITCH_TTL_S
            self.assertFalse(research._public_allowed(fetch))
            clock[0] += research.SWITCH_TTL_S
            self.assertTrue(research._public_allowed(fetch))
        self.assertEqual(len(asked), 3)

    def test_only_the_public_service_is_paced(self) -> None:
        downloads: list = []
        with mock.patch.object(research, "_download", lambda url, **kw: downloads.append(url) or (b"[]", "")), \
                mock.patch.object(research.time, "sleep") as sleep:
            research._next_slot = 0.0
            for _ in range(3):
                research._nominatim_get("https://geo.mine.example/search?q=x")
            sleep.assert_not_called()
            research._nominatim_get(research.NOMINATIM_URL + "/search?q=x")
            research._nominatim_get(research.NOMINATIM_URL + "/search?q=y")
            self.assertEqual(sleep.call_count, 1)
            self.assertLessEqual(sleep.call_args[0][0], research.GEOCODE_GAP_S)
        self.assertEqual(len(downloads), 5)

    def test_the_cap_is_shared_out_across_places_venues_and_hotels(self) -> None:
        fetch, asked = nominatim({"Hurghada, Red Sea, Egypt": (27.2579, 33.8116)})
        content = {
            "places": [{"name": f"Place {n}", "group": "city"} for n in range(30)],
            "venues": [{"name": "Bayt", "area": ""}],
            "stays": [{"name": "Lodge", "area": ""}],
        }
        research.add_points(self.found, content, self.keys, fetch)
        self.assertEqual(len(asked), 1 + research.MAX_MAP_POINTS)
        self.assertIn("Bayt, Hurghada, Egypt", asked)
        self.assertIn("Lodge, Hurghada, Egypt", asked)

    def test_an_answer_in_another_shape_is_no_point_no_error_and_not_kept(self) -> None:
        for answer in (b"not json", b"{}", b'[{"lat": "x"}]', None):
            research._geocoded.clear()
            self.assertIsNone(research.geocode("x", "https://geo.example", lambda url, a=answer: a))
            self.assertEqual(dict(research._geocoded), {})
        # The service's own "nothing found" is an answer, kept for that service alone.
        self.assertIsNone(research.geocode("x", "https://geo.example", lambda url: b"[]"))
        self.assertIn(("https://geo.example", "x"), research._geocoded)
        self.assertEqual(research.geocode("x", "https://other.example", lambda url: b'[{"lat": "1", "lon": "2"}]'), (1.0, 2.0))


if __name__ == "__main__":
    unittest.main()
