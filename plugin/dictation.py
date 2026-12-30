"""Dictation: a take recorded in the Gots app, heard Piece by Piece on its bot's host.

Hermes's own transcription route (``POST /api/audio/transcribe``) lives on the dashboard, which the
app can't reach, so the audio comes here instead.

The app uploads audio and nothing else, stamped with the Take id it minted and each Piece's index in
the take. The host holds the take under that id, hears each Piece as it lands, and answers the one
call that carries words — the Confirm — with the take whole: its tidied text, the words as heard, how
long it took to say, and what tidied it (ADR 0074). Every take is tidied at its bot's level, whichever
route heard it: one a vendor decoded is tidied at the Confirm like one this host heard (ADR 0263). A
take lands whole or not at all.

Every Hermes internal here is read with ``getattr``: one that moves only means dictation is off.
"""

from __future__ import annotations

import contextvars
import importlib.util
import inspect
import logging
import os
import queue
import tempfile
import threading
import time
from dataclasses import dataclass, replace
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

from . import hermes_media
from .hermes_modules import attr, module
from .profile_scope import thread_scope

logger = logging.getLogger(__name__)

# The API server refuses bodies over 10 MB (``MAX_REQUEST_BYTES``); Opus at 24 kbps is ~180 KB a minute.
MAX_BYTES = 9 * 1024 * 1024
# Whisper keeps the last 224 tokens of a prompt; a hint is a handful of names.
MAX_HINT = 300
MAX_CONTEXT = 400
# A bot's vocabulary is a short list, so the decoder's prompt stays inside the tokens Whisper keeps.
MAX_VOCABULARY = 50
MAX_WORD = 40

LOCAL_BACKENDS = frozenset({"local", "local_command"})

# The app cuts a Piece every few seconds, so this much silence means the take ended without its Confirm.
TAKE_SECONDS = 120.0

QUEUE_SECONDS = 30.0

CLOUD_SECONDS = 300.0

MAX_PIECES = 2000
# A live frame is <= 1 second of mono s16le at 16 kHz. Cap a session at 15 minutes.
LIVE_FRAME_BYTES = 32_000
LIVE_MAX_BYTES = 15 * 60 * LIVE_FRAME_BYTES
LIVE_PROVIDERS = frozenset({"openai", "xai", "elevenlabs"})

# What a host with no usable provider is told: our own sentence, since Hermes's own hint lists every
# provider's environment variable and reads as a manual on a phone.
NO_PROVIDER = (
    "No speech provider on this host can hear a take. "
    "Install faster-whisper, or set a provider's key."
)

SUFFIXES = {
    "audio/webm": ".webm",
    "video/webm": ".webm",
    "audio/ogg": ".ogg",
    "audio/mp4": ".mp4",
    "audio/aac": ".aac",
    "audio/mpeg": ".mp3",
    "audio/wav": ".wav",
    "audio/x-wav": ".wav",
}


class DictationError(Exception):
    def __init__(self, message: str, status: int = 502) -> None:
        super().__init__(message)
        self.status = status


class MissingPieces(DictationError):
    """A Confirm naming Pieces the host does not hold; ``missing`` is exactly what to send again."""

    def __init__(self, missing: Sequence[int], message: str = "The host is missing Pieces.") -> None:
        super().__init__(message, 409)
        self.missing = sorted(int(index) for index in missing)


class Take:
    """One take the host holds: the words it has heard, the Pieces it has, and its audio.

    Keyed by the store it belongs to and the app's Take id. A local host drops a Piece's audio as
    soon as its words exist; a cloud host keeps the take whole and sends nothing until the Confirm
    uploads it (ADR 0074).
    """

    def __init__(
        self,
        *,
        cloud: bool,
        provider: str,
        hint: str,
        vocabulary: Sequence[str],
    ) -> None:
        self.cloud = cloud
        # The route that decided how this take is heard, fixed with `cloud` at its first Piece, so
        # the row names the provider its words really went through even if the bot moves mid-take.
        self.provider = provider
        self.hint = hint
        self.vocabulary = tuple(vocabulary)
        self.pieces: Dict[int, Dict[str, Any]] = {}
        self.order: List[int] = []
        self.error: Optional[str] = None
        self.touched = time.monotonic()
        self.queue: "queue.Queue[Optional[int]]" = queue.Queue()
        self.worker: Optional[threading.Thread] = None
        self.prompt: Optional[str] = None
        self.model: Optional[str] = None
        self.language: Optional[str] = None
        self.scope: contextvars.Context = thread_scope()
        self.live: Any = None
        self.live_opening = False
        self.live_bytes = 0
        self.live_index = 0
        self.live_finishing = False

    def spoken(self) -> int:
        """How long the take took to say: its Pieces' own spans, in arrival order, pauses left out."""
        return sum(max(0, int(self.pieces[index].get("ms") or 0)) for index in self.order)

    def joined(self) -> str:
        words = (self.pieces[index].get("text") or "" for index in self.order)
        return " ".join(word.strip() for word in words if word and word.strip())

    def drop_audio(self) -> None:
        for piece in self.pieces.values():
            piece["data"] = None

    def stop(self) -> None:
        """Ends the take's worker at its next turn of the queue, however often this is called."""
        if self.live is not None:
            self.live.cancel()
        if self.worker is not None:
            self.queue.put(None)


_takes: Dict[Tuple[str, str], Take] = {}
# Cancel may beat a Piece or stream start still in flight. Its id cannot resurrect.
_cancelled: Dict[Tuple[str, str], float] = {}
_takes_lock = threading.RLock()
_heard = threading.Condition(_takes_lock)
_sweeper: Optional[threading.Thread] = None


def _tools() -> Any:
    found = module("speech.transcription.transcriber", "tools.transcription_tools")
    if found is None:
        raise ImportError("this Hermes ships no transcription module")
    return found


def _installed(tt: Any) -> bool:
    # Hermes reads this at import; a `hermes tools` install since then needs no restart to show here.
    if getattr(tt, "_HAS_FASTER_WHISPER", False):
        return True
    try:
        importlib.invalidate_caches()
        return importlib.util.find_spec("faster_whisper") is not None
    except (ImportError, ValueError):
        return False


def _ask(tt: Any, attr: str, *args: Any) -> Optional[str]:
    probe = getattr(tt, attr, None)
    if not callable(probe):
        return None
    try:
        return str(probe(*args) or "").strip().lower() or None
    except Exception:
        logger.debug("gots: Hermes couldn't answer %s", attr, exc_info=True)
        return None


def _provider(tt: Any, cfg: Dict[str, Any]) -> Optional[str]:
    """Hermes's answer, ``none`` when nothing can hear a take, or None when it can't be asked."""
    name = _ask(tt, "_get_provider", cfg)
    if name is not None:
        return name
    return "local" if _installed(tt) else None


def _backend(tt: Any) -> Optional[str]:
    return _ask(tt, "_detect_local_backend") or ("local" if _installed(tt) else None)


def provider_name(cfg: Dict[str, Any]) -> str:
    if hermes_media.available():
        try:
            state = hermes_media.settings()
        except Exception:
            logger.debug("gots: no speech provider to name", exc_info=True)
            return ""
        return str(getattr(state, "transcription_provider", "") or "")
    try:
        return _provider(_tools(), cfg) or ""
    except Exception:
        logger.debug("gots: no speech provider to name", exc_info=True)
        return ""


def heard_by(tt: Any, cfg: Dict[str, Any]) -> Dict[str, Any]:
    """Who hears a take, as both the mic and the Speech-to-text page read it."""
    name = _provider(tt, cfg) or ""
    return {
        "name": name,
        "backend": _backend(tt) if name in LOCAL_BACKENDS else None,
        "cloud": bool(name) and name not in LOCAL_BACKENDS and name != "none",
    }


def heard_by_config(cfg: Optional[Dict[str, Any]] = None) -> Optional[Dict[str, Any]]:
    if hermes_media.available():
        try:
            state = hermes_media.settings()
        except Exception:
            logger.debug("gots: no speech provider to name", exc_info=True)
            return None
        if state is None:
            return None
        return hermes_media.route(getattr(state, "transcription_provider", ""))
    try:
        tt = _tools()
        return heard_by(tt, cfg if cfg is not None else _local_config(tt))
    except Exception:
        logger.debug("gots: no speech provider to name", exc_info=True)
        return None


def _local_config(tt: Any) -> Dict[str, Any]:
    cfg = tt._load_stt_config()
    return cfg if isinstance(cfg, dict) else {}


def _model_name(tt: Any, cfg: Dict[str, Any]) -> str:
    local = cfg.get("local") or {}
    normalize = attr(
        "_normalize_local_model", "speech.transcription.local", "tools.transcription_local"
    )
    if callable(normalize):
        return normalize(local.get("model"))
    return local.get("model") or getattr(tt, "DEFAULT_LOCAL_MODEL", "base")


def wait_ms(level: Optional[str] = None, *, cloud: bool = False) -> int:
    """The longest a Confirm can take from arriving to answering: the queue, the Cleanup and any upload.

    Derived where all three live, so a fifth level, a slower provider or a cloud take's upload moves
    the app's bar without an app release (ADR 0074). Every take runs the Cleanup at its bot's level,
    local or cloud, so the level moves either bar; a cloud take's bound carries its whole upload of
    300 s on top (ADR 0263).
    """
    from . import dictation_cleanup

    upload = CLOUD_SECONDS if cloud else 0.0
    return int(round((QUEUE_SECONDS + upload + dictation_cleanup.deadline_of(level)) * 1000))


def _media_info(level: Optional[str], bound: int) -> Optional[Dict[str, Any]]:
    """Readiness from the host's plugin media API; None where this host has none."""
    try:
        state = hermes_media.settings()
    except hermes_media.Refused as error:
        return {"ready": False, "reason": error.message, "wait_ms": bound}
    except Exception:
        return {
            "ready": False,
            "reason": "Couldn't read the host's speech-to-text settings.",
            "wait_ms": bound,
        }
    if state is None:
        return None
    enabled = bool(getattr(state, "transcription_enabled", True))
    name = str(getattr(state, "transcription_provider", "") or "")
    language = getattr(state, "language", None) or ""
    model = hermes_media.local_model()
    route = hermes_media.route(name)
    if not enabled:
        return {
            "ready": False,
            "reason": "Speech-to-text is turned off on the host.",
            "model": model,
            "wait_ms": bound,
        }
    if name in {"", "none"}:
        return {
            "ready": False,
            "reason": NO_PROVIDER if name == "none" else "This Hermes has no speech-to-text.",
            "model": model,
            "provider": route,
            "wait_ms": bound,
        }
    return {
        "ready": True,
        "model": model,
        "language": str(language),
        "provider": route,
        "wait_ms": wait_ms(level, cloud=bool(route["cloud"])),
    }


def info(level: Optional[str] = None) -> Dict[str, Any]:
    """Whether this profile can dictate, by whom, and how long its Confirm may take."""
    bound = wait_ms(level)
    if hermes_media.available():
        answer = _media_info(level, bound)
        if answer is not None:
            return answer
    try:
        tt = _tools()
    except Exception:
        return {"ready": False, "reason": "This Hermes has no speech-to-text.", "wait_ms": bound}
    if not callable(getattr(tt, "transcribe_audio", None)):
        return {"ready": False, "reason": "This Hermes has no speech-to-text.", "wait_ms": bound}
    try:
        cfg = _local_config(tt)
        enabled = tt.is_stt_enabled(cfg)
        model = _model_name(tt, cfg)
        route = heard_by(tt, cfg)
        language = tt._resolve_stt_language(route["name"] or "local", cfg) or ""
    except Exception:
        return {
            "ready": False,
            "reason": "Couldn't read the host's speech-to-text settings.",
            "wait_ms": bound,
        }
    if not enabled:
        return {
            "ready": False,
            "reason": "Speech-to-text is turned off on the host.",
            "model": model,
            "wait_ms": bound,
        }
    if route["name"] in {"", "none"}:
        return {
            "ready": False,
            "reason": NO_PROVIDER,
            "model": model,
            "provider": route,
            "wait_ms": bound,
        }
    # A local take is decoded by Hermes's local path, so a host without it can't hear one even
    # though its dispatcher is there.
    if not route["cloud"] and not callable(getattr(tt, "_transcribe_local", None)):
        return {
            "ready": False,
            "reason": "This Hermes has no local speech-to-text.",
            "model": model,
            "provider": route,
            "wait_ms": bound,
        }
    return {
        "ready": True,
        "model": model,
        "language": language,
        "provider": route,
        "wait_ms": wait_ms(level, cloud=bool(route["cloud"])),
    }


def _provider_to_warm(state: Dict[str, Any]) -> str:
    """The backend to load: the one a ready host resolved, or `local` for one still to be set up."""
    return str(state.get("provider") or "local") if state.get("ready") else "local"


def warm() -> Dict[str, Any]:
    """Loads the model while the user talks, reaching Hermes's lazy install when nothing is ready."""
    started = time.monotonic()
    try:
        state = info()
        route = state.get("provider") or {}
        if state.get("ready") and route.get("cloud"):
            return {"warmed": False, "action": "noop"}
        if state.get("ready") and hermes_media.available():
            try:
                from . import speech_probe

                loaded = hermes_media.transcribe_local_result(
                    str(speech_probe.FIXTURE),
                    model=str(state.get("model") or hermes_media.local_model()),
                )
            except hermes_media.Refused:
                loaded = None
            except Exception:
                logger.debug("gots: media warm decode failed", exc_info=True)
                loaded = None
            if loaded is not None and loaded.get("success"):
                return {"warmed": True, "ms": int((time.monotonic() - started) * 1000)}
        warm_stt_provider = attr("warm_stt_provider", "speech.transcription.lease", "tools.stt_lease")
        if warm_stt_provider is not None:
            result = warm_stt_provider(provider=_provider_to_warm(state))
            answer = {
                "warmed": bool(result.get("warmed")),
                "action": result.get("action"),
                "ms": int((time.monotonic() - started) * 1000),
            }
            if not state.get("ready") and not answer["warmed"]:
                answer["reason"] = state.get("reason")
                if result.get("error"):
                    answer["error"] = result.get("error")
            return answer
        if not state.get("ready"):
            return {"warmed": False, "reason": state.get("reason")}
        # The stable release has no warm-up helper; fill the same slot transcription reads.
        tt = _tools()
        cfg = _local_config(tt)
        tt._get_or_load_local_model(_model_name(tt, cfg), cfg.get("local") or {})
        touch = getattr(tt, "_touch_transcription_time", None)
        if callable(touch):
            touch()
        return {"warmed": True, "ms": int((time.monotonic() - started) * 1000)}
    except Exception as exc:
        return {"warmed": False, "error": str(exc)}


def clean_hint(hint: Optional[str]) -> str:
    """Names the take may mention (the bot, the chat, a project's repos), for Whisper's prompt."""
    text = " ".join((hint or "").split())
    return text[:MAX_HINT]


def clean_context(context: Optional[str]) -> str:
    """The end of what was said before a clip, so a sentence cut at a pause carries on.

    A take no longer sends one — the host holds the take's own words — but a meeting's windows are
    still decoded one at a time, each carrying on from the one before it.
    """
    text = " ".join((context or "").split())
    if len(text) <= MAX_CONTEXT:
        return text
    tail = text[-MAX_CONTEXT:]
    # Start on a whole word.
    return tail.split(" ", 1)[1] if " " in tail else tail


def clean_vocabulary(words: Any) -> List[str]:
    """The bot's own words for a decode's prompt: one line each, once each, the newest fifty.

    They are the names, product words and jargon the bot's dictation is written with (its Dictation
    tab's Words), so a decoder spells them as the bot does rather than as it hears them. Past the
    cap the oldest word goes, so the list is what the bot added last, as the app caps it; memory
    stays the cap's however long the input is.
    """
    kept: List[str] = []
    seen = set()
    for raw in words if isinstance(words, (list, tuple)) else ():
        if not isinstance(raw, str):
            continue
        word = " ".join(raw.split())[:MAX_WORD]
        folded = word.casefold()
        if not word or folded in seen:
            continue
        seen.add(folded)
        kept.append(word)
        if len(kept) > MAX_VOCABULARY:
            seen.discard(kept.pop(0).casefold())
    return kept


def suffix_for(content_type: Optional[str]) -> str:
    kind = (content_type or "").split(";", 1)[0].strip().lower()
    return SUFFIXES.get(kind, ".webm")


def _hallucination(text: str) -> bool:
    if hermes_media.available():
        return hermes_media.is_hallucination(text)
    recognises = attr(
        "is_whisper_hallucination", "speech.voice_mode_transcript", "tools.voice_mode_transcript"
    )
    if not callable(recognises):
        return False
    try:
        return bool(recognises(text))
    except Exception:
        return False


@dataclass(frozen=True)
class DictationHearingPrompt:
    """What a host's speech model is given before it listens (ADR 0067).

    Whisper reads a prompt as what was just said, so the parts go in one order and the text before
    this Piece comes last: ``DictationHearingPrompt().WithInitialPrompt(…).WithHint(…)
    .WithVocabulary(…).WithContext(…).Build()`` answers the one string the decode is given, and a
    local take is always given it (ADR 0255).
    """

    initial_prompt: str = ""
    hint: str = ""
    vocabulary: Sequence[str] = ()
    context: str = ""

    def WithInitialPrompt(self, value: str) -> "DictationHearingPrompt":
        return replace(self, initial_prompt=value or "")

    def WithHint(self, value: str) -> "DictationHearingPrompt":
        return replace(self, hint=value or "")

    def WithVocabulary(self, value: Optional[Sequence[str]]) -> "DictationHearingPrompt":
        return replace(self, vocabulary=tuple(word for word in value or () if word))

    def WithContext(self, value: str) -> "DictationHearingPrompt":
        return replace(self, context=value or "")

    def Build(self) -> str:
        words = " ".join(self.vocabulary)
        parts = (self.initial_prompt, self.hint, words, self.context)
        return " ".join(part for part in parts if part).strip()


def _landed(result: Any) -> str:
    """One decode's words: ``""`` when nobody spoke, DictationError when the host couldn't."""
    if not isinstance(result, dict):
        raise DictationError("Transcription failed.")
    if not result.get("success"):
        error = str(result.get("error") or "Transcription failed.")
        if "empty transcript" in error.lower():
            return ""
        raise DictationError(error)
    text = str(result.get("transcript") or "").strip()
    return "" if _hallucination(text) else text


def _dispatcher(tt: Any) -> Any:
    """Hermes's own dispatcher, given the caller label only where that Hermes knows it."""
    call = tt.transcribe_audio
    try:
        named = "source" in inspect.signature(call).parameters
    except (TypeError, ValueError):
        named = False
    return (lambda path: call(path, source="dictation")) if named else call


def transcribe_result(path: Any) -> Dict[str, Any]:
    """Hears one file through the host's dispatcher: ctx.media where offered, else the old path."""
    if hermes_media.available():
        try:
            result = hermes_media.transcribe_result(path)
        except hermes_media.Refused as error:
            raise DictationError(error.message, error.status) from None
        if result is not None:
            return result
    return _dispatcher(_tools())(path)


def _wav_frames(part: bytes) -> Optional[Tuple[bytes, bytes]]:
    """One WAV Piece's format description and the frames it carries, or None for anything else."""
    if len(part) < 12 or part[0:4] != b"RIFF" or part[8:12] != b"WAVE":
        return None
    at = 12
    fmt: Optional[bytes] = None
    while at + 8 <= len(part):
        name = part[at : at + 4]
        size = int.from_bytes(part[at + 4 : at + 8], "little")
        if name == b"data":
            return (fmt, part[at + 8 : at + 8 + size]) if fmt is not None else None
        if name == b"fmt ":
            fmt = part[at : at + 8 + size]
        at += 8 + size + (size & 1)
    return None


def _joined_wav(parts: Sequence[bytes]) -> Optional[List[bytes]]:
    """Several WAV Pieces handed over as the one recording they are, or None if they aren't that.

    A Piece is a file in its own right (`BubbleRecorder.wav`), so writing the Pieces one after
    another leaves every Piece but the first behind a header a reader has already finished with: the
    take is heard up to its first pause and no further. One RIFF header, then every Piece's frames in
    order, is the take whole. The chunks stay separate so a nine-megabyte take is still never joined
    into a second buffer.
    """
    if not parts or any(len(part) < 44 for part in parts):
        return None
    frames: List[bytes] = []
    fmt: Optional[bytes] = None
    for part in parts:
        split = _wav_frames(part)
        if split is None:
            return None
        head, body = split
        if fmt is None:
            fmt = head
        elif head != fmt:
            return None
        frames.append(body)
    if fmt is None:
        return None
    if any(len(body) & 1 for body in frames[:-1]):
        return None
    body = frames[-1]
    pad = b"\x00" if len(body) & 1 else b""
    size = 4 + len(fmt) + 8 + sum(len(chunk) for chunk in frames) + len(pad)
    header = (
        b"RIFF"
        + size.to_bytes(4, "little")
        + b"WAVE"
        + fmt
        + b"data"
        + sum(len(chunk) for chunk in frames).to_bytes(4, "little")
    )
    return [header, *frames, pad] if pad else [header, *frames]


def _temp(data: Any, content_type: Optional[str], decode: Any) -> Any:
    """Hands ``data`` to ``decode`` as a file it can read, and deletes the file however that ends.

    ``data`` is one Piece's bytes or the several of a cloud take, written straight into the file: a
    nine-megabyte take is never joined into a second buffer to be handed over.
    """
    fd, path = tempfile.mkstemp(prefix="gots-dictation-", suffix=suffix_for(content_type))
    try:
        with os.fdopen(fd, "wb") as file:
            for part in (data,) if isinstance(data, (bytes, bytearray)) else data:
                file.write(part)
        return decode(path)
    finally:
        try:
            os.unlink(path)
        except OSError:
            logger.debug("gots: couldn't delete the clip it wrote", exc_info=True)


def _voice(take: Take) -> Tuple[str, str]:
    """The model and prompt a take is heard with: the bot's settings as they stood at its first Piece.

    A local take is always heard with the bot's Hearing prompt (ADR 0067, ADR 0255): the host's own
    initial prompt, the hint naming the bot and its chat, and the bot's words. It is built once, at
    the take's first Piece, so every Piece of one take is heard the same way.
    """
    if take.model is None:
        media_state = None
        if hermes_media.available():
            try:
                media_state = hermes_media.settings()
            except hermes_media.Refused as error:
                raise DictationError(error.message, error.status) from None
        if media_state is not None:
            configured = hermes_media.local_prompt()
            model = hermes_media.local_model()
            language = getattr(media_state, "language", None) or None
        else:
            tt = _tools()
            cfg = _local_config(tt)
            configured = (cfg.get("local") or {}).get("initial_prompt")
            model = _model_name(tt, cfg)
            language = None
        prompt = (
            DictationHearingPrompt()
            .WithInitialPrompt(configured if isinstance(configured, str) else "")
            .WithHint(take.hint)
            .WithVocabulary(take.vocabulary)
            .Build()
        )
        take.model = model
        take.language = str(language) if language else None
        take.prompt = prompt
    return take.model, take.prompt or ""


def _hear_piece(take: Take, data: bytes, content_type: Optional[str]) -> str:
    """One Piece's words, decoded on the host itself with the bot's Hearing prompt."""
    model, prompt = _voice(take)
    if hermes_media.available():
        try:
            result = _temp(
                data,
                content_type,
                lambda path: hermes_media.decode_local_result(
                    path, model=model, prompt=prompt or None, language=take.language
                ),
            )
        except hermes_media.Refused as error:
            raise DictationError(error.message, error.status) from None
        if result is not None:
            return _landed(result)
    tt = _tools()
    return _landed(
        _temp(
            data,
            content_type,
            lambda path: tt._transcribe_local(path, model, prompt=prompt or None),
        )
    )


def _drop(key: Tuple[str, str]) -> Optional[Take]:
    """Takes a take out of the registry and ends everything it holds. Called with the lock held."""
    take = _takes.pop(key, None)
    if take is not None:
        take.stop()
        take.drop_audio()
    return take


def _expire(now: Optional[float] = None) -> None:
    """Drops every take nobody has touched inside its window. Called with the lock held."""
    moment = time.monotonic() if now is None else now
    for key, cancelled in list(_cancelled.items()):
        if moment - cancelled > TAKE_SECONDS:
            _cancelled.pop(key, None)
    stale = [key for key, take in _takes.items() if moment - take.touched > TAKE_SECONDS]
    for key in stale:
        _drop(key)
    if stale:
        logger.debug("gots: dropped %d dictation take(s) left alone", len(stale))


def local_decoder() -> Optional[Callable[..., Any]]:
    """Hermes's own local decode — the call a Piece makes — or None where this host can't hear one.

    Answered only where the package is really installed: Hermes's decode lazily installs
    faster-whisper when it is missing, so a caller that must not download anything asks this first
    rather than calling in and finding out.
    """
    if hermes_media.available():
        if not hermes_media.local_installed():
            return None

        def decode(path: Any, model: Optional[str] = None, prompt: Optional[str] = None) -> Dict[str, Any]:
            try:
                result = hermes_media.transcribe_local_result(path, model=model)
            except hermes_media.Refused as error:
                return {"success": False, "error": error.message}
            return result if result is not None else {"success": False, "error": hermes_media.FAILED}

        return decode
    try:
        tt = _tools()
    except ImportError:
        return None
    decode = getattr(tt, "_transcribe_local", None)
    if not callable(decode) or not _installed(tt):
        return None
    return decode


def holds_a_take() -> bool:
    """Whether the host is hearing a take right now, which a measurement of its models stands aside for.

    Loading a model to time it can evict the one a live take is being heard on, so the probe asks this
    before it starts rather than slowing a take down to answer a question about speed.
    """
    with _takes_lock:
        return bool(_takes)


def _sweep() -> None:
    """Ages the registry on a clock of its own: a take left alone holds audio and a worker until it goes.

    Sweeping only when a request arrives would keep an abandoned take — a cloud take's whole audio
    with it — until the next dictation on that host, which may never come.
    """
    while True:
        time.sleep(TAKE_SECONDS / 2)
        with _takes_lock:
            _expire()


def _reap() -> None:
    """Starts the sweeper once, from the first take this process is handed."""
    global _sweeper
    if _sweeper is None or not _sweeper.is_alive():
        _sweeper = threading.Thread(target=_sweep, name="gots-dictation-sweep", daemon=True)
        _sweeper.start()


def _worker(take: Take) -> None:
    """The per-take worker: hears the Pieces this host keeps whole on itself, in arrival order."""
    while True:
        index = take.queue.get()
        if index is None:
            return
        with _takes_lock:
            piece = take.pieces.get(index)
            data = piece.get("data") if piece is not None else None
            content_type = piece.get("type") if piece is not None else None
        if piece is None or data is None:
            continue
        error: Optional[str] = None
        try:
            text = take.scope.run(_hear_piece, take, data, content_type)
        except DictationError as failure:
            text, error = "", str(failure)
        except Exception:
            logger.warning("gots: couldn't hear a dictation Piece", exc_info=True)
            text, error = "", "Transcription failed."
        with _heard:
            piece["data"] = None
            piece["text"] = text
            if error:
                take.error = error
            _heard.notify_all()


def upload(
    profile: Optional[Any],
    take_id: str,
    index: int,
    data: bytes,
    content_type: Optional[str] = None,
    *,
    hint: str = "",
    vocabulary: Optional[Sequence[str]] = None,
    ms: int = 0,
) -> Dict[str, Any]:
    """Records one Piece of a take, and answers with what it recorded — never with words.

    A local host hands the Piece to the take's worker, which hears it off the request path with the
    bot's Hearing prompt and drops its audio once its words exist; a host resolving a cloud provider
    holds the audio whole and sends nothing until the Confirm uploads the take (ADR 0074).
    """
    if not data:
        raise DictationError("The recording is empty.", 400)
    if len(data) > MAX_BYTES:
        raise DictationError("The recording is too long.", 413)
    if isinstance(index, bool) or not isinstance(index, int) or not 0 <= index < MAX_PIECES:
        raise DictationError("A Piece needs its index in the take.", 400)
    key = (str(profile or ""), str(take_id))
    with _takes_lock:
        _expire()
        if key in _cancelled:
            raise DictationError("This take was cancelled.", 409)
        take = _takes.get(key)
    if take is None:
        state = info()
        if not state.get("ready"):
            raise DictationError(state.get("reason") or "Dictation is off on the host.", 409)
        route = state.get("provider") or {}
        cloud = bool(route.get("cloud"))
        with _takes_lock:
            _expire()
            if key in _cancelled:
                raise DictationError("This take was cancelled.", 409)
            take = _takes.get(key)
            if take is None:
                # One take at a time per bot, as the host held it before: a second device's take would
                # otherwise put two decodes on one machine and stretch the bound this host states.
                if any(held[0] == key[0] for held in _takes):
                    raise DictationError("This bot is already hearing a take.", 409)
                take = _takes[key] = Take(
                    cloud=cloud,
                    provider=str(route.get("name") or ""),
                    hint=hint,
                    vocabulary=vocabulary or (),
                )
                _reap()
    with _takes_lock:
        if _takes.get(key) is not take or take.live is not None or take.live_opening:
            raise DictationError("This take is no longer accepting pieces.", 409)
        take.touched = time.monotonic()
        if index not in take.pieces:
            take.pieces[index] = {"data": data, "type": content_type, "text": None, "ms": int(ms)}
            take.order.append(index)
            if not take.cloud:
                take.queue.put(index)
                if take.worker is None:
                    take.worker = threading.Thread(
                        target=_worker, args=(take,), name="gots-dictation-take", daemon=True
                    )
                    take.worker.start()
    return {"take": key[1], "index": index}


def _drain(take: Take) -> str:
    """Waits for the take's Pieces to be heard, then answers its words in the order they arrived."""
    deadline = time.monotonic() + QUEUE_SECONDS
    with _heard:
        while True:
            if take.error:
                raise DictationError(take.error)
            waiting = [index for index in take.order if take.pieces[index].get("text") is None]
            if not waiting:
                break
            left = deadline - time.monotonic()
            if left <= 0:
                raise DictationError("The take is still being heard.", 504)
            _heard.wait(min(left, 0.5))
    return take.joined()


class BoundedTimeout(DictationError):
    """A call that ran past its bound. What that costs is the caller's to say."""


def run_bounded(name: str, seconds: float, call: Callable[[], Any]) -> Any:
    """Run ``call`` off this thread, within ``seconds``, in this thread's own scope.

    Whatever ``call`` raised is re-raised here, ``BaseException`` included, so a decode that died
    never reads as one that merely ran late.
    """
    box: List[Any] = []
    done = threading.Event()
    context = thread_scope()

    def run() -> None:
        try:
            box.append(context.run(call))
        except BaseException as error:  # noqa: BLE001 - handed back to the caller's own handler
            box.append(error)
        finally:
            done.set()

    threading.Thread(target=run, name=name, daemon=True).start()
    if not done.wait(seconds):
        raise BoundedTimeout(f"{name} didn't answer in {seconds:.0f}s.", 504)
    answer = box[0] if box else None
    if isinstance(answer, BaseException):
        raise answer
    return answer


def _upload_whole(take: Take) -> str:
    """Sends a cloud take's audio whole, once, at its Confirm — and drops it at either end."""
    parts = [take.pieces[index].get("data") or b"" for index in take.order]
    content_type = next(
        (take.pieces[index].get("type") for index in take.order if take.pieces[index].get("type")),
        "audio/webm",
    )
    try:
        if sum(len(part) for part in parts) > MAX_BYTES:
            raise DictationError("The recording is too long.", 413)
        if not any(parts):
            return ""
        whole = _joined_wav(parts)
        handed, handed_type = (
            (whole, "audio/wav") if whole is not None else (parts, content_type)
        )
        try:
            return _landed(
                run_bounded(
                    "gots-dictation-upload",
                    CLOUD_SECONDS,
                    lambda: _temp(handed, handed_type, transcribe_result),
                )
            )
        except BoundedTimeout:
            # A vendor decode can't be interrupted, so the take fails rather than promising the app an
            # answer the provider has stopped producing.
            raise DictationError("The take couldn't be uploaded to its provider in time.", 504) from None
    finally:
        with _takes_lock:
            take.drop_audio()


def _heard_model(state: Dict[str, Any], take: Take) -> str:
    """The model that did the work: this take's own for one it heard, else the provider's own.

    A take this host heard was decoded by the model its first Piece fixed, and its words went
    through the route recorded with it. One that left the host is decoded by whichever provider its
    Confirm resolves, so that route's own model — or Hermes's default for it — is what can be named;
    a host that can't name it answers nothing rather than the local model's name, so a row never
    pairs a provider with a model it never ran (ADR 0082).
    """
    if not take.cloud:
        return str(take.model or state.get("model") or "")
    name = str((state.get("provider") or {}).get("name") or "")
    if not name or name == "none":
        return ""
    # Imported here: `speech` reads this module at import, so a top-level import would be a cycle.
    from . import speech

    try:
        cfg = hermes_media.stt_config() if hermes_media.available() else _local_config(_tools())
    except Exception:
        # The host itself can't be read: a fact about the host, not a model it declined to name.
        logger.debug("gots: couldn't read the host's speech settings", exc_info=True)
        return ""
    return speech.provider_model(name, cfg)


def _behind(state: Dict[str, Any], take: Take) -> Tuple[str, str]:
    """The provider and model behind a take, as far as the host can name them."""
    name = (
        take.provider
        if not take.cloud
        else str((state.get("provider") or {}).get("name") or "")
    )
    return name, _heard_model(state, take)


def confirm(
    profile: Optional[Any],
    take_id: str,
    count: int,
    *,
    level: Optional[str] = None,
    model: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    """Ends a take and answers for the whole of it, in the one call that carries words.

    ``count`` is how many Pieces the app sent; a host holding fewer refuses with ``MissingPieces``
    and exactly the indexes it is missing, so a dropped upload cannot land a short take. A complete
    take is drained, tidied at the bot's level, and answered once; the entry goes as it is answered.
    The tidying runs whatever route heard the take: one this host decoded, and one it uploaded to a
    vendor, are both tidied here (ADR 0263).
    """
    from . import dictation_cleanup

    state = info(level)
    if not state.get("ready"):
        raise DictationError(state.get("reason") or "Dictation is off on the host.", 409)
    if isinstance(count, bool) or not isinstance(count, int) or not 1 <= count <= MAX_PIECES:
        raise DictationError("A Confirm needs the number of Pieces the take has.", 400)
    key = (str(profile or ""), str(take_id))
    with _takes_lock:
        _expire()
        take = _takes.get(key)
    if take is None:
        raise MissingPieces(range(count), "The host no longer holds this take. Send it again.")
    if take.live is not None or take.live_opening:
        raise DictationError("This take is streaming.", 409)
    missing = [index for index in range(count) if index not in take.pieces]
    if missing:
        raise MissingPieces(missing)
    try:
        heard = _upload_whole(take) if take.cloud else _drain(take)
        answer = dictation_cleanup.finish(
            heard,
            take.vocabulary,
            hint=take.hint,
            prompt=dictation_cleanup.DictationCleanupPrompt.ForLevel(level).Build(),
            model=model,
        )
    except BaseException:
        # A take that could not be answered ends here too: the app's Retry starts another under a
        # fresh id, so this entry could never be confirmed again and its audio must not sit.
        with _takes_lock:
            if _takes.get(key) is take:
                _drop(key)
        raise
    provider, heard_model = _behind(state, take)
    with _takes_lock:
        if _takes.get(key) is take:
            _drop(key)
    return {
        "text": answer["text"],
        "heard": heard,
        "ms": take.spoken(),
        "level": answer["level"],
        "cleaned": bool(answer["cleaned"]),
        "provider": provider,
        "model": heard_model,
    }


def cancel(profile: Optional[Any], take_id: str) -> bool:
    """Takes a take off the host at once: its words and its audio, without waiting for its window."""
    key = (str(profile or ""), str(take_id))
    with _takes_lock:
        _expire()
        _cancelled[key] = time.monotonic()
        # Bound even if a client floods Cancel with randomly generated ids.
        if len(_cancelled) > 4000:
            _cancelled.pop(next(iter(_cancelled)))
        _reap()
        return _drop(key) is not None


def _live_config(state: Dict[str, Any]) -> Optional[Tuple[Any, Dict[str, Any], str]]:
    """Probe the host's actual live wire (not a vendor-name guess); no connection or settings write."""
    route = state.get("provider") or {}
    provider = str(route.get("name") or "")
    if not state.get("ready") or not route.get("cloud") or provider not in LIVE_PROVIDERS:
        return None
    wire = module("speech.transcription.streaming")
    if wire is None or not callable(getattr(wire, "open_streaming_session", None)):
        return None
    try:
        # Gots explicitly chooses true live dictation for the selected cloud provider. This is a
        # per-call config, not an edit of the host's desktop/CLI settings. Pin the resolved provider
        # so auto-resolution cannot silently move the audio to a different recipient.
        cfg = hermes_media.stt_config() if hermes_media.available() else _local_config(_tools())
        cfg = {**cfg, "provider": provider, "streaming": True}
        if not wire.streaming_available(cfg):
            return None
        return wire, cfg, provider
    except Exception:
        logger.debug("gots: live dictation cannot be offered", exc_info=True)
        return None


def live_info(state: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    found = _live_config(state)
    return {"provider": found[2], "rate": 16000} if found else None


def stream_start(profile: Optional[Any], take_id: str, expected_provider: str) -> Dict[str, Any]:
    """Reserve one profile's take before opening Hermes's realtime session; no audio yet."""
    found = _live_config(info())
    if found is None or found[2] != expected_provider:
        raise DictationError("Live transcription is unavailable for this provider.", 409)
    wire, cfg, provider = found
    key = (str(profile or ""), str(take_id))
    with _takes_lock:
        _expire()
        if key in _cancelled:
            raise DictationError("This take was cancelled.", 409)
        if any(held[0] == key[0] for held in _takes):
            raise DictationError("This bot is already hearing a take.", 409)
        take = Take(cloud=True, provider=provider, hint="", vocabulary=())
        take.live_opening = True
        _takes[key] = take
        _reap()
    session = None
    try:
        session = wire.open_streaming_session(stt_config=cfg)
        if session is None or getattr(session, "provider", None) != provider:
            raise DictationError("The live transcription session could not open.", 502)
        with _takes_lock:
            if _takes.get(key) is not take:
                raise DictationError("This take was cancelled.", 409)
            take.live = session
            take.live_opening = False
            # The batch model is not necessarily the realtime model. Ask the session first; xAI's
            # current session exposes its actual model in its server URL, not a model attribute.
            take.model = str(getattr(session, "model", "") or "")
            if not take.model and provider == "elevenlabs":
                take.model = str(getattr(wire, "ELEVENLABS_REALTIME_MODEL", "") or "")
            if not take.model and provider == "xai":
                from urllib.parse import parse_qs, urlsplit
                take.model = parse_qs(urlsplit(str(getattr(session, "url", ""))).query).get("model", [""])[0]
            take.touched = time.monotonic()
        return {"provider": provider}
    except BaseException:
        if session is not None:
            session.cancel()
        with _takes_lock:
            if _takes.get(key) is take:
                _drop(key)
        raise


def abort_live(profile: Optional[Any], take_id: str) -> None:
    """Release a malformed live request without touching an upload or an already-finishing take."""
    key = (str(profile or ""), str(take_id))
    with _takes_lock:
        take = _takes.get(key)
        if take is not None and take.live is not None and not take.live_finishing:
            cancel(profile, take_id)


def stream_frame(profile: Optional[Any], take_id: str, index: int, pcm: bytes) -> Dict[str, Any]:
    """Feed a sequential raw PCM frame, answer the latest full partial snapshot."""
    key = (str(profile or ""), str(take_id))
    with _takes_lock:
        _expire()
        take = _takes.get(key)
        if take is None or take.live is None or take.live_finishing:
            raise DictationError("This live take has ended.", 409)
        # Once a frame is refused the sequence is no longer whole. Release the slot on the host
        # rather than relying on a best-effort client DELETE before its complete-file fallback.
        try:
            if not pcm or len(pcm) % 2 or len(pcm) > LIVE_FRAME_BYTES:
                raise DictationError("The live audio frame is invalid.", 400)
            if isinstance(index, bool) or not isinstance(index, int) or index != take.live_index:
                raise DictationError("A live audio frame arrived out of order.", 409)
            if take.live_bytes + len(pcm) > LIVE_MAX_BYTES:
                raise DictationError("The live take is too long.", 413)
            # Limit the upstream thread's backlog as well as total duration. The SDK's queue is not
            # bounded; if it is stuck the client will fall back to its retained recording.
            pending = getattr(take.live, "_audio", None)
            done = getattr(take.live, "_done", None)
            if isinstance(done, threading.Event) and done.is_set():
                raise DictationError("The live transcription session ended early.", 502)
            if isinstance(pending, queue.Queue) and pending.qsize() >= 40:
                raise DictationError("The live transcription connection is too slow.", 503)
            take.live.push_audio(pcm)
            take.live_bytes += len(pcm)
            take.live_index += 1
            take.touched = time.monotonic()
            return {"index": index, "text": str(take.live.partial_transcript() or "")}
        except Exception:
            cancel(profile, take_id)
            raise


def stream_finish(
    profile: Optional[Any], take_id: str, count: int, *,
    level: Optional[str] = None, model: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    """Flush the live provider and run the same hosted cleanup, never land provisional text."""
    from . import dictation_cleanup

    key = (str(profile or ""), str(take_id))
    with _takes_lock:
        _expire()
        take = _takes.get(key)
        if take is None or take.live is None or take.live_finishing:
            raise DictationError("This live take has ended.", 409)
        if isinstance(count, bool) or not isinstance(count, int) or count != take.live_index:
            cancel(profile, take_id)
            raise DictationError("Some live audio did not reach the host.", 409)
        take.live_finishing = True
        take.touched = time.monotonic()
    try:
        result = take.live.finalize() if count else {"success": True, "transcript": "", "provider": take.provider}
        if not result.get("success") or result.get("provider") != take.provider:
            # Vendor errors can include credentials or URLs. The UI can safely use its fallback.
            raise DictationError("Live transcription failed.", 502)
        heard = _landed(result)
        with _takes_lock:
            if _takes.get(key) is not take:
                raise DictationError("This take was cancelled.", 409)
        answer = dictation_cleanup.finish(
            heard, take.vocabulary, hint=take.hint,
            prompt=dictation_cleanup.DictationCleanupPrompt.ForLevel(level).Build(), model=model,
        )
        with _takes_lock:
            if _takes.get(key) is not take:
                raise DictationError("This take was cancelled.", 409)
        return {
            "text": answer["text"], "heard": heard,
            "ms": round(take.live_bytes / 32),
            "level": answer["level"], "cleaned": bool(answer["cleaned"]),
            "provider": take.provider, "model": take.model or "",
        }
    finally:
        with _takes_lock:
            if _takes.get(key) is take:
                _drop(key)
