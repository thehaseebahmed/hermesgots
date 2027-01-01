"""Host-level Hermes peer management (`bot_peers` in `config.yaml` + `HERMES_PEER_<NAME>_KEY` in `.env`).

Writes go through Hermes's ``hermes_cli.config.load_config`` / ``save_config`` and
``link.set_env`` inside ``profile_scope(home)`` — never mutating ``os.environ`` and never
returning plaintext keys over HTTP.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from . import config_keys, credentials, external_agents, link
from .external_agents import ExternalAgentError as PeerError
from .external_agents import SLUG_RE
from .profile_scope import profile_scope

logger = logging.getLogger(__name__)

FEATURE = "hermes_peers"
MAX_PEERS = 50
RESERVED_NAMES = frozenset({"mcp"})
# A host page asks for every peer's reachable profiles; a dead peer mustn't hold the page.
PROFILE_LIST_TIMEOUT_S = 3
PROFILE_CACHE_TTL_S = 60
ConfigIO = Tuple[Callable[[], Dict[str, Any]], Callable[[Dict[str, Any]], Any]]


def env_key(name: str) -> str:
    """The `.env` variable name Hermes reads for a peer's API key (`HERMES_PEER_<NAME>_KEY`)."""
    try:
        from hermes_cli.subcommands.peer import _peer_key_env  # type: ignore[import-not-found]
    except ImportError:
        return f"HERMES_PEER_{name.upper().replace('-', '_')}_KEY"
    return _peer_key_env(name)


def legacy_env_key(name: str) -> str:
    """The collapsed `.env` name older plugin versions wrote; still read as a fallback."""
    token = re.sub(r"[^A-Za-z0-9]+", "_", name.strip()).upper().strip("_")
    return f"HERMES_PEER_{token}_KEY"


def _key_vars(name: str) -> Tuple[str, ...]:
    primary, legacy = env_key(name), legacy_env_key(name)
    return (primary,) if legacy == primary else (primary, legacy)


def read_key(read_env: Callable[[str], Any], name: str) -> str:
    """A peer's key through ``read_env``: Hermes's variable first, then the older collapsed one."""
    for var in _key_vars(name):
        value = read_env(var)
        if value:
            return str(value)
    return ""


def _env_token(text: str) -> str:
    return re.sub(r"[^A-Za-z0-9]+", "_", text.strip()).upper().strip("_")


def profile_env_key(peer_id: str, profile: str) -> str:
    """The Gots-owned `.env` variable holding one peer profile's own API key."""
    peer = env_key(peer_id)
    if peer.startswith("HERMES_PEER_") and peer.endswith("_KEY"):
        peer = peer[len("HERMES_PEER_") : -len("_KEY")]
    return f"GOTS_PEER_PROFILE_{_env_token(peer)}_{_env_token(profile)}_KEY"


def read_profile_key(read_env: Callable[[str], Any], peer_id: str, profile: str) -> str:
    """A stored peer-profile key through ``read_env``, or empty when none is stored."""
    value = read_env(profile_env_key(peer_id, profile))
    return str(value).strip() if value else ""


def write_profile_key(home: Path, peer_id: str, profile: str, value: str) -> None:
    """Store a peer-profile key in ``home``'s `.env` (secrets never live in ``gots.db``)."""
    link.set_env(home, profile_env_key(peer_id, profile), value)


def fetch_profiles(
    base_url: str,
    key: str,
    http_post: Optional[external_agents.HttpPost] = None,
    timeout_s: float = external_agents.DEFAULT_TIMEOUT_S,
) -> Optional[List[Dict[str, Any]]]:
    """The peer host's served profiles from its Gots ``GET /profiles`` route, or None.

    Refused, unreachable or malformed answers return None so callers keep the peer-key fallback.
    Never logs a key.
    """
    if not key:
        return None
    url = f"{base_url.rstrip('/')}/api/plugins/gots/profiles"
    headers = {"Accept": "application/json", "Authorization": f"Bearer {key}"}
    poster = http_post or external_agents._default_http_post
    try:
        status, raw = poster(url, headers, None, timeout_s)
    except Exception:
        logger.debug("gots: couldn't read peer profiles from %s", base_url, exc_info=True)
        return None
    if status < 200 or status >= 300:
        logger.debug("gots: peer profiles route at %s answered %s", base_url, status)
        return None
    try:
        data = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        return None
    rows = data.get("profiles") if isinstance(data, dict) else None
    if not isinstance(rows, list):
        return None
    return [row for row in rows if isinstance(row, dict)]


def profile_key_from(rows: Optional[List[Dict[str, Any]]], profile: str) -> str:
    """The key of the profile named ``profile`` (case-insensitive) in a ``fetch_profiles`` list."""
    needle = profile.strip().lower()
    if not needle:
        return ""
    for row in rows or []:
        name = str(row.get("name") or "").strip().lower()
        if name == needle:
            return str(row.get("api_key") or "").strip()
    return ""


_profile_cache: Dict[Tuple[str, str], Tuple[float, List[str]]] = {}


def _now() -> float:
    return time.monotonic()


def clear_profile_cache() -> None:
    """Forget every cached peer profile list."""
    _profile_cache.clear()


def _profile_cache_key(base_url: str, key: str) -> Tuple[str, str]:
    """The cache key: the peer's address and a digest of its key, never the key itself."""
    return (base_url.rstrip("/"), hashlib.sha256(key.encode("utf-8")).hexdigest())


def reachable_profiles(rows: Optional[List[Dict[str, Any]]]) -> List[str]:
    """Profile names in a ``fetch_profiles`` answer whose row carries its own key."""
    names: List[str] = []
    for row in rows or []:
        name = str(row.get("name") or "").strip()
        if name and str(row.get("api_key") or "").strip():
            names.append(name)
    return names


def peer_profiles(
    base_url: str,
    key: str,
    http_post: Optional[external_agents.HttpPost] = None,
) -> List[str]:
    """The profile names ``key`` reaches on the peer host, cached briefly per peer and key digest.

    A short timeout keeps a host page from waiting on a dead peer; a refused, failed or malformed
    answer is kept as no profiles for the same while. Never logs or caches the key itself.
    """
    if not key:
        return []
    cache_key = _profile_cache_key(base_url, key)
    now = _now()
    held = _profile_cache.get(cache_key)
    if held is not None and held[0] > now:
        return list(held[1])
    rows = fetch_profiles(base_url, key, http_post=http_post, timeout_s=PROFILE_LIST_TIMEOUT_S)
    names = reachable_profiles(rows)
    _profile_cache[cache_key] = (now + PROFILE_CACHE_TTL_S, names)
    return list(names)


def _key_held(name: str) -> bool:
    """Whether `.env` holds the peer's key under Hermes's name or the older collapsed one."""
    return any(credentials.present(var) for var in _key_vars(name))


def _validate_name(raw: Any) -> str:
    name = str(raw or "").strip().lower()
    if not SLUG_RE.match(name):
        raise PeerError(
            "Peer name must be 1–64 lowercase letters, digits, '.', '_' or '-', starting with a letter or digit.",
            400,
        )
    if name in RESERVED_NAMES:
        raise PeerError(f"Peer name '{name}' is reserved.", 400)
    return name


def _config_io() -> ConfigIO:
    try:
        from hermes_cli.config import load_config, save_config  # type: ignore[import-not-found]
    except ImportError as err:
        raise PeerError("This host cannot read or write Hermes config.yaml.", 501) from err
    return load_config, save_config


def env_lookup_or_none() -> Optional[Callable[[str], Any]]:
    """The host's dotenv-aware read, or None where the host has no credential pool."""
    try:
        return credentials.env_lookup()
    except ImportError:
        return None


def _host_root(home: Path) -> Optional[Path]:
    """Return the host's root home when ``home`` is a sub-profile, else None."""
    try:
        root = link.root_home(home)
        if root.resolve() != home.resolve() and root.is_dir():
            return root
    except OSError:
        return None
    return None


def _read_peer_key(
    home: Path,
    root: Optional[Path],
    name: str,
    lookup: Optional[Callable[[str], Any]],
) -> str:
    """A peer's key through the host's dotenv-aware read, this profile's home then the host root."""
    if lookup is None:
        return ""
    for scope in (home, root):
        if scope is None:
            continue
        with profile_scope(scope):
            key = read_key(lookup, name).strip()
        if key:
            return key
    return ""


def list_peers(home: Path) -> List[Dict[str, Any]]:
    """Every Hermes peer in ``config.yaml``'s ``bot_peers`` (root then own; never plaintext keys).

    Each row carries ``profiles``: the profile names on the peer host that its key reaches, read
    from the peer's own Gots profiles route and cached briefly per peer and key digest.
    """
    merged: Dict[str, Dict[str, Any]] = {}
    root = _host_root(home)
    if root is not None:
        root_cfg_path = root / "config.yaml"
        root_raw = (config_keys.load(root_cfg_path) if root_cfg_path.is_file() else {}).get("bot_peers")
        if isinstance(root_raw, dict):
            for name, meta in root_raw.items():
                if isinstance(name, str) and isinstance(meta, dict):
                    merged[name] = meta
    cfg_path = home / "config.yaml"
    raw = (config_keys.load(cfg_path) if cfg_path.is_file() else {}).get("bot_peers")
    if isinstance(raw, dict):
        for name, meta in raw.items():
            if isinstance(name, str) and isinstance(meta, dict):
                merged[name] = meta
    if not merged:
        return []
    lookup = env_lookup_or_none()
    rows: List[Dict[str, Any]] = []
    for name, meta in sorted(merged.items()):
        url = str(meta.get("url") or "").strip()
        if not url:
            continue
        with profile_scope(home):
            key_set = _key_held(name)
        if not key_set and root is not None:
            with profile_scope(root):
                key_set = _key_held(name)
        key = _read_peer_key(home, root, name, lookup)
        rows.append(
            {
                "name": name,
                "url": url,
                "key_set": key_set,
                "enabled": bool(meta.get("enabled", True)),
                "profiles": peer_profiles(url, key),
            }
        )
    return rows


def normalize_peer(payload: Dict[str, Any]) -> Dict[str, Any]:
    """One peer as the config and `.env` hold it: a checked name, a validated URL, a stripped key.

    The one place a peer's body is read, so the route can refuse a body before any write and the
    background write sees exactly what the route checked.
    """
    row: Dict[str, Any] = {
        "name": _validate_name(payload.get("name")),
        "url": external_agents.validate_url(str(payload.get("url") or "")),
        "key": str(payload.get("key") or "").strip(),
    }
    if "enabled" in payload:
        if not isinstance(payload["enabled"], bool):
            raise PeerError("enabled must be true or false.", 400)
        row["enabled"] = payload["enabled"]
    return row


def upsert_peers(
    home: Path,
    rows: List[Dict[str, Any]],
    *,
    config_io: Optional[ConfigIO] = None,
    env_writer: Optional[Callable[[Path, str, str], None]] = None,
    env_reader: Optional[Callable[[str], Any]] = None,
) -> Dict[str, str]:
    """Add or update every peer in ``rows`` (already normalised) with one config read and write.

    A peer already as it should be is not written: its URL matches, and its key is empty or already
    what ``.env`` holds, so pressing twice rewrites neither file. Answers the peers refused, by name,
    with why; one refusal never stops the rest.
    """
    failed: Dict[str, str] = {}
    load_cfg, save_cfg = config_io if config_io is not None else _config_io()
    write_env = env_writer or link.set_env
    keys: List[Tuple[str, str]] = []

    with profile_scope(home):
        cfg = load_cfg()
        if not isinstance(cfg, dict):
            cfg = {}
        peers = cfg.get("bot_peers")
        if not isinstance(peers, dict):
            peers = {}
            cfg["bot_peers"] = peers
        read_env = env_reader or env_lookup_or_none()
        changed = False
        for row in rows:
            name, url, key = str(row["name"]), str(row["url"]), str(row["key"])
            target_env = env_key(name)
            collides = next(
                (other for other in peers if other != name and env_key(str(other)) == target_env), None
            )
            if collides is not None:
                failed[name] = f"Peer '{name}' collides with '{collides}' on env var {target_env}."
                continue
            if name not in peers and len(peers) >= MAX_PEERS:
                failed[name] = f"At most {MAX_PEERS} Hermes peers can be configured on one host."
                continue
            existing = peers.get(name) if isinstance(peers.get(name), dict) else {}
            enabled_in = row.get("enabled")
            existing_enabled = bool(existing.get("enabled", True))
            needs_write = name not in peers or existing.get("url") != url
            if isinstance(enabled_in, bool) and enabled_in != existing_enabled:
                needs_write = True
            if needs_write:
                entry = dict(existing)
                entry["url"] = url
                if isinstance(enabled_in, bool):
                    if enabled_in:
                        entry.pop("enabled", None)
                    else:
                        entry["enabled"] = False
                peers[name] = entry
                changed = True
            if key and (read_env is None or read_key(read_env, name) != key):
                keys.append((target_env, key))
        if changed:
            save_cfg(cfg)

    for target_env, key in keys:
        write_env(home, target_env, key)
    return failed


def upsert_peer(
    home: Path,
    payload: Dict[str, Any],
    *,
    config_io: Optional[ConfigIO] = None,
    env_writer: Optional[Callable[[Path, str, str], None]] = None,
) -> Dict[str, Any]:
    """Add or update one Hermes peer in ``bot_peers`` and (if provided) write its key to ``.env``."""
    row = normalize_peer(payload)
    load_cfg, save_cfg = config_io if config_io is not None else _config_io()
    failed = upsert_peers(home, [row], config_io=(load_cfg, save_cfg), env_writer=env_writer)
    if failed:
        # The one-peer route answers with a status: a collision is a conflict, the rest are refusals.
        reason = failed[row["name"]]
        raise PeerError(reason, 409 if "collides" in reason else 400)
    with profile_scope(home):
        key_already_set = _key_held(row["name"])
        cfg = load_cfg()
        stored = (cfg.get("bot_peers") or {}).get(row["name"]) if isinstance(cfg, dict) else None
        enabled_stored = bool(stored.get("enabled", True)) if isinstance(stored, dict) else True
    return {
        "name": row["name"],
        "url": row["url"],
        "key_set": bool(row["key"]) or key_already_set,
        "enabled": enabled_stored,
    }


def remove_peer(
    home: Path,
    peer_name: str,
    *,
    config_io: Optional[ConfigIO] = None,
    env_writer: Optional[Callable[[Path, str, str], None]] = None,
) -> bool:
    """Remove one Hermes peer from ``bot_peers`` and clear its `.env` key."""
    name = _validate_name(peer_name)
    load_cfg, save_cfg = config_io if config_io is not None else _config_io()
    write_env = env_writer or link.set_env

    with profile_scope(home):
        cfg = load_cfg()
        if not isinstance(cfg, dict):
            return False
        peers = cfg.get("bot_peers")
        if not isinstance(peers, dict) or name not in peers:
            return False
        del peers[name]
        save_cfg(cfg)

    for var in _key_vars(name):
        try:
            write_env(home, var, "")
        except Exception:
            logger.debug("gots: couldn't clear %s after removing peer %s", var, name, exc_info=True)
    return True


MESH_FEATURE = "peers_mesh"


def parse_mesh(body: Any) -> Tuple[bool, List[Dict[str, str]]]:
    """Whether a Connect all press connects or disconnects, and the peers it names, normalised.

    A body the background work would refuse is refused here, before the route answers, because the
    peers go through the same ``normalize_peer`` the one-peer route does. A disconnect needs only names.
    """
    if not isinstance(body, dict):
        raise PeerError("Expected a JSON object.", 400)
    connect = body.get("connect")
    if not isinstance(connect, bool):
        raise PeerError("connect must be true or false.", 400)
    raw = body.get("peers")
    if not isinstance(raw, list):
        raise PeerError("peers must be a list.", 400)
    if len(raw) > MAX_PEERS:
        raise PeerError(f"At most {MAX_PEERS} Hermes peers can be configured on one host.", 400)
    rows: List[Dict[str, str]] = []
    for item in raw:
        if not isinstance(item, dict):
            raise PeerError("Each peer must be an object.", 400)
        rows.append(normalize_peer(item) if connect else {"name": _validate_name(item.get("name"))})
    return connect, rows


def apply_mesh(
    home: Path,
    connect: bool,
    rows: List[Dict[str, str]],
    *,
    config_io: Optional[ConfigIO] = None,
    env_writer: Optional[Callable[[Path, str, str], None]] = None,
    env_reader: Optional[Callable[[str], Any]] = None,
) -> Dict[str, str]:
    """Adds every peer in ``rows`` (connect) or removes each one (disconnect).

    Answers the peers that failed, by name, with why. One peer's refusal never stops the rest, and a
    peer already gone counts as removed.
    """
    if connect:
        return upsert_peers(home, rows, config_io=config_io, env_writer=env_writer, env_reader=env_reader)
    names = [row["name"] for row in rows]
    removed = remove_peers(home, names, config_io=config_io, env_writer=env_writer)
    return {} if removed is not None else {name: "failed" for name in names}


def remove_peers(
    home: Path,
    names: List[str],
    *,
    config_io: Optional[ConfigIO] = None,
    env_writer: Optional[Callable[[Path, str, str], None]] = None,
) -> Optional[List[str]]:
    """Remove every named peer with one config read and write, then clear each one's `.env` key.

    Answers the names that were there, or None where the config couldn't be read or written. A name
    already gone is not an error: the end state is the one asked for.
    """
    load_cfg, save_cfg = config_io if config_io is not None else _config_io()
    write_env = env_writer or link.set_env
    with profile_scope(home):
        cfg = load_cfg()
        peers = cfg.get("bot_peers") if isinstance(cfg, dict) else None
        if not isinstance(peers, dict):
            return []
        gone = [name for name in names if name in peers]
        if gone:
            for name in gone:
                del peers[name]
            save_cfg(cfg)
    for name in gone:
        for var in _key_vars(name):
            try:
                write_env(home, var, "")
            except Exception:
                logger.debug("gots: couldn't clear %s after removing peer %s", var, name, exc_info=True)
    return gone
