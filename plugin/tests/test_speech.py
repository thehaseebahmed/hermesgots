"""Tests for the host's speech model and the model a dictation's cleanup runs on (``plugin/speech.py``).

The host's config and the model load are scripted, so these assert the promises a pick rests on: the
list says each model's size, which the host already has and which is in play, and the speed on it is
the host's own measurement where there is one and nothing where there isn't (ADR 0075); a pick
writes the one key and a refusal leaves the old model in place; a model that won't load falls back
to the model that last did, with a warning, and never becomes the model in play itself; and the
cleanup model is gated on the host's model-override permission, read per request, and kept
across a restart. No faster-whisper, no network.
"""

from __future__ import annotations

import asyncio
import json
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

import plugin
from plugin import speech, speech_probe
from plugin.store import put_setting
from plugin.tests._helpers import (
    FakeWeb,
    RouteAdapter,
    probe_record,
    route,
    temp_hermes_home,
    wire,
)

# Hermes's own ``DEFAULT_CONFIG["stt"]``, as the read is answered from: every key the page draws.
DEFAULTS = {
    "enabled": True,
    "echo_transcripts": True,
    "language": "en",
    "streaming": False,
    "cloud_trim_silence": True,
    "cloud_trim_threshold_db": -40,
    "cloud_trim_keep_ms": 300,
    "local": {
        "model": "base",
        "language": "",
        "initial_prompt": "",
        "vad": True,
        "vad_min_silence_ms": 500,
        "no_speech_prob_threshold": 0.6,
        "logprob_threshold": -1.0,
        "unload_after_idle_seconds": 0,
    },
    "groq": {"model": "whisper-large-v3-turbo", "language": ""},
    "openai": {
        "model": "whisper-1",
        "streaming_model": "gpt-live-transcribe",
        "language": "",
        "timeout": 60,
        "max_retries": 1,
    },
    "mistral": {"model": "voxtral-mini-latest", "language": ""},
    "xai": {"model": "", "language": ""},
    "elevenlabs": {
        "model_id": "scribe_v2",
        "language_code": "",
        "tag_audio_events": False,
        "diarize": False,
    },
    "deepinfra": {"model": ""},
    "gemini": {"model": "gemini-transcribe-1", "language": "", "mode": "verbatim"},
}

# Hermes's ``STT_MODEL_CATALOG``: DeepInfra has none, which is what keeps its page unlisted.
CATALOGUES = {
    "local": ["base", "tiny", "small", "medium", "large-v3", "turbo"],
    "groq": ["whisper-large-v3-turbo"],
    "openai": ["whisper-1", "gpt-4o-transcribe"],
    "mistral": ["voxtral-mini-latest"],
    "xai": ["grok-voice-transcribe-2.0"],
    "elevenlabs": ["scribe_v2", "scribe_v1"],
    "gemini": ["gemini-transcribe-1"],
}


def stt(model="base", **extra):
    return {"enabled": True, "local": {"model": model, **extra}}


class Host:

    def __init__(self, section=None):
        self.section = stt() if section is None else section
        self.writes = []
        self.fail = None

    def __enter__(self):
        self._stt = mock.patch.object(speech, "_stt", lambda path, strict=False: dict(self.section))
        self._write = mock.patch.object(speech, "_write_stt", self._save)
        self._roots = mock.patch.object(speech, "cache_roots", lambda section: [Path("/nowhere")])
        self._stt.start()
        self._write.start()
        self._roots.start()
        return self

    def _save(self, path, section):
        if self.fail is not None:
            raise self.fail
        self.writes.append(section)
        self.section = section

    def __exit__(self, *rest):
        self._roots.stop()
        self._write.stop()
        self._stt.stop()
        return False


class TempStore(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / "gots.db"
        self.config = Path(self.tmp.name) / "config.yaml"


class CatalogueTest(unittest.TestCase):
    def test_every_model_carries_a_size(self) -> None:
        for entry in speech.catalogue():
            self.assertIsInstance(entry["size_mb"], int, entry["name"])
            self.assertGreater(entry["size_mb"], 0)

    def test_the_catalogue_carries_no_speed_nobody_timed(self) -> None:
        for entry in speech.catalogue():
            self.assertNotIn("speed", entry, entry["name"])
            self.assertNotIn("slow_on_cpu", entry, entry["name"])

    def test_a_name_hermes_resolves_is_saved_as_the_model_it_means(self) -> None:
        self.assertEqual(speech.clean_model(" large "), "large-v3")
        self.assertEqual(speech.clean_model("Turbo"), "large-v3-turbo")
        self.assertEqual(speech.clean_model("base"), "base")

    def test_an_unknown_or_empty_model_is_refused_with_its_name(self) -> None:
        for value in ("", "   ", None, 3, "enormous"):
            with self.assertRaises(ValueError):
                speech.clean_model(value)
        with self.assertRaisesRegex(ValueError, "enormous"):
            speech.clean_model("enormous")


class ReadTest(TempStore):
    def test_the_pick_and_the_list_it_is_chosen_from(self) -> None:
        with Host(stt("small")):
            payload = speech.read(self.config, self.path, {"model": True, "provider": True})
        self.assertEqual(payload["model"], "small")
        rows = {row["name"]: row for row in payload["models"]}
        self.assertTrue(rows["small"]["in_use"])
        self.assertFalse(rows["base"]["in_use"])
        self.assertEqual(rows["base"]["size_mb"], 145)
        self.assertIsNone(rows["base"]["measured"], "no measurement is no number, never a guess")
        self.assertIsNone(rows["base"]["keeps_up"])
        self.assertFalse(rows["base"]["recommended"])
        self.assertEqual(len(rows), len(speech.names()))

    def test_the_host_s_own_cache_says_which_models_it_has(self) -> None:
        with tempfile.TemporaryDirectory() as root:
            (Path(root) / "models--Systran--faster-whisper-small").mkdir()
            with Host(stt("small")):
                with mock.patch.object(speech, "cache_roots", lambda section: [Path(root)]):
                    payload = speech.read(self.config, self.path, {})
        rows = {row["name"]: row for row in payload["models"]}
        self.assertTrue(rows["small"]["downloaded"])
        self.assertFalse(rows["base"]["downloaded"])

    def test_a_pick_the_host_does_not_have_reports_that_it_will_download(self) -> None:
        with Host(stt("small")):
            payload = speech.read(self.config, self.path, {})
        rows = {row["name"]: row for row in payload["models"]}
        self.assertFalse(rows["small"]["downloaded"])
        self.assertTrue(rows["small"]["downloading"], "the next take downloads it")
        self.assertFalse(rows["base"]["downloading"])

    def test_the_read_carries_who_hears_a_take(self) -> None:
        who = {"name": "local", "backend": "local", "cloud": False}
        with Host(stt("small")), mock.patch.object(
            speech.dictation, "heard_by_config", return_value=who
        ):
            payload = speech.read(self.config, self.path, {})
        self.assertEqual(payload["provider"], who, "the page draws the same answer the mic reads")

    def test_a_hand_written_model_is_still_named_as_the_one_in_use(self) -> None:
        with Host(stt("my-own-whisper")):
            payload = speech.read(self.config, self.path, {})
        rows = payload["models"]
        self.assertEqual(rows[0]["name"], "my-own-whisper")
        self.assertTrue(rows[0]["in_use"])
        self.assertIsNone(rows[0]["size_mb"])

    def test_the_default_is_what_the_host_hears_on_with_nothing_set(self) -> None:
        with Host({}):
            payload = speech.read(self.config, self.path, {})
        self.assertEqual(payload["model"], speech.DEFAULT_MODEL)
        self.assertTrue({row["name"] for row in payload["models"] if row["in_use"]})


class MeasurementTest(TempStore):
    """What a row draws of this host's own measurement (``speech_probe.py``, ADR 0075)."""

    def read_with(self, record=None):
        """The tab's read, over a cache holding two models and whatever measurement ``record`` is."""
        if record is not None:
            put_setting(self.path, speech_probe.KEY, record)
        root = Path(self.tmp.name) / "hub"
        (root / "models--Systran--faster-whisper-base").mkdir(parents=True)
        (root / "models--Systran--faster-whisper-small").mkdir(parents=True)
        with Host(stt("base")), mock.patch.object(speech, "cache_roots", lambda section: [root]):
            payload = speech.read(self.config, self.path, {})
        return payload, {row["name"]: row for row in payload["models"]}

    def test_a_measured_row_states_its_factor_and_an_unmeasured_row_states_nothing(self) -> None:
        payload, rows = self.read_with(probe_record({"base": 9.0, "small": 3.1}))
        self.assertEqual(rows["base"]["measured"]["realtime"], 9.0)
        self.assertTrue(rows["base"]["keeps_up"])
        self.assertEqual(rows["small"]["measured"]["realtime"], 3.1)
        self.assertIsNone(rows["tiny"]["measured"], "a row nobody measured carries no number")
        self.assertIsNone(rows["tiny"]["keeps_up"], "and none is inferred from the catalogue")
        self.assertEqual(payload["probe"]["measured"], 2)
        self.assertFalse(payload["probe"]["owed"])

    def test_exactly_one_row_is_named_as_recommended(self) -> None:
        _, rows = self.read_with(probe_record({"base": 9.0, "small": 3.1}))
        recommended = [name for name, row in rows.items() if row["recommended"]]
        self.assertEqual(recommended, ["small"], "the heaviest measured row that keeps up")

    def test_a_model_that_cannot_keep_up_is_said_to_be_too_slow_for_this_host(self) -> None:
        _, rows = self.read_with(probe_record({"base": 0.6, "small": 0.4}))
        self.assertFalse(rows["base"]["keeps_up"])
        self.assertEqual(
            [name for name, row in rows.items() if row["recommended"]],
            ["base"],
            "where none keeps up the fastest is the best this host can do",
        )

    def test_a_measurement_from_another_machine_is_drawn_as_nobody_s(self) -> None:
        elsewhere = {**speech_probe.machine(), "name": "somebody-elses-laptop"}
        payload, rows = self.read_with(probe_record({"base": 40.0}, host=elsewhere))
        self.assertTrue(all(row["measured"] is None for row in rows.values()), "not this host's number")
        self.assertFalse(any(row["recommended"] for row in rows.values()))
        self.assertTrue(payload["probe"]["owed"], "the host is owed one of its own")
        self.assertEqual(payload["probe"]["elsewhere"]["name"], "somebody-elses-laptop")

    def test_a_host_that_never_measured_says_one_is_owed(self) -> None:
        payload, rows = self.read_with()
        self.assertTrue(payload["probe"]["owed"])
        self.assertEqual(payload["probe"]["measured"], 0)
        self.assertTrue(all(row["measured"] is None for row in rows.values()))

    def test_a_probe_hears_only_the_models_this_host_has_not_measured(self) -> None:
        put_setting(self.path, speech_probe.KEY, probe_record({"base": 9.4}))
        root = Path(self.tmp.name) / "hub"
        (root / "models--Systran--faster-whisper-base").mkdir(parents=True)
        (root / "models--Systran--faster-whisper-small").mkdir(parents=True)
        with Host(stt("base")), mock.patch.object(speech, "cache_roots", lambda section: [root]), \
                mock.patch.object(speech_probe, "measure") as heard:
            speech.probe(self.config, self.path, {})
        self.assertEqual(heard.call_args.args[1], ["small"], "only what the record does not speak for")
        self.assertEqual(heard.call_args.kwargs["keep"]["base"]["realtime"], 9.4)

    def test_a_probe_answers_the_whole_page_the_read_does(self) -> None:
        put_setting(self.path, speech_probe.KEY, probe_record({"base": 9.4}))
        root = Path(self.tmp.name) / "hub"
        (root / "models--Systran--faster-whisper-base").mkdir(parents=True)
        with SttHost({"enabled": True, "local": {"model": "base"}}), \
                mock.patch.object(speech, "cache_roots", lambda section: [root]), \
                mock.patch.object(speech_probe, "measure"):
            payload = speech.probe(self.config, self.path, {})
        self.assertIn("stt", payload, "an answer without the page's own rows would blank them")

    def test_a_probe_with_nothing_new_to_hear_measures_nothing(self) -> None:
        put_setting(self.path, speech_probe.KEY, probe_record({"base": 9.4, "small": 3.2}))
        root = Path(self.tmp.name) / "hub"
        (root / "models--Systran--faster-whisper-base").mkdir(parents=True)
        (root / "models--Systran--faster-whisper-small").mkdir(parents=True)
        with Host(stt("base")), mock.patch.object(speech, "cache_roots", lambda section: [root]), \
                mock.patch.object(speech_probe, "measure") as heard:
            payload = speech.probe(self.config, self.path, {})
        heard.assert_not_called()
        self.assertFalse(payload["probe"]["owed"])


class SetModelTest(TempStore):
    def test_a_pick_writes_the_host_s_speech_model_and_nothing_else(self) -> None:
        with Host(stt("base", device="cpu", compute_type="int8")) as host:
            saved = speech.set_model(self.config, "small")
        self.assertEqual(saved, "small")
        self.assertEqual(host.section["local"]["model"], "small")
        self.assertEqual(host.section["local"]["device"], "cpu")
        self.assertEqual(host.section["local"]["compute_type"], "int8")
        self.assertTrue(host.section["enabled"])
        self.assertEqual(host.writes[0]["local"]["model"], "small")

    def test_a_model_the_host_does_not_have_keeps_every_other_key(self) -> None:
        other = {"enabled": True, "provider": "local", "local": {"model": "base", "language": "en"}}
        with Host(other) as host:
            speech.set_model(self.config, "small")
        self.assertEqual(host.section["enabled"], True)
        self.assertEqual(host.section["provider"], "local")
        self.assertEqual(host.section["local"], {"model": "small", "language": "en"})

    def test_a_refused_name_writes_nothing_and_leaves_the_old_model(self) -> None:
        with Host(stt("base")) as host:
            with self.assertRaises(ValueError):
                speech.set_model(self.config, "enormous")
        self.assertEqual(host.writes, [])
        self.assertEqual(host.section["local"]["model"], "base")

    def test_a_write_the_host_refuses_leaves_the_old_model_in_place(self) -> None:
        with Host(stt("base")) as host:
            host.fail = OSError("config.yaml is read-only")
            with self.assertRaisesRegex(OSError, "read-only"):
                speech.set_model(self.config, "small")
        self.assertEqual(host.writes, [])
        self.assertEqual(host.section["local"]["model"], "base")

    def test_a_file_the_host_could_not_read_is_never_written_over(self) -> None:
        write = mock.Mock()
        with mock.patch.object(speech, "_stt", side_effect=ImportError("no gateway")), \
                mock.patch.object(speech, "_write_stt", write):
            with self.assertRaises(ImportError):
                speech.set_model(self.config, "small")
        write.assert_not_called()

    def test_choosing_the_model_already_in_place_writes_nothing(self) -> None:
        with Host(stt("small")) as host:
            self.assertEqual(speech.set_model(self.config, "small"), "small")
        self.assertEqual(host.writes, [])


class CleanupTest(TempStore):
    allowed = {"model": True, "provider": True}
    denied = {"model": False, "provider": False}

    def test_a_pick_is_stored_with_the_bot_and_read_back(self) -> None:
        saved = speech.set_cleanup(self.path, {"provider": "acme", "model": "fast"}, self.allowed)
        self.assertEqual(saved, {"provider": "acme", "model": "fast"})
        self.assertEqual(speech.read_cleanup(self.path), {"provider": "acme", "model": "fast"})

    def test_a_pick_is_cleared_back_to_the_bot_s_own_model(self) -> None:
        speech.set_cleanup(self.path, {"provider": "acme", "model": "fast"}, self.allowed)
        self.assertIsNone(speech.set_cleanup(self.path, None, self.allowed))
        self.assertIsNone(speech.read_cleanup(self.path))

    def test_the_permission_gates_the_pick_and_says_why_not(self) -> None:
        with self.assertRaises(speech.Withheld) as caught:
            speech.set_cleanup(self.path, {"provider": "acme", "model": "fast"}, self.denied)
        self.assertIn("model", str(caught.exception).lower())
        self.assertIsNone(speech.read_cleanup(self.path), "a withheld pick stores nothing")
        state = speech.cleanup_state(self.path, self.denied)
        self.assertFalse(state["allowed"])
        self.assertIn("hermes plugins enable gots", state["reason"])

    def test_a_pick_needs_both_halves_of_the_permission(self) -> None:
        with self.assertRaises(speech.Withheld):
            speech.set_cleanup(self.path, {"provider": "acme", "model": "fast"}, {"model": True, "provider": False})

    def test_a_stored_pick_is_ignored_where_the_permission_was_taken_back(self) -> None:
        speech.set_cleanup(self.path, {"provider": "acme", "model": "fast"}, self.allowed)
        self.assertEqual(speech.applied_cleanup(self.path, self.allowed)["model"], "fast")
        self.assertIsNone(speech.applied_cleanup(self.path, self.denied))

    def test_a_pick_a_take_was_started_with_is_what_the_next_one_reads(self) -> None:
        self.assertIsNone(speech.applied_cleanup(self.path, self.allowed))
        speech.set_cleanup(self.path, {"provider": "acme", "model": "fast"}, self.allowed)
        self.assertEqual(speech.applied_cleanup(self.path, self.allowed), {"provider": "acme", "model": "fast"})

    def test_a_pick_the_host_would_refuse_writes_nothing(self) -> None:
        with Host(stt("base")):
            with mock.patch.object(speech, "_main_config", lambda path: {}):
                with mock.patch("plugin.host_model.check_pick", side_effect=ValueError("no such provider")):
                    with self.assertRaisesRegex(ValueError, "no such provider"):
                        speech.set_cleanup(
                            self.path, {"provider": "acme", "model": "fast"}, self.allowed, self.config
                        )
        self.assertIsNone(speech.read_cleanup(self.path))

    def test_a_pick_the_bot_already_holds_is_not_checked_again(self) -> None:
        speech.set_cleanup(self.path, {"provider": "acme", "model": "fast"}, self.allowed)
        with mock.patch("plugin.host_model.check_pick", side_effect=AssertionError("probed again")):
            same = speech.set_cleanup(
                self.path, {"provider": "acme", "model": "fast"}, self.allowed, self.config
            )
        self.assertEqual(same, {"provider": "acme", "model": "fast"})


class LevelTest(TempStore):
    allowed = {"model": True, "provider": True}

    def test_a_bot_that_has_never_picked_cleans_at_light(self) -> None:
        self.assertEqual(speech.read_level(self.path), "light")
        self.assertEqual(speech.cleanup_state(self.path, self.allowed)["level"], "light")

    def test_a_level_is_stored_with_the_bot_and_read_back(self) -> None:
        self.assertEqual(speech.set_level(self.path, "High"), "high")
        self.assertEqual(speech.read_level(self.path), "high")
        self.assertEqual(speech.set_level(self.path, " none "), "none")
        self.assertEqual(speech.read_level(self.path), "none")

    def test_a_level_that_is_not_one_is_refused_and_stores_nothing(self) -> None:
        for value in ("loud", "", 7, None):
            with self.assertRaises(ValueError):
                speech.set_level(self.path, value)
        self.assertEqual(speech.read_level(self.path), "light")

    def test_a_level_stored_as_something_else_reads_as_the_default(self) -> None:
        put_setting(self.path, speech.LEVEL_KEY, "Loud")
        self.assertEqual(speech.read_level(self.path), "light")

    def test_the_read_carries_the_level_beside_the_model(self) -> None:
        with Host(stt("base")):
            payload = speech.read(self.config, self.path, self.allowed)
        self.assertEqual(payload["cleanup"]["level"], "light")
        self.assertNotIn(
            "hearing", payload, "a take is always prompted, so nothing reads back a switch for it"
        )


def _mask_secret(value: str) -> str:
    """Hermes's ``agent.redact.mask_secret``, in the shape the screens draw: four, an elision, four."""
    text = str(value)
    return f"{text[:4]}...{text[-4:]}" if len(text) > 8 else "***"


class SttHost:
    """The host modules ``speech.stt_settings`` and ``set_stt_value`` reach for, scripted.

    ``defaults`` is Hermes's ``DEFAULT_CONFIG["stt"]``, ``catalogues`` its ``STT_MODEL_CATALOG``,
    ``resolved`` what its own resolver answers, and ``keys`` which provider variables the host
    holds. The writer applies a dotted path the way Hermes's round-trip writer does — one path in,
    a value set or a key removed — so a test can show what a page's write leaves beside it.
    """

    def __init__(
        self,
        section=None,
        defaults=None,
        catalogues=None,
        resolved="local",
        keys=None,
    ):
        self.section = {} if section is None else section
        self.defaults = DEFAULTS if defaults is None else defaults
        self.catalogues = CATALOGUES if catalogues is None else catalogues
        self.resolved = resolved
        self.keys = keys if keys is not None else {}
        self.writes = []

    def __enter__(self):
        self._stt = mock.patch.object(speech, "_stt", lambda path, strict=False: dict(self.section))
        self._stt.start()
        self._modules = mock.patch.dict(sys.modules, self._host_modules())
        self._modules.start()
        return self

    def __exit__(self, *rest):
        self._modules.stop()
        self._stt.stop()
        return False

    def _host_modules(self):
        defaults = types.ModuleType("hermes_cli.config_defaults")
        defaults.DEFAULT_CONFIG = {"stt": self.defaults}
        common = types.ModuleType("speech.transcription.settings")
        common.STT_MODEL_CATALOG = self.catalogues
        transcriber = types.ModuleType("speech.transcription.transcriber")
        transcriber._get_provider = lambda section: self.resolved
        pool = types.ModuleType("agent.credential_pool")
        pool.get_env_prefer_dotenv = lambda name: self.keys.get(name, "")
        # Hermes's own mask, which a provider's row carries now that a bot's profile draws it: the
        # first four and last four characters, and `***` under that function's floor.
        redact = types.ModuleType("agent.redact")
        redact.mask_secret = _mask_secret
        utils = types.ModuleType("utils")
        utils.atomic_roundtrip_yaml_update = self._write
        return {
            "hermes_cli": types.ModuleType("hermes_cli"),
            "hermes_cli.config_defaults": defaults,
            "tools": types.ModuleType("tools"),
            "speech": types.ModuleType("speech"),
            "speech.transcription": types.ModuleType("speech.transcription"),
            "speech.transcription.settings": common,
            "speech.transcription.transcriber": transcriber,
            "tools.transcription_tools": transcriber,
            "agent": types.ModuleType("agent"),
            "agent.credential_pool": pool,
            "agent.redact": redact,
            "utils": utils,
        }

    def _write(self, path, key, value):
        self.writes.append((key, value))
        # The whole file is the config; only its ``stt`` section is this harness's dict.
        keys = key.split(".")
        if keys[0] != "stt":
            raise AssertionError(f"a write outside the stt section: {key}")
        target = self.section
        for name in keys[1:-1]:
            target = target.setdefault(name, {})
        if value is None:
            target.pop(keys[-1], None)
        else:
            target[keys[-1]] = value


class ProviderModelTest(unittest.TestCase):
    """The model a provider transcribes with, as ``speech.provider_model`` names it (ADR 0082)."""

    def model(self, provider, section, defaults=DEFAULTS):
        with mock.patch.object(speech, "_defaults", lambda: defaults):
            return speech.provider_model(provider, section)

    def test_a_written_model_is_the_one_the_provider_is_asked_for(self) -> None:
        self.assertEqual(
            self.model("groq", {"local": {"model": "small"}, "groq": {"model": "whisper-large-v3"}}),
            "whisper-large-v3",
            "the provider's own setting, never the local model's name",
        )

    def test_an_unwritten_model_falls_back_to_hermes_default(self) -> None:
        self.assertEqual(
            self.model("groq", {"groq": {"language": "en"}}),
            DEFAULTS["groq"]["model"],
            "a bot that never picked a model is on the host's own",
        )

    def test_elevenlabs_holds_its_model_under_model_id(self) -> None:
        self.assertEqual(
            self.model("elevenlabs", {"elevenlabs": {"model_id": "scribe_v1"}}), "scribe_v1"
        )
        self.assertEqual(
            self.model("elevenlabs", {"elevenlabs": {"model_id": ""}}),
            DEFAULTS["elevenlabs"]["model_id"],
            "a blank pick reads as no pick, so the default answers",
        )
        self.assertEqual(
            self.model("elevenlabs", {"elevenlabs": {"model": "scribe_v1"}}),
            DEFAULTS["elevenlabs"]["model_id"],
            "the key it does not spell its model with is not read",
        )

    def test_a_default_that_is_blank_names_no_model(self) -> None:
        self.assertEqual(self.model("xai", {"xai": {"language": "en"}}), "")
        self.assertEqual(self.model("deepinfra", {}), "", "a typed name nobody wrote is no model")

    def test_a_provider_the_defaults_do_not_declare_names_no_model(self) -> None:
        self.assertEqual(self.model("mine", {"mine": {"language": "en"}}), "")
        self.assertEqual(self.model("groq", {}, defaults={}), "", "a host shipping no defaults")
        with mock.patch.object(speech, "_defaults", side_effect=ImportError("no stt defaults")):
            self.assertEqual(speech.provider_model("groq", {"groq": {"language": "en"}}), "")

    def test_a_written_model_is_answered_without_the_hosts_defaults(self) -> None:
        with mock.patch.object(speech, "_defaults", side_effect=ImportError("no stt defaults")):
            self.assertEqual(
                speech.provider_model("groq", {"groq": {"model": "whisper-large-v3"}}),
                "whisper-large-v3",
                "what the config states is known whatever the host ships",
            )


class SttReadTest(TempStore):
    def test_the_read_answers_the_page_in_one_block(self) -> None:
        section = {"enabled": True, "language": "es", "local": {"model": "small"}}
        with SttHost(section):
            block = speech.stt_settings(self.config)
        self.assertEqual(block["values"]["stt.language"], "es", "an explicit value is read")
        self.assertEqual(block["values"]["stt.local.model"], "small")
        self.assertNotIn("stt.provider", block["values"], "an absent pick is absent, not a value")
        self.assertEqual(block["defaults"]["stt.language"], "en", "the default rides beside it")
        self.assertEqual(block["provider"], {"name": "local", "reason": None, "explicit": None})
        self.assertEqual(
            [row["name"] for row in block["providers"]],
            ["groq", "openai", "mistral", "xai", "elevenlabs", "deepinfra", "gemini"],
            "the pages this screen draws: every provider but local, in the host's own order",
        )
        self.assertEqual(
            [row["name"] for row in block["choices"]],
            ["local", "groq", "openai", "mistral", "xai", "elevenlabs", "deepinfra", "gemini"],
            "the Provider pick: local first, then the same providers",
        )
        self.assertNotIn(
            "key_set", block["choices"][0], "local needs no key, so it carries no verdict about one"
        )
        self.assertEqual(block["models"]["groq"], ["whisper-large-v3-turbo"], "the catalogues too")

    def test_the_speech_read_carries_eleven_labs_model_catalogue(self) -> None:
        with SttHost({}, keys={"ELEVENLABS_API_KEY": "sk-eleven-key"}):
            block = speech.stt_settings(self.config)
        self.assertEqual(
            block["models"]["elevenlabs"],
            ["scribe_v2", "scribe_v1"],
            "ElevenLabs offers the models Hermes ships for it once the host holds its key",
        )
        choice = next(row for row in block["choices"] if row["name"] == "elevenlabs")
        self.assertIs(choice["key_set"], True, "the key makes the provider selectable")

    def test_the_one_read_carries_the_page(self) -> None:
        """The tab's read answers its own rows and the page's, from one read of the file."""
        section = {"enabled": True, "language": "es", "local": {"model": "small"}}
        with SttHost(section):
            both = speech.read(self.config, self.path, {}, with_stt=True)
            plain = speech.read(self.config, self.path, {})
        self.assertEqual(both["model"], "small", "the tab's own rows are still there")
        self.assertEqual(both["stt"]["values"]["stt.language"], "es", "and the page's beside them")
        self.assertNotIn("stt", plain, "a caller that asks for the old rows alone gets no block")

    def test_a_host_with_no_defaults_answers_its_old_rows(self) -> None:
        with SttHost({}, defaults={}):
            payload = speech.read(self.config, self.path, {}, with_stt=True)
        self.assertNotIn("stt", payload, "no defaults is the feature absent, not a failed read")

    def test_only_the_keys_the_page_carries_are_read(self) -> None:
        section = {
            "local": {"model": "base", "device": "cuda", "compute_type": "int8"},
            "openai": {"api_key": "sk-not-for-a-phone", "base_url": "http://mine"},
            "providers": {"mine": {"command": "hear"}},
        }
        with SttHost(section):
            block = speech.stt_settings(self.config)
        self.assertNotIn("stt.local.device", block["values"], "a key the schema doesn't declare")
        self.assertNotIn("stt.openai.api_key", block["values"], "never a secret")
        self.assertNotIn("stt.openai.base_url", block["values"], "never a URL")
        self.assertNotIn("base_url", json.dumps(block["defaults"]), "the defaults carry none either")

    def test_a_provider_pick_is_read_with_what_it_resolves_to(self) -> None:
        section = {"provider": "groq"}
        with SttHost(section, resolved="groq"):
            block = speech.stt_settings(self.config)
        self.assertEqual(block["provider"]["explicit"], "groq")
        self.assertEqual(block["provider"]["name"], "groq")
        self.assertIsNone(block["provider"]["reason"])

    def test_nothing_usable_is_said_in_the_host_s_words(self) -> None:
        with SttHost({}, resolved="none"):
            self.assertEqual(
                speech.stt_settings(self.config)["provider"],
                {"name": "none", "reason": speech.NOTHING_USABLE, "explicit": None},
            )
        with SttHost({"enabled": False}, resolved="none"):
            self.assertEqual(
                speech.stt_settings(self.config)["provider"]["reason"],
                speech.TURNED_OFF,
                "a host turned off says that, not that it has no backend",
            )

    def test_the_pick_keeps_a_route_it_has_no_page_for(self) -> None:
        with SttHost({"provider": "local_command", "local": {"model": "small"}},
                     resolved="local_command"):
            block = speech.stt_settings(self.config)
        self.assertEqual(
            [row["name"] for row in block["choices"]],
            ["local", "groq", "openai", "mistral", "xai", "elevenlabs", "deepinfra", "gemini", "local_command"],
            "a bot pinned to a route this page draws no row for can still see, and change, that pick",
        )
        self.assertNotIn(
            "local_command",
            [row["name"] for row in block["providers"]],
            "and the rows it draws nothing for are unchanged",
        )

    def test_a_provider_is_reported_by_presence_and_never_by_value(self) -> None:
        secret = "gsk_the-website-never-holds-this"
        with SttHost({}, keys={"GROQ_API_KEY": secret, "ELEVENLABS_API_KEY": ""}):
            block = speech.stt_settings(self.config)
        rows = {row["name"]: row for row in block["providers"]}
        self.assertIs(rows["groq"]["key_set"], True, "a boolean, not the key")
        self.assertIs(rows["elevenlabs"]["key_set"], False, "a provider with no key says so")
        self.assertIs(rows["deepinfra"]["key_set"], False)
        self.assertNotIn(secret, json.dumps(block), "the value is never anywhere in the answer")

    def test_one_credential_read_answers_every_provider(self) -> None:
        # The rows and the pick both ask whether a key is set, and each name used to cost its own
        # import of the host's env read: one per read answers every provider, both lists included.
        with SttHost({}, keys={"GROQ_API_KEY": "gsk_live_never_shown"}):
            with mock.patch.object(
                speech.credentials, "env_lookup", wraps=speech.credentials.env_lookup
            ) as asked:
                block = speech.stt_settings(self.config)
        self.assertEqual(asked.call_count, 1, "one lookup for the whole read, not one per provider")
        rows = {row["name"]: row for row in block["providers"]}
        self.assertIs(rows["groq"]["key_set"], True, "and the answer is still the host's own")

    def test_every_provider_the_host_declares_has_a_key_variable(self) -> None:
        providers = [name for name, block in DEFAULTS.items() if isinstance(block, dict) and name != "local"]
        missing = [name for name in providers if name not in speech.credentials.KEY_ENV]
        self.assertEqual(
            missing,
            [],
            "a provider Hermes adds without a key variable reads as keyful and can never be checked",
        )

    def test_gemini_is_keyed_by_either_of_its_variables(self) -> None:
        with SttHost({}, keys={"GOOGLE_API_KEY": "google-key-value"}):
            block = speech.stt_settings(self.config)
        rows = {row["name"]: row for row in block["providers"]}
        self.assertIs(rows["gemini"]["key_set"], True, "Hermes reads GOOGLE_API_KEY too")
        self.assertEqual(rows["gemini"]["masked"], "goog...alue", "the mask of the variable holding it")
        self.assertEqual(rows["gemini"]["env"], "GEMINI_API_KEY", "the variable a write goes to")

    def test_a_host_that_declares_no_defaults_has_no_page(self) -> None:
        with SttHost({}, defaults={}):
            self.assertFalse(speech.stt_available(), "the feature is absent, not broken")
            with self.assertRaises(ImportError):
                speech.stt_settings(self.config)

    def test_no_resolver_asked_means_no_provider_named(self) -> None:
        with SttHost({}):
            with mock.patch.dict(
                sys.modules,
                {"speech.transcription.transcriber": None, "tools.transcription_tools": None},
            ):
                block = speech.stt_settings(self.config)
        self.assertEqual(block["provider"], {"name": "", "reason": None, "explicit": None})


class SttWriteTest(TempStore):
    def test_one_key_is_written_and_its_siblings_stay(self) -> None:
        section = {
            "enabled": True,
            "local": {"model": "base", "device": "cuda"},
            "providers": {"mine": {"command": "hear"}},
        }
        with SttHost(section) as host:
            speech.set_stt_value(self.config, "stt.local.vad", False)
        self.assertEqual(host.writes, [("stt.local.vad", False)], "one dotted path, one value")
        self.assertEqual(section["local"]["vad"], False)
        self.assertEqual(section["local"]["model"], "base", "the key beside it stays")
        self.assertEqual(section["local"]["device"], "cuda", "so does one the page doesn't draw")
        self.assertEqual(section["providers"], {"mine": {"command": "hear"}})

    def test_a_switch_can_be_turned_on_and_a_number_written(self) -> None:
        with SttHost({}) as host:
            speech.set_stt_value(self.config, "stt.streaming", True)
            speech.set_stt_value(self.config, "stt.local.vad_min_silence_ms", 750)
        self.assertEqual(
            host.writes, [("stt.streaming", True), ("stt.local.vad_min_silence_ms", 750)]
        )

    def test_clearing_a_key_removes_only_that_key(self) -> None:
        section = {"language": "es", "local": {"model": "base", "language": "es"}}
        with SttHost(section) as host:
            speech.set_stt_value(self.config, "stt.language", None)
        self.assertEqual(host.writes, [("stt.language", None)], "a reset writes a deletion")
        self.assertNotIn("language", section, "the key left the file")
        self.assertEqual(section["local"], {"model": "base", "language": "es"}, "the nested one stays")

    def test_the_provider_pick_is_written_and_cleared(self) -> None:
        with SttHost({}) as host:
            speech.set_stt_value(self.config, "stt.provider", " groq ")
            speech.set_stt_value(self.config, "stt.provider", None)
        self.assertEqual(host.writes, [("stt.provider", "groq"), ("stt.provider", None)])

    def test_an_unknown_key_is_refused_before_anything_is_written(self) -> None:
        with SttHost({}) as host:
            with self.assertRaisesRegex(ValueError, "isn't a speech setting"):
                speech.set_stt_value(self.config, "stt.local.device", "cuda")
        self.assertEqual(host.writes, [])

    def test_a_secret_or_a_url_is_never_writable(self) -> None:
        with SttHost({}) as host:
            for key in ("stt.openai.api_key", "stt.openai.base_url", "tts.enabled"):
                with self.assertRaises(ValueError):
                    speech.set_stt_value(self.config, key, "x")
        self.assertEqual(host.writes, [])

    def test_a_value_the_key_cannot_hold_is_refused(self) -> None:
        with SttHost({}) as host:
            for key, value in (
                ("stt.local.vad", "yes"),
                ("stt.local.vad_min_silence_ms", "soon"),
                ("stt.language", 3),
                ("stt.provider", ""),
            ):
                with self.assertRaises(ValueError, msg=key):
                    speech.set_stt_value(self.config, key, value)
        self.assertEqual(host.writes, [])

    def test_a_file_the_host_refuses_is_left_as_it_was(self) -> None:
        section = {"local": {"model": "base"}}
        refused = types.ModuleType("utils")
        refused.atomic_roundtrip_yaml_update = mock.Mock(
            side_effect=OSError("config.yaml is read-only")
        )
        with SttHost(section):
            with mock.patch.dict(sys.modules, {"utils": refused}):
                with self.assertRaisesRegex(OSError, "read-only"):
                    speech.set_stt_value(self.config, "stt.local.model", "small")
        self.assertEqual(section["local"]["model"], "base")

class SttKeyTest(TempStore):
    """A provider's API key, written and removed through Hermes's own credential lifecycle."""

    def _lifecycle(self, host):
        saved, removed = [], []
        module = types.ModuleType("hermes_cli.credential_lifecycle")

        def save(variable, value):
            saved.append((variable, value))
            host.keys[variable] = value

        def remove(variable):
            removed.append(variable)
            host.keys.pop(variable, None)

        module.save_provider_env_credential = save
        module.remove_provider_env_credential = remove
        common = types.ModuleType("hermes_cli.web_routers._common")
        common.is_redacted_credential_preview = lambda key: key.startswith("***")
        patch = mock.patch.dict(
            sys.modules,
            {
                "hermes_cli.credential_lifecycle": module,
                "hermes_cli.web_routers": types.ModuleType("hermes_cli.web_routers"),
                "hermes_cli.web_routers._common": common,
            },
        )
        patch.start()
        self.addCleanup(patch.stop)
        return saved, removed

    def test_a_key_is_written_to_the_providers_variable_and_the_block_says_set(self) -> None:
        with SttHost({}) as host:
            saved, _ = self._lifecycle(host)
            block = speech.write_key(self.config, "elevenlabs", "  sk-secret  ")
        self.assertEqual(saved, [("ELEVENLABS_API_KEY", "sk-secret")], "trimmed, to its own variable")
        rows = {row["name"]: row for row in block["providers"]}
        self.assertIs(rows["elevenlabs"]["key_set"], True)
        self.assertNotIn("sk-secret", json.dumps(block), "the key is never answered back")

    def test_a_key_is_removed_and_the_block_says_not_set(self) -> None:
        with SttHost({}, keys={"GROQ_API_KEY": "k"}) as host:
            _, removed = self._lifecycle(host)
            block = speech.remove_key(self.config, "groq")
        self.assertEqual(removed, ["GROQ_API_KEY"])
        rows = {row["name"]: row for row in block["providers"]}
        self.assertIs(rows["groq"]["key_set"], False)

    def test_gemini_writes_its_primary_variable_and_removal_clears_both(self) -> None:
        with SttHost({}) as host:
            saved, removed = self._lifecycle(host)
            speech.write_key(self.config, "gemini", "gem-key")
            host.keys["GOOGLE_API_KEY"] = "google-key"
            block = speech.remove_key(self.config, "gemini")
        self.assertEqual(saved, [("GEMINI_API_KEY", "gem-key")], "the primary variable is the one written")
        self.assertEqual(
            removed,
            ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
            "no variable Hermes reads the key from is left behind",
        )
        rows = {row["name"]: row for row in block["providers"]}
        self.assertIs(rows["gemini"]["key_set"], False)

    def test_a_mask_an_empty_key_and_an_unknown_provider_write_nothing(self) -> None:
        with SttHost({}) as host:
            saved, removed = self._lifecycle(host)
            for provider, key in (("groq", "***"), ("groq", "  "), ("mine", "k"), ("local", "k")):
                with self.assertRaises(ValueError, msg=(provider, key)):
                    speech.write_key(self.config, provider, key)
            with self.assertRaises(ValueError):
                speech.remove_key(self.config, "mine")
        self.assertEqual((saved, removed), ([], []))

    def test_a_line_break_is_refused_before_anything_is_asked_of_the_host(self) -> None:
        with SttHost({}) as host:
            saved, _ = self._lifecycle(host)
            with self.assertRaises(ValueError):
                speech.write_key(self.config, "groq", "a\nB=1")
        self.assertEqual(saved, [])

    def test_a_host_without_the_lifecycle_is_an_import_error(self) -> None:
        with SttHost({}):
            with mock.patch.dict(sys.modules, {"hermes_cli.credential_lifecycle": None}):
                with self.assertRaises(ImportError):
                    speech.write_key(self.config, "groq", "k")


class SttKeysAvailableTest(TempStore):
    def test_the_feature_needs_the_settings_and_the_lifecycle(self) -> None:
        module = types.ModuleType("hermes_cli.credential_lifecycle")
        module.save_provider_env_credential = lambda variable, value: {}
        with SttHost({}):
            mask = types.ModuleType("hermes_cli.web_routers._common")
            planted = {
                "hermes_cli.credential_lifecycle": module,
                "hermes_cli.web_routers": types.ModuleType("hermes_cli.web_routers"),
                "hermes_cli.web_routers._common": mask,
            }
            with mock.patch.dict(sys.modules, planted):
                self.assertTrue(speech.keys_available())
            with mock.patch.dict(sys.modules, {"hermes_cli.credential_lifecycle": None}):
                self.assertFalse(speech.keys_available())
        self.assertFalse(speech.keys_available(), "no settings, no key row")


class ProviderAddressTest(TempStore):
    """A speech provider's mask and address, as a bot's profile draws and writes them (ADR 0254)."""

    def rows(self, section=None, keys=None):
        with SttHost(section or {}, keys=keys):
            block = speech.stt_settings(self.config)
        return {row["name"]: row for row in block["providers"]}

    def test_each_provider_reports_its_key_as_the_host_s_mask(self) -> None:
        rows = self.rows(keys={"GROQ_API_KEY": "gsk_the-website-never-holds-this"})
        self.assertEqual(rows["groq"]["masked"], "gsk_...this", "the host's own mask, and no more")
        self.assertNotIn("masked", rows["openai"], "a provider with no key carries no mask")

    def test_each_provider_names_the_variable_its_key_lives_in(self) -> None:
        rows = self.rows()
        self.assertEqual(rows["groq"]["env"], "GROQ_API_KEY", "the field's label, as the host spells it")
        self.assertEqual(rows["elevenlabs"]["env"], "ELEVENLABS_API_KEY")

    def test_only_the_providers_whose_runtime_reads_one_report_an_address(self) -> None:
        section = {
            "openai": {"base_url": "http://box:8000/v1"},
            "groq": {"base_url": "http://nowhere/v1"},
        }
        rows = self.rows(section)
        self.assertEqual(rows["openai"]["base_url"], "http://box:8000/v1", "the address the bot holds")
        self.assertEqual(rows["xai"]["base_url"], "", "a provider that takes one, holding none")
        self.assertNotIn("base_url", rows["groq"], "groq's address is Hermes's own constant")
        self.assertNotIn("base_url", rows["mistral"], "and mistral's is its SDK's")

    def test_an_address_is_written_into_the_provider_s_own_block(self) -> None:
        section = {"openai": {"model": "whisper-1"}}
        with SttHost(section) as host:
            block = speech.write_base_url(self.config, "openai", "  https://mine.example/v1  ")
        self.assertEqual(
            host.writes, [("stt.openai.base_url", "https://mine.example/v1")], "trimmed, one path"
        )
        self.assertEqual(section["openai"]["model"], "whisper-1", "the model beside it stays")
        rows = {row["name"]: row for row in block["providers"]}
        self.assertEqual(rows["openai"]["base_url"], "https://mine.example/v1", "the answer says so")

    def test_an_empty_address_takes_the_key_out_again(self) -> None:
        section = {"elevenlabs": {"model_id": "scribe_v2", "base_url": "https://mine.example/v1"}}
        with SttHost(section) as host:
            speech.write_base_url(self.config, "elevenlabs", "   ")
        self.assertEqual(host.writes, [("stt.elevenlabs.base_url", None)], "a reset writes a deletion")
        self.assertNotIn("base_url", section["elevenlabs"])
        self.assertEqual(section["elevenlabs"]["model_id"], "scribe_v2", "the model stays")

    def test_a_provider_whose_address_is_hermes_s_own_is_refused(self) -> None:
        for provider in ("groq", "mistral", "mine", ""):
            with SttHost({}) as host:
                with self.assertRaises(ValueError, msg=provider):
                    speech.write_base_url(self.config, provider, "https://mine.example/v1")
            self.assertEqual(host.writes, [], f"nothing written for {provider}")

    def test_an_address_the_host_could_not_dial_is_refused_in_its_own_words(self) -> None:
        with SttHost({}) as host:
            for url in ("mine.example", "/v1", "https://"):
                with self.assertRaisesRegex(ValueError, "scheme and host", msg=url):
                    speech.write_base_url(self.config, "openai", url)
        self.assertEqual(host.writes, [])

    def test_a_placeholder_address_is_written_as_it_stands(self) -> None:
        with SttHost({}) as host:
            speech.write_base_url(self.config, "deepinfra", "https://{region}.example.com/v1")
        self.assertEqual(host.writes, [("stt.deepinfra.base_url", "https://{region}.example.com/v1")])


class BaseUrlRouteTest(unittest.TestCase):
    """The route a bot's profile writes a speech provider's address through (ADR 0254)."""

    def setUp(self) -> None:
        temp_hermes_home(self)
        self.app = wire(self, RouteAdapter())

    def call(self, path: str, body: dict | None = None) -> dict:
        request = FakeWeb.Request()
        request.match_info, request.headers = {}, {}

        async def read() -> dict | None:
            return body

        request.json = read
        return asyncio.run(route(self.app, plugin.PREFIX + path, "POST")(request))

    def test_the_route_answers_the_block_it_wrote(self) -> None:
        section = {"openai": {"model": "whisper-1"}}
        with SttHost(section) as host:
            written = self.call(
                "/stt/base-url", {"provider": "openai", "base_url": "https://mine.example/v1"}
            )
        self.assertEqual(written["status"], 200)
        self.assertEqual(written["payload"]["object"], "gots.stt")
        self.assertEqual(host.writes, [("stt.openai.base_url", "https://mine.example/v1")])
        rows = {row["name"]: row for row in written["payload"]["stt"]["providers"]}
        self.assertEqual(rows["openai"]["base_url"], "https://mine.example/v1", "the row says so")

    def test_a_body_short_its_address_says_what_it_needs(self) -> None:
        with SttHost({}):
            refused = self.call("/stt/base-url", {"provider": "openai"})
        self.assertEqual(refused["status"], 400)
        self.assertIn("provider and a base URL", refused["payload"]["error"]["message"])

    def test_a_provider_with_no_address_of_its_own_is_refused_with_its_sentence(self) -> None:
        with SttHost({}) as host:
            refused = self.call(
                "/stt/base-url", {"provider": "groq", "base_url": "https://mine.example/v1"}
            )
        self.assertEqual(refused["status"], 400)
        self.assertIn("Hermes itself", refused["payload"]["error"]["message"])
        self.assertEqual(host.writes, [], "and nothing was written")


if __name__ == "__main__":
    unittest.main()

