"""Hermes's plugin media API, used where the host offers it, and the old internals beside it.

Hermes v1.0.8 adds ``ctx.media`` (``PluginMedia``): a profile-owned door to effective speech
settings and transcription. This module is that door whenever the plugin context carries it, and
answers ``None`` from every call where an older host does not, so dictation, the charm's takes and
meetings keep their internals path unchanged there.

``PluginMedia.transcribe_local`` carries no prompt or language, while a local take is always heard
with its Hearing prompt (ADR 0255). Hermes threads prompt, language and model through its own
``pre_transcription`` hook on the dispatcher path, so a local decode here goes through
``ctx.media.transcribe`` while a context variable holds the options, and that hook reads only this
module's own option set. When the host's live provider is not ``local`` the decode falls back to
``ctx.media.transcribe_local`` so a local take never leaves the host.

Refusals (transcription disabled, another profile, a hosted scope, a vendor failure) are answered
as :class:`Refused` in the words Gots shows a user, never as a traceback.
"""

from __future__ import annotations

import contextvars
import importlib.util
import logging
import re
from pathlib import Path
from typing import Any, Callable, Dict, Optional

from .profile_scope import same_home

logger = logging.getLogger(__name__)

# The Gots sentence for a host whose speech-to-text is off.
DISABLED = "Speech-to-text is turned off on the host."
PROFILE = "This bot's host belongs to another profile, so it can't hear a take."
FAILED = "Transcription failed."
PROVIDER_CHANGED = "The host's speech provider changed while the take was being heard. Try again."
DEFAULT_LOCAL_MODEL = "base"
LOCAL_BACKENDS = frozenset({"local", "local_command"})

# Hermes's own pure-text silence filter (speech/voice_mode_transcript.py, v1.0.8) has no plugin-media
# equivalent, so the same rule is carried here and used on a media host instead of searching for
# Hermes's module. Keep in step with the host's list.
WHISPER_HALLUCINATIONS = frozenset(
    {
        "thank you",
        "thanks for watching",
        "subscribe to my channel",
        "like and subscribe",
        "please subscribe",
        "thank you for watching",
        "bye",
        "you",
        "the end",
        "продолжение следует",
        "sous-titres",
        "sous-titres réalisés par la communauté d'amara.org",
        "sottotitoli creati dalla comunità amara.org",
        "untertitel von stephanie geiges",
        "amara.org",
        "www.mooji.org",
        "ご視聴ありがとうございました",
    }
)
_REPEAT_HALLUCINATION = re.compile(
    r"^(?:thank you|thanks|bye|you|ok|okay|the end|\.|\s|,|!)+$", re.IGNORECASE
)

_ctx: Any = None
# The profile whose plugin context ``_ctx`` is. ``ctx.media`` belongs to that profile alone.
_owner: Optional[Path] = None
_hearing: contextvars.ContextVar[Optional[Dict[str, str]]] = contextvars.ContextVar(
    "gots_hearing", default=None
)


class Refused(Exception):
    """A refusal or failure already in words for the user, with the route's HTTP status."""

    def __init__(self, message: str, status: int = 502) -> None:
        super().__init__(message)
        self.message = message
        self.status = status


def register(plugin_ctx: Any) -> None:
    """Keeps the context and, where it carries ``media``, the Hearing hook that rides it."""
    global _ctx, _owner
    here = _home()
    if _ctx is not None and _owner is not None and here is not None and not same_home(here, _owner):
        # Another profile registering through the process's one copy (ADR 0341): media stays the
        # first profile's, as ADR 0332 says, and its hook rides only that profile's media.
        return
    _ctx = plugin_ctx
    _owner = _home()
    if client() is None:
        return
    hook = getattr(plugin_ctx, "register_hook", None)
    if callable(hook):
        try:
            hook("pre_transcription", before_transcription)
        except Exception:
            logger.debug("gots: this Hermes didn't take the pre_transcription hook", exc_info=True)


def _home() -> Optional[Path]:
    try:
        from hermes_constants import get_hermes_home
    except ImportError:
        return None
    try:
        return Path(get_hermes_home())
    except Exception:
        return None


def client() -> Any:
    """The host's ``PluginMedia`` where the context carries one; feature-detected, never version-checked.

    None for a request scoped to another profile than the one that registered Gots. A host serving
    several profiles runs Gots's routes for all of them from the launch profile's plugin (ADR 0289),
    and that profile's ``ctx.media`` refuses every other profile ("Media belongs to another
    profile"). The internals path reads the scoped profile's own config, so it answers there.
    """
    ctx = _ctx
    if ctx is None:
        return None
    if _owner is not None:
        here = _home()
        if here is not None and not same_home(here, _owner):
            return None
    try:
        media = getattr(ctx, "media", None)
    except Exception:
        return None
    return media


def available() -> bool:
    return client() is not None


def settings() -> Any:
    """Effective speech settings from the host, or None where this host has no media API."""
    media = client()
    if media is None:
        return None
    try:
        return media.settings()
    except Exception as error:
        raise refused(error) from None


def refused(error: BaseException) -> Refused:
    """Hermes's refusal or failure as the sentence Gots shows and the status its route answers."""
    text = " ".join(str(error or "").split())
    lowered = text.lower()
    if isinstance(error, PermissionError):
        if "transcription is disabled" in lowered:
            return Refused(DISABLED, 409)
        if "another profile" in lowered:
            return Refused(PROFILE, 409)
        return Refused(text or "This host refused transcription for this profile.", 409)
    if isinstance(error, (ValueError, ImportError)):
        if "empty transcript" in lowered:
            return Refused("", 200)
        return Refused(text or FAILED, 502)
    logger.debug("gots: host transcription failed", exc_info=error)
    return Refused(FAILED, 502)


def route(name: Any) -> Dict[str, Any]:
    """Who hears a take in the shape the mic and Speech-to-text page read."""
    clean = str(name or "")
    return {
        "name": clean,
        "backend": clean if clean in LOCAL_BACKENDS else None,
        "cloud": bool(clean) and clean not in LOCAL_BACKENDS and clean != "none",
    }


def _answer(answer: Any) -> Dict[str, Any]:
    text = getattr(answer, "text", None)
    if not isinstance(text, str):
        raise Refused(FAILED, 502)
    provider = getattr(answer, "provider", "")
    return {"success": True, "transcript": text, "provider": str(provider or "")}


def _called(call: Callable[[], Any]) -> Dict[str, Any]:
    try:
        return _answer(call())
    except Refused:
        raise
    except Exception as error:
        refusal = refused(error)
        if refusal.message == "":
            return {"success": True, "transcript": "", "provider": ""}
        raise refusal from None


def transcribe_result(path: Any, model: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """The host's dispatcher transcription as Gots's result dict, or None without ``ctx.media``."""
    media = client()
    if media is None:
        return None
    return _called(lambda: media.transcribe(str(path), model=model))


def transcribe_local_result(path: Any, model: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """The host's installed local recognizer as Gots's result dict, or None without ``ctx.media``."""
    media = client()
    if media is None:
        return None
    return _called(lambda: media.transcribe_local(str(path), model=model))


def is_hallucination(text: str) -> bool:
    """A known Whisper silence hallucination, as Hermes's own pure-text rule words it."""
    cleaned = str(text or "").strip().lower()
    return (
        not cleaned
        or cleaned.rstrip(".!") in WHISPER_HALLUCINATIONS
        or bool(_REPEAT_HALLUCINATION.match(cleaned))
    )


def before_transcription(**kwargs: Any) -> Optional[Dict[str, str]]:
    """Hermes's ``pre_transcription`` hook: carries this module's own Hearing options only.

    Scoped to Gots' own plugin call, its own file and a local provider, so a nested transcription
    another plugin runs while this one is in flight sees none of Gots' prompt.
    """
    if kwargs.get("source") != "plugin" or kwargs.get("provider") != "local":
        return None
    options = _hearing.get()
    if not options or str(kwargs.get("file_path") or "") != options.get("path"):
        return None
    return {key: options[key] for key in ("prompt", "language", "model") if options.get(key)}


def decode_local_result(
    path: Any,
    model: Optional[str] = None,
    prompt: Optional[str] = None,
    language: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """A local decode as Gots's result dict, or None without ``ctx.media``.

    A host resolving ``local`` goes through ``transcribe`` with the Hearing options set so its
    ``pre_transcription`` hook carries the prompt and language. Any other live provider (or a
    provider changed mid-take) uses ``transcribe_local``, which never uploads the recording.
    """
    media = client()
    if media is None:
        return None
    try:
        state = media.settings()
        provider = str(getattr(state, "transcription_provider", "") or "")
    except Exception as error:
        raise refused(error) from None
    if provider != "local":
        return transcribe_local_result(path, model=model)
    options: Dict[str, str] = {"path": str(path)}
    if prompt:
        options["prompt"] = str(prompt)
    if language:
        options["language"] = str(language)
    if model:
        options["model"] = str(model)
    token = _hearing.set(options)
    try:
        result = _called(lambda: media.transcribe(str(path), model=model))
    finally:
        _hearing.reset(token)
    if result.get("provider") != "local":
        raise Refused(PROVIDER_CHANGED, 409)
    return result


def _config() -> Dict[str, Any]:
    from hermes_cli.config import load_config

    found = load_config()
    return found if isinstance(found, dict) else {}


def stt_config() -> Dict[str, Any]:
    """The profile's ``stt`` section from the host config, read without Hermes' speech modules."""
    try:
        cfg = _config()
        stt = cfg.get("stt") if isinstance(cfg, dict) else None
        return stt if isinstance(stt, dict) else {}
    except Exception:
        logger.debug("gots: couldn't read the host's speech config", exc_info=True)
        return {}


def local_prompt() -> str:
    """The host's configured ``stt.local.initial_prompt``, or the empty string."""
    local = stt_config().get("local")
    value = local.get("initial_prompt") if isinstance(local, dict) else None
    return value if isinstance(value, str) else ""


def local_model() -> str:
    """The host's configured local speech model, normalized as Hermes names it.

    ``SpeechSettings`` carries no local model name in v1.0.8, so the pick Gots' Speech-to-text page
    already writes is read from the host's config. Never a key, never a credential.
    """
    local = stt_config().get("local")
    name = local.get("model") if isinstance(local, dict) else None
    if not isinstance(name, str) or not name.strip():
        return DEFAULT_LOCAL_MODEL
    clean = name.strip().lower()
    try:
        from . import speech

        return speech.ALIASES.get(clean, clean)
    except Exception:
        return clean


def local_installed() -> bool:
    """Whether this host has an installed local recognizer, the check the speech probe rides."""
    try:
        importlib.invalidate_caches()
        return importlib.util.find_spec("faster_whisper") is not None
    except (ImportError, ValueError):
        return False
