"""A bot's provider accounts: the model providers its Hermes signs in to, each as its login state.

The list is not written here. It is Hermes's own dashboard OAuth catalog
(``hermes_cli.web_routers.oauth._build_oauth_catalog``) filtered to the providers that sign in
with a device code — Nous Portal, OpenAI Codex, MiniMax and xAI Grok OAuth — so a provider Hermes
adds to that catalog later is a row without a plugin release. A provider that authenticates by
pasting an API key is the LLM Providers page's row (``llm_providers``), not one of these.

The plugin calls Hermes's own dashboard OAuth machinery in process, in the bot's profile scope,
rather than an HTTP call back to the host's dashboard: this plugin carries no host token, and the
session the dashboard's device-code workers write is the session the plugin reads. Every Hermes
import stays inside the function that uses it, and none is softened into a default: a host without
the catalog or the OAuth helpers raises ImportError, which the route answers with a 501 and which
``available`` turns into a withheld page (a bot with no rows, rather than rows that read signed out
on a host that never asked).

A token never reaches the app: a row carries the host's login state word and its tier, never the
access token, the refresh token or a preview of either.
"""

from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional

logger = logging.getLogger(__name__)

# The one flow this page serves: the provider hands back a code and a link, the host polls until
# the account holder approves it. PKCE providers and external CLI providers are other surfaces.
DEVICE_CODE = "device_code"


def _oauth() -> Any:
    """The host's own dashboard OAuth module, imported where it is used."""
    from hermes_cli.web_routers import oauth

    return oauth


def _host_refusal(error: BaseException) -> Optional[str]:
    """The sentence a host's own HTTP refusal carries, or ``None`` for any other exception.

    The host's device-code starters raise FastAPI's ``HTTPException`` for a provider that refuses
    the request. The plugin reads it by its two attributes rather than importing FastAPI for it:
    the host that raises one is the host that imported it.
    """
    status = getattr(error, "status_code", None)
    detail = getattr(error, "detail", None)
    if not isinstance(status, int) or not isinstance(detail, str):
        return None
    return detail.strip() or None


def available() -> Optional[str]:
    """``None`` where this page can list and sign in its provider accounts, else why it can't.

    The catalog is asked, not only imported: a host that lists its catalog and has no device-code
    flow helpers would draw rows whose sign-in could never start, so the whole page is withheld
    rather than half offered. The disconnect needs the host's own credential clear, so that import
    is checked here too.
    """
    try:
        oauth = _oauth()
        oauth._build_oauth_catalog()
        for name in (
            "_resolve_provider_status",
            "_oauth_provider_disconnect_hint",
            "_start_device_code_flow",
            "poll_oauth_session",
        ):
            if not callable(getattr(oauth, name, None)):
                raise AttributeError(name)
        if not isinstance(getattr(oauth, "_oauth_sessions", None), dict):
            raise AttributeError("_oauth_sessions")
        if getattr(oauth, "_oauth_sessions_lock", None) is None:
            raise AttributeError("_oauth_sessions_lock")
        from hermes_cli import auth

        if not callable(getattr(auth, "clear_provider_auth", None)):
            raise AttributeError("clear_provider_auth")
    except Exception:
        logger.debug("gots: this Hermes can't sign in to provider accounts", exc_info=True)
        return "This Hermes version can't sign in to provider accounts."
    return None


FEATURES = (("llm_accounts", available),)


def _row(entry: Dict[str, Any], status: Any, hint: Optional[str]) -> Optional[Dict[str, Any]]:
    """One catalog entry as the page's row, or ``None`` where the entry names no id.

    Only what a screen draws leaves the host: whether the account is signed in, the tier the host
    named (or none), whether it is the free tier, and the host's own sentence where the login
    cannot be disconnected from this page. The token and the token's preview stay on the host.
    """
    account_id = str(entry.get("id") or "").strip()
    if not account_id:
        return None
    state = status if isinstance(status, dict) else {}
    tier = state.get("account_tier")
    return {
        "id": account_id,
        "name": str(entry.get("name") or account_id),
        "status": {
            "logged_in": bool(state.get("logged_in")),
            "account_tier": tier if isinstance(tier, str) and tier else None,
            "free_tier": bool(state.get("free_tier")),
        },
        "hint": hint if isinstance(hint, str) and hint.strip() else None,
    }


def read() -> Dict[str, Any]:
    """The page's one read: every device-code provider the host's OAuth catalog holds, with its
    login state and the host's disconnect hint.

    Raises ImportError where this host has no OAuth catalog, which the route answers with a 501
    rather than with a page of rows that read signed out.
    """
    oauth = _oauth()
    rows: List[Dict[str, Any]] = []
    for entry in oauth._build_oauth_catalog():
        if not isinstance(entry, dict) or entry.get("flow") != DEVICE_CODE:
            continue
        status = oauth._resolve_provider_status(entry.get("id"), entry.get("status_fn"))
        hint = oauth._oauth_provider_disconnect_hint(entry, status)
        row = _row(entry, status, hint)
        if row is not None:
            rows.append(row)
    return {"accounts": rows}


def _catalog_entry(oauth: Any, target: str) -> Dict[str, Any]:
    """The device-code catalog row a slug names, or a ``ValueError`` naming it.

    The catalog is asked every time, never restated: a slug this Hermes doesn't list, and one it
    lists on another flow, are each refused in a sentence the reader can act on. Only a device-code
    provider can start, poll or cancel through this module, so a PKCE or external provider is
    refused here rather than sent to a starter that would refuse it differently.
    """
    wanted = str(target or "").strip()
    if not wanted:
        raise ValueError("No provider account was named.")
    for entry in oauth._build_oauth_catalog():
        if not isinstance(entry, dict) or str(entry.get("id") or "").strip() != wanted:
            continue
        if entry.get("flow") != DEVICE_CODE:
            name = str(entry.get("name") or wanted)
            raise ValueError(f"{name} doesn't sign in with a code.")
        return entry
    raise ValueError(f"{wanted} isn't a provider account this Hermes knows.")


# The fields of a sign-in session the app draws: its status word, the host's message for a
# failure, the account the sign-in named, and the retry words for a refused attempt. A token
# never rides any of them.
SESSION_FIELDS = (
    "session_id",
    "status",
    "reason",
    "error_message",
    "account_email",
    "retryable",
    "retry_after",
    "expires_at",
)


async def start(target: str) -> Dict[str, Any]:
    """Start one provider account's device-code sign-in on the host.

    The host's own starter registers the session, spawns its poller and answers the code and the
    link the reader finishes the sign-in with. A host refusal (an HTTPException a starter raises)
    leaves here as a ``ValueError`` carrying its sentence, which the route answers as a 400.
    """
    oauth = _oauth()
    entry = _catalog_entry(oauth, target)
    try:
        started = await oauth._start_device_code_flow(entry["id"], profile=None)
    except Exception as error:
        detail = _host_refusal(error)
        if detail is None:
            raise
        raise ValueError(detail) from error
    if not isinstance(started, dict):
        raise ValueError(f"{entry.get('name') or entry['id']} didn't answer a sign-in code.")
    return {
        "session_id": str(started.get("session_id") or ""),
        "user_code": str(started.get("user_code") or ""),
        "verification_url": str(started.get("verification_url") or ""),
        "expires_in": int(started.get("expires_in") or 0),
        "poll_interval": int(started.get("poll_interval") or 0),
    }


async def poll(target: str, session: str, wait: float = 0) -> Dict[str, Any]:
    """Read one sign-in session's state, long-polling for at most ``wait`` seconds.

    The host's own poll route is the reader: it answers once the session leaves ``pending`` or
    when the wait runs out, and it owns every status word the app draws. Only the session's
    display fields leave here.
    """
    oauth = _oauth()
    entry = _catalog_entry(oauth, target)
    session_id = str(session or "").strip()
    if not session_id:
        raise ValueError("No sign-in session was named.")
    try:
        answer = await oauth.poll_oauth_session(
            entry["id"], session_id, profile=None, wait=max(0.0, float(wait or 0))
        )
    except Exception as error:
        detail = _host_refusal(error)
        if detail is None:
            raise
        raise ValueError(detail) from error
    if not isinstance(answer, dict):
        raise ValueError("The host didn't answer that sign-in.")
    return {name: answer.get(name) for name in SESSION_FIELDS}


def cancel(session: str) -> bool:
    """Cancel one pending sign-in in the host's session registry.

    The session dict is marked first and then dropped under the host's own lock, so a poller
    thread still holding that dict stops instead of completing a sign-in the reader abandoned.
    A session the host no longer holds answers ``False``: a stale screen's Cancel is the same
    answer rather than a refusal.
    """
    oauth = _oauth()
    session_id = str(session or "").strip()
    if not session_id:
        raise ValueError("No sign-in session was named.")
    with oauth._oauth_sessions_lock:
        held = oauth._oauth_sessions.get(session_id)
        if held is not None:
            held["cancelled"] = True
            oauth._oauth_sessions.pop(session_id, None)
    return held is not None


def disconnect(target: str) -> Dict[str, Any]:
    """Sign out one provider account on the host and answer the page as it now reads.

    The host's own disconnect rules decide whether a login can be cleared from here: a login the
    host reports as inherited from the default profile, or an environment variable key, carries a
    hint sentence and is refused with it before any writer is asked. A login that can be cleared
    goes through Hermes's own ``clear_provider_auth``, and Nous's cached status is invalidated so
    the answer's row reads signed out at once.
    """
    oauth = _oauth()
    entry = _catalog_entry(oauth, target)
    status = oauth._resolve_provider_status(entry["id"], entry.get("status_fn"))
    hint = oauth._oauth_provider_disconnect_hint(entry, status)
    if hint:
        raise ValueError(hint)
    from hermes_cli.auth import clear_provider_auth

    if not clear_provider_auth(entry["id"]):
        name = str(entry.get("name") or entry["id"])
        raise ValueError(f"No stored credentials were removed for {name}.")
    if entry["id"] == "nous":
        from hermes_cli import auth

        forget = getattr(auth, "invalidate_nous_auth_status_cache", None)
        if callable(forget):
            forget()
    return read()
