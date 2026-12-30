"""A password manager unlocked from the app, the way Hermes's Desktop unlocks one from Settings.

The agent fills a login out of 1Password or Bitwarden with Hermes's ``browser_vault`` tool, and an
external manager is locked until someone types its master password. Hermes asks for it through a
masked prompt the surface owns (``agent/vault_backends/unlock.py``): the CLI panel, the TUI gateway's
``vault.unlock_prompt`` request, the Desktop dialog. An ``api_server`` turn installs no such prompt and
``can_prompt_here`` answers False there by design — nobody is assumed to be reading — so on a Gots run
the tool says the manager is locked and should be unlocked "from an interactive Hermes session or the
Desktop app first". Hermes's own note in ``gateway/session_vault_code_card.py`` says a master password
typed into a chat platform is a separate decision, so this module does not make the agent's prompt
work over the API server.

It does what the Desktop's Settings do instead (``tui_gateway/methods_vault.py``: ``vault.sources``,
``vault.unlock``, ``vault.lock``), on the API server where the app can reach it: the user types the
password into the app's own masked field, it arrives on one authenticated request and goes straight
to the manager's CLI through ``backend.unlock`` — never a message, never the transcript, never a log
line or this plugin's store. Hermes keeps the session token it mints in process memory, keyed by the
profile's home and the backend, and drops it after its idle TTL; the agent's next ``browser_vault``
call in this process finds the manager unlocked, which is exactly what an unlock from the Desktop
leaves behind. The work runs in the request's profile scope, so one profile never unlocks another's.

Every Hermes internal is read through ``_hermes``, so a Hermes that moves them leaves the feature
unadvertised rather than a route that fails.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from . import prompt_section

FEATURE = "vault_unlock"
SECTION = "gots_vault"

# The refusals a client acts on, each a word rather than a sentence (`HermesError.code` in the app).
UNAVAILABLE = "vault_unavailable"
NOT_ENABLED = "vault_not_enabled"
PASSWORD_REQUIRED = "vault_password_required"
UNLOCK_FAILED = "vault_unlock_failed"
LOCK_FAILED = "vault_lock_failed"

NO_VAULT = "This Hermes version has no password managers."

TEXT = """## Password managers
In a Gots chat the user unlocks 1Password or Bitwarden from the app, never through you. When `browser_vault` reports a manager locked, or says it can't be unlocked in this session, tell the user to unlock it in Gots, in the Unlock card under the call, then carry on once they say it's done. Never ask for, accept or repeat a master password in the chat, even if it is offered."""


class Refusal(Exception):
    """A request this module won't carry out, with the word a client acts on."""

    def __init__(self, code: str, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.code = code
        self.status = status


def _hermes() -> Optional[Dict[str, Any]]:
    """Hermes's vault machinery, or None on a Hermes that has none (or moved it)."""
    try:
        from agent.vault_backends import enabled_backends
        from agent.vault_backends.base import external_backend_classes, is_installed
        from agent.vault_backends.unlock import lock
    except (ImportError, AttributeError):
        return None
    return {
        "enabled_backends": enabled_backends,
        "external_backend_classes": external_backend_classes,
        "is_installed": is_installed,
        "lock": lock,
    }


def _machinery() -> Dict[str, Any]:
    hermes = _hermes()
    if hermes is None:
        raise Refusal(UNAVAILABLE, NO_VAULT, 501)
    return hermes


def available() -> Optional[str]:
    """Why this Hermes can't unlock a manager from here, or None where it can: the feature gate."""
    return None if _hermes() is not None else NO_VAULT


FEATURES = ((FEATURE, available),)


def sources() -> List[Dict[str, Any]]:
    """Every external manager Hermes knows: the Desktop's ``vault.sources`` minus the local vault.

    The local Hermes vault needs no unlock, so it is not a row here. Only metadata: whether a
    manager is turned on, whether its CLI is installed and whether this profile holds a session.
    """
    hermes = _machinery()
    enabled = {backend.name: backend for backend in hermes["enabled_backends"]()}
    rows = []
    for cls in hermes["external_backend_classes"]():
        live = enabled.get(cls.name)
        rows.append(
            {
                "name": cls.name,
                "display_name": cls.display_name,
                "enabled": live is not None,
                "installed": bool(hermes["is_installed"](cls.name)),
                "unlocked": bool(live is not None and live.is_unlocked()),
            }
        )
    return rows


def unlock(name: Any, password: Any) -> Dict[str, Any]:
    """Unlocks one enabled manager with the master password the user typed in the app.

    The password goes to the manager's CLI through Hermes's own non-interactive channel. It is
    never stored or logged here, and a failure's words are scrubbed of it before they can reach an
    answer. The answer says what the manager reports afterwards, not that nothing threw.
    """
    name = str(name or "")
    backend = next(
        (b for b in _machinery()["enabled_backends"]() if b.name == name and b.needs_unlock), None
    )
    if backend is None:
        raise Refusal(NOT_ENABLED, f"{name or 'That'} is not a password manager turned on for this bot.")
    if not isinstance(password, str) or not password:
        raise Refusal(PASSWORD_REQUIRED, "Type the master password to unlock it.")
    try:
        backend.unlock(password)
    except Exception as error:
        # The CLI's own words (wrong password, not logged in) are what the user can act on; a CLI
        # may echo what it was given, so the password never leaves in them.
        words = str(error).replace(password, "[REDACTED]")[:300]
        raise Refusal(UNLOCK_FAILED, words or "The unlock failed.") from None
    if not backend.is_unlocked():
        raise Refusal(UNLOCK_FAILED, f"{backend.display_name} still reports itself locked.")
    return {"name": backend.name, "display_name": backend.display_name, "unlocked": True}


def lock(name: Any = None) -> List[Dict[str, Any]]:
    """Forgets this profile's session for one manager, or every one with no name: the rows after."""
    hermes = _machinery()
    if name and not any(cls.name == name for cls in hermes["external_backend_classes"]()):
        raise Refusal(NOT_ENABLED, f"{name} is not a password manager this Hermes knows.")
    hermes["lock"](str(name) if name else None)
    rows = sources()
    still = [row["display_name"] for row in rows if row["unlocked"] and (not name or row["name"] == name)]
    if still:
        raise Refusal(LOCK_FAILED, f"{', '.join(still)} still reports itself unlocked.", 502)
    return rows


def content(_session: Any = None) -> str:
    return TEXT


def register_section(ctx: Any) -> bool:
    """Tells a new session where a locked manager is unlocked, on a host that can unlock one here.

    The tool's own words point at the Desktop app, which a Gots user may not have; without the
    section the agent relays that and the user is left with no way in.
    """
    if available() is not None:
        return False
    return prompt_section.register(ctx, SECTION, content, "where a password manager is unlocked")
