"""Host configuration for a profile home: its ``.env``, platform flag and address.

These helpers sit beside the registry link flow because a linked host needs them, not because they
depend on the registry: linking and adopting a profile write its ``.env`` lines, turn the Gots
platform on and work out its address on the host.
"""

from __future__ import annotations

import logging
import os
import re
import socket
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

logger = logging.getLogger(__name__)

DEFAULT_PORT = 8642


def profile_name(home: Path) -> str:
    return home.name if home.parent.name == "profiles" else "default"


def root_home(home: Path) -> Path:
    return home.parent.parent if home.parent.name == "profiles" else home


def read_env(home: Path) -> Dict[str, str]:
    """The profile's ``.env``, read directly so it works for any home, not just the active one."""
    values: Dict[str, str] = {}
    try:
        lines = (home / ".env").read_text(encoding="utf-8").splitlines()
    except OSError:
        return values
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.removeprefix("export ").partition("=")
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
            value = value[1:-1]
        values[key.strip()] = value
    return values


def env_value(home: Path, key: str, *, process: bool = False) -> str:
    value = read_env(home).get(key, "")
    if not value and process:
        value = os.environ.get(key, "")
    return value


def address_for(home: Path, base: str) -> str:
    """Where one profile home is reached, from the host's own address."""
    profile = profile_name(home)
    return base if profile == "default" else f"{base.rstrip('/')}/p/{profile}"


def split_profile_url(url: str) -> tuple[str, Optional[str]]:
    """Splits a trailing ``/p/<profile>`` segment from a profile URL, returning ``(base, profile)``."""
    trimmed = url.rstrip("/")
    match = re.match(r"^(.*)/p/([^/?#]+)$", trimmed)
    if not match:
        return trimmed, None
    return match.group(1), match.group(2)


def host_base(home: Path, url: str) -> str:
    """The host's own address, from the address one of its profiles was given.

    Empty when there is none to spread from: a named profile whose address is not the main gateway's
    ``/p/<name>`` stands on a server of its own, and no sibling is reached through it.
    """
    profile = profile_name(home)
    if profile == "default":
        return url
    base, slug = split_profile_url(url)
    return base if slug == profile else ""


def default_url(home: Path, state: Dict[str, Any]) -> str:
    """Saved URL, else the dashboard's public URL (Hermes has none for the API server), else the
    host and port. A profile served by the main gateway sits under ``/p/<name>`` of its URL."""
    if state.get("url"):
        return state["url"]
    profile = profile_name(home)
    root = root_home(home)
    if profile != "default":
        from .link import load_state

        main = load_state(root).get("url") or ""
        if main:
            return address_for(home, main)
    public = ""
    try:
        from hermes_cli.dashboard_auth.prefix import resolve_public_url

        public = resolve_public_url()
    except Exception:
        public = env_value(home, "HERMES_DASHBOARD_PUBLIC_URL", process=True)
    if public:
        return public.rstrip("/")
    port = env_value(home, "API_SERVER_PORT", process=True) or str(DEFAULT_PORT)
    return f"http://{socket.gethostname()}:{port}"


def set_env(home: Path, key: str, value: str) -> None:
    """Writes one line into a profile's ``.env``, replacing what the file held for that key.

    The writer linking uses for the lines Gots needs to reach a profile, and the one the platform
    adapter uses for its home channel (`platform_gots.name_channel`).
    """
    try:
        from hermes_cli.config import get_env_path, save_env_value

        if Path(get_env_path()).resolve() == (home / ".env").resolve():
            save_env_value(key, value)
            return
    except Exception:
        pass
    path = home / ".env"
    lines = path.read_text(encoding="utf-8").splitlines() if path.exists() else []
    pattern = re.compile(rf"^\s*(export\s+)?{re.escape(key)}=")
    lines = [line for line in lines if not pattern.match(line)] + [f"{key}={value}"]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def env_changes(
    home: Path, url: str, origins: List[str], *, process_env: bool = True
) -> Dict[str, str]:
    """Lines the profile's ``.env`` still needs for Gots to reach it at ``url``.

    ``process_env`` is the caller's word that this home is the process's own profile, whose key may
    stand in the environment rather than in its ``.env``. A profile the host merely serves is never
    that one: its key is minted here, since the launch profile's key would reach nothing there.
    """
    env = read_env(home)
    changes: Dict[str, str] = {}
    held = env.get("API_SERVER_KEY") or (os.environ.get("API_SERVER_KEY") if process_env else "")
    if not held:
        changes["API_SERVER_KEY"] = os.urandom(32).hex()
    # A profile behind the main gateway's /p/<name> rides that gateway's server and CORS.
    if f"/p/{profile_name(home)}" in url:
        return changes
    if env.get("API_SERVER_ENABLED", "").lower() not in ("true", "1", "yes"):
        changes["API_SERVER_ENABLED"] = "true"
    current = [o.strip() for o in env.get("API_SERVER_CORS_ORIGINS", "").split(",") if o.strip()]
    if "*" not in current:
        missing = [origin for origin in origins if origin not in current]
        if missing:
            changes["API_SERVER_CORS_ORIGINS"] = ",".join(current + missing)
    return changes


def apply_env(home: Path, changes: Dict[str, str]) -> None:
    for key, value in changes.items():
        set_env(home, key, value)


# Where a profile turns Gots on as a delivery platform (ADR 0081). Hermes reads it at startup, so a
# write only takes effect after a restart — which is why the link step says so.
PLATFORM_KEY = "platforms.gots.enabled"
# The plugin's own name, and the allow-list Hermes loads it from (ADR 0289).
PLUGIN_NAME = "gots"
PLUGIN_ENABLED_KEY = "plugins.enabled"


def _names(value: Any) -> List[str]:
    """A plugin list as Hermes reads it: a list of names, and nothing at all for anything else.

    A key typed by hand as ``plugins.enabled: gots`` is a string, and iterating it would write g, o,
    t, s into the file; Hermes reads that key as "nothing enabled" too, so the same answer is kept.
    """
    if not isinstance(value, list):
        return []
    return [str(one).strip() for one in value if str(one).strip()]


def _plugin_flags(home: Path) -> Tuple[List[str], List[str]]:
    """The profile's ``(enabled, disabled)`` plugin names, read once the way Hermes reads them."""
    from . import config_keys

    config = config_keys.load(home / "config.yaml")
    plugins = config.get("plugins")
    if not isinstance(plugins, dict):
        return [], []
    return _names(plugins.get("enabled")), _names(plugins.get("disabled"))


def plugin_disabled(home: Path, name: str = PLUGIN_NAME) -> bool:
    """Whether this profile lists ``name`` in ``plugins.disabled`` — its opt-out, which nothing overrides."""
    _, disabled = _plugin_flags(home)
    return name in disabled


def enable_plugin(home: Path, name: str = PLUGIN_NAME) -> bool:
    """Adds one plugin to the profile's ``plugins.enabled``; True when the file changed.

    Hermes loads a plugin per profile and only where ``plugins.enabled`` names it, so a profile the host
    serves needs this line as well as the directory. ``plugins.disabled`` wins over the allow-list, so a
    profile that opted out is refused here rather than re-enabled behind the operator's back. The write
    is one dotted key carrying the whole list, through the same round-trip writer ``enable_platform``
    uses, so the rest of the file and its comments stay as the user wrote them.
    """
    enabled, disabled = _plugin_flags(home)
    if name in disabled or name in enabled:
        return False
    from . import config_keys

    try:
        config_keys.write(home / "config.yaml", PLUGIN_ENABLED_KEY, enabled + [name])
    except Exception:
        logger.warning("gots: couldn't enable %s in %s", name, home / "config.yaml", exc_info=True)
        return False
    return True


def enable_platform(home: Path, *, unless_off: bool = False) -> bool:
    """Turns the Gots platform on in the profile's ``config.yaml``; True when the file changed.

    Without it a routine's delivery fails with Hermes's own "platform 'gots' not configured/enabled"
    rather than arriving in a chat, so linking a bot is when it is turned on. The key is written
    alone, so the rest of the file and its comments stay as the user wrote them; a profile that
    already has it on is left alone and needs no restart for this. ``unless_off`` leaves it off where
    the owner turned it off, for a caller that nobody asked to turn it on.
    """
    path = home / "config.yaml"
    try:
        from utils import atomic_roundtrip_yaml_update
    except Exception:
        return False
    held: Dict[str, Any] = {}
    try:
        from gateway.run import _load_gateway_config

        config = _load_gateway_config(config_path=path) or {}
        section = (config.get("platforms") or {}).get("gots")
        held = section if isinstance(section, dict) else {}
    except Exception:
        logger.debug("gots: couldn't read %s", path, exc_info=True)
    if held.get("enabled") is True or (unless_off and held.get("enabled") is False):
        return False
    try:
        atomic_roundtrip_yaml_update(path, PLATFORM_KEY, True)
        return True
    except Exception:
        logger.warning("gots: couldn't turn the Gots platform on in %s", path, exc_info=True)
        return False
