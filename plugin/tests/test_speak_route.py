"""The app's read-aloud: one block of a reply, spoken by the host's own voice.

The app hands over a block's words and is answered the sound Hermes's own text-to-speech made of
them — the file the provider wrote, in the type that file's suffix names, so a browser plays what it
is given rather than a container this host chose. Nothing here knows a chat or a session: a block is
the app's, and the words are all this route needs.

Every refusal is the API server's JSON error shape with a stable word beside the sentence, so the
app can say why a press produced no sound without reading the words: `nothing_to_say` (422) for a
body that is no words, `too_much` (413) for words past what one press speaks, `bad_text` (400) for
bytes that aren't text, and `no_voice` (503) where the host has nothing to speak with.

Hermes's voice is not on a test host, so these cases stand the same stub in its place that a charm's
spoken answer does (`test_talk_route`), and the rest of the host is the suite's fake: no server is
reached and nothing is spoken by a real provider.
"""

from __future__ import annotations

import asyncio
import unittest
from contextlib import ExitStack
from pathlib import Path

import plugin
from plugin import talk

from ._helpers import FakeWeb, RouteAdapter, route, temp_hermes_home, wire
from .test_dictation import hermes
from .test_talk_route import SPOKEN_RATE, Voice, saying, unvoiced, wav_of

SAID = "The parser reads a fence as one block."


class SpeakRoute(unittest.TestCase):
    """One block's words on their way to the host's voice, and the sound on their way back."""

    def setUp(self) -> None:
        temp_hermes_home(self)
        self.app = wire(self, RouteAdapter())
        self.stack = ExitStack()
        self.addCleanup(self.stack.close)
        self.tt, hearing = hermes()
        self.stack.enter_context(hearing)
        self.voice = Voice()
        self.stack.enter_context(saying(self.voice))

    def speak(self, body: bytes = SAID.encode("utf-8")):
        """One press as the app sends it: the block's words as the body, and no JSON around them."""
        request = FakeWeb.Request()
        request.match_info, request.headers, request.query = {}, {}, {}
        request.path = plugin.PREFIX + "/speak"
        request.body = body
        return asyncio.run(route(self.app, plugin.PREFIX + "/speak", "POST")(request))

    def refusal(self, answer):
        """A refusal's status, word and sentence — a refusal is JSON, never a body of audio."""
        self.assertIsInstance(answer, dict, f"the route answered a body where a refusal was due: {answer!r}")
        payload = answer["payload"]
        word = (payload.get("error") or {}).get("code") if isinstance(payload.get("error"), dict) else None
        sentence = (payload.get("error") or {}).get("message") if isinstance(payload.get("error"), dict) else payload.get("error")
        return answer["status"], word, sentence

    def test_the_words_are_spoken_by_the_hosts_own_voice(self) -> None:
        answer = self.speak()
        self.assertEqual(answer.status, 200)
        self.assertEqual(
            answer.headers["Content-Type"],
            "audio/wav",
            "the type the file the provider wrote has, not one this route chose",
        )
        self.assertEqual(
            answer.body,
            wav_of(self.voice.spoken, rate=SPOKEN_RATE, channels=2),
            "the sound is the file the provider wrote, as it wrote it",
        )
        self.assertEqual(self.voice.asked[0]["text"], SAID, "the block's words are what the host speaks")
        self.assertFalse(
            Path(self.voice.asked[0]["output_path"]).with_suffix(".wav").exists(),
            "the file a press was spoken into is the press's to delete",
        )

    def test_a_body_with_no_words_is_refused(self) -> None:
        for body in (b"", b"   \n\t "):
            with self.subTest(body=body):
                refused, word, sentence = self.refusal(self.speak(body))
                self.assertEqual((refused, word), (422, "nothing_to_say"))
                self.assertIn("words", sentence, "the sentence says what was missing")
                self.assertEqual(self.voice.asked, [], "a host is not asked to speak nothing")

    def test_words_past_what_one_press_speaks_are_refused(self) -> None:
        refused, word, _ = self.refusal(self.speak(b"a" * (talk.SPEAK_MAX_CHARS + 1)))
        self.assertEqual((refused, word), (413, "too_much"))
        self.assertEqual(self.voice.asked, [], "nothing is synthesised to be thrown away")

    def test_a_body_that_isnt_text_is_refused(self) -> None:
        refused, word, _ = self.refusal(self.speak(b"\xff\xfe\x00bad"))
        self.assertEqual((refused, word), (400, "bad_text"))
        self.assertEqual(self.voice.asked, [])

    def test_a_host_with_no_voice_says_so(self) -> None:
        from .test_talk_route import unvoiced

        with unvoiced():
            refused, word, sentence = self.refusal(self.speak())
        self.assertEqual((refused, word), (503, "no_voice"))
        self.assertIn("voice", sentence, "the sentence says what the host is missing")


if __name__ == "__main__":
    unittest.main()
