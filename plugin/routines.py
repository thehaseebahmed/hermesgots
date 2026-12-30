"""A routine's settings, written from the app through Hermes's own cron store.

Hermes's API server answers every CORS preflight with GET, POST, DELETE and OPTIONS, so no browser
can send the ``PATCH /api/jobs/{id}`` that would change a routine. This module is the write behind
the plugin's own POST route, which is the door the app reaches: it takes exactly the five fields
the routine's form shows — a name, a prompt, when it runs, where it delivers and the skills it may
use — and refuses a body it doesn't understand rather than dropping a field on the floor, since a
dropped field is a change the reader made that silently didn't happen.

The values are Hermes's own: the store parses a schedule, judges a cron expression and refuses a
one-shot already in the past, so this module checks only what the form promises — a name that isn't
blank, a prompt inside the bound its count is drawn against — and lets the store's ``ValueError``
be the route's 400. Nothing is written before the whole body has passed, so a refusal leaves the
routine exactly as it was.
"""

from __future__ import annotations

import contextlib
from datetime import datetime
import logging
from typing import Any, Callable, Dict, Iterator, List, Optional

logger = logging.getLogger(__name__)

FEATURE = "routine_edit"

# What a save may change, and nothing else. These are the fields Hermes's own job update writes
# back; the dashboard's advanced ones (provider, model, base-URL override, script, ``no_agent``,
# workdir, continuity, context-from ids, toolsets) aren't accepted there, so they aren't offered
# here either — a field the form cannot show must never be rewritten or nulled.
FIELDS = ("name", "prompt", "schedule", "deliver", "skills")

# Hermes's own bounds on a job's name and prompt (the API server's cron routes hold the same two),
# kept here so the app's count in the prompt field and this refusal agree to the character.
MAX_NAME = 200
MAX_PROMPT = 5000


def update(job_id: str, body: Any) -> Optional[Dict[str, Any]]:
    """Writes a routine's settings and answers the job the store now holds.

    ``None`` is a job the store doesn't have, which the route answers as a 404. ``ValueError`` is
    the caller's 400 — this module's sentence, or the store's, which is how a schedule the host
    won't parse is judged. ``ImportError`` is a host with no cron store to write to.
    """
    updates = _checked(body)
    from cron.jobs import update_job

    job = update_job(job_id, updates)
    if job is None:
        return None
    _nudge()
    return job


def _checked(body: Any) -> Dict[str, Any]:
    """The update a body asks for, or ``ValueError`` naming the rule the body breaks."""
    if not isinstance(body, dict):
        raise ValueError("A routine's settings must be an object.")
    unknown = sorted(set(body) - set(FIELDS))
    if unknown:
        raise ValueError(f"A routine takes exactly {', '.join(FIELDS)}; not {', '.join(unknown)}.")
    if not body:
        raise ValueError("Nothing to change.")

    updates: Dict[str, Any] = {}
    if "name" in body:
        name = body["name"]
        if not isinstance(name, str) or not name.strip():
            raise ValueError("Name the routine.")
        if len(name.strip()) > MAX_NAME:
            raise ValueError(f"Name the routine in {MAX_NAME} characters or fewer.")
        updates["name"] = name.strip()
    if "prompt" in body:
        prompt = body["prompt"]
        if not isinstance(prompt, str):
            raise ValueError("A prompt must be text.")
        if len(prompt) > MAX_PROMPT:
            raise ValueError(f"A prompt can be at most {MAX_PROMPT:,} characters.")
        updates["prompt"] = prompt
    if "schedule" in body:
        schedule = body["schedule"]
        if not isinstance(schedule, str) or not schedule.strip():
            raise ValueError("Say when the routine runs.")
        # The store parses the expression itself, and stores what it parsed; the trimmed string is
        # what it is handed, since whitespace around it is not part of the schedule.
        updates["schedule"] = schedule.strip()
    if "deliver" in body:
        deliver = body["deliver"]
        if not isinstance(deliver, str):
            raise ValueError("Say where the routine delivers.")
        updates["deliver"] = deliver
    if "skills" in body:
        updates["skills"] = _skills(body["skills"])
    return updates


def _skills(value: Any) -> List[str]:
    """A skills write: the names it carries. An empty list is a routine that uses none, and clears
    whatever it had."""
    if not isinstance(value, list):
        raise ValueError("Skills must be a list of names.")
    names: List[str] = []
    for name in value:
        if not isinstance(name, str) or not name.strip():
            raise ValueError("A skill's name can't be blank.")
        names.append(name.strip())
    return names


def _nudge() -> None:
    """Tells the scheduler provider the jobs changed, the way the API server's own job writes do.

    Best effort, and only once a write has landed: an external provider keeps its own copy of the
    registry and the built-in one answers nothing here, and a provider that fails must not turn a
    saved routine into an error the reader sees.
    """
    with contextlib.suppress(Exception):
        from cron.scheduler_provider import resolve_cron_scheduler

        resolve_cron_scheduler().on_jobs_changed()


# -- Run sessions -------------------------------------------------------------
#
# Hermes's cron execution ledger (`cron/executions.db`) keys every attempt by a random UUID, while
# the transcript lives in `state.db` under its own session id (`local-*` on the unified runtime,
# linked by `cron_execution_id`; or `cron_<job>_<timestamp>` on legacy runs).

# Grace around claimed_at/started_at/finished_at for clock/rounding skew when pairing legacy runs.
_LEGACY_GRACE_SECONDS = 15.0
# Upper bound for an in-flight legacy run whose `finished_at` is still None.
_INFLIGHT_WINDOW_SECONDS = 300.0


def _as_run_row(entry: Any) -> Optional[Dict[str, Any]]:
    if isinstance(entry, dict):
        return entry
    as_row = getattr(entry, "as_cron_row", None)
    if callable(as_row):
        row = as_row()
        if isinstance(row, dict):
            return row
    return None


def _epoch(value: Any) -> Optional[float]:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str) and value.strip():
        try:
            return datetime.fromisoformat(value.strip().replace("Z", "+00:00")).timestamp()
        except ValueError:
            return None
    return None


def _empty_runs(_job_id: str, _limit: int) -> List[Dict[str, Any]]:
    return []


def _lister(read: Callable[[str, int], Any]) -> Callable[[str, int], List[Dict[str, Any]]]:
    def list_runs(job_id: str, limit: int) -> List[Dict[str, Any]]:
        try:
            entries = read(job_id, limit) or []
        except Exception:
            logger.debug("gots: couldn't read cron run sessions for %s", job_id, exc_info=True)
            return []
        return [row for entry in entries if (row := _as_run_row(entry)) is not None]

    return list_runs


def has_run_sessions() -> bool:
    """Whether this Hermes host exposes a session store capable of listing cron run sessions."""
    try:
        from persistence.conversation.sessions import SessionWindow  # noqa: F401
        from persistence_assembly import open_persistence_reader, profile_scope  # noqa: F401

        return True
    except ImportError:
        pass
    try:
        from hermes_state_registry import acquire  # noqa: F401

        return True
    except ImportError:
        return False


def _open_lister(stack: contextlib.ExitStack) -> Callable[[str, int], List[Dict[str, Any]]]:
    try:
        from persistence.conversation.sessions import SessionWindow
        from persistence_assembly import open_persistence_reader, profile_scope
    except ImportError:
        pass
    else:
        try:
            # open_persistence_reader expects a Path or profile name, not a ProfileScope object.
            store = stack.enter_context(open_persistence_reader(profile_scope().profile_dir))
        except Exception:
            logger.debug("gots: couldn't open persistence reader for cron run sessions", exc_info=True)
        else:
            return _lister(
                lambda job_id, limit: store.sessions.list_cron_job_runs(
                    job_id, SessionWindow(limit=limit)
                )
            )

    try:
        from hermes_state_registry import acquire, release_or_close

        db = acquire()
    except Exception:
        logger.debug("gots: couldn't reach Hermes's session store", exc_info=True)
        return _empty_runs

    stack.callback(release_or_close, db)
    lister = getattr(db, "list_cron_job_runs", None)
    if not callable(lister):
        return _empty_runs
    return _lister(lambda job_id, limit: lister(job_id, limit=limit))


@contextlib.contextmanager
def open_run_sessions() -> Iterator[Callable[[str, int], List[Dict[str, Any]]]]:
    """Yields ``list_for(job_id, limit)`` over the active profile's cron run sessions.

    Uses ``persistence_assembly.open_persistence_reader`` when present and falls back to
    ``hermes_state_registry.acquire``. Fails open with an empty lister when no session store
    exists yet or cannot be opened.
    """
    with contextlib.ExitStack() as stack:
        yield _open_lister(stack)


def attach_sessions(
    executions: List[Dict[str, Any]],
    sessions: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    """Returns copies of ``executions`` with ``session_id`` set when a session matches.

    Unified-runtime sessions carry ``cron_execution_id`` and match their execution exactly.
    Pre-unified ``cron_<job>_<ts>`` sessions carry none and match the closest unclaimed execution
    whose window contains their start time.
    """
    by_execution: Dict[str, str] = {}
    for session in sessions:
        sid = session.get("id")
        exec_id = session.get("cron_execution_id")
        if sid and exec_id:
            by_execution[str(exec_id)] = str(sid)

    claimed: set[str] = set()
    enriched: List[Dict[str, Any]] = []
    for row in executions:
        copy = dict(row)
        eid = str(row["id"]) if row.get("id") else ""
        sid = by_execution.get(eid)
        if sid is not None:
            claimed.add(sid)
            copy["session_id"] = sid
        enriched.append(copy)

    legacy: List[tuple[str, float]] = []
    for session in sessions:
        sid = session.get("id")
        if not sid or session.get("cron_execution_id"):
            continue
        sid_str = str(sid)
        if not sid_str.startswith("cron_") or sid_str in claimed:
            continue
        started = _epoch(session.get("started_at"))
        if started is not None:
            legacy.append((sid_str, started))

    if not legacy:
        return enriched

    for row in enriched:
        if "session_id" in row or row.get("status") == "missed":
            continue
        start = _epoch(row.get("started_at") or row.get("claimed_at"))
        if start is None:
            continue
        end = _epoch(row.get("finished_at"))
        lo = start - _LEGACY_GRACE_SECONDS
        hi = (end + _LEGACY_GRACE_SECONDS) if end is not None else (start + _INFLIGHT_WINDOW_SECONDS)
        match = min(
            (
                (abs(sess_start - start), sid_str)
                for sid_str, sess_start in legacy
                if sid_str not in claimed and lo <= sess_start <= hi
            ),
            default=None,
        )
        if match is not None:
            _, best_sid = match
            claimed.add(best_sid)
            row["session_id"] = best_sid

    return enriched

