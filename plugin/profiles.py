"""Create, rename and delete Hermes profiles through Hermes's own profile APIs.

Hermes's public API server exposes no ``/api/profiles`` routes (those live only on the
localhost-only Dashboard), so Gots exposes thin plugin routes that delegate directly to Hermes's
built-in ``hermes_cli.profile_provision.provision_profile`` and ``hermes_cli.profiles``
(``rename_profile`` / ``delete_profile``) — never manipulating profile directories by hand.

Each capability is advertised separately in ``info`` only when its Hermes built-in imports, so a
host running an older Hermes withholds the control rather than offering a route that would fail.
"""

from __future__ import annotations

import importlib
import logging
from pathlib import Path
from typing import Any, Dict, List, Optional

from . import link, propagate

logger = logging.getLogger(__name__)

LIST_FEATURE = "profiles_list"
CREATE_FEATURE = "profiles_create"
RENAME_FEATURE = "profiles_rename"
DELETE_FEATURE = "profiles_delete"

NO_CREATE = "This Hermes version does not support creating profiles from here."
NO_RENAME = "This Hermes version does not support renaming profiles from here."
NO_DELETE = "This Hermes version does not support deleting profiles from here."


class ProfileError(Exception):
    """A profile operation refused by Hermes or by this route, with an HTTP status."""

    def __init__(self, message: str, status: int = 400, code: str = "profile_error") -> None:
        super().__init__(message)
        self.status = status
        self.code = code


def _load_attrs(module_name: str, *names: str) -> Optional[Dict[str, Any]]:
    try:
        module = importlib.import_module(module_name)
        return {name: getattr(module, name) for name in names}
    except (ImportError, AttributeError):
        return None


def _provision_api() -> Optional[Dict[str, Any]]:
    return _load_attrs("hermes_cli.profile_provision", "ProfileCreateRequest", "provision_profile")


def _rename_api() -> Optional[Dict[str, Any]]:
    return _load_attrs("hermes_cli.profiles", "get_profile_dir", "normalize_profile_name", "rename_profile")


def _delete_api() -> Optional[Dict[str, Any]]:
    api = _load_attrs("hermes_cli.profiles", "delete_profile", "get_profile_dir", "normalize_profile_name")
    if api is None:
        return None
    settlement = (
        _load_attrs("hermes_cli.profiles_remove", "ProfileIdentitySettlementPending")
        or _load_attrs("hermes_cli.profiles", "ProfileIdentitySettlementPending")
    )
    api["settlement_exc"] = settlement["ProfileIdentitySettlementPending"] if settlement else None
    return api


def create_available() -> Optional[str]:
    return None if _provision_api() is not None else NO_CREATE


def rename_available() -> Optional[str]:
    return None if _rename_api() is not None else NO_RENAME


def delete_available() -> Optional[str]:
    return None if _delete_api() is not None else NO_DELETE


FEATURES = (
    (CREATE_FEATURE, create_available),
    (RENAME_FEATURE, rename_available),
    (DELETE_FEATURE, delete_available),
)


def offered() -> List[str]:
    """Each profile capability whose own Hermes built-in is present, evaluated independently."""
    return [name for name, gate in FEATURES if gate() is None]


def list_profiles(home: Path, *, adapter: Any = None) -> List[Dict[str, Any]]:
    """Every profile this host serves, each with its own address, key and rename history.

    The host's saved address is what the app dialled, so a named profile is listed under its
    ``/p/<name>`` address. A profile without an ``API_SERVER_KEY`` is given one here, because the
    app cannot reach it without one; a gateway that read its keys at start picks it up on restart.
    """
    homes: List[Path] = []
    for path in link.served_homes(adapter):
        if path not in homes:
            homes.append(path)
    default_home = next((path for path in homes if link.profile_name(path) == "default"), home)
    state = link.load_state(default_home)
    base = str(state.get("url") or "").strip() or link.default_url(default_home, state)
    rows: List[Dict[str, Any]] = []
    for path in homes:
        name = link.profile_name(path)
        rows.append(
            {
                "name": name,
                "display_name": link.host_name(path),
                "base_url": link.address_for(path, base),
                "api_key": _ensure_profile_api_key(path),
                "previous_names": link.previous_names(path),
            }
        )
    return rows


def _ensure_profile_api_key(profile_dir: Path) -> str:
    """Guarantees the profile's own ``.env`` holds a usable ``API_SERVER_KEY``."""
    existing = link.env_value(profile_dir, "API_SERVER_KEY", process=False)
    if existing:
        return existing
    changes = link.env_changes(profile_dir, "", [], process_env=False)
    key = changes.get("API_SERVER_KEY")
    if key:
        link.apply_env(profile_dir, {"API_SERVER_KEY": key})
        return key
    return link.env_value(profile_dir, "API_SERVER_KEY", process=False)


def create_profile(
    name: Any,
    *,
    description: Any = None,
    adapter: Any = None,
) -> Dict[str, Any]:
    """Creates a new Hermes profile via ``provision_profile``, then links/arms it for Gots."""
    api = _provision_api()
    if api is None:
        raise ProfileError(NO_CREATE, 501, "profiles_unavailable")

    raw_name = str(name or "").strip()
    if not raw_name:
        raise ProfileError("Profile name cannot be empty.", 400, "invalid_name")
    raw_desc = str(description).strip() if isinstance(description, str) else ""

    req = api["ProfileCreateRequest"](
        name=raw_name,
        description=raw_desc or None,
        mirror_credentials=True,
        share_auth=True,
        quiet=True,
    )
    try:
        result = api["provision_profile"](req)
    except FileExistsError as exc:
        raise ProfileError(str(exc), 409, "profile_exists") from None
    except FileNotFoundError as exc:
        raise ProfileError(str(exc), 404, "profile_not_found") from None
    except ValueError as exc:
        raise ProfileError(str(exc), 400, "invalid_profile") from None
    except Exception as exc:
        logger.exception("gots: provision_profile failed for %r", raw_name)
        raise ProfileError(str(exc) or "Couldn't create profile.", 500, "profile_create_failed") from None

    profile_dir = Path(result.path)
    canon = link.profile_name(profile_dir)

    linked = False
    base_url: Optional[str] = None
    host_home: Optional[Path] = None
    try:
        for home in link.served_homes(adapter):
            if link.profile_name(home) != "default":
                continue
            host_home = home
            state = link.load_state(home)
            url = str(state.get("url") or "").strip()
            if not url:
                continue
            base_url = link.address_for(profile_dir, link.host_base(home, url) or url)
            linked = True
            break
    except Exception:
        logger.debug("gots: couldn't read this host's link for %s", canon, exc_info=True)

    api_key = _ensure_profile_api_key(profile_dir)
    # A new profile is armed before its first load, so its routines deliver and its hooks run from
    # the first turn rather than after a restart (ADR 0289). A propagation that fails is a warning:
    # the profile exists and works, and the next startup or `hermes gots link` tries again.
    try:
        propagate.converge(profile_dir, host_home or link.root_home(profile_dir))
    except Exception:
        logger.warning("gots: couldn't arm %s with Gots", canon, exc_info=True)

    warnings = list(getattr(result, "warnings", None) or [])
    return {
        "object": "gots.profile",
        "name": canon,
        "display_name": "",
        "path": str(profile_dir),
        "linked": linked,
        "base_url": base_url,
        "api_key": api_key,
        "warnings": warnings,
    }


def rename_profile(
    old_name: Any,
    new_name: Any,
    *,
    adapter: Any = None,
) -> Dict[str, Any]:
    """Renames a profile via ``hermes_cli.profiles.rename_profile`` and updates its Gots link."""
    api = _rename_api()
    if api is None:
        raise ProfileError(NO_RENAME, 501, "profiles_unavailable")

    raw_old = str(old_name or "").strip()
    raw_new = str(new_name or "").strip()
    if not raw_old:
        raise ProfileError("Profile name is required.", 400, "invalid_name")
    if not raw_new:
        raise ProfileError("New name cannot be empty.", 400, "invalid_name")

    try:
        old_canon = api["normalize_profile_name"](raw_old)
    except ValueError as exc:
        raise ProfileError(str(exc), 400, "invalid_name") from None

    is_default = old_canon == "default"
    old_dir = Path(api["get_profile_dir"](old_canon))
    old_state = link.load_state(old_dir)

    try:
        new_dir = Path(api["rename_profile"](old_canon, raw_new))
    except FileNotFoundError as exc:
        raise ProfileError(str(exc), 404, "profile_not_found") from None
    except FileExistsError as exc:
        raise ProfileError(str(exc), 409, "profile_exists") from None
    except ValueError as exc:
        raise ProfileError(str(exc), 400, "invalid_name") from None
    except Exception as exc:
        logger.exception("gots: rename_profile failed for %r -> %r", old_canon, raw_new)
        raise ProfileError(str(exc) or "Couldn't rename profile.", 500, "profile_rename_failed") from None

    if is_default:
        return {
            "object": "gots.profile",
            "name": "default",
            "display_name": raw_new,
            "renamed_from": "default",
            "path": str(new_dir),
        }

    new_canon = api["normalize_profile_name"](raw_new)
    new_url: Optional[str] = None
    try:
        host = link.load_state(link.root_home(new_dir))
        base = str(host.get("url") or "").strip()
        if base:
            new_url = link.address_for(new_dir, base)
    except Exception:
        logger.debug("gots: couldn't read this host's link for %s", new_canon, exc_info=True)

    return {
        "object": "gots.profile",
        "name": new_canon,
        "display_name": "",
        "renamed_from": old_canon,
        "path": str(new_dir),
        "base_url": new_url,
    }


def delete_profile(name: Any, *, adapter: Any = None) -> Dict[str, Any]:
    """Deletes a named profile via ``hermes_cli.profiles.delete_profile(name, yes=True)``."""
    api = _delete_api()
    if api is None:
        raise ProfileError(NO_DELETE, 501, "profiles_unavailable")

    raw_name = str(name or "").strip()
    if not raw_name:
        raise ProfileError("Profile name is required.", 400, "invalid_name")

    try:
        canon = api["normalize_profile_name"](raw_name)
    except ValueError as exc:
        raise ProfileError(str(exc), 400, "invalid_name") from None

    settlement_pending = False
    retry_command: Optional[str] = None
    settlement_exc = api["settlement_exc"]

    try:
        api["delete_profile"](canon, yes=True)
    except FileNotFoundError as exc:
        raise ProfileError(str(exc), 404, "profile_not_found") from None
    except ValueError as exc:
        raise ProfileError(str(exc), 400, "invalid_profile") from None
    except Exception as exc:
        if settlement_exc is not None and isinstance(exc, settlement_exc):
            settlement_pending = True
            retry_command = getattr(exc, "retry_command", None)
        else:
            logger.exception("gots: delete_profile failed for %r", canon)
            raise ProfileError(
                str(exc) or "Couldn't delete profile.", 500, "profile_delete_failed"
            ) from None

    answer: Dict[str, Any] = {
        "object": "gots.profile.deleted",
        "name": canon,
        "deleted": True,
        "settlement_pending": settlement_pending,
    }
    if retry_command:
        answer["retry_command"] = retry_command
    return answer
