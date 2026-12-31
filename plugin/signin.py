"""Links a host with its Hermes sign-in (ADR 0363, ADR 0364).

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

from . import credentials, link, store
from .host_env import profile_name

logger = logging.getLogger(__name__)

CODE_SECONDS = 120
RETURN_PATH = "/link/return"
MAX_BODY_BYTES = 1024
ATTEMPTS = 10
ATTEMPTS_SECONDS = 60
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


class Refused(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code


LINK_FIRST = "Run `hermes gots link` on this host, then try again."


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


def _remove_ended_codes(folder: Path) -> None:
    for path in folder.iterdir():
        try:
            try:
                ends = json.loads(path.read_text(encoding="ascii"))["ends"]
            except ValueError:
                # Empty or cut off in the writing, so only the file says how old it is.
                ends = path.stat().st_mtime + CODE_SECONDS
            if ends < time.time():
                path.unlink()
        except OSError:
            continue


def save_code(home: Path, challenge: str) -> str:
    """A new one-use code, kept beside the challenge only its secret answers."""
    code = secrets.token_urlsafe(32)
    path = _code_path(home, code)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    _remove_ended_codes(path.parent)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="ascii") as handle:
        json.dump({"challenge": challenge, "ends": time.time() + CODE_SECONDS}, handle)
    return code


def take_code(home: Path, code: str, secret: str) -> bool:
    """Spends the code; whether ``secret`` is the one it was saved for."""
    path = _code_path(home, code)
    try:
        held = path.read_text(encoding="ascii")
        # Removed before the compare, and by one taker only: a wrong guess spends the code too.
        path.unlink()
        record = json.loads(held)
    except FileNotFoundError:
        return False
    except OSError as error:
        # No traceback: the path it would carry is the code's hash.
        logger.warning("gots: couldn't spend a sign-in code: %s", error.strerror)
        return False
    except ValueError:
        return False
    return record["ends"] >= time.time() and hmac.compare_digest(record["challenge"], _digest(secret))


def _return_addresses() -> set:
    """Where a code may go: the native apps' link, and the return screen of each web origin the
    API server's CORS list names. The list's ``*`` vouches for the Gots web app alone, and the
    native apps' own page origins are refused, since any program on a computer can listen there."""
    listed = {
        origin.strip()
        for origin in credentials.env_lookup()("API_SERVER_CORS_ORIGINS").split(",")
    }
    if "*" in listed:
        listed.add(link.WEB_APP_ORIGIN)
    return {link.DEEP_LINK} | {
        origin + RETURN_PATH
        for origin in listed
        if _WEB_ORIGIN.fullmatch(origin) and origin not in link.SHELL_ORIGINS
    }


def check(home: Path, return_to: object, state: object, challenge: object) -> str:
    """Refuses a grant this host must not make; answers the address the code is for."""
    if not isinstance(return_to, str) or return_to not in _return_addresses():
        raise Refused(400, "return_not_allowed", "Gots can't return to this address.")
    _shaped(state, _STATE, "state")
    _shaped(challenge, _TOKEN, "challenge")
    url = str(link.load_state(home).get("url") or "")
    if not url:
        raise Refused(409, "no_address", LINK_FIRST)
    return url


def grant(home: Path, return_to: object, state: object, challenge: object) -> str:
    """Saves a one-use code; answers the return address that carries it to the app."""
    url = check(home, return_to, state, challenge)
    values = urllib.parse.urlencode(
        {"code": save_code(home, challenge), "state": state, "url": url}
    )
    # A web server never sees a fragment, so the code stays out of the app site's logs.
    separator = "?" if return_to == link.DEEP_LINK else "#"
    return f"{return_to}{separator}{values}"


def require_admitted(state: object, isolation: str) -> None:
    """The Webapp's session, or the mark a separate plugin host gets in its place.

    Hermes also forwards a named profile's Webapp to the default profile's plugin host, taking the
    selected profile off the request, so the mark counts only where ``plugins.isolation`` is host.
    """
    forwarded = isolation == "host" and getattr(state, "hosted_http_authenticated", None) is True
    if getattr(state, "session", None) is None and not forwarded:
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
        chunk = await request.content.read(MAX_BODY_BYTES + 1 - len(raw))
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


class Attempts:
    """A sliding window of attempts from each address, for the route that takes no key."""

    def __init__(self) -> None:
        self._seen: dict = {}

    def count(self, address: str) -> None:
        since = time.monotonic() - ATTEMPTS_SECONDS
        self._seen = {
            who: recent
            for who, times in self._seen.items()
            if (recent := [at for at in times if at > since])
        }
        recent = self._seen.setdefault(address, [])
        if len(recent) >= ATTEMPTS:
            raise Refused(429, "too_many_attempts", "Too many attempts. Try again shortly.")
        recent.append(time.monotonic())


def trade(home: Path, raw: bytes) -> str:
    """The host's key, for a code and the secret it was saved for."""
    body = read_body(raw)
    code = _shaped(body.get("code"), _TOKEN, "code")
    secret = _shaped(body.get("secret"), _TOKEN, "secret")
    if not take_code(home, code, secret):
        raise Refused(403, "code_refused", "Start the sign-in again on this device.")
    key = credentials.env_lookup()("API_SERVER_KEY")
    if not key:
        raise Refused(503, "no_key", LINK_FIRST)
    return key


def providers_reason(origin: str) -> Optional[str]:
    """Why the Webapp at ``origin`` offers no sign-in, or None where it does."""
    # This host's own address, so no proxy from the environment stands between.
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(f"{origin}/api/auth/providers", timeout=PROVIDERS_TIMEOUT_SECONDS) as answer:
            offered = json.loads(answer.read(MAX_PROVIDERS_BYTES)).get("providers")
    except urllib.error.HTTPError as error:
        error.close()
        # Hermes answers 503 where no provider is registered.
        return "no_sign_in" if error.code == 503 else "webapp_unreachable"
    except (OSError, ValueError, AttributeError, http.client.HTTPException):
        return "webapp_unreachable"
    return None if offered else "no_sign_in"


def private(settings) -> bool:
    """Whether only the host itself reaches the Webapp these settings describe."""
    return settings.host in ("127.0.0.1", "::1", "localhost") and not settings.public_url


def webapp_off(settings) -> bool:
    """Whether nobody else can sign in on the Webapp these settings describe."""
    return not settings.enabled or private(settings)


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
