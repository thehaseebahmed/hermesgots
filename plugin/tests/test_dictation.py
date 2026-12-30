"""Tests for dictation (``plugin/dictation.py``).

Hermes's transcription module is scripted at the name current Hermes ships it under and asserts only
this module's own rules: when the host counts as ready, what reaches faster-whisper, and how its
answers come back.
"""

from __future__ import annotations

import io
import os
import tempfile
import types
import unittest
import wave
from contextlib import contextmanager
from pathlib import Path
from unittest import mock

from plugin import dictation, dictation_cleanup, hermes_media, hermes_modules, speech
from plugin.tests._helpers import BOT, bot_scope, with_model


class FakeMedia:
    """A host's ``PluginMedia``: records the calls and fires the registered Hearing hook."""

    def __init__(
        self,
        provider="local",
        enabled=True,
        language="en",
        text=" Hello there. ",
        texts=None,
    ) -> None:
        self.provider = provider
        self.enabled = enabled
        self.language = language
        self.text = text
        self.texts = list(texts or [])
        self.calls = []
        self.settings_error = None
        self.transcribe_error = None
        self.local_error = None
        self.ctx = None

    def settings(self):
        if self.settings_error is not None:
            raise self.settings_error
        return types.SimpleNamespace(
            transcription_enabled=self.enabled,
            transcription_provider=self.provider,
            language=self.language,
        )

    def hook(self, path, model):
        if self.ctx is None:
            return {}
        for callback in self.ctx.hooks.get("pre_transcription", []):
            answer = callback(
                file_path=str(path),
                provider=self.provider,
                model=model,
                language=None,
                prompt=None,
                source="plugin",
            )
            if isinstance(answer, dict):
                return answer
        return {}

    def transcribe(self, path, *, model=None):
        options = self.hook(path, model)
        self.calls.append(("transcribe", str(path), model, options))
        if self.transcribe_error is not None:
            raise self.transcribe_error
        text = self.texts.pop(0) if self.texts else self.text
        return types.SimpleNamespace(text=text, provider=self.provider)

    def transcribe_local(self, path, *, model=None):
        self.calls.append(("transcribe_local", str(path), model, {}))
        if self.local_error is not None:
            raise self.local_error
        text = self.texts.pop(0) if self.texts else self.text
        return types.SimpleNamespace(text=text, provider="local")


class FakeCtx:
    def __init__(self, media):
        self.media = media
        self.hooks = {}

    def register_hook(self, name, callback):
        self.hooks.setdefault(name, []).append(callback)


@contextmanager
def media_host(media=None, **options):
    """Registers ``media`` (a FakeMedia by default) as the host's context, restoring the old one."""
    media = media if isinstance(media, FakeMedia) else FakeMedia(**options)
    ctx = FakeCtx(media)
    media.ctx = ctx
    saved = hermes_media._ctx, hermes_media._owner
    # As this host's first profile: a context an earlier case left is another profile's otherwise,
    # which keeps its own media (ADR 0341).
    hermes_media._ctx, hermes_media._owner = None, None
    hermes_media.register(ctx)
    try:
        yield media
    finally:
        hermes_media._ctx, hermes_media._owner = saved


def hermes(**overrides):
    tt = types.ModuleType("speech.transcription.transcriber")
    tt._HAS_FASTER_WHISPER = True
    tt.calls = []
    tt.audio = []

    def transcribe(path, model, prompt=None):
        with open(path, "rb") as file:
            tt.calls.append({"path": path, "model": model, "prompt": prompt, "data": file.read()})
        return {"success": True, "transcript": " Hello there. ", "provider": "local"}

    def transcribe_audio(path, source=None):
        with open(path, "rb") as file:
            tt.audio.append({"path": path, "source": source, "data": file.read()})
        return {"success": True, "transcript": " Uploaded take. ", "provider": "groq"}

    tt._transcribe_local = transcribe
    tt.transcribe_audio = transcribe_audio
    tt._get_provider = lambda cfg: "local"
    tt._detect_local_backend = lambda: "local"
    tt._load_stt_config = lambda: {"local": {"model": "small"}}
    tt.is_stt_enabled = lambda cfg: cfg.get("enabled", True)
    tt._resolve_stt_language = lambda provider, cfg: "en"
    tt._get_or_load_local_model = mock.Mock()
    for key, value in overrides.items():
        setattr(tt, key, value)
    tools = types.ModuleType("tools")
    tools.transcription_tools = tt
    modules = {
        "speech": types.ModuleType("speech"),
        "speech.transcription": types.ModuleType("speech.transcription"),
        "speech.transcription.transcriber": tt,
        "tools": tools,
        "tools.transcription_tools": tt,
    }
    return tt, mock.patch.dict("sys.modules", modules)


class InfoTest(unittest.TestCase):
    def test_ready_with_a_local_provider_and_stt_on(self) -> None:
        _, patch = hermes()
        with patch:
            self.assertEqual(
                dictation.info(),
                {
                    "ready": True,
                    "model": "small",
                    "language": "en",
                    "provider": {"name": "local", "backend": "local", "cloud": False},
                    "wait_ms": 38_000,
                },
            )

    def test_a_cloud_provider_is_ready_and_says_the_take_leaves_the_host(self) -> None:
        _, patch = hermes(_get_provider=lambda cfg: "groq")
        with patch:
            state = dictation.info()
        self.assertTrue(state["ready"])
        self.assertEqual(state["provider"]["name"], "groq")
        self.assertTrue(state["provider"]["cloud"])

    def test_a_host_with_nobody_to_hear_it_says_what_to_fix(self) -> None:
        _, patch = hermes(_get_provider=lambda cfg: "none")
        with patch:
            state = dictation.info()
        self.assertFalse(state["ready"])
        self.assertEqual(state["reason"], dictation.NO_PROVIDER)
        self.assertIn("faster-whisper", state["reason"])
        self.assertEqual(state["provider"]["name"], "none")

    def test_a_host_whose_hermes_has_no_provider_resolver_falls_back_to_faster_whisper(self) -> None:
        tt, patch = hermes()
        del tt._get_provider
        with patch:
            self.assertTrue(dictation.info()["ready"])
        tt2, patch2 = hermes(_HAS_FASTER_WHISPER=False)
        del tt2._get_provider
        with patch2, mock.patch("importlib.util.find_spec", return_value=None):
            self.assertFalse(dictation.info()["ready"])

    def test_off_when_stt_is_turned_off(self) -> None:
        _, patch = hermes(_load_stt_config=lambda: {"enabled": False})
        with patch:
            self.assertFalse(dictation.info()["ready"])

    def test_off_on_a_hermes_without_the_dispatcher(self) -> None:
        tt, patch = hermes()
        del tt.transcribe_audio
        with patch:
            self.assertFalse(dictation.info()["ready"])

    def test_off_on_a_local_host_without_the_local_path(self) -> None:
        tt, patch = hermes()
        del tt._transcribe_local
        with patch:
            state = dictation.info()
        self.assertFalse(state["ready"])
        self.assertIn("local speech-to-text", state["reason"])


class HeardByTest(unittest.TestCase):
    def test_a_local_host_names_its_backend(self) -> None:
        tt, patch = hermes()
        with patch:
            self.assertEqual(
                dictation.heard_by(tt, {}),
                {"name": "local", "backend": "local", "cloud": False},
            )

    def test_a_whisper_cli_host_is_local_command_and_still_cloudless(self) -> None:
        tt, patch = hermes(_get_provider=lambda cfg: "local_command", _detect_local_backend=lambda: "local_command")
        with patch:
            self.assertEqual(
                dictation.heard_by(tt, {}),
                {"name": "local_command", "backend": "local_command", "cloud": False},
            )

    def test_a_cloud_host_has_no_local_backend_and_says_so(self) -> None:
        tt, patch = hermes(_get_provider=lambda cfg: "openai")
        with patch:
            self.assertEqual(
                dictation.heard_by(tt, {}),
                {"name": "openai", "backend": None, "cloud": True},
            )

    def test_no_provider_is_neither_local_nor_cloud(self) -> None:
        tt, patch = hermes(_get_provider=lambda cfg: "none")
        with patch:
            self.assertEqual(
                dictation.heard_by(tt, {}),
                {"name": "none", "backend": None, "cloud": False},
            )

    def test_a_raising_resolver_falls_back_to_the_package_check(self) -> None:
        def boom(cfg):
            raise RuntimeError("no config")

        tt, patch = hermes(_get_provider=boom)
        with patch:
            self.assertEqual(dictation.heard_by(tt, {})["name"], "local")


class HearingPromptTest(unittest.TestCase):
    def test_the_parts_go_in_the_order_whisper_reads_them(self) -> None:
        built = (
            dictation.DictationHearingPrompt()
            .WithInitialPrompt("Ada")
            .WithHint("Gots")
            .WithVocabulary(["DeepSeek", "Hermes"])
            .WithContext("We should ship it")
            .Build()
        )
        self.assertEqual(built, "Ada Gots DeepSeek Hermes We should ship it")

    def test_a_part_that_is_not_there_is_left_out(self) -> None:
        self.assertEqual(dictation.DictationHearingPrompt().Build(), "")
        self.assertEqual(
            dictation.DictationHearingPrompt().WithVocabulary(["", "Gots"]).Build(), "Gots"
        )


class TakeCase(unittest.TestCase):
    """One take's own fixture: the registry cleared around each case, and the Piece it is fed."""

    def setUp(self) -> None:
        self.forget()

    def tearDown(self) -> None:
        self.forget()

    def forget(self) -> None:
        """Ends every take this process holds, so a case never hears the one before it."""
        for profile, take in list(dictation._takes):
            dictation.cancel(profile, take)
        dictation._cancelled.clear()

    def upload(self, take="take-1", index=0, data=b"one", profile="p", ms=2500, **options):
        return dictation.upload(
            profile,
            take,
            index,
            data,
            "audio/webm;codecs=opus",
            ms=ms,
            **options,
        )

    def held(self, profile="p", take="take-1"):
        return dictation._takes[(profile, take)]

    def heard(self, profile="p", take="take-1"):
        self.wait(
            lambda: all(
                piece["text"] is not None
                for piece in dictation._takes[(profile, take)].pieces.values()
            )
        )

    def wait(self, ready):
        deadline = dictation.time.monotonic() + 5
        while dictation.time.monotonic() < deadline:
            if ready():
                return
            dictation.time.sleep(0.01)
        raise AssertionError("the take's worker never finished")


class TakeTest(TakeCase):
    """A take is held on the host under the app's id, and heard as its Pieces land (ADR 0074)."""

    def test_a_piece_is_answered_with_its_take_and_index_and_no_words(self) -> None:
        _, patch = hermes()
        with patch:
            answer = self.upload(index=3)
            self.heard()
        self.assertEqual(answer, {"take": "take-1", "index": 3})
        self.assertNotIn("text", answer, "an Upload never carries words")

    def test_the_audio_of_a_piece_heard_here_is_dropped_once_its_words_exist(self) -> None:
        tt, patch = hermes()
        with patch:
            self.upload()
            self.wait(lambda: self.held().pieces[0]["text"] is not None)
        self.assertEqual(self.held().pieces[0]["text"], "Hello there.")
        self.assertIsNone(self.held().pieces[0]["data"], "a local take holds no audio")
        self.assertEqual(len(tt.calls), 1)

    def test_pieces_are_heard_in_the_order_they_arrived(self) -> None:
        heard = {b"a": "second", b"b": "first"}

        def local(path, model, prompt=None):
            with open(path, "rb") as clip:
                return {"success": True, "transcript": heard[clip.read()]}
        _, patch = hermes(_transcribe_local=local)
        with patch:
            self.upload(index=1, data=b"a")
            self.upload(index=0, data=b"b")
            words = dictation.confirm("p", "take-1", 2, level="none")
        self.assertEqual(words["heard"], "second first")

    def test_a_slow_piece_does_not_delay_the_next_upload(self) -> None:
        releasing = types.SimpleNamespace(set=False)
        started = dictation.time.monotonic()

        def local(path, model, prompt=None):
            while not releasing.set and dictation.time.monotonic() - started < 5:
                dictation.time.sleep(0.01)
            return {"success": True, "transcript": "word"}

        _, patch = hermes(_transcribe_local=local)
        with patch:
            self.upload(index=0)
            answered = dictation.time.monotonic()
            self.upload(index=1)
            self.assertLess(
                dictation.time.monotonic() - answered,
                1.0,
                "the answer to a Piece waits for no decode",
            )
            releasing.set = True
            dictation.confirm("p", "take-1", 2, level="none")

    def test_a_take_is_keyed_by_profile_and_id(self) -> None:
        _, patch = hermes()
        with patch:
            self.upload(profile="one", take="a", index=0, data=b"one")
            self.upload(profile="two", take="a", index=0, data=b"two")
            for profile in ("one", "two"):
                self.heard(profile, "a")
            self.assertEqual(self.held("one", "a").order, [0])
            self.assertEqual(self.held("two", "a").order, [0])
            self.assertIsNot(self.held("one", "a"), self.held("two", "a"), "one id, two bots, two takes")

    def test_a_take_left_alone_expires_after_its_window(self) -> None:
        _, patch = hermes()
        with patch:
            self.upload()
            self.heard()
            later = dictation.time.monotonic() + dictation.TAKE_SECONDS + 1
            with mock.patch.object(dictation.time, "monotonic", return_value=later):
                self.upload(take="take-2")
            self.heard(take="take-2")
        self.assertNotIn(("p", "take-1"), dictation._takes, "an expired take holds nothing")

    def test_a_cancelled_take_holds_nothing_and_a_late_piece_starts_none(self) -> None:
        _, patch = hermes()
        with patch:
            self.upload(index=0, data=b"one")
            self.assertTrue(dictation.cancel("p", "take-1"))
            self.assertNotIn(("p", "take-1"), dictation._takes)
            self.assertFalse(dictation.cancel("p", "take-1"), "cancelling twice is not an error")
            with self.assertRaisesRegex(dictation.DictationError, "cancelled"):
                self.upload(index=1, data=b"two")
        self.assertNotIn(("p", "take-1"), dictation._takes, "a late Piece cannot resurrect a take")

    def test_a_second_take_on_one_bot_is_refused_while_the_first_is_live(self) -> None:
        _, patch = hermes()
        with patch:
            self.upload(index=0, data=b"one")
            with self.assertRaises(dictation.DictationError) as caught:
                dictation.upload("p", "take-2", 0, b"two", None)
        self.assertEqual(caught.exception.status, 409, "the bot is already hearing a take")
        self.assertEqual(sorted(dictation._takes), [("p", "take-1")], "and the live take is untouched")

    def test_cancelling_the_take_lets_the_bot_hear_another(self) -> None:
        _, patch = hermes()
        with patch:
            self.upload(index=0, data=b"one")
            dictation.cancel("p", "take-1")
            self.upload(index=0, data=b"two", take="take-2")
        self.assertEqual(self.held(take="take-2").order, [0], "the next take opens once the first is gone")

    def test_a_cloud_take_holds_its_audio_and_sends_nothing_yet(self) -> None:
        tt, patch = hermes(_get_provider=lambda cfg: "groq")
        with patch:
            self.upload(index=0, data=b"one")
            self.upload(index=1, data=b"two")
            self.assertEqual(self.held().pieces[0]["data"], b"one")
            self.assertEqual(tt.audio, [], "a cloud take sends nothing before its Confirm")
            self.assertEqual(tt.calls, [], "and never reaches the local model")

    def test_a_cloud_take_past_the_cap_is_refused_at_its_confirm(self) -> None:
        _, patch = hermes(_get_provider=lambda cfg: "groq")
        big = b"x" * (dictation.MAX_BYTES - 1)
        with patch:
            self.upload(index=0, data=big)
            self.upload(index=1, data=b"xx")
            with self.assertRaises(dictation.DictationError) as caught:
                dictation.confirm("p", "take-1", 2, level="none")
        self.assertEqual(caught.exception.status, 413, "the take is refused where it is uploaded whole")
        self.assertEqual(dictation._takes, {}, "and holds nothing after the refusal")

    def test_a_piece_the_host_could_not_hear_fails_the_confirm(self) -> None:
        broken = lambda path, model, prompt=None: {"success": False, "error": "CUDA out of memory"}
        _, patch = hermes(_transcribe_local=broken)
        with patch:
            self.upload()
            with self.assertRaises(dictation.DictationError) as caught:
                dictation.confirm("p", "take-1", 1, level="none")
        self.assertEqual(str(caught.exception), "CUDA out of memory")

    def test_the_takes_worker_stops_when_the_take_is_answered(self) -> None:
        _, patch = hermes()
        with patch:
            self.upload()
            self.heard()
            worker = self.held().worker
            dictation.confirm("p", "take-1", 1, level="none")
            worker.join(5)
        self.assertFalse(worker.is_alive(), "a take's worker ends with the take it heard")

    def test_the_takes_worker_stops_when_the_take_is_cancelled(self) -> None:
        _, patch = hermes()
        with patch:
            self.upload()
            self.heard()
            worker = self.held().worker
            dictation.cancel("p", "take-1")
            worker.join(5)
        self.assertFalse(worker.is_alive(), "a cancelled take's worker ends too")

    def test_the_hosts_route_is_read_when_the_take_opens_and_not_per_piece(self) -> None:
        asked = []

        def provider(cfg):
            asked.append(1)
            return "local"

        _, patch = hermes(_get_provider=provider)
        with patch:
            self.upload(index=0, data=b"one")
            self.upload(index=1, data=b"two")
            self.heard()
        self.assertEqual(len(asked), 1, "every Piece after the first reads nothing")

    def test_a_piece_index_past_what_a_take_can_hold_is_refused(self) -> None:
        _, patch = hermes()
        with patch, self.assertRaises(dictation.DictationError) as caught:
            self.upload(index=dictation.MAX_PIECES)
        self.assertEqual(caught.exception.status, 400)

    def test_an_empty_piece_is_refused(self) -> None:
        _, patch = hermes()
        with patch, self.assertRaises(dictation.DictationError) as caught:
            self.upload(data=b"")
        self.assertEqual(caught.exception.status, 400)


class ConfirmTest(TakeCase):
    """The one call that answers a take's words (ADR 0074)."""

    def test_the_confirm_answers_the_whole_take_in_one_payload(self) -> None:
        _, patch = hermes()
        with patch:
            self.upload(index=0, data=b"one", ms=2000)
            self.upload(index=1, data=b"two", ms=1500)
            answer = dictation.confirm("p", "take-1", 2, level="none")
        self.assertEqual(
            answer,
            {
                "text": "Hello there. Hello there.",
                "heard": "Hello there. Hello there.",
                "ms": 3500,
                "level": "none",
                "cleaned": False,
                "provider": "local",
                "model": "small",
            },
        )

    def test_the_take_ends_when_it_is_answered(self) -> None:
        _, patch = hermes()
        with patch:
            self.upload()
            dictation.confirm("p", "take-1", 1, level="none")
        self.assertNotIn(("p", "take-1"), dictation._takes)

    def test_a_confirm_naming_more_pieces_than_held_names_exactly_the_missing(self) -> None:
        tt, patch = hermes()
        with patch:
            self.upload(index=0)
            self.upload(index=2)
            with self.assertRaises(dictation.MissingPieces) as caught:
                dictation.confirm("p", "take-1", 3, level="none")
            self.assertEqual(caught.exception.missing, [1])
            self.assertEqual(caught.exception.status, 409)
            self.upload(index=1, data=b"two")
            answer = dictation.confirm("p", "take-1", 3, level="none")
        self.assertEqual(answer["heard"], "Hello there. Hello there. Hello there.")

    def test_a_take_the_host_no_longer_holds_is_missing_all_its_pieces(self) -> None:
        _, patch = hermes()
        with patch, self.assertRaises(dictation.MissingPieces) as caught:
            dictation.confirm("p", "gone", 2, level="none")
        self.assertEqual(caught.exception.missing, [0, 1])

    def test_a_confirm_with_no_pieces_is_refused(self) -> None:
        _, patch = hermes()
        with patch, self.assertRaises(dictation.DictationError) as caught:
            dictation.confirm("p", "take-1", 0, level="none")
        self.assertEqual(caught.exception.status, 400)

    def test_no_level_makes_no_model_call_and_lands_the_heard_words(self) -> None:
        asked = []
        _, patch = hermes()
        with patch, mock.patch.object(
            dictation_cleanup, "finish", side_effect=lambda *a, **k: asked.append(k) or {
                "text": a[0],
                "cleaned": False,
                "ms": 0,
                "level": "none",
            }
        ):
            self.upload()
            answer = dictation.confirm("p", "take-1", 1, level="none")
        self.assertEqual(answer["text"], "Hello there.")
        self.assertEqual(asked[0]["prompt"].level, "none")
        self.assertFalse(asked[0]["prompt"].cleaning)

    def test_a_cloud_take_is_uploaded_whole_once_at_the_confirm(self) -> None:
        config = {"local": {"model": "small"}, "groq": {"model": "whisper-large-v3"}}
        tt, patch = hermes(_get_provider=lambda cfg: "groq", _load_stt_config=lambda: config)
        with patch:
            self.upload(index=0, data=b"one")
            self.upload(index=1, data=b"two")
            self.assertEqual(tt.audio, [])
            answer = dictation.confirm("p", "take-1", 2, level="none")
        self.assertEqual([call["data"] for call in tt.audio], [b"onetwo"])
        self.assertEqual(tt.audio[0]["source"], "dictation")
        self.assertFalse(os.path.exists(tt.audio[0]["path"]))
        self.assertEqual(answer["heard"], "Uploaded take.")
        self.assertEqual(answer["provider"], "groq")
        self.assertEqual(answer["model"], "whisper-large-v3", "the model that actually heard it")
        self.assertNotEqual(answer["model"], "small", "never the model a local decode would have used")
        self.assertEqual(dictation._takes.get(("p", "take-1")), None, "its audio is gone with it")

    def test_a_take_heard_here_still_names_the_local_model(self) -> None:
        _, patch = hermes()
        with patch:
            self.upload(index=0, data=b"one")
            answer = dictation.confirm("p", "take-1", 1, level="light")
        self.assertEqual(answer["provider"], "local")
        self.assertEqual(answer["model"], "small", "a local take is heard by the local model")

    def test_a_row_names_the_route_its_words_went_through_not_the_one_after_it(self) -> None:
        tt, patch = hermes()
        with patch:
            self.upload()
            # The bot is moved to a vendor between its last Piece and its Confirm: the words were
            # heard here, so the row keeps this host's model and route rather than the vendor's.
            tt._get_provider = lambda cfg: "groq"
            answer = dictation.confirm("p", "take-1", 1, level="none")
        self.assertEqual(answer["provider"], "local", "the route the take was heard on")
        self.assertEqual(answer["model"], "small", "and the model it was heard with")
        self.assertEqual(tt.audio, [], "a take this host heard is never uploaded")

    def test_a_cloud_take_sends_no_hearing_prompt_and_never_reaches_the_local_model(self) -> None:
        tt, patch = hermes(_get_provider=lambda cfg: "groq")
        with patch:
            self.upload()
            dictation.confirm("p", "take-1", 1, level="none")
        self.assertEqual(tt.calls, [])

    def test_a_cloud_take_is_tidied_at_the_bots_level(self) -> None:
        _, patch = hermes(_get_provider=lambda cfg: "groq")
        with patch:
            llm, model = with_model({"text": "Take uploaded."})
            with model:
                self.upload()
                answer = dictation.confirm("p", "take-1", 1, level="high")
        self.assertEqual(answer["heard"], "Uploaded take.", "the vendor's own words stay readable")
        self.assertEqual(answer["text"], "Take uploaded.", "and the cleanup's words are what lands")
        self.assertEqual(answer["level"], "high", "the level the bot holds, not None")
        self.assertTrue(answer["cleaned"])
        self.assertEqual(llm.calls[0]["purpose"], "gots.dictation.cleanup", "one call, the cleanup's")

    def test_a_cloud_take_whose_cleanup_fails_lands_the_vendors_words(self) -> None:
        _, patch = hermes(_get_provider=lambda cfg: "groq")
        with patch:
            _, model = with_model(RuntimeError("no key"))
            with model:
                self.upload()
                answer = dictation.confirm("p", "take-1", 1, level="high")
        self.assertEqual(answer["text"], "Uploaded take.", "a cleanup never costs a take its words")
        self.assertEqual(answer["heard"], answer["text"], "so one block is drawn")
        self.assertEqual(answer["level"], "high", "and the record still says what was asked for")
        self.assertFalse(answer["cleaned"])

    def test_a_cloud_takes_answer_leaves_the_bots_stored_level_where_it_was(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        path = Path(tmp.name) / "gots.db"
        # A level the take is not run at, so a Confirm that wrote back what it tidied at shows here.
        speech.set_level(path, "medium")
        _, patch = hermes(_get_provider=lambda cfg: "groq")
        with patch:
            self.upload(profile=path)
            answer = dictation.confirm(path, "take-1", 1, level="high")
        self.assertEqual(answer["level"], "high", "the take answers at the level it was asked at")
        self.assertEqual(speech.read_level(path), "medium", "and the Confirm wrote none of it")

    def test_an_unwritten_model_is_the_providers_schema_default(self) -> None:
        defaults = {"local": {"model": "base"}, "elevenlabs": {"model_id": "scribe_v2"}}
        config = {"local": {"model": "small"}, "elevenlabs": {"language_code": "en"}}
        _, patch = hermes(_get_provider=lambda cfg: "elevenlabs", _load_stt_config=lambda: config)
        with patch, mock.patch.object(speech, "_defaults", lambda: defaults):
            self.upload()
            answer = dictation.confirm("p", "take-1", 1, level="none")
        self.assertEqual(answer["provider"], "elevenlabs")
        self.assertEqual(answer["model"], "scribe_v2", "the provider's own spelling of its model")

    def test_a_provider_whose_model_the_host_cannot_name_records_none(self) -> None:
        config = {"local": {"model": "small"}, "groq": {"language": "en"}}
        _, patch = hermes(_get_provider=lambda cfg: "groq", _load_stt_config=lambda: config)
        with patch:
            self.upload()
            answer = dictation.confirm("p", "take-1", 1, level="none")
        self.assertEqual(answer["provider"], "groq")
        self.assertEqual(answer["model"], "", "no model rather than the local one")
        self.assertNotEqual(answer["model"], "small")

    def test_a_provider_whose_default_model_is_blank_records_none(self) -> None:
        defaults = {"local": {"model": "base"}, "xai": {"model": ""}}
        config = {"local": {"model": "small"}, "xai": {"language": "en"}}
        _, patch = hermes(_get_provider=lambda cfg: "xai", _load_stt_config=lambda: config)
        with patch, mock.patch.object(speech, "_defaults", lambda: defaults):
            self.upload()
            answer = dictation.confirm("p", "take-1", 1, level="none")
        self.assertEqual(answer["model"], "", "an empty default names nothing to record")

    def test_a_vendor_failure_is_hermes_reason_and_ends_the_take(self) -> None:
        broken = lambda path, source=None: {"success": False, "error": "GROQ_API_KEY not set"}
        _, patch = hermes(_get_provider=lambda cfg: "groq", transcribe_audio=broken)
        with patch, self.assertRaises(dictation.DictationError) as caught:
            self.upload()
            dictation.confirm("p", "take-1", 1, level="none")
        self.assertEqual((str(caught.exception), caught.exception.status), ("GROQ_API_KEY not set", 502))
        self.assertIsNone(dictation._takes.get(("p", "take-1")), "a failed take is not kept")

    def test_a_dispatcher_that_takes_no_source_label_still_decodes(self) -> None:
        tt, patch = hermes(_get_provider=lambda cfg: "groq")
        tt.transcribe_audio = lambda path: {"success": True, "transcript": " Done. "}
        with patch:
            self.upload()
            answer = dictation.confirm("p", "take-1", 1, level="none")
        self.assertEqual(answer["text"], "Done.")

    def test_a_confirm_naming_more_pieces_than_a_take_can_hold_is_refused(self) -> None:
        _, patch = hermes()
        with patch, self.assertRaises(dictation.DictationError) as caught:
            dictation.confirm("p", "take-1", dictation.MAX_PIECES + 1, level="none")
        self.assertEqual(caught.exception.status, 400)

    def test_the_bound_a_confirm_is_held_to_covers_the_queue_and_the_level(self) -> None:
        _, patch = hermes()
        with patch:
            for level in dictation_cleanup.LEVELS:
                state = dictation.info(level)
                self.assertEqual(
                    state["wait_ms"],
                    int((dictation.QUEUE_SECONDS + dictation_cleanup.deadline_of(level)) * 1000),
                    f"a local host's {level} level carries its own Cleanup's deadline",
                )

    def test_a_cloud_hosts_bound_carries_the_cleanup_term_at_every_level(self) -> None:
        _, patch = hermes(_get_provider=lambda cfg: "groq")
        with patch:
            for level in dictation_cleanup.LEVELS:
                state = dictation.info(level)
                self.assertEqual(
                    state["wait_ms"],
                    int(
                        (
                            dictation.QUEUE_SECONDS
                            + dictation.CLOUD_SECONDS
                            + dictation_cleanup.deadline_of(level)
                        )
                        * 1000
                    ),
                    f"a cloud take runs its Cleanup too, so {level} moves its bar",
                )


class ProfileScopeTest(TakeCase):
    """The bot a take belongs to reaches a decode this plugin runs on a thread of its own."""

    def test_a_cloud_takes_upload_is_decoded_in_the_bots_own_scope(self) -> None:
        seen = []

        def transcribe(path, source=None):
            seen.append(BOT.get())
            return {"success": True, "transcript": " Hello there. "}

        _, patch = hermes(_get_provider=lambda cfg: "groq", transcribe_audio=transcribe)
        with patch, bot_scope():
            self.upload()
            answer = dictation.confirm("p", "take-1", 1, level="none")
        self.assertEqual(answer["text"], "Hello there.")
        self.assertEqual(seen, ["bot-a"], "the upload reads the bot's own provider and key")

    def test_a_local_takes_piece_is_heard_in_the_bots_own_scope(self) -> None:
        seen = []

        def local(path, model, prompt=None):
            seen.append(BOT.get())
            return {"success": True, "transcript": "Hello there."}

        _, patch = hermes(_transcribe_local=local)
        with patch, bot_scope():
            self.upload()
            self.wait(lambda: self.held().pieces[0]["text"] is not None)
        self.assertEqual(seen, ["bot-a"], "the Piece's decode reads the bot's own model and prompt")

    def test_a_local_take_is_always_heard_with_the_bots_hearing_prompt(self) -> None:
        prompts = []

        def local(path, model, prompt=None):
            prompts.append(prompt)
            return {"success": True, "transcript": "Hello there."}

        _, patch = hermes(_transcribe_local=local)
        with patch:
            self.upload(hint="Ada")
            self.wait(lambda: self.held().pieces[0]["text"] is not None)
        self.assertTrue(prompts and prompts[0], "the decode is given a prompt on its first Piece")
        self.assertIn("Ada", prompts[0], "the hint naming the bot and its chat is in it")
        self.assertEqual(len(prompts), 1, "one Piece, heard once")


class WarmTest(unittest.TestCase):
    def test_a_host_with_nobody_to_hear_it_asks_hermes_to_install(self) -> None:
        asked = []
        lease = types.ModuleType("speech.transcription.lease")
        lease.warm_stt_provider = lambda provider=None: asked.append(provider) or {
            "warmed": False,
            "action": "error",
            "error": "faster-whisper not installed",
        }
        _, patch = hermes(_get_provider=lambda cfg: "none")
        modules = {
            "speech": types.ModuleType("speech"),
            "speech.transcription": types.ModuleType("speech.transcription"),
            "speech.transcription.lease": lease,
        }
        with patch, mock.patch.dict("sys.modules", modules):
            answer = dictation.warm()
        self.assertEqual(asked, ["local"], "the install rides warm, asked for the one it can fill")
        self.assertFalse(answer["warmed"])
        self.assertEqual(answer["reason"], dictation.NO_PROVIDER)
        self.assertEqual(answer["error"], "faster-whisper not installed")

    def test_a_cloud_host_has_nothing_to_warm(self) -> None:
        asked = []
        lease = types.ModuleType("speech.transcription.lease")
        lease.warm_stt_provider = lambda provider=None: asked.append(provider) or {"warmed": True}
        _, patch = hermes(_get_provider=lambda cfg: "groq")
        modules = {
            "speech": types.ModuleType("speech"),
            "speech.transcription": types.ModuleType("speech.transcription"),
            "speech.transcription.lease": lease,
        }
        with patch, mock.patch.dict("sys.modules", modules):
            answer = dictation.warm()
        self.assertEqual(asked, [], "a take going to a provider has no model here to load")
        self.assertEqual(answer, {"warmed": False, "action": "noop"})

    def test_fills_the_model_slot_without_the_lease_helper(self) -> None:
        tt, patch = hermes()
        with patch:
            self.assertTrue(dictation.warm()["warmed"])
        tt._get_or_load_local_model.assert_called_once_with("small", {"model": "small"})

    def test_never_raises(self) -> None:
        _, patch = hermes(_get_or_load_local_model=mock.Mock(side_effect=RuntimeError("no network")))
        with patch:
            self.assertEqual(dictation.warm(), {"warmed": False, "error": "no network"})


class HostModuleTest(unittest.TestCase):
    """Hermes's moved modules, read by the name current Hermes ships them under."""

    def test_the_transcription_module_is_read_by_its_current_name_then_the_old_one(self) -> None:
        current = types.ModuleType("speech.transcription.transcriber")
        legacy = types.ModuleType("tools.transcription_tools")
        modules = {
            "speech": types.ModuleType("speech"),
            "speech.transcription": types.ModuleType("speech.transcription"),
            "speech.transcription.transcriber": current,
            "tools": types.ModuleType("tools"),
            "tools.transcription_tools": legacy,
        }
        with mock.patch.dict("sys.modules", modules):
            self.assertIs(dictation._tools(), current, "the name current Hermes ships wins")
            with mock.patch.dict("sys.modules", {"speech.transcription.transcriber": None}):
                self.assertIs(dictation._tools(), legacy, "an older host still answers by its name")

    def test_a_cloud_only_model_name_is_normalised_by_the_host(self) -> None:
        normaliser = types.ModuleType("speech.transcription.local")
        normaliser._normalize_local_model = (
            lambda name: "base" if name == "whisper-1" else name
        )
        _, patch = hermes(_load_stt_config=lambda: {"local": {"model": "whisper-1"}})
        modules = {
            "speech": types.ModuleType("speech"),
            "speech.transcription": types.ModuleType("speech.transcription"),
            "speech.transcription.local": normaliser,
        }
        with patch, mock.patch.dict("sys.modules", modules):
            self.assertEqual(dictation.info()["model"], "base")

    def test_a_known_whisper_hallucination_is_heard_as_silence(self) -> None:
        transcript = types.ModuleType("speech.voice_mode_transcript")
        transcript.is_whisper_hallucination = lambda text: text.strip().lower() == "fake silence"
        modules = {
            "speech": types.ModuleType("speech"),
            "speech.voice_mode_transcript": transcript,
        }
        with mock.patch.dict("sys.modules", modules):
            self.assertEqual(dictation._landed({"success": True, "transcript": " Fake silence "}), "")
            self.assertEqual(
                dictation._landed({"success": True, "transcript": " Hello there. "}), "Hello there."
            )


class HintTest(unittest.TestCase):
    def test_squashes_and_caps(self) -> None:
        self.assertEqual(dictation.clean_hint("  a\n b  "), "a b")
        self.assertEqual(len(dictation.clean_hint("x" * 1000)), dictation.MAX_HINT)


class ContextTest(unittest.TestCase):
    def test_keeps_the_end_from_a_whole_word(self) -> None:
        said = ("word " * 200).strip()
        kept = dictation.clean_context(said)
        self.assertLessEqual(len(kept), dictation.MAX_CONTEXT)
        self.assertTrue(said.endswith(kept))
        self.assertFalse(kept.startswith("ord"), "the cut lands on a whole word")


class CleanVocabularyTest(unittest.TestCase):
    def test_a_word_is_one_line(self) -> None:
        self.assertEqual(dictation.clean_vocabulary(["  Foo \n bar "]), ["Foo bar"])

    def test_a_word_the_list_already_holds_is_not_added_again(self) -> None:
        self.assertEqual(dictation.clean_vocabulary(["Gots", "gots", "GOTS"]), ["Gots"])

    def test_the_list_is_capped_keeping_the_newest(self) -> None:
        many = [f"word{index}" for index in range(dictation.MAX_VOCABULARY + 20)]
        kept = dictation.clean_vocabulary(many)
        self.assertEqual(kept, many[-dictation.MAX_VOCABULARY:])

    def test_a_word_the_cap_dropped_can_come_back_as_the_newest(self) -> None:
        many = [f"word{index}" for index in range(dictation.MAX_VOCABULARY + 1)]
        # The cap drops the first word; naming it again makes it the newest and drops the next.
        self.assertEqual(dictation.clean_vocabulary(many + ["word0"]), many[2:] + ["word0"])

    def test_a_long_list_stays_bounded(self) -> None:
        many = [f"word{index}" for index in range(dictation.MAX_VOCABULARY * 100)]
        kept = dictation.clean_vocabulary(many)
        self.assertEqual(kept, many[-dictation.MAX_VOCABULARY:])

    def test_anything_that_is_not_a_list_of_words_is_no_vocabulary(self) -> None:
        self.assertEqual(dictation.clean_vocabulary(None), [])
        self.assertEqual(dictation.clean_vocabulary("Gots"), [])
        self.assertEqual(dictation.clean_vocabulary([1, "", "  ", None, "Gots"]), ["Gots"])

    def test_a_word_carries_no_more_than_the_cap(self) -> None:
        self.assertEqual(
            len(dictation.clean_vocabulary(["x" * 200])[0]), dictation.MAX_WORD
        )


class PiecesAreOneRecordingTest(TakeCase):
    """A take cut at a pause is heard whole: its Pieces are joined, not stacked behind one header."""

    def wav(self, seconds: float, hz: int = 16_000) -> bytes:
        buffer = io.BytesIO()
        with wave.open(buffer, "wb") as file:
            file.setnchannels(1)
            file.setsampwidth(2)
            file.setframerate(hz)
            file.writeframes(b"\x01\x00" * int(hz * seconds))
        return buffer.getvalue()

    def heard_by_the_vendor(self, pieces, types=None):
        """Uploads each Piece and answers with the bytes the vendor was handed."""
        taken = {}

        def transcribe_audio(path, source=None):
            with open(path, "rb") as file:
                taken["data"] = file.read()
            taken["path"] = path
            return {"success": True, "transcript": " One thought, whole. "}

        _, patch = hermes(_get_provider=lambda cfg: "groq", transcribe_audio=transcribe_audio)
        with patch:
            for index, data in enumerate(pieces):
                dictation.upload(
                    "p",
                    "take-1",
                    index,
                    data,
                    "audio/wav" if types is None else types[index],
                    ms=1000,
                )
            answer = dictation.confirm("p", "take-1", len(pieces), level="none")
        return taken, answer

    def test_two_wav_pieces_are_heard_as_the_three_seconds_they_are(self) -> None:
        taken, answer = self.heard_by_the_vendor([self.wav(1.0), self.wav(2.0)])
        self.assertEqual(answer["text"], "One thought, whole.")
        self.assertTrue(taken["path"].endswith(".wav"), "a joined take is a WAV")
        with wave.open(io.BytesIO(taken["data"]), "rb") as file:
            self.assertEqual(
                (file.getnframes() / file.getframerate(), file.getnchannels(), file.getframerate()),
                (3.0, 1, 16_000),
                "the second Piece is part of the take, not bytes behind a finished header",
            )

    def test_a_piece_that_is_not_wav_is_still_handed_over_as_it_arrived(self) -> None:
        taken, _ = self.heard_by_the_vendor(
            [b"webm-one", b"webm-two"], ["audio/webm;codecs=opus", "audio/webm;codecs=opus"]
        )
        self.assertEqual(taken["data"], b"webm-onewebm-two")

    def test_wav_pieces_of_different_formats_are_not_forced_together(self) -> None:
        first, second = self.wav(1.0), self.wav(1.0, hz=8_000)
        taken, _ = self.heard_by_the_vendor([first, second])
        self.assertEqual(
            taken["data"], first + second, "a format it cannot merge is handed over as it arrived"
        )


class MediaInfoTest(unittest.TestCase):
    def test_ready_reads_effective_settings_from_plugin_media(self) -> None:
        with media_host() as media, mock.patch.object(
            hermes_media, "local_model", lambda: "small"
        ), mock.patch.object(
            dictation, "_tools", side_effect=AssertionError("the internal module search ran")
        ):
            state = dictation.info()
        self.assertEqual(
            state,
            {
                "ready": True,
                "model": "small",
                "language": "en",
                "provider": {"name": "local", "backend": "local", "cloud": False},
                "wait_ms": 38_000,
            },
        )
        self.assertEqual(media.calls, [])

    def test_a_disabled_host_is_not_ready_and_still_names_its_model(self) -> None:
        with media_host(enabled=False), mock.patch.object(
            hermes_media, "local_model", lambda: "small"
        ), mock.patch.object(dictation, "_tools", side_effect=AssertionError("internal search")):
            self.assertEqual(
                dictation.info(),
                {
                    "ready": False,
                    "reason": "Speech-to-text is turned off on the host.",
                    "model": "small",
                    "wait_ms": 38_000,
                },
            )

    def test_a_host_resolving_nobody_gets_gots_own_sentence(self) -> None:
        with media_host(provider="none"), mock.patch.object(
            hermes_media, "local_model", lambda: "small"
        ), mock.patch.object(dictation, "_tools", side_effect=AssertionError("internal search")):
            state = dictation.info()
        self.assertFalse(state["ready"])
        self.assertEqual(state["reason"], dictation.NO_PROVIDER)
        self.assertEqual(state["provider"], {"name": "none", "backend": None, "cloud": False})

    def test_a_refused_media_read_is_a_reason_not_a_traceback(self) -> None:
        media = FakeMedia()
        media.settings_error = PermissionError("Media belongs to another profile")
        with media_host(media), mock.patch.object(
            dictation, "_tools", side_effect=AssertionError("internal search")
        ):
            self.assertEqual(
                dictation.info(),
                {"ready": False, "reason": hermes_media.PROFILE, "wait_ms": 38_000},
            )

    def test_a_hosted_scope_refusal_keeps_the_hosts_sentence(self) -> None:
        media = FakeMedia()
        media.settings_error = PermissionError("Plugin media is not available here")
        with media_host(media), mock.patch.object(
            dictation, "_tools", side_effect=AssertionError("internal search")
        ):
            state = dictation.info()
        self.assertFalse(state["ready"])
        self.assertEqual(state["reason"], "Plugin media is not available here")

    def test_a_cloud_provider_sets_the_longer_bound(self) -> None:
        with media_host(provider="groq"), mock.patch.object(
            hermes_media, "local_model", lambda: "small"
        ), mock.patch.object(dictation, "_tools", side_effect=AssertionError("internal search")):
            state = dictation.info()
        self.assertTrue(state["ready"])
        self.assertTrue(state["provider"]["cloud"])
        self.assertEqual(state["wait_ms"], dictation.wait_ms(None, cloud=True))

    def test_a_refused_media_read_does_not_fall_back_to_hermes_modules(self) -> None:
        media = FakeMedia()
        media.settings_error = PermissionError("Media belongs to another profile")
        with media_host(media), mock.patch.object(
            dictation, "_tools", side_effect=AssertionError("the internal search ran")
        ):
            self.assertEqual(dictation.provider_name({}), "")
            self.assertIsNone(dictation.heard_by_config())

    def test_the_provider_label_and_page_read_from_media_settings(self) -> None:
        with media_host(provider="local_command"), mock.patch.object(
            dictation, "_tools", side_effect=AssertionError("internal search")
        ):
            self.assertEqual(dictation.provider_name({}), "local_command")
            self.assertEqual(
                dictation.heard_by_config(),
                {"name": "local_command", "backend": "local_command", "cloud": False},
            )


class AnotherProfileTest(unittest.TestCase):
    """A host serving several profiles runs every profile's routes from the launch profile's plugin,
    whose ``ctx.media`` refuses the others. Their reads come from their own config instead."""

    def test_a_served_profile_reads_its_own_speech_config(self) -> None:
        with tempfile.TemporaryDirectory() as root:
            launch, served = Path(root, "default"), Path(root, "profiles", "work")
            launch.mkdir()
            served.mkdir(parents=True)
            home = [launch]
            constants = types.ModuleType("hermes_constants")
            constants.get_hermes_home = lambda: home[0]
            media = FakeMedia(provider="local")
            media.settings_error = PermissionError("Media belongs to another profile")
            configs = {launch: {"provider": "local"}, served: {"provider": "groq"}}
            tt, modules = hermes(
                _get_provider=lambda cfg: cfg.get("provider", "local"),
                _load_stt_config=lambda: configs[home[0]],
            )
            with mock.patch.dict("sys.modules", {"hermes_constants": constants}), modules:
                with media_host(media):
                    home[0] = served
                    state = dictation.info()
                    self.assertEqual(dictation.heard_by_config()["name"], "groq")
                    home[0] = launch
                    self.assertIs(hermes_media.client(), media)
        self.assertTrue(state["ready"])
        self.assertEqual(state["provider"], {"name": "groq", "backend": None, "cloud": True})


class MediaTakeTest(TakeCase):
    @contextmanager
    def host(self, media=None, **options):
        with media_host(media, **options) as active, mock.patch.object(
            hermes_media, "local_model", lambda: "small"
        ), mock.patch.object(hermes_media, "local_prompt", lambda: ""), mock.patch.object(
            dictation, "_tools", side_effect=AssertionError("the internal module search ran")
        ):
            yield active

    def test_a_local_piece_is_heard_through_media_with_its_hearing_prompt(self) -> None:
        with self.host(language="en") as media:
            self.upload(hint="Ada")
            self.heard()
            answer = dictation.confirm("p", "take-1", 1, level="none")
        self.assertEqual(answer["text"], "Hello there.")
        self.assertEqual(answer["provider"], "local")
        self.assertEqual(answer["model"], "small")
        self.assertEqual(len(media.calls), 1)
        name, _path, model, options = media.calls[0]
        self.assertEqual(name, "transcribe")
        self.assertEqual(model, "small")
        self.assertEqual(options.get("language"), "en")
        self.assertIn("Ada", options.get("prompt", ""), "the hint rides the Hearing prompt")
        self.assertEqual(options.get("model"), "small")

    def test_a_media_refusal_lands_on_the_take_and_the_confirm_names_it(self) -> None:
        media = FakeMedia()
        media.transcribe_error = PermissionError("Transcription is disabled")
        with self.host(media):
            self.upload()
            self.wait(lambda: self.held().error is not None)
            self.assertEqual(self.held().error, hermes_media.DISABLED)
            with self.assertRaises(dictation.DictationError) as caught:
                dictation.confirm("p", "take-1", 1, level="none")
        self.assertEqual(str(caught.exception), hermes_media.DISABLED)

    def test_a_hallucination_is_silence_without_searching_hermes_modules(self) -> None:
        with self.host(text=" Thank you. "), mock.patch.object(
            hermes_modules, "module", side_effect=AssertionError("the internal search ran")
        ):
            self.upload()
            self.heard()
            answer = dictation.confirm("p", "take-1", 1, level="none")
        self.assertEqual(answer["heard"], "")
        self.assertEqual(answer["text"], "")

    def test_a_cloud_take_uploads_through_media_without_a_hearing_prompt(self) -> None:
        media = FakeMedia(provider="groq", text=" Uploaded take. ")
        with self.host(media) as active, mock.patch.object(
            speech, "provider_model", lambda name, cfg: "whisper-large-v3-turbo"
        ), mock.patch.object(hermes_media, "stt_config", lambda: {"groq": {"language": "en"}}):
            self.upload()
            answer = dictation.confirm("p", "take-1", 1, level="none")
        self.assertEqual(answer["text"], "Uploaded take.")
        self.assertEqual(answer["provider"], "groq")
        self.assertEqual(answer["model"], "whisper-large-v3-turbo")
        self.assertEqual(active.calls[-1][0], "transcribe")
        self.assertEqual(active.calls[-1][3], {}, "a vendor decode sends no Hearing prompt")

    def test_warm_loads_the_model_through_media(self) -> None:
        with self.host() as media, mock.patch.object(
            hermes_media, "transcribe_local_result", return_value={"success": True}
        ) as loaded:
            answer = dictation.warm()
        self.assertTrue(answer["warmed"])
        self.assertEqual(loaded.call_count, 1)
        self.assertEqual(loaded.call_args.kwargs.get("model"), "small")

    def test_local_decoder_wraps_media_when_the_recogniser_is_installed(self) -> None:
        with self.host(), mock.patch.object(
            hermes_media, "local_installed", lambda: True
        ), mock.patch.object(
            hermes_media,
            "transcribe_local_result",
            return_value={"success": True, "transcript": "hi"},
        ) as decoded:
            decoder = dictation.local_decoder()
            assert decoder is not None
            self.assertEqual(decoder("/tmp/clip.wav", "small"), {"success": True, "transcript": "hi"})
        decoded.assert_called_once_with("/tmp/clip.wav", model="small")

    def test_local_decoder_is_absent_without_an_installed_recogniser(self) -> None:
        with self.host(), mock.patch.object(hermes_media, "local_installed", lambda: False):
            self.assertIsNone(dictation.local_decoder())


class LiveTakeTests(TakeCase):
    def live_wire(self, provider="openai", transcript="Hello there."):
        state = {"ready": True, "provider": {"name": provider, "cloud": True}}
        session = mock.Mock(provider=provider, model="gpt-live-transcribe", url="", _audio=None)
        session.partial_transcript.return_value = "Hello"
        session.finalize.return_value = {"success": True, "transcript": transcript, "provider": provider}
        wire = mock.Mock()
        wire.streaming_available.return_value = True
        wire.open_streaming_session.return_value = session
        return state, wire, session

    def test_live_frames_and_final_preserve_real_provider_and_model(self):
        state, wire, session = self.live_wire()
        with mock.patch.object(dictation, "info", return_value=state), \
             mock.patch.object(dictation, "_live_config", return_value=(wire, {}, "openai")):
            self.assertEqual(dictation.stream_start("p", "live", "openai"), {"provider": "openai"})
            self.assertEqual(dictation.stream_frame("p", "live", 0, bytes(3200)), {"index": 0, "text": "Hello"})
            with self.assertRaises(dictation.DictationError):
                dictation.stream_frame("other", "live", 1, bytes(3200))
            self.assertTrue(dictation.holds_a_take(), "another profile cannot release this take")
            result = dictation.stream_finish("p", "live", 1, level="none")
            self.assertEqual(result["heard"], "Hello there.")
            self.assertEqual(result["text"], "Hello there.")
            self.assertEqual(result["ms"], 100)
            self.assertEqual(result["model"], "gpt-live-transcribe")
            self.assertEqual(result["provider"], "openai")
            session.push_audio.assert_called_once_with(bytes(3200))
            self.assertFalse(dictation.holds_a_take())
            dictation.stream_start("p", "next", "openai")
            self.assertTrue(dictation.cancel("p", "next"))

    def test_cancel_before_first_piece_or_stream_start_prevents_resurrection(self):
        state, wire, _ = self.live_wire()
        with mock.patch.object(dictation, "info", return_value=state), \
             mock.patch.object(dictation, "_live_config", return_value=(wire, {}, "openai")):
            dictation.cancel("p", "late")
            with self.assertRaisesRegex(dictation.DictationError, "cancelled"):
                dictation.stream_start("p", "late", "openai")
            wire.open_streaming_session.assert_not_called()
            with self.assertRaisesRegex(dictation.DictationError, "cancelled"):
                dictation.upload("p", "late", 0, b"late")
            self.assertFalse(dictation.holds_a_take())
            dictation.stream_start("p", "fresh", "openai")

    def test_live_failure_releases_take_for_file_fallback(self):
        state, wire, session = self.live_wire()
        session.finalize.return_value = {"success": False, "error": "secret upstream error"}
        with mock.patch.object(dictation, "info", return_value=state), \
             mock.patch.object(dictation, "_live_config", return_value=(wire, {}, "openai")):
            dictation.stream_start("p", "live", "openai")
            dictation.stream_frame("p", "live", 0, bytes(3200))
            with self.assertRaisesRegex(dictation.DictationError, "^Live transcription failed"):
                dictation.stream_finish("p", "live", 1, level="none")
            self.assertFalse(dictation.holds_a_take())
            dictation.upload("p", "backup", 0, b"whole take")
            session.cancel.assert_called()


    def test_silence_hallucination_never_lands_or_is_cleaned_as_spoken(self):
        state, wire, session = self.live_wire(transcript="Thank you.")
        with media_host(provider="openai"), mock.patch.object(dictation, "info", return_value=state), \
             mock.patch.object(dictation, "_live_config", return_value=(wire, {}, "openai")):
            dictation.stream_start("p", "live", "openai")
            dictation.stream_frame("p", "live", 0, bytes(3200))
            result = dictation.stream_finish("p", "live", 1, level="none")
            self.assertEqual(result["heard"], "")
            self.assertEqual(result["text"], "")
            self.assertFalse(dictation.holds_a_take())

    def test_refused_frame_or_finish_releases_without_client_delete(self):
        state, wire, session = self.live_wire()
        with mock.patch.object(dictation, "info", return_value=state), \
             mock.patch.object(dictation, "_live_config", return_value=(wire, {}, "openai")):
            for n, refusal in enumerate((
                lambda: dictation.stream_frame("p", "live-0", 2, bytes(3200)),
                lambda: dictation.stream_frame("p", "live-1", 1, bytes(3)),
                lambda: dictation.stream_finish("p", "live-2", 2, level="none"),
            )):
                with self.subTest(n=n):
                    take = f"live-{n}"
                    dictation.stream_start("p", take, "openai")
                    dictation.stream_frame("p", take, 0, bytes(3200))
                    with self.assertRaises(dictation.DictationError):
                        refusal()
                    self.assertFalse(dictation.holds_a_take(), "no DELETE needed")
                    with self.assertRaisesRegex(dictation.DictationError, "cancelled"):
                        dictation.stream_start("p", take, "openai")
                    backup = f"backup-{n}"
                    dictation.upload("p", backup, 0, b"whole take")
                    dictation.cancel("p", backup)
            self.assertTrue(session.cancel.called)


    def test_abort_malformed_request_only_releases_its_own_live_take(self):
        state, wire, _ = self.live_wire()
        with mock.patch.object(dictation, "info", return_value=state), \
             mock.patch.object(dictation, "_live_config", return_value=(wire, {}, "openai")):
            dictation.stream_start("p", "live", "openai")
            dictation.abort_live("other", "live")
            self.assertTrue(dictation.holds_a_take())
            dictation.abort_live("p", "live")
            self.assertFalse(dictation.holds_a_take())
            dictation.upload("p", "backup", 0, b"whole take")
            dictation.abort_live("p", "backup")
            self.assertTrue(dictation.holds_a_take())


if __name__ == "__main__":
    unittest.main()
