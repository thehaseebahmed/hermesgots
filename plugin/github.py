"""GitHub for Gots's Code screen: the host's GitHub account, its repos, and cloning one into a
Hermes Project.

The token never leaves the Hermes host. It's resolved through Hermes's own
``agent.credential_pool.get_env_prefer_dotenv()`` (``GITHUB_TOKEN``, then ``GH_TOKEN``), falling back
to the gh CLI's login (``gh auth token``).
"""

from __future__ import annotations

import base64
import contextlib
import json
import logging
import os
import re
import shutil
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from .profile_scope import profile_scope, same_home

logger = logging.getLogger(__name__)

API = "https://api.github.com"
TOKEN_ENV_VARS = ("GITHUB_TOKEN", "GH_TOKEN")
# owner/name as GitHub allows them; no dots-only names, so a repo can't name "." or "..".
REPO_RE = re.compile(r"^[A-Za-z0-9-]{1,39}/(?!\.+$)[A-Za-z0-9._-]{1,100}$")
CLONE_TIMEOUT_S = 600
MAX_REPOS = 100
ORIGIN_RE = re.compile(r"github\.com[:/]([A-Za-z0-9-]+/[A-Za-z0-9._-]+?)(?:\.git)?/?$")
PR_CACHE_S = 30
# Checks still running are read again this often, so the app's pill is current while they do.
PR_PENDING_CACHE_S = 10
# A lookup that failed is remembered this long: a dependency that is down must not become a retry
# storm, and every device's poll would otherwise pay the whole chain again.
PR_FAILURE_CACHE_S = 30
# How long one outbound call may take. A read waits less than the app's own read timeout (15 s), so
# a dead dependency costs a worker a moment rather than the client's entire budget; a write keeps
# the whole of it, since nothing else is waiting on the answer.
READ_TIMEOUT_S = 5.0
WRITE_TIMEOUT_S = 15.0
# Outbound calls in flight at once across this process, whatever asks for them.
MAX_OUTBOUND = 3
# A branch's pull requests, newest first as GitHub answers them; a session's history is short.
MAX_PRS = 100


def git_auth_args(auth: Optional[str]) -> list[str]:
    """``-c http…extraheader`` args for a ``git -c … fetch/clone/push`` command, or ``[]``."""
    if not auth:
        return []
    basic = base64.b64encode(f"x-access-token:{auth}".encode()).decode()
    return ["-c", f"http.https://github.com/.extraheader=AUTHORIZATION: basic {basic}"]


class GitHubError(Exception):
    """GitHub refused a call, or couldn't be reached.

    ``status`` is the answer this plugin gives for that failure, which is why every HTTP failure but
    a 401 is a 502: the app reads a 404 as a plugin that isn't there. ``code`` keeps the status
    GitHub itself answered where there was one, so a caller whose next step depends on *which*
    refusal it was — the merge's 405, 409 and 422 — can act on it instead of reading prose.
    ``said`` is the refusal in words a person can read, where the message is written for the run.
    """

    def __init__(
        self,
        message: str,
        status: int = 502,
        code: Optional[int] = None,
        said: Optional[str] = None,
    ):
        super().__init__(message)
        self.status = status
        self.code = code
        self.said = said


class GitHubBusy(GitHubError):
    """More calls are out than this host allows at once: a wait, not a failure of GitHub's."""

    def __init__(self) -> None:
        super().__init__("GitHub is busy on this host; try again in a moment.", 503)


def _process_home() -> Optional[Path]:
    """The home this Hermes process was launched for, where the host can say."""
    try:
        import hermes_constants
    except ImportError:
        return None
    for name in ("get_routing_process_hermes_home", "get_process_hermes_home"):
        read = getattr(hermes_constants, name, None)
        if callable(read):
            try:
                return Path(read())
            except (OSError, TypeError, ValueError):
                return None
    return None


def _gh_cli_token(hermes_home: Path) -> Optional[str]:
    """``gh``'s own login, and never another profile's token this process exported to it.

    ``gh auth token`` answers from its config's login, but ``GITHUB_TOKEN``/``GH_TOKEN`` in its
    environment shadow that login outright. For a background thread the process's copy is the launch
    profile's value, which the profile being read was never given — so it is taken out of the child's
    for every home but the launch profile's own, whose exported token is the fallback it always was.

    ``gh`` keeps one login for the whole machine, so a profile that keeps its own — ``.config/gh``
    under its home holding a ``hosts.yml``, made by ``GH_CONFIG_DIR=<home>/.config/gh gh auth login``
    — is asked as itself, and every other profile keeps the login ``hermes`` itself would use.
    """
    if not shutil.which("gh"):
        return None
    env = dict(os.environ)
    launch = _process_home()
    if launch is None or not same_home(launch, hermes_home):
        for name in TOKEN_ENV_VARS:
            env.pop(name, None)
    own = Path(hermes_home) / ".config" / "gh"
    if (own / "hosts.yml").is_file():
        env["GH_CONFIG_DIR"] = str(own)
    try:
        result = subprocess.run(
            ["gh", "auth", "token"], capture_output=True, text=True, timeout=5,
            stdin=subprocess.DEVNULL, env=env,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    return result.stdout.strip() or None if result.returncode == 0 else None


def token(hermes_home: Path) -> tuple[Optional[str], Optional[str]]:
    """The token and where it came from (``env`` or ``gh``), or ``(None, None)``.

    Reads through ``agent.credential_pool.get_env_prefer_dotenv`` (profile-scoped,
    never ``os.environ`` directly).  Background threads — project clones, pushes,
    webhook callbacks — don't inherit the caller's ``ContextVar`` secret scope,
    so the read installs one built from ``hermes_home`` where none is active
    (``profile_scope``).  Otherwise ``get_secret`` raises ``UnscopedSecretError``
    under multiplexing and every clone fails.  See
    ``agent.secret_scope.UnscopedSecretError`` docstring.
    """
    from agent.credential_pool import get_env_prefer_dotenv

    with profile_scope(hermes_home):
        for name in TOKEN_ENV_VARS:
            value = get_env_prefer_dotenv(name).strip()
            if value:
                return value, "env"

    value = _gh_cli_token(hermes_home)
    return (value, "gh") if value else (None, None)

def _request(path: str, auth: Optional[str], method: str = "GET", data: Optional[Dict[str, Any]] = None) -> Any:
    return _fetch(path, auth, method, data)[0]


def _page(path: str, auth: Optional[str]) -> Tuple[Any, str]:
    """A GET's body and its ``Link`` header: how GitHub says there is another page of a list."""
    return _fetch(path, auth)


@contextlib.contextmanager
def outbound(timeout: float = READ_TIMEOUT_S):
    """One outbound call's place in this host's ceiling, held until the call is over.

    Every request to GitHub passes through this counter whatever module makes it: a screen asking
    after a dozen sessions queues a few at a time rather than holding a worker per session, and a
    read from another module (a charm's firmware from ghcr.io, say) shares those places instead of
    opening a pool of its own past the ceiling.
    """
    if not _outbound.acquire(timeout=timeout):
        raise GitHubBusy()
    try:
        yield
    finally:
        _outbound.release()


def _fetch(
    path: str,
    auth: Optional[str],
    method: str = "GET",
    data: Optional[Dict[str, Any]] = None,
    timeout: Optional[float] = None,
) -> Tuple[Any, str]:
    """One call to GitHub. The slot is taken with the same patience as the call, so a caller queued
    behind a dependency that hangs gives up with an answer instead of parking a thread."""
    # Without a token, public repos still answer (rate-limited).
    request = urllib.request.Request(
        f"{API}{path}",
        method=method,
        data=json.dumps(data).encode() if data is not None else None,
        headers={
            "Accept": "application/vnd.github+json",
            **({"Authorization": f"Bearer {auth}"} if auth else {}),
            **({"Content-Type": "application/json"} if data is not None else {}),
            "User-Agent": "gots-hermes-plugin",
            "X-GitHub-Api-Version": "2022-11-28",
        },
    )
    if timeout is None:
        timeout = READ_TIMEOUT_S if method == "GET" else WRITE_TIMEOUT_S
    with outbound(min(timeout, READ_TIMEOUT_S)):
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                raw = response.read()
                link = response.headers.get("Link") or ""
                # A DELETE answers 204 with no body.
                return (json.loads(raw) if raw.strip() else None), link
        except urllib.error.HTTPError as error:
            if error.code == 401:
                raise GitHubError("GitHub rejected the server's token.", 401) from None
            raise GitHubError(
                _error_message(error) or f"GitHub answered {error.code}.", 502, error.code
            ) from None
        except (urllib.error.URLError, TimeoutError, ValueError):
            raise GitHubError("Couldn't reach GitHub from the server.") from None


def _error_message(error: urllib.error.HTTPError) -> Optional[str]:
    """What GitHub said was wrong (a 422's first error, e.g. "No commits between main and ...")."""
    try:
        body = json.load(error)
    except (ValueError, OSError):
        return None
    if not isinstance(body, dict):
        return None
    errors = body.get("errors")
    first = errors[0] if isinstance(errors, list) and errors else None
    detail = first.get("message") if isinstance(first, dict) else None
    message = detail if isinstance(detail, str) and detail else body.get("message")
    return message if isinstance(message, str) and message else None


def _get(path: str, auth: Optional[str]) -> Any:
    return _fetch(path, auth)[0]


def is_missing(error: "GitHubError") -> bool:
    """Whether GitHub said the thing isn't there.

    Every HTTP failure but a 401 arrives as GitHub's own wording rather than its status, so this is
    the one place that reads a 404 out of it — the code the failure kept where it had one, else
    GitHub's own words.
    """
    return error.code == 404 or "Not Found" in str(error)


def _user(auth: Optional[str]) -> Dict[str, Any]:
    """The account a token belongs to, as GitHub answers for it."""
    found = _get("/user", auth)
    return found if isinstance(found, dict) else {}


def status(hermes_home: Path) -> Dict[str, Any]:
    auth, source = token(hermes_home)
    if not auth:
        return {"connected": False, "source": source, "login": None}
    try:
        user = _user(auth)
    except GitHubError as error:
        return {"connected": False, "source": source, "login": None, "error": str(error)}
    return {"connected": True, "source": source, "login": user.get("login")}


def repos(hermes_home: Path) -> List[Dict[str, Any]]:
    auth, _ = token(hermes_home)
    if not auth:
        raise GitHubError("No GitHub account on the server.", 409)
    rows = _get(
        f"/user/repos?sort=pushed&per_page={MAX_REPOS}&affiliation=owner,collaborator,organization_member",
        auth,
    )
    return [
        {
            "full_name": repo.get("full_name"),
            "description": repo.get("description"),
            "private": bool(repo.get("private")),
            "pushed_at": repo.get("pushed_at"),
        }
        for repo in rows
        if isinstance(repo, dict) and isinstance(repo.get("full_name"), str)
    ]


def login(auth: Optional[str]) -> str:
    """The login of the account a token belongs to: who a claim is assigned to."""
    found = _user(auth).get("login")
    if not isinstance(found, str) or not found:
        raise GitHubError("GitHub didn't say whose account the token is.")
    return found


# Gots's claim mark, created on the repository the first time AFK claims a task there (ADR 0012).
CLAIM_COLOR = "0e8a16"
CLAIM_DESCRIPTION = "Gots is working this task."


def claim_issue(
    repo: str,
    number: int,
    account: str,
    label: str,
    auth: Optional[str],
    *,
    labelled: Optional[set] = None,
) -> None:
    """Claims one issue: marked with ``label`` and assigned to ``account``, in that order.

    The label is applied before the assignment, so a write that fails halfway leaves a task that
    still reads as claimed while the assignment is being retried — and if the assignment is refused,
    the label is taken back off, because a task marked as claimed that no sweep holds is one no
    sweep will ever work (ADR 0012). The label itself is created on the repository when it isn't
    there yet, because a label that doesn't exist can't be applied.

    ``labelled`` is the repositories a caller has already made the label on — a sweep claiming
    several tasks of one repository, say — and the repository is added to it once the label is
    known to be there. Left None, every claim asks, which is what one claim at a time wants.
    """
    if labelled is None or repo not in labelled:
        _ensure_label(repo, label, auth)
        if labelled is not None:
            labelled.add(repo)
    _request(f"/repos/{repo}/issues/{number}/labels", auth, "POST", {"labels": [label]})
    try:
        _request(f"/repos/{repo}/issues/{number}/assignees", auth, "POST", {"assignees": [account]})
    except GitHubError:
        _unlabel(repo, number, label, auth)
        raise


def _unlabel(repo: str, number: int, label: str, auth: Optional[str]) -> None:
    """Takes the claim mark back off a claim that couldn't be finished, best-effort: the refusal
    that follows is what the sheet shows, and this only keeps the task in the frontier."""
    try:
        _take_label(repo, number, label, auth)
    except GitHubError:
        logger.warning("gots: couldn't take %s off %s#%s", label, repo, number, exc_info=True)


def _take_label(repo: str, number: int, label: str, auth: Optional[str]) -> None:
    """Takes the claim label off an issue; the refusal is the caller's to record."""
    path = f"/repos/{repo}/issues/{number}/labels/{urllib.parse.quote(label, safe='')}"
    _request(path, auth, "DELETE")


def release_claim(repo: str, number: int, label: str, auth: Optional[str]) -> None:
    """Gives a claimed task back to the frontier: the mark off, and the host's assignment with it.

    Both halves matter, because a task is out of the frontier while it carries *either* — the rule
    is `tasks._claimed` — so taking only the label off would leave a task no sweep can take again,
    which is the opposite of giving it back. Only the host's own assignment goes: an issue a person
    also holds stays theirs. Raises GitHub's refusal, which the caller records for the sheet.
    """
    _take_label(repo, number, label, auth)
    _request(f"/repos/{repo}/issues/{number}/assignees", auth, "DELETE", {"assignees": [login(auth)]})


def _ensure_label(repo: str, label: str, auth: Optional[str]) -> None:
    """Creates the label on the repository when it has none of that name; leaves one that's there."""
    path = f"/repos/{repo}/labels/{urllib.parse.quote(label, safe='')}"
    try:
        _get(path, auth)
        return
    except GitHubError as error:
        if not is_missing(error):
            raise
    _request(
        f"/repos/{repo}/labels",
        auth,
        "POST",
        {"name": label, "color": CLAIM_COLOR, "description": CLAIM_DESCRIPTION},
    )


def _destination(raw: Any) -> str:
    if not isinstance(raw, str) or not raw.strip():
        raise GitHubError("Pick a folder to clone into.", 400)
    dest = os.path.abspath(os.path.expanduser(raw.strip()))
    if os.path.exists(dest) and (not os.path.isdir(dest) or os.listdir(dest)):
        raise GitHubError(f"{dest} already exists and isn't empty.", 409)
    return dest


class Cancelled(Exception):
    """A clone was stopped because its project was removed."""


def _run_git(command: List[str], env: Dict[str, str], cancel: Optional[threading.Event]):
    """``git`` that a ``cancel`` event can stop, in 1s slices, within ``CLONE_TIMEOUT_S``."""
    process = subprocess.Popen(
        command,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        env=env,
        stdin=subprocess.DEVNULL,
    )
    deadline = time.monotonic() + CLONE_TIMEOUT_S
    while True:
        try:
            stdout, stderr = process.communicate(timeout=1)
            return process.returncode, stdout, stderr
        except subprocess.TimeoutExpired:
            stopped = cancel is not None and cancel.is_set()
            if stopped or time.monotonic() >= deadline:
                process.kill()
                process.communicate()
                if stopped:
                    raise Cancelled() from None
                raise


def clone(hermes_home: Path, repo: Any, dest_raw: Any, cancel: Optional[threading.Event] = None) -> str:
    """Clones ``owner/name`` from GitHub into ``dest`` and returns its absolute path."""
    if not isinstance(repo, str) or not REPO_RE.match(repo):
        raise GitHubError("repo must be owner/name.", 400)
    dest = _destination(dest_raw)
    auth, _ = token(hermes_home)
    env = {**os.environ, "GIT_TERMINAL_PROMPT": "0"}
    command = ["git"]
    if auth:
        # A header rather than a token in the URL, so it isn't saved in .git/config. Later fetches and
        # pushes use the host's own git credentials, like any other checkout there.
        command += git_auth_args(auth)
    command += ["clone", "--", f"https://github.com/{repo}.git", dest]
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    try:
        returncode, _, stderr = _run_git(command, env, cancel)
    except FileNotFoundError:
        raise GitHubError("git isn't installed on the server.", 501) from None
    except subprocess.TimeoutExpired:
        shutil.rmtree(dest, ignore_errors=True)
        raise GitHubError("The clone took too long.", 504) from None
    except Cancelled:
        shutil.rmtree(dest, ignore_errors=True)
        raise
    if returncode != 0:
        shutil.rmtree(dest, ignore_errors=True)
        stderr = stderr.strip()
        if "could not read Username" in stderr or "Authentication failed" in stderr:
            raise GitHubError(f"GitHub refused access to {repo}.", 403)
        lines = [line for line in stderr.splitlines() if line.strip()]
        message = lines[-1] if lines else "git clone failed."
        raise GitHubError(message.replace(auth, "***") if auth else message, 502)
    return dest


def origin_repo(repo_root: str) -> Optional[str]:
    """``owner/name`` of the checkout's ``origin`` when it's on GitHub."""
    try:
        result = subprocess.run(
            ["git", "-C", repo_root, "remote", "get-url", "origin"],
            capture_output=True,
            text=True,
            timeout=5,
            stdin=subprocess.DEVNULL,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    match = result.returncode == 0 and ORIGIN_RE.search(result.stdout.strip())
    return match.group(1) if match else None


_pr_cache: Dict[Tuple[str, str, Optional[int]], Tuple[float, List[Dict[str, Any]]]] = {}
# A lookup that couldn't reach GitHub, and when it failed, under the key it was asked for.
_pr_failed: Dict[Tuple[str, str, Optional[int]], Tuple[float, str, int]] = {}
# Outbound calls in flight: every call this module makes passes through it, so a screen asking after
# a dozen sessions queues a few at a time rather than holding a worker per session.
_outbound = threading.BoundedSemaphore(MAX_OUTBOUND)


FAILED_CONCLUSIONS = {"failure", "timed_out", "cancelled", "action_required", "startup_failure"}


def _checks(repo: str, sha: str, auth: Optional[str]) -> Optional[str]:
    """``success``, ``failure`` or ``pending`` over the commit's check runs and statuses, else None."""
    outcomes = []
    try:
        runs = _get(f"/repos/{repo}/commits/{sha}/check-runs?per_page=100", auth).get("check_runs")
        for run in runs if isinstance(runs, list) else []:
            if not isinstance(run, dict):
                continue
            if run.get("status") != "completed":
                outcomes.append("pending")
            elif run.get("conclusion") in FAILED_CONCLUSIONS:
                outcomes.append("failure")
            else:
                outcomes.append("success")
    except GitHubError:
        pass
    try:
        # Legacy commit statuses (older CI integrations); "pending" there also means none yet.
        combined = _get(f"/repos/{repo}/commits/{sha}/status", auth)
        if combined.get("total_count"):
            state = combined.get("state")
            outcomes.append("failure" if state in ("failure", "error") else "pending" if state == "pending" else "success")
    except GitHubError:
        pass
    if not outcomes:
        return None
    if "failure" in outcomes:
        return "failure"
    return "pending" if "pending" in outcomes else "success"


def _state(row: Any) -> str:
    """A pulls-list row's state, the way the app reads it: merged, draft, closed or open."""
    if row.get("merged_at"):
        return "merged"
    if row.get("draft"):
        return "draft"
    return "closed" if row.get("state") == "closed" else "open"


def _pr(repo: str, row: Any, auth: Optional[str], checks: bool = True) -> Optional[Dict[str, Any]]:
    if not isinstance(row, dict) or not isinstance(row.get("number"), int):
        return None
    sha = (row.get("head") or {}).get("sha") if isinstance(row.get("head"), dict) else None
    return {
        "repo": repo,
        "number": row["number"],
        "title": row.get("title") if isinstance(row.get("title"), str) else "",
        "url": row.get("html_url") if isinstance(row.get("html_url"), str) else None,
        "state": _state(row),
        # When GitHub made it, for the readers that keep only the recent merges; null otherwise.
        "mergedAt": row.get("merged_at") if isinstance(row.get("merged_at"), str) else None,
        # The commit the checks above were read on, so the merge can guard the one the gate judged.
        "sha": sha if isinstance(sha, str) else None,
        "checks": _checks(repo, sha, auth) if checks and isinstance(sha, str) and sha else None,
    }


def _cache_ttl(value: List[Dict[str, Any]]) -> float:
    """How long a cached answer is good for: shorter while any of its checks is still running."""
    return PR_PENDING_CACHE_S if any(pr.get("checks") == "pending" for pr in value) else PR_CACHE_S


def _cached_answer(
    repo_root: str, branch: str, limit: Optional[int]
) -> Optional[List[Dict[str, Any]]]:
    """A branch's answer this host already holds: its own, or a whole one a capped read takes the
    newest of. A capped answer never serves a whole read, which is why ``limit`` is in the key."""
    found = _pr_cache.get((repo_root, branch, limit))
    if found and time.time() - found[0] < _cache_ttl(found[1]):
        return found[1]
    if limit is not None:
        whole = _pr_cache.get((repo_root, branch, None))
        if whole and time.time() - whole[0] < _cache_ttl(whole[1]):
            return whole[1][:limit]
    return None


def _live(row: Any) -> bool:
    """Whether a pull request's checks are worth asking after: it's open, a draft included.

    Reads the row's state through :func:`_state`, so liveness and the state the app is told are the
    same ladder read once — a draft is open on GitHub's row and a draft in the app either way.
    """
    return isinstance(row, dict) and _state(row) in ("open", "draft")


def pull_requests(
    hermes_home: Path,
    repo_root: str,
    branch: str,
    fresh: bool = False,
    checks: bool = True,
    strict: bool = False,
    limit: Optional[int] = None,
) -> List[Dict[str, Any]]:
    """The pull requests from ``branch`` of the checkout's GitHub repo, newest first.

    A branch keeps its pull requests on GitHub, the merged and closed ones included, so this is the
    session's whole history — what the app's outputs drawer lists. Only the live ones carry checks: a
    finished pull request's no longer matter, and each lookup is a request of its own.

    ``limit`` asks GitHub for only the newest few, for the caller that wants one (``pull_request``).
    An answer is cached under its own key, and a whole one also answers a capped read with its
    newest; a capped answer never answers a whole read.

    Cached for a short while per branch: the app asks after every turn and on every catch-up. A
    cached answer serves a call without ``checks`` too; one without them isn't cached.

    ``strict`` lets the GitHub failure out instead of answering an empty list, so a caller that must
    tell "no pull requests" from "couldn't ask GitHub" — the app's read of a session's pull requests
    — never reads one as the other. A failure is remembered for a short while rather than answered,
    so a dependency that is down costs the next caller nothing: a lenient caller still gets its empty
    list, and only a strict one is refused. An answer is never built from a remembered failure.
    """
    key = (repo_root, branch, limit)
    if not fresh:
        cached = _cached_answer(repo_root, branch, limit)
        if cached is not None:
            return cached
    remembered = _pr_failed.get(key)
    if remembered and not fresh:
        at, message, status = remembered
        if time.time() - at < PR_FAILURE_CACHE_S:
            # It couldn't reach GitHub a moment ago: asking again now only holds a worker for nothing.
            if strict:
                raise GitHubError(message, status)
            return []
        del _pr_failed[key]
    value: List[Dict[str, Any]] = []
    failed = False
    repo = origin_repo(repo_root)
    if repo:
        head = urllib.parse.quote(f"{repo.split('/')[0]}:{branch}", safe=":")
        auth, _ = token(hermes_home)
        try:
            rows = _get(
                f"/repos/{repo}/pulls?head={head}&state=all&per_page={limit or MAX_PRS}", auth
            )
        except GitHubBusy:
            # Too many calls out already: a wait, so nothing is remembered against GitHub itself,
            # and a lenient caller still gets the empty list its contract promises.
            if strict:
                raise
            failed, rows = True, []
        except GitHubError as error:
            _pr_failed[key] = (time.time(), str(error), error.status)
            if strict:
                raise
            failed, rows = True, []
        else:
            _pr_failed.pop(key, None)
        if isinstance(rows, list):
            rows = rows[:limit] if limit else rows
            value = [
                pr
                for pr in (_pr(repo, row, auth, checks and _live(row)) for row in rows)
                if pr is not None
            ]
    if checks and not failed:
        _prune_cache()
        _pr_cache[key] = (time.time(), value)
    return value


def pull_request(
    hermes_home: Path,
    repo_root: str,
    branch: str,
    fresh: bool = False,
    checks: bool = True,
    strict: bool = False,
) -> Optional[Dict[str, Any]]:
    """The newest pull request from ``branch`` of the checkout's GitHub repo, with its checks, or None.

    The one ``pull_requests`` is asked for, capped and cached on its own: a branch's newest is the one
    its session is working on, which is all a check on its state needs.
    """
    found = pull_requests(
        hermes_home, repo_root, branch, fresh=fresh, checks=checks, strict=strict, limit=1
    )
    return found[0] if found else None


def _prune_cache() -> None:
    """Drops what's stale: a host keeps an entry per session it has ever opened a branch for."""
    stale = time.time() - PR_CACHE_S * 4
    for key in [key for key, (at, _) in _pr_cache.items() if at < stale]:
        del _pr_cache[key]
    for key in [key for key, entry in _pr_failed.items() if entry[0] < stale]:
        del _pr_failed[key]


def forget_pull_request(repo_root: str, branch: str) -> None:
    """Forgets a branch's answers, the capped one ``pull_request`` keeps included."""
    for key in [key for key in _pr_cache if key[:2] == (repo_root, branch)]:
        del _pr_cache[key]
    for key in [key for key in _pr_failed if key[:2] == (repo_root, branch)]:
        del _pr_failed[key]


# GitHub's only supported way to take a draft out of draft: the REST update endpoint documents no
# `draft` field, so this mutation is the call.
READY_MUTATION = (
    "mutation($id: ID!) { markPullRequestReadyForReview(input: {pullRequestId: $id}) "
    "{ pullRequest { id isDraft } } }"
)


def _pull(repo: str, number: int, auth: str) -> Dict[str, Any]:
    """One pull request's own row: what a write is checked against before GitHub is asked."""
    row = _request(f"/repos/{repo}/pulls/{number}", auth)
    if not isinstance(row, dict):
        raise GitHubError(f"GitHub didn't return {repo}#{number}.")
    return row


def mark_ready(repo: str, number: int, auth: str) -> Dict[str, Any]:
    """Takes a draft pull request out of draft, so it can be reviewed (and then merged).

    Read first for the pull request's node id, which is what the mutation names it by. One already
    out of draft is answered as it is, so a retry after a dropped answer costs no call.
    """
    row = _pull(repo, number, auth)
    if not row.get("draft"):
        return _pr_or_error(repo, row, None)
    node = row.get("node_id")
    if not isinstance(node, str) or not node:
        raise GitHubError(f"GitHub didn't name {repo}#{number} in a way it can be marked ready by.")
    answer = _request("/graphql", auth, "POST", {"query": READY_MUTATION, "variables": {"id": node}})
    errors = answer.get("errors") if isinstance(answer, dict) else None
    if isinstance(errors, list) and errors:
        first = errors[0] if isinstance(errors[0], dict) else {}
        said = first.get("message")
        raise GitHubError(said if isinstance(said, str) and said else f"GitHub didn't mark {repo}#{number} ready.")
    made = answer.get("data") if isinstance(answer, dict) else None
    made = made.get("markPullRequestReadyForReview") if isinstance(made, dict) else None
    made = made.get("pullRequest") if isinstance(made, dict) else None
    if not isinstance(made, dict) or made.get("isDraft") is not False:
        # A 200 that never says the draft is gone is no evidence it is: the app would list a pull
        # request as ready while GitHub still held a draft, and the next merge would eat GitHub's 405.
        raise GitHubError(
            f"GitHub answered without saying {repo}#{number} is out of draft. Call pull_request with "
            "action 'ready' again."
        )
    # The mutation answers a node, not a row, so the row this function read is returned with the
    # draft state it has just been told is cleared.
    return _pr_or_error(repo, {**row, "draft": False}, None)


MERGE_METHODS = ("merge", "squash", "rebase")


def merge_pull_request(
    repo: str, number: int, method: str, auth: str, sha: Optional[str] = None
) -> Dict[str, Any]:
    """Merges a pull request, on the head the caller judged, and says whether GitHub merged it.

    ``sha`` is the commit the caller read the checks and the draft state on: GitHub refuses the
    merge if the branch has moved since, rather than merging a commit nobody looked at. Left out, the
    head this call reads is the guard.
    """
    row = _pull(repo, number, auth)
    if row.get("draft"):
        raise GitHubError(
            f"{repo}#{number} is still a draft, and GitHub won't merge one. Call pull_request with "
            "action 'ready' first, then 'merge'.",
            409,
            said="It's still a draft.",
        )
    head = row.get("head")
    head_sha = head.get("sha") if isinstance(head, dict) else None
    sha = sha if isinstance(sha, str) and sha else head_sha if isinstance(head_sha, str) else None
    fields: Dict[str, Any] = {"merge_method": method}
    if sha:
        fields["sha"] = sha
    try:
        answer = _request(f"/repos/{repo}/pulls/{number}/merge", auth, "PUT", fields)
    except GitHubError as error:
        raise _merge_refused(repo, number, error) from None
    answer = answer if isinstance(answer, dict) else {}
    said = answer.get("message")
    return {
        "repo": repo,
        "number": number,
        "sha": sha,
        "merged": bool(answer.get("merged")),
        "message": said if isinstance(said, str) else None,
    }


def _merge_refused(repo: str, number: int, error: "GitHubError") -> "GitHubError":
    """A merge GitHub wouldn't make, said as the call the agent makes next."""
    said = str(error)
    if error.code == 405:
        return GitHubError(
            f"GitHub won't merge {repo}#{number}: {said}. A conflict, a required review or a check "
            "it says failed is in the way — open its Checks tab, fix what GitHub names, call 'ship' "
            "again, then 'merge'. Leave a rule the user set on the branch alone, and say what it "
            "asks for.",
            409,
            error.code,
            said,
        )
    if error.code == 409:
        return GitHubError(
            f"{repo}#{number}'s branch moved since this session last read it, so GitHub refused the "
            "merge rather than merge a commit nobody reviewed. Call pull_request with action 'ship' "
            "to push this session's commits, then 'merge' again.",
            409,
            error.code,
            said,
        )
    if error.code == 422:
        return GitHubError(
            f"GitHub refused the merge of {repo}#{number}: {said}. The repository may not allow this "
            "merge_method — try 'merge' or 'rebase', else ask the user with clarify.",
            409,
            error.code,
            said,
        )
    return error


def create_pull_request(
    repo: str, branch: str, base: str, title: str, body: str, draft: bool, auth: str
) -> Dict[str, Any]:
    """Opens a pull request from ``branch`` into ``base`` of ``repo`` (``owner/name``)."""
    row = _request(
        f"/repos/{repo}/pulls",
        auth,
        "POST",
        {"title": title, "head": branch, "base": base, "body": body, "draft": draft},
    )
    # Brand new: its checks haven't started.
    return _pr_or_error(repo, row, None)


def close_pull_request(repo: str, number: int, auth: str) -> None:
    _request(f"/repos/{repo}/pulls/{number}", auth, "PATCH", {"state": "closed"})


def update_pull_request(repo: str, number: int, title: Optional[str], body: Optional[str], auth: str) -> Dict[str, Any]:
    """Sets the given title and/or body of a pull request, leaving the other as it is."""
    fields = {key: value for key, value in (("title", title), ("body", body)) if value is not None}
    row = _request(f"/repos/{repo}/pulls/{number}", auth, "PATCH", fields)
    return _pr_or_error(repo, row, auth)


def _pr_or_error(repo: str, row: Dict[str, Any], auth: Optional[str], checks: bool = False) -> Dict[str, Any]:
    """The pull request a write's answer names, or an error when GitHub didn't return one."""
    found = _pr(repo, row, auth, checks=checks)
    if not found:
        raise GitHubError("GitHub didn't return the pull request.")
    return found


def _ref(branch: str) -> str:
    return urllib.parse.quote(f"heads/{branch}", safe="/")


def delete_branch(repo: str, branch: str, auth: str) -> None:
    """Deletes the branch on GitHub; one that's already gone counts as deleted."""
    try:
        _request(f"/repos/{repo}/git/refs/{_ref(branch)}", auth, "DELETE")
    except GitHubError as error:
        if "Reference does not exist" not in str(error) and not is_missing(error):
            raise


def branch_exists(repo: str, branch: str, auth: Optional[str]) -> bool:
    try:
        return bool(_get(f"/repos/{repo}/git/ref/{_ref(branch)}", auth))
    except GitHubError:
        return False
