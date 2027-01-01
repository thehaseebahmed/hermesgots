"""Hermes's real Webapp and API server in a throwaway home, for ``test_signin_webapp``.

Run as its own process: Hermes reads ``HERMES_HOME`` while it is imported, and its web app is one
object a process. Prints one JSON line with both addresses, then serves until it is killed.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import logging
import os
import secrets
import socket
import sys
import threading
import time
import urllib.parse
from pathlib import Path

PASSWORD = "correct-horse-battery"
API_KEY = "a1b2c3d4" * 8
APP_ORIGIN = "https://app.hermesgots.dev"
HOST_URL = "https://host.example"


def new_secret() -> tuple[str, str]:
    """A secret and its challenge, made the way the app makes them."""
    secret = secrets.token_urlsafe(32)
    digest = hashlib.sha256(secret.encode("ascii")).digest()
    return secret, base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")


def free_port() -> int:
    with socket.socket() as held:
        held.bind(("127.0.0.1", 0))
        return held.getsockname()[1]


def prepare(
    root: Path, home: Path, isolation: str, root_isolation: str, web_port: int, api_port: int,
    login: bool, linked: bool,
) -> None:
    """The throwaway homes. The API server is set up in config.yaml alone, key and origins too."""
    from plugins.dashboard_auth.basic import hash_password
    import yaml

    config = {
        # A sandbox terminal, so loading Gots starts no Chromium download.
        "terminal": {"backend": "docker"},
        "webapp": {"enabled": True, "host": "0.0.0.0", "port": web_port},
        "platforms": {
            "api_server": {
                "enabled": True,
                "extra": {
                    "key": API_KEY,
                    "port": api_port,
                    "cors_origins": [APP_ORIGIN, "https://localhost"],
                },
            }
        },
    }
    if login:
        config["dashboard"] = {
            "basic_auth": {
                "username": "admin",
                "password_hash": hash_password(PASSWORD),
                "secret": "s" * 40,
            }
        }
    if not linked:
        del config["platforms"]["api_server"]["extra"]["cors_origins"]
    plugin = Path(__file__).resolve().parents[1]
    for one in {root, home}:
        (one / "plugins").mkdir(parents=True, exist_ok=True)
        (one / "plugins" / "gots").symlink_to(plugin, target_is_directory=True)
        mode = isolation if one == home else root_isolation
        plugins = {"enabled": ["gots"], "isolation": mode}
        (one / "config.yaml").write_text(yaml.safe_dump({"plugins": plugins, **config}))
        if linked:
            link_state = one / "plugin-data" / "gots" / "link.json"
            link_state.parent.mkdir(parents=True, exist_ok=True)
            link_state.write_text(json.dumps({"url": HOST_URL}))
    (home / "webdist").mkdir(exist_ok=True)
    (home / "webdist" / "index.html").write_text("<!doctype html>")


def redirect_provider() -> None:
    """A sign-in through another site, as Nous Portal or an identity provider is."""
    import http.server

    from hermes_cli.dashboard_auth import register_provider
    from hermes_cli.dashboard_auth.base import (
        DashboardAuthProvider,
        InvalidCodeError,
        LoginStart,
        Session,
    )

    port = free_port()

    class Provider(DashboardAuthProvider):
        name = "stub"
        display_name = "Stub"

        def _session(self):
            expires = int(time.time()) + 3600
            return Session("someone", "", "S", "", "stub", expires, "stub-access", "stub-refresh")

        def start_login(self, *, redirect_uri):
            # Its own each time: Hermes answers a state it has seen as a repeated callback.
            state = secrets.token_urlsafe(8)
            query = urllib.parse.urlencode({"redirect_uri": redirect_uri, "state": state})
            return LoginStart(
                f"http://127.0.0.1:{port}/authorize?{query}",
                {"hermes_session_pkce": f"state={state};verifier=v"},
            )

        def complete_login(self, *, code, state, code_verifier, redirect_uri):
            if code != "good" or code_verifier != "v":
                raise InvalidCodeError("bad code")
            return self._session()

        def verify_session(self, *, access_token):
            return self._session() if access_token == "stub-access" else None

        def refresh_session(self, *, refresh_token):
            return self._session()

        def revoke_session(self, *, refresh_token):
            pass

    class Authorize(http.server.BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            query = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(self.path).query))
            self.send_response(302)
            back = f"{query['redirect_uri']}?code=good&state={query['state']}"
            self.send_header("Location", back)
            self.end_headers()

    server = http.server.HTTPServer(("127.0.0.1", port), Authorize)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    register_provider(Provider())


def serve_webapp(home: Path, port: int) -> str:
    """The web app set up as the gateway's Webapp mount binds it, on a gated listener."""
    import uvicorn
    from hermes_cli import web_server as web

    base = f"http://127.0.0.1:{port}"
    state = web.app.state
    state.auth_required = True
    state.ui_surface = "webapp"
    state.webapp_home = home
    state.web_dist = home / "webdist"
    state.bound_host = "0.0.0.0"
    state.bound_port = port
    state.listener_public_url = base
    server = uvicorn.Server(
        uvicorn.Config(web.app, host="127.0.0.1", port=port, lifespan="off", log_config=None)
    )
    threading.Thread(target=server.run, daemon=True).start()
    while not server.started:
        time.sleep(0.05)
    return base


def refused_webapp(port: int) -> str:
    """Hermes's own gate refusing a Webapp with no sign-in: the gateway then serves it nowhere."""
    from hermes_cli import web_server as web

    try:
        web._configure_auth_gate("0.0.0.0", False, None, None)
    except web.DashboardAuthRefusal:
        return f"http://127.0.0.1:{port}"
    raise SystemExit("Hermes would serve this Webapp")


async def serve(web: str, port: int) -> None:
    from gateway.config import Platform, load_gateway_config
    from gateway.platforms.api_server import APIServerAdapter

    adapter = APIServerAdapter(load_gateway_config().platforms[Platform.API_SERVER])
    if not await adapter.connect():
        raise SystemExit("the API server did not start")
    print(json.dumps({"web": web, "api": f"http://127.0.0.1:{port}"}), flush=True)
    await asyncio.Event().wait()


def main() -> None:
    root, profile, isolation, root_isolation, login, linked = Path(sys.argv[1]), *sys.argv[2:7]
    home = root if profile == "default" else root / "profiles" / profile
    home.mkdir(parents=True, exist_ok=True)
    os.environ["HERMES_HOME"] = str(home)
    logging.basicConfig(level=logging.DEBUG, stream=sys.stderr)
    web_port, api_port = free_port(), free_port()
    prepare(
        root, home, isolation, root_isolation, web_port, api_port, login == "login",
        linked == "linked",
    )

    from hermes_logging import setup_logging

    setup_logging()
    from hermes_cli.plugins import discover_plugins

    discover_plugins()
    if login == "login":
        redirect_provider()
        web = serve_webapp(home, web_port)
    else:
        web = refused_webapp(web_port)
    asyncio.run(serve(web, api_port))


if __name__ == "__main__":
    main()
