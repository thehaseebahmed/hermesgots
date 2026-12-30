"""The host's speech model: what hears a dictation, and the model a dictation's cleanup runs on.

A dictation is heard on the host's own faster-whisper, and Hermes names that model in
``config.yaml``'s ``stt.local.model`` — a file only Hermes writes. The Dictation tab picks it from
the models this module lists, so a pick is that one key, written through Hermes's own round-trip
YAML writer: every other speech setting, and the rest of the file with its comments, stays. The
model a pick leaves in place is read on the next clip, never mid-clip, as a bot's vocabulary is.

The same section holds every other setting that decides how a bot's speech is heard, and the
Speech-to-text page draws them all (ADR 0063): ``stt_settings`` answers the page in one read — the
explicit values, Hermes's own defaults, the provider Hermes resolves, each provider's key presence
and the model catalogues — and ``set_stt_value`` writes one dotted path, or clears it back to the
host's default with ``None``. No value of a key is ever read: a provider is reported as having one
or not.

Three things are kept beside it in the host's settings store, per bot:

- the model a finished dictation's cleanup runs on, where the host grants the plugin its
  model-override permission (``llm.model_override`` and ``llm.provider_override``; ADR 0036). It is
  read per request, so it survives a plugin restart, and it is dropped where the permission is not
  granted: cleanup then runs on the bot's own model.
- the level a finished dictation is cleaned up at — none, light, medium or high (ADR 0066) — read
  per request, defaulting to light where the bot has never picked one.
- the last model that actually loaded. A pick Hermes can't load — a download that failed, a file
  the host can't read — falls back to that model rather than costing the user their dictation, and
  the failure is kept, once, for the app to show. A model that failed is never remembered as the one
  in play, so the fallback can't poison itself.

A local take is always heard with its Hearing prompt (ADR 0067, ADR 0255): nothing here decides it.

The catalogue is Hermes's local faster-whisper family with the download each model costs. Nothing
here says how fast a model hears: `speech_probe` times this host's own hearing on a short recording
and keeps the result with the model it was taken on (ADR 0075), and a row without a measurement says
so rather than quoting a figure nobody timed. Nothing here loads a model either: `dictation.warm`
does, and this module decides what a failure means.
"""

from __future__ import annotations

import logging
import os
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Sequence

from . import config_keys, credentials, dictation, dictation_cleanup, hermes_modules, speech_probe
from .store import get_setting, put_setting

logger = logging.getLogger(__name__)

# Hermes's own default when ``stt.local.model`` is unset.
DEFAULT_MODEL = "base"
CLEANUP_KEY = "speech_cleanup_model"
LEVEL_KEY = "speech_cleanup_level"
STT_KEY = "stt"

# The catalogue is Hermes's local faster-whisper family, with the download a pick is weighed on and
# the repository the name resolves to — which is how a downloaded model is found in the Hugging Face
# cache, whose layout is not ours.
MODELS: Sequence[Dict[str, Any]] = (
    {"name": "tiny", "size_mb": 75, "repo": "Systran/faster-whisper-tiny"},
    {"name": "base", "size_mb": 145, "repo": "Systran/faster-whisper-base"},
    {"name": "small", "size_mb": 484, "repo": "Systran/faster-whisper-small"},
    {"name": "distil-small.en", "size_mb": 332, "repo": "Systran/faster-distil-whisper-small.en"},
    {"name": "distil-medium.en", "size_mb": 789, "repo": "Systran/faster-distil-whisper-medium.en"},
    {"name": "distil-large-v3", "size_mb": 1510, "repo": "Systran/faster-distil-whisper-large-v3"},
    {"name": "large-v3-turbo", "size_mb": 1620, "repo": "mobiuslabsgmbh/faster-whisper-large-v3-turbo"},
    {"name": "medium", "size_mb": 1530, "repo": "Systran/faster-whisper-medium"},
    {"name": "large-v3", "size_mb": 3090, "repo": "Systran/faster-whisper-large-v3"},
)

# Hermes resolves these two spellings of a model it knows.
ALIASES = {"large": "large-v3", "turbo": "large-v3-turbo"}

DENIED = "This host doesn't let Gots pick the model. Allow it with `hermes plugins enable gots`."


class Withheld(Exception):
    """The host doesn't grant the plugin the model-override permission (``research.llm_gate``)."""


def catalogue() -> List[Dict[str, Any]]:
    """The models a pick can be made from, without the download's own repository name."""
    return [{key: value for key, value in entry.items() if key != "repo"} for entry in MODELS]


def names() -> List[str]:
    return [str(entry["name"]) for entry in MODELS]


def _entry(name: str) -> Optional[Dict[str, Any]]:
    for entry in MODELS:
        if entry["name"] == name:
            return entry
    return None


def clean_model(value: Any) -> str:
    """A model name as this host spells it, or ValueError saying which one it can't hear.

    A name Hermes resolves from a spelling it knows (``large``) is kept as the model it means, so
    the file never holds two names for one download.
    """
    if not isinstance(value, str) or not value.strip():
        raise ValueError("Name a speech model.")
    name = ALIASES.get(value.strip().lower(), value.strip().lower())
    if _entry(name) is None:
        raise ValueError(f"{value.strip()} isn't a speech model this host can use.")
    return name


def _stt(config_path: Path, strict: bool = False) -> Dict[str, Any]:
    """The ``stt`` section of the profile's ``config.yaml``, as Hermes reads it."""
    cfg = config_keys.load(config_path, strict=strict)
    section = cfg.get(STT_KEY) if cfg else None
    return section if isinstance(section, dict) else {}


def _write_stt(config_path: Path, section: Dict[str, Any]) -> None:
    """Writes the whole ``stt`` section back, as ``hermes`` would: one pass, comments kept."""
    from utils import atomic_roundtrip_yaml_update

    atomic_roundtrip_yaml_update(config_path, STT_KEY, section)


def _model_of(stt: Dict[str, Any]) -> str:
    local = stt.get("local") if isinstance(stt.get("local"), dict) else {}
    name = local.get("model") if isinstance(local, dict) else None
    return name.strip() if isinstance(name, str) and name.strip() else DEFAULT_MODEL


def cache_roots(stt: Dict[str, Any]) -> List[Path]:
    """Where a speech model would be on disk: Hermes's ``download_root`` first, then the HF cache."""
    roots: List[Path] = []
    local = stt.get("local") if isinstance(stt.get("local"), dict) else {}
    configured = local.get("download_root") if isinstance(local, dict) else None
    if isinstance(configured, str) and configured.strip():
        roots.append(Path(configured).expanduser())
    try:
        from huggingface_hub.constants import HF_HUB_CACHE

        roots.append(Path(HF_HUB_CACHE))
    except Exception:
        home = os.environ.get("HF_HOME")
        roots.append(
            Path(home).expanduser() / "hub" if home else Path.home() / ".cache/huggingface/hub"
        )
    return roots


def downloaded(entry: Dict[str, Any], roots: Sequence[Path]) -> bool:
    """Whether this model is already on the host, so a take on it doesn't wait for a download."""
    repo = str(entry.get("repo") or "")
    folders = [f"models--{repo.replace('/', '--')}", str(entry["name"])]
    for root in roots:
        for folder in folders:
            if (root / folder).exists():
                return True
    return False


def read(
    config_path: Path,
    path: Path,
    gate: Dict[str, bool],
    with_stt: bool = False,
    stt: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """The host's speech settings as the Dictation tab draws them: the pick, the list, the measurement.

    ``with_stt`` adds the whole ``stt`` block the Speech-to-text page draws, built from the read
    this function already did, so one request parses ``config.yaml`` once. A host that declares no
    ``stt`` defaults answers without it — the feature absent, not a read that failed. ``stt`` is the
    section a caller already read, so a route that measured before answering parses the file once.
    """
    if stt is None:
        stt = _stt(config_path)
    model = _model_of(stt)
    roots = cache_roots(stt)
    present = _present(roots)
    probe = speech_probe.state(path, sizes(), present)
    measured = probe.pop("models")
    rows: List[Dict[str, Any]] = []
    seen = False
    for entry in MODELS:
        here = entry["name"] == model
        seen = seen or here
        have = entry["name"] in present
        taken = measured.get(entry["name"])
        rows.append(
            {
                "name": entry["name"],
                "size_mb": entry["size_mb"],
                "downloaded": have,
                "in_use": here,
                "downloading": here and not have,
                "measured": _measurement(taken),
                "keeps_up": None if taken is None else speech_probe.keeps_up(taken),
                "recommended": entry["name"] == probe["recommended"],
            }
        )
    if not seen:
        rows.insert(
            0,
            {
                "name": model,
                "size_mb": None,
                "downloaded": False,
                "in_use": True,
                "downloading": False,
                "measured": None,
                "keeps_up": None,
                "recommended": False,
            },
        )
    payload = {
        "model": model,
        "models": rows,
        "probe": {"measured": len(measured), **probe},
        "cleanup": cleanup_state(path, gate),
        "provider": dictation.heard_by_config(stt),
    }
    if with_stt:
        try:
            payload["stt"] = stt_settings(config_path, stt)
        except ImportError:
            logger.debug("gots: this host declares no speech settings", exc_info=True)
    return payload


def sizes() -> Dict[str, int]:
    """The catalogue's download figure per model, which a measurement's recommendation weighs by."""
    return {str(entry["name"]): int(entry["size_mb"]) for entry in MODELS}


def _present(roots: Sequence[Path]) -> List[str]:
    """The catalogue's models this host already has on disk, in the catalogue's own order."""
    return [str(entry["name"]) for entry in MODELS if downloaded(entry, roots)]


def _measurement(taken: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """One row's measurement as the page draws it: the factor it heard at, and when it was taken."""
    if not isinstance(taken, dict) or not isinstance(taken.get("realtime"), (int, float)):
        return None
    return {"realtime": taken["realtime"], "at": taken.get("at")}


def probe(config_path: Path, path: Path, gate: Dict[str, bool]) -> Dict[str, Any]:
    """Times this host's own hearing on the models it has, and answers the page as it then stands.

    Only the models this machine has no measurement for are heard: a probe is once per model, kept
    here rather than in a client's hands, and a model downloaded after the last one is measured on
    the next ask without costing the others a second decode.

    ``speech_probe.Busy`` is a take being heard and ``speech_probe.Unavailable`` is a host with
    nothing to time; both are the route's to turn into its own answer, and neither writes a record.
    """
    stt = _stt(config_path)
    model = _model_of(stt)
    held = speech_probe.here(path)
    missing = [name for name in speech_probe.models_present(_present(cache_roots(stt)), model)
               if name not in held]
    if missing:
        speech_probe.measure(path, missing, keep=held)
    return read(config_path, path, gate, with_stt=True, stt=stt)


def set_model(config_path: Path, value: Any) -> str:
    """Makes ``value`` the host's speech model in ``config_path``, and answers the name it saved.

    ValueError names a model this host can't hear, before anything is written; a write Hermes
    refuses raises as it is, with the file untouched, so the model in place is still the old one.
    """
    name = clean_model(value)
    stt = _stt(config_path, strict=True)
    if _model_of(stt) == name:
        return name
    local = stt.get("local") if isinstance(stt.get("local"), dict) else {}
    section = {**stt, "local": {**local, "model": name}}
    _write_stt(config_path, section)
    return name


# ---- The whole ``stt`` section, one key at a time (ADR 0063) --------------------------------

# The key the schema never seeds: a stored value is an explicit pick, and absent means Hermes's own
# resolver decides, which is a real state and why it is the row's first choice.
PROVIDER_KEY = "stt.provider"
# Hermes declares these per provider and this page does not carry them: a URL typed on a phone that
# silently breaks transcription, and a secret this app never holds (ADR 0063). A bot's profile does
# carry a provider's two connection settings now (ADR 0255), on a screen of their own — this is the
# host's schema tab, and it draws neither.
HIDDEN = frozenset({"base_url", "api_key"})
TURNED_OFF = "Speech-to-text is turned off on this host."
NOTHING_USABLE = dictation.NO_PROVIDER

# The speech providers whose runtime reads a ``base_url`` out of their own ``stt.<name>`` section:
# openai (``speech/transcription/cloud.py``'s ``_resolve_openai_audio_client_config``), elevenlabs and
# xai (that module's own ``base_url`` reads), and deepinfra (``hermes_cli.models.deepinfra_base_url``).
# Groq's address is a module constant read from ``GROQ_BASE_URL`` at import, and Mistral's is its SDK's
# default, so a field for either would write a key nothing reads — the one shape this page refuses to
# draw. A host that starts reading another provider's section needs one name added here.
BASE_URL_PROVIDERS = ("openai", "elevenlabs", "xai", "deepinfra")


def _defaults() -> Dict[str, Any]:
    """Hermes's own ``stt`` defaults: the keys the page draws, and what each row falls back to.

    Read per call, never cached: a test, or a second host in the same process, installs its own.
    """
    from hermes_cli.config_defaults import DEFAULT_CONFIG

    section = DEFAULT_CONFIG.get(STT_KEY) if isinstance(DEFAULT_CONFIG, dict) else None
    if not isinstance(section, dict) or not section:
        raise ImportError("no stt defaults")
    return section


def _flatten(section: Dict[str, Any], prefix: str = STT_KEY) -> Dict[str, Any]:
    """A section as the dotted paths Hermes spells it by, minus the ones this page never carries."""
    return {
        path: value
        for path, value in config_keys.walk(section, prefix)
        if path.rsplit(".", 1)[-1] not in HIDDEN
    }


# The two spellings Hermes gives a provider's model: ElevenLabs' is ``model_id``; every other
# provider's is ``model``. Which one a provider takes is read from its own schema block below, so a
# provider whose schema spells it a third way is named without teaching this module a table.
MODEL_FIELDS = ("model", "model_id")


def provider_model(provider: str, section: Dict[str, Any]) -> str:
    """The model ``provider`` transcribes with, as ``section`` (an ``stt`` block) or its default says.

    The field read is the one the host's own schema declares for that provider, so a model the bot
    has written is what the vendor is asked for, and a bot that never picked one is on the host's
    default. A provider this host can name neither way — one the defaults don't declare, a host
    shipping no defaults at all, or a default that is the empty string — answers ``""``: a row
    records no model rather than a model the provider never ran (ADR 0082).
    """
    name = str(provider or "").strip().lower()
    if not name:
        return ""
    block = (section or {}).get(name) if isinstance(section, dict) else None
    block = block if isinstance(block, dict) else {}
    try:
        defaults = _flatten(_defaults())
    except Exception:
        logger.debug("gots: this host declares no speech defaults", exc_info=True)
        defaults = {}
    field = next(
        (one for one in MODEL_FIELDS if f"{STT_KEY}.{name}.{one}" in defaults),
        MODEL_FIELDS[0],
    )
    stated = block.get(field)
    if isinstance(stated, str) and stated.strip():
        return stated.strip()
    default = defaults.get(f"{STT_KEY}.{name}.{field}")
    return default.strip() if isinstance(default, str) and default.strip() else ""


def stt_available() -> bool:
    """Whether this host declares the speech settings the page draws: no defaults, no feature."""
    try:
        return bool(_defaults())
    except Exception:
        return False


def keys_available() -> bool:
    """Whether this host can write a provider's key from the page: the settings and the lifecycle."""
    if not stt_available():
        return False
    try:
        from hermes_cli import credential_lifecycle
        from hermes_cli.web_routers import _common  # noqa: F401  (the mask rule write_key asks)

        return callable(getattr(credential_lifecycle, "save_provider_env_credential", None))
    except Exception:
        return False


def _provider_names(defaults: Dict[str, Any]) -> List[str]:
    """The providers whose settings this page draws: every block of settings but ``local``.

    Local's settings are the page's own *Local* card, so it gets no row and no drill-in page (ADR 0063).
    """
    return [name for name, value in defaults.items() if isinstance(value, dict) and name != "local"]


def _pick_names(providers: List[str], explicit: Optional[str], resolved: str) -> List[str]:
    """What the **Provider** pick offers: ``local`` first, then the host's providers, then this bot's own.

    ``local`` is not a provider block, so the list above never held it; the last term keeps a route with
    no page here — ``local_command``, say — selectable rather than invisible.
    """
    names = ["local", *providers]
    for name in (explicit, resolved):
        if name and name != "none" and name not in names:
            names.append(name)
    return names


def _provider_entries(
    names: Sequence[str],
    lookup: Optional[Callable[[str], Any]],
    section: Optional[Dict[str, Any]] = None,
) -> List[Dict[str, Any]]:
    """Providers as the page reads them. A provider with no key to check carries no ``key_set``, so
    "needs none" is not spelled the same way as "this host couldn't ask".

    ``masked`` is ``mask_secret``'s output for the provider's key, ``env`` the variable it lives in —
    the label a form's field wears, as a provider's does on the LLM Providers page — and ``base_url``
    the address the bot holds for a provider whose runtime reads one (``BASE_URL_PROVIDERS``): a bot's
    profile draws all of them on that provider's own screen, so a reader edits what the host holds
    rather than a guess at it (ADR 0255). A provider that takes neither carries neither field, and the
    app draws no field for one — a host from before this read sends no ``base_url`` at all, which is
    the same absence.
    """
    entries: List[Dict[str, Any]] = []
    for name in names:
        entry: Dict[str, Any] = {"name": name}
        keyed = _key_set(name, lookup)
        if keyed is not None:
            entry["key_set"] = keyed
        variable = credentials.KEY_ENV.get(name)
        if variable is not None:
            entry["env"] = variable
        masked = _provider_mask(name, lookup)
        if masked is not None:
            entry["masked"] = masked
        if name in BASE_URL_PROVIDERS:
            entry["base_url"] = _provider_base_url(name, section)
        entries.append(entry)
    return entries


def _provider_mask(provider: str, lookup: Optional[Callable[[str], Any]]) -> Optional[str]:
    """One speech provider's key as its mask, or ``None`` where the host holds none.

    The mask is ``mask_secret``'s own output — the first four and last four characters, and ``***``
    under its floor — so a key reaches the app as a string it can draw and never as one it could
    send back. A provider with no key variable (``local``) answers ``None``: there is nothing to
    mask, and no field for the app to draw. A provider Hermes reads from more than one variable
    (``credentials.key_vars``) is answered by the first that holds a key. A host without the mask
    raises ImportError, which the route answers with a 501 rather than with a *Not set* the bot
    doesn't hold — the rule every credential read in this plugin keeps.

    ``lookup`` is the host's env read, resolved once by the caller as ``_key_set``'s is: the rows
    ask about the same names, and a read per provider would import the same function for each.
    """
    variables = credentials.key_vars(provider)
    if not variables or lookup is None:
        return None
    for variable in variables:
        try:
            value = lookup(variable)
        except Exception:
            logger.debug("gots: couldn't read %s's key", provider, exc_info=True)
            return None
        if value:
            return credentials.mask(str(value))
    return None


def _provider_base_url(provider: str, section: Optional[Dict[str, Any]]) -> str:
    """The address a bot holds for one speech provider, or ``""`` where it dials the vendor's own.

    Read from the provider's own ``stt.<name>`` block, which is where the runtime looks for it — the
    section the caller already parsed, never a second read of ``config.yaml``. A value that is not a
    string is no address at all, so a file a hand edit broke reads as the provider's own.
    """
    block = section.get(provider) if isinstance(section, dict) else None
    value = block.get("base_url") if isinstance(block, dict) else None
    return value.strip() if isinstance(value, str) else ""


def _catalogues() -> Dict[str, List[str]]:
    """Each provider's model catalogue, where Hermes ships one; DeepInfra's is read live by the host.

    Hermes ships the catalogue in ``speech.transcription.settings``; older hosts keep it in
    ``tools.transcription_common``, and ``hermes_modules.attr`` reads the current name first.
    """
    try:
        catalog = hermes_modules.attr(
            "STT_MODEL_CATALOG", "speech.transcription.settings", "tools.transcription_common"
        )
    except Exception:
        logger.debug("gots: no speech model catalogues on this host", exc_info=True)
        return {}
    if not isinstance(catalog, dict):
        return {}
    return {
        str(name): [str(model) for model in models]
        for name, models in catalog.items()
        if isinstance(models, (list, tuple)) and models
    }


def _key_set(provider: str, lookup: Optional[Callable[[str], Any]]) -> Optional[bool]:
    """Whether the host holds this provider's key — a boolean, never the value, None where unknown.

    ``lookup`` is the host's own dotenv-aware env read, resolved once by the caller and handed down:
    the rows and the pick ask about the same names, and a read per provider would import the same
    function for each of them. A provider with no key variable (``local``) answers ``None``, as does
    a host with no credential pool at all (``lookup`` is ``None``): the entry says nothing about a
    key rather than claiming there is none. A provider Hermes reads from more than one variable
    (``credentials.key_vars``) is keyed when any of them holds a value.
    """
    variables = credentials.key_vars(provider)
    if not variables or lookup is None:
        return None
    for variable in variables:
        try:
            if lookup(variable):
                return True
        except Exception:
            logger.debug("gots: couldn't ask for %s's key", provider, exc_info=True)
            return None
    return False


def _on(section: Dict[str, Any]) -> bool:
    value = section.get("enabled", True)
    if isinstance(value, str):
        return value.strip().lower() not in ("false", "no", "off", "0", "")
    return bool(value)


def _resolved(section: Dict[str, Any]) -> Dict[str, Optional[str]]:
    """Which provider Hermes would use, and its reason where it can use none."""
    name = dictation.provider_name(section)
    if not name:
        return {"name": "", "reason": None}
    if name != "none":
        return {"name": name, "reason": None}
    return {"name": "none", "reason": NOTHING_USABLE if _on(section) else TURNED_OFF}


def stt_settings(config_path: Path, section: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """The page's one read: what the file holds, what Hermes defaults to, and who hears a take.

    ``section`` is the ``stt`` block a caller already read — the Dictation tab's own read — so one
    request parses ``config.yaml`` once. Raises ImportError where this host declares no ``stt``
    defaults, which is the feature absent rather than a read that failed.
    """
    if section is None:
        section = _stt(config_path)
    defaults_section = _defaults()
    defaults = _flatten(defaults_section)
    known = {*defaults.keys(), PROVIDER_KEY}
    values = {key: value for key, value in _flatten(section).items() if key in known}
    pick = values.get(PROVIDER_KEY)
    catalogues = _catalogues()
    resolved = _resolved(section)
    providers = _provider_names(defaults_section)
    explicit = pick.strip() if isinstance(pick, str) and pick.strip() else None
    # One credential read for the whole answer: the rows and the pick ask the same names of the same
    # host, so the host's env read is resolved here and handed down rather than imported per provider.
    try:
        lookup = credentials.env_lookup()
    except Exception:
        logger.debug("gots: no credential read on this host", exc_info=True)
        lookup = None
    return {
        "values": values,
        "defaults": defaults,
        "provider": {
            **resolved,
            "explicit": explicit,
        },
        "providers": _provider_entries(providers, lookup, section),
        "choices": _provider_entries(
            _pick_names(providers, explicit, resolved["name"]), lookup, section
        ),
        "models": catalogues,
    }


def _checked(key: Any, value: Any) -> Any:
    """``value`` as the key it names takes it, or ValueError before anything is written."""
    defaults = _flatten(_defaults())
    if not isinstance(key, str) or key not in {*defaults.keys(), PROVIDER_KEY}:
        raise ValueError(f"{key} isn't a speech setting this page can write.")
    if value is None:
        return None
    sample = defaults.get(key)
    if key == PROVIDER_KEY:
        if not isinstance(value, str) or not value.strip():
            raise ValueError("A provider pick needs a provider's name, or nothing for Automatic.")
        return value.strip()
    kind = config_keys.kind_of(sample)
    if kind is None:
        raise ValueError(f"{key} isn't a speech setting this page can write.")
    return config_keys.coerce(key, kind, value)


def set_stt_value(config_path: Path, key: Any, value: Any = None) -> None:
    """Writes one dotted key in ``config_path``'s ``stt`` section; ``None`` clears it.

    One path through Hermes's round-trip writer, so a comment, the section's order and a block this
    page doesn't model — a plugin provider's own, a ``base_url`` — all survive, and clearing a key
    removes that key alone. ValueError names a key the page may not write, or a value the key it
    names can't hold, before the file is touched.
    """
    config_keys.write(config_path, str(key), _checked(key, value))


def _key_variables(provider: Any) -> tuple[str, ...]:
    """The variables a provider's key may live in, or ValueError naming a provider with none."""
    name = str(provider or "").strip()
    variables = credentials.key_vars(name)
    if not variables:
        raise ValueError(f"{name or 'No provider'} takes no API key from this page.")
    return variables


def write_key(config_path: Path, provider: Any, key: Any) -> Dict[str, Any]:
    """Writes one speech provider's API key and answers the page as it now reads.

    The write is Hermes's credential lifecycle, as LLM Providers' is, so the config mirrors and the
    credential pool agree with ``.env``. The key is trimmed once, a mask is refused on the host's own
    rule, and the key is never logged, echoed or named in a refusal: the answer carries only
    ``key_set``. ValueError for a mask, an empty key or a provider with no key; ImportError where
    this host has no lifecycle, which the route answers with a 501.
    """
    from . import llm_providers

    variable = _key_variables(provider)[0]
    typed = llm_providers._typed_key(key)
    if not typed:
        raise ValueError("A key can't be empty.")
    # A line break would start a second `.env` entry, so a key holding one is no key.
    if any(char in typed for char in "\r\n\0"):
        raise ValueError("A key is one line.")
    llm_providers._refuse_preview(typed)
    from hermes_cli.credential_lifecycle import save_provider_env_credential

    save_provider_env_credential(variable, typed)
    return stt_settings(config_path)


def remove_key(config_path: Path, provider: Any) -> Dict[str, Any]:
    """Removes one speech provider's API key and answers the page as it now reads.

    Every variable Hermes may read that key from is cleared, so a provider keyed by either of
    Gemini's names reads *Not set* afterwards. Idempotent, since the lifecycle's removal is: a key
    already absent is the same answer.
    """
    variables = _key_variables(provider)
    from hermes_cli.credential_lifecycle import remove_provider_env_credential

    for variable in variables:
        remove_provider_env_credential(variable)
    return stt_settings(config_path)


def write_base_url(config_path: Path, provider: Any, base_url: Any) -> Dict[str, Any]:
    """Point one speech provider at another address — or back at its own — and answer the page.

    The address lives in the provider's own ``stt.<name>`` block, which is where the runtime reads
    it, and it is written through Hermes's round-trip writer so a comment and the section's order
    survive. Only the providers whose runtime reads that key take one (``BASE_URL_PROVIDERS``): groq
    and mistral read their address from a module constant or their SDK, so a write for either is
    refused in a sentence rather than landing where nothing reads it.

    An empty address takes the key out again, so the provider dials the vendor's own — clearing the
    field is how the app asks for that. A URL this host couldn't dial is refused in the host's own
    sentence (``llm_providers._refuse_url``, the rule its own provider page already writes by), and a
    ``{PLACEHOLDER}`` is taken as it stands, since the host expands one at runtime.

    Raises ``ValueError`` for a provider that takes no address and for a URL the host won't dial.
    """
    from . import llm_providers

    name = str(provider or "").strip()
    if name not in BASE_URL_PROVIDERS:
        raise ValueError(f"{name or 'That provider'} takes its address from Hermes itself.")
    url = llm_providers._typed_url(base_url)
    if url:
        llm_providers._refuse_url(url)
    config_keys.write(config_path, f"{STT_KEY}.{name}.base_url", url or None)
    return stt_settings(config_path)


def read_cleanup(path: Path) -> Optional[Dict[str, str]]:
    """What a dictation's cleanup runs on, or None when it runs on the bot's own model."""
    held = get_setting(path, CLEANUP_KEY)
    if not isinstance(held, dict):
        return None
    provider, model = held.get("provider"), held.get("model")
    if isinstance(provider, str) and provider and isinstance(model, str) and model:
        return {"provider": provider, "model": model}
    return None


def cleanup_state(path: Path, gate: Dict[str, bool]) -> Dict[str, Any]:
    """The cleanup as the tab draws it: the model, whether the host allows one, and the level."""
    allowed = bool(gate.get("model") and gate.get("provider"))
    return {
        "model": read_cleanup(path),
        "allowed": allowed,
        "reason": None if allowed else DENIED,
        "level": read_level(path),
    }


def read_level(path: Path) -> str:
    """The level a take is tidied at, defaulting where the bot has never picked one."""
    return dictation_cleanup.level_of(get_setting(path, LEVEL_KEY))


def set_level(path: Path, value: Any) -> str:
    """Keeps ``value`` as the level a take is tidied at; ValueError names one it can't be.

    Read per request like the cleanup model, so a change lands on the next take and every device on
    the bot agrees (ADR 0066).
    """
    name = dictation_cleanup.require_level(value)
    put_setting(path, LEVEL_KEY, name)
    return name


def set_cleanup(
    path: Path,
    pick: Any,
    gate: Dict[str, bool],
    config_path: Optional[Path] = None,
) -> Optional[Dict[str, str]]:
    """Keeps ``pick`` as the model a dictation's cleanup runs on; None clears it.

    A pick overrides the model of a model call, which the host's config has to allow (``gate``,
    from ``research.llm_gate``): ``Withheld`` otherwise, and nothing is stored. Hermes checks a pick
    the bot doesn't already hold the way it checks its main model, and a refusal is a ValueError
    with its reason. A refused or withheld pick leaves whatever the bot had.
    """
    if pick is None:
        put_setting(path, CLEANUP_KEY, None)
        return None
    if not isinstance(pick, dict):
        raise ValueError("cleanup_model must be an object, or null to use the bot's own model")
    provider, model = pick.get("provider"), pick.get("model")
    if not isinstance(provider, str) or not provider.strip():
        raise ValueError("The cleanup model needs a provider")
    if not isinstance(model, str) or not model.strip():
        raise ValueError("The cleanup model needs a model")
    wanted = {"provider": provider.strip(), "model": model.strip()}
    held = get_setting(path, CLEANUP_KEY)
    if isinstance(held, dict) and wanted in (read_cleanup(path), held.get("asked")):
        return read_cleanup(path)
    if not (gate.get("model") and gate.get("provider")):
        raise Withheld(DENIED)
    resolved = wanted
    if config_path is not None:
        from . import host_model

        cfg = _main_config(config_path)
        routed = host_model.check_pick(cfg, wanted["provider"], wanted["model"])
        resolved = {"provider": routed.target_provider, "model": routed.new_model}
    put_setting(path, CLEANUP_KEY, {**resolved, "asked": wanted})
    return resolved


def applied_cleanup(path: Path, gate: Dict[str, bool]) -> Optional[Dict[str, str]]:
    """What a dictation's cleanup runs on: the pick where the host allows one, else None.

    Read per request, so a pick made while a dictation is running lands on the next one, and a
    permission taken back is honoured at once even though the pick is still stored.
    """
    if not (gate.get("model") and gate.get("provider")):
        return None
    return read_cleanup(path)


def _main_config(config_path: Path) -> Dict[str, Any]:
    from gateway.run import _load_gateway_config

    cfg = _load_gateway_config(config_path=config_path)
    return cfg if isinstance(cfg, dict) else {}

