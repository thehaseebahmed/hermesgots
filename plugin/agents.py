"""Agent handoff roster, native A2A wiring, and ``@agent`` dispatch for Gots."""

from __future__ import annotations

import importlib
import json
import logging
import urllib.parse
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from . import config_keys, credentials, external_agents, link, outbox, peers, prompt_section, tools_common
from .profile_scope import profile_scope
from .store import current_path, db_path, home_of

logger = logging.getLogger(__name__)

FEATURE = "agent_roster"
SECTION = "gots_agent_handoffs"
TOOLSET_MODULES = ("tools.toolsets", "hermes_cli.tools_config")

_adapter: Any = None

HANDOFF_PROMPT = """## Agent handoffs

When a user's message includes a `[MENTION — <Name> | <kind>: <id>]` marker for another agent (`bot`, `peer`, `a2a`, or `external`), treat it as a bot-mediated handoff request:

- Summarize the relevant context from this conversation instead of forwarding raw history verbatim.
- Call `agent_list` first if you need to check which bots, peers or external agents are available.
- Dispatch using the matching tool:
  - `bot`, `peer`, or `external`: call `agent_ask` with `agent: "<id>"` (works in any chat, including non-Bot chats).
  - `a2a`: call `a2a_call` targeting `<id>`.
- Report the agent's reply back clearly attributed to that agent, or explain plainly if the agent could not be reached."""


@dataclass(frozen=True)
class _LocalBot:
    home: Path
    profile: str
    name: str


@dataclass(frozen=True)
class _PeerTarget:
    peer_id: str
    label: str
    url: str
    sub_profile: Optional[str]


def _host_label(url: str) -> str:
    if not url:
        return ""
    return urllib.parse.urlparse(url).hostname or ""


def _read_config(home: Path) -> Dict[str, Any]:
    """Read this profile's ``config.yaml`` once through Hermes's loader, logging a warning on failure."""
    cfg_path = home / "config.yaml"
    if not cfg_path.is_file():
        return {}
    try:
        return config_keys.load(cfg_path, strict=True)
    except ImportError:
        # Outside a full Hermes process (e.g. unit tests), fall back to PyYAML if installed.
        try:
            import yaml  # type: ignore[import-untyped]

            data = yaml.safe_load(cfg_path.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else {}
        except Exception:
            logger.warning("gots: couldn't read %s", cfg_path, exc_info=True)
            return {}
    except Exception:
        logger.warning("gots: couldn't read %s", cfg_path, exc_info=True)
        return {}


def _served_sibling_homes(home: Path) -> List[Path]:
    # Ask Hermes which profiles this gateway serves; fall back to on-disk profiles only when
    # running outside a Hermes process (such as unit tests without hermes_constants).
    try:
        candidates = link.served_homes(_adapter, multiplex=link.multiplexes(home) if _adapter is None else None)
    except ImportError:
        candidates = link.profile_homes(home)
    except Exception:
        logger.debug("gots: couldn't list served_homes", exc_info=True)
        candidates = []

    self_resolved = home.resolve()
    seen: set[Path] = {self_resolved}
    siblings: List[Path] = []
    for candidate in candidates:
        try:
            resolved = candidate.resolve()
        except OSError:
            continue
        if resolved in seen or not candidate.is_dir():
            continue
        seen.add(resolved)
        siblings.append(candidate)
    return siblings


def _local_bot_label(sibling: Path, profile: str) -> str:
    cfg = _read_config(sibling)
    agent_cfg = cfg.get("agent") if isinstance(cfg.get("agent"), dict) else {}
    name = str(agent_cfg.get("name") or cfg.get("name") or "").strip()
    return name or profile


def _discover_local_bots(home: Path) -> List[_LocalBot]:
    bots: List[_LocalBot] = []
    for sibling in _served_sibling_homes(home):
        profile = link.profile_name(sibling)
        bots.append(_LocalBot(home=sibling, profile=profile, name=_local_bot_label(sibling, profile)))
    return sorted(bots, key=lambda b: b.profile.lower())


def _local_bots(home: Path) -> List[Dict[str, Any]]:
    return [
        {"id": bot.profile, "name": bot.name, "kind": "bot", "host": "local"}
        for bot in _discover_local_bots(home)
    ]


def _host_root(home: Path) -> Optional[Path]:
    """Return the host's root home when ``home`` is a sub-profile, else None."""
    try:
        root = link.root_home(home)
        if root.resolve() != home.resolve() and root.is_dir():
            return root
    except OSError:
        return None
    return None


def _merged_bot_peers(home: Path) -> Dict[str, Any]:
    """Profile's own ``bot_peers`` overlaid on the host root's ``bot_peers``."""
    merged: Dict[str, Any] = {}
    root = _host_root(home)
    if root is not None:
        root_peers = _read_config(root).get("bot_peers")
        if isinstance(root_peers, dict):
            merged.update(root_peers)
    own_peers = _read_config(home).get("bot_peers")
    if isinstance(own_peers, dict):
        merged.update(own_peers)
    return merged


def _hermes_peers(cfg: Dict[str, Any], *, entries: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
    """Read enabled cross-host peers from ``config.yaml``'s ``bot_peers`` (``hermes peer add``)."""
    raw = entries if entries is not None else cfg.get("bot_peers")
    if not isinstance(raw, dict):
        return []
    rows: List[Dict[str, Any]] = []
    for peer_id, meta in sorted(raw.items()):
        if not isinstance(peer_id, str) or not isinstance(meta, dict):
            continue
        if meta.get("enabled") is False:
            continue
        url = str(meta.get("url") or "").strip()
        name = str(meta.get("name") or peer_id).strip()
        host = _host_label(url)
        row: Dict[str, Any] = {"id": peer_id, "name": name or peer_id, "kind": "peer"}
        if host:
            row["host"] = host
        rows.append(row)
        sub_profiles = meta.get("profiles")
        if isinstance(sub_profiles, list):
            for sub in sub_profiles:
                if isinstance(sub, str) and sub.strip():
                    # Fall back to peer_id when the peer URL has no parseable hostname.
                    rows.append(
                        {
                            "id": f"{peer_id}/{sub.strip()}",
                            "name": sub.strip(),
                            "kind": "peer",
                            "host": host or peer_id,
                        }
                    )
    return rows


def _a2a_agents(cfg: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Read A2A v1.0 agents configured in ``config.yaml`` under ``a2a_agents``."""
    raw = cfg.get("a2a_agents")
    if not isinstance(raw, dict):
        return []
    rows: List[Dict[str, Any]] = []
    for agent_id, meta in sorted(raw.items()):
        if not isinstance(agent_id, str) or not isinstance(meta, dict):
            continue
        url = str(meta.get("url") or "").strip()
        name = str(meta.get("name") or agent_id).strip()
        host = _host_label(url)
        row: Dict[str, Any] = {"id": agent_id, "name": name or agent_id, "kind": "a2a"}
        if host:
            row["host"] = host
        rows.append(row)
    return rows


def _external_rows(home: Path) -> List[Dict[str, Any]]:
    homes = [home]
    root = _host_root(home)
    if root is not None:
        homes.append(root)
    seen_ids: set[str] = set()
    rows: List[Dict[str, Any]] = []
    for candidate in homes:
        for rec in external_agents.list_agents(db_path(candidate)):
            if not rec.get("enabled", True) or rec["id"] in seen_ids:
                continue
            seen_ids.add(rec["id"])
            row: Dict[str, Any] = {
                "id": rec["id"],
                "name": rec["name"],
                "kind": "external",
                "transport": rec["kind"],
            }
            host = _host_label(rec.get("url") or "")
            if host:
                row["host"] = host
            rows.append(row)
    return rows


def _dedupe(groups: Tuple[List[Dict[str, Any]], ...]) -> List[Dict[str, Any]]:
    seen: set[Tuple[str, str]] = set()
    items: List[Dict[str, Any]] = []
    for group in groups:
        for row in group:
            key = (row["kind"], row["id"])
            if key in seen:
                continue
            seen.add(key)
            items.append(row)
    return items


def roster(home: Path) -> Dict[str, Any]:
    """Remote agents for ``GET /api/plugins/gots/agents``: ``bot_peers``, ``a2a_agents``, and external agents."""
    cfg = _read_config(home)
    peer_entries = _merged_bot_peers(home)
    items = _dedupe((_hermes_peers(cfg, entries=peer_entries), _a2a_agents(cfg), _external_rows(home)))
    return {"object": "gots.agent_roster", "agents": items}


def tool_roster(home: Path) -> Dict[str, Any]:
    """Full handoff roster for ``agent_list``: same-host bots, cross-host peers, A2A, and external agents."""
    cfg = _read_config(home)
    peer_entries = _merged_bot_peers(home)
    items = _dedupe(
        (_local_bots(home), _hermes_peers(cfg, entries=peer_entries), _a2a_agents(cfg), _external_rows(home))
    )
    return {"object": "gots.agent_roster", "agents": items}


def _loopback_for_sibling(sibling: Path, profile: str) -> str:
    if _adapter is not None:
        try:
            served = {p.resolve() for p in link.served_homes(_adapter)}
            if sibling.resolve() in served:
                return outbox.loopback(_adapter, profile)
        except Exception:
            pass
    own_port = link.env_value(sibling, "API_SERVER_PORT").strip()
    if own_port.isdigit():
        return f"http://127.0.0.1:{int(own_port)}"
    return outbox.loopback(_adapter, profile)


def _post_hermes_completion(
    base_url: str,
    auth_header: Optional[str],
    *,
    message: str,
    context: str,
    caller_profile: str,
    hop_count: int,
    http_post: Optional[external_agents.HttpPost] = None,
) -> str:
    url = f"{base_url.rstrip('/')}/v1/chat/completions"
    prompt = (
        f"[Handoff from {caller_profile}]\n"
        f"{f'Context: {context}\n\n' if context else ''}"
        f"Request: {message}"
    )
    payload = {
        "model": "hermes-agent",
        "messages": [{"role": "user", "content": prompt}],
        "stream": False,
    }
    headers: Dict[str, str] = {
        "Content-Type": "application/json",
        "X-Gots-Hop-Count": str(hop_count + 1),
    }
    if auth_header:
        headers["Authorization"] = auth_header

    poster = http_post or external_agents._default_http_post
    status, raw = poster(
        url,
        headers,
        json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        external_agents.DEFAULT_TIMEOUT_S,
    )
    if status >= 400:
        detail = raw.decode("utf-8", errors="replace").strip()[:300]
        err = external_agents.ExternalAgentError(
            f"Target Hermes bot answered HTTP {status}: {detail or 'request failed'}", 502
        )
        err.upstream_status = status  # type: ignore[attr-defined]
        raise err
    try:
        data = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as err:
        raise external_agents.ExternalAgentError("Target Hermes bot returned invalid JSON.", 502) from err

    reply = external_agents._extract_openai(data).strip()
    if not reply:
        raise external_agents.ExternalAgentError("Target Hermes bot returned an empty reply.", 502)
    return reply


def _find_local_bot(home: Path, target: str) -> Optional[_LocalBot]:
    needle = target.strip().lower()
    if not needle:
        return None
    for bot in _discover_local_bots(home):
        if bot.profile.lower() == needle or bot.name.lower() == needle:
            return bot
    return None


def _valid_sub_profile(raw: str) -> Optional[str]:
    """A peer sub-profile slug, lower-cased, or None where it is not a safe single path segment."""
    cleaned = raw.strip().lower()
    if not cleaned or cleaned in (".", "..") or "/" in cleaned:
        return None
    return cleaned if external_agents.SLUG_RE.match(cleaned) else None


def _find_peer(home: Path, target: str) -> Optional[_PeerTarget]:
    entries = _merged_bot_peers(home)
    if not entries:
        return None
    raw = target.strip()
    peer_key, _, sub = raw.partition("/")
    needle = peer_key.lower()
    for pid, meta in entries.items():
        if not isinstance(pid, str) or not isinstance(meta, dict):
            continue
        if meta.get("enabled") is False:
            continue
        url = str(meta.get("url") or "").strip()
        if not url:
            continue
        name = str(meta.get("name") or pid).strip()
        if pid.lower() == needle or name.lower() == needle:
            if not sub.strip():
                return _PeerTarget(peer_id=pid, label=name or pid, url=url, sub_profile=None)
            sub_clean = _valid_sub_profile(sub)
            if sub_clean is None:
                return None
            if sub_clean == "default":
                return _PeerTarget(peer_id=pid, label=name or pid, url=url, sub_profile=None)
            return _PeerTarget(peer_id=pid, label=sub_clean, url=url, sub_profile=sub_clean)
        if not sub:
            sub_profiles = meta.get("profiles")
            if isinstance(sub_profiles, list):
                for entry in sub_profiles:
                    if isinstance(entry, str) and entry.strip().lower() == needle:
                        clean = _valid_sub_profile(entry)
                        if clean is None or clean == "default":
                            continue
                        return _PeerTarget(peer_id=pid, label=clean, url=url, sub_profile=clean)
    return None


def _external_home_for(home: Path, normalized_id: str) -> Optional[Path]:
    """The profile or host-root home holding ``normalized_id``, if any."""
    if external_agents.get_agent(db_path(home), normalized_id) is not None:
        return home
    root = _host_root(home)
    if root is not None and external_agents.get_agent(db_path(root), normalized_id) is not None:
        return root
    return None


def _peer_defined_in_home(home: Path, peer_id: str) -> bool:
    """Whether this profile's own ``config.yaml`` defines (or overrides) the peer entry."""
    own = _read_config(home).get("bot_peers")
    return isinstance(own, dict) and peer_id in own


def _read_peer_key(home: Path, peer_id: str) -> str:
    """A peer's key from the profile's `.env`; the host root's only for a root-only peer."""
    try:
        lookup = credentials.env_lookup()
        # Every merged peer name guards the legacy collapse: host-a owns host.a's old variable.
        names = tuple(_merged_bot_peers(home))
        with profile_scope(home):
            key = peers.read_key(lookup, peer_id, names).strip()
        if not key and not _peer_defined_in_home(home, peer_id):
            root = _host_root(home)
            if root is not None:
                with profile_scope(root):
                    key = peers.read_key(lookup, peer_id, names).strip()
        return key
    except ImportError:
        return ""


def ask_any(
    home: Path,
    agent_id: str,
    message: str,
    *,
    context: str = "",
    thread_id: str = "",
    hop_count: int = 0,
    profile: str = "default",
    http_post: Optional[external_agents.HttpPost] = None,
) -> Dict[str, Any]:
    """Dispatch a handoff to an external agent, same-host sibling bot, or cross-host Hermes peer."""
    if hop_count >= external_agents.MAX_HANDOFF_HOPS:
        raise external_agents.ExternalAgentError(
            f"Handoff hop limit ({external_agents.MAX_HANDOFF_HOPS}) reached; refusing loop.", 429
        )
    cleaned_message = message.strip()
    if not cleaned_message:
        raise external_agents.ExternalAgentError("Message cannot be empty.", 400)

    normalized_id = agent_id.strip().lower()
    ext_home = _external_home_for(home, normalized_id)
    if ext_home is not None:
        return external_agents.ask(
            ext_home,
            normalized_id,
            cleaned_message,
            context=context,
            thread_id=thread_id,
            hop_count=hop_count,
            profile=profile,
            http_post=http_post,
        )

    base_url: Optional[str] = None
    auth: Optional[str] = None
    kind = ""
    resolved_id = agent_id
    label = agent_id
    peer_match: Optional[_PeerTarget] = None
    peer_root: Optional[str] = None
    peer_sub: Optional[str] = None
    peer_key = ""
    failed_profile_key = ""

    local_match = _find_local_bot(home, agent_id)
    if local_match is not None:
        base_url = _loopback_for_sibling(local_match.home, local_match.profile)
        auth = link.authorization(local_match.home) or link.authorization(link.root_home(local_match.home))
        kind = "bot"
        resolved_id = local_match.profile
        label = local_match.name
    else:
        peer_match = _find_peer(home, agent_id)
        if peer_match is not None:
            peer_root = external_agents.validate_url(peer_match.url)
            base_url = peer_root
            peer_sub = peer_match.sub_profile
            if peer_sub:
                base_url = f"{peer_root.rstrip('/')}/p/{urllib.parse.quote(peer_sub, safe='')}"
            peer_key = _read_peer_key(home, peer_match.peer_id)
            profile_key = ""
            if peer_sub:
                profile_key = peers.cached_profile_key(peer_root, peer_key, peer_sub) if peer_key else ""
                if not profile_key and peer_key:
                    fresh = peers.fetch_profiles(
                        peer_root, peer_key, http_post, timeout_s=peers.PROFILE_LIST_TIMEOUT_S
                    )
                    profile_key = peers.profile_key_from(fresh, peer_sub)
                    if profile_key:
                        peers.remember_profile_key(peer_root, peer_key, peer_sub, profile_key)
            key = profile_key or peer_key
            auth = f"Bearer {key}" if key else None
            kind = "peer"
            failed_profile_key = profile_key
            resolved_id = (
                f"{peer_match.peer_id}/{peer_sub}"
                if peer_sub
                else peer_match.peer_id
            )
            label = peer_match.label

    if base_url is None:
        raise external_agents.ExternalAgentError(
            f"No bot, peer or external agent named '{agent_id}'. Call agent_list to see available targets.",
            404,
        )

    post_kwargs: Dict[str, Any] = {
        "message": cleaned_message,
        "context": context,
        "caller_profile": profile,
        "hop_count": hop_count,
        "http_post": http_post,
    }
    try:
        reply = _post_hermes_completion(base_url, auth, **post_kwargs)
    except external_agents.ExternalAgentError as err:
        if not (
            kind == "peer"
            and failed_profile_key
            and getattr(err, "upstream_status", None) == 401
            and peer_root
            and peer_key
            and peer_match is not None
            and peer_sub
        ):
            raise
        peers.forget_profile_key(peer_root, peer_key, peer_sub)
        refreshed = peers.profile_key_from(
            peers.fetch_profiles(
                peer_root, peer_key, http_post, timeout_s=peers.PROFILE_LIST_TIMEOUT_S
            ),
            peer_sub,
        )
        retry_key = ""
        if refreshed and refreshed != failed_profile_key:
            peers.remember_profile_key(peer_root, peer_key, peer_sub, refreshed)
            retry_key = refreshed
        elif peer_key != failed_profile_key:
            retry_key = peer_key
        if not retry_key:
            raise
        reply = _post_hermes_completion(base_url, f"Bearer {retry_key}", **post_kwargs)
    return {"agent": resolved_id, "name": label, "kind": kind, "reply": reply}


def _a2a_disabled(config: Any) -> bool:
    """Whether the profile switched ``a2a`` off (``agent.disabled_toolsets`` as list or string)."""
    try:
        names = (config.get("agent") or {}).get("disabled_toolsets") or []
    except Exception:
        return False
    if isinstance(names, str):
        return "a2a" in [part.strip() for part in names.split(",")]
    return "a2a" in [str(name).strip() for name in names]


def _with_a2a(original: Callable[..., Any]) -> Callable[..., Any]:
    """Ensure ``a2a`` is included on ``api_server`` turns when ``config`` declares ``a2a_agents``."""

    def get_platform_tools(config: Any, platform: Any, *args: Any, **kwargs: Any) -> Any:
        enabled = original(config, platform, *args, **kwargs)
        if platform == "api_server" and "a2a" not in enabled and not _a2a_disabled(config):
            a2a_cfg = config.get("a2a_agents") if isinstance(config, dict) else None
            if isinstance(a2a_cfg, dict) and a2a_cfg:
                return set(enabled) | {"a2a"}
        return enabled

    get_platform_tools.gots_agents = True  # type: ignore[attr-defined]
    return get_platform_tools


def include_toolsets() -> bool:
    """Wire ``a2a`` onto ``api_server`` runs when configured, mirroring ``clarify.include_toolset``."""
    wired = False
    for name in TOOLSET_MODULES:
        try:
            module = importlib.import_module(name)
        except Exception:
            continue
        original = getattr(module, "_get_platform_tools", None)
        if not callable(original):
            continue
        if not getattr(original, "gots_agents", False):
            module._get_platform_tools = _with_a2a(original)
        wired = True
    return wired


def content(_session: Any = None) -> str:
    """The handoff prompt section, fixed text so prompt caching holds across turns."""
    return HANDOFF_PROMPT


def register_section(ctx: Any) -> bool:
    """Tell new sessions how to execute ``@agent`` handoffs."""
    return prompt_section.register(ctx, SECTION, content, "how to hand off to mentioned agents")


SCHEMAS: Dict[str, Dict[str, Any]] = {
    "agent_list": tools_common.tool_schema(
        "agent_list",
        "List every agent this bot can hand off to: same-host sibling Hermes bots, cross-host "
        "Hermes peers, A2A agents, and configured external agents (Claude, ChatGPT, Antigravity).",
        {},
    ),
    "agent_ask": tools_common.tool_schema(
        "agent_ask",
        "Send a message and optional context summary to a same-host sibling bot (kind 'bot'), "
        "cross-host Hermes peer (kind 'peer'), or external agent (kind 'external') from agent_list "
        "and return its attributed reply. For A2A agents use a2a_call.",
        {
            "agent": {
                "type": "string",
                "description": "The agent id from agent_list (e.g. 'ops', 'mac-mini/reviewer', or 'claude').",
            },
            "message": {"type": "string", "description": "The task or question for the target agent."},
            "context": {
                "type": "string",
                "description": "Concise summary of the relevant conversation context.",
            },
            "thread_id": {
                "type": "string",
                "description": "Optional thread id to continue a multi-turn exchange.",
            },
        },
        ["agent", "message"],
    ),
}


def wire(adapter: Any) -> bool:
    """Ensure API-server agents carry ``agent_list`` and ``agent_ask`` and include ``a2a`` when configured."""
    global _adapter
    _adapter = adapter
    include_toolsets()
    a = tools_common.wire_tool(adapter, "agent_list", SCHEMAS["agent_list"], "agent_list")
    b = tools_common.wire_tool(adapter, "agent_ask", SCHEMAS["agent_ask"], "agent_ask")
    return a and b


def register(ctx: Any) -> bool:
    """Register ``agent_list`` and ``agent_ask`` in the ``gots`` toolset."""
    add = getattr(ctx, "register_tool", None)
    if not callable(add):
        return False

    def handle_list(_args: Dict[str, Any], **_kwargs: Any) -> str:
        home = home_of(current_path())
        return json.dumps(tool_roster(home), ensure_ascii=False)

    def handle_ask(args: Dict[str, Any], **kwargs: Any) -> str:
        home = home_of(current_path())
        agent_id = str(args.get("agent") or "").strip()
        message = str(args.get("message") or "").strip()
        context = str(args.get("context") or "")
        thread_id = str(args.get("thread_id") or "")
        session_id = kwargs.get("session_id") or kwargs.get("task_id")
        profile = link.profile_name(home)
        hop_count = external_agents.session_hop_count(str(session_id) if session_id else None)
        try:
            result = ask_any(
                home,
                agent_id,
                message,
                context=context,
                thread_id=thread_id,
                hop_count=hop_count,
                profile=profile,
            )
            return json.dumps({"ok": True, **result}, ensure_ascii=False)
        except external_agents.ExternalAgentError as err:
            return json.dumps({"ok": False, "error": str(err)}, ensure_ascii=False)

    try:
        r1 = add(
            name="agent_list",
            toolset="gots",
            schema=SCHEMAS["agent_list"],
            handler=handle_list,
            emoji="🤝",
        )
        r2 = add(
            name="agent_ask",
            toolset="gots",
            schema=SCHEMAS["agent_ask"],
            handler=handle_ask,
            emoji="🤝",
        )
    except Exception:
        logger.warning("gots: couldn't register agent handoff tools", exc_info=True)
        return False
    return r1 is not False and r2 is not False
