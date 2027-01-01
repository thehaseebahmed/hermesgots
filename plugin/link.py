"""Links a Hermes host to Gots.

``hermes gots link`` configures the default profile's ``.env`` and prints a ``gots://link`` deep
link and QR code for the app. The host keeps no account token: the app holds the sync server's key,
and the plugin lists every profile the host serves so the app can link each one as a bot. The old
``hermes gots link <code> --site <url>`` registry path is retired and refused.

State lives in ``$HERMES_HOME/plugin-data/gots/link.json`` (0600), per profile. It holds the
address the app dialled and the origins it allows, never an account credential.
"""

from __future__ import annotations

import json
import logging
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional

from . import migrate, store
from .host_env import (
    address_for,
    apply_env,
    default_url,
    enable_platform,
    env_changes,
    env_value,
    host_base,
    profile_name,
    read_env,
    root_home,
    set_env,
)

logger = logging.getLogger(__name__)

DEFAULT_PROFILE_ONLY = (
    "Only the default profile links to Gots. Run `hermes gots link` from the default profile."
)
# The pages of the apps, which no browser can open: what they send says so. WebKitGTK and WKWebView
# serve a Tauri page at `tauri://localhost` (the Android app answers `https://localhost`), and
# WebView2 on Windows serves the same page at `http://tauri.localhost`, since Tauri's
# `useHttpsScheme` defaults to false (ADR 0347). A host that allows one of these windows must allow
# all of them.
SHELL_ORIGINS = ("https://localhost", "tauri://localhost", "http://tauri.localhost")
WEB_APP_ORIGIN = "https://app.hermesgots.dev"
APP_ORIGINS = (WEB_APP_ORIGIN, *SHELL_ORIGINS)
DEEP_LINK = "gots://link"
TIMEOUT_SECONDS = 15
RESTART_HINT = "Restart the gateway to apply the changes: hermes gateway restart"


class LinkError(Exception):
    def __init__(self, message: str, status: int | None = None):
        super().__init__(message)
        self.status = status


# The registry relay that Android push still posts through.
def call(
    site: str,
    method: str,
    route: str,
    *,
    token: str | None = None,
    body: Any = None,
    bot_id: str | None = None,
    function: str = "registry",
) -> Any:
    query = f"route={route}" + (f"&id={bot_id}" if bot_id else "")
    request = urllib.request.Request(
        f"{site.rstrip('/')}/.netlify/functions/{function}?{query}",
        method=method,
        data=None if body is None else json.dumps(body).encode(),
        headers={
            "Content-Type": "application/json",
            "User-Agent": "gots-plugin",
            **({"Authorization": f"Bearer {token}"} if token else {}),
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            raw = response.read()
    except urllib.error.HTTPError as error:
        try:
            message = json.loads(error.read() or b"{}").get("error")
        except ValueError:
            message = None
        raise LinkError(message or f"Gots answered {error.code}", error.code) from None
    except (urllib.error.URLError, OSError) as error:
        raise LinkError(f"Couldn't reach Gots at {site}: {error}") from None
    return json.loads(raw) if raw else None


def state_path(home: Path) -> Path:
    return store.data_dir(home) / "link.json"


def load_state(home: Path) -> Dict[str, Any]:
    try:
        value = json.loads(state_path(home).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return value if isinstance(value, dict) else {}


def save_state(home: Path, state: Dict[str, Any]) -> None:
    path = state_path(home)
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".tmp")
    # A legacy host token may sit in it: owner-only from the first byte.
    fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as handle:
        json.dump(state, handle, indent=2)
    os.replace(temp, path)


def authorization(home: Path) -> Optional[str]:
    """The key this home's own runs are posted with, or None to let ``outbox`` resolve its own.

    Read from the home's own ``.env``, the same read ``record`` publishes a bot's key from, rather
    than through Hermes's credential helper: the plugin posts runs from the gateway's loop — a wake,
    say — where no request's profile scope is set, so the helper would answer the launch
    profile's key for every home a multiplexed process serves.
    """
    key = env_value(home, "API_SERVER_KEY")
    return f"Bearer {key}" if key else None
def display_name_of(home: Path) -> str:
    """Presentation name from Hermes's profile metadata, or empty when unset or unreadable."""
    try:
        from hermes_cli.profiles import read_profile_meta  # type: ignore[import-not-found]
    except ImportError:
        return ""
    try:
        meta = read_profile_meta(home)
        if isinstance(meta, dict):
            return str(meta.get("display_name") or "").strip()
    except Exception:
        logger.debug("gots: couldn't read profile display_name for %s", home, exc_info=True)
    return ""


def host_name(home: Path) -> str:
    """The name a host or bot goes by: metadata display name, Hermes for default, else profile."""
    profile = profile_name(home)
    return display_name_of(home) or ("Hermes" if profile == "default" else profile)


def previous_names(home: Path) -> List[str]:
    """The names this profile held before its current one, as Hermes records them."""
    try:
        from hermes_cli.profiles import read_profile_meta  # type: ignore[import-not-found]
    except ImportError:
        return []
    try:
        meta = read_profile_meta(home)
        held = meta.get("previous_names") if isinstance(meta, dict) else None
        return [str(name).strip() for name in (held or []) if str(name).strip()]
    except Exception:
        logger.debug("gots: couldn't read previous names for %s", home, exc_info=True)
        return []
def served_homes(adapter: Any = None, *, multiplex: Optional[bool] = None) -> List[Path]:
    """The profile homes this host serves: the process's own, and the multiplexer's answer.

    A gateway passes its own adapter and no ``multiplex``, so its live config decides. A caller with
    no gateway to ask — the link, which runs in one profile's own process — says ``multiplex=True``
    for itself, rather than leaving the intent to a missing argument.
    """
    from hermes_constants import get_hermes_home

    homes = [Path(get_hermes_home())]
    config = getattr(getattr(adapter, "gateway_runner", None), "config", None)
    if multiplex is None:
        multiplex = bool(getattr(config, "multiplex_profiles", False))
    if multiplex:
        try:
            from hermes_cli.profiles import profiles_to_serve

            homes += [Path(home) for _, home in profiles_to_serve(multiplex=True)]
        except Exception:
            logger.debug("gots: couldn't list served profiles", exc_info=True)
    seen: set[Path] = set()
    return [home for home in homes if not (home.resolve() in seen or seen.add(home.resolve()))]


def profile_homes(home: Path) -> List[Path]:
    """Every profile home this host keeps on disk: this one, and the profiles beside it.

    Read where forgetting a link is harmless for a profile the gateway does not serve — a profile listing.
    What a host *serves* is Hermes's answer (``served_homes``), never this listing.
    """
    root = root_home(home)
    homes = [home]
    try:
        for path in sorted((root / "profiles").iterdir()):
            if path.is_dir() and (path / "config.yaml").exists():
                if path.resolve() != home.resolve():
                    homes.append(path)
    except OSError:
        pass
    return homes
def multiplexes(home: Path) -> bool:
    """Whether this host's gateway serves more than one profile, as its own config says.

    Absent means yes: a Hermes new enough to multiplex does so unless a profile is standalone. A
    config this cannot read answers yes too, so a host that keeps its config somewhere unusual still
    brings its profiles across rather than silently linking one.
    """
    try:
        from gateway.run import _load_gateway_config

        config = _load_gateway_config(config_path=root_home(home) / "config.yaml") or {}
        gateway = config.get("gateway") or {}
        return gateway.get("multiplex_profiles") is not False
    except Exception:
        logger.debug("gots: couldn't read whether %s multiplexes", home, exc_info=True)
        return True
def _ask(question: str, default: str, assume: bool) -> str:
    if assume:
        return default
    try:
        answer = input(f"{question} [{default}]: ").strip()
    except EOFError:
        return default
    return answer or default


def _confirm(question: str, default: bool = True) -> bool:
    try:
        answer = input(f"{question} [{'Y/n' if default else 'y/N'}]: ").strip().lower()
        return answer in ("y", "yes") if answer else default
    except EOFError:
        return False
def set_url(home: Path, state: Dict[str, Any], url: str) -> str:
    url = url.strip().rstrip("/")
    if not re.match(r"^https?://[^\s/]+", url):
        raise LinkError(f"{url} isn't an http(s) URL.")
    state["url"] = url
    save_state(home, state)
    return url


def adopt_url(home: Path, url: str) -> bool:
    """Saves ``url`` as this host's address where none is saved; whether it did."""
    state = load_state(home)
    if state.get("url"):
        return False
    set_url(home, state, url)
    return True


def base_address(value: Any, *, exact: bool = False) -> Optional[str]:
    """A configured address as the place it names: ``scheme://host`` and any path under it.

    Both a bot's Gots site and the ntfy server its pushes are published to are addresses something
    is reached at, so both are read here rather than by a copy each. Only an http or https address
    with a host is one: a bare word, another scheme, a value that isn't a string and a port that
    isn't a number are all no address at all, and answer None rather than raising, so each caller
    refuses in its own words.

    A query and a fragment are dropped, since neither names a place; a user in the address stays,
    since it rides the netloc the place is reached at. ``exact`` refuses all three instead, for a
    caller whose address is the whole of what it means: the site an app was opened at may arrive
    carrying a query, while a server published to may not. The path keeps no trailing slash either
    way.
    """
    if not isinstance(value, str):
        return None
    parts = urllib.parse.urlsplit(value.strip())
    try:
        parts.port
    except ValueError:
        return None
    if parts.scheme not in ("http", "https") or not parts.hostname:
        return None
    if exact and (parts.username or parts.password or parts.query or parts.fragment):
        return None
    return f"{parts.scheme}://{parts.netloc}{parts.path.rstrip('/')}"


def http_warning(url: str) -> Optional[str]:
    if url.startswith("http://") and not re.match(r"^http://(localhost|127\.|\[::1\])", url):
        return "A browser on https won't call an http:// URL. Use https (Tailscale, a tunnel or a proxy)."
    return None


def app_origins(extra: Optional[List[str]]) -> List[str]:
    """The app origins the host allows, defaults first and each once."""
    ordered: List[str] = []
    for origin in (*APP_ORIGINS, *(extra or [])):
        value = str(origin).strip()
        if value and value not in ordered:
            ordered.append(value)
    return ordered


def deep_link(url: str, key: str) -> str:
    return f"{DEEP_LINK}?{urllib.parse.urlencode({'url': url, 'key': key})}"


def print_link(url: str, key: str) -> None:
    """Prints the deep link and a terminal QR code, or the address and key without qrcode."""
    target = deep_link(url, key)
    print(f"Open this link in Gots on your phone:\n{target}")
    try:
        import qrcode
    except ImportError:
        print(f"Address: {url}")
        print(f"Key: {key}")
        return
    qr = qrcode.QRCode(border=1)
    qr.add_data(target)
    qr.make(fit=True)
    qr.print_ascii(invert=True)


def _cmd_link_host(home: Path, state: Dict[str, Any], args: Any) -> int:
    if profile_name(home) != "default":
        print(DEFAULT_PROFILE_ONLY)
        return 2
    assume = bool(args.yes)
    try:
        url = set_url(home, state, args.url or _ask(
            "The URL your phone reaches this Hermes host at", default_url(home, state), assume
        ))
        changes = env_changes(
            home, url, app_origins(getattr(args, "origin", None)), process_env=False
        )
        if changes:
            apply_env(home, changes)
        key = env_value(home, "API_SERVER_KEY")
        if not key:
            print("Couldn't read API_SERVER_KEY from this profile's .env.")
            return 1
        print_link(url, key)
        enable_platform(home)
        # The profiles this host serves are armed too: Hermes loads a plugin per profile, so a bot at
        # `/p/<profile>` would otherwise serve its routes and nothing else (ADR 0289). The restart this
        # prints below is what loads it there, which is why the hint stays where it is.
        from . import propagate

        summary = propagate.propagate(served_homes(None, multiplex=True), source=home)
        if summary["changed"]:
            rest = propagate.describe(summary)
            tail = f" ({rest})" if rest else ""
            print(f"Armed {', '.join(summary['changed'])} with Gots{tail}.")
        for name, reason in summary["failed"].items():
            print(f"Couldn't arm {name}: {reason}")
        from . import link_sign_in

        warning = http_warning(url)
        if warning:
            print(f"Note: {warning}")
        print(link_sign_in.offer(home, url, assume))
        return 0
    except LinkError as error:
        print(str(error))
        return 1


def cmd_link(args: Any) -> int:
    if getattr(args, "code", None) or getattr(args, "site", None):
        print("The code link path is retired. Run `hermes gots link` on the default profile.")
        return 2
    from hermes_constants import get_hermes_home

    home = Path(get_hermes_home())
    return _cmd_link_host(home, load_state(home), args)


def cmd_status(args: Any) -> int:
    """Show where this host is reached and which profiles it serves."""
    from hermes_constants import get_hermes_home

    home = Path(get_hermes_home())
    if profile_name(home) != "default":
        print("Only the default profile holds the host link. Run this from there.")
        return 1
    url = str(load_state(home).get("url") or "").strip()
    if not url:
        print("This host isn't linked. Run `hermes gots link`.")
        return 1
    print(f"Host address: {url}")
    names = [profile_name(path) for path in served_homes(None, multiplex=True)]
    print("Profiles: " + (", ".join(names) if names else "default"))
    return 0


def setup_cli(parser: Any) -> None:
    commands = parser.add_subparsers(dest="gots_command")
    link = commands.add_parser("link", help="Link this profile to your Gots account")
    link.add_argument("code", nargs="?", help="Retired; the code link path is refused")
    link.add_argument("--site", help="Retired; the code link path is refused")
    link.add_argument("--url", help="The URL the app reaches this profile's API server at")
    link.add_argument(
        "--origin",
        action="append",
        help="An extra app origin allowed to call the API server; repeatable",
    )
    link.add_argument("--yes", "-y", action="store_true", help="Accept the defaults")
    link.set_defaults(func=cmd_link)
    status = commands.add_parser("status", help="Show the host address and its profiles")
    status.set_defaults(func=cmd_status)
    migrate.setup_cli(commands)
    parser.set_defaults(func=lambda args: (parser.print_help(), 2)[1])