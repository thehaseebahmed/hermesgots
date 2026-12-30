"""Where Hermes keeps its Projects store, and which agent a home is on it.

Hermes v1.0.8 shares one ``projects.db`` across every profile on a host and lists the agents each
project is attached to; older Hermes keeps one file per profile home. Every read and write goes
through here: the path, the home's agent and the connect call are Hermes's own helpers where it
has them, so a shared host opens the host's store and its migration, while an older host keeps
its per-home file and unscoped calls.
"""

from __future__ import annotations

import contextlib
from pathlib import Path
from typing import Any, Dict, Iterator, Optional

from .profile_scope import profile_scope


def _pdb() -> Any:
    from hermes_cli import projects_db as pdb

    return pdb


def db_path(hermes_home: Path) -> Path:
    """The Projects store for *hermes_home*: the host's shared file where Hermes shares one."""
    helper = getattr(_pdb(), "projects_db_path", None)
    if helper is not None:
        try:
            return Path(helper(hermes_home))
        except TypeError:
            # Pre-sharing Hermes: the helper takes no home and reads $HERMES_HOME.
            pass
    return hermes_home / "projects.db"


def profile(hermes_home: Path) -> Optional[str]:
    """The agent (profile) *hermes_home* is, or None when Hermes keeps projects per home."""
    shared = getattr(_pdb(), "shared_projects_root", None)
    if shared is None:
        return None
    try:
        return shared(hermes_home)[1]
    except TypeError:
        return None


def scoped(hermes_home: Path) -> Dict[str, Any]:
    """``profile=`` for Hermes's project functions on a shared host, empty on an older one."""
    name = profile(hermes_home)
    return {} if name is None else {"profile": name}


def has_agents() -> bool:
    """Whether Hermes shares its Projects store and attaches projects to agents (v1.0.8+)."""
    try:
        pdb = _pdb()
    except ImportError:
        return False
    return hasattr(pdb, "shared_projects_root") and hasattr(pdb, "set_project_agents")


@contextlib.contextmanager
def connect(hermes_home: Path) -> Iterator[Any]:
    """Open *hermes_home*'s Projects store for its agent.

    On a shared host the home's scope is bound as well, so Hermes's own helpers that take no
    profile (``add_folder``) read the agent this call is for even on a background thread, which
    carries no scope; an older host needs none because every call names the store's file.
    """
    pdb = _pdb()
    path = db_path(hermes_home)
    scope = scoped(hermes_home)
    bound = profile_scope(hermes_home) if scope else contextlib.nullcontext()
    with bound:
        with pdb.connect_closing(db_path=path, **scope) as conn:
            yield conn
