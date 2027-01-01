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
        for name in ("_resolve_provider_status", "_oauth_provider_disconnect_hint"):
            if not callable(getattr(oauth, name, None)):
                raise AttributeError(name)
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
