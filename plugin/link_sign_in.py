"""What ``hermes gots link`` does about the host's Hermes sign-in (ADR 0363).

Hermes' own command takes the password, so Gots never reads, sees or keeps it.
"""

from __future__ import annotations

import logging
import os
import subprocess
import sys
from pathlib import Path
from typing import List

from . import link

logger = logging.getLogger(__name__)

# The default profile is named so that a `hermes profile use` cannot send it elsewhere.
PASSWORD_ARGS = ["-p", "default", "webapp", "password"]
PASSWORD_COMMAND = f"hermes {' '.join(PASSWORD_ARGS)}"
REGISTER_COMMAND = "hermes -p default webapp register"
QUESTION = "Set a Hermes password, to sign in from Gots?"
PASSWORD_FAILED = f"Couldn't set the password. To set it later, run: {PASSWORD_COMMAND}"
PASSWORD_RESTART_HINT = (
    "Restart the gateway to apply the changes and the new password: hermes gateway restart"
)


def address_line(url: str) -> str:
    return f"To sign in with Hermes in Gots, type this address: {url}"


def unanswered_line(url: str) -> str:
    return f"Note: {url}, this host's webapp.public_url, doesn't answer, so signing in there fails."


def many_accounts_line(names: List[str]) -> str:
    return (
        f"Note: everyone {', '.join(names)} admits can link Gots, and keeps the key after you"
        " remove their login."
    )


def _set_password(home: Path) -> bool:
    try:
        done = subprocess.run(
            [sys.executable, "-m", "hermes_cli.main", *PASSWORD_ARGS],
            env={**os.environ, "HERMES_HOME": str(home)},
        )
    except (OSError, KeyboardInterrupt):
        logger.debug("gots: the Hermes password command didn't run", exc_info=True)
    else:
        if done.returncode == 0:
            return True
    print(PASSWORD_FAILED)
    return False


def _wants_password(assume: bool, another: bool) -> bool:
    # stdin is None in a process started with it closed.
    if assume or not (sys.stdin and sys.stdin.isatty() and sys.stdout.isatty()):
        print(f"To set a Hermes password, to sign in from Gots, run: {PASSWORD_COMMAND}")
        return False
    try:
        return link._confirm(QUESTION, False, default=not another)
    except KeyboardInterrupt:
        print()
        return False


def _warn(home: Path, public_url: str) -> None:
    from hermes_cli.dashboard_auth.single_owner import multi_account_providers

    from .signin import providers_reason

    if public_url and providers_reason(public_url) == "webapp_unreachable":
        print(unanswered_line(public_url))
    names = multi_account_providers()
    if names:
        print(many_accounts_line(names))


def offer(home: Path, url: str, assume: bool) -> str:
    """Offers a password where the host has none and says how to sign in; answers the restart hint.

    The host is linked by now, so nothing here may fail the command.
    """
    hint = link.RESTART_HINT
    try:
        # Missing before Hermes 1.0, which has no Webapp to sign in on.
        from gateway.webapp_listener import webapp_settings
    except ImportError:
        return hint
    try:
        from hermes_cli.dashboard_auth.registry import list_interactive_providers
        from hermes_cli.webapp_access import nous_signed_in, sign_in_client

        providers = list_interactive_providers()
        password = any(one.supports_password for one in providers)
        # A Nous client registered for the Webapp is loaded by the gateway only, never here.
        another = bool(providers) or sign_in_client(home) is not None
        if not password and _wants_password(assume, another) and _set_password(home):
            password, hint = True, PASSWORD_RESTART_HINT
        if password or another:
            print(address_line(url))
        elif nous_signed_in():
            print(f"To sign in with Nous Portal instead, run: {REGISTER_COMMAND}")
        _warn(home, webapp_settings(home).public_url)
    except Exception:
        logger.debug("gots: couldn't read this host's Hermes sign-in", exc_info=True)
    return hint
