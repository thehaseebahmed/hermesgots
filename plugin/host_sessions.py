"""Hermes's own session store, in one shape across host generations.

Hermes 1.0.6 moved the API server's storage to a storage interface handle: the adapter exposes
``_ensure_store_async`` and ``_ensure_store``, and the handle's repositories write through
``sessions.update_cwd``, ``lineage.resolve_resume_target``, ``messages.read_conversation`` and
``sessions.delete``. The older host exposed ``_ensure_session_db_async`` or ``_session_db`` and a
``SessionDB`` with methods of its own.

Every route and hook that reaches Hermes's store asks this module, so one wrapper carries both.
The wrapper delegates anything it does not adapt to the host handle unchanged, which keeps an
older host working without a second copy of the compatibility rules at each call site.
"""

from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional

logger = logging.getLogger(__name__)


class SessionStore:
    """One profile's Hermes session store, exposing the reads and writes Gots calls."""

    def __init__(self, handle: Any) -> None:
        self._handle = handle

    def __getattr__(self, name: str) -> Any:
        """Anything not adapted here keeps the host handle's own answer (older hosts)."""
        return getattr(self._handle, name)

    def update_cwd(
        self,
        session_id: str,
        cwd: str,
        git_branch: Optional[str] = None,
        git_repo_root: Optional[str] = None,
        *,
        replace_git_meta: bool = True,
    ) -> bool:
        """Writes the worktree path and its git fields on the session's row, when it exists."""
        sessions = getattr(self._handle, "sessions", None)
        update = getattr(sessions, "update_cwd", None)
        if callable(update):
            try:
                generation = update(
                    session_id,
                    cwd,
                    git_branch=git_branch,
                    git_repo_root=git_repo_root,
                    replace_git_meta=replace_git_meta,
                )
            except Exception:
                logger.debug("gots: couldn't stamp the worktree on %s", session_id, exc_info=True)
                return False
            return generation is not None
        write = getattr(self._handle, "_execute_write", None)
        if callable(write):
            def run(conn: Any) -> bool:
                cursor = conn.execute(
                    "UPDATE sessions SET cwd = ?, git_branch = ?, git_repo_root = ? WHERE id = ?",
                    (cwd, git_branch, git_repo_root, session_id),
                )
                return bool(cursor.rowcount)

            try:
                return bool(write(run))
            except Exception:
                logger.debug("gots: couldn't stamp the worktree on %s", session_id, exc_info=True)
                return False
        legacy = getattr(self._handle, "update_cwd", None)
        if callable(legacy):
            try:
                return legacy(
                    session_id, cwd, git_branch=git_branch, git_repo_root=git_repo_root
                ) is not False
            except Exception:
                logger.debug("gots: couldn't stamp the worktree on %s", session_id, exc_info=True)
        return False

    def resolve_resume_session_id(self, session_id: str) -> str:
        """The live session a compressed chat moved on to, else the same id."""
        lineage = getattr(self._handle, "lineage", None)
        resolve = getattr(lineage, "resolve_resume_target", None)
        if callable(resolve):
            try:
                return str(resolve(session_id) or session_id)
            except Exception:
                logger.debug("gots: couldn't resolve session %s", session_id, exc_info=True)
                return session_id
        legacy = getattr(self._handle, "resolve_resume_session_id", None)
        if callable(legacy):
            try:
                return str(legacy(session_id) or session_id)
            except Exception:
                logger.debug("gots: couldn't resolve session %s", session_id, exc_info=True)
        return session_id

    def get_messages_as_conversation(
        self, session_id: str, include_ancestors: bool = False
    ) -> List[Dict[str, Any]]:
        """The session's replay history, as the OpenAI-shaped dicts callers fold."""
        messages = getattr(self._handle, "messages", None)
        read = getattr(messages, "read_conversation", None)
        if callable(read):
            request = _conversation_request(include_ancestors)
            try:
                rows = read(session_id, request) if request is not None else read(session_id)
            except TypeError:
                rows = read(session_id)
            return [
                row.as_openai_message() if hasattr(row, "as_openai_message") else row
                for row in rows
            ]
        legacy = getattr(self._handle, "get_messages_as_conversation", None)
        if callable(legacy):
            return list(legacy(session_id, include_ancestors=include_ancestors) or [])
        return []

    def get_session_title(self, session_id: str) -> Optional[str]:
        """The session's current title, or None when the row is absent or untitled."""
        sessions = getattr(self._handle, "sessions", None)
        get_title = getattr(sessions, "get_title", None)
        if callable(get_title):
            try:
                return get_title(session_id)
            except Exception:
                logger.debug("gots: couldn't read the title of %s", session_id, exc_info=True)
                return None
        get = getattr(sessions, "get", None)
        if callable(get):
            try:
                return _title(get(session_id))
            except Exception:
                logger.debug("gots: couldn't read the title of %s", session_id, exc_info=True)
                return None
        legacy = getattr(self._handle, "get_session_title", None)
        if callable(legacy):
            try:
                return legacy(session_id)
            except Exception:
                logger.debug("gots: couldn't read the title of %s", session_id, exc_info=True)
                return None
        getter = getattr(self._handle, "get_session", None)
        if callable(getter):
            try:
                return _title(getter(session_id))
            except Exception:
                logger.debug("gots: couldn't read the title of %s", session_id, exc_info=True)
        return None

    def distinct_session_cwds(self, include_archived: bool = False) -> List[Dict[str, Any]]:
        """Every recorded cwd with its row count and newest activity, as plain rows."""
        sessions = getattr(self._handle, "sessions", None)
        found = getattr(sessions, "distinct_session_cwds", None)
        if callable(found):
            return _cwd_rows(found(include_archived=include_archived))
        legacy = getattr(self._handle, "distinct_session_cwds", None)
        if callable(legacy):
            try:
                return _cwd_rows(legacy(include_archived=include_archived))
            except TypeError:
                return _cwd_rows(legacy())
        return []

    def delete_session(self, session_id: str, sessions_dir: Optional[Any] = None) -> bool:
        """Deletes the session's row and lineage, with the host's post-delete work."""
        sessions = getattr(self._handle, "sessions", None)
        delete = getattr(sessions, "delete", None)
        if callable(delete):
            media_root = ""
            try:
                from gateway.session_ingress_media import native_inputs_root

                media_root = str(native_inputs_root())
            except Exception:
                logger.debug("gots: couldn't resolve Hermes's media root", exc_info=True)
            removed = delete(session_id, refuse_guarded=True, media_root=media_root)
            try:
                from session_retention import after_sessions_removed

                scope = getattr(self._handle, "scope", None)
                after_sessions_removed(
                    self._handle,
                    getattr(scope, "profile_dir", None),
                    removed,
                    reason="delete",
                    primary=session_id,
                    sessions_dir=sessions_dir,
                )
            except Exception:
                logger.debug(
                    "gots: couldn't run Hermes's post-delete work for %s",
                    session_id,
                    exc_info=True,
                )
            return bool(removed)
        legacy = getattr(self._handle, "delete_session", None)
        if callable(legacy):
            try:
                if sessions_dir is None:
                    return bool(legacy(session_id))
                return bool(legacy(session_id, sessions_dir=sessions_dir))
            except TypeError:
                return bool(legacy(session_id))
        return False


def _title(row: Any) -> Optional[str]:
    if row is None:
        return None
    if isinstance(row, dict):
        return row.get("title") or None
    return getattr(row, "title", None) or None


def _cwd_rows(rows: Any) -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []
    for row in rows or ():
        if isinstance(row, dict):
            out.append(row)
        else:
            out.append(
                {
                    "cwd": getattr(row, "cwd", None),
                    "sessions": getattr(row, "sessions", 0),
                    "last_active": getattr(row, "last_active", 0.0),
                }
            )
    return out


def _conversation_request(include_ancestors: bool) -> Any:
    try:
        from persistence.conversation.messages import ConversationRequest
    except ImportError:
        return None
    return ConversationRequest(include_lineage=bool(include_ancestors))


async def open_async(adapter: Any) -> Optional[SessionStore]:
    """The store for the profile this request or hook runs in, or None when the host has none."""
    if adapter is None:
        return None
    ensure = getattr(adapter, "_ensure_store_async", None)
    if callable(ensure):
        handle = await _ask(ensure)
        if handle is not None:
            return SessionStore(handle)
    ensure = getattr(adapter, "_ensure_session_db_async", None)
    if callable(ensure):
        handle = await _ask(ensure)
        if handle is not None:
            return SessionStore(handle)
    return open_sync(adapter)


def open_sync(adapter: Any) -> Optional[SessionStore]:
    """The store for the profile this hook or thread runs in, or None when the host has none."""
    if adapter is None:
        return None
    ensure = getattr(adapter, "_ensure_store", None)
    if callable(ensure):
        handle = _ask_sync(ensure)
        if handle is not None:
            return SessionStore(handle)
    override = getattr(adapter, "_session_db", None)
    if override is not None:
        return SessionStore(override)
    return None


async def _ask(ensure: Any) -> Any:
    try:
        return await ensure()
    except Exception:
        logger.debug("gots: couldn't open Hermes's session store", exc_info=True)
        return None


def _ask_sync(ensure: Any) -> Any:
    try:
        return ensure()
    except Exception:
        logger.debug("gots: couldn't open Hermes's session store", exc_info=True)
        return None
