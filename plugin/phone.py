"""A phone for a bot: a spare Android running DroidPod, reached over Tailscale.

DroidPod (``HyunSeob/droidpod``, MIT) turns a phone into a remote MCP server that answers at
``https://<device>.<tailnet>.ts.net/mcp`` and lets in only a client holding an OAuth token it issued.
This module is that client for one bot. It pairs by OAuth Device Flow (RFC 8628), keeps the token in
the bot's own ``.env``, and makes every call the bot, the phone view and the user's taps send. One
client matters: DroidPod gives the screen to one client at a time (its screen lease), so a second
client watching what the bot does would be told ``busy`` while the bot works.

What is kept where:

- The phone's address and the client id DroidPod registered are in the bot's store (``SETTING``):
  neither lets anyone in.
- The access and refresh tokens are lines of the bot's ``.env`` (``TOKEN_ENV``, ``REFRESH_ENV``),
  read back through Hermes's ``get_env_prefer_dotenv`` inside the bot's own profile scope.
- The device code a pairing waits on never leaves the thread that polls for it.
- Who drives the phone, what the bot asked the user for there and the chats a hold stopped are one
  record in the bot's store (``HOLD_SETTING``), so a host that restarts while the user is in the
  middle of something on the phone does not hand it back to the bot.

DroidPod's own Take Control page is not drawn here: it answers only on the phone's own origin, inside
no frame, signed in with a passkey on that origin. It is the one way into apps the owner protected,
and the app opens it in a browser tab (``owner_link``).
"""

from __future__ import annotations

import json
import logging
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Callable, Dict, List, NamedTuple, Optional, Tuple

from .hold import BOT, HUMAN

logger = logging.getLogger(__name__)

FEATURE = "phone"
OBJECT = "gots.phone"
SETTING = "phone"
HOLD_SETTING = "phone_hold"
TOKEN_ENV = "GOTS_PHONE_TOKEN"
REFRESH_ENV = "GOTS_PHONE_REFRESH"

SCOPE = "phone:read phone:control"
DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code"
PROTOCOL = "2025-06-18"

NOT_PAIRED = "not_paired"
PAIRING = "pairing"
READY = "ready"
UNREACHABLE = "unreachable"
SIGNED_OUT = "signed_out"
# The owner is using the phone through DroidPod's own Take Control, which blocks every client.
OWNER = "owner_control"

# Only https: the token is sent with every call. Tests add http for a server on loopback.
SCHEMES: Tuple[str, ...] = ("https",)
READ_TIMEOUT_S = 15.0
CALL_TIMEOUT_S = 40.0
REPLY_MAX = 24 * 1024 * 1024
MESSAGE_MAX = 300
# What a hold or an ask is worth keeping for: long past any sign-in.
KEEP_S = 7 * 24 * 3600


class Refused(ValueError):
    """What the phone, or the bot's setting for it, won't do, with the code the caller acts on."""

    def __init__(self, message: str, code: str, extra: Optional[Dict[str, Any]] = None) -> None:
        super().__init__(message)
        self.code = code
        self.extra = extra or {}


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """A credential is never carried to wherever a redirect points."""

    def redirect_request(self, *_args: Any, **_kwargs: Any) -> None:
        return None


_opener = urllib.request.build_opener(_NoRedirect())


# ── the address ──────────────────────────────────────────────────────────────────────────────────


def origin_of(url: Any) -> str:
    """The phone's origin, from the MCP URL DroidPod shows or from its host alone."""
    text = url.strip() if isinstance(url, str) else ""
    if text and "://" not in text:
        text = "https://" + text
    try:
        parts = urllib.parse.urlsplit(text)
        port = f":{parts.port}" if parts.port else ""
    except ValueError:
        parts, port = None, ""
    if parts is None or parts.scheme not in SCHEMES or not parts.hostname or parts.username or parts.password:
        raise Refused("Give the phone's MCP URL, the https address DroidPod shows.", "bad_address")
    return f"{parts.scheme}://{parts.hostname.lower()}{port}"


# ── what is kept ─────────────────────────────────────────────────────────────────────────────────


def settings(path: Path) -> Dict[str, Any]:
    """The phone this bot is paired with, or is pairing with. A store that can't be read is no phone."""
    try:
        from .store import get_setting

        held = get_setting(path, SETTING)
    except Exception:
        logger.debug("gots: couldn't read the phone setting", exc_info=True)
        return {}
    return held if isinstance(held, dict) else {}


def _save(path: Path, value: Optional[Dict[str, Any]]) -> None:
    from .store import put_setting

    put_setting(path, SETTING, value)


def _secret(home: Path, key: str) -> str:
    from agent.credential_pool import get_env_prefer_dotenv

    from .profile_scope import profile_scope

    with profile_scope(home):
        return str(get_env_prefer_dotenv(key) or "").strip()


def _keep_tokens(home: Path, said: Dict[str, Any]) -> None:
    """Writes a token answer into the bot's ``.env``. This is the code that manages those lines."""
    from .host_env import set_env

    access = said.get("access_token")
    if not isinstance(access, str) or not access:
        raise Refused("The phone sent no token.", "pair_failed")
    set_env(home, TOKEN_ENV, access)
    refresh = said.get("refresh_token")
    if isinstance(refresh, str) and refresh:
        set_env(home, REFRESH_ENV, refresh)


def paired(path: Path) -> bool:
    held = settings(path)
    return bool(held.get("origin") and held.get("client_id") and held.get("paired_at"))


# ── HTTP ─────────────────────────────────────────────────────────────────────────────────────────


class _Answer(NamedTuple):
    status: int
    headers: Dict[str, str]
    body: bytes


def _send(url: str, data: Optional[bytes], headers: Dict[str, str], timeout: float) -> _Answer:
    request = urllib.request.Request(url, data=data, headers=headers, method="POST" if data is not None else "GET")
    try:
        with _opener.open(request, timeout=timeout) as response:
            raw = response.read(REPLY_MAX + 1)
            status, got = response.status, {k.lower(): v for k, v in response.headers.items()}
    except urllib.error.HTTPError as error:
        raw = error.read(REPLY_MAX + 1) if error.fp else b""
        status, got = error.code, {k.lower(): v for k, v in (error.headers or {}).items()}
    except TimeoutError:
        raise Refused(f"The phone didn't answer in {int(timeout)} seconds.", UNREACHABLE) from None
    except (OSError, ValueError):
        raise Refused("Couldn't reach the phone. Check it shows LIVE in DroidPod.", UNREACHABLE) from None
    if len(raw) > REPLY_MAX:
        raise Refused("The phone sent more than this host reads.", "bad_reply")
    return _Answer(status, got, raw)


def _json(answer: _Answer) -> Dict[str, Any]:
    try:
        found = json.loads(answer.body or b"{}")
    except ValueError:
        found = None
    return found if isinstance(found, dict) else {}


def _form(url: str, fields: Dict[str, str]) -> _Answer:
    body = urllib.parse.urlencode(fields).encode()
    headers = {"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"}
    return _send(url, body, headers, READ_TIMEOUT_S)


def _discover(origin: str) -> Dict[str, str]:
    """The phone's OAuth endpoints, each on its own origin or refused."""
    answer = _send(f"{origin}/.well-known/oauth-authorization-server", None, {"Accept": "application/json"},
                   READ_TIMEOUT_S)
    said = _json(answer)
    if answer.status != 200 or not said:
        raise Refused("That address doesn't answer as DroidPod.", "not_droidpod")
    found = {}
    for key in ("issuer", "registration_endpoint", "device_authorization_endpoint", "token_endpoint"):
        value = said.get(key)
        if not isinstance(value, str) or (value.rstrip("/") != origin and not value.startswith(origin + "/")):
            if key == "device_authorization_endpoint":
                raise Refused("This DroidPod can't pair from a host. Update DroidPod on the phone.", "too_old")
            raise Refused("That address doesn't answer as DroidPod.", "not_droidpod")
        found[key] = value
    return found


# ── pairing ──────────────────────────────────────────────────────────────────────────────────────

_pairings: Dict[str, threading.Event] = {}
_pairings_lock = threading.Lock()


def pair(path: Path, home: Path, url: Any, name: str, start: Callable[..., Any] = None) -> Dict[str, Any]:
    """Starts pairing: registers this bot as a client, asks for a code, and polls for the token on a
    thread of its own, so it lands with the app closed. Answers what the user checks on the phone."""
    origin = origin_of(url)
    found = _discover(origin)
    registered = _json(_send(
        found["registration_endpoint"],
        json.dumps({
            "client_name": name[:60] or "Gots",
            "grant_types": [DEVICE_GRANT, "refresh_token"],
            "token_endpoint_auth_method": "none",
        }).encode(),
        {"Content-Type": "application/json", "Accept": "application/json"},
        READ_TIMEOUT_S,
    ))
    client = registered.get("client_id")
    if not isinstance(client, str) or not client:
        raise Refused("The phone didn't register this bot.", "pair_failed")
    asked = _form(found["device_authorization_endpoint"], {"client_id": client, "scope": SCOPE})
    said = _json(asked)
    code, user_code = said.get("device_code"), said.get("user_code")
    verify = said.get("verification_uri_complete") or said.get("verification_uri")
    if asked.status != 200 or not all(isinstance(one, str) and one for one in (code, user_code, verify)):
        raise Refused("The phone wouldn't start pairing.", "pair_failed")
    if not str(verify).startswith(origin + "/"):
        raise Refused("The phone's consent page isn't on its own address.", "not_droidpod")
    expires = time.time() + max(30, min(int(said.get("expires_in") or 600), 1800))
    interval = max(1, min(int(said.get("interval") or 5), 30))
    _save(path, {
        "origin": origin,
        "client_id": client,
        "pairing": {"user_code": user_code, "verify_url": verify, "expires_at": expires},
    })
    stop = threading.Event()
    with _pairings_lock:
        old = _pairings.pop(str(path), None)
        if old:
            old.set()
        _pairings[str(path)] = stop
    work = lambda: _poll(path, home, found["token_endpoint"], client, str(code), interval, expires, stop)  # noqa: E731
    (start or _thread)(work)
    return state_of(path)


def _thread(work: Callable[[], None]) -> None:
    from .profile_scope import thread_scope

    scope = thread_scope()
    threading.Thread(target=lambda: scope.run(work), name="gots-phone-pair", daemon=True).start()


def _poll(path: Path, home: Path, token_url: str, client: str, code: str, interval: float, expires: float,
          stop: threading.Event, sleep: Callable[[float], Any] = None) -> None:
    """Asks for the token until the owner approves, declines or the code runs out."""
    wait = sleep or stop.wait
    error = "expired"
    while time.time() < expires and not stop.is_set():
        wait(interval)
        if stop.is_set():
            return
        try:
            answer = _form(token_url, {"client_id": client, "device_code": code, "grant_type": DEVICE_GRANT})
        except Refused:
            continue
        said = _json(answer)
        if answer.status == 200:
            try:
                _keep_tokens(home, said)
            except Exception:
                logger.warning("gots: couldn't keep the phone's token", exc_info=True)
                error = "unwritable"
                break
            held = settings(path)
            if held.get("client_id") == client:
                held.pop("pairing", None)
                _save(path, {**held, "paired_at": time.time()})
            _forget_session(path)
            return
        reason = said.get("error")
        if reason == "authorization_pending":
            continue
        if reason == "slow_down":
            interval += 5
            continue
        error = "declined" if reason == "access_denied" else str(reason or "failed")[:40]
        break
    if stop.is_set():
        return
    held = settings(path)
    if held.get("client_id") == client and not held.get("paired_at"):
        _save(path, {"origin": held.get("origin"), "failed": error})


def unpair(path: Path, home: Path) -> Dict[str, Any]:
    """Forgets the phone on this host. The phone still lists this bot until the owner revokes it there."""
    from .host_env import set_env

    with _pairings_lock:
        stop = _pairings.pop(str(path), None)
    if stop:
        stop.set()
    for key in (TOKEN_ENV, REFRESH_ENV):
        set_env(home, key, "")
    _save(path, None)
    _forget_session(path)
    from . import phone_focus

    phone_focus.forget(path)
    give_back(path)
    return state_of(path)


def state_of(path: Path) -> Dict[str, Any]:
    """The setting as a screen draws it, without asking the phone anything."""
    held = settings(path)
    pairing = held.get("pairing") if isinstance(held.get("pairing"), dict) else None
    if pairing and float(pairing.get("expires_at") or 0) < time.time():
        pairing = None
    status = READY if paired(path) else PAIRING if pairing else NOT_PAIRED
    return {
        "object": OBJECT,
        "status": status,
        "pairing": pairing,
        "failed": held.get("failed") if status == NOT_PAIRED else None,
    }


# ── MCP ──────────────────────────────────────────────────────────────────────────────────────────

_sessions: Dict[str, Optional[str]] = {}
_sessions_lock = threading.Lock()
_ids = iter(range(1, 1 << 62))


def _forget_session(path: Path) -> None:
    with _sessions_lock:
        _sessions.pop(str(path), None)


def _refresh(path: Path, home: Path) -> bool:
    held = settings(path)
    refresh = _secret(home, REFRESH_ENV)
    if not refresh or not held.get("client_id"):
        return False
    try:
        found = _discover(held["origin"])
        answer = _form(found["token_endpoint"], {
            "grant_type": "refresh_token", "refresh_token": refresh, "client_id": held["client_id"],
        })
    except Refused:
        return False
    if answer.status != 200:
        return False
    _keep_tokens(home, _json(answer))
    return True


def _rpc(path: Path, home: Path, method: str, params: Optional[Dict[str, Any]], timeout: float,
         notify: bool = False) -> Dict[str, Any]:
    held = settings(path)
    if not paired(path):
        raise Refused("This bot has no phone. Pair one on the bot's Phone tab.", NOT_PAIRED)
    token = _secret(home, TOKEN_ENV)
    if not token:
        raise Refused("This bot's phone sign-in is gone. Pair the phone again.", SIGNED_OUT)
    message: Dict[str, Any] = {"jsonrpc": "2.0", "method": method}
    if params is not None:
        message["params"] = params
    if not notify:
        message["id"] = next(_ids)
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream",
        "MCP-Protocol-Version": PROTOCOL,
    }
    with _sessions_lock:
        session = _sessions.get(str(path))
    if session:
        headers["Mcp-Session-Id"] = session
    answer = _send(f"{held['origin']}/mcp", json.dumps(message).encode(), headers, timeout)
    if answer.status == 401:
        if _refresh(path, home):
            return _rpc(path, home, method, params, timeout, notify)
        raise Refused("The phone no longer lets this bot in. Pair it again.", SIGNED_OUT)
    if answer.status == 404 and session:
        _forget_session(path)
        raise Refused("The phone forgot this session.", "session_gone")
    if notify:
        return {}
    if answer.status != 200:
        raise Refused(f"The phone refused the call ({answer.status}).", "phone_failed")
    if "mcp-session-id" in answer.headers:
        with _sessions_lock:
            _sessions[str(path)] = answer.headers["mcp-session-id"]
    said = _event_json(answer)
    if isinstance(said.get("error"), dict):
        raise Refused(str(said["error"].get("message") or "The phone refused the call."), "phone_failed")
    result = said.get("result")
    return result if isinstance(result, dict) else {}


def _event_json(answer: _Answer) -> Dict[str, Any]:
    """A JSON-RPC answer, whether it came as JSON or as one server-sent event."""
    if answer.headers.get("content-type", "").startswith("text/event-stream"):
        for line in answer.body.decode("utf-8", "replace").splitlines():
            if line.startswith("data:"):
                try:
                    found = json.loads(line[5:].strip())
                except ValueError:
                    continue
                if isinstance(found, dict) and ("result" in found or "error" in found):
                    return found
        return {}
    return _json(answer)


def _ensure_session(path: Path, home: Path) -> None:
    with _sessions_lock:
        if str(path) in _sessions:
            return
    _rpc(path, home, "initialize", {
        "protocolVersion": PROTOCOL,
        "capabilities": {},
        "clientInfo": {"name": "Gots", "version": "1"},
    }, READ_TIMEOUT_S)
    with _sessions_lock:
        _sessions.setdefault(str(path), None)
    _rpc(path, home, "notifications/initialized", None, READ_TIMEOUT_S, notify=True)


class Result(NamedTuple):
    """One tool's answer: its JSON verdict, the rest of its text (a screen's lines), and an image."""

    data: Dict[str, Any]
    text: str
    image: Optional[str]
    failed: bool


def call(path: Path, home: Path, name: str, arguments: Dict[str, Any], timeout: float = CALL_TIMEOUT_S) -> Result:
    """One DroidPod tool. A tool's own failure (``error_code``) comes back as a Result with ``failed``;
    what is wrong with reaching the phone is raised."""
    for attempt in (0, 1):
        _ensure_session(path, home)
        try:
            result = _rpc(path, home, "tools/call", {"name": name, "arguments": arguments}, timeout)
            break
        except Refused as refused:
            if refused.code != "session_gone" or attempt:
                raise
    return parse(result)


def parse(result: Dict[str, Any]) -> Result:
    """DroidPod's answer: an image part for a screenshot, then text whose first line is JSON."""
    image, texts = None, []
    for part in result.get("content") or []:
        if not isinstance(part, dict):
            continue
        if part.get("type") == "image" and isinstance(part.get("data"), str):
            image = part["data"]
        elif part.get("type") == "text":
            texts.append(str(part.get("text") or ""))
    text = "\n".join(texts)
    data: Dict[str, Any] = {}
    rest = text
    if text.startswith("{"):
        first, _, after = text.partition("\n")
        try:
            found = json.loads(first)
        except ValueError:
            found = None
        if isinstance(found, dict):
            data, rest = found, after
    failed = result.get("isError") is True or bool(data.get("error_code"))
    if data.get("error_code") == OWNER or data.get("owner_control") is True and failed:
        raise Refused("The owner is using the phone through DroidPod's Take Control.", OWNER)
    return Result(data, rest, image, failed)


def owner_link(path: Path, home: Path) -> str:
    """DroidPod's Take Control page for this bot, which the owner opens in a browser."""
    found = call(path, home, "phone_request_control", {})
    url = found.data.get("url")
    origin = settings(path).get("origin") or ""
    if found.failed or not isinstance(url, str) or not url.startswith(origin + "/"):
        raise Refused(str(found.data.get("hint") or "The phone wouldn't offer Take Control."), "no_take_control")
    return url


# ── who drives ───────────────────────────────────────────────────────────────────────────────────


def hold_of(path: Path) -> Dict[str, Any]:
    """Who drives, and what is kept about it. Raises where the store can't be read."""
    from .store import get_setting

    raw = get_setting(path, HOLD_SETTING)
    return raw if isinstance(raw, dict) else {}


def held(path: Path) -> bool:
    """Whether the user holds the phone. One that can't be read is held: they may be signing in."""
    try:
        return hold_of(path).get("control") == HUMAN
    except Exception:
        logger.warning("gots: couldn't read who holds the phone", exc_info=True)
        return True


def _change(path: Path, mutate: Callable[[Dict[str, Any]], Any]) -> Any:
    from .store import update_setting

    def write(raw: Any) -> Any:
        note = dict(raw) if isinstance(raw, dict) else {}
        if time.time() - float(note.get("at") or 0) > KEEP_S and note.get("control") != HUMAN:
            note = {}
        result = mutate(note)
        keep = note.get("control") == HUMAN or note.get("wait") or note.get("stopped")
        return ({**note, "at": time.time()} if keep else None), result

    return update_setting(path, HOLD_SETTING, write)


def take(path: Path) -> None:
    def mutate(note: Dict[str, Any]) -> None:
        note["control"] = HUMAN

    _change(path, mutate)


def give_back(path: Path) -> List[str]:
    """Ends the hold and answers every chat that waited for the phone, which the caller sends on."""

    def mutate(note: Dict[str, Any]) -> List[str]:
        asked, stopped = note.get("wait"), note.get("stopped")
        note.clear()
        chats = [asked.get("session")] if isinstance(asked, dict) else []
        return [*chats, *(stopped if isinstance(stopped, list) else [])]

    return list(dict.fromkeys(str(one) for one in _change(path, mutate) if one))


def wait(path: Path, session: str, message: str) -> None:
    """The bot is stuck and asked for the user. The newest ask is shown; the one it replaces is still
    sent on when the phone comes back."""

    def mutate(note: Dict[str, Any]) -> None:
        before = note.get("wait")
        if isinstance(before, dict) and before.get("session") not in (None, session):
            _stop(note, str(before["session"]))
        note["wait"] = {"session": session, "message": message, "asked_at": time.time()}

    _change(path, mutate)


def _stop(note: Dict[str, Any], session: str) -> None:
    stopped = note.get("stopped") if isinstance(note.get("stopped"), list) else []
    note["stopped"] = [*(one for one in stopped if one != session), session][-8:]


def stopped(path: Path, session: str) -> None:
    """A chat was refused the phone while the user held it, so it hears when they give it back."""

    def mutate(note: Dict[str, Any]) -> None:
        if note.get("control") == HUMAN:
            _stop(note, session)

    _change(path, mutate)


def moved_on(path: Path, session: str) -> None:
    """The bot used the phone again, so what it asked for is settled."""
    try:
        asked = hold_of(path).get("wait")
    except Exception:
        return
    if not isinstance(asked, dict) or asked.get("session") != session:
        return

    def mutate(note: Dict[str, Any]) -> None:
        if isinstance(note.get("wait"), dict) and note["wait"].get("session") == session:
            note.pop("wait", None)

    _change(path, mutate)


def shown(path: Path) -> Dict[str, Any]:
    """Who drives and what the bot asked for, as the app reads it."""
    try:
        note = hold_of(path)
    except Exception:
        note = {"control": HUMAN}
    asked = note.get("wait") if isinstance(note.get("wait"), dict) else None
    return {
        "control": HUMAN if note.get("control") == HUMAN else BOT,
        "waiting": {
            "message": str(asked.get("message") or ""),
            "session": str(asked.get("session") or ""),
            "asked_at": asked.get("asked_at"),
        } if asked else None,
    }
