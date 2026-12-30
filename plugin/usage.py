"""Per-provider account usage windows, served to the app.

Hermes core's ``agent.account_usage.fetch_account_usage`` knows how to query
anthropic, openai-codex, openrouter and the opencode-go plugin hook. This
module wraps it so the plugin route stays thin: it calls the fetcher under the
request's profile scope (credentials stay server-side), drops windows without a
``used_percent`` or whose ``reset_at`` has already passed, and serializes the
rest for the app. ``ollama-cloud``, which core has no fetcher for, is read by
``usage_ollama`` instead, and core is asked with ``read_only`` only where it
takes that kwarg (see ``_accepts_read_only``).

"""

from __future__ import annotations

import hashlib
import inspect
import logging
from datetime import datetime, timezone
from functools import lru_cache
from typing import Any, Callable, Dict, Iterable, List, Optional

from . import usage_ollama

logger = logging.getLogger(__name__)


def _utc(value: datetime) -> datetime:
    """A naive stamp is UTC; core's fetchers always pass a datetime or None."""
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


# The scope core marks a window that caps one model family: exhausting it never means the account
# is out, which is why a pickup passes it over (ADR 0007, amended in part by ADR 0026).
MODEL_SCOPE = "model"


def deciding(windows: Iterable[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """The window that answers whether the account can still run, or None where none decides.

    ADR 0007's rule, moved off the app so the sweep can ask it with the app closed: a window with no
    ``resets_at`` is a balance rather than a period, and a balance with room left is capacity, so a
    spent allowance beside it is not the end of the road. Otherwise the tightest window decides — the
    balance's own if there is one at all, since that is what the account has left to spend.

    A window core marks ``model`` caps one model family and is passed over: a spent Opus week is not
    the account being out on Sonnet (ADR 0026). No scope, or one this build doesn't know, is treated
    as deciding, so a window nobody scoped is never silently skipped. A caller holding a threshold of
    its own compares this window's percent against it — null here is capacity, never a window that is
    merely under the caller's number.
    """
    eligible = [w for w in windows if w.get("scope") != MODEL_SCOPE]
    balances = [w for w in eligible if not w.get("resets_at")]
    if any(float(w["used_percent"]) < 100.0 for w in balances):
        return None
    tightest: Optional[Dict[str, Any]] = None
    for w in balances or eligible:
        if tightest is None or float(w["used_percent"]) > float(tightest["used_percent"]):
            tightest = w
    return tightest


def _identity_hash(identity: Any) -> Optional[str]:
    """A stable non-secret key for one login, or None where core gives none.

    Hermes's identity can carry an account id or email, so only its SHA-256 prefix leaves the
    host. Two bots on the same login get the same hash and share one tank without the app ever
    holding the raw identity.
    """
    if not isinstance(identity, str) or not identity:
        return None
    return hashlib.sha256(identity.encode("utf-8")).hexdigest()[:16]


def _login_identity(provider: str) -> Optional[str]:
    """The non-secret id core resolves for this profile's one login of ``provider``, or None.

    Providers answered through a usage hook (OpenCode Go, Ollama Cloud) carry no identity on
    their snapshot. Core's own login id for the profile is the same on every bot signed in to
    that account, so hashing it lets those bots share a tank too. Two or more logins on one
    profile, no login at all, an unreadable store or a core too old to name it give None.
    """
    try:
        from agent.account_usage_cache import _login_id

        login = _login_id(provider)
    except Exception:  # an older core, or a store this host cannot read
        return None
    if not isinstance(login, str) or not login or login == "ambiguous":
        return None
    return login


def serialize(snapshot: Any, now: Optional[datetime] = None) -> Optional[Dict[str, Any]]:
    """Turn an ``AccountUsageSnapshot`` into a JSON-ready dict, or None.

    Windows without a ``used_percent`` or whose ``reset_at`` has already passed
    are dropped; the rest keep their label, used percent, reset time (ISO or
    null), detail line and the ``scope`` core marked them with, so a reader can
    pass a model-scoped window over from data rather than from a label's
    wording. ``plan`` passes through when the fetcher reports one, and
    ``deciding`` names the one window the pickup rule judged deciding, or null
    where the account can still run — one rule, one owner (ADR 0026).
    ``identity`` is the login's hashed identity, or null where core gives none,
    so a reader can put two bots on one login in one tank.
    """
    if snapshot is None:
        return None
    now = _utc(now) if now else datetime.now(timezone.utc)
    windows: List[Dict[str, Any]] = []
    for w in snapshot.windows or ():
        if w.used_percent is None:
            continue
        reset = w.reset_at
        if reset is not None and _utc(reset) <= now:
            continue
        windows.append(
            {
                "label": w.label,
                "used_percent": float(w.used_percent),
                "resets_at": _utc(reset).isoformat() if reset is not None else None,
                "detail": w.detail,
                # A core too old to scope a window answers none, which reads as deciding.
                "scope": getattr(w, "scope", None),
            }
        )
    return {
        "provider": snapshot.provider,
        "plan": snapshot.plan if isinstance(snapshot.plan, str) and snapshot.plan else None,
        "windows": windows,
        "deciding": deciding(windows),
        "identity": _identity_hash(getattr(snapshot, "identity", None)),
    }


def _serialized(snapshot: Any, provider: str) -> Optional[Dict[str, Any]]:
    """``serialize`` with the profile's login filling an identity the snapshot lacks."""
    result = serialize(snapshot)
    if result is not None and result.get("identity") is None:
        fallback = _identity_hash(_login_identity(provider))
        if fallback:
            result["identity"] = fallback
    return result


def _names_read_only(fetcher: Callable[..., Any]) -> bool:
    """Whether ``fetcher``'s own signature names ``read_only``: the fallback probe.

    Only a core too old to have ``agent.interrupt_compat`` reaches this. A callable whose
    signature can't be read is taken as not naming it, and is called the plain way.
    """
    try:
        return "read_only" in inspect.signature(fetcher).parameters
    except (TypeError, ValueError):
        return False


@lru_cache(maxsize=1)
def _accepts_read_only(fetcher: Callable[..., Any]) -> bool:
    """Whether the host's ``fetch_account_usage`` takes ``read_only``.

    The kwarg is newer than the first Hermes releases, and an unknown kwarg fails the whole
    read — every provider's windows, Ollama Cloud's among them, since a core failure means
    no answer to fall back from. So it goes only to a core that takes it: core's own
    ``_accepts_keyword`` decides where the host has it (it also reads a ``**kwargs`` wrapper
    as taking the kwarg), and ``_names_read_only`` where it doesn't. Either way the read
    happens, and the answer can't change under a running process, so it is cached.
    """
    try:
        from agent.interrupt_compat import _accepts_keyword
    except Exception:  # the probe must never be what fails the read
        return _names_read_only(fetcher)
    return _accepts_keyword(fetcher, "read_only")


def fetch(provider: str) -> Optional[Dict[str, Any]]:
    """The provider's windows, or None.

    Hermes core answers first — ``read_only=True`` where core takes it, so a display read never
    refreshes or rotates a credential — and ``ollama-cloud``, which core has no fetcher for, falls
    back to the one the plugin owns. Any failure (a core exception, a provider plugin returning a
    shape core doesn't promise, an unreadable balance) is no data, so the route answers an
    empty windows list rather than a 500 and the sheet shows nothing.
    """
    try:
        from agent.account_usage import fetch_account_usage

        if _accepts_read_only(fetch_account_usage):
            snapshot = fetch_account_usage(provider, read_only=True)
        else:
            snapshot = fetch_account_usage(provider)
    except Exception:
        logger.debug("gots: couldn't read %s's usage from Hermes", provider, exc_info=True)
        return None
    if snapshot is not None:
        return _serialized(snapshot, provider)
    if provider == usage_ollama.PROVIDER:
        try:
            return _serialized(usage_ollama.fetch_windows(), provider)
        except Exception:
            logger.debug("gots: couldn't read %s's balance", provider, exc_info=True)
            return None
    return None
