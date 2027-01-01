"""Host-scoped batch reads: one request answers several served profiles by slug.

Thirty profiles on one origin cannot each poll `runs/live` and `/api/jobs` without exceeding the
WebView's six connections, so the default profile's key asks once for the profiles it names and
gets each profile's answer under its slug (ADR 0369). Each profile's runs are filtered to its own
ownership and its jobs are read from its own cron store in that profile's scope.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
from pathlib import Path
from typing import Any, Callable, Dict, Iterable, Iterator, List, Optional, Tuple

from . import run_reads
from .profile_scope import profile_scope
from .store import db_path

logger = logging.getLogger(__name__)

# The feature `/info` advertises on the default profile alone, so an app knows the host serves the
# batch reads that cover every profile it serves (ADR 0369).
FEATURE = "host_batch"
RUNS_OBJECT = "gots.host_runs"
JOBS_OBJECT = "gots.host_jobs"


def selected(
    entries: List[Tuple[str, Path]], names: Iterable[str]
) -> List[Tuple[str, Path]]:
    """The served entries a request names, in order and each once; every entry when it names none.

    A name this host does not serve is skipped rather than failing the whole batch, since a bot the
    app still holds may have been renamed or removed on the host.
    """
    asked = [name for name in dict.fromkeys(names) if name]
    if not asked:
        return list(entries)
    by_slug = dict(entries)
    return [(name, by_slug[name]) for name in asked if name in by_slug]


@contextlib.contextmanager
def _request_profile(slug: str) -> Iterator[None]:
    """Scopes Hermes's request profile to ``slug``, so an owner scope is computed for that profile."""
    try:
        from gateway.platforms.api_server import _api_request_profile
    except Exception:
        yield
        return
    token = _api_request_profile.set(slug)
    try:
        yield
    finally:
        _api_request_profile.reset(token)


def owned_runs(adapter: Any, request: Any) -> Optional[Callable[[str], bool]]:
    """This request's ownership filter for one profile's runs, or None where the seam is absent."""
    owners = getattr(adapter, "_run_owners", None)
    scope = getattr(adapter, "_run_idempotency_scope", None)
    if not isinstance(owners, dict) or not callable(scope):
        return None
    try:
        mine = scope(request)
    except Exception:
        return None
    return lambda run_id: owners.get(run_id) == mine


async def runs(
    entries: List[Tuple[str, Path]], adapter: Any, request: Any
) -> Dict[str, Dict[str, Any]]:
    """Each profile's ``runs/live`` answer, read in its own scope under its own ownership."""

    async def one(slug: str, home: Path) -> Tuple[str, Optional[Dict[str, Any]]]:
        try:
            with profile_scope(home), _request_profile(slug):
                owned = owned_runs(adapter, request)
                answer = await run_reads.answer(adapter, db_path(home), home, owned)
        except Exception:
            logger.debug("gots: host batch couldn't read runs for %s", slug, exc_info=True)
            return slug, None
        return slug, answer

    answers = await asyncio.gather(*(one(slug, home) for slug, home in entries))
    return {slug: answer for slug, answer in answers if answer is not None}


def _jobs_in_scope(home: Path, include_disabled: bool) -> List[Dict[str, Any]]:
    with profile_scope(home):
        from cron.jobs import list_jobs

        return list_jobs(include_disabled=include_disabled)


async def jobs(
    entries: List[Tuple[str, Path]], include_disabled: bool
) -> Dict[str, Dict[str, Any]]:
    """Each profile's cron jobs from its own store, as ``/api/jobs`` answers them."""

    async def one(slug: str, home: Path) -> Tuple[str, Optional[Dict[str, Any]]]:
        try:
            rows = await asyncio.to_thread(_jobs_in_scope, home, include_disabled)
        except ImportError:
            raise
        except Exception:
            logger.debug("gots: host batch couldn't read jobs for %s", slug, exc_info=True)
            return slug, None
        return slug, {"jobs": rows}

    answers = await asyncio.gather(*(one(slug, home) for slug, home in entries))
    return {slug: answer for slug, answer in answers if answer is not None}
