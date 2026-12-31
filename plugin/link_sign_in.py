"""What ``hermes gots link`` does about the host's Hermes sign-in (ADR 0364).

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
WEBAPP_QUESTION = (
    "Open Hermes' web interface to the network, to sign in from Gots? The gateway restarts, and"
    " anyone who signs in there gets your agent and your terminal."
)
PASSWORD_RESTART_HINT = (
    "Restart the gateway to apply the changes and the new password: hermes gateway restart"
)
RESTARTED_LINE = "The gateway now runs with these changes."
# Hermes' own note names only a specific or public http:// address, never a wildcard bind.
PLAIN_HTTP_LINE = "Note: over plain http://, your password crosses the network unencrypted."


def address_line(url: str) -> str:
    return f"To sign in with Hermes in Gots, type this address: {url}"


def unanswered_line(url: str) -> str:
    return (
        f"Note: {url}, this host's webapp.public_url, doesn't answer here as a working Hermes"
        " sign-in, so signing in from Gots may fail."
    )


def many_accounts_line(names: List[str]) -> str:
    return (
        f"Note: everyone {', '.join(names)} admits can link Gots, and keeps the key after you"
        " remove their login."
    )


def _run_hermes(home: Path, args: List[str]) -> bool:
    """Runs a Hermes command for this home, with the terminal left to it."""
    try:
        done = subprocess.run(
            [sys.executable, "-m", "hermes_cli.main", *args],
            env={**os.environ, "HERMES_HOME": str(home)},
        )
    except (OSError, KeyboardInterrupt):
        logger.debug("gots: a Hermes command didn't run", exc_info=True)
        return False
    return done.returncode == 0


def _set_password(home: Path) -> bool:
    done = _run_hermes(home, PASSWORD_ARGS)
    if not done:
        print(PASSWORD_FAILED)
    return done


def _nobody_can_answer(assume: bool) -> bool:
    # stdin is None in a process started with it closed.
    return assume or not (sys.stdin and sys.stdin.isatty() and sys.stdout.isatty())


def _yes(question: str, default: bool) -> bool:
    try:
        return link._confirm(question, default=default)
    except KeyboardInterrupt:
        print()
        return False


def _wants_password(assume: bool, another: bool) -> bool:
    if _nobody_can_answer(assume):
        print(f"To set a Hermes password, to sign in from Gots, run: {PASSWORD_COMMAND}")
        return False
    return _yes(QUESTION, default=not another)


def _webapp_args(to_open: bool) -> List[str]:
    args = ["-p", "default", "webapp", "--no-open"]
    return [*args, "--host", "0.0.0.0"] if to_open else args


def webapp_reason_line(reason: str) -> str:
    return f"Hermes' web interface is off: {reason}"


def _gateway_pid() -> "int | None":
    from gateway.status import get_running_pid

    return get_running_pid(cleanup_stale=False)


def _inside_gateway() -> "bool | None":
    """Whether the gateway started this process, so that restarting it would end this one too;
    None where Hermes can't tell.

    ``hermes gateway restart`` refuses only in the gateway process, not in what it started.
    """
    try:
        from hermes_cli.gateway import _is_pid_ancestor_of_current_process

        pid = _gateway_pid()
        return pid is not None and _is_pid_ancestor_of_current_process(pid)
    except Exception:
        logger.warning("gots: couldn't tell whether the gateway runs this", exc_info=True)
        return None


def _open_webapp(home: Path, settings, assume: bool) -> bool:
    """Offers to open the Webapp to the network; answers whether it is open now."""
    from .signin import private

    if settings.reason:
        print(webapp_reason_line(settings.reason))
        return False
    only_here = private(settings)
    args = _webapp_args(only_here)
    command = f"hermes {' '.join(args)}"
    if only_here or (settings.host in ("0.0.0.0", "::") and not settings.public_url):
        print(PLAIN_HTTP_LINE)
    inside = _inside_gateway()
    if inside:
        print(inside_gateway_line(command))
    elif inside is None or _nobody_can_answer(assume):
        print(webapp_print_line(command))
    elif _yes(WEBAPP_QUESTION, default=False):
        if _run_hermes(home, args):
            return True
        print(webapp_failed_line(command))
    return False


def webapp_print_line(command: str) -> str:
    return (
        "To open Hermes' web interface to the network, which restarts the gateway, run:"
        f" {command}"
    )


def webapp_failed_line(command: str) -> str:
    return f"Hermes didn't finish turning on its web interface. To try again, run: {command}"


def inside_gateway_line(command: str) -> str:
    return (
        "This runs inside the gateway, which a restart would end. To open Hermes' web interface"
        f" to the network, run this from a shell outside it: {command}"
    )


def _warn_many_accounts() -> None:
    from hermes_cli.dashboard_auth.single_owner import multi_account_providers

    names = multi_account_providers()
    if names:
        print(many_accounts_line(names))


def _warn_unanswered(public_url: str) -> None:
    from .signin import providers_reason

    if public_url and providers_reason(public_url):
        print(unanswered_line(public_url))


def offer(home: Path, url: str, assume: bool) -> str:
    """Offers what the host lacks to sign in from Gots and says how; answers the last line to print.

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
        from .signin import webapp_off

        _warn_many_accounts()
        settings = webapp_settings(home)
        on = not webapp_off(settings)
        if password or another:
            if not on:
                before = _gateway_pid()
                on = _open_webapp(home, settings, assume)
                # Hermes restarts the gateway itself, also on some runs that then fail.
                if _gateway_pid() not in (None, before):
                    hint = RESTARTED_LINE
            if on:
                print(address_line(url))
        elif nous_signed_in():
            print(f"To sign in with Nous Portal instead, run: {REGISTER_COMMAND}")
        if on:
            _warn_unanswered(settings.public_url)
    except Exception:
        logger.warning("gots: couldn't read this host's Hermes sign-in", exc_info=True)
    return hint
