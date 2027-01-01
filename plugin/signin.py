"""Links a host with its Hermes sign-in (ADR 0364, ADR 0365).

Hermes admits the person on its Webapp, the plugin's page there gets a one-use code, and the app
trades that code and its secret for the host's key on the API server. The two servers may be
separate processes, so a code is a file.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import http.client
import ipaddress
import json
import logging
import os
import re
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Optional

from . import link, store
from .host_env import DEFAULT_PORT, profile_name

logger = logging.getLogger(__name__)

CODE_SECONDS = 120
RETURN_PATH = "/link/return"
MAX_BODY_BYTES = 1024
ATTEMPTS = 10
ATTEMPTS_SECONDS = 60
MAX_ADDRESSES = 1024
# 256 bits as unpadded base64url: the code, the secret and the secret's SHA-256.
_TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")
_STATE = re.compile(r"[A-Za-z0-9_-]{16,128}")
_WEB_ORIGIN = re.compile(r"https?://[A-Za-z0-9._:\[\]-]+")
# The address route takes no key, so callers share one look at the Webapp for this long.
WEBAPP_SECONDS = 5
PROVIDERS_TIMEOUT_SECONDS = 3
MAX_PROVIDERS_BYTES = 64 * 1024
_HOST_HEADER = re.compile(r"(\[[0-9A-Fa-f:.]+\]|[^:\[\]]+)(?::[0-9]{1,5})?")
_HOST_NAME = re.compile(r"[A-Za-z0-9_-]{1,63}(?:\.[A-Za-z0-9_-]{1,63})*\.?")
MAX_ADDRESS_LENGTH = 255
# A host's address as the app sends it: no user, query or fragment, and no path a server rewrites.
_ADDRESS = re.compile(
    rf"https?://(?P<name>\[[0-9A-Fa-f:.]+\]|{_HOST_NAME.pattern})(?::(?P<port>[0-9]{{1,5}}))?"
    r"(?:/(?!\.\.?(?:/|$))[A-Za-z0-9._~-]+)*"
)


class Refused(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code


LINK_FIRST = "Run `hermes gots link` on this host, then try again."
NOT_HERE = "Gots can't link from this Hermes page. Use the QR code or API key."


def not_default_profile() -> Refused:
    return Refused(403, "forbidden", "Only the default profile links to Gots.")


def _shaped(value: object, shape: "re.Pattern[str]", name: str) -> str:
    if not isinstance(value, str) or not shape.fullmatch(value):
        raise Refused(400, "bad_request", f"Invalid {name}.")
    return value


def _digest(value: str) -> str:
    return base64.urlsafe_b64encode(hashlib.sha256(value.encode("ascii")).digest()).decode().rstrip("=")


def _code_path(home: Path, code: str) -> Path:
    return store.data_dir(home) / "signin" / _digest(code)


def _record(held: str) -> Optional[dict]:
    """The record ``held`` spells, or None where it is JSON that is no whole record.

    Raises ValueError where it is no JSON, as a record still being written is.
    """
    record = json.loads(held)
    whole = (
        isinstance(record, dict)
        and isinstance(record.get("ends"), (int, float))
        and isinstance(record.get("challenge"), str)
        and _TOKEN.fullmatch(record["challenge"])
    )
    return record if whole else None


def _remove_ended_codes(folder: Path) -> None:
    for path in folder.iterdir():
        try:
            try:
                record = _record(path.read_text(encoding="ascii"))
                ends = record["ends"] if record else 0
            except ValueError:
                # Empty or cut off in the writing, so only the file says how old it is.
                ends = path.stat().st_mtime + CODE_SECONDS
            if ends < time.time():
                path.unlink()
        except OSError:
            continue


def save_code(home: Path, challenge: str, adopt: str = "") -> str:
    """A new one-use code, kept beside the challenge only its secret answers, and beside the
    address to save once it is traded."""
    code = secrets.token_urlsafe(32)
    path = _code_path(home, code)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    _remove_ended_codes(path.parent)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="ascii") as handle:
        record = {"challenge": challenge, "ends": time.time() + CODE_SECONDS}
        json.dump({**record, "adopt": adopt} if adopt else record, handle)
    return code


def take_code(home: Path, code: str, secret: str) -> Optional[dict]:
    """Spends the code; its record where ``secret`` is the one it was saved for."""
    path = _code_path(home, code)
    try:
        held = path.read_text(encoding="ascii")
        # Removed before the compare, and by one taker only: a wrong guess spends the code too.
        path.unlink()
        record = _record(held)
    except FileNotFoundError:
        return None
    except OSError as error:
        # No traceback: the path it would carry is the code's hash.
        logger.warning("gots: couldn't spend a sign-in code: %s", error.strerror)
        return None
    except ValueError:
        return None
    taken = (
        record is not None
        and record["ends"] >= time.time()
        and hmac.compare_digest(record["challenge"], _digest(secret))
    )
    return record if taken else None


def _listed_origins() -> set:
    """The web origins the running API server allows, as Hermes resolves them for it."""
    from gateway.config import Platform, load_gateway_config

    settings = load_gateway_config().platforms.get(Platform.API_SERVER)
    extra = (settings.extra if settings else None) or {}
    listed = extra.get("cors_origins", os.getenv("API_SERVER_CORS_ORIGINS", ""))
    if not isinstance(listed, (list, tuple, set)):
        listed = str(listed or "").split(",")
    return {str(origin).strip() for origin in listed}


def allow_app_origins(adapter) -> None:
    """Has the running API server allow the Gots origins too, on a host never linked by hand.

    It reads the list on every request, so nothing restarts and no configuration is written.
    """
    listed = getattr(adapter, "_cors_origins", None)
    if not isinstance(listed, tuple):
        logger.warning(
            "gots: this Hermes keeps its allowed origins elsewhere, so the app may be refused."
            " Run `hermes gots link`."
        )
    elif "*" not in listed:
        adapter._cors_origins = listed + tuple(
            origin for origin in link.APP_ORIGINS if origin not in listed
        )


def _return_addresses() -> set:
    """Where a code may go: the native apps' link, and the return screen of the Gots web app and
    of each web origin the API server's CORS list names. The native apps' own page origins are
    refused, since any program on a computer can listen there."""
    listed = _listed_origins() | {link.WEB_APP_ORIGIN}
    return {link.DEEP_LINK} | {
        origin + RETURN_PATH
        for origin in listed
        if _WEB_ORIGIN.fullmatch(origin) and origin not in link.SHELL_ORIGINS
    }


def _host_name_of(name: str) -> str:
    """A host name as two spellings of it compare: IP addresses by their value."""
    name = name.strip("[]").rstrip(".").lower()
    try:
        return ipaddress.ip_address(name).compressed
    except ValueError:
        return name


def _typed_address(value: object) -> "re.Match[str]":
    matched = (
        _ADDRESS.fullmatch(value)
        if isinstance(value, str) and len(value) <= MAX_ADDRESS_LENGTH
        else None
    )
    if matched and (matched["port"] is None or 0 < int(matched["port"]) <= 65535):
        name = matched["name"]
        try:
            if name.startswith("["):
                ipaddress.IPv6Address(name[1:-1])
            return matched
        except ValueError:
            pass
    raise Refused(400, "bad_request", "Invalid host.")


def _served_by_this_device(origin: str) -> bool:
    name = (urllib.parse.urlsplit(origin).hostname or "").rstrip(".")
    if name == "localhost" or name.endswith(".localhost"):
        return True
    try:
        return ipaddress.ip_address(name).is_loopback
    except ValueError:
        return False


def _api_server_port() -> int:
    from gateway.config import Platform, load_gateway_config

    settings = load_gateway_config().platforms.get(Platform.API_SERVER)
    port = ((settings.extra if settings else None) or {}).get("port")
    try:
        return int(os.getenv("API_SERVER_PORT", "") if port is None else port)
    except ValueError:
        return DEFAULT_PORT


def knows_address(home: Path, host: Optional[str]) -> bool:
    """Whether the typed address is one this host can tell is its own: the saved one, its API
    server's port, or its scheme's own port, where a proxy listens. Any other may be a mapped port
    or another server on the machine, so the page shows the address and waits for the press."""
    if host is None or host == link.load_state(home).get("url"):
        return True
    typed = _typed_address(host)
    usual = 443 if host.lower().startswith("https:") else 80
    return int(typed["port"] or usual) in (usual, _api_server_port())


def skipped_press(return_to: str, typed: bool) -> str:
    """When the page may give a code with no press on it: "always", "after_login" or "never".

    A web origin alone receives its code, and ignores a return it did not start. Any program on
    a device can claim ``gots://`` or listen on its loopback, and would collect a code unseen, so
    the apps' link skips the press only just after the person typed their login: the page knows
    whether they came from the login page, and ``typed`` says their session is a password's,
    where an identity provider can sign a person in with nothing typed.
    """
    if return_to != link.DEEP_LINK:
        return "never" if _served_by_this_device(return_to) else "always"
    return "after_login" if typed else "never"


def check(
    home: Path, return_to: object, state: object, challenge: object,
    host: object = None, webapp: str = "",
) -> "tuple[str, str]":
    """Refuses a grant this host must not make. Answers the address the code is for, and the one
    to save once it is traded, or "".

    ``host`` is the address the person typed, and ``webapp`` the host name of the Webapp their
    browser is on. The typed address stands only where that name vouches for it, since a false
    host could send a person to a true one's sign-in to take its key.
    """
    if not isinstance(return_to, str) or return_to not in _return_addresses():
        raise Refused(400, "return_not_allowed", "Gots can't return to this address.")
    _shaped(state, _STATE, "state")
    _shaped(challenge, _TOKEN, "challenge")
    typed = None if host is None else _typed_address(host)
    saved = str(link.load_state(home).get("url") or "")
    if typed and webapp and _host_name_of(typed["name"]) == _host_name_of(webapp):
        return typed[0], "" if saved else typed[0]
    if not saved:
        raise Refused(409, "no_address", LINK_FIRST)
    return saved, ""


def grant(
    home: Path, return_to: object, state: object, challenge: object,
    host: object = None, webapp: str = "",
) -> str:
    """Saves a one-use code; answers the return address that carries it to the app."""
    url, adopt = check(home, return_to, state, challenge, host, webapp)
    values = urllib.parse.urlencode(
        {"code": save_code(home, challenge, adopt), "state": state, "url": url}
    )
    # A web server never sees a fragment, so the code stays out of the app site's logs.
    separator = "?" if return_to == link.DEEP_LINK else "#"
    return f"{return_to}{separator}{values}"


def require_admitted(state: object) -> None:
    """The Webapp's session, on a request Hermes did not forward to a plugin host.

    Hermes marks each one it does. A named profile's Webapp arrives that way with the profile it
    selected taken off, and a host whose plugins all run there has no route to trade a code.
    """
    if hasattr(state, "hosted_http_authenticated"):
        raise Refused(403, "forbidden", NOT_HERE)
    if getattr(state, "session", None) is None:
        raise Refused(401, "unauthorized", "Sign in to Hermes first.")


def require_default_profile(*homes: Optional[Path]) -> None:
    """The key a code is traded for is the default profile's, so no other profile takes part."""
    if any(home is not None and profile_name(Path(home)) != "default" for home in homes):
        raise not_default_profile()


def _bad_request() -> Refused:
    return Refused(400, "bad_request", "Invalid request.")


async def receive_body(request) -> bytes:
    """The body of a request nobody was asked a key for, never held much past the cap."""
    if (request.content_length or 0) > MAX_BODY_BYTES:
        raise _bad_request()
    raw = bytearray()
    while len(raw) <= MAX_BODY_BYTES:
        try:
            chunk = await request.content.read(MAX_BODY_BYTES + 1 - len(raw))
        except Exception:
            # aiohttp raises its own kinds for a body that does not decode or stops short. Unless
            # the stream is ended it reads it again after the answer, and logs that as unhandled.
            request.content.feed_eof()
            raise _bad_request() from None
        if not chunk:
            break
        raw += chunk
    return bytes(raw)


def read_body(raw: bytes) -> dict:
    try:
        body = json.loads(raw) if len(raw) <= MAX_BODY_BYTES else None
    except (ValueError, RecursionError):
        body = None
    if not isinstance(body, dict):
        raise _bad_request()
    return body


class Refusals:
    """A sliding window of refused trades from each address, for the route that takes no key.

    Only a trade that is refused anyway is counted: a proxy gives every caller one address, so a
    limit on all attempts would let one caller's junk lock out everyone's sign-in.
    """

    def __init__(self) -> None:
        self._seen: dict = {}
        self._sweep_at = 0.0

    def count(self, address: str) -> None:
        now = time.monotonic()
        since = now - ATTEMPTS_SECONDS
        if now >= self._sweep_at:
            self._seen = {who: times for who, times in self._seen.items() if times[-1] > since}
            self._sweep_at = now + ATTEMPTS_SECONDS
        recent = [at for at in self._seen.get(address, ()) if at > since]
        if len(recent) >= ATTEMPTS:
            self._seen[address] = recent
            raise Refused(429, "too_many_attempts", "Too many attempts. Try again shortly.")
        if address not in self._seen and len(self._seen) >= MAX_ADDRESSES:
            del self._seen[next(iter(self._seen))]
        self._seen[address] = [*recent, now]


def trade(home: Path, raw: bytes, key: str) -> "tuple[str, str]":
    """``key``, the running API server's own, for a code and the secret it was saved for, with
    the address to save for this host, or ""."""
    body = read_body(raw)
    code = _shaped(body.get("code"), _TOKEN, "code")
    secret = _shaped(body.get("secret"), _TOKEN, "secret")
    record = take_code(home, code, secret)
    if record is None:
        raise Refused(403, "code_refused", "Start the sign-in again on this device.")
    if not key:
        raise Refused(503, "no_key", LINK_FIRST)
    return key, str(record.get("adopt") or "")


def providers_reason(origin: str) -> Optional[str]:
    """Why the Webapp at ``origin`` offers no sign-in, or None where it does."""
    # This host's own address, so no proxy from the environment stands between.
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(f"{origin}/api/auth/providers", timeout=PROVIDERS_TIMEOUT_SECONDS) as answer:
            offered = json.loads(answer.read(MAX_PROVIDERS_BYTES)).get("providers")
    except urllib.error.HTTPError as error:
        error.close()
        return "webapp_unreachable"
    except (OSError, ValueError, AttributeError, http.client.HTTPException):
        return "webapp_unreachable"
    return None if offered else "no_sign_in"


def private(settings) -> bool:
    """Whether only the host itself reaches the Webapp these settings describe."""
    return settings.host in ("127.0.0.1", "::1", "localhost") and not settings.public_url


def webapp_off(settings) -> bool:
    """Whether nobody else can sign in on the Webapp these settings describe."""
    return not settings.enabled or private(settings)


def _no_sign_in(home: Path) -> bool:
    """Whether this host has no sign-in at all, asked where its Webapp does not answer.

    Hermes serves no Webapp that needs a sign-in and has none. A password or Nous client set since
    the gateway started is not registered yet, and there a restart does help.
    """
    try:
        from hermes_cli.config import load_config_readonly
        from hermes_cli.dashboard_auth.registry import list_session_providers
        from hermes_cli.webapp_access import sign_in_client

        if list_session_providers() or sign_in_client(home) is not None:
            return False
        basic = (load_config_readonly().get("dashboard") or {}).get("basic_auth") or {}
        return not (basic.get("username") and (basic.get("password_hash") or basic.get("password")))
    except Exception:
        logger.warning("gots: couldn't read this host's Hermes sign-ins", exc_info=True)
        return False


def _find_webapp(home: Path) -> dict:
    """The Webapp's address, its port where only the caller knows the host name, or why neither."""
    try:
        # Missing before Hermes 1.0, which has no Webapp.
        from gateway.webapp_listener import bind_origin, dial_origin, webapp_settings
    except ImportError:
        return {"reason": "hermes_too_old"}
    try:
        settings = webapp_settings(home)
        if webapp_off(settings):
            return {"reason": "webapp_off"}
        reason = providers_reason(dial_origin(settings.host, settings.port))
        if reason == "webapp_unreachable" and _no_sign_in(home):
            reason = "no_sign_in"
        if reason:
            return {"reason": reason}
        url = settings.public_url or bind_origin(settings.host, settings.port)
        return {"url": url} if url else {"port": settings.port}
    except Exception:
        logger.warning("gots: couldn't read the Webapp's address", exc_info=True)
        return {"reason": "webapp_off"}


def _called_name(host_header: str) -> str:
    """The host name the app called, fit to put in an address."""
    matched = _HOST_HEADER.fullmatch(host_header)
    name = matched.group(1) if matched and len(host_header) <= 260 else ""
    if name.startswith("["):
        try:
            ipaddress.IPv6Address(name[1:-1])
            return name
        except ValueError:
            pass
    if not _HOST_NAME.fullmatch(name):
        raise Refused(400, "bad_request", "Invalid host.")
    return name


class Webapp:
    """Where to sign in, looked up once for every caller of the next few seconds."""

    def __init__(self) -> None:
        self._found: dict = {}
        self._until = 0.0
        self._lock = asyncio.Lock()

    async def address(self, home: Path, host_header: str) -> dict:
        """``{"url"}``, or ``{"reason"}`` where this host offers no sign-in."""
        async with self._lock:
            if time.monotonic() >= self._until:
                self._found = await asyncio.to_thread(_find_webapp, home)
                self._until = time.monotonic() + WEBAPP_SECONDS
            found = self._found
        if "port" not in found:
            return found
        return {"url": f"http://{_called_name(host_header)}:{found['port']}"}
