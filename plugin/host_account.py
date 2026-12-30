"""The account-minted host credential: one per bot profile, for relay push and the leaderboard.

A signed-in account mints this from Settings. The host stores it in a private file beside its link
state, never in the old link state that ADR 0281 retired. The credential names its site, its
registry hostId and its token; the bot id is derived from the hostId and this profile, which is
what the charm draws with. Clearing it stops relay push and the Community report pass for this
profile, and the registry refuses the token at once.
"""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
from typing import Any, Dict

from . import store
from .host_env import profile_name

FILE_NAME = "account.json"
PROFILE_FIELDS = (("name", 200), ("email", 320), ("pictureUrl", 512), ("provider", 32), ("accountId", 65))


def clean_profile(value: Any) -> Dict[str, str]:
    """Keeps the profile fields a linked device may draw from the host, bounded and string-only."""
    if not isinstance(value, dict):
        return {}
    out: Dict[str, str] = {}
    for key, limit in PROFILE_FIELDS:
        field = value.get(key)
        if isinstance(field, str) and field.strip() and len(field) <= limit:
            out[key] = field.strip()
    if out.get("provider") not in ("github", "google"):
        out.pop("provider", None)
    return out


def state_path(home: Path) -> Path:
    return store.data_dir(home) / FILE_NAME


def load_state(home: Path) -> Dict[str, Any]:
    """The stored credential, or an empty mapping when there is none or it is malformed."""
    try:
        value = json.loads(state_path(home).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    if not isinstance(value, dict):
        return {}
    for key in ("site", "hostId", "token"):
        field = value.get(key)
        if not isinstance(field, str) or not field:
            return {}
    return value


def save_state(home: Path, state: Dict[str, Any]) -> None:
    """Writes the credential owner-only from the first byte, replacing any earlier one."""
    path = state_path(home)
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".tmp")
    fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as handle:
        json.dump(state, handle, indent=2)
    os.replace(temp, path)


def write(
    home: Path,
    site: str,
    hostId: str,
    token: str,
    profile: Any = None,
) -> Dict[str, Any]:
    """Stores a freshly minted or rotated credential, deriving the bot id the charm draws with.

    The account profile rides with it, so a device linking to this host can inherit the signed-in
    account without another Identity prompt. The token never leaves this file except through the
    device enrollment route.
    """
    name = profile_name(home)
    bot_id = hashlib.sha256(f"{hostId}:{name}".encode("utf-8")).hexdigest()[:16]
    state: Dict[str, Any] = {"site": site, "hostId": hostId, "token": token, "botId": bot_id}
    cleaned = clean_profile(profile)
    if cleaned:
        state["profile"] = cleaned
    save_state(home, state)
    return state


def load(path: Path) -> Dict[str, Any]:
    """The credential for the profile whose store lives at ``path``."""
    return load_state(store.home_of(path))


def clear_state(home: Path) -> bool:
    """Deletes the stored credential, answering whether one was there."""
    try:
        state_path(home).unlink()
        return True
    except FileNotFoundError:
        return False


def clear_matching(path: Path, token: str) -> bool:
    """Deletes the credential at ``path`` only when it is still the one the registry refused."""
    state = load(path)
    if state.get("token") != token:
        return False
    return clear_state(store.home_of(path))
