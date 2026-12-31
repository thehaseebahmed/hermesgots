"""Gots's project sessions: chats that work in their own git worktrees of a Hermes Project.

A session spans the project: every git folder of it gets a worktree on the session's branch. The
primary repo's worktree is the session's cwd, and the run's instructions tell the agent where the
others are.

The API server can't put a run in a directory (``POST /v1/runs`` has no cwd), but Hermes's terminal
and file tools take a per-session cwd override (``register_task_env_overrides``), keyed by the run's
task id, which is the session id Gots sends. The plugin makes the worktree with Hermes's own
``worktree_ops`` and registers that override. The override only lives in memory, so the app re-posts
the workspace before every run and the ``pre_tool_call`` hook puts it back after a gateway restart.

The session's permission mode is kept here too, so the hook can enforce plan mode (no tool may
change anything) and every device sees the same mode. A finished plan-mode reply is saved as a
Markdown file under the project's ``plans/`` folder, named after the session branch and the time.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import secrets
import sqlite3
import subprocess
import threading
import time
from contextlib import closing
from datetime import datetime
from pathlib import Path
from typing import Any, Callable, Dict, Iterable, List, NamedTuple, Optional, Set, Tuple

from . import approvals, chats, events, host_sessions, projectstore, push
from .store import DEFAULT_MODE, connect

logger = logging.getLogger(__name__)

MODES = ("accept_edits", "auto", "plan")
# What earlier versions wrote for a mode of their own; a session left in one reads as Auto.
LEGACY_MODES = {"theseus": "auto"}
FIELDS = (
    "session_id",
    "project_id",
    "repo_root",
    "path",
    "branch",
    "mode",
    "plan_pending",
    "created_at",
    "repos",
    "plan_file",
    "files_dir",
    "task",
)
REPO_FIELDS = ("name", "repo_root", "path", "branch")
MAX_PARENT_HOPS = 5
# How far a chat's session id may have been moved on by compression. Hermes walks a thousand and
# has met real lineages of 180 (#125041): a shorter bound silently keys the run on a mid-chain id,
# which is the wedge the walk exists to avoid. The loop also stops on a repeat, so a corrupt store
# can't walk forever.
COMPRESSION_DEPTH = 1000
# How long a push's ancestry read may wait on a store another writer holds. A push is news, not
# work, and the gate runs on Hermes's hook thread: a store that won't answer is dropped quickly
# rather than waited on for the 2 s a run's keying read may take.
LINEAGE_TIMEOUT_S = 0.25
# Hermes marks children that fork off their parent instead of continuing it: a branch, a delegation,
# a reset, or a session a tool made. Those share ``parent_session_id`` but are another conversation.
_FORK_MARKERS = ("_branched_from", "_delegate_from", "_reset_from")
# The profiles whose store the lineage walk couldn't read and has already said so about.
_walk_warned: Set[Path] = set()
ADJECTIVES = (
    "breezy", "cosmic", "dapper", "fuzzy", "gleaming", "jazzy", "lucky", "mellow", "nimble",
    "peppy", "quirky", "snazzy", "spry", "sunny", "swift", "wobbly", "zesty", "plucky",
)
NOUNS = (
    "badger", "biscuit", "comet", "dumpling", "falcon", "hopper", "lantern", "marmot", "noodle",
    "otter", "pickle", "puffin", "quokka", "sprocket", "thimble", "walrus", "waffle", "yeti",
)
GIT_TIMEOUT_S = 60
MUTATING_TOOLS = frozenset(
    {
        "write_file",
        "patch",
        "execute_code",
        "delegate_task",
        "pull_request",
        "library_add",
        "canvas_data_write",
    }
)
READ_ONLY_COMMANDS = frozenset(
    "ls cat head tail grep rg find fd pwd wc tree stat file which echo printf env du df diff sort "
    "uniq cut jq basename dirname realpath readlink true".split()
)
READ_ONLY_GIT = frozenset(
    "status log diff show branch ls-files blame rev-parse remote describe grep".split()
)
PLAN_BLOCK = (
    "Plan mode: only read for now. Describe the change you would make in your reply; the user "
    "approves the plan before you act."
)
PLANS_DIR = "plans"
# A plan-mode reply is saved only when it is a plan: the heading the instructions ask for.
PLAN_HEADING = "# Plan:"
# Where the session's generated files (screenshots, images, reports) are filed, under the project's
# primary folder, in a folder named after the session's worktree. The library_add tool makes it.
FILES_DIR = "files"
LIVE_STATUSES = {
    "queued": "running",
    "running": "running",
    "stopping": "running",
    "waiting_for_approval": "waiting_for_approval",
}

API_SOURCE = "api_server"
# The first four are what this plugin writes now; the rest are what it wrote as "memento", still read so
# older sessions keep working.
SOURCES_THIS_PLUGIN_WROTE = ("Gots", "Gots Code", "gots", "gots-code", "memento", "Memento", "memento-code", "Memento Code")
_WRITTEN_SOURCE_MARKS = ", ".join("?" for _ in SOURCES_THIS_PLUGIN_WROTE)
# How the app starts the session ids of its chats (`createConversation`).
GOTS_ID_PREFIX = "gots-"
# What the app started the ids of its chats with before the rename; those sessions are still read.
LEGACY_ID_PREFIXES = ("memento-",)
ID_PREFIXES = (GOTS_ID_PREFIX, *LEGACY_ID_PREFIXES)

# The API server adapter, kept by _wire_api_server so the hooks can reach its session store.
adapter: Any = None


class WorkspaceError(Exception):
    def __init__(self, message: str, status: int = 502):
        super().__init__(message)
        self.status = status


def _json(value: Any, default: Any) -> Any:
    try:
        return json.loads(value) if value else default
    except ValueError:
        return default


def _record(row: Any) -> Dict[str, Any]:
    record = dict(zip(FIELDS, row))
    record["plan_pending"] = bool(record["plan_pending"])
    record["mode"] = LEGACY_MODES.get(record["mode"], record["mode"])
    repos = _json(record["repos"], [])
    record["repos"] = [
        {field: repo.get(field) for field in REPO_FIELDS} for repo in repos if isinstance(repo, dict)
    ]
    record["task"] = _json(record["task"], None)
    # A row from before repos were kept: the one tree it has.
    if not record["repos"] and record["path"]:
        record["repos"] = [
            {
                "name": _repo_name(record["repo_root"]),
                "repo_root": record["repo_root"],
                "path": record["path"],
                "branch": record["branch"],
            }
        ]
    return record


def _repo_name(repo_root: str) -> str:
    """``user/repo`` from the checkout's GitHub origin, else the folder's name; never a path."""
    from . import github

    return github.origin_repo(repo_root) or os.path.basename(repo_root.rstrip("/\\")) or repo_root


def read(path: Path, session_id: str) -> Optional[Dict[str, Any]]:
    if not session_id or not path.exists():
        return None
    conn = connect(path)
    try:
        row = conn.execute(
            f"SELECT {', '.join(FIELDS)} FROM project_sessions WHERE session_id = ?", (session_id,)
        ).fetchone()
    finally:
        conn.close()
    return _record(row) if row else None


def set_task(path: Path, session_id: str, task: Dict[str, Any]) -> None:
    """Records the issue AFK started this session for, so its pull request closes it."""
    _set_json(path, session_id, "task", task)


def _set_json(path: Path, session_id: str, column: str, value: Any) -> None:
    """Writes one JSON column on a session's row, warning when there is no row to write it on."""
    conn = connect(path)
    try:
        cursor = conn.execute(
            f"UPDATE project_sessions SET {column} = ? WHERE session_id = ?",
            (json.dumps(value, separators=(",", ":")) if value else None, session_id),
        )
        if cursor.rowcount == 0:
            logger.warning("gots: no session row for %s to write its %s on", session_id, column)
    finally:
        conn.close()


def _open_state(home: Path, timeout: float = 2) -> Optional[sqlite3.Connection]:
    """A read-only look at the profile's ``state.db``, or None when it has none.

    Read-only, so a reader can never lock the gateway out of its own store. Closed by the caller
    (or ``closing``): a poll opens one of these per request. ``timeout`` is how long a read may
    wait on a store another writer holds.
    """
    state = home / "state.db"
    if not state.exists():
        return None
    try:
        conn = sqlite3.connect(f"{state.as_uri()}?mode=ro", uri=True, timeout=timeout)
    except sqlite3.Error:
        logger.debug("gots: couldn't open %s", state, exc_info=True)
        return None
    conn.row_factory = sqlite3.Row
    return conn


def _parent_of(hermes_home: Path, session_id: str) -> Optional[str]:
    conn = _open_state(hermes_home)
    if conn is None:
        return None
    try:
        with closing(conn):
            row = conn.execute(
                "SELECT parent_session_id FROM sessions WHERE id = ?", (session_id,)
            ).fetchone()
    except sqlite3.Error:
        return None
    return row[0] if row and isinstance(row[0], str) and row[0] else None


def record_of(path: Path, session_id: str) -> Optional[Dict[str, Any]]:
    """The session's own record: what the app reads its workspace — and its pending plan — from.

    Never ``record_for``: a record reached through the parent walk is another session's, and the
    app would take that session's ``plan_pending``/``plan_file`` for this one's, show its plan
    here and approve its file. The walk stays where a chat's own id has to find its worktree: the
    hooks (see ``record_for_call``).
    """
    return read(path, session_id)


def record_for(path: Path, hermes_home: Path, session_id: str) -> Optional[Dict[str, Any]]:
    """The session's record, or its nearest ancestor's: compression moves a chat to a child session."""
    seen = set()
    current: Optional[str] = session_id
    for _ in range(MAX_PARENT_HOPS + 1):
        if not current or current in seen:
            return None
        seen.add(current)
        found = read(path, current)
        if found:
            return found
        current = _parent_of(hermes_home, current)
    return None


def record_for_call(
    path: Path, hermes_home: Path, task_id: Optional[str], session_id: Optional[str]
) -> Optional[Dict[str, Any]]:
    """The session a tool call belongs to: its task id is Gots's session id, and a call can
    carry either. Each key is tried once (they are the same one on this surface); a compressed
    session's child id walks to the parent record, like ``record_for``."""
    if not path.exists():
        return None
    for key in dict.fromkeys(key for key in (task_id, session_id) if key):
        record = record_for(path, hermes_home, key)
        if record:
            return record
    return None


def slug(task: Any = None) -> str:
    """A worktree name of two random words and a few hex digits, so two never clash."""
    return f"{secrets.choice(ADJECTIVES)}-{secrets.choice(NOUNS)}-{secrets.token_hex(2)}"


def _project(hermes_home: Path, project_id: str) -> Any:
    project = projects(hermes_home).get(project_id)
    if project is None:
        raise ValueError("No such project.")
    return project


def projects(hermes_home: Path) -> Dict[str, Any]:
    """Every project the home's agent sees by id, read once: a caller sweeping many projects needs
    one list, not one each."""
    from hermes_cli import projects_db as pdb

    if not projectstore.db_path(hermes_home).exists():
        return {}
    with projectstore.connect(hermes_home) as conn:
        found = pdb.list_projects(conn, include_archived=True, **projectstore.scoped(hermes_home))
    return {str(project.id): project for project in found}


def _project_folders(project: Any) -> list[str]:
    """The project's folders as absolute paths, primary first."""
    folders = sorted(project.folders, key=lambda folder: not folder.is_primary)
    return [os.path.abspath(os.path.expanduser(folder.path)) for folder in folders]


def _git_folders(project: Any) -> list[str]:
    """The project's git folders, primary first."""
    repos = []
    for root in _project_folders(project):
        if os.path.exists(os.path.join(root, ".git")) and root not in repos:
            repos.append(root)
    return repos


def _blocked(project: Any, record: Optional[Dict[str, Any]]) -> Optional[str]:
    if getattr(project, "archived", False):
        return "This project is archived."
    if not record:
        return None
    roots = _git_folders(project)
    gone = [repo["name"] for repo in record["repos"] if repo["repo_root"] not in roots]
    if gone:
        names = " and ".join(gone)
        return f"{names} {'was' if len(gone) == 1 else 'were'} removed from this project."
    return None


def blocked(hermes_home: Path, record: Optional[Dict[str, Any]]) -> Optional[str]:
    """Why the session can't take another turn: its project is archived, or a repo it works in was
    removed from the project. None when it can."""
    if not record:
        return None
    try:
        project = _project(hermes_home, record["project_id"])
    except ValueError:
        return "This project was deleted."
    except ImportError:
        return None
    return _blocked(project, record)


def _fetch_origin(repo_root: str, auth: Optional[str] = None) -> None:
    """Best-effort fetch so a new worktree branches from the latest remote tip, not a stale
    local ref. _setup_worktree's own fetch has a short timeout and a freshness window that can
    skip it; this runs first with the plugin's longer timeout. Never raises — offline or auth
    failures fall through to _setup_worktree's cached ref or the local-HEAD fallback.

    The token is passed via ``http.extraheader`` (not saved in .git/config) so private repos
    accept the fetch."""
    from . import github

    args = [*github.git_auth_args(auth), "fetch", "origin", "--prune"]
    try:
        result = _git(repo_root, *args)
        if result.returncode != 0:
            logger.debug("gots: fetch origin in %s failed: %s", repo_root, result.stderr.strip())
    except WorkspaceError:
        logger.debug("gots: fetch origin in %s failed", repo_root, exc_info=True)


def _create_worktree(repo_root: str, name: str, auth: Optional[str] = None) -> Dict[str, str]:
    from hermes_cli.worktree_ops import _setup_worktree

    _fetch_origin(repo_root, auth)
    info = None
    try:
        info = _setup_worktree(repo_root=repo_root, sync_base=True, name=name)
    except Exception:
        logger.debug("gots: worktree setup with a fetch failed in %s", repo_root, exc_info=True)
    if not info:
        # Offline, or no remote: branch from what's checked out.
        try:
            info = _setup_worktree(repo_root=repo_root, sync_base=False, name=name)
        except Exception as error:
            raise WorkspaceError(f"Couldn't create a worktree in {repo_root}: {error}") from None
    if not isinstance(info, dict) or not info.get("path") or not info.get("branch"):
        raise WorkspaceError(f"Couldn't create a worktree in {repo_root}.")
    return {"path": str(info["path"]), "branch": str(info["branch"])}


def _upsert(
    path: Path,
    session_id: str,
    project_id: str,
    repos: list[Dict[str, str]],
    mode: str,
    files_dir: Optional[str],
):
    first = repos[0]
    conn = connect(path)
    try:
        conn.execute(
            """INSERT INTO project_sessions
                   (session_id, project_id, repo_root, path, branch, mode, plan_pending, created_at, repos, files_dir)
               VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
               ON CONFLICT(session_id) DO UPDATE SET
                   project_id = excluded.project_id, repo_root = excluded.repo_root,
                   path = excluded.path, branch = excluded.branch, mode = excluded.mode,
                   plan_pending = 0, repos = excluded.repos, files_dir = excluded.files_dir""",
            (
                session_id,
                project_id,
                first["repo_root"],
                first["path"],
                first["branch"],
                mode,
                int(time.time() * 1000),
                json.dumps(repos, separators=(",", ":")),
                files_dir,
            ),
        )
    finally:
        conn.close()
    return read(path, session_id)


def _fill_library_folder(path: Path, record: Dict[str, Any], project: Any) -> Dict[str, Any]:
    """Fills the library folder on a session row written before the column existed, so the run's
    instructions name it and the tool doesn't resolve it from the project on every call."""
    if record.get("files_dir") or not record.get("repos"):
        return record
    folder = files_dir(project, record["repos"][0]["branch"])
    conn = connect(path)
    try:
        conn.execute(
            "UPDATE project_sessions SET files_dir = ? WHERE session_id = ?",
            (folder, record["session_id"]),
        )
    finally:
        conn.close()
    record["files_dir"] = folder
    return record


def _narrowed(roots: List[str], chosen: List[str]) -> List[str]:
    """The project's git folders among ``chosen``, in the project's own order.

    A chosen folder the project no longer has is refused rather than dropped: a repository taken out
    between the pick and the send would otherwise start a session in a subset nobody chose, where a
    refusal leaves the message unsent and says which folder it was.
    """
    known = set(roots)
    gone = [folder for folder in chosen if folder not in known]
    if gone:
        names = " and ".join(os.path.basename(folder.rstrip("/\\")) or folder for folder in gone)
        raise ValueError(f"{names} is not a repository of this project.")
    kept = [root for root in roots if root in known.intersection(chosen)]
    if not kept:
        raise ValueError("None of the chosen folders is a repository of this project.")
    return kept


def ensure(
    path: Path,
    hermes_home: Path,
    session_id: str,
    project_id: Any,
    task: Any,
    mode: Any,
    repos: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """The session's workspace: a worktree in each repository it works in, made the first time (a
    missing one is made on a later call, so a half-made workspace heals on retry). ``repos`` names
    the project's folder paths to work in, every git folder when it names none. Once the session has
    a record, its own repositories are the set, so a later call never adds one the session did not
    start with. Doesn't register the cwd."""
    if not isinstance(project_id, (str, int)) or isinstance(project_id, bool) or not str(project_id).strip():
        raise ValueError("project_id is required.")
    if mode is not None:
        # A start may still name the mode older builds sent; the row keeps the mode it reads as.
        if isinstance(mode, str):
            mode = LEGACY_MODES.get(mode, mode)
        if mode not in MODES:
            raise ValueError("mode must be accept_edits, auto or plan.")
    if task is not None and not isinstance(task, str):
        raise ValueError("task must be a string.")
    chosen: Optional[List[str]] = None
    if repos is not None:
        if not isinstance(repos, list) or not all(
            isinstance(folder, str) and folder.strip() for folder in repos
        ):
            raise ValueError("repos must be a list of folder paths.")
        chosen = [os.path.abspath(os.path.expanduser(folder)) for folder in repos]
    project_id = str(project_id).strip()
    project = _project(hermes_home, project_id)
    record = read(path, session_id)
    reason = _blocked(project, record)
    if reason:
        raise WorkspaceError(reason, 409)
    if not record:
        from . import repos as repo_changes

        if repo_changes.cloning(hermes_home, project_id):
            raise WorkspaceError("A repository is still being added to this project.", 409)
    project_roots = _git_folders(project)
    if not project_roots:
        raise ValueError("This project has no git repository.")
    # The list is the start's: it narrows the first call, and a call after the record is answered by
    # the record alone. A list arriving late — a device that kept it, a session whose row the app no
    # longer holds — is neither checked nor obeyed, so it can neither refuse nor widen the set.
    picked = _narrowed(project_roots, chosen) if chosen is not None and not record else None
    known_roots = set(project_roots)
    if record:
        roots = [
            repo["repo_root"]
            for repo in record.get("repos", [])
            if repo["repo_root"] in known_roots
        ]
    else:
        roots = picked if picked is not None else project_roots
    existing = {repo["repo_root"]: repo for repo in (record or {}).get("repos", [])}
    if record and all(root in existing and os.path.isdir(existing[root]["path"] or "") for root in roots):
        if mode and mode != record["mode"]:
            record = set_mode(path, session_id, mode)
        return _fill_library_folder(path, record, project)
    # One branch name across the repos; a later repo joins the name the first one got.
    name = next((repo["branch"].split("/", 1)[1] for repo in existing.values() if repo.get("branch")), None)
    name = name or slug(task)
    # Resolve the token once: the host's GitHub credential is the same for every repo.
    auth: Optional[str] = None
    try:
        from . import github

        auth, _ = github.token(hermes_home)
    except Exception:
        logger.debug("gots: couldn't resolve GitHub token for fetch", exc_info=True)
    trees = []
    for root in roots:
        kept = existing.get(root)
        if kept and os.path.isdir(kept["path"] or ""):
            trees.append(kept)
            continue
        tree = _create_worktree(root, name, auth)
        trees.append({"name": _repo_name(root), "repo_root": root, **tree})
    # The start's mode, else the record's own, else the default. A mode the record already holds is
    # kept as it is: one nothing can read must never be rewritten into the mode that grants autonomy.
    held = mode if mode is not None else (record or {}).get("mode")
    return _upsert(
        path,
        session_id,
        project_id,
        trees,
        held if held is not None else DEFAULT_MODE,
        files_dir(project, trees[0]["branch"]),
    )


def _branch_slug(branch: Optional[str]) -> str:
    """``hermes/<slug>`` to ``<slug>``: the worktree's name, which plan and library files are named after."""
    name = branch.split("/", 1)[1] if branch and "/" in branch else (branch or "")
    return name or "session"


def plan_filename(record: Dict[str, Any], now: datetime) -> str:
    """``<branch slug>-<date>-<time>.md``: every plan of a session together, oldest first."""
    return f"{_branch_slug(record.get('branch'))}-{now:%Y%m%d-%H%M%S}.md"


def files_dir(project: Any, branch: Optional[str]) -> str:
    """``<primary folder>/files/<worktree slug>``: where the session's generated files are filed.

    Kept on the session's row so the run's instructions can name it without a projects.db read.
    """
    return str(Path(_project_folders(project)[0]) / FILES_DIR / _branch_slug(branch))


def _exclude_from_git(root: str, name: str) -> None:
    """Keeps ``name/`` out of ``git status`` when the project's folder is itself a repo."""
    if not os.path.isdir(os.path.join(root, ".git")):
        return
    exclude = Path(root) / ".git" / "info" / "exclude"
    line = f"{name}/"
    try:
        current = exclude.read_text(encoding="utf-8") if exclude.exists() else ""
        if line in current.splitlines():
            return
        exclude.parent.mkdir(parents=True, exist_ok=True)
        with exclude.open("a", encoding="utf-8") as handle:
            handle.write(("" if not current or current.endswith("\n") else "\n") + line + "\n")
    except OSError:
        logger.debug("gots: couldn't exclude %s from git in %s", name, root, exc_info=True)


def save_plan(path: Path, hermes_home: Path, record: Dict[str, Any], text: Any) -> Optional[str]:
    """Writes a plan-mode reply to ``<project folder>/plans/`` and remembers it on the session.
    Returns the file's path under the project folder, or None when the reply isn't a plan."""
    if not isinstance(text, str) or not any(
        line.startswith(PLAN_HEADING) for line in text.splitlines()
    ):
        return None
    project = _project(hermes_home, record["project_id"])
    root = _project_folders(project)[0]
    now = datetime.now().astimezone()
    name = plan_filename(record, now)
    folder = Path(root) / PLANS_DIR
    folder.mkdir(parents=True, exist_ok=True)
    _exclude_from_git(root, PLANS_DIR)
    front_matter = "\n".join(
        [
            "---",
            f"session: {record['session_id']}",
            f"branch: {record.get('branch') or ''}",
            f"project: {json.dumps(getattr(project, 'name', '') or '')}",
            f"created: {now.isoformat(timespec='seconds')}",
            "---",
        ]
    )
    (folder / name).write_text(f"{front_matter}\n\n{text.strip()}\n", encoding="utf-8")
    plan_file = f"{PLANS_DIR}/{name}"
    conn = connect(path)
    try:
        conn.execute(
            "UPDATE project_sessions SET plan_file = ? WHERE session_id = ?",
            (plan_file, record["session_id"]),
        )
    finally:
        conn.close()
    return plan_file


def apply_cwd(session_id: str, cwd: str) -> None:
    """Points the session's terminal and file tools into its worktree. In memory only."""
    try:
        from tools.terminal_tool import register_task_env_overrides
    except ImportError:
        logger.debug("gots: this Hermes has no per-task cwd override")
        return
    register_task_env_overrides(session_id, {"cwd": cwd})


def _cwd(session_id: str) -> Optional[str]:
    try:
        from tools.terminal_tool import get_session_cwd
    except ImportError:
        return None
    return get_session_cwd(session_id) if session_id else None


def _has_cwd(session_id: str) -> bool:
    try:
        from tools.terminal_tool import get_session_cwd
    except ImportError:
        return True
    return bool(get_session_cwd(session_id))


def _clear_cwd(session_id: str) -> None:
    try:
        from tools.terminal_tool import clear_task_env_overrides
    except ImportError:
        return
    clear_task_env_overrides(session_id)


def stamp(db: Any, record: Dict[str, Any]) -> bool:
    """Writes the worktree onto the Hermes session row, so Hermes groups it under the project too."""
    if not record.get("path"):
        return False
    update = getattr(db, "update_cwd", None)
    if callable(update):
        try:
            return bool(
                update(
                    record["session_id"],
                    record["path"],
                    git_branch=record["branch"],
                    git_repo_root=record["repo_root"],
                )
            )
        except Exception:
            logger.debug("gots: couldn't stamp the worktree on %s", record["session_id"], exc_info=True)
            return False
    write = getattr(db, "_execute_write", None)
    if not callable(write):
        return False

    def run(conn):
        try:
            cursor = conn.execute(
                "UPDATE sessions SET cwd = ?, git_branch = ?, git_repo_root = ? WHERE id = ?",
                (record["path"], record["branch"], record["repo_root"], record["session_id"]),
            )
        except sqlite3.OperationalError:
            # An older session schema without these columns.
            return False
        return bool(cursor.rowcount)

    return bool(write(run))


def set_mode(path: Path, session_id: str, mode: Any) -> Optional[Dict[str, Any]]:
    """Sets the mode and clears a pending plan, which the app does to dismiss it everywhere."""
    if isinstance(mode, str):
        mode = LEGACY_MODES.get(mode, mode)
    if mode not in MODES:
        raise ValueError("mode must be accept_edits, auto or plan.")
    record = read(path, session_id)
    if not record:
        return None
    conn = connect(path)
    try:
        conn.execute(
            "UPDATE project_sessions SET mode = ?, plan_pending = 0 WHERE session_id = ?",
            (mode, session_id),
        )
    finally:
        conn.close()
    events.note("runs", session_id, path, True)
    return read(path, session_id)


def set_plan_pending(path: Path, session_id: str, pending: bool) -> None:
    conn = connect(path)
    try:
        conn.execute(
            "UPDATE project_sessions SET plan_pending = ? WHERE session_id = ?",
            (1 if pending else 0, session_id),
        )
    finally:
        conn.close()
    events.note("runs", session_id, path, True)
    if pending:
        push.notify("plan", session_id, path)


def _delete(path: Path, session_id: str) -> None:
    conn = connect(path)
    try:
        conn.execute("DELETE FROM project_sessions WHERE session_id = ?", (session_id,))
    finally:
        conn.close()


def _git(cwd: str, *args: str) -> subprocess.CompletedProcess:
    try:
        return subprocess.run(
            ["git", "-C", cwd, *args],
            capture_output=True,
            text=True,
            timeout=GIT_TIMEOUT_S,
            stdin=subprocess.DEVNULL,
            env={**os.environ, "GIT_TERMINAL_PROMPT": "0"},
        )
    except FileNotFoundError:
        raise WorkspaceError("git isn't installed on the server.", 501) from None
    except subprocess.TimeoutExpired:
        raise WorkspaceError("git took too long.", 504) from None


def _keep_reason(tree: str) -> Optional[str]:
    """Why a worktree can't go: ``dirty`` or ``unpushed``, else None."""
    status = _git(tree, "status", "--porcelain")
    if status.returncode != 0:
        raise WorkspaceError(status.stderr.strip() or "git status failed.")
    if status.stdout.strip():
        return "dirty"
    # Commits no remote ref holds; with no remote at all everything counts, so the tree stays.
    unpushed = _git(tree, "rev-list", "--count", "HEAD", "--not", "--remotes")
    if unpushed.returncode != 0 or (unpushed.stdout.strip() or "1") != "0":
        return "unpushed"
    return None


def remove(path: Path, session_id: str) -> Dict[str, Any]:
    """Removes the session's worktrees where nothing would be lost, and forgets the session once
    none is left.

    A tree with uncommitted changes or with commits no remote has is kept, and so is the record, so
    a later delete can try again once the work is pushed. Doesn't clear the cwd override.
    """
    record = read(path, session_id)
    if not record:
        return {"removed": False, "kept": []}
    kept = []
    for repo in record["repos"]:
        tree = repo["path"]
        if not tree or not os.path.isdir(tree):
            continue
        reason = _keep_reason(tree)
        if reason:
            kept.append({"name": repo["name"], "reason": reason})
            continue
        _git(repo["repo_root"], "worktree", "unlock", tree)
        removed = _git(repo["repo_root"], "worktree", "remove", tree)
        if removed.returncode != 0:
            raise WorkspaceError(removed.stderr.strip() or "git worktree remove failed.")
        if repo["branch"]:
            _git(repo["repo_root"], "branch", "-d", repo["branch"])
    if kept:
        return {"removed": False, "kept": kept}
    _delete(path, session_id)
    return {"removed": True, "kept": []}


def heal_sources(home: Path) -> Optional[int]:
    """Puts every session this plugin relabelled back to the API server's own source.

    Answers how many rows moved, or None when the store could not be repaired — a store another
    writer held at boot, which the caller retries. The gateway runs this before its port accepts a
    turn (``daily_cleanup`` in ``__init__.py``): Hermes refuses a ``/v1/runs`` turn on a row whose
    ``source`` is not the API server's own, and that refusal is decided before plugin code runs, so
    no request path can undo it.
    """
    if not _may_hold_labelled_rows(home):
        return 0
    conn = _open_state_for_write(home)
    if conn is None:
        return None
    try:
        with closing(conn):
            return conn.execute(
                f"UPDATE sessions SET source = ? WHERE source IN ({_WRITTEN_SOURCE_MARKS})",
                (API_SOURCE, *SOURCES_THIS_PLUGIN_WROTE),
            ).rowcount or 0
    except sqlite3.Error:
        logger.warning("gots: couldn't repair session labels in %s", home / "state.db", exc_info=True)
        return None


def _open_state_for_write(home: Path) -> Optional[sqlite3.Connection]:
    """A writable view of the profile's ``state.db``, or None: never plants one, and autocommits
    like the plugin's other ``state.db`` writes (``moves.take_from_transcript``)."""
    state = home / "state.db"
    try:
        return sqlite3.connect(f"{state.as_uri()}?mode=rw", uri=True, timeout=2, isolation_level=None)
    except sqlite3.Error:
        logger.warning("gots: couldn't open %s to write to it", state, exc_info=True)
        return None


def _may_hold_labelled_rows(home: Path) -> bool:
    """Whether a store may hold a row this plugin relabelled; an unreadable one answers True."""
    conn = _open_state(home)
    if conn is None:
        return (home / "state.db").exists()
    try:
        with closing(conn):
            row = conn.execute(
                f"SELECT 1 FROM sessions WHERE source IN ({_WRITTEN_SOURCE_MARKS}) LIMIT 1",
                SOURCES_THIS_PLUGIN_WROTE,
            ).fetchone()
            return row is not None
    except sqlite3.OperationalError as exc:
        return "no such table" not in str(exc)
    except sqlite3.Error:
        return True


def chat_session(
    home: Path, session_id: str, roots: Optional[Dict[str, str]] = None
) -> str:
    """The session a chat started as. Compression moves a chat on to a child session, and Gots
    only knows the first, so a run Hermes keyed on the child has to be found from the root.

    A hop is taken only where the parent ended in compression and the child continues it rather
    than forking off it, which is Hermes's own step (``_CHAIN_STEP_SQL``): a child carrying any
    ``_branched_from``, ``_delegate_from`` or ``_reset_from``, or made by a tool, is another
    conversation, so its run is never reported as the chat's. Stopping early is the safe way to be
    wrong — the id stays the child's, where Hermes itself puts the run.

    Reads ``state.db`` itself, read-only, rather than ``SessionDB.get_session``: the app polls
    ``runs/live`` every 10 s and the change stream walks this per session event, and ``get_session``
    drains the live turn's queued token writes, so every poll would stall behind the turn it is
    asked about (and the reads sharing the API server's executor with it). ``roots`` memoises the
    walk for one request — every id it passed, since a chain answers one root.
    """
    if roots is not None and session_id in roots:
        return roots[session_id]
    current = session_id
    walked = [session_id]
    conn = _open_state(home)
    if conn is not None:
        try:
            with closing(conn):
                for _ in range(COMPRESSION_DEPTH):
                    row = conn.execute(
                        """SELECT child.parent_session_id AS parent_id,
                                  parent.end_reason AS parent_end,
                                  child.model_config AS model_config,
                                  child.source AS source
                           FROM sessions child LEFT JOIN sessions parent
                             ON parent.id = child.parent_session_id
                           WHERE child.id = ?""",
                        (current,),
                    ).fetchone()
                    parent_id = row["parent_id"] if row else None
                    if (
                        not parent_id
                        or row["parent_end"] != "compression"
                        or parent_id in walked
                        or _forks(row)
                    ):
                        break
                    current = parent_id
                    walked.append(current)
        except sqlite3.Error:
            # A store this can't read would key every run on its tip — the wedge this exists to
            # avoid — so say it once per profile, and never cache the failure.
            if home not in _walk_warned:
                _walk_warned.add(home)
                logger.warning("gots: couldn't walk a chat's compression lineage", exc_info=True)
            return session_id
    if roots is not None:
        for session in walked:
            roots[session] = current
    return current


def turn_leased(home: Path, session_id: str) -> bool:
    """Whether a turn is running in that chat's conversation: a live, non-stale lease on its root.

    Hermes's own append does not check the lease unless the caller asks it to, so a routine's row is
    asked after here before it is written. Reads ``state.db`` read-only, keyed the way Hermes keys it —
    on the conversation's compression root, not on the session a chat happens to be writing in. A store
    this cannot read answers True: writing into a chat we cannot prove idle is the failure this check
    exists to prevent, and a held row costs a tick.
    """
    root = chat_session(home, session_id)
    conn = _open_state(home)
    if conn is None:
        return True
    try:
        with closing(conn):
            row = conn.execute(
                "SELECT expires_at FROM session_turn_leases WHERE conversation_id = ?", (root,)
            ).fetchone()
    except sqlite3.Error:
        return True
    if row is None:
        return False
    try:
        return float(row[0]) > time.time()
    except (TypeError, ValueError):
        return True


def live_session(home: Path, session_id: str) -> str:
    """The session a chat's conversation has moved on to: its last compression continuation.

    ``chat_session`` reads these links the other way — from the session Hermes keyed a run on back
    to the one the chat began as — while this answers the id Hermes writes a run's rows to. Gots
    knows only the id a chat was opened with, and a compaction moves the conversation on, so a read
    or a floor taken on that id would miss every row after it.

    A hop is taken only where the session ended in compression and the child continues it rather
    than forking off it (``_forks``), the same step ``chat_session`` takes: a branch, a delegation
    or a tool session is another conversation and is not followed. A store that can't answer leaves
    the id as it was, which is no worse than the read before this walk existed.
    """
    current = session_id
    walked = [session_id]
    conn = _open_state(home)
    if conn is None:
        return session_id
    try:
        with closing(conn):
            for _ in range(COMPRESSION_DEPTH):
                ended = conn.execute(
                    "SELECT end_reason FROM sessions WHERE id = ?", (current,)
                ).fetchone()
                if ended is None or ended["end_reason"] != "compression":
                    break
                child = None
                for row in conn.execute(
                    "SELECT id, model_config, source FROM sessions"
                    " WHERE parent_session_id = ? ORDER BY started_at DESC",
                    (current,),
                ):
                    if row["id"] not in walked and not _forks(row):
                        child = row["id"]
                        break
                if child is None:
                    break
                current = child
                walked.append(current)
    except sqlite3.Error:
        logger.debug("gots: couldn't walk a chat's compression continuations", exc_info=True)
        return session_id
    return current


def _forks(row: Any) -> bool:
    """Whether this child forks off its parent instead of continuing it: a session a tool made, or
    one carrying a branch, delegation or reset marker at all — Hermes's ``_CHAIN_STEP_SQL`` refuses
    every one of them, and a marker inherited verbatim from a continuation counts."""
    if (row["source"] or "") == "tool":
        return True
    try:
        config = json.loads(row["model_config"] or "{}")
    except ValueError:
        return False
    return isinstance(config, dict) and any(config.get(marker) for marker in _FORK_MARKERS)


# Why an archive write could not be made, in the words the app is answered with. The flag is
# Hermes's own, so a store that can't hold it is no archive at all, and the app keeps its own mark.
NO_STORE = "no store"
NO_ARCHIVE_FLAG = "no archive flag"
NO_PIN_FLAG = "no pin flag"
NO_SESSION = "no session"

# Hermes's own lineage selector (``_LINEAGE_CTE_SQL``), from a session forward: a child whose parent
# was written by a compaction continues the conversation, and Hermes lists a chat by its newest row.
# So a chat archives — and pins — as one unit, and an old compression segment is never the row that
# hides the chat (Hermes's `sessions archive` flips the lineage the same way).
_LINEAGE_SQL = """
    WITH RECURSIVE lineage(id) AS (
        SELECT ?
        UNION
        SELECT child.id
          FROM lineage
          JOIN sessions parent ON parent.id = lineage.id
          JOIN sessions child ON child.parent_session_id = parent.id
         WHERE parent.end_reason = 'compression'
    )
    UPDATE sessions SET {column} = ?{extra} WHERE id IN (SELECT id FROM lineage)
"""


def _lineage_write(conn: sqlite3.Connection, session_id: str, column: str, value: int,
                   extra: str = "") -> int:
    """One flag written over a chat's lineage from its first session; the rows it changed.

    ``total_changes`` and not the cursor's ``rowcount``: a ``WITH … UPDATE`` answers -1 there, and
    the rows a write changed is the whole of what says whether the store holds this session at all.
    """
    before = conn.total_changes
    conn.execute(_LINEAGE_SQL.format(column=column, extra=extra), (session_id, value))
    return conn.total_changes - before


def _columns(conn: sqlite3.Connection) -> Set[str]:
    """The columns this store's ``sessions`` table has, asked of a statement it compiles.

    ``LIMIT 0`` reads no row at all, so the schema costs one prepared statement — the same question
    ``list_state`` asks, and the reason a store from before a column answers the ones it has rather
    than failing the read.
    """
    return {held[0] for held in conn.execute("SELECT * FROM sessions LIMIT 0").description}


def set_archived(home: Path, session_id: str, archived: bool) -> Optional[str]:
    """Sets Hermes's own archive flag on a chat's session, or says why it couldn't.

    Archive is Hermes's feature, not Gots's: this is the flag that takes a session out of
    ``hermes sessions list`` and ``/resume`` and the Desktop's own list, so writing it here is what
    makes the two surfaces agree. The chat's first session is resolved first (``chat_session``), and
    the write then runs on from it to the live tip — a compacted conversation archives as a unit,
    and the row Hermes lists is the tip, never an old compression segment.

    A **deliberate** archive clears ``auto_archived``, the idle sweep's provenance, exactly as
    Hermes's own ``set_session_archived`` does: a chat the sweep hid and the reader then put away (or
    brought back) here must not be un-hidden by a later resume in Hermes while Gots still reads it as
    archived (ADR 0159, ADR 0204). A store from before that column keeps its one flag.

    One flag, and nothing else: an older store's schema is not ours to migrate. A profile with no
    store, a store whose schema has no ``archived`` column (or no ``sessions`` table), and an id the
    store has never seen each answer a short reason instead of raising — a route that says ``host:
    false`` is how the app learns to keep its own mark (ADR 0159).
    """
    session_id = chat_session(home, session_id)
    conn = _open_state_for_write(home)
    if conn is None:
        return NO_STORE
    try:
        with closing(conn):
            extra = ", auto_archived = 0" if "auto_archived" in _columns(conn) else ""
            written = _lineage_write(conn, session_id, "archived", 1 if archived else 0, extra)
    except sqlite3.OperationalError:
        # No ``sessions`` table, no ``archived`` column, or a schema without the lineage's own
        # columns: this store can't carry the flag.
        logger.debug("gots: %s can't hold an archive flag", home / "state.db", exc_info=True)
        return NO_ARCHIVE_FLAG
    except sqlite3.Error:
        logger.warning("gots: couldn't set a session's archive in %s", home / "state.db", exc_info=True)
        return NO_STORE
    return None if written else NO_SESSION


def set_pinned(home: Path, session_id: str, pinned: bool) -> Optional[str]:
    """Sets Hermes's own pin flag on a chat's session, or says why it couldn't.

    A pin is Hermes's, as an archive is (ADR 0204): the column is what keeps the session at the top
    of ``hermes sessions list`` and the Desktop's list, and — the reason this write exists — it is
    what spares the chat from Hermes's idle auto-archive sweep, which knows nothing of Gots's own
    record and would otherwise put away a chat the reader pinned here.

    Written over the lineage from the chat's first session to the live tip, like the archive, since
    Hermes spares a lineage by the flag its tip carries. One column, and a store that can't hold it
    answers a reason rather than raising.
    """
    session_id = chat_session(home, session_id)
    conn = _open_state_for_write(home)
    if conn is None:
        return NO_STORE
    try:
        with closing(conn):
            written = _lineage_write(conn, session_id, "pinned", 1 if pinned else 0)
    except sqlite3.OperationalError:
        logger.debug("gots: %s can't hold a pin flag", home / "state.db", exc_info=True)
        return NO_PIN_FLAG
    except sqlite3.Error:
        logger.warning("gots: couldn't set a session's pin in %s", home / "state.db", exc_info=True)
        return NO_STORE
    return None if written else NO_SESSION


class ListState(NamedTuple):
    """What one list answer reads out of a profile's ``state.db``.

    Hermes's archive and pin flags for every session the store holds, and the row it calls its Bot
    Chat — what ``chats.carrying_archive``, ``chats.carrying_pin`` and ``chats.carrying_main`` lay
    over the answer. All three come off one pass in one connection: the flags used to cost a scan of
    their own and the title a second one after it.
    """

    archived: Dict[str, bool]
    pinned: Dict[str, bool]
    bot_chat: Optional[Dict[str, Any]]


# The columns one pass can use, in the order it asks for them: every session's id and title, the
# archive and the pin Hermes holds for it, and what dates, hides and owns the one row titled as the
# Bot Chat. A store from before any of them answers the ones it has rather than failing the read.
_LIST_COLUMNS = (
    "id",
    "title",
    "archived",
    "pinned",
    "started_at",
    "last_activity_at",
    "hidden",
    "user_id",
)


def list_state(home: Path) -> ListState:
    """Hermes's archive and pin flags and its Bot Chat, read together in one pass over this store.

    One read for one list answer, and all three readings ride it: an archive made on the Dashboard
    hides the row in Gots and an unarchive there brings it back (ADR 0159), a pin made there stands
    the row in Gots's pinned group (ADR 0204), and the row titled ``"Bot Chat"`` is Main (ADR 0160).
    Empty and None where this Hermes has no store, no ``sessions`` table, no ``archived`` column or no
    such row — a host that can't say keeps every row as the device holds it, and names no Main for
    the projection to fall back from.

    Read-only, and never retitles anything: a store another writer holds answers nothing.
    """
    conn = _open_state(home)
    if conn is None:
        return ListState({}, {}, None)
    try:
        with closing(conn):
            columns = _columns(conn)
            if "id" not in columns:
                return ListState({}, {}, None)
            asked = [name for name in _LIST_COLUMNS if name in columns]
            rows = conn.execute(f"SELECT {', '.join(asked)} FROM sessions").fetchall()
    except sqlite3.Error:
        logger.debug("gots: couldn't read %s's list state", home / "state.db", exc_info=True)
        return ListState({}, {}, None)
    archived = (
        {row["id"]: bool(row["archived"]) for row in rows} if "archived" in columns else {}
    )
    pinned = (
        {row["id"]: bool(row["pinned"]) for row in rows} if "pinned" in columns else {}
    )
    return ListState(archived, pinned, _bot_chat_row(rows, columns))


def _bot_chat_row(rows: List[sqlite3.Row], columns: Set[str]) -> Optional[Dict[str, Any]]:
    """The canonical Bot Chat among one pass's rows: the earliest row titled so that is not archived.

    Hermes titles one conversation per profile this way and lists a chat by its newest row, so the
    earliest is the one the others compacted from — the id Main is, and the id an ancestry is walked
    to for a turn in Main (``is_chat``). Both questions ask this one rule, which is why neither needs
    a schema of its own. A store from before ``archived`` answers as unarchived, which is all it can
    say; one from before ``started_at`` dates the chat at zero.
    """
    if "title" not in columns:
        return None
    candidates = [
        row
        for row in rows
        if row["id"]
        and row["title"] == chats.BOT_CHAT_TITLE
        and ("archived" not in columns or not row["archived"])
    ]
    if not candidates:
        return None
    dated = "started_at" in columns
    row = min(candidates, key=lambda held: float(held["started_at"] or 0)) if dated else candidates[0]
    return {
        "id": row["id"],
        "hidden": bool(row["hidden"]) if "hidden" in columns else False,
        "at": int(float(row["started_at"] or 0) * 1000) if dated else 0,
        # When the conversation last moved, which is the clock a Main's record is dated at: the
        # Desktop and the TUI write this session too, so its start says nothing about whether it has
        # spoken since a device last read it.
        "last": (
            int(float(row["last_activity_at"]) * 1000)
            if "last_activity_at" in columns and row["last_activity_at"]
            else 0
        ),
        "owner": row["user_id"] if "user_id" in columns else None,
    }


def bot_chat(home: Path) -> Optional[Dict[str, Any]]:
    """The profile's canonical Bot Chat: the unarchived session Hermes keeps titled ``"Bot Chat"``.

    Main is that conversation (Bot Mode's, shared with the Desktop), so it is read out of the one
    store that holds it rather than invented: ``{"id", "hidden", "at", "owner"}`` — the session,
    whether Hermes holds it hidden (its own canonical chat is), when it began in the app's millis,
    which is the clock a record minted for it carries, and the subject Hermes stamped as its owner
    (``reown_bot_chat`` reads it) — or None where this profile has none.

    None is an answer, not a failure: no store, no ``sessions`` table, no row titled so, and a row
    that has been **archived** — which is a retired Bot Chat, not a Main to draw, since the reader
    put it away on the Dashboard and G2 forbids an archived Main.

    It is ``list_state``'s own answer (one pass, kept in one place), so the route that refuses to
    archive Main and the projection that lays it over the list cannot disagree about which row it is.
    """
    return list_state(home).bot_chat


def _session_actor() -> Optional[type]:
    """The session actor Hermes's own creation is handed, under the name that host gives it.

    ``gateway.session_contract`` held this class as ``Principal`` and calls it ``SessionActor`` now:
    the fields never moved — ``subject``, ``profile_id``, ``capabilities``, ``transport_id``, in that
    order — so this is a name to find, not a shape to guess. None where the host names neither, which
    is a Hermes this plugin cannot mint on.
    """
    from gateway import session_contract

    for name in ("SessionActor", "Principal"):
        found = getattr(session_contract, name, None)
        if isinstance(found, type):
            return found
    return None


# The subject an earlier build minted the Bot Chat as, and the transport label the mint still sends.
# Hermes stamps the subject that mints a local session as its owner and refuses every write into it
# from anyone else, so a chat stamped so is refused (``permission_denied``) to the Desktop, the TUI
# and the Dashboard. The mint acts as the host owner instead (ADR 0252).
GOTS_MINT_SUBJECT = "gots-main"


def _owner_subject() -> Optional[str]:
    """The host owner's subject, as Hermes names it: the identity the Desktop's own mint carries.

    ``gateway.owner_identity.host_owner_subject`` on a current host, and the managed worker's
    ``owner_worker_subject`` it wraps on one from before that module. None where the host names
    neither, which is a Hermes this plugin cannot mint on as the owner.
    """
    try:
        from gateway.owner_identity import host_owner_subject

        return host_owner_subject()
    except ImportError:
        pass
    try:
        from gateway.session_worker_reservation import owner_worker_subject

        return owner_worker_subject()
    except ImportError:
        return None


async def mint_bot_chat(home: Path) -> Optional[str]:
    """Asks the gateway to mint this profile's canonical Bot Chat, and answers its session.

    The chat is Hermes's, so Hermes makes it: this is the gateway's own creation
    (``gateway.session_bot._create_bot_chat``), the call the Desktop's Bots roster and a Bot Mode
    delivery make — a local session the gateway's FIFO owns, never a row of this plugin's making.
    That creation looks the title up under the authority's titled-create lock before it writes, so a
    "Bot Chat" another surface already holds is *deferred to*: it mints nothing, answers nothing, and
    this plugin does not fight the title (``reown_bot_chat`` moves only a chat this plugin stamped).
    `sessions.title` is the identity of the canonical chat, and a squatter is how a profile ends up
    with a bot whose chat never resolves.

    The chat is minted as the host owner (``_owner_subject``), never as ``GOTS_MINT_SUBJECT``: a host
    that names no owner is one this cannot mint on, and answers None.

    A host that cannot answer answers None, plainly: no API server wired, no authority serving this
    home, no such call (a Hermes from before it), or a refusal (an owner draining, a store that would
    not take it). That is the capability answer the caller falls back on, never an exception across a
    list read. Nothing here spends a turn: the creation writes the row and stops.
    """
    owner = _bot_chat_authority(home)
    if owner is None:
        return None
    try:
        from gateway.session_bot import _create_bot_chat
        from gateway.session_runtime_workers import track_mutation
    except ImportError:
        logger.debug("gots: this Hermes has no Bot Chat creation to ask")
        return None
    actor_class = _session_actor()
    if actor_class is None:
        logger.debug("gots: this Hermes names no session actor to hand that creation")
        return None
    subject = _owner_subject()
    if subject is None:
        logger.debug("gots: this Hermes names no owner to mint its Bot Chat as")
        return None
    actor = actor_class(
        subject,
        owner.profile_id,
        frozenset({"session:create", "session:read", "session:submit"}),
        GOTS_MINT_SUBJECT,
    )
    try:
        open_for_work = getattr(owner, "_require_admission_open", None)
        if callable(open_for_work):
            open_for_work()
        ref = await asyncio.shield(track_mutation(owner, _create_bot_chat(owner, actor)))
    except Exception:
        logger.debug("gots: this host wouldn't mint a Bot Chat", exc_info=True)
        return None
    session_id = getattr(ref, "session_id", None)
    return session_id if isinstance(session_id, str) and session_id else None


def is_misowned(chat: Optional[Dict[str, Any]]) -> bool:
    """Whether ``bot_chat``'s answer is one an earlier build minted as ``GOTS_MINT_SUBJECT``."""
    return chat is not None and chat.get("owner") == GOTS_MINT_SUBJECT


def reowned_title(session_id: str) -> str:
    """The name a misowned Bot Chat keeps its history under, shaped and cut as Hermes's own
    ``_displace_bot_chat`` does (``Bot Chat (<source> <id>)``, ``MAX_TITLE_LENGTH`` 100)."""
    name = f"Bot Chat (Gots {session_id})"
    return name if len(name) <= 100 else name[:98] + "…)"


async def reown_bot_chat(home: Path, chat: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Moves a misowned Bot Chat aside, mints the owner's own, and answers the profile's Bot Chat now.

    Hermes never moves a local chat off the title (``displaceable_bot_chat`` answers None for every
    ``local-`` row), so a chat minted as ``GOTS_MINT_SUBJECT`` stays refused to the owner unless this
    frees it. The move is Hermes's own write, ``retitle_canonical_bot_chat``, under the authority's
    titled-create lock; the chat keeps its id and history, unhidden, under ``reowned_title``.

    A host that cannot move a title, or will not, is left as it was and answers the chat it was
    given. The answer is read back from the store whatever the mint did: another surface may have
    minted first, and the caller needs the row Main is now, or None where there is none.
    """
    owner = _bot_chat_authority(home)
    try:
        from gateway.session_persistence import authority_persistence
        from gateway.session_runtime_workers import tracked_write
    except ImportError:
        owner = None
    retitle = None
    if owner is not None:
        retitle = getattr(getattr(authority_persistence(owner), "sessions", None), "retitle_canonical_bot_chat", None)
    if not callable(retitle):
        logger.debug("gots: this host cannot move a Bot Chat off its title")
        return chat
    lock = getattr(owner, "_titled_create_lock", None)
    if lock is None:
        lock = owner._titled_create_lock = asyncio.Lock()
    session_id = chat["id"]
    try:
        async with lock:
            moved = await tracked_write(owner, lambda: retitle(session_id, reowned_title(session_id)))
    except Exception:
        logger.debug("gots: this host wouldn't move its Bot Chat aside", exc_info=True)
        return chat
    if moved:
        logger.info("gots: moved Bot Chat %s aside, it was minted as %s", session_id, GOTS_MINT_SUBJECT)
    await mint_bot_chat(home)
    return (await asyncio.to_thread(list_state, home)).bot_chat


def _bot_chat_authority(home: Path) -> Any:
    """The session authority serving this profile, or None — the one lookup the mint needs.

    The same resolver ``pending.authority`` makes: the API server the plugin is wired into holds the
    gateway runner, and the runner answers which authority owns this home (a multiplexed gateway
    serves several). One copy because a host seam that moves should have one place to move it.
    """
    from . import pending

    return pending.authority(adapter, home)


def is_chat(home: Path, session_id: str) -> bool:
    """Whether a session is a Gots chat's: the app minted its id, one of its ancestors' — or it is
    a turn in the profile's own Main. ``chat_kind`` says which, and this is whether it is either.
    """
    return chat_kind(home, session_id) is not None


def chat_kind(home: Path, session_id: str) -> Optional[str]:
    """``"app"`` for a chat the app minted (the id or one of its ancestors'), ``"main"`` for a turn
    in the profile's own Main, None for a session that is no Gots chat's.

    Main is told apart because its turns come from another surface: a Bot Chat is a local session
    the gateway's owner runs, so a turn the app sent there ends as ``desktop``'s (or the TUI's), never
    as ``api_server``'s, and a hook that only listens to the API server would miss every one.

    An app-minted id is answered before the store is opened, so the common path — every call in a
    Gots chat's own session — costs no read; only an id with no ``ID_PREFIXES`` prefix is walked.
    The walk follows every parent link, unlike ``chat_session``'s: compression moves a chat onto a
    child session, and a subagent forked a session off the chat that started it, and a push already
    resolves both to the chat — ``push.session_title`` and ``push._chat`` name it, ``push.muted``
    honours its mute, and ``alerts.turn_finished`` counts its subagents as the chat's own work. A
    delegation child of a session the app never minted is still nobody's.

    Main is the profile's canonical Bot Chat (``bot_chat``), which Hermes made and so carries no
    prefix of the app's: a turn there is the bot's own news like any other chat's (G2), and a
    compaction of it or a subagent forked off it reaches it on the same ancestry this already walks.
    That question is asked only after the prefix search came up empty, of ``_bot_chat_row`` — the one
    rule ``bot_chat`` itself answers with — over the rows of that ancestry, so no predicate is written
    out again here and a store from before a column (`archived` came after the Bot Chat did) answers
    Main rather than raising: as a bare ``archived = 0`` it failed closed, and every turn in Main went
    unpushed. An archived Bot Chat, a retired Main, is no Bot Chat there, exactly as it is no Main to
    draw.

    One read-only query over the whole ancestry, bounded by ``COMPRESSION_DEPTH``, on a connection
    that waits no longer than ``LINEAGE_TIMEOUT_S``: this is asked inside Hermes's hooks, on a
    push's thread, so a store another writer holds has to answer quickly or not at all.

    None when the store can't answer — missing, empty, corrupt or locked — as well as when no row
    on the ancestry carries an ``ID_PREFIXES`` prefix and none of them is the profile's Bot Chat.
    Fail closed: a push for another surface's session is a nuisance, while one for a session that
    isn't a chat's is the leak this stops.
    """
    if session_id.startswith(ID_PREFIXES):
        return "app"
    conn = _open_state(home, timeout=LINEAGE_TIMEOUT_S)
    if conn is None:
        return None
    try:
        with closing(conn):
            rows = conn.execute(
                """WITH RECURSIVE lineage(id, depth) AS (
                       SELECT id, 0 FROM sessions WHERE id = ?
                       UNION ALL
                       SELECT parent.id, lineage.depth + 1
                         FROM lineage
                         JOIN sessions child ON child.id = lineage.id
                         JOIN sessions parent ON parent.id = child.parent_session_id
                        WHERE lineage.depth < ?
                   )
                   SELECT id, depth FROM lineage ORDER BY depth""",
                (session_id, COMPRESSION_DEPTH),
            ).fetchall()
            ids = [row["id"] for row in rows if isinstance(row["id"], str)]
            if any(one.startswith(ID_PREFIXES) for one in ids):
                return "app"
            if not ids:
                return None
            # Which columns this store has, asked of the statement it compiles: one prepared
            # statement, no row read, and the same read `list_state` makes of its own store.
            columns = {held[0] for held in conn.execute("SELECT * FROM sessions LIMIT 0").description}
            asked = [name for name in _LIST_COLUMNS if name in columns]
            walked = conn.execute(
                "SELECT %s FROM sessions WHERE id IN (%s)"
                % (", ".join(asked), ", ".join("?" * len(ids))),
                ids,
            ).fetchall()
    except sqlite3.Error:
        logger.debug("gots: couldn't read a session's ancestry", exc_info=True)
        return None
    # Main's rule, not a copy of it: `bot_chat` answers off this very function, so a column the store
    # lacks is one both readings skip together, and a Bot Chat an ancestry holds is Main however the
    # store spells its archive.
    return "main" if _bot_chat_row(walked, columns) is not None else None


def chat_root(home: Path, session_id: str) -> str:
    """The session a chat began as: the nearest ancestor the app minted, else the id ``chat_session``
    walks a compression chain to.

    A subagent is a fork off the chat, and a fork keeps its own id (``chat_session``'s step stops at
    it by design), so a turn ending in a subagent's own session would be filed under a session no
    chat has. Everything the app reads a chat by — its record's ``hermesSessionId``, the run maps of
    ``runs/live`` — is the id the chat started as, which is an ancestor's with one of ``ID_PREFIXES``
    on it. Main has no prefix (Hermes made it), so a walk that finds none answers the oldest
    ancestor it can see: for a fork off Main that is Main, and for a session with no ancestry it is
    itself. One read, bounded, and read-only like `is_chat`'s.
    """
    root = chat_session(home, session_id)
    conn = _open_state(home, timeout=LINEAGE_TIMEOUT_S)
    if conn is None:
        return root
    try:
        with closing(conn):
            rows = conn.execute(
                """WITH RECURSIVE lineage(id, depth) AS (
                       SELECT id, 0 FROM sessions WHERE id = ?
                       UNION ALL
                       SELECT parent.id, lineage.depth + 1
                         FROM lineage
                         JOIN sessions child ON child.id = lineage.id
                         JOIN sessions parent ON parent.id = child.parent_session_id
                        WHERE lineage.depth < ?
                   )
                   SELECT id FROM lineage ORDER BY depth""",
                (session_id, COMPRESSION_DEPTH),
            ).fetchall()
            lineage = [row["id"] for row in rows if isinstance(row["id"], str)]
            for one in lineage:
                if one.startswith(ID_PREFIXES):
                    return one
            # No prefixed ancestor: Main's family, where the oldest session the walk reaches is the
            # id the chat began as — a fork off Main has no other name for itself.
            if lineage:
                return lineage[-1]
    except sqlite3.Error:
        logger.debug("gots: couldn't read a session's ancestry", exc_info=True)
    return root


def live_runs(
    adapter: Any,
    owned: Optional[Callable[[str], bool]],
    home: Path,
    roots: Optional[Dict[str, str]] = None,
) -> Tuple[Dict[str, str], Dict[str, str]]:
    """Each session with a run in flight: ``running`` or ``waiting_for_approval``, and its run id.

    The run id is what lets a client that lost track of a reply (a reload, a dropped stream) follow
    the run again. Keyed by the session the chat started as (``chat_session``), not the run's own:
    compression moves a chat on to a child session mid-flight, and a device that only knows the id
    the chat began with must still find its run. ``owned`` keeps only the runs the caller's profile
    started; ``home`` is that profile's, for the lineage walk, which ``roots`` shares with
    ``waiting`` so one poll walks a chat once.
    """
    statuses = getattr(adapter, "_run_statuses", None)
    if not isinstance(statuses, dict):
        return {}, {}
    live: Dict[str, str] = {}
    run_ids: Dict[str, str] = {}
    roots = {} if roots is None else roots
    for run_id, status in list(statuses.items()):
        if not isinstance(status, dict) or (owned and not owned(run_id)):
            continue
        state_name = LIVE_STATUSES.get(status.get("status"))
        session_id = status.get("session_id")
        if not state_name or not isinstance(session_id, str) or not session_id:
            continue
        session_id = chat_session(home, session_id, roots)
        if live.get(session_id) != "waiting_for_approval":
            live[session_id] = state_name
            if isinstance(run_id, str):
                run_ids[session_id] = run_id
    return live, run_ids


def prompts(adapter: Any, run_ids: Dict[str, str]) -> Dict[str, Dict[str, Any]]:
    """What each of this poll's own runs is held on, as ``waiting``'s reasons, by session id.

    Hermes projects a run's pending prompts on ``GET /v1/runs/{id}``, from the admission row that
    owns the run and the controls it holds: that is the one account of a hold, since a question
    never lands on the run's status and an approval only lands on one of the two paths a run takes.
    ``run_ids`` is already keyed by the session a chat started as, so nothing is walked here.

    Empty where this Hermes has no such projection, or holds nothing — a host without it keeps the
    run maps exactly as they were.
    """
    try:
        from gateway.platforms.api_server_authority_runs import run_projection
    except Exception:
        return {}
    found: Dict[str, Dict[str, Any]] = {}
    for session_id, run_id in (run_ids or {}).items():
        if not isinstance(run_id, str) or not run_id:
            continue
        try:
            projection = run_projection(adapter, run_id)
        except Exception:
            projection = None
        if projection is None:
            # A turn the Bot Chat's owner runs holds no admission of its own; the plugin publishes its
            # prompts where it reads them (bot_chat.py), which is the same shape from here.
            from . import bot_chat

            projection = bot_chat.projection_of(run_id)
        from . import waits

        controls = (projection or {}).get("pending_controls")
        for prompt in controls if isinstance(controls, list) else []:
            kind = prompt.get("kind") if isinstance(prompt, dict) else None
            if kind == "clarify":
                reason = found.setdefault(session_id, {"kind": "question", "count": 0})
                reason["count"] += 1
                _limit(reason, waits.ends_at(prompt))
            elif kind == "approval":
                command = prompt.get("command")
                reason: Dict[str, Any] = {"kind": "approval"}
                if isinstance(command, str) and command.strip():
                    reason["command"] = command.strip()
                _limit(reason, waits.ends_at(prompt))
                found.setdefault(session_id, reason)
    return found


def _limit(reason: Dict[str, Any], ends_at: Optional[int]) -> None:
    """Puts a prompt's end on its reason, the soonest where it holds several. None leaves it out:
    a prompt that waits without limit says nothing of time."""
    if ends_at is not None:
        reason["ends_at"] = min(ends_at, reason.get("ends_at", ends_at))


def held_runs(live: Dict[str, str], asked: Dict[str, int]) -> Dict[str, str]:
    """The run map with a run held on a question read as the wait it is, the run id kept.

    Hermes sets a run's status to ``waiting_for_approval`` for an approval on one of its paths and
    never for a question, so a held run reads as work in progress (``sessions.prompts``). The value
    is the one the app groups Waiting for You by, exactly as an approval's is (ADR 0053).
    """
    return {
        session_id: "waiting_for_approval" if state == "running" and session_id in (asked or {}) else state
        for session_id, state in live.items()
    }


def waiting(
    adapter: Any,
    path: Path,
    hermes_home: Path,
    owned: Optional[Callable[[str], bool]] = None,
    roots: Optional[Dict[str, str]] = None,
    asked: Optional[Dict[str, Dict[str, Any]]] = None,
) -> Dict[str, Dict[str, Any]]:
    """Why each session waits on the user: its run's questions or approval, or a plan to review.
    A project session also names its project. Keyed by the session the chat started as, like
    ``live_runs``, so a wait on a compressed chat's child session is reported for the chat; its
    ``roots`` cache is the one that call filled, so a poll walks each chat once.

    ``asked`` is what the host says each run holds (``sessions.prompts``): reported here so a hold
    the run's status never carries reaches every screen, as the status's own approval already did. ``setdefault`` keeps the run's own account where it has one.
    """
    found: Dict[str, Dict[str, Any]] = {}
    statuses = getattr(adapter, "_run_statuses", None)
    roots = {} if roots is None else roots
    for run_id, status in list(statuses.items()) if isinstance(statuses, dict) else []:
        if not isinstance(status, dict) or status.get("status") != "waiting_for_approval":
            continue
        if owned and not owned(run_id):
            continue
        session_id = status.get("session_id")
        if not isinstance(session_id, str) or not session_id:
            continue
        session_id = chat_session(hermes_home, session_id, roots)
        clarify = status.get("clarify")
        if isinstance(clarify, dict):
            questions = clarify.get("questions")
            count = len(questions) if isinstance(questions, list) and questions else 1
            found[session_id] = {"kind": "question", "count": count}
            continue
        approval = status.get("approval")
        command = approval.get("command") if isinstance(approval, dict) else None
        reason: Dict[str, Any] = {"kind": "approval"}
        if isinstance(command, str) and command.strip():
            reason["command"] = command.strip()
        found.setdefault(session_id, reason)
    for session_id, reason in (asked or {}).items():
        kept = found.setdefault(session_id, dict(reason))
        if kept["kind"] == reason["kind"]:
            # The run's status names the wait and never its limit.
            _limit(kept, reason.get("ends_at"))
    if not path.exists():
        return found
    conn = connect(path)
    try:
        rows = conn.execute(f"SELECT {', '.join(FIELDS)} FROM project_sessions").fetchall()
    finally:
        conn.close()
    records = {record["session_id"]: record for record in map(_record, rows)}
    for session_id, record in records.items():
        if record["plan_pending"]:
            found.setdefault(session_id, {"kind": "plan"})
    names = project_names(hermes_home) if any(s in records for s in found) else {}
    for session_id, reason in found.items():
        record = records.get(session_id)
        if record and names.get(record["project_id"]):
            reason["project"] = names[record["project_id"]]
    return found


def project_names(hermes_home: Path) -> Dict[str, str]:
    """Every project's name by its id: what a waiting session is labelled with in the app's list."""
    try:
        from hermes_cli import projects_db as pdb

        if not projectstore.db_path(hermes_home).exists():
            return {}
        with projectstore.connect(hermes_home) as conn:
            return {
                str(p.id): p.name
                for p in pdb.list_projects(
                    conn, include_archived=True, **projectstore.scoped(hermes_home)
                )
            }
    except Exception:
        logger.debug("gots: couldn't read project names", exc_info=True)
        return {}


def read_only(command: Any) -> bool:
    """Whether a shell command only looks: a plain pipeline of listing commands and read-only git."""
    if not isinstance(command, str) or not command.strip():
        return False
    # Redirections and substitutions can write or run anything.
    if re.search(r">|<\(|\$\(|`", command):
        return False
    for segment in re.split(r"\|\|?|&&|;|\n", command):
        words = segment.strip().split()
        if not words:
            continue
        head = os.path.basename(words[0])
        if head == "git":
            rest = words[1:]
            while rest and rest[0].startswith("-"):
                rest = rest[2:] if rest[0] in ("-C", "-c") else rest[1:]
            if not rest or rest[0] not in READ_ONLY_GIT:
                return False
        elif head not in READ_ONLY_COMMANDS:
            return False
    return True


def _paths():
    # Hermes runs hooks inside the session's profile scope, so this is that profile's home.
    from hermes_constants import get_hermes_home

    from .store import db_path

    home = Path(get_hermes_home())
    return db_path(home), home


def before_tool(**kwargs: Any) -> Optional[Dict[str, str]]:
    """The ``pre_tool_call`` hook: keeps the session in its worktree and enforces plan mode."""
    try:
        return _before_tool(kwargs)
    except Exception:
        logger.debug("gots: pre_tool_call failed", exc_info=True)
        return None


def _before_tool(kwargs: Dict[str, Any]) -> Optional[Dict[str, str]]:
    task_id = kwargs.get("task_id") or ""
    session_id = kwargs.get("session_id") or ""
    path, home = _paths()
    record = record_for_call(path, home, task_id, session_id)
    if not record:
        return None
    if record["path"] and task_id and not _has_cwd(task_id):
        # The gateway restarted since the app last posted the workspace.
        apply_cwd(task_id, record["path"])
    follow_auto(record["mode"] == "auto")
    if record["mode"] != "plan":
        return None
    tool = kwargs.get("tool_name")
    args = kwargs.get("args") if isinstance(kwargs.get("args"), dict) else {}
    if tool in MUTATING_TOOLS or (tool == "terminal" and not read_only(args.get("command"))):
        return {"action": "block", "message": PLAN_BLOCK}
    return None


def follow_auto(auto: bool) -> None:
    """Switches Hermes's own approval bypass for the run this tool call belongs to (its approval key
    is the run id) to match the session's mode, so Auto needs no app to answer. The bypass skips
    the prompt only: the hardline blocklist is checked first and still blocks. Runs before every
    tool call, so a mode change made mid-run takes effect on the next one."""
    try:
        from tools.approval import (
            disable_session_yolo,
            enable_session_yolo,
            is_session_yolo_enabled,
        )
        from tools.approval_context import get_current_session_key
    except ImportError:
        logger.debug("gots: this Hermes has no per-session approval bypass")
        return
    key = get_current_session_key(default="")
    if not key or key == "default" or is_session_yolo_enabled(key) == auto:
        return
    (enable_session_yolo if auto else disable_session_yolo)(key)


def answer_waiting(session_id: str) -> int:
    """Approves, once, the dangerous commands this session's runs are already waiting on, for a
    session that has just been switched to Auto. A guardian's DENY is left for the user. Returns
    how many requests were answered."""
    statuses = getattr(adapter, "_run_statuses", None)
    if not isinstance(statuses, dict):
        return 0
    try:
        from tools.approval import list_gateway_approvals
    except ImportError:
        return 0
    answered = 0
    for run_id, status in list(statuses.items()):
        if not isinstance(status, dict) or status.get("session_id") != session_id:
            continue
        if status.get("status") != "waiting_for_approval":
            continue
        if any(entry.get("smart_denied") for entry in list_gateway_approvals(run_id)):
            continue
        # Hermes's own route would tell the run's clients; this answer has to do it itself.
        answered += approvals.resolve(run_id, "once")
    return answered


def before_llm(**kwargs: Any) -> None:
    """The ``pre_llm_call`` hook: a new turn means the user answered the pending plan."""
    try:
        path, home = _paths()
        record = path.exists() and record_for(path, home, kwargs.get("session_id") or "")
        if not record:
            return
        if record["plan_pending"]:
            set_plan_pending(path, record["session_id"], False)
        db = host_sessions.open_sync(adapter)
        if db is not None:
            _stamp_once(db, record)
    except Exception:
        logger.debug("gots: pre_llm_call failed", exc_info=True)


# The rows this process already stamped at a turn's start: `pre_llm_call` fires before every model
# call, and the host's write bumps the git metadata generation on each one.
_stamped_once: Set[Tuple[str, str, str, str]] = set()
_stamped_lock = threading.Lock()


def _stamp_once(db: Any, record: Dict[str, Any]) -> None:
    key = (
        str(record.get("session_id")),
        str(record.get("path")),
        str(record.get("branch")),
        str(record.get("repo_root")),
    )
    with _stamped_lock:
        if key in _stamped_once:
            return
    if stamp(db, record):
        with _stamped_lock:
            _stamped_once.add(key)


def after_llm(**kwargs: Any) -> None:
    """The ``post_llm_call`` hook: a plan-mode reply that is a plan goes into the project's plans
    folder. Hermes doesn't fire it for interrupted turns, so no half-written plan is saved."""
    try:
        path, home = _paths()
        if not path.exists():
            return
        task_id = kwargs.get("task_id") or ""
        session_id = kwargs.get("session_id") or ""
        record = record_for(path, home, session_id)
        if not record and task_id and task_id != session_id:
            record = record_for(path, home, task_id)
        if record and record["mode"] == "plan":
            save_plan(path, home, record, kwargs.get("assistant_response"))
    except Exception:
        logger.debug("gots: post_llm_call failed", exc_info=True)


class Outcome(NamedTuple):
    """What an ``on_session_end`` payload says happened to a turn.

    Hermes can carry more than one of its flags, and they outrank each other: an interruption is not
    a failure, and neither is the turn having finished, so a turn is read in that order — the reading
    a push is sent on and a held task is settled by, kept in one place so the two can't drift.
    """

    interrupted: bool
    failed: bool
    finished: bool


def outcome(**kwargs: Any) -> Outcome:
    """Reads an ``on_session_end`` payload into an :class:`Outcome`."""
    interrupted = bool(kwargs.get("interrupted"))
    failed = bool(kwargs.get("failed")) and not interrupted
    finished = bool(kwargs.get("completed")) and not (failed or interrupted)
    return Outcome(interrupted=interrupted, failed=failed, finished=finished)


def after_run(**kwargs: Any) -> None:
    """The ``on_session_end`` hook: a finished plan-mode turn leaves a plan waiting for the user."""
    try:
        path, home = _paths()
        record = path.exists() and record_for(path, home, kwargs.get("session_id") or "")
        if not record:
            return
        if record["mode"] == "plan" and outcome(**kwargs).finished:
            set_plan_pending(path, record["session_id"], True)
        db = host_sessions.open_sync(adapter)
        if db is not None:
            stamp(db, record)
    except Exception:
        logger.debug("gots: on_session_end failed", exc_info=True)


# A mark's dispositions: a settled one is never collected again, and a held one is owed again once
# its ``next_at`` has passed (``delegation.sweep`` reads them the same way).
SETTLED_WAKES = (None, "sent", "dropped")


def wake_marks(path: Path, subagent_ids: Iterable[str]) -> Dict[str, Dict[str, Any]]:
    """What has become of each subagent's wake, for every one of ``subagent_ids`` that has a mark.

    A mark with no status is one a store older than v41 wrote — a wake that was posted, so it
    reads as sent. A drop's reason is one of ``delegation``'s DROP_* words; a hold's or backoff's
    is the sentence that says why it waits — read by an operator, not by a rule.
    """
    ids = [one for one in subagent_ids if one]
    if not ids or not path.exists():
        return {}
    marks = ", ".join("?" for _ in ids)
    conn = connect(path)
    try:
        rows = conn.execute(
            f"""SELECT subagent_id, status, attempts, next_at, reason FROM subagent_wakes
                WHERE subagent_id IN ({marks})""",
            ids,
        ).fetchall()
    finally:
        conn.close()
    return {
        row[0]: {
            "status": row[1],
            "attempts": row[2] or 0,
            "next_at": row[3],
            "reason": row[4],
        }
        for row in rows
    }


def mark_wakes(path: Path, parent_id: str, subagent_ids: Iterable[str], run_id: Optional[str]) -> None:
    """Records one posted run for every subagent of a batch, in one transaction: half a batch
    settled would be a batch half-posted."""
    _write_marks(path, parent_id, subagent_ids, status="sent", run_id=run_id)


def hold_wakes(path: Path, parent_id: str, subagent_ids: Iterable[str], reason: str) -> None:
    """Records that a wake is owed but may not go yet, and why."""
    _write_marks(path, parent_id, subagent_ids, status="held", reason=reason)


def backoff_wakes(
    path: Path, parent_id: str, subagent_ids: Iterable[str], attempts: int, next_at: int, reason: str
) -> None:
    """Records a post that failed and when the next attempt may go, with how many have been made."""
    _write_marks(
        path, parent_id, subagent_ids, status="held", reason=reason, attempts=attempts, next_at=next_at
    )


def held_wakes(path: Path) -> Dict[str, List[str]]:
    """Every still-held wake, grouped by the conversation it hangs off."""
    if not path.exists():
        return {}
    conn = connect(path)
    try:
        rows = conn.execute(
            "SELECT parent_id, subagent_id FROM subagent_wakes WHERE status = 'held'"
        ).fetchall()
    finally:
        conn.close()
    held: Dict[str, List[str]] = {}
    for parent_id, subagent_id in rows:
        held.setdefault(parent_id, []).append(subagent_id)
    return held


def drop_wakes(path: Path, parent_id: str, subagent_ids: Iterable[str], reason: str) -> None:
    """Settles a wake that will never be posted, and why — it is read once and never collected."""
    _write_marks(path, parent_id, subagent_ids, status="dropped", reason=reason)


def _write_marks(
    path: Path,
    parent_id: str,
    subagent_ids: Iterable[str],
    *,
    status: str,
    reason: Optional[str] = None,
    attempts: Optional[int] = None,
    next_at: Optional[int] = None,
    run_id: Optional[str] = None,
) -> None:
    """Writes one disposition for every subagent of a batch, in one transaction.

    A field left out is kept as it was, which is what makes holding free and a retry's count
    cumulative, and an existing row keeps the parent it hangs off however it is written again. A
    child with no row gets one: the parent it hangs off is all a mark needs to be read back.
    """
    ids = [one for one in subagent_ids if one]
    if not ids:
        return
    now = int(time.time() * 1000)
    conn = connect(path)
    try:
        conn.execute("BEGIN IMMEDIATE")
        marks = ", ".join("?" for _ in ids)
        existing = {
            row[0]: row
            for row in conn.execute(
                f"""SELECT subagent_id, status, reason, attempts, next_at, run_id
                    FROM subagent_wakes WHERE subagent_id IN ({marks})""",
                ids,
            ).fetchall()
        }
        for subagent_id in ids:
            row = existing.get(subagent_id)
            if row:
                _, kept_status, kept_reason, kept_attempts, kept_next, kept_run = row
                target_attempts = attempts if attempts is not None else kept_attempts
                target_next = next_at if next_at is not None else kept_next
                if (kept_status, kept_reason, kept_attempts, kept_next) == (
                    status,
                    reason,
                    target_attempts,
                    target_next,
                ):
                    # The disposition hasn't moved: a conversation held for an hour looks every
                    # 5 seconds, and each look must cost the store nothing to say so again.
                    continue
            else:
                kept_attempts, kept_next, kept_run = 0, None, None
            conn.execute(
                """INSERT INTO subagent_wakes
                       (subagent_id, parent_id, run_id, at, status, attempts, next_at, reason)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT(subagent_id) DO UPDATE SET
                       run_id = excluded.run_id, at = excluded.at, status = excluded.status,
                       attempts = excluded.attempts, next_at = excluded.next_at,
                       reason = excluded.reason""",
                (
                    subagent_id,
                    parent_id,
                    run_id if run_id is not None else kept_run,
                    now,
                    status,
                    attempts if attempts is not None else kept_attempts,
                    next_at if next_at is not None else kept_next,
                    reason,
                ),
            )
        conn.execute("COMMIT")
    except BaseException:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise
    finally:
        conn.close()


def put_wake_batch(
    path: Path,
    batch_id: str,
    root: str,
    members: Iterable[str],
    text: str,
) -> Optional[Dict[str, str]]:
    """Records a batch's intent — its membership, its text and its model — before its run is posted.

    The text travels with the intent because a retry under this batch's key must be byte-identical
    to the first attempt: core replays the run a repeated key already started, and answers 409 for
    the same key over a different payload, which the outbox treats as permanent. The model travels
    for exactly the same reason — reading the conversation's pick again at the retry would be a
    changed body whenever that pick moved in between, and the wake would be dropped instead of
    posted. So the pick is read here, in the call that writes the intent, and handed back for the run
    the caller builds: one thread hop for the batch rather than two, and the pick answered off the
    record's own row. None is a conversation that names no model: its run names none.
    """
    pinned = chats.pin(path, root)
    conn = connect(path)
    try:
        conn.execute(
            """INSERT INTO subagent_wake_batches
                   (id, root, members, text, created_at, provider, model)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (
                batch_id,
                root,
                json.dumps(list(members)),
                text,
                int(time.time() * 1000),
                pinned["provider"] if pinned else None,
                pinned["model"] if pinned else None,
            ),
        )
    finally:
        conn.close()
    return pinned


def open_wake_batch(path: Path, root: str) -> Optional[Dict[str, Any]]:
    """The batch owed to ``root`` whose run was never confirmed, or None when there is none.

    Newest first, and only while a member is still owed: a batch whose every member is settled
    finished inside a crash window — its post landed, or its children were dropped — so nothing is
    left to re-post, the intent is closed by deleting it, and the marks are the only record that
    outlives it. A finished intent left open would be re-read by every look for as long as the
    store lives; the marks, not the intent, are what owes a wake.

    The answer carries the model frozen with the intent (``pinned``), or None for a batch written
    before an intent could name one: its retry posts the body it always did.
    """
    if not path.exists():
        return None
    conn = connect(path)
    try:
        rows = conn.execute(
            """SELECT id, root, members, text, created_at, provider, model
               FROM subagent_wake_batches
               WHERE root = ? AND run_id IS NULL ORDER BY created_at DESC""",
            (root,),
        ).fetchall()
        for batch_id, batch_root, members, text, created_at, provider, model in rows:
            ids = _batch_members(members)
            if not ids:
                continue
            marks = wake_marks(path, ids)
            if len(marks) == len(ids) and all(
                one["status"] in SETTLED_WAKES for one in marks.values()
            ):
                conn.execute("DELETE FROM subagent_wake_batches WHERE id = ?", (batch_id,))
                continue
            return {
                "id": batch_id,
                "root": batch_root,
                "members": ids,
                "text": text,
                "pinned": chats.pick(provider, model),
                "marks": marks,
                "created_at": created_at,
            }
    finally:
        conn.close()
    return None


def finish_wake_batch(path: Path, batch_id: str, run_id: str) -> None:
    """Confirms a batch's run: the intent becomes the record of what was posted."""
    conn = connect(path)
    try:
        conn.execute("UPDATE subagent_wake_batches SET run_id = ? WHERE id = ?", (run_id, batch_id))
    finally:
        conn.close()


def _batch_members(raw: Any) -> List[str]:
    """A batch row's members, as the JSON column keeps them."""
    members = _json(raw, [])
    if not isinstance(members, list):
        return []
    return [one for one in members if isinstance(one, str) and one]


def remember_agent(path: Path, subagent_id: str, agent_id: str) -> None:
    """Keeps the id core knows a running subagent by, against the session id the app has.

    Hermes fires ``subagent_start`` with both (``agent/subagents/spawn.py`` on Hermes main,
    ``tools/delegate_tool.py`` on the latest release): the child's session id, which is what
    ``GET sessions/{id}/agents`` lists and what a card's Stop is given, and core's own ``sa-…`` id,
    which is what its registry — and so its stop — is keyed by.
    """
    conn = connect(path)
    try:
        conn.execute(
            """INSERT INTO subagent_agents (subagent_id, agent_id, at) VALUES (?, ?, ?)
               ON CONFLICT(subagent_id) DO UPDATE SET agent_id = excluded.agent_id""",
            (subagent_id, agent_id, int(time.time() * 1000)),
        )
    finally:
        conn.close()


def agent_for(path: Path, subagent_id: str) -> Optional[str]:
    """The id core knows a subagent by, or None for one this plugin never saw start."""
    if not path.exists():
        return None
    conn = connect(path)
    try:
        row = conn.execute(
            "SELECT agent_id FROM subagent_agents WHERE subagent_id = ?", (subagent_id,)
        ).fetchone()
    finally:
        conn.close()
    return row[0] if row and isinstance(row[0], str) and row[0] else None
