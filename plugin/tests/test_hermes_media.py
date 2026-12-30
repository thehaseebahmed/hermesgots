"""Tests for ``plugin/hermes_media.py``: the host's plugin media API, feature-detected.

A fake ``ctx.media`` stands in for Hermes's ``PluginMedia``; each case asserts the adapter's own
rules — detection, the Hearing hook's scope, local-only fallback, refusal words and the route
shape Gots' mic and Speech-to-text page read.
"""

from __future__ import annotations

import sys
import types
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from plugin import hermes_media


def speech_settings(provider="local", enabled=True, language="en"):
    return SimpleNamespace(
        transcription_enabled=enabled,
        transcription_provider=provider,
        language=language,
        synthesis_provider="edge",
        voice=None,
        wake_phrase="hey",
        wake_surfaces=("cli",),
    )


class FakeMedia:
    def __init__(self, provider="local", enabled=True, language="en"):
        self.provider = provider
        self.enabled = enabled
        self.language = language
        self.calls = []
        self.settings_error = None
        self.transcribe_error = None
        self.local_error = None
        self.text = " Hello there. "

    def settings(self):
        self.calls.append(("settings",))
        if self.settings_error is not None:
            raise self.settings_error
        return speech_settings(self.provider, self.enabled, self.language)

    def transcribe(self, path, *, model=None):
        self.calls.append(("transcribe", path, model))
        if self.transcribe_error is not None:
            raise self.transcribe_error
        return SimpleNamespace(text=self.text, provider=self.provider)

    def transcribe_local(self, path, *, model=None):
        self.calls.append(("transcribe_local", path, model))
        if self.local_error is not None:
            raise self.local_error
        return SimpleNamespace(text=self.text, provider="local")


class FakeCtx:
    def __init__(self, media=None, *, has_media=True):
        if has_media:
            self.media = media
        self.hooks = []

    def register_hook(self, name, callback):
        self.hooks.append((name, callback))


class AdapterCase(unittest.TestCase):
    def setUp(self):
        self._ctx = hermes_media._ctx, hermes_media._owner
        hermes_media._ctx, hermes_media._owner = None, None

    def tearDown(self):
        hermes_media._ctx, hermes_media._owner = self._ctx

    def with_media(self, media=None, **options):
        media = media or FakeMedia(**options)
        ctx = FakeCtx(media)
        hermes_media.register(ctx)
        return media, ctx


class DetectionTest(AdapterCase):
    def test_no_context_means_no_media_api(self):
        self.assertIsNone(hermes_media.client())
        self.assertFalse(hermes_media.available())
        self.assertIsNone(hermes_media.settings())
        self.assertIsNone(hermes_media.transcribe_result("/tmp/a.wav"))
        self.assertIsNone(hermes_media.decode_local_result("/tmp/a.wav"))

    def test_an_older_context_without_media_registers_nothing(self):
        ctx = FakeCtx(has_media=False)
        hermes_media.register(ctx)
        self.assertEqual(ctx.hooks, [])
        self.assertFalse(hermes_media.available())

    def test_a_media_context_is_feature_detected_and_registers_its_hook(self):
        media, ctx = self.with_media()
        self.assertTrue(hermes_media.available())
        self.assertIs(hermes_media.client(), media)
        self.assertEqual([name for name, _ in ctx.hooks], ["pre_transcription"])

    def test_a_context_whose_media_raises_reads_as_absent(self):
        class Broken:
            @property
            def media(self):
                raise RuntimeError("no media")

        hermes_media.register(Broken())
        self.assertFalse(hermes_media.available())


class OwnerProfileTest(AdapterCase):
    def test_media_answers_only_the_profile_that_registered_it(self):
        home = ["/hermes"]
        constants = types.ModuleType("hermes_constants")
        constants.get_hermes_home = lambda: home[0]
        with mock.patch.dict(sys.modules, {"hermes_constants": constants}):
            media, _ = self.with_media()
            self.assertIs(hermes_media.client(), media)
            home[0] = "/hermes/profiles/work"
            self.assertIsNone(hermes_media.client())
            self.assertFalse(hermes_media.available())
            self.assertIsNone(hermes_media.settings())
            self.assertIsNone(hermes_media.transcribe_result("/tmp/a.wav"))
            home[0] = "/hermes"
            self.assertTrue(hermes_media.available())
        self.assertEqual(media.calls, [])


class SecondProfileTest(AdapterCase):
    def test_another_profile_registering_leaves_the_first_profiles_media(self):
        """Every profile registers through one copy (ADR 0341), and media stays the first's."""
        with mock.patch.object(hermes_media, "_home", return_value=Path("/homes/root")):
            first, first_ctx = self.with_media()
        with mock.patch.object(hermes_media, "_home", return_value=Path("/homes/root/profiles/work")):
            _, second_ctx = self.with_media()
        self.assertIs(hermes_media._ctx, first_ctx)
        self.assertEqual(hermes_media._owner, Path("/homes/root"))
        self.assertEqual(second_ctx.hooks, [])


class SettingsTest(AdapterCase):
    def test_settings_are_the_hosts_own(self):
        media, _ = self.with_media(provider="groq", language="fr")
        settings = hermes_media.settings()
        self.assertEqual(settings.transcription_provider, "groq")
        self.assertEqual(settings.language, "fr")
        self.assertEqual(media.calls, [("settings",)])

    def test_a_refused_settings_read_names_the_refusal(self):
        media, _ = self.with_media()
        media.settings_error = PermissionError("Media belongs to another profile")
        with self.assertRaises(hermes_media.Refused) as caught:
            hermes_media.settings()
        self.assertEqual(caught.exception.message, hermes_media.PROFILE)
        self.assertEqual(caught.exception.status, 409)


class RefusalTest(AdapterCase):
    def test_disabled_transcription_is_gots_own_sentence(self):
        media, _ = self.with_media()
        media.transcribe_error = PermissionError("Transcription is disabled")
        with self.assertRaises(hermes_media.Refused) as caught:
            hermes_media.transcribe_result("/tmp/a.wav")
        self.assertEqual((caught.exception.message, caught.exception.status), (hermes_media.DISABLED, 409))

    def test_another_profile_is_named_as_this_bots_profile(self):
        media, _ = self.with_media()
        media.transcribe_error = PermissionError("Media belongs to another profile")
        with self.assertRaises(hermes_media.Refused) as caught:
            hermes_media.transcribe_result("/tmp/a.wav")
        self.assertEqual(caught.exception.message, hermes_media.PROFILE)
        self.assertEqual(caught.exception.status, 409)

    def test_a_hosted_refusal_keeps_the_hosts_own_sentence(self):
        media, _ = self.with_media()
        media.transcribe_error = PermissionError("Plugin media isn't available in a hosted scope")
        with self.assertRaises(hermes_media.Refused) as caught:
            hermes_media.transcribe_result("/tmp/a.wav")
        self.assertEqual(caught.exception.message, "Plugin media isn't available in a hosted scope")
        self.assertEqual(caught.exception.status, 409)

    def test_a_vendor_failure_keeps_its_sentence_and_is_a_bad_gateway(self):
        media, _ = self.with_media(provider="groq")
        media.transcribe_error = ValueError("GROQ_API_KEY not set")
        with self.assertRaises(hermes_media.Refused) as caught:
            hermes_media.transcribe_result("/tmp/a.wav")
        self.assertEqual((caught.exception.message, caught.exception.status), ("GROQ_API_KEY not set", 502))

    def test_an_unknown_failure_is_the_plain_sentence_not_a_traceback(self):
        media, _ = self.with_media()
        media.transcribe_error = RuntimeError("boom")
        with self.assertRaises(hermes_media.Refused) as caught:
            hermes_media.transcribe_result("/tmp/a.wav")
        self.assertEqual((caught.exception.message, caught.exception.status), (hermes_media.FAILED, 502))

    def test_an_empty_transcript_is_silence_not_a_failure(self):
        media, _ = self.with_media()
        media.transcribe_error = ValueError("empty transcript")
        self.assertEqual(
            hermes_media.transcribe_result("/tmp/a.wav"),
            {"success": True, "transcript": "", "provider": ""},
        )


class RouteTest(AdapterCase):
    def test_local_providers_carry_their_backend_and_no_cloud_flag(self):
        self.assertEqual(
            hermes_media.route("local"), {"name": "local", "backend": "local", "cloud": False}
        )
        self.assertEqual(
            hermes_media.route("local_command"),
            {"name": "local_command", "backend": "local_command", "cloud": False},
        )

    def test_a_cloud_provider_says_the_take_leaves_the_host(self):
        self.assertEqual(
            hermes_media.route("groq"), {"name": "groq", "backend": None, "cloud": True}
        )

    def test_none_is_neither_local_nor_cloud(self):
        self.assertEqual(
            hermes_media.route("none"), {"name": "none", "backend": None, "cloud": False}
        )


class TranscriptionTest(AdapterCase):
    def test_transcribe_returns_the_words_and_provider(self):
        media, _ = self.with_media(provider="groq")
        media.text = " Hello there. "
        result = hermes_media.transcribe_result("/tmp/a.wav")
        self.assertEqual(result, {"success": True, "transcript": " Hello there. ", "provider": "groq"})
        self.assertEqual(media.calls, [("transcribe", "/tmp/a.wav", None)])

    def test_transcribe_passes_the_model_the_host_asked_for(self):
        media, _ = self.with_media()
        hermes_media.transcribe_result("/tmp/a.wav", model="small")
        self.assertEqual(media.calls[-1], ("transcribe", "/tmp/a.wav", "small"))


class LocalDecodeTest(AdapterCase):
    def setUp(self):
        super().setUp()
        self.media, self.ctx = self.with_media(provider="local")
        self.hook = dict(self.ctx.hooks)["pre_transcription"]

    def options(self, **given):
        fields = {
            "file_path": "/tmp/a.wav",
            "provider": "local",
            "model": None,
            "language": None,
            "prompt": None,
            "source": "plugin",
            **given,
        }
        return self.hook(**fields)

    def test_a_local_host_carries_prompt_language_and_model_through_the_hook(self):
        seen = []
        send = self.media.transcribe

        def transcribe(path, *, model=None):
            seen.append(self.options())
            return send(path, model=model)

        self.media.transcribe = transcribe
        result = hermes_media.decode_local_result(
            "/tmp/a.wav", model="small", prompt="Ada Gots", language="en"
        )
        assert result is not None
        self.assertEqual(result["success"], True)
        self.assertEqual(self.media.calls, [("settings",), ("transcribe", "/tmp/a.wav", "small")])
        self.assertEqual(
            seen, [{"prompt": "Ada Gots", "language": "en", "model": "small"}]
        )
        self.assertIsNone(self.options(), "the option set is cleared once the call returns")

    def test_the_hook_answers_only_its_own_decode(self):
        seen = {}
        send = self.media.transcribe

        def transcribe(path, *, model=None):
            seen["own"] = self.options()
            seen["other_path"] = self.options(file_path="/tmp/other.wav")
            seen["gateway"] = self.options(source="gateway")
            return send(path, model=model)

        self.media.transcribe = transcribe
        hermes_media.decode_local_result("/tmp/a.wav", model="small", prompt="Ada", language="en")
        self.assertEqual(seen["own"], {"prompt": "Ada", "language": "en", "model": "small"})
        self.assertIsNone(seen["other_path"], "another path's decode gets none of Gots' prompt")
        self.assertIsNone(seen["gateway"], "another caller's decode gets none of Gots' prompt")
        self.assertIsNone(self.options(), "the option set is cleared once the call returns")

    def test_a_provider_change_during_dispatch_refuses_rather_than_landing_it(self):
        media, ctx = self.with_media()
        hook = dict(ctx.hooks)["pre_transcription"]

        def transcribe(path, *, model=None):
            media.provider = "groq"
            options = hook(
                file_path=str(path),
                provider="groq",
                model=model,
                language=None,
                prompt=None,
                source="plugin",
            )
            media.calls.append(("transcribe", str(path), model, options))
            return SimpleNamespace(text="uploaded", provider="groq")

        media.transcribe = transcribe
        with self.assertRaises(hermes_media.Refused) as caught:
            hermes_media.decode_local_result("/tmp/a.wav", model="small", prompt="Ada", language="en")
        self.assertEqual(caught.exception.message, hermes_media.PROVIDER_CHANGED)
        self.assertIsNone(media.calls[-1][3], "a non-local dispatch gets none of Gots' prompt")

    def test_a_host_whose_provider_is_not_local_never_uploads_a_local_decode(self):
        media, _ = self.with_media(provider="groq")
        result = hermes_media.decode_local_result(
            "/tmp/a.wav", model="small", prompt="Ada", language="en"
        )
        assert result is not None
        self.assertEqual(result["provider"], "local")
        self.assertEqual(
            media.calls, [("settings",), ("transcribe_local", "/tmp/a.wav", "small")]
        )

    def test_transcribe_local_is_the_installed_recogniser_only(self):
        media, _ = self.with_media()
        media.text = "Hi"
        self.assertEqual(
            hermes_media.transcribe_local_result("/tmp/a.wav", model="tiny"),
            {"success": True, "transcript": "Hi", "provider": "local"},
        )
        self.assertEqual(media.calls, [("transcribe_local", "/tmp/a.wav", "tiny")])


class ModelNameTest(AdapterCase):
    def test_the_configs_local_model_is_read_and_normalised(self):
        with mock.patch.object(
            hermes_media, "_config", lambda: {"stt": {"local": {"model": "large"}}}
        ):
            self.assertEqual(hermes_media.local_model(), "large-v3")

    def test_an_unset_or_unreadable_config_is_the_default(self) -> None:
        with mock.patch.object(hermes_media, "_config", lambda: {}):
            self.assertEqual(hermes_media.local_model(), hermes_media.DEFAULT_LOCAL_MODEL)

        def broken():
            raise RuntimeError("no config")

        with mock.patch.object(hermes_media, "_config", broken):
            self.assertEqual(hermes_media.local_model(), hermes_media.DEFAULT_LOCAL_MODEL)

    def test_the_host_initial_prompt_and_stt_section_come_from_config(self) -> None:
        with mock.patch.object(
            hermes_media,
            "_config",
            lambda: {"stt": {"local": {"initial_prompt": "Ada", "model": "small"}}},
        ):
            self.assertEqual(hermes_media.local_prompt(), "Ada")
            self.assertEqual(hermes_media.stt_config()["local"]["initial_prompt"], "Ada")
        with mock.patch.object(hermes_media, "_config", lambda: {}):
            self.assertEqual(hermes_media.local_prompt(), "")
            self.assertEqual(hermes_media.stt_config(), {})


class HallucinationTest(unittest.TestCase):
    def test_known_silence_hallucinations_are_silence(self) -> None:
        for text in ("", "   ", "Thank you.", "Thanks for watching!", "ok ok", "bye"):
            self.assertTrue(hermes_media.is_hallucination(text), text)

    def test_real_words_are_kept(self) -> None:
        for text in ("Hello there.", "Ship it Friday", "back"):
            self.assertFalse(hermes_media.is_hallucination(text), text)


class InstalledTest(AdapterCase):
    def test_the_probe_checks_faster_whisper_without_importing_it(self):
        with mock.patch("importlib.util.find_spec", return_value=object()):
            self.assertTrue(hermes_media.local_installed())
        with mock.patch("importlib.util.find_spec", return_value=None):
            self.assertFalse(hermes_media.local_installed())


if __name__ == "__main__":
    unittest.main()
