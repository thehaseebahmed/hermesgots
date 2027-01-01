"""Outbound external agents: Claude, ChatGPT, Antigravity, MCP or A2A endpoints reached from a bot.

This module stores and dispatches external agents registered directly on the Gots plugin — remote
A2A agents, MCP endpoints, or direct OpenAI / Anthropic HTTP endpoints — while ``agents.py`` routes
same-host sibling bots and cross-host ``bot_peers`` alongside them through ``agent_ask``.

Secrets never live in ``gots.db``: each agent names an environment variable (``api_key_env``)
resolved at call time via ``credentials.env_lookup()`` inside ``profile_scope(home)`` — never
``os.environ`` directly, and preserving ``credentials.py``'s ``ImportError`` → 501 contract.

Every outbound call is bounded by a timeout, a reply byte cap, URL validation (sharing
``link.base_address`` and ``webbridge._loopback``), atomic ``update_setting`` writes, and a
session-tracked hop ceiling (``MAX_HANDOFF_HOPS``) to prevent agent-to-agent loops.
"""

from __future__ import annotations

import json
import logging
import re
import threading
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Callable, Dict, Iterable, List, Optional, Tuple

from . import credentials, link, mcp_call, webbridge
from .profile_scope import profile_scope
from .store import db_path, get_setting, now_ms, update_setting

logger = logging.getLogger(__name__)

FEATURE = "external_agents"
SETTING = "external_agents"

KINDS = frozenset({"a2a", "mcp", "openai", "anthropic"})
SLUG_RE = re.compile(r"\A[a-z0-9][a-z0-9._-]{0,63}\Z")
ENV_VAR = re.compile(r"\A[A-Z_][A-Z0-9_]{0,127}\Z")

DEFAULT_TIMEOUT_S = 60
MIN_TIMEOUT_S = 5
MAX_TIMEOUT_S = 300
MAX_HANDOFF_HOPS = 3
MAX_REPLY_BYTES = 1024 * 1024  # 1 MiB
MAX_AGENTS = 50
_SESSION_HOPS_CAP = 512

DEFAULT_URLS: Dict[str, str] = {
    "openai": "https://api.openai.com/v1/chat/completions",
    "anthropic": "https://api.anthropic.com/v1/messages",
}
DEFAULT_MODELS: Dict[str, str] = {
    "openai": "gpt-4o",
    "anthropic": "claude-sonnet-4-5",
}

_hops_lock = threading.Lock()
_session_hops: Dict[str, int] = {}


class ExternalAgentError(Exception):
    """A refused configuration or failed external agent call, with an HTTP status for routes."""

    def __init__(self, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.status = status


def record_session_hop(session_id: str, hop_count: int) -> None:
    """Remember the inbound hop depth for ``session_id`` so downstream ``agent_ask`` calls carry it."""
    if not session_id:
        return
    with _hops_lock:
        if len(_session_hops) >= _SESSION_HOPS_CAP:
            _session_hops.pop(next(iter(_session_hops)))
        _session_hops[session_id] = max(0, int(hop_count))


def session_hop_count(session_id: Optional[str]) -> int:
    """Current handoff hop depth for ``session_id`` (0 for ordinary human chats)."""
    if not session_id:
        return 0
    with _hops_lock:
        depth = _session_hops.get(session_id)
    if depth is not None:
        return depth
    # An inbound MCP bridge session whose depth wasn't recorded in this process starts at 1.
    return 1 if session_id.startswith("gots-mcp-") else 0


def _read_secret(home: Path, key: str) -> Optional[str]:
    """Read a profile-scoped secret via ``credentials.env_lookup()``.

    Propagates ``ImportError`` as a 501 ``ExternalAgentError`` so a host without the credential
    pool is never misreported as an unset variable.
    """
    if not key:
        return None
    try:
        lookup = credentials.env_lookup()
    except ImportError as err:
        raise ExternalAgentError("This host has no credential pool to read external agent keys.", 501) from err
    with profile_scope(home):
        value = lookup(key)
    return value.strip() if isinstance(value, str) and value.strip() else None


def validate_url(url: str) -> str:
    """HTTPS anywhere, HTTP on loopback only, no embedded credentials (reusing ``link`` and ``webbridge``)."""
    cleaned = url.strip()
    if link.base_address(cleaned) is None:
        raise ExternalAgentError("Agent URL must start with https:// (or http:// on localhost).", 400)
    parsed = urllib.parse.urlsplit(cleaned)
    if parsed.username or parsed.password:
        raise ExternalAgentError("Agent URL must not embed credentials; use api_key_env instead.", 400)
    if parsed.scheme == "http" and not webbridge._loopback(parsed.hostname or ""):
        raise ExternalAgentError("Plain http:// is only allowed for loopback hosts; use https://.", 400)
    return cleaned


def _dict_map(raw: Any) -> Dict[str, Dict[str, Any]]:
    if not isinstance(raw, dict):
        return {}
    return {k: dict(v) for k, v in raw.items() if isinstance(k, str) and isinstance(v, dict)}


def _public_record(record: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": record["id"],
        "name": record["name"],
        "kind": record["kind"],
        "url": record.get("url") or "",
        "mcp_tool": record.get("mcp_tool") or "",
        "model": record.get("model") or "",
        "api_key_env": record.get("api_key_env") or "",
        "description": record.get("description") or "",
        "timeout": int(record.get("timeout") or DEFAULT_TIMEOUT_S),
        "enabled": bool(record.get("enabled", True)),
        "updated_at": int(record.get("updated_at") or 0),
    }


def list_agents(path: Path) -> List[Dict[str, Any]]:
    """Every configured external agent on this profile, sorted by name."""
    items = [_public_record(rec) for rec in _dict_map(get_setting(path, SETTING)).values()]
    items.sort(key=lambda r: (r["name"].lower(), r["id"]))
    return items


def get_agent(path: Path, agent_id: str) -> Optional[Dict[str, Any]]:
    rec = _dict_map(get_setting(path, SETTING)).get(agent_id)
    return _public_record(rec) if rec is not None else None


def list_agents_for_home(home: Path) -> List[Dict[str, Any]]:
    """Every external agent visible to ``home``: own profile's rows overlaid on the host root's."""
    by_id: Dict[str, Dict[str, Any]] = {}
    try:
        root = link.root_home(home)
        if root.resolve() != home.resolve() and root.is_dir():
            for rec in list_agents(db_path(root)):
                by_id[rec["id"]] = rec
    except OSError:
        pass
    for rec in list_agents(db_path(home)):
        by_id[rec["id"]] = rec
    rows = list(by_id.values())
    rows.sort(key=lambda r: (r["name"].lower(), r["id"]))
    return rows


def upsert_agent(path: Path, payload: Dict[str, Any]) -> Dict[str, Any]:
    """Validate and atomically save one external agent record."""
    agent_id = str(payload.get("id") or "").strip().lower()
    if not SLUG_RE.match(agent_id):
        raise ExternalAgentError(
            "Agent id must be 1–64 lowercase letters, digits, '.', '_' or '-', starting with a letter or digit.",
            400,
        )
    name = str(payload.get("name") or agent_id).strip()[:80]
    if not name:
        raise ExternalAgentError("Agent name cannot be empty.", 400)
    kind = str(payload.get("kind") or "").strip().lower()
    if kind not in KINDS:
        raise ExternalAgentError(f"Agent kind must be one of: {', '.join(sorted(KINDS))}.", 400)

    url_raw = str(payload.get("url") or "").strip()
    mcp_tool = str(payload.get("mcp_tool") or "").strip()
    if kind == "mcp":
        if not url_raw and not mcp_tool:
            raise ExternalAgentError("An MCP agent needs either a remote url or a local mcp_tool (<server>.<tool>).", 400)
        if mcp_tool:
            try:
                mcp_call.split(mcp_tool)
            except Exception as err:
                raise ExternalAgentError(str(err), 400) from err
        url = validate_url(url_raw) if url_raw else ""
    elif kind == "a2a":
        if not url_raw:
            raise ExternalAgentError("An A2A agent requires a url.", 400)
        url = validate_url(url_raw)
    else:
        url = validate_url(url_raw) if url_raw else DEFAULT_URLS[kind]

    api_key_env = str(payload.get("api_key_env") or "").strip()
    if api_key_env and not ENV_VAR.match(api_key_env):
        raise ExternalAgentError(
            "api_key_env must be an uppercase environment variable name (e.g. ANTHROPIC_API_KEY).",
            400,
        )

    model = str(payload.get("model") or "").strip()[:120]
    if not model and kind in DEFAULT_MODELS:
        model = DEFAULT_MODELS[kind]

    description = str(payload.get("description") or "").strip()[:240]
    raw_timeout = payload.get("timeout", DEFAULT_TIMEOUT_S)
    try:
        timeout = int(raw_timeout)
    except (TypeError, ValueError) as err:
        raise ExternalAgentError("timeout must be a whole number of seconds.", 400) from err
    if timeout < MIN_TIMEOUT_S or timeout > MAX_TIMEOUT_S:
        raise ExternalAgentError(f"timeout must be between {MIN_TIMEOUT_S} and {MAX_TIMEOUT_S} seconds.", 400)

    enabled = bool(payload.get("enabled", True))
    record = {
        "id": agent_id,
        "name": name,
        "kind": kind,
        "url": url,
        "mcp_tool": mcp_tool,
        "model": model,
        "api_key_env": api_key_env,
        "description": description,
        "timeout": timeout,
        "enabled": enabled,
        "updated_at": now_ms(),
    }

    def _mutate(raw: Any) -> Tuple[Dict[str, Dict[str, Any]], Dict[str, Any]]:
        current = _dict_map(raw)
        if agent_id not in current and len(current) >= MAX_AGENTS:
            raise ExternalAgentError(f"At most {MAX_AGENTS} external agents can be configured per profile.", 400)
        current[agent_id] = record
        return current, _public_record(record)

    return update_setting(path, SETTING, _mutate)


def remove_agent(path: Path, agent_id: str) -> bool:
    """Atomically remove an external agent by id. Returns True if it existed."""

    def _mutate(raw: Any) -> Tuple[Optional[Dict[str, Dict[str, Any]]], bool]:
        current = _dict_map(raw)
        if agent_id not in current:
            return current or None, False
        del current[agent_id]
        return current or None, True

    return bool(update_setting(path, SETTING, _mutate))


HttpPost = Callable[[str, Dict[str, str], Optional[bytes], float], Tuple[int, bytes]]


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Refuse every 3xx instead of forwarding the request (and its Authorization) elsewhere."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):  # type: ignore[no-untyped-def]
        return None


def _default_http_post(url: str, headers: Dict[str, str], body: Optional[bytes], timeout: float) -> Tuple[int, bytes]:
    method = "POST" if body is not None else "GET"
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    opener = urllib.request.build_opener(_NoRedirect())
    try:
        with opener.open(req, timeout=timeout) as resp:
            return int(resp.status), resp.read(MAX_REPLY_BYTES)
    except urllib.error.HTTPError as err:
        try:
            data = err.read(MAX_REPLY_BYTES) if err.fp else b""
        finally:
            err.close()
        return int(err.code), data
    except urllib.error.URLError as err:
        raise ExternalAgentError(f"Could not reach {url}: {err.reason}", 502) from err
    except TimeoutError as err:
        raise ExternalAgentError(f"External agent timed out after {timeout:.0f}s.", 504) from err


def _texts(items: Any, *, require_type: Optional[str] = None) -> str:
    if not isinstance(items, list):
        return ""
    parts = [
        item["text"]
        for item in items
        if isinstance(item, dict)
        and isinstance(item.get("text"), str)
        and (require_type is None or item.get("type") == require_type)
    ]
    return "\n".join(parts).strip()


def _build_a2a(
    agent: Dict[str, Any], text: str, ctx: str, thread_id: str, key: Optional[str], headers: Dict[str, str]
) -> Dict[str, Any]:
    if key:
        headers["Authorization"] = f"Bearer {key}"
    prompt = f"{ctx}\n\n{text}" if ctx else text
    params: Dict[str, Any] = {"message": {"role": "ROLE_USER", "parts": [{"text": prompt}]}}
    if thread_id:
        params["message"]["contextId"] = thread_id
    return {"jsonrpc": "2.0", "id": 1, "method": "SendMessage", "params": params}


def _extract_a2a(data: Dict[str, Any]) -> str:
    if isinstance(data.get("error"), dict):
        raise ExternalAgentError(f"A2A agent returned an error: {data['error'].get('message') or 'A2A error'}", 502)
    result = data.get("result")
    if isinstance(result, dict):
        for container in (result, (result.get("status") or {}).get("message"), result.get("message")):
            if isinstance(container, dict):
                found = _texts(container.get("parts"))
                if found:
                    return found
        artifacts = result.get("artifacts")
        if isinstance(artifacts, list):
            chunks = [_texts(art.get("parts")) for art in artifacts if isinstance(art, dict)]
            joined = "\n".join(c for c in chunks if c).strip()
            if joined:
                return joined
    return json.dumps(result if result is not None else data, ensure_ascii=False)


def _build_mcp(
    agent: Dict[str, Any], text: str, ctx: str, thread_id: str, key: Optional[str], headers: Dict[str, str]
) -> Dict[str, Any]:
    if key:
        headers["Authorization"] = f"Bearer {key}"
    prompt = f"{ctx}\n\n{text}" if ctx else text
    tool_name = agent["mcp_tool"].split(".", 1)[-1] if agent["mcp_tool"] else "bot_ask"
    tool_args: Dict[str, Any] = {"message": prompt}
    if thread_id:
        tool_args["thread_id"] = thread_id
    return {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "tools/call",
        "params": {"name": tool_name, "arguments": tool_args},
    }


def _extract_mcp(data: Dict[str, Any]) -> str:
    if isinstance(data.get("error"), dict):
        raise ExternalAgentError(f"MCP agent returned an error: {data['error'].get('message') or 'MCP error'}", 502)
    result = data.get("result")
    if isinstance(result, dict):
        found = _texts(result.get("content"))
        if found:
            return found
    return json.dumps(result if result is not None else data, ensure_ascii=False)


def _build_openai(
    agent: Dict[str, Any], text: str, ctx: str, _thread_id: str, key: Optional[str], headers: Dict[str, str]
) -> Dict[str, Any]:
    if key:
        headers["Authorization"] = f"Bearer {key}"
    messages: List[Dict[str, str]] = []
    if ctx:
        messages.append({"role": "system", "content": ctx})
    messages.append({"role": "user", "content": text})
    return {"model": agent["model"] or DEFAULT_MODELS["openai"], "messages": messages}


def _extract_openai(data: Dict[str, Any]) -> str:
    choices = data.get("choices")
    if isinstance(choices, list) and choices and isinstance(choices[0], dict):
        return str((choices[0].get("message") or {}).get("content") or "").strip()
    if isinstance(data.get("output_text"), str):
        return data["output_text"].strip()
    return json.dumps(data, ensure_ascii=False)


def _build_anthropic(
    agent: Dict[str, Any], text: str, ctx: str, _thread_id: str, key: Optional[str], headers: Dict[str, str]
) -> Dict[str, Any]:
    if key:
        headers["x-api-key"] = key
    headers["anthropic-version"] = "2023-06-01"
    payload: Dict[str, Any] = {
        "model": agent["model"] or DEFAULT_MODELS["anthropic"],
        "max_tokens": 4096,
        "messages": [{"role": "user", "content": text}],
    }
    if ctx:
        payload["system"] = ctx
    return payload


def _extract_anthropic(data: Dict[str, Any]) -> str:
    found = _texts(data.get("content"), require_type="text")
    return found if found else json.dumps(data, ensure_ascii=False)


TransportBuilder = Callable[[Dict[str, Any], str, str, str, Optional[str], Dict[str, str]], Dict[str, Any]]
TransportExtractor = Callable[[Dict[str, Any]], str]

TRANSPORTS: Dict[str, Tuple[TransportBuilder, TransportExtractor]] = {
    "a2a": (_build_a2a, _extract_a2a),
    "mcp": (_build_mcp, _extract_mcp),
    "openai": (_build_openai, _extract_openai),
    "anthropic": (_build_anthropic, _extract_anthropic),
}


def ask(
    home: Path,
    agent_id: str,
    message: str,
    *,
    context: str = "",
    thread_id: str = "",
    hop_count: int = 0,
    profile: Optional[str] = None,
    http_post: Optional[HttpPost] = None,
    secret_reader: Optional[Callable[[str], Optional[str]]] = None,
) -> Dict[str, Any]:
    """Send a handoff message to a configured external agent and return its attributed reply."""
    if hop_count >= MAX_HANDOFF_HOPS:
        raise ExternalAgentError(
            f"Handoff stopped: hop limit ({MAX_HANDOFF_HOPS}) reached to prevent agent-to-agent loops.",
            429,
        )
    text = (message or "").strip()
    if not text:
        raise ExternalAgentError("Message cannot be empty.", 400)

    agent = get_agent(db_path(home), agent_id.strip().lower())
    if agent is None:
        raise ExternalAgentError(f"No external agent named {agent_id!r}.", 404)
    if not agent["enabled"]:
        raise ExternalAgentError(f"External agent {agent['name']!r} is disabled.", 409)

    kind = agent["kind"]
    transport = TRANSPORTS.get(kind)
    if transport is None:
        raise ExternalAgentError(f"Unsupported external agent kind: {kind!r}.", 400)

    post = http_post or _default_http_post
    timeout = float(agent["timeout"])
    ctx = context.strip()

    key: Optional[str] = None
    if agent["api_key_env"]:
        key = secret_reader(agent["api_key_env"]) if secret_reader is not None else _read_secret(home, agent["api_key_env"])
        if not key:
            raise ExternalAgentError(
                f"External agent {agent['name']!r} needs {agent['api_key_env']} set in this profile's environment.",
                400,
            )

    if kind == "mcp" and agent["mcp_tool"] and not agent["url"]:
        prompt = f"{ctx}\n\n{text}" if ctx else text
        args: Dict[str, Any] = {"message": prompt}
        if thread_id:
            args["thread_id"] = thread_id
        try:
            raw = mcp_call.call(profile, agent["mcp_tool"], args, timeout=timeout)
        except Exception as err:
            raise ExternalAgentError(f"MCP call to {agent['name']!r} failed: {err}", 502) from err
        reply = raw if isinstance(raw, str) else json.dumps(raw, ensure_ascii=False)
        return {"agent": agent["id"], "name": agent["name"], "kind": kind, "reply": reply}

    headers: Dict[str, str] = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "X-Gots-Hop-Count": str(hop_count + 1),
    }
    build, extract = transport
    payload = build(agent, text, ctx, thread_id, key, headers)

    status, raw_bytes = post(agent["url"], headers, json.dumps(payload).encode("utf-8"), timeout)
    if status >= 400:
        snippet = raw_bytes.decode("utf-8", errors="replace")[:300].strip()
        raise ExternalAgentError(f"{agent['name']} returned HTTP {status}: {snippet or 'request failed'}", 502)

    try:
        data = json.loads(raw_bytes.decode("utf-8"))
    except Exception as err:
        raise ExternalAgentError(f"{agent['name']} returned invalid JSON.", 502) from err

    return {"agent": agent["id"], "name": agent["name"], "kind": kind, "reply": extract(data)}
