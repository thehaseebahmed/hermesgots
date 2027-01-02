"""Gots's Hermes plugin.

Adds routes to the API server, so the Gots app (which only talks to the API server, with its key)
can read cron run history from Hermes's execution ledger instead of piecing it together on each
device, keep its chat list on the server (``chats.py``), report each chat's context use
(``context.py``) and the agent's todo list (``todos.py``), list and create Hermes Projects (``projects.py``) with GitHub repos cloned into
them in the background (``clones.py``, ``github.py``), add and remove a project's repos (``repos.py``), run project sessions in their own worktrees with a permission mode and save their plans
(``sessions.py``), let the agent push and open its pull requests, close them when a session is dropped (``ship.py``), file the files it generates in the project's library (``library.py``) and resolve a session once its pull request merges (``merges.py``), research a question into a cited guide, quiz or glossary (``research.py``), let the agent ask the user questions with Hermes's ``clarify`` tool (``clarify.py``), list a chat's
subagents for the app (``delegation.py``) and
set the profile's main model from a bot's Default model (``host_model.py``), label its chats as Gots's, tell the app what changed as it happens (``events.py``, ``stream.py``), and configure the host's link to the app (``link.py``).
"""

from __future__ import annotations

import asyncio
import concurrent.futures
import threading
import time
import contextlib
import json
import logging
import re
from functools import partial
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Set, Tuple
from urllib.parse import quote

from . import (
    batch,
    process,
    clarify_answers,
    agents,
    alerts,
    answers,
    approvals,
    attachments,
    automation_calls,
    automation_code,
    automations,
    bot_chat,
    builds,
    browse,
    browse_tools,
    browse_view,
    browser_gots,
    browser_routes,
    phone,
    phone_tools,
    phone_view,
    canvases,
    canvas_checks,
    canvas_guide,
    canvas_transfer,
    gallery,
    canvas_vault,
    captions,
    chats,
    reads,
    clarify,
    charm_audio,
    cleanup,
    clones,
    closes,
    community,
    compactions,
    context,
    continuous_talk,
    delegation,
    device_keys,
    dictation,
    dictation_cleanup,
    dictations,
    external_agents,
    meetings,
    events,
    failures,
    firmware,
    general,
    github,
    host_account,
    host_batch,
    host_env,
    host_model,
    host_sessions,
    inbox,
    hermes_media,
    library,
    link,
    llm_accounts,
    llm_providers,
    market,
    mcp,
    mcp_bridge,
    media,
    model_changes,
    merges,
    model_timeout,
    outbox,
    page_calls,
    peers,
    pending,
    profile_files,
    profiles,
    platform_gots,
    projects,
    projectstore,
    progress,
    prompt_builder,
    propagate,
    takes,
    take_reading,
    replies,
    reporting,
    repos,
    research,
    rooms,
    routines,
    routine_row,
    run_reads,
    search,
    speech,
    speech_probe,
    speed_test,
    sessions,
    skill_catalog,
    ntfy,
    push,
    shelf,
    ship,
    signin,
    stream,
    sync,
    talk,
    talk_tokens,
    tasks,
    todos,
    usage,
    vault,
    waits,
    webbridge,
    webbridge_tools,
    webbridge_view,
)
from .store import current_path, db_path, home_of

logger = logging.getLogger(__name__)

PREFIX = "/api/plugins/gots"
# A batch read of sessions' pull requests waits this long before answering with the rest unread. A
# screen asks after every session it lists, and each session's read is a chain of outbound calls
# (see `github.py`); the calls themselves are bounded there, once, for every route.
PRS_BATCH_DEADLINE_S = 8.0
# The resolve passes a batch starts, held here so nothing collects a future still running.
_resolving: Set[Any] = set()
# The workers a batch's pull-request chains run on: a slot here is a thread, and a read still queued
# when the batch answers is a future that never starts, where `to_thread` could only be abandoned
# running. Sized from `github.MAX_OUTBOUND`, made on first use so a test can patch the limit.
_chains: Optional[concurrent.futures.ThreadPoolExecutor] = None
_chains_lock = threading.Lock()


async def _chain(read: Callable[..., Any], *args: Any) -> Any:
    """A pull-request chain on the chains' own workers, queued rather than abandoned."""
    return await asyncio.wrap_future(_chain_pool().submit(read, *args))


def _drop_chains() -> None:
    """Forget the chains' pool: its threads end as their work does, rather than outliving a test."""
    global _chains
    with _chains_lock:
        pool, _chains = _chains, None
    if pool is not None:
        pool.shutdown(wait=False)


def _chain_pool() -> concurrent.futures.ThreadPoolExecutor:
    global _chains
    with _chains_lock:
        if _chains is None:
            _chains = concurrent.futures.ThreadPoolExecutor(
                max_workers=github.MAX_OUTBOUND, thread_name_prefix="gots-prs"
            )
        return _chains
# Gots shows 24 runs per job.
DEFAULT_PER_JOB = 24
MAX_PER_JOB = 200
# What one of a canvas's free host reads answers with, at most: a page draws a list, not a store.
CANVAS_READS_MAX = 50


def _version() -> str:
    try:
        text = (Path(__file__).parent / "plugin.yaml").read_text(encoding="utf-8")
    except OSError:
        return "0.0.0"
    match = re.search(r"^version:\s*[\"']?([^\"'\s]+)", text, re.M)
    return match.group(1) if match else "0.0.0"


VERSION = _version()

# Execution ledger fields projected onto `/cron/runs`; `session_id` is attached from `state.db`
# by `routines.attach_sessions` when a matching run session exists.
RUN_FIELDS = (
    "id",
    "job_id",
    "source",
    "status",
    "claimed_at",
    "started_at",
    "finished_at",
    "error",
    "delivery_outcome",
)


def _runs_by_job(job_id: str | None, per_job: int) -> Dict[str, List[Dict[str, Any]]]:
    from cron.executions import list_executions

    if job_id:
        job_ids = [job_id]
    else:
        from cron.jobs import list_jobs

        job_ids = [job["id"] for job in list_jobs(include_disabled=True) if job.get("id")]
    raw = {
        jid: [
            {field: row.get(field) for field in RUN_FIELDS}
            for row in list_executions(job_id=jid, limit=per_job)
        ]
        for jid in job_ids
    }
    if not any(raw.values()):
        return raw
    # Small slack over per_job so a tiny limit still covers a missed/script attempt beside a session.
    session_limit = max(per_job, 5)
    with routines.open_run_sessions() as list_sessions:
        return {
            jid: routines.attach_sessions(rows, list_sessions(jid, session_limit)) if rows else []
            for jid, rows in raw.items()
        }


def _schedule_display(job: Dict[str, Any]) -> str:
    """When a routine runs, in one line, by the same fallback the app's routines screen reads.

    A page draws a routine as a row with a name and when it runs, so the schedule arrives as the
    words for it — the job's own display, else the schedule's, else its expression, else nothing —
    rather than as the object the host keeps.
    """
    schedule = job.get("schedule")
    spec = schedule if isinstance(schedule, dict) else {}
    display = job.get("schedule_display") or spec.get("display") or spec.get("expr") or ""
    return display if isinstance(display, str) else ""


def _routine_summaries() -> List[Dict[str, Any]]:
    """The routines a page may list, as it draws them: a name, whether it is on, and when it runs.

    Never a run ledger. ``_runs_by_job`` answers every job's newest runs by opening a connection per
    job, which is a page's whole budget for a shape it would draw as one row each; the app's own
    routines screen asks for runs where it shows them.
    """
    from cron.jobs import list_jobs

    return [
        {
            "id": job.get("id"),
            "name": job.get("name"),
            "enabled": bool(job.get("enabled", True)),
            "schedule_display": _schedule_display(job),
        }
        for job in list_jobs(include_disabled=True)[:CANVAS_READS_MAX]
    ]



class ArchiveRefused(Exception):
    """An archive refused for an answer about the row: the status and the words a route answers with."""

    def __init__(self, status: int, words: str) -> None:
        super().__init__(words)
        self.status = status
        self.words = words

def _merge_answer(result: Dict[str, Any]) -> Dict[str, Any]:
    """One repo's merge as a person's Merge answers it: the run's error and GitHub's raw refusal
    give way to a reason in the person's words, where it didn't merge."""
    answer = {key: value for key, value in result.items() if key not in ("error", "refusal")}
    if not answer.get("merged"):
        answer["reason"] = ship.merge_words(result)
    return answer


def _error(web: Any, message: str, status: int, code: str | None = None):
    # The API server's own error shape, so clients read every error the same way. `code` is there
    # wherever the refusal has a word a client acts on rather than a sentence it reads — a canvas's
    # four consent verdicts, and every way the talk contract refuses a charm's turn — so a screen or
    # a charm's band never has to parse the words to know what to do next.
    error: Dict[str, Any] = {"message": message}
    if code is not None:
        error["code"] = code
    return web.json_response({"error": error}, status=status)


def _serves_sync(home: Optional[Path]) -> bool:
    return home is not None and link.profile_name(home) == "default"


def _sync_default_only(web: Any):
    return _error(web, "Sync serves the default profile only.", 403, "forbidden")


def _default_profile_refusal(web: Any, request: "web.Request", home: Optional[Path], refusal: Any):
    """The one rule for default-profile-only routes: no named sibling and only the default store."""
    named = request.match_info.get("profile") or _request_profile()
    if named and named != "default":
        return refusal(web)
    if not _serves_sync(home):
        return refusal(web)
    return None


def _host_default_only(web: Any):
    return _error(web, "Only the default profile serves the host stream.", 403, "not_default_profile")


def _not_linked(web: Any):
    """A host no bot is linked to: no token was ever minted here to judge one against."""
    return _error(
        web,
        "This bot isn't linked to a Gots account, so it has no id to talk as.",
        409,
        "not_linked",
    )


def _talk_bot_ids(home: Path) -> List[str]:
    """The ids this profile's bot answers to: its address now, and where it used to be.

    A bot's id is the host's id for its profile, ``host:<address>``. Hermes records the names a
    profile held before its current one, so a row the app kept through a rename still names its bot.
    """
    url = str(link.load_state(home).get("url") or "").strip()
    if not url:
        url = str(link.load_state(link.root_home(home)).get("url") or "").strip()
    if not url:
        return []
    profile = link.profile_name(home)
    base = link.host_base(home, url) if profile != "default" else url
    if not base:
        base = url
    ids = [f"host:{link.address_for(home, base)}"]
    if profile != "default":
        for previous in link.previous_names(home):
            ids.append(f"host:{base.rstrip('/')}/p/{previous}")
    return ids


def _talk_bot(web: Any, request: Any, ids: List[str]) -> Tuple[Optional[str], Optional[Any]]:
    """The bot a talk request names, or the refusal to answer it with: one rule for both routes.

    No ``?bot=`` names this profile's bot; an id that is not one is the caller's mistake, in words;
    a host with no address is refused as unlinked; and another bot's id is no bot this host serves.
    The hand-over and the charm's turn read ``?bot=`` by this rule, so a malformed id is refused as
    an id and never as a bad token. The turn route asks this once its token has been verified.
    """
    asked = request.query.get("bot") or ""
    if asked and not talk_tokens.valid_bot(asked):
        return None, _error(web, "Not a bot id", 400)
    if not ids:
        return None, _not_linked(web)
    if asked and asked not in ids:
        return None, _error(web, "No such bot.", 404, "unknown_bot")
    return asked or ids[0], None


def _request_profile():
    try:
        from gateway.platforms.api_server import _api_request_profile

        return _api_request_profile.get()
    except Exception:
        return None


def _plugin_route(
    web: Any,
    call: Any,
    *,
    guard: Any,
    profile: Any,
    read_body: Any,
    error: Any,
    answer: Callable[[Any], Dict[str, Any]],
    unavailable: str,
    named: bool = True,
    body: Optional[Any] = None,
    query: Optional[str] = None,
    context: Optional[Any] = None,
) -> Any:
    """A route into one of the plugin's own callers: the guard, this bot's profile, one answer.

    ``web``, ``guard``, ``profile`` and ``read_body`` are the API server's own, injected because they
    are bound to the app this is registered on. The call itself runs on a worker thread, never the
    loop: every caller here either scans the skills tree or reaches Hermes's own machinery. A caller
    refuses with its own error class — ``error``, carrying the status to answer — and a host that has
    moved the built-in the call needs is the 501 ``unavailable`` names. ``answer`` is each family's
    own envelope: MCP and the skills catalog never answered one wire shape, so this core is the
    plumbing they share rather than a shape either of them had to change. ``context`` is for the
    arguments a caller reads off the request itself rather than off its body — the origin a request
    came from, which a body can't be trusted to state.
    """

    async def handler(request: "web.Request") -> "web.Response":
        denied = guard(request)
        if denied is not None:
            return denied
        args: List[Any] = [profile()]
        if named:
            args.append(request.match_info["name"])
        if query is not None:
            path = request.query.get(query) or ""
            if not path:
                return _error(web, f"Missing {query}", 400)
            args.append(path)
        if body is not None:
            try:
                args.extend(body(await read_body(request)))
            except ValueError as invalid:
                return _error(web, str(invalid), 400)
        if context is not None:
            args.extend(context(request))
        try:
            found = await asyncio.to_thread(call, *args)
        except error as refused:
            return _error(web, str(refused), refused.status)
        except ImportError:
            return _error(web, unavailable, 501)
        return web.json_response(answer(found))

    return handler


def _keyed(key: Optional[str]) -> Callable[[Any], Dict[str, Any]]:
    """Hermes's own MCP answer: the found thing under its key, or standing alone as the answer."""
    return lambda found: {"object": found if key is None else {key: found}}


def _named(key: str) -> Callable[[Any], Dict[str, Any]]:
    """The skills catalog's: the kind of thing in ``object``, the thing itself in ``data``."""
    return lambda found: {"object": key, "data": found}


def _enabled_body(body: Any) -> Any:
    """The switch's new position, which is all a toggle says."""
    if body is None or not isinstance(body.get("enabled"), bool):
        raise ValueError('Body must be {"enabled": true} or {"enabled": false}')
    return (body["enabled"],)


CLARIFY_ANSWERS_FEATURES: Tuple[Tuple[str, Callable[[], Optional[str]]], ...] = (
    ("clarify_answers", clarify_answers.available),
)


def _advertised(features: Tuple[Tuple[str, Callable[[], Optional[str]]], ...]) -> List[str]:
    """The feature names one family offers, every gate answered in a single worker thread.

    The first entry is the family's own availability, so a host that can't serve it at all gets none
    of its finer features however those answer — the row is absent rather than a control that errors.
    """
    works = [gate() is None for _, gate in features]
    return [name for (name, _), ok in zip(features, works) if ok] if works[0] else []


def _stored(read: Callable[[], Any], default: Any, what: str) -> Any:
    """A setting the bot keeps, or ``default`` where it can't be read: a route never fails on it."""
    try:
        return read()
    except Exception:
        logger.warning(f"gots: couldn't read {what}", exc_info=True)
        return default


def _cleanup_pick(path: Path) -> Optional[Dict[str, str]]:
    return _stored(
        lambda: speech.applied_cleanup(path, research.llm_gate()), None, "the dictation cleanup model"
    )


def _cleanup_level(path: Path) -> str:
    return _stored(
        lambda: speech.read_level(path),
        dictation_cleanup.DEFAULT_LEVEL,
        "the dictation cleanup level",
    )


def _dictation_info(path: Optional[Path]) -> Dict[str, Any]:
    """What this bot can dictate, with the bound its Cleanup level earns it.

    ``path`` is resolved on the loop, where the request's profile is scoped; the level's store read
    and the rest run here, off it.
    """
    answer = dictation.info(_cleanup_level(path) if path is not None else None)
    live = dictation.live_info(answer)
    if live is not None:
        answer["live"] = live
    return answer


def mirror_for_profiles(app: Any, web: Any) -> None:
    """Serve every route again at ``PREFIX/p/{profile}/...`` for bots at ``/p/<profile>``.

    Hermes registers a catch-all for ``/p/{profile}/...`` before plugin routes, so the natural
    ``/p/<profile>/api/plugins/...`` can't be reached. A path with ``{profile}`` inside the plugin's
    own prefix still gets Hermes's prefix middleware: it validates the profile, scopes the home
    and credentials, and ``_check_auth`` then takes that profile's own key.
    """

    async def refuse_sync(request: "web.Request"):
        return _sync_default_only(web)

    setattr(refuse_sync, "gots_mirror", False)
    app.router.add_route("*", f"{PREFIX}/p/{{profile}}/sync/{{rest:.*}}", refuse_sync)

    async def refuse_host(request: "web.Request"):
        return _host_default_only(web)

    setattr(refuse_host, "gots_mirror", False)
    app.router.add_route("*", f"{PREFIX}/p/{{profile}}/host/{{rest:.*}}", refuse_host)

    try:
        from gateway.platforms.api_server import _api_request_profile
    except ImportError:
        logger.warning("gots: this Hermes can't scope routes by profile; /p/<profile> bots stay off")
        return

    def scoped(handler: Any):
        async def run(request: "web.Request"):
            # A single-profile gateway resolves any prefix to None, so only a request the middleware
            # really scoped to the named profile may reach the handler.
            if _api_request_profile.get() != request.match_info.get("profile"):
                return _error(web, "Unknown or unconfigured profile", 404)
            return await handler(request)

        setattr(run, "gots_mirror", False)
        return run

    for route in list(app.router.routes()):
        path = route.resource.canonical if route.resource else ""
        # A canonical path drops a variable's pattern: a page's file route takes the rest of the path.
        path = path.replace("{rest}", "{rest:.*}")
        if route.method == "HEAD" or not path.startswith(PREFIX + "/"):
            continue
        if not getattr(route.handler, "gots_mirror", True):
            continue
        app.router.add_route(
            route.method, f"{PREFIX}/p/{{profile}}{path[len(PREFIX):]}", scoped(route.handler)
        )


async def repair_labelled_sources(homes: List[Path]) -> List[Path]:
    """Puts each home's relabelled sessions back on the API source before a turn can arrive.

    Answers the homes that could not be repaired — a store another writer held at boot — so the
    caller can try them again. See ``sessions.heal_sources`` for why this cannot wait.
    """
    failed: List[Path] = []
    for home in homes or ():
        try:
            moved = await asyncio.to_thread(sessions.heal_sources, home)
        except Exception:
            logger.warning("gots: couldn't repair session labels in %s", home, exc_info=True)
            failed.append(home)
            continue
        if moved is None:
            failed.append(home)
        elif moved:
            logger.info("gots: put %d relabelled session(s) back on the API source in %s", moved, home)
    return failed


async def retry_labelled_sources(homes: List[Path]) -> None:
    """Two more tries at a repair a locked store refused, then a line an operator can act on: a
    chat stays un-runnable by the API edge until one of them lands."""
    for wait in (5, 20):
        await asyncio.sleep(wait)
        homes = await repair_labelled_sources(homes)
        if not homes:
            return
    logger.error(
        "gots: couldn't repair relabelled sessions in %s; those chats keep answering "
        "permission_denied until a restart heals them",
        ", ".join(str(home) for home in homes),
    )


async def arm_served_profiles(adapter: Any) -> Dict[str, Any]:
    """Gives every profile this host serves Gots, and says which of them it armed.

    Hermes loads plugins per profile, so the profiles this process serves past its own run Gots's
    routes and nothing else: no routine delivery, no hooks, no prompt sections (ADR 0289). The work
    is filesystem and YAML, so it runs on a worker thread — never in ``register(ctx)``, where Hermes's
    config loader is mid-read and a write there deadlocks it — and never blocks the first turn.

    A profile armed here loads Gots on the next gateway start, since Hermes read its plugin list
    before this ran; that is the restart hint the log line carries.
    """
    summary = await asyncio.to_thread(propagate.propagate, link.served_homes(adapter))
    if summary.get("changed"):
        rest = propagate.describe(summary)
        logger.info(
            "gots: armed %s with Gots%s; a gateway restart loads it there",
            ", ".join(summary["changed"]),
            f" ({rest})" if rest else "",
        )
    return summary


def _wire_api_server(app: Any, adapter: Any) -> None:
    from aiohttp import web

    # The hooks have no other way to the session store.
    sessions.adapter = adapter
    # Approvals that end without an answer leave the run looking stuck; see approvals.py.
    approvals.adapter = adapter
    # A question call's answers, given to Hermes as each prompt opens; see clarify_answers.py.
    clarify_answers.adapter = adapter
    # The API server's agents can't ask questions on their own; see clarify.py.
    asks = clarify.wire(adapter)
    # Wire agent_list, agent_ask, and (when configured) Hermes's a2a toolset on API-server runs.
    agents.wire(adapter)
    continuous_talk.wire(adapter)
    # Hermes defers todo_list behind tool_search, where the agent can't always find it; see todos.py.
    todo_tool = todos.wire(adapter)
    # The agent ships its own work; see ship.py.
    ship.wire(adapter)
    # The agent files its generated files in the project's library; see library.py.
    library.wire(adapter)
    # The user's own Chrome through Kimi WebBridge, as the bot's mode allows; see webbridge_tools.py.
    webbridge_tools.wire(adapter)
    # The same Chrome through browse, tab by tab; see browse_tools.py.
    browse_tools.wire(adapter)
    # A spare Android through DroidPod, where the bot has one paired; see phone_tools.py.
    phone_tools.wire(adapter)
    # Research missions' researchers record their claims; see research.py.
    research.wire(adapter)
    # A canvas's session writes and reads its own page, and no other session does; see canvases.py.
    canvases.wire(adapter)
    meetings.wire(adapter)
    # The host's shelf: what its bots save, read and answer from; see shelf.py.
    shelf.wire(adapter)
    takes.wire(adapter)
    # A host nobody ran `hermes gots link` on still answers the app; see signin.py.
    signin.allow_app_origins(adapter)

    def automation_bots() -> Dict[str, Path]:
        """The bots an automation's steps may run as: every profile this host serves, by name."""
        return {link.profile_name(served): served for served in link.served_homes(adapter)}

    async def daily_cleanup(_app: Any):
        from hermes_constants import get_hermes_home

        home = Path(get_hermes_home())
        approvals.loop = asyncio.get_running_loop()
        clarify_answers.loop = asyncio.get_running_loop()
        try:
            # A restart can leave projects mid-clone, in any profile this process serves.
            for served in link.served_homes(adapter):
                await asyncio.to_thread(clones.resume, served)
                await asyncio.to_thread(repos.resume, served)
        except Exception:
            logger.debug("gots: couldn't resume project clones", exc_info=True)
        # And a session the user closed with its close still owed (closes.py, ADR 0080), on every
        # home this process serves: a `/p/<profile>` bot's row is as owed as the launch profile's.
        try:
            for served in link.served_homes(adapter):
                await asyncio.to_thread(closes.resume, served)
        except Exception:
            logger.debug("gots: couldn't resume the session closes", exc_info=True)
        # And a take a restart interrupted mid-hearing, on every home this process serves: the phone
        # got its 202 and let the capture go, so this is the hearing's only retry; see takes.py.
        try:
            for served in link.served_homes(adapter):
                await asyncio.to_thread(takes.resume, db_path(served))
        except Exception:
            logger.debug("gots: couldn't resume the takes", exc_info=True)
        # And the routine delivery queue an older plugin left is dropped rather than published into a
        # chat that no longer has a row; see platform_gots.drop_waiting.
        await platform_gots.resume(link.served_homes(adapter))
        # Every home this process serves is given the channel a bare `deliver: gots` resolves to.
        # `register` names the profile it was loaded into; a multiplexed host serves more than one,
        # and each profile's cron reads its own file, so the rest are named here where the adapter
        # that knows them is in hand — by the propagation below, which skips a profile that opted out
        # of Gots (see platform_gots.name_channel, propagate.converge).
        platform_gots.name_channel([home])
        # Gots arms the profiles this host serves, so a bot at `/p/<profile>` delivers its routines
        # and runs the hooks on its own restart (ADR 0289); off the loop, since it links files and
        # writes YAML, and never in `register(ctx)`, where Hermes is mid-load.
        try:
            await arm_served_profiles(adapter)
        except Exception:
            logger.warning("gots: couldn't arm the profiles this host serves", exc_info=True)
        # A chat an older plugin relabelled is un-runnable until these rows are repaired; see
        # sessions.heal_sources.
        failed = await repair_labelled_sources(link.served_homes(adapter))
        # Every profile this process serves gets each worker, not only the launch profile: they all
        # run through this one copy of Gots (process.py, ADR 0341).
        served_homes = link.served_homes(adapter) or [home]
        tasks = [
            asyncio.ensure_future(cleanup.run_daily(adapter, home)),
            *[asyncio.ensure_future(merges.run(served)) for served in served_homes],
            # Queued messages start their turn once the session's run is over; see outbox.py.
            asyncio.ensure_future(outbox.run(adapter, home)),
            # A canvas whose backup switch is on is copied into this bot's OKF vault, a tick at a
            # time; a data write wakes it. See canvas_vault.py.
            asyncio.ensure_future(canvas_vault.run(served_homes)),
            # A canvas build whose run ended without its end reaching the plugin is ended, so a
            # canvas never says it is building or checking for good; see builds.sweep.
            *[asyncio.ensure_future(builds.run(adapter, served)) for served in served_homes],
            *[asyncio.ensure_future(alerts.run(served)) for served in served_homes],
            # Research missions write up once their researcher stops; see research.py.
            asyncio.ensure_future(research.run(served_homes)),
            # A recording left half-transcribed by a restart carries on; see meetings.py.
            asyncio.ensure_future(meetings.run(served_homes)),
            # Shelf items and questions a restart left half-read; see shelf.py.
            asyncio.ensure_future(shelf.run(home)),
            # A routine's answer a busy chat was holding is written once its turn ends, on every home
            # this process serves, since each keeps its own store and its own chats; see
            # routine_row.py and ADR 0276.
            asyncio.ensure_future(routine_row.run(served_homes)),
            # The community leaderboard's counts are reported from each served profile while its
            # account is joined; see community.py and ADR 0295.
            *[asyncio.ensure_future(community.run(served)) for served in served_homes],
            # A host's automations are its main profile's; see automations.py.
            *([asyncio.ensure_future(automations.run(adapter, home, automation_bots))] if link.profile_name(home) == "default" else []),
            # A finished subagent wakes its bot with its result; see delegation.py.
            asyncio.ensure_future(delegation.run(adapter)),
            # A room that starts waiting on the user is pushed once; see rooms.py.
            asyncio.ensure_future(rooms.run(adapter)),
            # A stopped turn takes the subagents it started with it; see delegation.py.
            asyncio.ensure_future(delegation.watch_stops(adapter)),
            # A turn the Bot Chat's owner runs is published onto the run the app follows, so a Main
            # shows its writing, its calls and what it waits on; see bot_chat.py.
            asyncio.ensure_future(bot_chat.run(adapter)),
        ]
        if failed:
            # A store another writer held at boot: try again rather than leave those chats dead.
            tasks.append(asyncio.ensure_future(retry_labelled_sources(failed)))
        # A chat's title lands after the turn that caused it, sometimes long after the app was put
        # away; it is noted for every device, listening or not; see stream.py.
        title_db = await host_sessions.open_async(adapter)
        # Whether this host can hear a take decides whether the app offers a mic, and a device keeps
        # that answer for five minutes: the plugin's own writes note a change as they make it, and
        # this watches the file for the ones made by the CLI or another Hermes; see stream.py
        # (ADR 0164).
        profile_pass = stream.ProfilePass(store_path(), home)
        # The readers hand back their tasks, so the shutdown below cancels them with the rest.
        tasks.extend(profile_pass.start_once(title_db))
        yield
        for task in tasks:
            task.cancel()

    try:
        app.cleanup_ctx.append(daily_cleanup)
    except RuntimeError:
        # Loaded into a server that is already taking turns: no startup pass, but the rows still
        # have to be back before the next one, so repair them from here.
        logger.warning("gots: the API server already started; no daily cleanup until restart")
        asyncio.ensure_future(repair_labelled_sources(link.served_homes(adapter)))

    def unauthorized(request: "web.Request"):
        # The API server's own Bearer check, so the routes take the same key as /v1. Fail closed if
        # a Hermes update renames it.
        check = getattr(adapter, "_check_auth", None)
        if not callable(check):
            return _error(web, "Unauthorized", 401)
        return check(request)

    def hooks_live() -> bool:
        # The routes of a /p/<profile> bot are served by the default profile's copy of the plugin,
        # but the hooks (context, todos, labels, plans) run only where the profile loaded it too.
        try:
            from hermes_cli.plugins import get_plugin_manager

            loaded = getattr(get_plugin_manager(), "_plugins", {}).get("gots")
            return bool(loaded and loaded.enabled and not loaded.error)
        except Exception:
            return True

    def owned_runs(request: "web.Request"):
        return run_reads.owned_runs(adapter, request)

    def _dictation_store() -> Optional[Path]:
        try:
            return store_path()
        except Exception:
            logger.debug("gots: no dictation store to read a level from", exc_info=True)
            return None

    async def info(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        # The MCP screen is advertised only where Hermes's own MCP built-ins import, so a bot whose
        # Hermes is too old gets no row rather than an error; the switch, the removal, the Catalogue
        # and adding from it are advertised apart from it and from each other, because each needs a
        # different set of built-ins — a host that can list servers may still not be able to switch
        # one, one that can switch may predate the removal, one may have no Catalogue to add from,
        # and one may have a Catalogue it can only read — and must not offer a control that can't
        # work. Which built-ins each needs is mcp.py's table.
        # Off the loop: the checks import them.
        mcp_features = await asyncio.to_thread(_advertised, mcp.FEATURES)
        skills_features = await asyncio.to_thread(_advertised, skill_catalog.FEATURES)
        # The marketplace is there where this Hermes can add at least one kind of thing, and each
        # kind's tab only where it can add that kind.
        market_features = await asyncio.to_thread(_advertised, market.FEATURES)
        # The General page mirrors this Hermes's own Dashboard form; a host that has no schema to
        # copy advertises nothing, and the app keeps the page it has (general.py's gate).
        general_features = await asyncio.to_thread(_advertised, general.FEATURES)
        # The LLM Providers page is drawn from this Hermes's own provider catalog, and a key is only
        # ever shown as the mask that Hermes makes of it; a host with neither withholds the page
        # (llm_providers.py's gate), so an older plugin keeps the settings list it has.
        llm_features = await asyncio.to_thread(_advertised, llm_providers.FEATURES)
        # The provider accounts the LLM Providers page signs in to, read through this Hermes's own
        # dashboard OAuth catalog (llm_accounts.py): advertised apart from `llm_providers`, since a
        # host that lists API-key providers may have no OAuth catalog to sign in with.
        accounts_features = await asyncio.to_thread(_advertised, llm_accounts.FEATURES)
        # The session's own queue is read through Hermes's admission ledger and cleared through the
        # authority that owns it; a host with either missing offers no card at all, rather than an
        # empty one that reads as "nothing is waiting" (pending.available says which moved).
        pending_features = await asyncio.to_thread(_advertised, pending.FEATURES)
        # A question call's answers held here and given as each prompt opens (clarify_answers.py):
        # advertised only where the run's own projection says which question it asks.
        answers_features = await asyncio.to_thread(_advertised, CLARIFY_ANSWERS_FEATURES)
        # The Host's own rooms, reached through its own RPC surface (rooms.py): advertised only where
        # the dispatcher or the gateway client answers AND the Host reports its room driver running,
        # since a room taken by a Host that can't work it is worse than a row that isn't there
        # (ADR 0117). The write row rides with it, so a Host that can't make or rename a room offers
        # no control that would only come back refused. The home is read here, on the loop, so the
        # gate's Host RPC asks the gateway of the profile this request is for (see store_path); a
        # host that can't name one still answers this read, with the gate asking where it stands.
        rooms_features, seatable = await asyncio.to_thread(rooms.offered, rooms_home())
        # A password manager unlocked from the app the way the Desktop's Settings unlock one
        # (vault.py): advertised only where this Hermes has its vault backends.
        vault_features = await asyncio.to_thread(_advertised, vault.FEATURES)
        # The bot's own browser, drawn on the phone (browser.py, browser_gots.py): advertised only
        # where this host has a Chromium and the terminal runs on the host the gateway does.
        browser_features = await asyncio.to_thread(_advertised, browser_gots.FEATURES)
        profiles_features = await asyncio.to_thread(profiles.offered)
        # Why this host can't show one, in its own words, so the app's pane says what to fix rather
        # than "can't" alone (`browser_reason`; browser_gots.gate names the reason).
        browser_reason = (
            None if browser_features else await asyncio.to_thread(browser_gots.gate)
        )
        canvas_ready = await asyncio.to_thread(canvas_checks.available)
        # The shelf's caption gate reads this Hermes's own install policy — a config read this
        # request did not make before (captions.py, ADR 0290) — so it goes off the loop, and its
        # answer is used once for the feature list below.
        transcript_ready = await asyncio.to_thread(captions.reads_transcript)
        info_home = rooms_home()
        info_profile = link.profile_name(info_home) if info_home is not None else "default"
        info_display_name = (
            await asyncio.to_thread(link.display_name_of, info_home)
            if info_home is not None
            else ""
        )
        push_ready = bool(
            info_home is not None
            and await asyncio.to_thread(push.registry_ready, db_path(info_home))
        )
        return web.json_response(
            {
                "name": "gots",
                "version": VERSION,
                "profile": info_profile,
                "display_name": info_display_name,
                "browser_reason": browser_reason,
                "features": [
                    "cron_runs",
                    *([sync.FEATURE] if _serves_sync(info_home) else []),
                    # The profiles this host serves, listed to the app that links it (profiles.py).
                    # A named profile's own info withholds the list, as the route refuses it.
                    *([profiles.LIST_FEATURE] if info_profile == "default" else []),
                    *browser_features,
                    *profiles_features,
                    # The browser sessions this bot has opened, newest first (`browser/sessions`,
                    # browser_sessions.py): advertised apart from the browser, so a host from before
                    # the list draws no tab of rows it would answer empty.
                    *(["browser_sessions"] if browser_features else []),
                    # Closing the tab a session opened, from the profile's own list (`browser/
                    # sessions/close`, browser_routes.py): advertised apart, so an app on a plugin
                    # from before it draws no close on rows that could not be closed.
                    *(["browser_close"] if browser_features else []),
                    # A routine's name, prompt, schedule, delivery and skills written back through
                    # this host's cron store (`routines.py`). Advertised apart from `cron_runs`: an
                    # app on an older plugin hides Edit rather than offering a control that can
                    # only fail, while its list and its runs still read.
                    routines.FEATURE,
                    "chats",
                    # An item's read status kept on the host that owns it (`reads.py`, ADR 0254):
                    # `POST reads` takes a device's statuses and `GET reads` answers this host's,
                    # so opening a chat, a canvas, a mission or a meeting never calls Netlify and
                    # another device learns the read from the events stream. An app asks this row
                    # before it sends anything: a host on an older plugin is sent no read at all,
                    # and keeps its dots to the device that read the item.
                    reads.FEATURE,
                    # Routine answers delivered to the bot land in an inbox here until read
                    # (`inbox.py`): `GET inbox`, `POST inbox/read` and `POST inbox/{id}/chat` start a
                    # chat whose transcript begins with the answer. An app asks before drawing the
                    # inbox, so a host on an older plugin keeps its routines ordinary deliveries.
                    inbox.FEATURE,
                    *rooms_features,
                    *general_features,
                    *llm_features,
                    *accounts_features,
                    "draft_text",
                    # A room's own pin and archive, kept in this plugin's chat store and laid over
                    # the room it projects (rooms.carrying_marks, ADR 0157). An app older than this
                    # row posts no mark record, so a room's pin stays on the device that made it,
                    # exactly as it did before the record existed (ADR 0157).
                    "room_marks",
                    # A chat's and a run's archive written into Hermes's own ``sessions.archived``
                    # flag (`POST chats/{id}/archived`), so archiving here leaves `hermes sessions
                    # list`, `/resume` and the Dashboard too, and an archive made there leaves this
                    # list (ADR 0159). Advertised apart from `room_marks`: a room keeps its own mark,
                    # and a plugin from before this row leaves the app its device-only archive.
                    "session_archive",
                    # A chat's and a run's pin written into Hermes's own ``sessions.pinned`` flag
                    # (`POST chats/{id}/pinned`), so a chat pinned here is spared Hermes's idle
                    # auto-archive sweep and stands at the top of `hermes sessions list` too, and a
                    # pin made on the Dashboard stands it in this list (ADR 0204). Advertised apart
                    # from `session_archive`: a plugin from before this row leaves the app its
                    # device-only pin, and the sweep knows nothing of it.
                    "session_pin",
                    # A selection's Archive or Delete taken whole and finished on the host
                    # (`POST batch`, batch.py, ADR 0245), so a pick survives the app closing.
                    batch.FEATURE,
                    "context",
                    "todos",
                    "projects",
                    "projects_async",
                    # Hermes v1.0.8 shares one Projects store per host and lists the agents a
                    # project is attached to (`projectstore.py`): an older host has no agents
                    # field, so the app keeps the host-wide copy it draws there.
                    *(["project_agents"] if projectstore.has_agents() else []),
                    *skills_features,
                    *market_features,
                    "project_repos",
                    "project_usage",
                    "github",
                    "sessions",
                    "runs",
                    "prs",
                    # Every listed session's pull requests in one read (the Code screen's). An app
                    # that predates it reads each session's own route instead.
                    "prs_batch",
                    # A person's Merge on a ready pull request (`POST sessions/{id}/merge`), through
                    # the same gates as the run's own `pull_request` merge. An app that predates it
                    # draws no Merge button.
                    "session_merge",
                    "plans",
                    "library",
                    # The reminders route's vocabulary, kept for a cached app whose old row still
                    # reads and writes it; nothing acts on the value (progress.py, ADR 0194).
                    "progress_reminders",
                    # The firmware GitHub Packages publishes for a Gots Charm, read from the host
                    # that holds the registry token (`charm/firmware`, firmware.py). Advertised so
                    # the phone's Firmware row can take its answer as the host's own record: an
                    # older plugin has no route, and the row draws no published version at all.
                    "charm_firmware",
                    # A per-charm talk token and the address the charm's turns go to (`GET talk`),
                    # minted when a sync hands voice over (talk_tokens.py, the PTT plan). Advertised
                    # as the version gate: a host older than it has no hand-over to ask for.
                    "talk",
                    # How long a Research or Meetings model call may take, per bot (model_timeout.py).
                    "model_timeout",
                    # The same job given to one model on several providers, timed and checked on
                    # the host (`speed-tests`, speed_test.py): Settings › Developer › Speed test.
                    speed_test.FEATURE,
                    # Steps the host runs by hand or on a timer (`automations`, automations.py).
                    automations.FEATURE,
                    # The user's own signed-in Chrome through Kimi WebBridge, a bot's second browser
                    # (`GET` and `POST webbridge`, webbridge.py): the setting and how the daemon is.
                    webbridge.FEATURE,
                    # Taking the user's Chrome over from the bot and handing it back
                    # (`POST webbridge/control`): the hold keeps the webbridge_* tools out.
                    webbridge.CONTROL_FEATURE,
                    # Drawing that Chrome on the phone and driving it while the user holds it
                    # (`webbridge/view`, `frame`, `input`; webbridge_view.py).
                    webbridge_view.FEATURE,
                    # The user's own Chrome through browse: its open tabs, one drawn and driven, and
                    # `browse_handoff`, which asks the user to take one over (`browse`, browse_view.py).
                    browse.FEATURE,
                    # A bot's Android phone through DroidPod: pairing, the phone drawn and driven
                    # while the user holds it, and `phone_handoff` (`phone`, phone_view.py).
                    phone.FEATURE,
                    # A project's ready tasks, read from its repositories' GitHub issues; see tasks.py.
                    "project_tasks",
                    "clarify",
                    "todo_tool",
                    "agents",
                    # Unified agent roster (same-host bots, Hermes peers, A2A agents and external
                    # agents) for @agent handoffs (agents.py).
                    agents.FEATURE,
                    # Outbound external agents (Claude, ChatGPT, Antigravity, MCP, A2A) reached via
                    # agent_ask (external_agents.py).
                    external_agents.FEATURE,
                    # Inbound Streamable HTTP MCP bridge with scoped peer tokens (mcp_bridge.py).
                    mcp_bridge.FEATURE,
                    # Host-level Hermes peer management (bot_peers in config.yaml, peers.py).
                    peers.FEATURE,
                    # Connect all taken whole (`POST peers/mesh`), ADR 0248.
                    peers.MESH_FEATURE,
                    "subagent_stop",
                    # Every subagent of a session stopped in one call — the app's Stop while a
                    # session's turn is over and its subagents still work. Advertised apart from
                    # `subagent_stop`, which a card's own button needs: a host with only that one
                    # stops the subagents the app can name, one request each (ADR 0051).
                    "subagents_stop_all",
                    "attachments",
                    "media",
                    # A URL signed for one file (`POST media/url`), which is how the thread draws
                    # every photo, clip and recording: an element can't send the key. Advertised
                    # apart from `media` because a host from before it serves the file but can't
                    # sign for one, and the app would ask a route that isn't there.
                    "media_url",
                    # A page's folder, signed beside its URL and served under `media/page/<token>/`,
                    # so the Previewer's page loads its own files (ADR 0135).
                    "media_page",
                    # The bot's own files — its soul, and what it remembers — read and written from
                    # its profile (`profile-files`, profile_files.py). A host from before it draws no
                    # cards rather than an editor whose Save would 404.
                    "profile_files",
                    "profile_routes",
                    "pr_tool",
                    "close",
                    # A session's close as a record the app reads back (closes.py, ADR 0080). `close`
                    # stays for an app from before it.
                    "closes",
                    "merge_resolve",
                    "events",
                    # The host stream covering every profile this host serves (`host/events`,
                    # ADR 0369): advertised only on the default profile, whose key opens it.
                    *([stream.HOST_FEATURE] if _serves_sync(info_home) else []),
                    # The host batch reads covering every served profile (`host/runs/live`,
                    # `host/jobs`, ADR 0369): advertised only on the default profile, whose key
                    # opens them.
                    *([host_batch.FEATURE] if _serves_sync(info_home) else []),
                    "push",
                    "push_ntfy",
                    # A phone's key, which a press of a link the relay carried is signed with
                    # (device_keys.py, ADR 0168): an app that sees it hands its key over.
                    "push_keys",
                    # Android push through the account's host credential (registry.ts, ADR 0295),
                    # advertised only while this profile holds a credential.
                    *(["registry_push"] if push_ready else []),
                    "host_model",
                    "fallbacks",
                    "delegation_model",
                    "queue",
                    # What a chat's last failed turn ended with, kept for a device that never
                    # watched the run (failures.py, ADR 0157): the app reads the reason rather than
                    # the notice the transcript holds.
                    "failed_turn_reason",
                    # The queue Hermes itself holds for a session, and the turn a restart lost
                    # (pending.py): what waits there is drawn in the chat, and the lost turn is
                    # discarded from it — the TUI's `/discard`, which the app otherwise needs the
                    # terminal for.
                    *pending_features,
                    *vault_features,
                    *answers_features,
                    "dictation",
                    *([continuous_talk.FEATURE] if continuous_talk.registered() else []),
                    # A bot's dictation log: the durable copy of the words a take landed, with the
                    # totals its Dictation screen counts (dictations.py, ADR 0060).
                    "dictations",
                    "speech_model",
                    # Advertised apart from `speech_model`: a host that never measured itself
                    # still lists its models, and each row says plainly that nobody timed it.
                    "speech_probe",
                    # The level a take is cleaned up at (speech.py, ADR 0066). A take is always
                    # heard with its Hearing prompt (ADR 0067, ADR 0255), so nothing advertises
                    # whether it is.
                    "cleanup_level",
                    # The rest of the host's `stt` section, on the same page (speech.py, ADR 0063):
                    # advertised only where this host's Hermes declares those defaults, so a host
                    # that doesn't keeps the one speech row it already draws.
                    *(["stt_settings"] if await asyncio.to_thread(speech.stt_available) else []),
                    # A provider's API key, written from the same page (speech.py): needs the
                    # settings above and Hermes's credential lifecycle.
                    *(["stt_keys"] if await asyncio.to_thread(speech.keys_available) else []),
                    "usage",
                    "research",
                    "research_followup",
                    "research_rewrite",
                    "research_compare",
                    "research_verify",
                    "research_literature",
                    "research_visit",
                    "research_visit_points",
                    "meetings",
                    "meetings_ask",
                    # An action item marked done, and the recording played back (meetings.py).
                    "meeting_todo_done",
                    "meeting_audio",
                    # The host's shelf, its search and questions asked of it (shelf.py); PDFs are read
                    # only where the host has a PDF reader, and video/podcast captions only where it
                    # can run yt-dlp — its own copy, or the isolated one Hermes installs on demand —
                    # beside a JS runtime (node or deno), else the item reads its page only
                    # (captions.py, ADR 0290).
                    "shelf",
                    "shelf_ask",
                    # What was said inside a bot's chats, meetings, research and shelf, by the words in
                    # it (`GET search`, search.py). An app on a plugin from before it finds names only.
                    search.FEATURE,
                    *(["shelf_pdf"] if shelf.reads_pdf() else []),
                    *(["shelf_transcript"] if transcript_ready else []),
                    # A take spoken into the charm is filed on this host (takes.py), which must
                    # both hear a take and write a reading of it — the gate meetings' own pair
                    # makes. A host that can't draws the day note's one refusal rather than an
                    # empty day, and the phone keeps the capture on the charm meanwhile.
                    *(["takes"] if await asyncio.to_thread(takes.available) is None else []),
                    "community",
                    # A canvas is a page its bot writes and the app draws (canvases.py, ADR 0113),
                    # advertised only where its tools reach a canvas's session and that session is
                    # told the design guide (canvas_guide.py) — a canvas with neither can't be worked.
                    # `canvas_data` rides with it: the paged read of a canvas's own data, which a
                    # device sweeps a collection at a time rather than in one answer. `canvas_vault`
                    # is the canvas's own backup switch, drawn on its options sheet where the host
                    # keeps one (canvas_vault.py): a host from before it offers no row. `canvas_mark`
                    # is the same shape for the mark its pinned row draws (#1065): the picker is
                    # offered where the record can keep one, and nowhere it would be refused.
                    *(
                        ["canvas", "canvas_data", "canvas_vault", "canvas_mark", "canvas_widget_local"]
                        if canvases.ready() and canvas_guide.ready()
                        else []
                    ),
                    *(["canvas_checks"] if canvas_ready is None else []),
                    # A canvas's requests are builds on their own sessions (builds.py, ADR 0170), so
                    # a canvas's chat queues them on the plugin rather than posting them to the
                    # canvas's session. Advertised beside the canvas rows: an app that predates it
                    # keeps the one-session path, and the canvas it makes keeps it too.
                    *([builds.FEATURE] if canvases.ready() and canvas_guide.ready() else []),
                    # A canvas's kept versions can be previewed and restored, and its Undo is a
                    # restore of the version before (canvases.py): an app that predates it keeps
                    # the Undo it has, which the host now answers as a restore too. A canvas
                    # exported as one file and read back as a foreign one (canvas_transfer.py,
                    # ADR 0178) is offered where a canvas can be built at all, since an import is a
                    # canvas whose next request is a build; the Gallery's installs are imports
                    # (gallery.py, ADR 0180).
                    *(
                        [
                            canvases.VERSIONS_FEATURE,
                            canvas_transfer.FEATURE,
                            gallery.FEATURE,
                            gallery.UPDATES_FEATURE,
                        ]
                        if canvases.ready() and canvas_guide.ready()
                        else []
                    ),
                    # Hermes's own MCP built-ins, and the MCP screen with them; see mcp.py.
                    *mcp_features,
                ],
                # The profiles this connection may seat in a new room, as the Host names them on
                # `groups.capabilities` (rooms.py): the app's New room picker holds a bot to this
                # roster, since a profile it leaves out could only come back refused. None is a
                # Host older than the field, where the picker filters nothing and the Host's own
                # refusal at create still says why (ADR 0115).
                "rooms": {"seatable": seatable},
                "clarify": asks,
                "todo_tool": todo_tool,
                "hooks": hooks_live(),
                # Whether a bot can dictate, by whom, and the one bound its bar holds to.
                "dictation": await asyncio.to_thread(_dictation_info, _dictation_store()),
                "research": {
                    "ready": research.available() is None,
                    "reason": research.available(),
                    # Whether the host lets a mission be written with another model than the profile's.
                    "writers": await asyncio.to_thread(research.llm_gate),
                },
            }
        )

    async def cron_runs(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            per_job = int(request.query.get("per_job", DEFAULT_PER_JOB))
        except ValueError:
            return _error(web, "per_job must be a number", 400)
        per_job = max(1, min(per_job, MAX_PER_JOB))
        job_id = request.query.get("job_id") or None
        try:
            jobs = await asyncio.to_thread(_runs_by_job, job_id, per_job)
        except ImportError:
            return _error(web, "This Hermes version has no cron execution ledger.", 501)
        return web.json_response({"object": "cron_runs", "jobs": jobs})

    async def edit_routine(request: "web.Request") -> "web.Response":
        """POST ``cron/jobs/{job_id}``: a routine's settings, the door a browser can take.

        Hermes's API server refuses ``PATCH /api/jobs/{id}`` from a browser (its CORS preflight
        offers GET, POST, DELETE and OPTIONS), so the app changes a routine here; the module writes
        the same five fields through Hermes's own cron store, which is what the PATCH would have
        done. A body it doesn't understand is a 400 naming the rule, a job the store doesn't hold is
        a 404, and a host with no cron store to import is a 501.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            body = await request.json()
        except ValueError:
            return _error(web, "Body must be JSON", 400)
        if not isinstance(body, dict):
            return _error(web, "Body must be an object", 400)
        try:
            job = await asyncio.to_thread(
                routines.update, request.match_info["job_id"], body
            )
        except ImportError:
            return _error(web, "This Hermes version has no cron job store.", 501)
        except ValueError as error:
            return _error(web, str(error), 400)
        if job is None:
            return _error(web, "No such routine.", 404)
        return web.json_response({"job": job})

    async def label_session(request: "web.Request") -> "web.Response":
        """Answers with the API server's own source, and touches nothing.

        This route used to relabel the session ``Gots`` (``Gots Code`` for a project session) so the
        Hermes dashboard showed that name. Hermes's session authority reads ``source`` as the surface
        that OWNS the session and refuses an API turn onto any other, so a labelled chat answered
        ``permission_denied`` from its next message on; ``sessions.heal_sources`` puts those rows back
        before the server accepts a turn. It stays because a shipped app still calls it and ignores
        the answer.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        return web.json_response(
            {"id": request.match_info["session_id"], "source": sessions.API_SOURCE}
        )

    async def set_host_model(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            provider, model = host_model.clean(await json_body(request))
        except ValueError as error:
            return _error(web, str(error), 400)

        # Both on the loop thread, where the request's profile scope is visible: the worker
        # re-enters it, so switch_model reads this profile's credentials.
        config_path = host_config_path()
        scope = profile_scope()

        def run() -> Dict[str, str]:
            with scope():
                return host_model.set_main(config_path, provider, model)

        try:
            chosen = await asyncio.to_thread(run)
        except ValueError as error:
            return _error(web, str(error), 400)
        except ImportError:
            return _error(web, "This Hermes version can't switch models from here.", 501)
        return web.json_response({"object": "gots.host_model", **chosen})

    async def get_fallbacks(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        config_path = host_config_path()
        scope = profile_scope()

        def run() -> List[Dict[str, str]]:
            with scope():
                return host_model.read_fallbacks(config_path)

        try:
            fallbacks = await asyncio.to_thread(run)
        except ImportError:
            return _error(web, "This Hermes version can't read models from here.", 501)
        return web.json_response({"object": "gots.fallbacks", "fallbacks": fallbacks})

    def since_cursor(request: "web.Request") -> Optional[int]:
        """The `?since=` a reader starts from: the sequence it has already read, or None for all.

        Two routes take it — a room's read and the change stream — and a value neither of them can
        read is refused rather than guessed at, since a wrong cursor would silently skip changes.
        """
        asked = request.query.get("since")
        if not asked:
            return None
        try:
            return max(0, int(asked))
        except (TypeError, ValueError):
            raise ValueError("since must be a number")

    def minted(value: Any) -> Optional[str]:
        """An id the app minted, as the string it is, or None where it isn't one.

        A room, a rename and a stop are each named by an id the app made, which is what makes a
        retried write the same write; a value that isn't that id is refused by the route that needs
        it, never coerced into one.
        """
        return value.strip() if isinstance(value, str) and value.strip() else None

    async def json_body(request: "web.Request"):
        try:
            body = await request.json()
        except ValueError:
            return None
        return body if isinstance(body, dict) else None

    async def get_profile_files(request: "web.Request") -> "web.Response":
        """The bot's own: what it is, who it is for, and what it remembers."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            files = await asyncio.to_thread(profile_files.read, hermes_home())
        except profile_files.Refused as why:
            return _error(web, str(why), 400)
        return web.json_response({"object": "gots.profile-files", "files": files})

    async def post_profile_file(request: "web.Request") -> "web.Response":
        """Writes one of the bot's files whole, answering with all of them as they now stand."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        try:
            await asyncio.to_thread(
                profile_files.write, hermes_home(), body.get("id"), body.get("text")
            )
        except profile_files.Refused as why:
            return _error(web, str(why), 400)
        try:
            files = await asyncio.to_thread(profile_files.read, hermes_home())
        except profile_files.Refused as why:
            return _error(web, str(why), 400)
        return web.json_response({"object": "gots.profile-files", "files": files})

    async def delete_profile_file(request: "web.Request") -> "web.Response":
        """Removes one of the bot's files, answering with all of them as they now stand."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        try:
            files = await asyncio.to_thread(profile_files.remove, hermes_home(), body.get("id"))
        except profile_files.Refused as why:
            return _error(web, str(why), 400)
        return web.json_response({"object": "gots.profile-files", "files": files})

    async def session_db():
        """Hermes's own session store — the one that deletes a session — or None.

        Best effort: a store this can't open leaves the session behind rather than failing a request
        whose real work (a canvas's record, a delete's rows) is already done, and a Hermes from
        before the store was reachable this way is no reason to refuse either.
        """
        return await host_sessions.open_async(adapter)

    def mcp_route(
        call: Any,
        key: Optional[str],
        *,
        named: bool = True,
        unavailable: str = mcp.UNAVAILABLE,
        body: Optional[Any] = None,
        context: Optional[Any] = None,
    ) -> Any:
        """A route into Hermes's own MCP machinery: the guard, this bot's profile, one call, one key.

        Every MCP route has this shape — the signed-in check, the profile that makes the call land
        on this bot and no other, the 400 a body reader raises, the 501 for a host whose Hermes has
        moved the built-in the call needs, and the answer wrapped under one key (or spread, for a
        write that answers more than one thing) — so each declares only its call, its key and what
        it needs from the request. The core it shares with the skills routes is ``_plugin_route``.
        """
        return _plugin_route(
            web,
            call,
            guard=unauthorized,
            profile=_request_profile,
            read_body=json_body,
            error=mcp.McpError,
            answer=_keyed(key),
            named=named,
            unavailable=unavailable,
            body=body,
            context=context,
        )

    def skill_route(
        call: Any,
        key: str,
        *,
        named: bool = True,
        unavailable: str = skill_catalog.UNAVAILABLE,
        body: Optional[Any] = None,
        query: Optional[str] = None,
    ) -> Any:
        """A route into ``skill_catalog.py``, answered as that catalog answers — see ``_named``."""
        return _plugin_route(
            web,
            call,
            guard=unauthorized,
            profile=_request_profile,
            read_body=json_body,
            error=skill_catalog.SkillError,
            answer=_named(key),
            named=named,
            unavailable=unavailable,
            body=body,
            query=query,
        )

    def install_body(body: Any) -> Any:
        """The entry's name and the values it declares, as the form that adds it sends them."""
        values = body.get("values") if body is not None else None
        if values is None:
            values = {}
        if (
            body is None
            or not isinstance(body.get("name"), str)
            or not body["name"]
            or not isinstance(values, dict)
            or not all(
                isinstance(key, str) and isinstance(value, str) for key, value in values.items()
            )
        ):
            raise ValueError('Body must be {"name": "<entry>", "values": {"NAME": "value"}}')
        return body["name"], values

    def custom_body(body: Any) -> Any:
        """A server the Catalogue doesn't offer, written the way an add from it is."""
        if body is None or not isinstance(body.get("name"), str) or not body["name"]:
            raise ValueError(
                'Body must be {"name": "<server>", "url": ... } or {..., "command": ...}'
            )
        return (body,)

    def server_body(body: Any) -> Any:
        """The block a save rewrites, whole: the transport, the arguments and the values."""
        if body is None:
            raise ValueError(
                'Body must describe the server\'s configuration: {"transport": ...}'
            )
        return (body,)

    def access_body(body: Any) -> Any:
        """The address the browser ended on, handed back from the page that received it."""
        if body is None or not isinstance(body.get("url"), str) or not body["url"]:
            raise ValueError('Body must be {"url": "<the address the browser ended on>"}')
        return (body["url"],)

    def access_site_body(body: Any) -> Any:
        """The site the app is served from, when it knows one: the page the flow comes back to.

        Optional, because a bot that is linked has that address on its own record, which is where the
        user really reaches it. An app that names a site is the one an unlinked bot has in front of
        it, and what it names is used only where the request's own origin bears it out — so a caller
        can't register a redirect for a site it isn't — or where that origin is the Android or Mac
        app's own (``link.SHELL_ORIGINS``) and the site is https (ADR 0324). Anything else, a value that isn't an address
        included, is no claim at all: it falls through to the link record, and a bot with neither is
        refused rather than minting a flow with nowhere to return to.
        """
        site = body.get("site") if isinstance(body, dict) else None
        if site is None:
            return (None,)
        if not isinstance(site, str) or not site.strip():
            raise ValueError('Body must be {"site": "<the site the app is served from>"} or empty')
        return (site.strip(),)

    def request_origin(request: "web.Request") -> List[Any]:
        """The origin a request was made from, as ``mcp.start_access`` checks a site against.

        The `Origin` header is a browser's own word for where a request came from, and a cross-origin
        POST to this bot carries it; `Host` is the fallback for a caller that sends none. Neither
        present is no origin at all, which leaves the site the body names unused.
        """
        origin = request.headers.get("Origin")
        if not origin:
            host = request.headers.get("Host")
            origin = f"{request.scheme}://{host}" if host else None
        return [origin]

    # The bot's servers and Hermes's Catalogue: what the tab's rows are built from. Neither connects
    # anything nor writes.
    list_mcp_servers = mcp_route(mcp.read, "servers", named=False)
    list_mcp_catalogue = mcp_route(mcp.catalogue, "entries", named=False)

    # One entry of the Catalogue with the values it declares: what the form that adds it is built
    # from. Nothing is written.
    get_mcp_catalogue_entry = mcp_route(mcp.entry, "entry")

    # An add runs Hermes's own catalogue machinery and config write — and its environment writer for
    # the values the entry declares secret — then its reconcile, so the server is live for this
    # bot's next turn and no other bot's config is touched.
    install_mcp_server = mcp_route(mcp.install, "servers", named=False, body=install_body)
    add_custom_mcp_server = mcp_route(mcp.custom, None, named=False, body=custom_body)

    # A toggle, a removal, a save and the Server access flow all write this bot's own config through
    # Hermes's writer and reconcile; a server a Hermes plugin provides is refused there.
    set_mcp_server_enabled = mcp_route(mcp.set_enabled, "server", body=_enabled_body)
    remove_mcp_server = mcp_route(mcp.remove, "servers")
    save_mcp_server = mcp_route(mcp.edit, None, body=server_body)
    start_mcp_access = mcp_route(
        mcp.start_access,
        "access",
        unavailable=mcp.UNAVAILABLE_ACCESS,
        body=access_site_body,
        context=request_origin,
    )
    deliver_mcp_access = mcp_route(
        mcp.deliver_access,
        "access",
        unavailable=mcp.UNAVAILABLE_ACCESS,
        body=access_body,
    )

    # Config's block and Tools' cache: reads of what a registration wrote, connecting nothing, so
    # opening a server's sheet cannot spawn it. Only the probe reaches the server — one connect,
    # list and disconnect — which is why it is the tap's POST.
    get_mcp_server = mcp_route(mcp.detail, "server")
    read_mcp_tools = mcp_route(mcp.tools, "tools")
    probe_mcp_tools = mcp_route(mcp.probe_tools, "tools")

    list_skills = skill_route(skill_catalog.read, "list", named=False)
    set_skill_enabled = skill_route(
        skill_catalog.set_enabled,
        "skill",
        body=_enabled_body,
        unavailable=skill_catalog.UNAVAILABLE_WRITE,
    )
    view_skill = skill_route(
        skill_catalog.view, "skill", unavailable=skill_catalog.UNAVAILABLE_VIEW
    )
    read_skill_file = skill_route(
        skill_catalog.file,
        "skill.file",
        query="path",
        unavailable=skill_catalog.UNAVAILABLE_VIEW,
    )
    remove_skill = skill_route(
        skill_catalog.remove, "list", unavailable=skill_catalog.UNAVAILABLE_REMOVE
    )

    def market_route(
        call: Any, *asked: str, body: Optional[Any] = None
    ) -> Any:
        """A route into the marketplace (``market.py``): ``asked`` are the query's words, in order.

        A listing is named by its id in the query or the body, never in the path: an id holds slashes.
        """
        return _plugin_route(
            web,
            call,
            guard=unauthorized,
            profile=_request_profile,
            read_body=json_body,
            error=market.MarketError,
            answer=lambda found: found,
            named=False,
            unavailable=market.UNAVAILABLE,
            body=body,
            context=(lambda request: [request.query.get(one) for one in asked]) if asked else None,
        )

    def market_add_body(body: Any) -> Any:
        """The listing, the values it asked for, whether a scan's warning was read and passed, and
        the app's name for the bot, which a canvas keeps."""
        values = body.get("values", {}) if body is not None else None
        if (
            body is None
            or not isinstance(body.get("id"), str)
            or not isinstance(values, dict)
            or not all(isinstance(k, str) and isinstance(v, str) for k, v in values.items())
        ):
            raise ValueError('Body must be {"id": "<listing>", "values": {"NAME": "value"}}')
        bot = body.get("profile_id")
        return body["id"], values, body.get("anyway") is True, bot if isinstance(bot, str) else None

    def market_held_body(body: Any) -> Any:
        """Something the bot has: the listing it is, and the name the bot has it under."""
        if body is None or not isinstance(body.get("id"), str) or not isinstance(body.get("local"), str):
            raise ValueError('Body must be {"id": "<listing>", "local": "<its name on the bot>"}')
        return body["id"], body["local"]

    def market_switch_body(body: Any) -> Any:
        return (*market_held_body(body), *_enabled_body(body))

    def market_allow_body(body: Any) -> Any:
        if body is None or not isinstance(body.get("id"), str) or not isinstance(body.get("allow"), bool):
            raise ValueError('Body must be {"id": "<listing>", "allow": true}')
        return body["id"], body["allow"]

    market_home = market_route(market.home, "tab")
    market_shelf = market_route(market.shelf, "tab", "shelf")
    market_search = market_route(market.search, "tab", "q")
    market_item = market_route(market.item, "id")
    market_added = market_route(market.added)
    market_add = market_route(market.add, body=market_add_body)
    market_allow = market_route(market.allow, body=market_allow_body)
    market_switch = market_route(market.switch, body=market_switch_body)
    market_remove = market_route(market.remove, body=market_held_body)

    async def market_jobs(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        return web.json_response({"jobs": market.jobs(_request_profile())})

    async def market_picture(request: "web.Request") -> "web.Response":
        """A listing's picture, as bytes and a type read from them, which a stranger can't choose."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            body, kind = await asyncio.to_thread(
                market.picture, _request_profile(), request.query.get("id"), request.query.get("cover")
            )
        except market.MarketError as refused:
            return _error(web, str(refused), refused.status)
        return web.Response(
            body=body,
            content_type=kind,
            headers={
                "Cache-Control": "private, max-age=604800",
                "X-Content-Type-Options": "nosniff",
                "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
            },
        )

    async def market_screen(request: "web.Request") -> "web.Response":
        """A Gallery canvas's screenshot, as WebP bytes the store's index pinned by their hash."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        query = request.query
        try:
            body = await asyncio.to_thread(
                market.screen, _request_profile(), query.get("id"), query.get("n"), query.get("theme")
            )
        except market.MarketError as refused:
            return _error(web, str(refused), refused.status)
        return web.Response(
            body=body,
            content_type="image/webp",
            headers={
                "Cache-Control": "private, max-age=604800",
                "X-Content-Type-Options": "nosniff",
                "Content-Security-Policy": "default-src 'none'; sandbox",
            },
        )

    async def set_fallbacks(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            entries = host_model.clean_fallbacks(await json_body(request))
        except ValueError as error:
            return _error(web, str(error), 400)

        # Both on the loop thread, where the request's profile scope is visible: the worker
        # re-enters it, so each pick is checked against this profile's credentials.
        config_path = host_config_path()
        scope = profile_scope()

        def run() -> List[Dict[str, str]]:
            with scope():
                return host_model.set_fallbacks(config_path, entries)

        try:
            fallbacks = await asyncio.to_thread(run)
        except ValueError as error:
            return _error(web, str(error), 400)
        except ImportError:
            return _error(web, "This Hermes version can't switch models from here.", 501)
        return web.json_response({"object": "gots.fallbacks", "fallbacks": fallbacks})

    async def get_delegation(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        config_path = host_config_path()
        scope = profile_scope()

        def run() -> Tuple[Optional[Dict[str, str]], bool]:
            with scope():
                return (
                    host_model.read_delegation(config_path),
                    host_model.delegation_is_custom(config_path),
                )

        try:
            pick, custom = await asyncio.to_thread(run)
        except ImportError:
            return _error(web, "This Hermes version can't read models from here.", 501)
        return web.json_response(
            {"object": "gots.delegation", "delegation": pick, "custom": custom}
        )

    # A level a cached app's row still reads and writes, and nothing acts on: the reminder runs at a
    # fixed interval whatever it says (progress.py, ADR 0194).
    async def get_reminders(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            held = await asyncio.to_thread(progress.level, store_path())
        except Exception:
            # A store that can't be read is said, not guessed at: the app's row reads the failure.
            return _error(web, "Couldn't read this bot's reminders setting.", 503)
        return web.json_response(progress.record(held))

    async def set_reminders(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request) or {}
        try:
            held = await asyncio.to_thread(progress.set_level, store_path(), body.get("level"))
        except ValueError as error:
            return _error(web, str(error), 400)
        except Exception:
            return _error(web, "Couldn't save this bot's reminders setting.", 503)
        return web.json_response(progress.record(held))

    async def get_webbridge(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        held = await asyncio.to_thread(webbridge.settings, store_path())
        # A reader opening the setting while WebBridge is in use is waiting on how the daemon is, so
        # this asks it now; a built-in-only bot never waits on a computer it doesn't use.
        answer = None
        if webbridge.asks(held):
            answer = await asyncio.to_thread(webbridge.probe, held["url"])
        return web.json_response(webbridge.record(held, answer))

    async def set_webbridge(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        try:
            before = await asyncio.to_thread(webbridge.settings, store_path())
            held = await asyncio.to_thread(webbridge.save, store_path(), body)
        except webbridge.Refused as refused:
            return _error(web, str(refused), 400, refused.code)
        except Exception:
            return _error(web, "Couldn't save this bot's WebBridge setting.", 503)
        # Only a write that moved the address or the mode is about the daemon: a switch saved alone
        # answers with no status rather than wait out a sleeping computer for one.
        answer = None
        if webbridge.asks(held, before):
            answer = await asyncio.to_thread(webbridge.probe, held["url"])
        return web.json_response(webbridge.record(held, answer))

    async def control_webbridge(request: "web.Request") -> "web.Response":
        """Who drives the user's Chrome: ``human`` keeps the bot's webbridge_* tools out until it is
        given back, as ``POST browser/control`` does for the built-in browser."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        who = body.get("control") if isinstance(body, dict) else None
        try:
            answer = webbridge.hold(store_path(), who)
        except webbridge.Refused as refused:
            return _error(web, str(refused), 400, refused.code)
        return web.json_response({"object": "gots.webbridge.control", **answer})

    def speed_route(work: Callable[..., Any], status: int = 200, starts: bool = False):
        """One of the speed test's routes: the key, this bot's store, the work off the loop, and a
        refusal in the module's own words. ``starts`` hands the test it made to its engine."""

        async def handler(request: "web.Request") -> "web.Response":
            denied = unauthorized(request)
            if denied is not None:
                return denied
            path = store_path()
            args: List[Any] = [path]
            if "test_id" in request.match_info:
                args.append(request.match_info["test_id"])
            if starts:
                body = await json_body(request)
                if body is None:
                    return _error(web, "Body must be a JSON object", 400)
                args.append(body)
            try:
                answer = await asyncio.to_thread(work, *args)
            except speed_test.Refused as refused:
                return _error(web, str(refused), refused.status)
            except Exception:
                logger.warning("gots: a speed-test route failed", exc_info=True)
                return _error(web, "Couldn't read this bot's speed tests.", 503)
            if starts:
                speed_test.spawn(
                    adapter,
                    path,
                    answer["id"],
                    _request_profile(),
                    request.headers.get("Authorization"),
                )
                answer = speed_test.view(path, answer)
            if isinstance(answer, list):
                answer = {"object": f"{speed_test.OBJECT}.list", "tests": answer}
            elif answer is None:
                answer = {"object": f"{speed_test.OBJECT}.removed"}
            else:
                answer = {"object": speed_test.OBJECT, "test": answer}
            return web.json_response(answer, status=status)

        return handler

    def automation_route(work: Callable[..., Any], key: Optional[str], status: int = 200, takes: bool = False):
        """One of the automations' routes. An automation can use any bot's tools, so only the host's
        main profile opens them: a named bot's own key must not reach its siblings'. ``key`` names the
        answer; without one, ``work`` answers the body's own fields."""

        async def handler(request: "web.Request") -> "web.Response":
            denied = unauthorized(request)
            if denied is not None:
                return denied
            path = store_path()
            if request.match_info.get("profile") or link.profile_name(home_of(path)) != "default":
                return _error(web, "Only the main profile opens this host's automations.", 403, "not_default_profile")
            args: List[Any] = [path, automation_bots()]
            args += [request.match_info[one] for one in ("automation_id", "run_id", "seq") if one in request.match_info]
            if takes:
                body = await json_body(request)
                if body is None:
                    return _error(web, "Body must be a JSON object", 400)
                args.append(body)
            try:
                answer = await asyncio.to_thread(work, *args)
            except (automations.Refused, mcp.McpError) as refused:
                return _error(web, str(refused), refused.status, getattr(refused, "code", None))
            except Exception:
                logger.warning("gots: an automations route failed", exc_info=True)
                return _error(web, "Couldn't reach this host's automations.", 503)
            named = answer if key is None else {key: answer}
            return web.json_response({"object": automations.OBJECT, **named}, status=status)

        return handler

    def edited_copy(body: Dict[str, Any]) -> int:
        """Which copy of the automation a write was made from: the ``updated_at`` it was read with."""
        if type(body.get("base")) is not int:
            raise automations.Refused("Say which copy this was made from.")
        return body["base"]

    def save_automation(path: Path, bots: Dict[str, Path], automation_id: str, body: Dict[str, Any]) -> Dict[str, Any]:
        return automations.update(path, bots, automation_id, body, edited_copy(body))

    def turn_automation(path: Path, bots: Dict[str, Path], automation_id: str, body: Dict[str, Any]) -> Dict[str, Any]:
        on = body.get("on") is True
        return automations.set_on(path, bots, automation_id, on, edited_copy(body) if on else None)

    def run_automation(path: Path, bots: Dict[str, Path], automation_id: str) -> Dict[str, Any]:
        run_id = automations.begin(path, automation_id, automations.HAND)
        automations.spawn(path, bots, run_id)
        return automations.read_run(path, run_id)

    def list_automation_tools(path: Path, bots: Dict[str, Path]) -> Dict[str, Any]:
        return {"bots": automation_calls.catalogue(bots), "code": automation_code.engine() is not None}

    def remove_automation(path: Path, bots: Dict[str, Path], automation_id: str) -> Dict[str, Any]:
        automations.remove(path, bots, automation_id)
        return {}

    def read_automation_tools(path: Path, bots: Dict[str, Path], body: Dict[str, Any]) -> Dict[str, Any]:
        if body.get("bot") not in bots or not isinstance(body.get("server"), str):
            raise automations.Refused("Name a bot on this host and one of its servers.")
        return automation_calls.read_tools(bots, body["bot"], body["server"])

    async def get_model_timeout(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        held = await asyncio.to_thread(model_timeout.seconds, store_path())
        return web.json_response(model_timeout.record(held))

    async def set_model_timeout(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request) or {}
        try:
            held = await asyncio.to_thread(model_timeout.set_seconds, store_path(), body.get("seconds"))
        except ValueError as error:
            return _error(web, str(error), 400)
        except Exception:
            return _error(web, "Couldn't save this bot's model timeout.", 503)
        return web.json_response(model_timeout.record(held))

    def vault_route(work: Callable[[Dict[str, Any]], Any], answer: Callable[[Any], Dict[str, Any]], failed: str):
        """One of the vault's routes: the key, this bot's profile, the work off the loop, and an
        answer in words for every way it can end — a refusal with its code, and anything else as
        ``failed`` (502), so a broken backend never reads as a wrong master password."""

        async def handler(request: "web.Request") -> "web.Response":
            denied = unauthorized(request)
            if denied is not None:
                return denied
            body = await json_body(request) if request.method == "POST" else None
            scope = profile_scope()

            def run() -> Any:
                with scope():
                    return work(body or {})

            try:
                found = await asyncio.to_thread(run)
            except vault.Refusal as refusal:
                return _error(web, str(refusal), refusal.status, refusal.code)
            except Exception:
                logger.warning(f"gots: {failed[:-1].lower()}", exc_info=True)
                return _error(web, failed, 502, "vault_failed")
            finally:
                # Nothing here keeps the body past the request. Python can't wipe a string, so this
                # only drops the handler's own reference; the claim is "never stored", not "erased".
                body = None
            return web.json_response(answer(found))

        return handler

    get_vault = vault_route(
        lambda _body: vault.sources(),
        lambda rows: {"object": "gots.vault", "sources": rows},
        "Couldn't read this bot's password managers.",
    )
    unlock_vault = vault_route(
        lambda body: vault.unlock(body.get("name"), body.get("password")),
        lambda unlocked: {"object": "gots.vault_unlock", **unlocked},
        "Couldn't reach this bot's password manager.",
    )
    lock_vault = vault_route(
        lambda body: vault.lock(body.get("name")),
        lambda rows: {"object": "gots.vault_lock", "locked": True, "sources": rows},
        "Couldn't lock this bot's password manager.",
    )

    async def set_delegation(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            pick = host_model.clean_delegation(await json_body(request))
        except ValueError as error:
            return _error(web, str(error), 400)

        # Both on the loop thread, where the request's profile scope is visible: the worker
        # re-enters it, so the pick is checked against this profile's credentials.
        config_path = host_config_path()
        scope = profile_scope()

        def run() -> Optional[Dict[str, str]]:
            with scope():
                return host_model.set_delegation(config_path, pick)

        try:
            saved = await asyncio.to_thread(run)
        except ValueError as error:
            return _error(web, str(error), 400)
        except ImportError:
            return _error(web, "This Hermes version can't switch models from here.", 501)
        return web.json_response({"object": "gots.delegation", "delegation": saved})

    def profile_scope():
        # The API server's own per-profile scope (home and secrets) for the request being served, or
        # nothing when this Hermes has none.
        enter = getattr(adapter, "_profile_scope", None)
        profile = _request_profile()
        if not callable(enter):
            return contextlib.nullcontext
        return lambda: enter(profile)

    def host_config_path() -> Path:
        # On the loop thread, like store_path.
        from hermes_constants import get_hermes_home

        return Path(get_hermes_home()) / "config.yaml"

    def store_path() -> Path:
        # On the loop thread: the API server scopes get_hermes_home() to the request's profile, and
        # reading it here settles the path before any of the work goes to a thread.
        return current_path()

    def profile_home() -> Path:
        # On the loop thread, for the reason store_path is.
        from hermes_constants import get_hermes_home

        return Path(get_hermes_home())

    def rooms_home() -> Any:
        # On the loop thread, like store_path: the Host a projection asks is the gateway of the
        # profile this request is for.
        return _stored(profile_home, None, "this profile's home")

    async def projected_rooms() -> Dict[str, Dict[str, Any]]:
        """The Host's rooms as chat-list records, projected on every read of this bot's list.

        A room is the Host's, so it is read rather than stored: a device that has never opened one
        still gets its row, and nothing can edit a room through the chat list (rooms.py, ADR 0116).
        """
        return await asyncio.to_thread(rooms.chat_records, home=rooms_home())

    def bot_name() -> str:
        """The bot this answer is for, as a chat id may carry it: its Hermes profile's own name.

        A single-profile gateway resolves no prefix, so the request's profile is None there and the
        home's own name answers instead. Two bots reaching this host by different profiles key their
        Mains apart (`chats.main_id`), and neither takes the other's record.
        """
        return _request_profile() or link.profile_name(profile_home())

    async def main_session(records: Dict[str, Dict[str, Any]]) -> Dict[str, Any]:
        """This bot's Main: a Gots chat of the bot's own, minted once into this store.

        Main is one conversation the bot lives in for its whole life, so it is this plugin's own
        chat (``chats.own_main``), not Hermes's canonical Bot Chat: the record is minted once, keyed
        by the bot and a session id derived from the store's path, and every answer after it names
        the same chat. Hermes's Bot Chat is never resolved, minted, re-owned or adopted for Main.
        """
        return await asyncio.to_thread(
            chats.own_main, records, store_path(), int(time.time() * 1000), bot_name()
        )

    async def merged_chats(records: Dict[str, Dict[str, Any]]) -> Dict[str, Dict[str, Any]]:
        """The list a device is answered with: this bot's chats, and its rooms under their marks.

        One door for both routes, so a read and a merge can never answer a different list. A room's
        mark record is no chat (chats.carries_room_marks): answered as one it would be an untitled row
        in every list. The projection is written last — a room's row is a read of the Host's room,
        never a stored chat (ADR 0116), and the Host's own fields on it stay the Host's (ADR 0157).

        Hermes's own archive flag is laid over the answer, read once per request: a chat archived on
        the Dashboard leaves this list and an unarchive there brings it back, since a chat's archive
        is Hermes's and not this store's (chats.carrying_archive, ADR 0159). A store that can't say —
        no ``state.db``, no ``archived`` column — answers no flags, and every row stands as it was.

        Hermes's pin comes with it, from the same pass: a pin made on the Dashboard stands the row in
        this list's pinned group, and a pin made here is already Hermes's (chats.carrying_pin, ADR
        0204). It is laid in one way only, so a device's own pin is never taken off it.

        Main is laid over that, last and on top: exactly one record flagged ``main`` (chats.carrying_main,
        G9), the bot's own chat from ``chats.own_main``, keyed by the bot and the session. It runs
        after the archive, since a retired Main record keeps its host archive off the row it is.

        Each record is dated at its session's newest activity (chats.carrying_activity, ADR 0371),
        so a session at work shows its last message's time rather than its last send's.

        The store is read in one pass (a session's flags and its title together, ``sessions.
        list_state``) beside the Host's rooms, which are a projection and not a read of this store:
        neither waits on the other, and neither waits on the answer.
        """
        kept = {
            chat_id: record
            for chat_id, record in records.items()
            if not chats.carries_room_marks((record or {}).get("value"))
        }
        home = profile_home()
        state, rooms_projected = await asyncio.gather(
            asyncio.to_thread(sessions.list_state, home), projected_rooms()
        )
        carried = chats.carrying_pin(
            chats.carrying_archive(
                {**kept, **rooms.carrying_marks(rooms_projected, records)}, state.archived
            ),
            state.pinned,
        )
        return chats.carrying_main(
            chats.carrying_activity(carried, state.activity),
            await main_session(records),
            bot_name(),
        )

    async def list_chats(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        records = await asyncio.to_thread(chats.read, store_path())
        return web.json_response({"object": "gots.chats", "chats": await merged_chats(records)})

    async def merge_chats(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            body = await request.json()
        except ValueError:
            return _error(web, "Body must be JSON", 400)
        try:
            records = await asyncio.to_thread(
                chats.merge, store_path(), (body or {}).get("chats") if isinstance(body, dict) else None
            )
        except chats.InvalidChats as error:
            return _error(web, str(error), 400)
        return web.json_response({"object": "gots.chats", "chats": await merged_chats(records)})

    async def list_reads(request: "web.Request") -> "web.Response":
        """The read statuses this host holds, or the ones that moved after ``since``.

        A device adopts what it is answered, so the later moment of each stands here and on every
        device that reads it; ``since`` is a moment and not a cursor, and leaving it out answers
        every status, which is what a first look asks for (``reads.py``, ADR 0254).
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        since = request.query.get("since")
        try:
            after = int(since) if since is not None else None
        except ValueError:
            return _error(web, "since must be a moment", 400)
        held = await asyncio.to_thread(reads.read, store_path(), after)
        return web.json_response({"object": "gots.reads", "reads": held})

    async def merge_reads(request: "web.Request") -> "web.Response":
        """Takes this device's statuses, keeps the later of each and answers every one this holds.

        The answer is the whole map rather than what this batch changed, so one request both writes
        a read and learns the reads made elsewhere; the merge is forward-only, so two devices reading
        the same item keep the later moment rather than fighting (``reads.py``, ADR 0254).
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            body = await request.json()
        except ValueError:
            return _error(web, "Body must be JSON", 400)
        try:
            held = await asyncio.to_thread(
                reads.merge,
                store_path(),
                (body or {}).get("reads") if isinstance(body, dict) else None,
            )
        except reads.InvalidReads as error:
            return _error(web, str(error), 400)
        return web.json_response({"object": "gots.reads", "reads": held})

    async def list_inbox(request: "web.Request") -> "web.Response":
        """Unread routine answers for this bot, newest first, or one run's items read or not."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        run = request.query.get("run") or None
        held = await asyncio.to_thread(inbox.items, store_path(), run)
        return web.json_response({"object": "gots.inbox", "items": held})

    async def read_inbox(request: "web.Request") -> "web.Response":
        """Marks the named inbox items read and answers the unread items left."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            body = await request.json()
        except ValueError:
            return _error(web, "Body must be JSON", 400)
        if not isinstance(body, dict):
            return _error(web, "Body must be an object", 400)
        try:
            left = await asyncio.to_thread(inbox.mark_read, store_path(), body.get("ids"))
        except inbox.InvalidInbox as error:
            return _error(web, str(error), 400)
        return web.json_response({"object": "gots.inbox", "items": left})

    async def start_inbox_chat(request: "web.Request") -> "web.Response":
        """Starts a new chat from an inbox item, seeding its session with the answer as its first row."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            body = await request.json()
        except ValueError:
            return _error(web, "Body must be JSON", 400)
        if not isinstance(body, dict):
            return _error(web, "Body must be an object", 400)
        try:
            answer = await asyncio.to_thread(
                inbox.start_chat,
                store_path(),
                request.match_info["item_id"],
                body.get("chat_id"),
                body.get("session_id"),
            )
        except inbox.InvalidInbox as error:
            return _error(web, str(error), 400)
        except inbox.NotFound as error:
            return _error(web, str(error), 404)
        except inbox.StoreUnavailable as error:
            return _error(web, str(error), 502)
        return web.json_response({"object": "gots.inbox.chat", **answer})

    async def is_main_session(session_id: str) -> bool:
        """Whether this chat's session is the bot's Main: the session ``chats.own_main_id`` names.

        The record's own copy of the flag is projection-only until a device merges it back, so it is
        no answer here: Main is the bot's own chat (G2), and its session — or the session a
        compaction moved it to — is the one the store's Main record carries.
        """
        home = profile_home()
        resolved = await asyncio.to_thread(sessions.chat_session, home, session_id)
        return resolved == chats.own_main_id(store_path())

    async def archive_chat(request: "web.Request") -> "web.Response":
        """A chat set aside, or brought back: Hermes's own archive flag, and the chat's record.

        Archive is Hermes's feature and not a Gots mark (ADR 0159), so the flag in the profile's
        ``state.db`` is written where the chat's session lives — through its live tip, so a compacted
        chat archives as a unit. The record takes the same flag as well: that is what reaches every
        device through the ordinary merge, and what a chat still reads as once its session has gone.

        ``host`` says whether Hermes's own session took the flag. A store with no ``archived`` column,
        or no store at all, answers ``false`` and the app keeps its own mark, which is the behaviour
        every device had before this route existed.

        Main is refused (409) rather than archived: it is the bot's one permanent conversation, and a
        retired Main is not one the app can put away (G2). An **unarchive** is always allowed, though
        — a device that put a Main away before the projection's flag reached it has to be able to
        bring the row back, and a refusal there would strand it under the Archived pill.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be JSON", 400)
        archived = body.get("archived")
        if not isinstance(archived, bool):
            return _error(web, "archived must be true or false", 400)
        chat_id = request.match_info["chat_id"].strip()
        try:
            host = await archive_one(chat_id, archived)
        except ArchiveRefused as refused:
            return _error(web, refused.words, refused.status)
        return web.json_response(
            {"object": "gots.chat.archived", "archived": archived, "host": host}
        )

    async def archive_one(chat_id: str, archived: bool) -> bool:
        """One chat's archive, as the route and a batch both write it: whether Hermes's own session
        took the flag (``False`` on a store without one, where the record's mark is the archive), or an
        ``ArchiveRefused`` with the status and the words the refusal answers with."""
        record = await asyncio.to_thread(chats.one, store_path(), chat_id)
        value = (record or {}).get("value")
        session_id = value.get("hermesSessionId") if isinstance(value, dict) else None
        home = profile_home()
        # Main is the bot's permanent conversation: not archivable, not deletable, and offered no mark
        # by any surface (G2), so the route asks the resolver the projection asks (``is_main_session``).
        if isinstance(session_id, str) and session_id and archived:
            if await is_main_session(session_id):
                raise ArchiveRefused(409, "Main can't be archived.")
        if not isinstance(session_id, str) or not session_id:
            # A room and a chat nothing has been said in have no session of their own: a room keeps
            # its own mark (ADR 0157), and there is nothing here for Hermes to archive.
            raise ArchiveRefused(404, "No such chat.")
        reason = await asyncio.to_thread(
            sessions.set_archived, home, session_id, archived
        )
        # Always, whatever the host answered: the flag is every device's way to hear of it, and a
        # chat whose session has gone still reads as one the reader put away.
        await asyncio.to_thread(chats.set_archived, store_path(), chat_id, archived, int(time.time() * 1000))
        logger.debug("gots: archive of %s: %s", chat_id, reason or "host")
        return reason is None

    # The batches this process is working, held so the loop never drops a task it was handed.
    batch_tasks: Set["asyncio.Task[None]"] = set()

    async def batch_archive(row: Dict[str, str], ctx: Dict[str, Any]) -> Optional[str]:
        """A row's archive: a session's recorded close, then the flag `chats/{id}/archived` writes."""
        # A room's archive is its own mark, carried by the chat merge (ADR 0157): nothing here.
        if row["kind"] == "room":
            return None
        # A session's work is closed before its flag, as its own Archive orders them (ADR 0235).
        if row["kind"] == "session" and row.get("session"):
            await asyncio.to_thread(closes.start, ctx["path"], ctx["home"], row["session"])
        try:
            await archive_one(row["id"], True)
        except ArchiveRefused as refused:
            # No session on this host for the chat — one nothing was said in — is not a refusal: the
            # device's mark, carried by the merge, is the whole of its archive.
            if refused.status != 404:
                return refused.words
        return None

    async def batch_delete(row: Dict[str, str], ctx: Dict[str, Any]) -> Optional[str]:
        """A row's delete: a room's disband, or a session's recorded close and a chat's tombstone —
        the one the device's own delete writes, here sooner and whether or not the app stays open."""
        if row["kind"] == "room":
            try:
                await asyncio.to_thread(
                    rooms.disband_room, row["id"], f"batch-{ctx['batch']}", home=ctx["profile"]
                )
            except rooms.RoomError as error:
                return str(error)
            return None
        if row["kind"] == "session" and row.get("session"):
            await asyncio.to_thread(closes.start, ctx["path"], ctx["home"], row["session"])
        await asyncio.to_thread(chats.tombstone, ctx["path"], row["id"])
        return None

    # One act per verb: a verb `batch.VERBS` gains without a row here is a missing key, not a delete.
    batch_acts = {"archive": batch_archive, "delete": batch_delete}

    async def work_batch(ctx: Dict[str, Any], verb: str, rows: List[Dict[str, str]]) -> None:
        act = batch_acts[verb]
        try:
            for row in rows:
                try:
                    refusal = await asyncio.wait_for(act(row, ctx), batch.ROW_TIMEOUT_S)
                except Exception as error:  # noqa: BLE001 — one row never stops the rest
                    logger.warning("gots: batch %s row %s failed: %s", ctx["batch"], row["id"], error)
                    refusal = "That row couldn't be written on the host."
                batch.settle(ctx["store"], ctx["batch"], row["id"], refusal)
        finally:
            # A batch that dies — the loop shutting down — still ends, so no reader sees it run for ever.
            batch.finish(ctx["store"], ctx["batch"])

    async def start_batch(request: "web.Request") -> "web.Response":
        """A selection's Archive or Delete, taken whole and finished here (batch.py, ADR 0245).

        Answers 202 before any row is written: the rows are worked on this host whether the app that
        asked stays open or not, each through the write its own route makes. The id is the app's, so
        the same press sent twice reads back the batch it already started.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        try:
            batch_id, verb, rows = batch.parse(body)
        except batch.BatchError as error:
            return _error(web, str(error), 400)
        path = store_path()
        store = str(path)
        record, started = batch.begin(store, batch_id, verb, len(rows))
        if started:
            # Everything the request scoped is settled here, so the task outliving it reads no scope.
            ctx = {
                "batch": batch_id,
                "store": store,
                "path": path,
                "home": hermes_home(),
                "profile": profile_home(),
            }
            task = asyncio.get_running_loop().create_task(work_batch(ctx, verb, rows))
            batch_tasks.add(task)
            task.add_done_callback(batch_tasks.discard)
        return web.json_response(record, status=202)

    async def read_batch(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        batch_id = request.match_info["batch_id"].strip()
        record = await asyncio.to_thread(batch.read, str(store_path()), batch_id)
        if record is None:
            # Never a 404: the app reads one as a plugin without the route.
            return web.json_response({"object": "gots.batch", "id": batch_id, "state": "none"})
        return web.json_response(record)

    async def pin_chat(request: "web.Request") -> "web.Response":
        """A chat pinned, or unpinned: Hermes's own pin flag, which is what spares it from the sweep.

        A pin is Hermes's, as an archive is (ADR 0159, ADR 0204): the flag in the profile's
        ``state.db`` is what keeps the session at the top of `hermes sessions list` and — the reason
        this route exists — what makes Hermes's idle auto-archive sweep leave it alone, since the
        sweep knows nothing of Gots's own record. The chat's record is the app's own write: it carries
        the clock the pinned group is ordered by, which Hermes's bare flag has no field for.

        ``host`` says whether Hermes's own session took the flag. A store with no ``pinned`` column,
        or no store at all, answers ``false`` and the app keeps its pin on the device, which is the
        behaviour every device had before this route existed.

        Main is refused (409) when pinning, as it is for the archive: it is the bot's one permanent
        conversation and stands where it stands (G2). An **unpin** is always allowed, so a device that
        pinned a chat before it became Main can still take the pin off.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be JSON", 400)
        pinned = body.get("pinned")
        if not isinstance(pinned, bool):
            return _error(web, "pinned must be true or false", 400)
        chat_id = request.match_info["chat_id"].strip()
        record = await asyncio.to_thread(chats.one, store_path(), chat_id)
        value = (record or {}).get("value")
        session_id = value.get("hermesSessionId") if isinstance(value, dict) else None
        if not isinstance(session_id, str) or not session_id:
            # A room and a chat nothing has been said in have no session of their own: a room's pin is
            # the reader's own mark (ADR 0157), and there is nothing here for Hermes to pin.
            return _error(web, "No such chat.", 404)
        if pinned and await is_main_session(session_id):
            return _error(web, "Main can't be pinned.", 409)
        reason = await asyncio.to_thread(sessions.set_pinned, profile_home(), session_id, pinned)
        logger.debug("gots: pin of %s: %s", chat_id, reason or "host")
        return web.json_response(
            {"object": "gots.chat.pinned", "pinned": pinned, "host": reason is None}
        )

    async def create_room(request: "web.Request") -> "web.Response":
        """A room of this Host's bots, under the id the app minted for it (rooms.py, ADR 0117)."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be JSON", 400)
        room_id = minted(body.get("room_id"))
        if room_id is None:
            return _error(web, "A room needs the room_id the app minted for it.", 400)
        # A room's name is the only thing the app can give that the Host has no way to infer: refused
        # here, where it can be said, rather than answered as a row titled by its own id.
        name = body.get("name")
        if not isinstance(name, str) or not name.strip():
            return _error(web, "A room needs a name.", 400)
        home = profile_home()
        try:
            found = await asyncio.to_thread(
                rooms.create_room, room_id, body.get("name"), body.get("members"), home=home
            )
        except rooms.RoomError as error:
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.room.record", **found})

    async def rename_room(request: "web.Request") -> "web.Response":
        """A room under its new name, under the event id the app minted for the rename."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be JSON", 400)
        event_id = minted(body.get("event_id"))
        if event_id is None:
            return _error(web, "A rename needs the event_id the app minted for it.", 400)
        home = profile_home()
        try:
            found = await asyncio.to_thread(
                rooms.rename_room,
                request.match_info["room_id"].strip(),
                event_id,
                body.get("name"),
                home=home,
            )
        except rooms.RoomError as error:
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.room.record", **found})

    async def disband_room(request: "web.Request") -> "web.Response":
        """A room disbanded: the Host stops its work, then answers its tombstone."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        # A disband needs nothing of its body — the room is on the path — but a body it was sent and
        # can't read is refused rather than dropped, since the stop's own id would be lost with it.
        sent = (await request.text()).strip()
        body = await json_body(request) if sent else {}
        if body is None:
            return _error(web, "Body must be JSON", 400)
        cancel_id = minted(body.get("cancel_id"))
        if cancel_id is None and body.get("cancel_id") is not None:
            return _error(web, "The cancel_id must be a string.", 400)
        home = profile_home()
        try:
            found = await asyncio.to_thread(
                rooms.disband_room, request.match_info["room_id"].strip(), cancel_id, home=home
            )
        except rooms.RoomError as error:
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.room.record", **found})

    async def read_room(request: "web.Request") -> "web.Response":
        """One room: the log's delta, its live state and whether it can be written to (rooms.py).

        One read, because a screen asking three times would poll the same Host object three ways;
        `since` is the newest sequence this device drew, so a reload asks only for what it missed.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            since_seq = since_cursor(request)
        except ValueError:
            return _error(web, "The since must be the sequence this device has read to.", 400)
        home = profile_home()
        try:
            found = await asyncio.to_thread(
                rooms.read_room, request.match_info["room_id"].strip(), since_seq, home=home
            )
        except rooms.RoomError as error:
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.room", **found})

    async def send_room_message(request: "web.Request") -> "web.Response":
        """One message into the room, under the event id the app minted for it (rooms.py).

        A message may be files alone: a room's photo or PDF is sent with no words at all, and the
        Host's own payload allows it. A body that is neither words nor files is refused by
        ``rooms.send_message``, which is where the manifest is typed and so the one place that knows
        what a file is; this route refuses only a ``text`` it can't read as words at all.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be JSON", 400)
        event_id = minted(body.get("event_id"))
        if event_id is None:
            return _error(web, "A message needs the event_id the app minted for it.", 400)
        text = body.get("text")
        if text is not None and not isinstance(text, str):
            return _error(web, "A message needs words to send.", 400)
        words = (text or "").strip()
        files = body.get("attachments")
        home = profile_home()
        try:
            found = await asyncio.to_thread(
                rooms.send_message,
                request.match_info["room_id"].strip(),
                event_id,
                words,
                attachments=files,
                home=home,
            )
        except rooms.RoomError as error:
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.room.sent", **found})

    async def approve_room(request: "web.Request") -> "web.Response":
        """The approval a room's member waits on, answered Once or Deny (rooms.py)."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be JSON", 400)
        member_id = minted(body.get("member_id"))
        task_id = minted(body.get("task_id"))
        request_id = minted(body.get("request_id"))
        generation = body.get("execution_generation")
        if member_id is None or task_id is None or request_id is None:
            return _error(web, "An approval needs its member_id, task_id and request_id.", 400)
        if type(generation) is not int or generation < 0:
            return _error(web, "An approval needs the execution_generation it was raised in.", 400)
        choice = body.get("choice")
        if choice not in rooms.CHOICES:
            return _error(web, "An approval is answered Once or Deny.", 400)
        home = profile_home()
        try:
            found = await asyncio.to_thread(
                rooms.approve,
                request.match_info["room_id"].strip(),
                member_id,
                task_id,
                generation,
                request_id,
                choice,
                home=home,
            )
        except rooms.RoomError as error:
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.room.approved", **found})

    async def answer_room(request: "web.Request") -> "web.Response":
        """One member's question answered with the choices the user picked (rooms.py).

        A question is the plugin's own holding for that member's turn, so the answer is the request
        the Host's turn waits on, and one that has already settled is a 409 rather than a second one.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be JSON", 400)
        question_id = minted(body.get("question_id"))
        if question_id is None:
            return _error(web, "An answer needs the question_id it answers.", 400)
        member_id = minted(body.get("member_id"))
        answers = body.get("answers")
        if not isinstance(answers, dict) or not answers:
            return _error(web, "An answer needs the answer to each question.", 400)
        if any(not isinstance(value, (str, list)) for value in answers.values()):
            return _error(web, "An answer is a choice, a list of them, or words.", 400)
        home = profile_home()
        try:
            found = await asyncio.to_thread(
                rooms.answer_question,
                request.match_info["room_id"].strip(),
                member_id,
                question_id,
                answers,
                home=home,
            )
        except rooms.RoomError as error:
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.room.answered", **found})

    async def stop_room(request: "web.Request") -> "web.Response":
        """The round stopped: the Host cancels the room's work, and the log says so (rooms.py)."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        # A stop needs nothing of its body — the room is on the path — but one it was sent and can't
        # read is refused rather than dropped, since the stop's own id would be lost with it.
        sent = (await request.text()).strip()
        body = await json_body(request) if sent else {}
        if body is None:
            return _error(web, "Body must be JSON", 400)
        cancel_id = minted(body.get("cancel_id"))
        if cancel_id is None and body.get("cancel_id") is not None:
            return _error(web, "The cancel_id must be a string.", 400)
        home = profile_home()
        try:
            found = await asyncio.to_thread(
                rooms.stop_room, request.match_info["room_id"].strip(), cancel_id, home=home
            )
        except rooms.RoomError as error:
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.room.stopped", **found})

    async def upload_room_attachment(request: "web.Request") -> "web.Response":
        """One file's bytes onto the Host's own room store, under the upload id the app minted.

        The body is the file itself rather than JSON: a room's file can be megabytes, and wrapping
        it in base64 would cost a third more on the wire for nothing — the Host's own RPC takes the
        base64, and `rooms.upload_attachment` encodes it there. The content-type header is the
        file's type, since that is what the Host stores and what decides its kind; a request with
        none is a binary, which is how a file nothing here recognizes arrives.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        upload_id = minted(request.query.get("upload_id"))
        if upload_id is None:
            return _error(web, "An upload needs the upload_id the app minted for it.", 400)
        name = request.query.get("name", "")
        mime = (request.headers.get("content-type") or "").split(";", 1)[0].strip()
        mime = mime or "application/octet-stream"
        # A body that declares its own length is refused on that length rather than read and then
        # dropped: a file past the room's limit is megabytes this process would hold for nothing. The
        # server's own cap stays the second line, for a body whose length arrived in pieces.
        declared = request.content_length
        if (
            isinstance(declared, int)
            and not isinstance(declared, bool)
            and declared > rooms.ROOM_FILE_BYTES
        ):
            return _error(web, rooms.too_large(name), 413)
        try:
            data = await request.read()
        except web.HTTPRequestEntityTooLarge:
            # The server's own cap refused it before the bytes were read, so the sentence names the
            # room's limit rather than the server's — the one the user can do something about.
            return _error(web, rooms.too_large(name), 413)
        home = profile_home()
        try:
            found = await asyncio.to_thread(
                rooms.upload_attachment,
                request.match_info["room_id"].strip(),
                upload_id,
                name,
                mime,
                data,
                home=home,
            )
        except rooms.RoomError as error:
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.room.attachment", **found})

    async def sign_room_attachment(request: "web.Request") -> "web.Response":
        """Mints an address for one attachment of one room's message, without asking the Host.

        An ``<img>`` can't carry the bot's key, so the app is handed a URL this plugin signed: one
        room, one event and one file, for the minutes a signature lives for. Nothing is read here —
        asking the Host whether the file exists would spend a round trip on every gallery cell
        drawn — because the route the address names checks the signature and then reads through the
        Host, which is where the answer to "may I have this" really lives.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be JSON", 400)
        event_id = minted(body.get("event_id"))
        attachment_id = minted(body.get("attachment_id"))
        if event_id is None or attachment_id is None:
            return _error(web, "An attachment's address needs its event_id and attachment_id.", 400)
        room_id = request.match_info["room_id"].strip()
        path = rooms.attachment_path(room_id, event_id, attachment_id)
        key = await asyncio.to_thread(media.signing_key, store_path())
        # The route beside this one, with the file's own id as its last part: one mint tail for both
        # addresses, so a bot at /p/<profile> keeps its prefix here as it does there (media.py).
        url, expires = media.signed_url(
            request, key, path, _request_profile() or "", {"event": event_id},
            segment=quote(attachment_id, safe=""),
        )
        return web.json_response(
            {
                "object": "gots.room.attachment_url",
                "path": path,
                "url": url,
                "expires": expires,
            }
        )

    async def serve_room_attachment(request: "web.Request") -> "web.StreamResponse":
        """One attachment's bytes, behind the address this plugin signed rather than a key.

        No key is asked for, because a gallery cell is an ``<img>`` and an element carries no header:
        the signature is the permission, and it covers this room, this event and this file alone. A
        token that doesn't cover them — forged, or past its expiry — is a 403 before the Host is
        asked anything, since a spent address is not a question for the Host to answer.
        """
        room_id = request.match_info["room_id"].strip()
        attachment_id = request.match_info["attachment_id"].strip()
        event_id = (request.query.get("event") or "").strip()
        path = rooms.attachment_path(room_id, event_id, attachment_id)
        key = await asyncio.to_thread(media.signing_key, store_path())
        permitted = await asyncio.to_thread(
            media.covers, key, request.query.get(media.URL_PARAM, ""), path, _request_profile() or ""
        )
        if not permitted:
            return _error(web, "That address has run out.", 403)
        home = profile_home()
        try:
            found = await asyncio.to_thread(
                rooms.download_attachment, room_id, event_id, attachment_id, home=home
            )
        except rooms.RoomError as error:
            return _error(web, str(error), error.status)
        attachment = found["attachment"]
        digest = found.get("sha256")
        # One header rule for both serving routes (media.py). A room's bytes have no ranges to
        # answer — the Host hands them over whole — and they are worth the address's own minutes in
        # the browser's private cache, so a picture a screen already drew costs no second download.
        # The Host's digest names those bytes, which is what makes that cache entry checkable.
        headers = media.response_headers(
            attachment["name"],
            attachment["mime"],
            ranges="none",
            cache=f"private, max-age={media.URL_LIFETIME_S}",
            etag=f'"{digest}"' if digest else None,
        )
        # The type is the uploader's, so the browser is told not to read past it: a file handed over
        # as one thing must not be sniffed into another.
        headers["x-content-type-options"] = "nosniff"
        return web.Response(body=found["data"], headers=headers)

    async def session_context(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        asked_id = request.match_info["session_id"]
        session_id = asked_id
        path = store_path()
        db = await host_sessions.open_async(adapter)
        resolve = getattr(db, "resolve_resume_session_id", None)
        if callable(resolve):
            # Compression moves a chat to a child session; its newest calls are recorded there.
            try:
                session_id = await asyncio.to_thread(resolve, session_id) or session_id
            except Exception:
                logger.debug("gots: couldn't resolve session %s", session_id, exc_info=True)
        found = await asyncio.to_thread(context.read, path, session_id) or {}
        changes = await asyncio.to_thread(model_changes.read, path, session_id, asked_id)
        compacted = await asyncio.to_thread(compactions.read, profile_home(), session_id)
        body = {
            "object": "gots.context",
            "session_id": session_id,
            **{field: found.get(field) for field in context.FIELDS},
        }
        # A store that couldn't be read says nothing rather than "no changes", so the app keeps the
        # dividers it already has instead of clearing them.
        if changes is not None:
            body["model_changes"] = changes
        if compacted is not None:
            body["compactions"] = compacted
        # Never a 404 for an unknown session: the app reads a 404 as a missing plugin.
        return web.json_response(body)

    async def read_usage(provider: str) -> Dict[str, Any]:
        scope = profile_scope()

        def run():
            with scope():
                return usage.fetch(provider)

        result = await asyncio.to_thread(run)
        return result if result is not None else {"provider": provider, "plan": None, "windows": []}

    async def account_usage(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        provider = (request.query.get("provider") or "").strip().lower()
        if not provider:
            return _error(web, "Missing provider", 400)
        result = await read_usage(provider)
        return web.json_response({"object": "gots.usage", **result})

    async def session_agents(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        session_id = request.match_info["session_id"]
        # On the loop thread, like store_path.
        home = hermes_home()
        live, _ = await asyncio.to_thread(sessions.live_runs, adapter, None, home)
        found = await asyncio.to_thread(delegation.children, home, session_id, set(live))
        # Never a 404 for an unknown session: the app reads a 404 as a missing plugin.
        return web.json_response({"object": "gots.agents", "session_id": session_id, "agents": found})

    async def stop_agent(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        session_id = request.match_info["session_id"]
        agent_id = request.match_info["agent_id"]
        # On the loop thread, like store_path.
        home = hermes_home()
        found = await asyncio.to_thread(delegation.stop, home, session_id, agent_id)
        return web.json_response(
            {"object": "gots.agent_stop", "session_id": session_id, "agent_id": agent_id, **found}
        )

    async def stop_agents(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        session_id = request.match_info["session_id"]
        # On the loop thread, like store_path.
        home = hermes_home()
        live, _ = await asyncio.to_thread(sessions.live_runs, adapter, None, home)
        found = await asyncio.to_thread(delegation.stop_all, home, session_id, live)
        return web.json_response(
            {"object": "gots.agents_stop", "session_id": session_id, **found}
        )

    async def session_failure(request: "web.Request") -> "web.Response":
        """What the session's last failed run ended with, for a device that never watched it.

        Hermes writes one notice for every failed turn and keeps the provider's words out, so a chat
        opened elsewhere — or the next morning — reads the reason from here instead
        (``failures.py``, ADR 0157). A host from Hermes 1.0.5 on also names the classified provider
        failure's four typed fields; they are null where it does not. Never a 404 for an unknown
        session: the app reads a 404 as a plugin that isn't there.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        session_id = request.match_info["session_id"]
        found = await asyncio.to_thread(failures.read, store_path(), session_id)
        return web.json_response(
            {
                "object": "gots.failure",
                "session_id": session_id,
                "text": found["text"] if found else None,
                "at": found["at"] if found else None,
                "failure_class": found["failure_class"] if found else None,
                "failure_retryable": found["failure_retryable"] if found else None,
                "failure_resets_at": found["failure_resets_at"] if found else None,
                "failure_attempts": found["failure_attempts"] if found else None,
            }
        )

    async def session_todos(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        session_id = request.match_info["session_id"]
        db = await host_sessions.open_async(adapter)
        found = None
        if db is not None:
            resolve = getattr(db, "resolve_resume_session_id", None)
            if callable(resolve):
                try:
                    session_id = await asyncio.to_thread(resolve, session_id) or session_id
                except Exception:
                    logger.debug("gots: couldn't resolve session %s", session_id, exc_info=True)
            found = await asyncio.to_thread(todos.read, db, session_id)
        # Never a 404 for an unknown session: the app reads a 404 as a missing plugin.
        return web.json_response(
            {
                "object": "gots.todos",
                "session_id": session_id,
                "revision": found["revision"] if found else None,
                "todos": found["todos"] if found else None,
                "progress": found["progress"] if found else None,
            }
        )

    def list_with_clones(home: Path, session_db: Any) -> List[Dict[str, Any]]:
        # Profiles served at /p/<profile> have their own homes, which the startup resume can't see.
        clones.resume(home)
        repos.resume(home)
        return projects.read(
            home, session_db, clones.pending(home), repos.pending(home), projects.pins(home)
        )

    async def read_projects() -> List[Dict[str, Any]]:
        from hermes_constants import get_hermes_home

        # Resolved here for the same reason as store_path().
        home = Path(get_hermes_home())
        session_db = await host_sessions.open_async(adapter)
        return await asyncio.to_thread(list_with_clones, home, session_db)

    async def list_projects(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            rows = await read_projects()
        except ImportError:
            return _error(web, "This Hermes version has no Projects.", 501)
        return web.json_response({"object": "gots.projects", "projects": rows})

    def hermes_home() -> Path:
        return profile_home()

    async def github_status(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        result = await asyncio.to_thread(github.status, hermes_home())
        return web.json_response({"object": "gots.github", **result})

    async def github_repos(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            rows = await asyncio.to_thread(github.repos, hermes_home())
        except github.GitHubError as error:
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.github.repos", "repos": rows})

    async def charm_firmware(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        # The home is read on the loop thread, where the request's profile scope is visible.
        home = hermes_home()
        try:
            answer = await asyncio.to_thread(firmware.latest, home)
        except firmware.FirmwareError as error:
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.charm_firmware", **answer})

    async def _serve_charm_image(web: Any) -> Any:
        # The length is stated rather than left to the body, since the app measures the bytes it
        # read against the size it was promised, and hashes them before it sends a byte to the charm;
        # the type is the layer's own, unread.
        home = hermes_home()
        try:
            found = await asyncio.to_thread(firmware.image, home)
        except firmware.FirmwareError as error:
            return _error(web, str(error), error.status)
        return web.Response(
            body=found["data"],
            headers={"Content-Type": found["type"], "Content-Length": str(len(found["data"]))},
        )

    async def charm_firmware_image(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        return await _serve_charm_image(web)

    async def get_talk(request: "web.Request") -> "web.Response":
        """The app's one hand-over: which bot it is, a token for it, and the address it was dialled at.

        `host` is where this request landed, to the plugin's own prefix — the same reader a notice's
        button uses (`push.base_url`) — and it stays in the answer for the app builds that still read
        one. It is no longer the address the charm calls: the charm dials the tailnet, which a host in
        a container cannot see, so the app resolves the bot's hostname on the phone and builds the
        address the charm is given (`talkAddressFor`), and nothing here
        guesses a second one. A request that can't say where it landed falls back to the address the
        app last subscribed from, and a bot nothing has ever reached is refused in words rather than
        handed an address guessed here.

        This is the only answer the token is ever in the clear in (`talk_tokens`): the app writes it to
        the charm's flash, and no route or log repeats it.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        home, path = profile_home(), store_path()
        ids = await asyncio.to_thread(_talk_bot_ids, home)
        bot, refused = _talk_bot(web, request, ids)
        if refused is not None:
            return refused
        host = push.base_url(request, "/talk") or push.base(path)
        if not host:
            return _error(web, "This bot has not been reached by an app at any address yet.", 409)
        answer = {"object": "gots.talk", "host": host, "bot": bot}
        # `?mint=0` answers which bot a hand-over would be for, without minting: a mint revokes the
        # token a charm is holding, so the app reads the bot first and spends a token only once it has
        # an address to write it to.
        if str(request.query.get("mint", "1")) == "0":
            return web.json_response(answer)
        try:
            token = await asyncio.to_thread(talk_tokens.mint, path, bot)
        except talk_tokens.TalkTokenError as error:
            return _error(web, str(error), 400)
        answer["token"] = token
        return web.json_response(answer)

    async def talk_turn(request: "web.Request") -> "web.Response":
        """The charm's one call: its utterance heard, the bot's answer spoken, and both as Opus.

        A charm holds no API key: it proves itself with the per-charm token the app wrote to it
        (`talk_tokens.verify`), presented as a Bearer, and says which version of this contract it
        speaks in `talk.VERSION_HEADER`. What it hears and says is `talk.turn`'s and `talk.speak`'s;
        this route carries the audio and nothing else — its own name for the stream is
        `charm_audio.CONTENT_TYPE`, so a caller never has to guess what a body is.

        The front door is checked in one order, and each way through it has its own word: no token
        at all, a host no bot is linked to, a bearer that isn't this bot's, a bot this host doesn't
        serve, and a contract this host doesn't speak. The token is judged before ``?bot=`` is read
        at all, so a stranger presenting a bearer learns nothing about this host's bots — a bogus
        bearer with a malformed or foreign ``?bot=`` is a ``bad_token`` and nothing else, and only a
        caller holding this bot's token is told its ``?bot=`` is wrong. That one is read by the
        hand-over's own rule (`_talk_bot`), so an id that isn't one is a 400 here too, and a charm is
        told which versions are spoken where its own is not one.
        """
        header = request.headers.get("Authorization") or ""
        token = header[len("Bearer ") :] if header.startswith("Bearer ") else ""
        path = store_path()
        home = profile_home()
        ids = await asyncio.to_thread(_talk_bot_ids, home)
        if not token:
            return _error(web, "A turn needs this charm's token, as a Bearer.", 401, "no_token")
        if not ids:
            return _not_linked(web)
        asked = request.query.get("bot") or ""
        # Judge the token before the id it names: a stranger learns nothing about this host's bots,
        # and a malformed id is only the caller's mistake once the token proved it may ask.
        judged = asked if asked in ids else ids[0]
        if not await asyncio.to_thread(talk_tokens.verify, path, judged, token):
            return _error(web, "This token isn't this bot's.", 401, "bad_token")
        bot, refused = _talk_bot(web, request, ids)
        if refused is not None:
            return refused
        if (request.headers.get(talk.VERSION_HEADER) or "").strip() != talk.VERSION:
            return _error(
                web,
                f"This host speaks only {talk.VERSION_HEADER}: {talk.VERSION}.",
                400,
                "bad_version",
            )
        try:
            try:
                data = await request.read()
            except web.HTTPRequestEntityTooLarge:
                # The server's own cap, in this contract's words: the class carries the status and
                # the word, so this route repeats neither.
                raise charm_audio.TooLong(charm_audio.TOO_LONG) from None
            if not data:
                raise talk.HeardNothing("Nothing was said.")
            said = await talk.turn(path, bot, data, adapter=adapter)
            # Off the loop, as the turn's own work is: a voice and a codec are not something to
            # hold a request handler on while they run.
            spoken = await asyncio.to_thread(talk.speak, said)
        except dictation.DictationError as error:
            # Our own sentence with the host's reason on the end: a provider's words are not a
            # sentence a band can draw, and the reason is the only thing that says what failed.
            return _error(web, f"This host couldn't hear the turn: {error}", error.status, "unheard")
        except (talk.TalkError, charm_audio.CharmAudioError) as error:
            # Each reason carries its own status and word, beside itself (talk, charm_audio), so a
            # route never decides how a failure reads — and a reload of either module can't leave a
            # table here pointing at a reason nobody raises any more.
            return _error(web, str(error), error.status, error.code)
        return web.Response(
            body=spoken,
            headers={"Content-Type": charm_audio.CONTENT_TYPE, "Content-Length": str(len(spoken))},
        )

    async def speak_block(request: "web.Request") -> "web.Response":
        """The app's read-aloud: one block of a reply, spoken in the host's own voice.

        A block is the app's — a reply's text between two of its parts — so nothing here knows a
        chat, a session or a bot: the words are the body, and the answer is the sound, in the type
        the provider's own file has. The app plays the bytes it is handed rather than a container
        this host picked, so a host that speaks in an MP3 and one that speaks in a WAV both answer
        something a phone can play (`talk.spoken`). Every refusal is the API server's error shape
        with the word the app switches on, so a press that produces no sound can say why.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            data = await request.read()
        except web.HTTPRequestEntityTooLarge:
            return _error(web, talk.TOO_MUCH, 413, "too_much")
        try:
            said = data.decode("utf-8")
        except UnicodeDecodeError:
            return _error(web, "The words weren't text.", 400, "bad_text")
        try:
            # Off the loop, as a turn's own voice is: a provider is a network call or a model, and a
            # block of a reply is not something to hold a request handler on while it speaks.
            audio, kind = await asyncio.to_thread(talk.spoken, said)
        except talk.TalkError as error:
            # Each reason carries its own status and word beside itself, so the route never decides
            # how a failure reads.
            return _error(web, str(error), error.status, error.code)
        return web.Response(
            body=audio, headers={"Content-Type": kind, "Content-Length": str(len(audio))}
        )

    async def create_project(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            body = await request.json()
        except ValueError:
            return _error(web, "Body must be JSON", 400)
        if not isinstance(body, dict):
            return _error(web, "Body must be an object", 400)
        try:
            home = hermes_home()
            created = await asyncio.to_thread(
                clones.start, home, body.get("name"), body.get("description"), body.get("repos", [])
            )
        except ValueError as error:
            return _error(web, str(error), 400)
        clones.spawn(home, created["slug"])
        return web.json_response({"object": "gots.project", **created}, status=202)

    async def edit_project(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            body = await request.json()
        except ValueError:
            return _error(web, "Body must be JSON", 400)
        if not isinstance(body, dict):
            return _error(web, "Body must be an object", 400)
        if clones.is_pending_id(request.match_info["project_id"]):
            return _error(web, "The project is still being created.", 409)
        try:
            found = await asyncio.to_thread(
                projects.update,
                hermes_home(),
                request.match_info["project_id"],
                body.get("name"),
                body.get("description"),
                body.get("archived"),
                body.get("pinned"),
            )
        except ImportError:
            return _error(web, "This Hermes version has no Projects.", 501)
        except ValueError as error:
            return _error(web, str(error), 400)
        if not found:
            return _error(web, "No such project.", 404)
        events.note("projects", None, store_path(), True)
        return web.json_response({"object": "gots.project", "id": request.match_info["project_id"]})

    async def set_project_agents(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            body = await request.json()
        except ValueError:
            return _error(web, "Body must be JSON", 400)
        if not isinstance(body, dict):
            return _error(web, "Body must be an object", 400)
        project_id = request.match_info["project_id"]
        try:
            found = await asyncio.to_thread(
                projects.set_agents, hermes_home(), project_id, body.get("agents")
            )
        except ImportError:
            return _error(web, "This Hermes version can't share projects between agents.", 501)
        except ValueError as error:
            return _error(web, str(error), 400)
        if not found:
            return _error(web, "No such project.", 404)
        events.note("projects", None, store_path(), True)
        return web.json_response({"object": "gots.project", "id": project_id})

    async def delete_project(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        project_id = request.match_info["project_id"]
        try:
            if clones.is_pending_id(project_id):
                found = await asyncio.to_thread(
                    clones.dismiss, hermes_home(), project_id[len(clones.ID_PREFIX) :]
                )
            else:
                found = await asyncio.to_thread(projects.remove, hermes_home(), project_id)
                if found:
                    await asyncio.to_thread(repos.forget, hermes_home(), project_id)
        except ImportError:
            return _error(web, "This Hermes version has no Projects.", 501)
        if not found:
            return _error(web, "No such project.", 404)
        events.note("projects", None, store_path(), True)
        return web.json_response({"object": "gots.project", "removed": True})

    async def retry_project(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        project_id = request.match_info["project_id"]
        if not clones.is_pending_id(project_id):
            return _error(web, "No such project.", 404)
        retried = await asyncio.to_thread(
            clones.retry, hermes_home(), project_id[len(clones.ID_PREFIX) :]
        )
        if retried is None:
            return _error(web, "No failed project to retry.", 404)
        return web.json_response({"object": "gots.project", **retried}, status=202)

    async def add_repo(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        project_id = request.match_info["project_id"]
        if clones.is_pending_id(project_id):
            return _error(web, "The project is still being created.", 409)
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        try:
            added = await asyncio.to_thread(repos.add, hermes_home(), project_id, body.get("repo"))
        except ImportError:
            return _error(web, "This Hermes version has no Projects.", 501)
        except ValueError as error:
            return _error(web, str(error), 400)
        except repos.RepoError as error:
            return _error(web, str(error), error.status)
        if added is None:
            return _error(web, "No such project.", 404)
        return web.json_response({"object": "gots.project.repo", **added}, status=202)

    async def remove_repo(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        project_id = request.match_info["project_id"]
        if clones.is_pending_id(project_id):
            return _error(web, "The project is still being created.", 409)
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        db = await session_db()
        try:
            found = await asyncio.to_thread(
                repos.remove, hermes_home(), project_id, body.get("repo"), db
            )
        except ImportError:
            return _error(web, "This Hermes version has no Projects.", 501)
        except ValueError as error:
            return _error(web, str(error), 400)
        if not found:
            return _error(web, "That repo isn't in this project.", 404)
        return web.json_response({"object": "gots.project.repo", "removed": True}, status=202)

    async def project_usage(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        project_id = request.match_info["project_id"]
        try:
            found = (
                None
                if clones.is_pending_id(project_id)
                else await asyncio.to_thread(projects.usage, hermes_home(), project_id)
            )
        except ImportError:
            return _error(web, "This Hermes version has no Projects.", 501)
        if found is None:
            return _error(web, "No such project.", 404)
        return web.json_response({"object": "gots.project.usage", **found})

    async def resolve_project(project_id: str):
        """A project, or the response that says why it can't be read — its two routes' own answer."""
        try:
            return (
                await asyncio.to_thread(sessions._project, hermes_home(), project_id),
                None,
            )
        except ValueError:
            return None, _error(web, "No such project.", 404)
        except ImportError:
            return None, _error(web, "This Hermes version has no Projects.", 501)

    async def project_library(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        project_id = request.match_info["project_id"]
        # A project still being cloned has no library to list yet.
        if clones.is_pending_id(project_id):
            return web.json_response(
                {"object": "gots.library", "project_id": project_id, "folders": []}
            )
        project, refused = await resolve_project(project_id)
        if refused is not None:
            return refused
        root = library.library_root(project)
        folders = await asyncio.to_thread(library.tree, root)
        return web.json_response(
            {"object": "gots.library", "project_id": project_id, "folders": folders}
        )

    async def project_tasks(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        project_id = request.match_info["project_id"]
        # A project still being cloned has no checkout to read a task from yet.
        if clones.is_pending_id(project_id):
            return web.json_response(
                {"object": "gots.tasks", "project_id": project_id, **tasks.empty()}
            )
        project, refused = await resolve_project(project_id)
        if refused is not None:
            return refused
        try:
            found = await asyncio.to_thread(tasks.read, hermes_home(), project.folders)
        except github.GitHubError as error:
            # GitHub's own reason is the answer: there's no account on this server, or its token
            # was refused, and the sheet says so instead of showing an empty frontier.
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.tasks", "project_id": project_id, **found})

    async def session_db():
        return await host_sessions.open_async(adapter)

    async def workspace_response(record: Dict[str, Any] | None):
        return web.json_response(
            {
                "object": "gots.workspace",
                "workspace": record,
                "instructions": prompt_builder.session_prompt(record) if record else None,
                "blocked": await asyncio.to_thread(sessions.blocked, hermes_home(), record),
            }
        )

    async def post_workspace(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        session_id = request.match_info["session_id"]
        path, home = store_path(), hermes_home()
        try:
            record = await asyncio.to_thread(
                sessions.ensure,
                path,
                home,
                session_id,
                body.get("project_id"),
                body.get("mode"),
                body.get("repos"),
            )
        except ImportError:
            return _error(web, "This Hermes version has no projects or worktrees.", 501)
        except ValueError as error:
            return _error(web, str(error), 400)
        except sessions.WorkspaceError as error:
            return _error(web, str(error), error.status)
        # On the loop thread: the override is keyed by the request's profile scope.
        sessions.apply_cwd(session_id, record["path"])
        db = await session_db()
        if db is not None:
            await asyncio.to_thread(sessions.stamp, db, record)
        return await workspace_response(record)

    async def get_workspace(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        # The session's own record: one reached through the parent walk is another session's, whose
        # pending plan must never read as this one's (the app would approve its file).
        record = await asyncio.to_thread(
            sessions.record_of, store_path(), request.match_info["session_id"]
        )
        # Never a 404 for an unknown session: the app reads a 404 as a missing plugin.
        return await workspace_response(record)

    async def post_mode(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        try:
            record = await asyncio.to_thread(
                sessions.set_mode, store_path(), request.match_info["session_id"], body.get("mode")
            )
        except ValueError as error:
            return _error(web, str(error), 400)
        except sessions.WorkspaceError as error:
            return _error(web, str(error), error.status)
        if record is None:
            return _error(web, "This session has no workspace yet", 404)
        if record["mode"] == "auto":
            # On the loop thread: Hermes's approval queues belong to it.
            try:
                sessions.answer_waiting(request.match_info["session_id"])
            except Exception:
                logger.debug("gots: answering waiting approvals failed", exc_info=True)
        return await workspace_response(record)

    async def remove_workspace(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        session_id = request.match_info["session_id"]
        try:
            result = await asyncio.to_thread(sessions.remove, store_path(), session_id)
        except sessions.WorkspaceError as error:
            return _error(web, str(error), error.status)
        if result.get("removed"):
            sessions._clear_cwd(session_id)
        return web.json_response({"object": "gots.workspace.removed", **result})

    def prs_of(home: Path, record: Dict[str, Any]) -> List[List[Dict[str, Any]]]:
        """Each repo's pull requests, newest first, from a session's own record."""
        per_repo = []
        for repo in record["repos"]:
            if not repo.get("path") or not repo.get("branch"):
                continue
            per_repo.append(
                github.pull_requests(home, repo["repo_root"], repo["branch"], strict=True)
            )
        return per_repo

    def merged_here(per_repo: List[List[Dict[str, Any]]]) -> bool:
        """Whether a repo's newest — the one the session is working on — has merged."""
        return any(group and group[0]["state"] == "merged" for group in per_repo)

    async def settled_prs(home: Path, session_id: str, record: Dict[str, Any]) -> List[Dict[str, Any]]:
        """A session's pull requests, and the resolve a merged one asks for."""
        per_repo = await _chain(prs_of, home, record) if record else []
        if merged_here(per_repo):
            try:
                await asyncio.to_thread(merges.check, home, {session_id})
            except Exception:
                logger.debug("gots: resolving a merged session failed", exc_info=True)
        return [pr for group in per_repo for pr in group]

    async def session_pr(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        path, home = store_path(), hermes_home()
        session_id = request.match_info["session_id"]
        record = await asyncio.to_thread(sessions.record_for, path, home, session_id)
        try:
            prs = await settled_prs(home, session_id, record)
        except github.GitHubError as error:
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.prs", "prs": prs})

    # A screen asks after every session it lists, and each read is a chain of outbound calls: the
    # batch answers them in one request, a few at a time and within a deadline, so a dependency
    # that hangs costs neither a worker per session nor the client's whole read budget.
    async def session_prs_batch(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        # One task a session, however many times the query names it.
        asked = list(dict.fromkeys(one for one in request.query.getall("session", []) if one))
        if not asked:
            return _error(web, "Missing session", 400)
        path, home = store_path(), hermes_home()
        merged: Set[str] = set()
        # One read of the chat list for the whole batch: a closed session's branch is done moving and
        # the app leaves its row alone, so naming it unread keeps what the device holds and costs
        # this host no chain at all — asked once here rather than once per row.
        shut = await asyncio.to_thread(chats.closed_sessions, path)
        # A record read takes a thread, and a batch's worth of them at once is the shared executor
        # this route exists to spare: taken a few at a time, in the same slots the chains use.
        records = asyncio.Semaphore(github.MAX_OUTBOUND)

        async def one(session_id: str):
            if session_id in shut:
                return session_id, None
            async with records:
                record = await asyncio.to_thread(sessions.record_for, path, home, session_id)
            # A session this store doesn't know is unread, not a session with no pull requests:
            # the app writes an empty answer over what the row already holds.
            if not record:
                return session_id, None
            per_repo = await _chain(prs_of, home, record)
            if merged_here(per_repo):
                merged.add(session_id)
            return session_id, [pr for group in per_repo for pr in group]

        tasks = {asyncio.create_task(one(session_id)): session_id for session_id in asked}
        done, pending = await asyncio.wait(tasks, timeout=PRS_BATCH_DEADLINE_S)
        # A read still out at the deadline is dropped from the answer, not waited on: the ones still
        # queued are cancelled before they start, and the running ones hold threads only for the
        # timeout their own call was given.
        for task in pending:
            task.cancel()
        prs: Dict[str, List[Dict[str, Any]]] = {}
        unread = [tasks[task] for task in pending]
        for task in done:
            session_id = tasks[task]
            try:
                _, found = task.result()
            except Exception:
                logger.debug("gots: the batch read of %s failed", session_id, exc_info=True)
                unread.append(session_id)
                continue
            if found is None:
                unread.append(session_id)
            else:
                prs[session_id] = found
        # One resolve pass for every merged session the batch saw, not one per session — and off the
        # answer: it reads the chat list and every repo again, which is not the client's to wait on.
        if merged:
            pass_ = asyncio.get_running_loop().run_in_executor(None, merges.check, home, merged)
            _resolving.add(pass_)
            pass_.add_done_callback(_resolving.discard)
        return web.json_response({"object": "gots.prs", "prs": prs, "unread": unread})

    async def session_library(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        session_id = request.match_info["session_id"]
        record = await asyncio.to_thread(
            sessions.record_for, store_path(), hermes_home(), session_id
        )
        # Never a 404 for an unknown session: the app reads a 404 as a missing plugin.
        if not record:
            return web.json_response(
                {
                    "object": "gots.library",
                    "session_id": session_id,
                    "worktree": None,
                    "folders": [],
                }
            )
        root, slug = await asyncio.to_thread(library.folder_and_worktree, hermes_home(), record)
        folders = await asyncio.to_thread(library.tree, root, slug)
        return web.json_response(
            {
                "object": "gots.library",
                "session_id": session_id,
                "worktree": slug,
                "folders": folders,
            }
        )

    async def merge_session(request: "web.Request") -> "web.Response":
        """Merges the open pull request on a session's branch for a person, from a project's board.

        The run's own `pull_request` tool merges through the same `ship.merge`, gates and all; this
        answers in words for the person, since the tool's refusals tell the run what to call next.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        path, home = store_path(), hermes_home()
        session_id = request.match_info["session_id"]
        record = await asyncio.to_thread(sessions.record_for, path, home, session_id)
        if not record:
            return _error(web, "This session has no branch on the server to merge.", 409)
        try:
            results = await asyncio.to_thread(ship.merge, home, record, body.get("merge_method"))
        except ValueError as error:
            return _error(web, str(error), 400)
        except ship.ShipError as error:
            return _error(web, str(error), error.status)
        except github.GitHubError as error:
            return _error(web, str(error), error.status)
        # Every repo that didn't merge says why in the person's words, never the run's next call.
        answered = [_merge_answer(result) for result in results]
        if not any(result.get("merged") for result in answered):
            return _error(web, answered[0]["reason"], 409)
        return web.json_response({"object": "gots.merged", "results": answered})

    async def close_session(request: "web.Request") -> "web.Response":
        """The close an app from before `closes` asks for: it holds the request until all of it is
        done (ADR 0080)."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        session_id = request.match_info["session_id"]
        path, home = store_path(), hermes_home()
        record = await asyncio.to_thread(sessions.record_for, path, home, session_id)
        if not record:
            return web.json_response({"object": "gots.closed", "removed": True, "kept": [], "results": []})
        # The same sequence the recorded close runs, so the two paths cannot drift.
        report = await asyncio.to_thread(closes.work, path, home, record)
        return web.json_response({"object": "gots.closed", **report})

    async def start_close(request: "web.Request") -> "web.Response":
        """Records a session's close and answers before any of it runs (closes.py, ADR 0080)."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        session_id = request.match_info["session_id"]
        path, home = store_path(), hermes_home()
        row = await asyncio.to_thread(closes.start, path, home, session_id)
        return web.json_response(closes.public(row), status=202)

    async def read_close(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        session_id = request.match_info["session_id"]
        row = await asyncio.to_thread(closes.read, store_path(), session_id)
        if not row:
            # Never a 404: the app reads one as a plugin without the route, and a session this host
            # was never asked about has no close to fail over.
            return web.json_response(
                {"object": "gots.closing", "session_id": session_id, "state": "none"}
            )
        return web.json_response(closes.public(row))

    async def read_closes(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        rows = await asyncio.to_thread(closes.recent, store_path())
        return web.json_response(
            {"object": "gots.closes", "closes": [closes.public(row) for row in rows]}
        )

    async def live_runs(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        # Every screen polls this route, and the Android app calls nothing else a button could be
        # minted from — its WebView has no Push API, so it never posts `push`. The address it dialled
        # is kept here, which is where an approval's two buttons post back to (see `push.base_url`).
        dialled = push.base_url(request, "/runs/live")
        if dialled:
            await asyncio.to_thread(push.set_base, store_path(), dialled)
        owned = owned_runs(request)
        # On the loop thread, like store_path.
        home = hermes_home()
        return web.json_response(await run_reads.answer(adapter, store_path(), home, owned))

    async def stream_events(request: "web.Request") -> "web.StreamResponse":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            cursor = since_cursor(request)
        except ValueError:
            return _error(web, "since must be a number", 400)
        path = store_path()
        return await stream.serve(
            web, request, stream.sse_headers(adapter, request), path, str(path), hermes_home(),
            cursor, VERSION,
            request.query.get("device") or None,
        )

    def host_profile_refusal(request: "web.Request") -> Optional["web.Response"]:
        """The host stream serves the default profile's key and store alone (ADR 0369)."""
        home = _stored(profile_home, None, "this profile's home")
        return _default_profile_refusal(web, request, home, _host_default_only)

    def host_profile_entries(home: Path) -> List[tuple]:
        """Every served profile as ``(slug, home)``, the default home first and each once."""
        try:
            served = link.served_homes(adapter)
        except Exception:
            served = []
        entries: List[tuple] = []
        seen = set()
        for candidate in [home, *served]:
            slug = link.profile_name(candidate)
            if slug in seen:
                continue
            seen.add(slug)
            entries.append((slug, candidate))
        return entries

    async def stream_host_events(request: "web.Request") -> "web.StreamResponse":
        """One change stream for every profile this host serves, on the default profile only."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        refused = host_profile_refusal(request)
        if refused is not None:
            return refused
        try:
            since = stream.decode_host_since(request.query.get("since"))
        except ValueError:
            return _error(web, "since must be a host cursor token", 400)
        home = hermes_home()
        return await stream.serve_host(
            web,
            request,
            stream.sse_headers(adapter, request),
            host_profile_entries(home),
            since,
            VERSION,
            adapter=adapter,
            device=request.query.get("device") or None,
        )

    setattr(stream_host_events, "gots_mirror", False)

    def host_named_entries(request: "web.Request", home: Path) -> List[tuple]:
        """The served profiles a host batch request names, or every served profile when it names none."""
        try:
            requested = request.query.getall("profile", [])
        except AttributeError:
            one = request.query.get("profile")
            requested = [one] if one else []
        return host_batch.selected(host_profile_entries(home), requested)

    async def host_runs_live(request: "web.Request") -> "web.Response":
        """Each named served profile's runs/live answer under its slug, on the default profile only."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        refused = host_profile_refusal(request)
        if refused is not None:
            return refused
        home = hermes_home()
        profiles = await host_batch.runs(host_named_entries(request, home), adapter, request)
        return web.json_response({"object": host_batch.RUNS_OBJECT, "profiles": profiles})

    async def host_jobs(request: "web.Request") -> "web.Response":
        """Each named served profile's cron jobs under its slug, on the default profile only."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        refused = host_profile_refusal(request)
        if refused is not None:
            return refused
        include_disabled = str(request.query.get("include_disabled", "")).lower() in {"true", "1"}
        home = hermes_home()
        try:
            profiles = await host_batch.jobs(
                host_named_entries(request, home), include_disabled
            )
        except ImportError:
            return _error(web, "This Hermes version has no cron job store.", 501)
        return web.json_response({"object": host_batch.JOBS_OBJECT, "profiles": profiles})

    setattr(host_runs_live, "gots_mirror", False)
    setattr(host_jobs, "gots_mirror", False)

    async def push_subscribe(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        try:
            await asyncio.to_thread(push.subscribe, store_path(), body)
        except push.PushError as exc:
            return _error(web, str(exc), 400)
        # Where this app dialled this bot, kept for the buttons an approval's notice carries: a host
        # behind a tunnel or on a LAN name doesn't know its own address, the phone does.
        await asyncio.to_thread(push.set_base, store_path(), push.base_url(request, "/push"))
        # And where the app itself lives — the `subject` it subscribed with — since the picture a
        # notification wears is the app's own file, served from there and not from the host.
        await asyncio.to_thread(push.set_web, store_path(), body.get("subject"))
        return web.json_response({"object": "gots.push", "subscribed": True})

    async def unsigned(
        request: "web.Request", path: Path, token: str, purpose: str, text: str = ""
    ) -> Optional["web.Response"]:
        """A 403 for a press of a signed link that a phone this bot knows didn't sign, else None.

        Asked before the link is claimed, so a refused press spends nothing (ADR 0168).
        """
        if not await asyncio.to_thread(answers.needs_signature, path, token):
            return None
        signed = await asyncio.to_thread(
            device_keys.verify,
            path,
            request.headers.get("X-Gots-Key"),
            request.headers.get("X-Gots-Signature"),
            purpose,
            token,
            text,
        )
        if signed:
            return None
        return _error(web, "That press didn't come from a phone this bot knows.", 403)

    async def push_key(request: "web.Request") -> "web.Response":
        # A phone's public key, handed over with the bot's own key and never through the registry:
        # what a press of a link the relay carried is signed with (device_keys.py).
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        path = store_path()
        if not await asyncio.to_thread(push.registry_ready, path):
            return _error(
                web,
                "Android notifications need a host linked through the Gots account.",
                409,
                "registry_push_unavailable",
            )
        try:
            found = await asyncio.to_thread(
                device_keys.register, path, body.get("device"), body.get("key")
            )
        except device_keys.DeviceKeyError as exc:
            return _error(web, str(exc), 400)
        # The address a signed press posts back to, as every route the phone calls keeps it.
        dialled = push.base_url(request, "/push/key")
        if dialled:
            await asyncio.to_thread(push.set_base, store_path(), dialled)
        return web.json_response({"object": "gots.push.key", "key_id": found})

    async def push_key_remove(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        await asyncio.to_thread(device_keys.remove, store_path(), body.get("device"))
        return web.json_response({"object": "gots.push.key", "removed": True})

    async def push_dismiss(request: "web.Request") -> "web.Response":
        # A subject dismissed on one device, told to every other this profile reaches: the web
        # subscriptions that aren't the one that asked, and the ntfy topic (ADR 0169).
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        try:
            counts = await asyncio.to_thread(push.dismiss, store_path(), body)
        except push.PushError as exc:
            return _error(web, str(exc), 400)
        return web.json_response({"object": "gots.push", **counts})

    async def push_answer(request: "web.Request") -> "web.Response":
        # The one route with no key of the account's: the token in the path is the credential, which
        # is what makes an approval answerable from a notification with the app closed. It is
        # registered as a POST and nothing else, so aiohttp answers a read of the link with 405 — a
        # link preview that fetches the URL therefore spends no button, which is the point of it. The
        # token is never logged: nothing here says it, and `_error`'s words never carry it.
        path = store_path()
        token = request.match_info.get("token") or ""

        async def give_back() -> None:
            """A settling that failed answered nothing, so the press is given back to be made again."""
            try:
                await asyncio.to_thread(answers.release, path, token)
            except Exception:
                logger.debug("gots: couldn't give a button back", exc_info=True)

        refused = await unsigned(request, path, token, device_keys.ANSWER)
        if refused is not None:
            return refused
        claim = await asyncio.to_thread(answers.redeem, path, token)
        if claim.outcome == answers.UNKNOWN:
            return _error(web, "That button isn't one this bot sent.", 404)
        if claim.outcome == answers.SPENT:
            return _error(web, "That button has already been answered.", 410)
        target, choice = claim.target or {}, claim.choice or ""
        subject: Optional[str] = None
        try:
            if target.get("kind") == answers.ROOM:
                # A room member's approval is the Host's to resolve, and its call can block on the
                # waiting turn, so it runs on a worker thread; a refusal keeps its own status.
                subject = target.get("room_id")
                await asyncio.to_thread(answers.answer_room, target, choice, home_of(path))
            elif target.get("kind") == answers.RUN:
                # A run's approval is answered on the loop, where its status and its stream live.
                subject = target.get("session_id")
                if not answers.answer_run(target.get("run_id") or "", choice):
                    # Nothing waiting is the wait's own end, not a failure: the token stays spent.
                    return _error(web, "That approval isn't waiting any more.", 409)
            else:
                return _error(web, "That button isn't one this bot sent.", 404)
        except (answers.AnswerError, rooms.RoomError) as refused:
            await give_back()
            return _error(web, str(refused), refused.status)
        except Exception:
            await give_back()
            raise
        if isinstance(subject, str) and subject:
            # The approval is settled, so it is no news on any device: the subject it was pushed
            # under — a run's session, a room's own id — is dismissed everywhere (ADR 0169). A press
            # carries no key of the account's, so the host is the one that tells, on a thread of its
            # own so the answer isn't held up by it.
            threading.Thread(
                target=push.dismissed, args=(path, subject), name="gots-dismiss", daemon=True
            ).start()
        return web.json_response({"object": "gots.push.answer", "answered": True, "choice": choice})

    async def push_reply(request: "web.Request") -> "web.Response":
        # A reply typed in the Android tray, with the app closed. Like `push_answer`, the token in the
        # path is the credential and no account key is asked for, and the route is a POST alone. The
        # link answers a reply and nothing else (`answers.redeem_reply`), and it queues one turn the
        # plugin builds itself, so the phone never holds the bot's key and the turn goes whatever
        # the app is doing.
        path = store_path()
        token = request.match_info.get("token") or ""
        body = await json_body(request)
        text = body.get("text") if body else None
        # Read before the link is spent, so a body the route can't take costs the reader nothing.
        if not isinstance(text, str) or not text.strip():
            return _error(web, "A reply needs some words.", 400)
        if len(text) > outbox.MAX_TEXT:
            return _error(web, "That reply is too long.", 400)
        refused = await unsigned(request, path, token, device_keys.REPLY, text)
        if refused is not None:
            return refused
        claim = await asyncio.to_thread(answers.redeem_reply, path, token)
        if claim.outcome == answers.UNKNOWN:
            return _error(web, "That reply isn't one this bot sent.", 404)
        if claim.outcome == answers.SPENT:
            return _error(web, "That reply has already been sent.", 410)
        target = claim.target or {}
        session_id, chat_id = target.get("session_id"), target.get("chat")
        if not isinstance(session_id, str) or not isinstance(chat_id, str):
            return _error(web, "That reply isn't one this bot sent.", 404)
        try:
            chat = await asyncio.to_thread(chats.one, path, chat_id)
            if chat is None or chats.closed(chat):
                # Closed since the notice was drawn: a turn there would reopen what the user put away.
                return _error(web, "That chat is closed.", 409)
            record = await asyncio.to_thread(sessions.record_for, path, home_of(path), session_id)
            run = outbox.turn_body(
                session_id, text, chats.choice(chat), prompt_builder.run_instructions(record)
            )
            item = await asyncio.to_thread(
                outbox.add, path, session_id, _request_profile(), text, [], run, resumed=True
            )
        except Exception:
            # Nothing landed, so the link is given back to be pressed again.
            try:
                await asyncio.to_thread(answers.release, path, token)
            except Exception:
                logger.debug("gots: couldn't give a reply link back", exc_info=True)
            raise
        # No key of the app's: the dispatcher posts with the home's own (`outbox._dispatch_authorization`).
        outbox.watch(session_id, _request_profile(), path)
        events.note("session", session_id, path, True)
        return web.json_response({"object": "gots.push.reply", "queued": True, "item": item["id"]})

    async def push_mute(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        muted = body.get("muted") if body else None
        if not isinstance(muted, bool):
            return _error(web, "Missing muted", 400)
        # Which bot character the profile is, for the notification's picture (0.33). None forgets
        # the character, and the app may send its coin face with it.
        has_character = bool(body) and "bot" in body
        character = body.get("bot") if has_character else None
        if (
            has_character
            and character is not None
            and not (isinstance(character, str) and push.BOT_ID.match(character))
        ):
            return _error(web, "Not a bot", 400)
        site = body.get("site") if body else None
        if site is not None and not (isinstance(site, str) and push.WEB.match(site.strip())):
            return _error(web, "Not a site", 400)
        face = body.get("face") if body else None
        cleaned_face = None
        if face is not None:
            cleaned_face = push.clean_face(face)
            if cleaned_face is None:
                return _error(web, "Not a face", 400)
        await asyncio.to_thread(push.set_bot_muted, store_path(), muted)
        if has_character:
            await asyncio.to_thread(push.set_bot, store_path(), character)
        if cleaned_face is not None:
            await asyncio.to_thread(push.set_coin, store_path(), cleaned_face)
        if site:
            await asyncio.to_thread(push.set_web, store_path(), site)
        # Another route the native app really calls, and it says where it reached this bot as it
        # does so: a phone that never subscribes still has an address its buttons post back to.
        dialled = push.base_url(request, "/push/mute")
        if dialled:
            await asyncio.to_thread(push.set_base, store_path(), dialled)
        return web.json_response({"object": "gots.push", "muted": muted})

    async def push_ntfy_read(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        device = request.query.get("device") or None
        return web.json_response(
            ntfy.public(await asyncio.to_thread(ntfy.held, store_path()), device)
        )

    async def push_ntfy_write(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        try:
            held = await asyncio.to_thread(ntfy.set_target, store_path(), body)
        except push.PushError as exc:
            return _error(web, str(exc), 400)
        # A phone that chose ntfy reaches this bot at the same address it dialled here, which is
        # where an approval's buttons post back to; see `push.base_url`.
        await asyncio.to_thread(push.set_base, store_path(), push.base_url(request, "/push/ntfy"))
        return web.json_response(ntfy.public(held))

    async def push_ntfy_remove(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        device = body.get("device") if body else None
        if device is not None and not isinstance(device, str):
            return _error(web, "Not a device", 400)
        return web.json_response(
            ntfy.public(await asyncio.to_thread(ntfy.remove, store_path(), device))
        )

    async def account_read(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        state = await asyncio.to_thread(host_account.load_state, home_of(store_path()))
        linked = bool(state)
        payload: Dict[str, Any] = {
            "object": "gots.account",
            "linked": linked,
            "hostId": state.get("hostId") if linked else None,
            "site": state.get("site") if linked else None,
        }
        if linked and state.get("profile"):
            payload["profile"] = state["profile"]
        return web.json_response(payload)

    async def account_write(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        site = link.base_address(body.get("site"), exact=True)
        if not site:
            return _error(web, "Not a site", 400)
        host_id = body.get("hostId")
        if not isinstance(host_id, str) or not re.fullmatch(r"[0-9a-fA-F-]{36}", host_id):
            return _error(web, "Not a host id", 400)
        token = body.get("token")
        if not isinstance(token, str) or not re.fullmatch(r"mh_[A-Za-z0-9_-]{1,256}", token):
            return _error(web, "Not a token", 400)
        profile = body.get("profile")
        if profile is not None and not isinstance(profile, dict):
            return _error(web, "Not a profile", 400)
        state = await asyncio.to_thread(
            host_account.write, home_of(store_path()), site, host_id, token, profile
        )
        payload: Dict[str, Any] = {
            "object": "gots.account",
            "linked": True,
            "hostId": host_id,
            "site": site,
        }
        if state.get("profile"):
            payload["profile"] = state["profile"]
        return web.json_response(payload)

    async def account_device(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        device_id = body.get("deviceId")
        if not isinstance(device_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", device_id):
            return _error(web, "Not a device id", 400)
        home = home_of(store_path())
        state = await asyncio.to_thread(host_account.load_state, home)
        if not state:
            return web.json_response({"object": "gots.account", "linked": False})
        profile_path = store_path()
        raw_profile = state.get("profile")
        profile: Dict[str, Any] = raw_profile if isinstance(raw_profile, dict) else {}
        try:
            answer = await asyncio.to_thread(
                link.call,
                state["site"],
                "POST",
                "host-device",
                token=state["token"],
                body={
                    "deviceId": device_id,
                    "provider": profile.get("provider"),
                    "pictureUrl": profile.get("pictureUrl"),
                },
            )
        except link.LinkError as error:
            if error.status in (401, 403):
                await asyncio.to_thread(
                    host_account.clear_matching, profile_path, state["token"]
                )
            return _error(web, str(error), error.status or 502)
        token = answer.get("token") if isinstance(answer, dict) else None
        account_id = answer.get("accountId") if isinstance(answer, dict) else None
        if (
            not isinstance(token, str)
            or not re.fullmatch(r"md_[A-Za-z0-9_-]{1,256}", token)
            or not isinstance(account_id, str)
            or not account_id
        ):
            return _error(web, "The registry's device answer couldn't be read", 502)
        return web.json_response(
            {
                "object": "gots.account",
                "linked": True,
                "site": state["site"],
                "hostId": state["hostId"],
                "token": token,
                "deviceId": device_id,
                "accountId": account_id,
                "profile": profile,
            }
        )

    async def account_remove(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        await asyncio.to_thread(host_account.clear_state, home_of(store_path()))
        return web.json_response({"object": "gots.account", "linked": False})

    async def push_unsubscribe(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        endpoint = body.get("endpoint") if body else None
        if not isinstance(endpoint, str) or not endpoint:
            return _error(web, "Missing endpoint", 400)
        await asyncio.to_thread(push.unsubscribe, store_path(), endpoint)
        return web.json_response({"object": "gots.push", "subscribed": False})

    def sync_refusal(error: "sync.SyncError"):
        body: Dict[str, Any] = {"error": {"message": error.words}}
        if error.code is not None:
            body["error"]["code"] = error.code
        if error.sync_server is not None:
            body["syncServer"] = error.sync_server
        return web.json_response(body, status=error.status)

    def sync_serves_default() -> bool:
        return _serves_sync(_stored(profile_home, None, "this profile's home"))

    def sync_profile_refusal(request: "web.Request") -> Optional["web.Response"]:
        home = _stored(profile_home, None, "this profile's home")
        return _default_profile_refusal(web, request, home, _sync_default_only)

    def sync_guard(request: "web.Request") -> Optional["web.Response"]:
        denied = unauthorized(request)
        if denied is not None:
            return denied
        return sync_profile_refusal(request)

    def sync_guarded(guard: Any):
        def wrap(handler: Any):
            async def run(request: "web.Request") -> "web.Response":
                refused = guard(request)
                if refused is not None:
                    return refused
                return await handler(request)

            setattr(run, "gots_mirror", False)
            return run

        return wrap

    async def read_sync_body(request: "web.Request") -> Dict[str, Any]:
        declared = request.content_length
        if (
            isinstance(declared, int)
            and not isinstance(declared, bool)
            and declared > sync.MAX_BYTES
        ):
            raise sync.SyncError("Document too large", 413)
        try:
            raw = await request.read()
        except web.HTTPRequestEntityTooLarge:
            raise sync.SyncError("Document too large", 413) from None
        if len(raw) > sync.MAX_BYTES:
            raise sync.SyncError("Document too large", 413)
        if not raw:
            return {}
        try:
            body = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            raise sync.SyncError("Invalid JSON", 400) from None
        if not isinstance(body, dict):
            raise sync.SyncError("Body must be a JSON object", 400)
        return body

    async def read_sync_doc(request: "web.Request") -> "web.Response":
        name = request.match_info.get("name", "")
        try:
            found = await asyncio.to_thread(sync.read, store_path(), name)
        except sync.SyncError as error:
            return _error(web, str(error), error.status)
        if found is None:
            return _error(web, "Not found", 404)
        return web.json_response(found)

    async def write_sync_doc(request: "web.Request") -> "web.Response":
        name = request.match_info.get("name", "")
        try:
            sync.check_name(name)
            body = await read_sync_body(request)
        except sync.SyncError as error:
            return _error(web, str(error), error.status)
        if "etag" in body and not isinstance(body["etag"], str):
            return _error(web, "Invalid etag", 400)
        etag = body.get("etag") or None
        try:
            saved = await asyncio.to_thread(
                sync.write, store_path(), name, body.get("data"), etag
            )
        except sync.SyncError as error:
            return _error(web, str(error), error.status)
        return web.json_response(saved)

    async def delete_sync_doc(request: "web.Request") -> "web.Response":
        name = request.match_info.get("name", "")
        try:
            await asyncio.to_thread(sync.delete, store_path(), name)
        except sync.SyncError as error:
            return _error(web, str(error), error.status)
        return web.Response(status=204)

    async def get_sync_group(request: "web.Request") -> "web.Response":
        info = await asyncio.to_thread(sync.group_info, store_path())
        return web.json_response(info)

    async def post_sync_group(request: "web.Request") -> "web.Response":
        try:
            info = await asyncio.to_thread(sync.mint_group, store_path())
        except sync.SyncError as error:
            return sync_refusal(error)
        return web.json_response(info)

    async def join_sync_group(request: "web.Request") -> "web.Response":
        try:
            body = await read_sync_body(request)
            joined = await asyncio.to_thread(
                sync.join,
                store_path(),
                body.get("group"),
                body.get("syncServer"),
                body.get("address"),
            )
        except sync.SyncError as error:
            return sync_refusal(error)
        return web.json_response(joined)

    async def post_sync_member(request: "web.Request") -> "web.Response":
        try:
            body = await read_sync_body(request)
            members = await asyncio.to_thread(
                sync.record_member,
                store_path(),
                body.get("group"),
                body.get("hostId"),
                body.get("name"),
                body.get("address"),
            )
        except sync.SyncError as error:
            return sync_refusal(error)
        return web.json_response({"members": members})

    async def delete_sync_member(request: "web.Request") -> "web.Response":
        try:
            body = await read_sync_body(request)
            members = await asyncio.to_thread(
                sync.remove_member,
                store_path(),
                body.get("group"),
                body.get("hostId"),
            )
        except sync.SyncError as error:
            return sync_refusal(error)
        return web.json_response({"members": members})

    def keyless(answer: Callable[["web.Request", Path], Any]):
        """A sign-in route, which takes no key since the app has none yet: the default profile's
        alone, never cached and never mirrored under ``/p/<profile>``."""

        async def handle(request: "web.Request") -> "web.Response":
            try:
                home = profile_home()
                signin.require_default_profile(home)
                body = await answer(request, home)
            except signin.Refused as refusal:
                return _error(web, str(refusal), refusal.status, refusal.code)
            return web.json_response(body, headers={"Cache-Control": "no-store"})

        setattr(handle, "gots_mirror", False)
        return handle

    refused_trades = signin.Refusals()

    async def set_up_host(home: Path, url: str) -> None:
        """What ``hermes gots link`` would have done that needs no question (ADR 0365)."""
        try:
            if await asyncio.to_thread(link.adopt_url, home, url):
                await asyncio.to_thread(host_env.enable_platform, home, unless_off=True)
                await arm_served_profiles(adapter)
        except Exception:
            logger.warning("gots: signed in, but couldn't set this host up", exc_info=True)

    async def trade_sign_in(request: "web.Request", home: Path) -> Dict[str, str]:
        # The code and its secret are what let a request in.
        try:
            raw = await signin.receive_body(request)
            own_key = str(getattr(adapter, "_api_key", "") or "")
            key, adopt = await asyncio.to_thread(signin.trade, home, raw, own_key)
        except signin.Refused:
            refused_trades.count(request.remote or "")
            raise
        if adopt:
            await set_up_host(home, adopt)
        return {"key": key}

    app.router.add_post(f"{PREFIX}/signin/trade", keyless(trade_sign_in))

    webapp = signin.Webapp()

    async def sign_in_webapp(request: "web.Request", home: Path) -> Dict[str, str]:
        # It names the Webapp's address or one reason, and nothing else.
        return await webapp.address(home, request.headers.get("Host", ""))

    app.router.add_get(f"{PREFIX}/signin/webapp", keyless(sign_in_webapp))

    app.router.add_get(f"{PREFIX}/sync/docs/{{name}}", sync_guarded(sync_guard)(read_sync_doc))
    for method in ("POST", "PUT"):
        app.router.add_route(
            method, f"{PREFIX}/sync/docs/{{name}}", sync_guarded(sync_guard)(write_sync_doc)
        )
    app.router.add_delete(
        f"{PREFIX}/sync/docs/{{name}}", sync_guarded(sync_guard)(delete_sync_doc)
    )
    app.router.add_get(f"{PREFIX}/sync/group", sync_guarded(sync_guard)(get_sync_group))
    app.router.add_post(f"{PREFIX}/sync/group", sync_guarded(sync_guard)(post_sync_group))
    app.router.add_post(
        f"{PREFIX}/sync/group/join", sync_guarded(sync_guard)(join_sync_group)
    )
    app.router.add_post(
        f"{PREFIX}/sync/members", sync_guarded(sync_profile_refusal)(post_sync_member)
    )
    app.router.add_delete(
        f"{PREFIX}/sync/members", sync_guarded(sync_guard)(delete_sync_member)
    )

    # The bot's own files, read and written from its profile (`profile-files`, profile_files.py):
    # one route for both, since the write answers with every file as the read would.
    app.router.add_get(f"{PREFIX}/profile-files", get_profile_files)
    app.router.add_post(f"{PREFIX}/profile-files", post_profile_file)
    app.router.add_post(f"{PREFIX}/profile-files/remove", delete_profile_file)
    # The bot's browser, drawn on the phone (browser.py, browser_gots.py, browser_routes.py).
    browser_routes.register(
        app,
        prefix=PREFIX,
        web=web,
        unauthorized=unauthorized,
        home=profile_home,
        profile=_request_profile,
        refuse=lambda message, status: _error(web, message, status),
    )
    webbridge_view.register(
        app,
        prefix=PREFIX,
        web=web,
        unauthorized=unauthorized,
        home=profile_home,
        store=store_path,
        refuse=lambda message, status, code=None: _error(web, message, status, code),
    )
    browse_view.register(
        app,
        prefix=PREFIX,
        web=web,
        unauthorized=unauthorized,
        home=profile_home,
        store=store_path,
        refuse=lambda message, status, code=None: _error(web, message, status, code),
    )
    phone_view.register(
        app,
        prefix=PREFIX,
        web=web,
        unauthorized=unauthorized,
        home=profile_home,
        store=store_path,
        refuse=lambda message, status, code=None: _error(web, message, status, code),
    )
    app.router.add_get(f"{PREFIX}/info", info)
    app.router.add_get(f"{PREFIX}/chats", list_chats)
    app.router.add_post(f"{PREFIX}/chats", merge_chats)
    app.router.add_post(f"{PREFIX}/chats/{{chat_id}}/archived", archive_chat)
    app.router.add_post(f"{PREFIX}/chats/{{chat_id}}/pinned", pin_chat)
    app.router.add_get(f"{PREFIX}/reads", list_reads)
    app.router.add_post(f"{PREFIX}/reads", merge_reads)
    app.router.add_get(f"{PREFIX}/inbox", list_inbox)
    app.router.add_post(f"{PREFIX}/inbox/read", read_inbox)
    app.router.add_post(f"{PREFIX}/inbox/{{item_id}}/chat", start_inbox_chat)
    app.router.add_post(f"{PREFIX}/batch", start_batch)
    app.router.add_get(f"{PREFIX}/batch/{{batch_id}}", read_batch)
    app.router.add_post(f"{PREFIX}/rooms", create_room)
    app.router.add_get(f"{PREFIX}/rooms/{{room_id}}", read_room)
    app.router.add_post(f"{PREFIX}/rooms/{{room_id}}", rename_room)
    app.router.add_post(f"{PREFIX}/rooms/{{room_id}}/send", send_room_message)
    app.router.add_post(f"{PREFIX}/rooms/{{room_id}}/approve", approve_room)
    app.router.add_post(f"{PREFIX}/rooms/{{room_id}}/answer", answer_room)
    app.router.add_post(f"{PREFIX}/rooms/{{room_id}}/stop", stop_room)
    app.router.add_post(f"{PREFIX}/rooms/{{room_id}}/disband", disband_room)
    # A room's file (F5): raw bytes against the upload id the app minted, the manifest's message,
    # and the address the app draws it through — signed here, since an <img> carries no key.
    app.router.add_post(f"{PREFIX}/rooms/{{room_id}}/attachment", upload_room_attachment)
    app.router.add_post(f"{PREFIX}/rooms/{{room_id}}/attachment/url", sign_room_attachment)
    app.router.add_get(f"{PREFIX}/rooms/{{room_id}}/attachment/{{attachment_id}}", serve_room_attachment)
    app.router.add_get(f"{PREFIX}/cron/runs", cron_runs)
    # A routine's settings, written the way the app can: a browser can't send Hermes's PATCH.
    app.router.add_post(f"{PREFIX}/cron/jobs/{{job_id}}", edit_routine)
    app.router.add_get(f"{PREFIX}/projects", list_projects)
    app.router.add_post(f"{PREFIX}/projects", create_project)
    app.router.add_post(f"{PREFIX}/projects/{{project_id}}", edit_project)
    app.router.add_post(f"{PREFIX}/projects/{{project_id}}/agents", set_project_agents)
    app.router.add_post(f"{PREFIX}/projects/{{project_id}}/remove", delete_project)
    app.router.add_post(f"{PREFIX}/projects/{{project_id}}/retry", retry_project)
    app.router.add_post(f"{PREFIX}/projects/{{project_id}}/repos", add_repo)
    app.router.add_post(f"{PREFIX}/projects/{{project_id}}/repos/remove", remove_repo)
    app.router.add_get(f"{PREFIX}/projects/{{project_id}}/usage", project_usage)
    app.router.add_get(f"{PREFIX}/projects/{{project_id}}/library", project_library)
    app.router.add_get(f"{PREFIX}/projects/{{project_id}}/tasks", project_tasks)
    app.router.add_post(f"{PREFIX}/model", set_host_model)
    app.router.add_get(f"{PREFIX}/fallbacks", get_fallbacks)
    app.router.add_get(f"{PREFIX}/delegation", get_delegation)
    app.router.add_get(f"{PREFIX}/reminders", get_reminders)
    app.router.add_get(f"{PREFIX}/model-timeout", get_model_timeout)
    app.router.add_get(f"{PREFIX}/speed-tests", speed_route(speed_test.tests))
    app.router.add_get(f"{PREFIX}/speed-tests/{{test_id}}", speed_route(speed_test.test))
    app.router.add_get(f"{PREFIX}/webbridge", get_webbridge)
    app.router.add_get(f"{PREFIX}/vault", get_vault)
    app.router.add_post(f"{PREFIX}/vault/unlock", unlock_vault)
    app.router.add_post(f"{PREFIX}/vault/lock", lock_vault)
    app.router.add_get(f"{PREFIX}/skills", list_skills)
    # The list's writes and one skill's read, in the `skills/{name}` space the list answers for. The
    # word `skills` itself is a static segment above, so it is registered first; no static sibling
    # shares `skills/{name}`, so the four sit beside each other.
    app.router.add_post(f"{PREFIX}/skills/{{name}}/enabled", set_skill_enabled)
    app.router.add_get(f"{PREFIX}/skills/{{name}}", view_skill)
    app.router.add_get(f"{PREFIX}/skills/{{name}}/file", read_skill_file)
    app.router.add_delete(f"{PREFIX}/skills/{{name}}", remove_skill)
    app.router.add_get(f"{PREFIX}/market", market_home)
    app.router.add_get(f"{PREFIX}/market/shelf", market_shelf)
    app.router.add_get(f"{PREFIX}/market/search", market_search)
    app.router.add_get(f"{PREFIX}/market/item", market_item)
    app.router.add_get(f"{PREFIX}/market/picture", market_picture)
    app.router.add_get(f"{PREFIX}/market/screen", market_screen)
    app.router.add_get(f"{PREFIX}/market/added", market_added)
    app.router.add_get(f"{PREFIX}/market/jobs", market_jobs)
    app.router.add_post(f"{PREFIX}/market/add", market_add)
    app.router.add_post(f"{PREFIX}/market/allow", market_allow)
    app.router.add_post(f"{PREFIX}/market/switch", market_switch)
    app.router.add_post(f"{PREFIX}/market/remove", market_remove)
    app.router.add_get(f"{PREFIX}/mcp", list_mcp_servers)
    app.router.add_get(f"{PREFIX}/mcp/catalogue", list_mcp_catalogue)
    app.router.add_get(f"{PREFIX}/mcp/catalogue/{{name}}", get_mcp_catalogue_entry)
    app.router.add_post(f"{PREFIX}/mcp/install", install_mcp_server)
    app.router.add_post(f"{PREFIX}/mcp/custom", add_custom_mcp_server)
    app.router.add_post(f"{PREFIX}/mcp/{{name}}/enabled", set_mcp_server_enabled)
    app.router.add_post(f"{PREFIX}/mcp/{{name}}/access", start_mcp_access)
    app.router.add_post(f"{PREFIX}/mcp/{{name}}/access/callback", deliver_mcp_access)
    app.router.add_post(f"{PREFIX}/mcp/{{name}}/config", save_mcp_server)
    app.router.add_get(f"{PREFIX}/mcp/{{name}}/tools", read_mcp_tools)
    app.router.add_post(f"{PREFIX}/mcp/{{name}}/tools", probe_mcp_tools)
    # One server's own block, registered after the Catalogue's names so `mcp/catalogue` is the
    # Catalogue rather than a server called catalogue.
    app.router.add_get(f"{PREFIX}/mcp/{{name}}", get_mcp_server)
    app.router.add_delete(f"{PREFIX}/mcp/{{name}}", remove_mcp_server)
    app.router.add_post(f"{PREFIX}/fallbacks", set_fallbacks)
    app.router.add_post(f"{PREFIX}/delegation", set_delegation)
    app.router.add_post(f"{PREFIX}/reminders", set_reminders)
    app.router.add_post(f"{PREFIX}/model-timeout", set_model_timeout)
    app.router.add_post(f"{PREFIX}/speed-tests", speed_route(speed_test.create, 202, starts=True))
    app.router.add_post(f"{PREFIX}/speed-tests/{{test_id}}/stop", speed_route(speed_test.stop))
    app.router.add_post(f"{PREFIX}/speed-tests/{{test_id}}/remove", speed_route(speed_test.remove))
    # The fixed paths come first: the router takes the first that fits, and an id would fit them too.
    app.router.add_get(f"{PREFIX}/automations/runs/{{run_id}}", automation_route(lambda path, bots, run: automations.read_run(path, run), "run"))
    app.router.add_get(f"{PREFIX}/automations/runs/{{run_id}}/steps/{{seq}}", automation_route(lambda path, bots, run, seq: automations.read_step(path, run, seq), "step"))
    app.router.add_post(f"{PREFIX}/automations/runs/{{run_id}}/stop", automation_route(lambda path, bots, run: automations.stop(path, run), "run"))
    app.router.add_get(f"{PREFIX}/automations/tools", automation_route(list_automation_tools, None))
    app.router.add_post(f"{PREFIX}/automations/tools/read", automation_route(read_automation_tools, "group", takes=True))
    app.router.add_get(f"{PREFIX}/automations", automation_route(automations.every, "automations"))
    app.router.add_post(f"{PREFIX}/automations", automation_route(lambda path, bots, body: automations.create(path, body, bots), "automation", 201, takes=True))
    app.router.add_get(f"{PREFIX}/automations/{{automation_id}}", automation_route(automations.one, "automation"))
    app.router.add_post(f"{PREFIX}/automations/{{automation_id}}", automation_route(save_automation, "automation", takes=True))
    app.router.add_post(f"{PREFIX}/automations/{{automation_id}}/on", automation_route(turn_automation, "automation", takes=True))
    app.router.add_post(f"{PREFIX}/automations/{{automation_id}}/run", automation_route(run_automation, "run", 202))
    app.router.add_post(f"{PREFIX}/automations/{{automation_id}}/remove", automation_route(remove_automation, None))
    app.router.add_get(f"{PREFIX}/automations/{{automation_id}}/runs", automation_route(lambda path, bots, one: automations.runs(path, one), "runs"))
    app.router.add_post(f"{PREFIX}/webbridge", set_webbridge)
    app.router.add_post(f"{PREFIX}/webbridge/control", control_webbridge)
    app.router.add_get(f"{PREFIX}/github", github_status)
    app.router.add_get(f"{PREFIX}/github/repos", github_repos)
    app.router.add_get(f"{PREFIX}/charm/firmware", charm_firmware)
    app.router.add_get(f"{PREFIX}/charm/firmware/image", charm_firmware_image)
    # The app's hand-over of the host's address and a per-charm token, and the charm's own turn,
    # which takes that token rather than the bot's key (`talk_tokens`, the PTT plan's step 1). The
    # path's version is `talk.VERSION`, the same number the charm is answered its version in: one
    # fact spelled once, so a bump cannot move one and leave the other behind.
    app.router.add_get(f"{PREFIX}/talk", get_talk)
    app.router.add_post(f"{PREFIX}/talk/v{talk.VERSION}/turn", talk_turn)
    continuous_talk.register_routes(
        app, PREFIX, adapter, unauthorized, store_path, _request_profile, _error
    )
    app.router.add_post(f"{PREFIX}/speak", speak_block)
    app.router.add_post(f"{PREFIX}/sessions/{{session_id}}/label", label_session)
    app.router.add_get(f"{PREFIX}/sessions/{{session_id}}/context", session_context)
    app.router.add_get(f"{PREFIX}/usage", account_usage)
    app.router.add_get(f"{PREFIX}/sessions/{{session_id}}/todos", session_todos)
    app.router.add_get(f"{PREFIX}/sessions/{{session_id}}/failure", session_failure)
    app.router.add_get(f"{PREFIX}/sessions/{{session_id}}/agents", session_agents)
    app.router.add_post(f"{PREFIX}/sessions/{{session_id}}/agents/{{agent_id}}/stop", stop_agent)
    app.router.add_post(f"{PREFIX}/sessions/{{session_id}}/agents/stop", stop_agents)
    app.router.add_post(f"{PREFIX}/sessions/{{session_id}}/workspace", post_workspace)
    app.router.add_get(f"{PREFIX}/sessions/{{session_id}}/workspace", get_workspace)
    app.router.add_post(f"{PREFIX}/sessions/{{session_id}}/workspace/remove", remove_workspace)
    app.router.add_post(f"{PREFIX}/sessions/{{session_id}}/mode", post_mode)
    app.router.add_get(f"{PREFIX}/sessions/{{session_id}}/prs", session_pr)
    # Every listed session's pull requests in one read, for a screen that lists them.
    app.router.add_get(f"{PREFIX}/prs", session_prs_batch)
    app.router.add_get(f"{PREFIX}/sessions/{{session_id}}/library", session_library)
    app.router.add_post(f"{PREFIX}/sessions/{{session_id}}/merge", merge_session)
    app.router.add_post(f"{PREFIX}/sessions/{{session_id}}/close", close_session)
    app.router.add_post(f"{PREFIX}/sessions/{{session_id}}/closes", start_close)
    app.router.add_get(f"{PREFIX}/sessions/{{session_id}}/closes", read_close)
    app.router.add_get(f"{PREFIX}/closes", read_closes)
    async def answer_clarify(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        run_id = request.match_info["run_id"]
        clarify_id = clarify.resolve(run_id, body.get("clarify_id"), body.get("answers"), body.get("outcome"))
        if clarify_id is None:
            # A turn the Bot Chat's owner runs has no plugin-side hold and no admission Hermes's own
            # route can answer: this module answers its prompt where the session lives (bot_chat.py).
            try:
                clarify_id = await bot_chat.answer_body(
                    adapter, run_id, body.get("clarify_id"), body.get("answers"), body.get("outcome")
                )
            except Exception:
                logger.debug("gots: couldn't answer a delivered question", exc_info=True)
                clarify_id = None
        if clarify_id is None:
            return _error(web, f"Run has no pending question: {run_id}", 409)
        return web.json_response(
            {"object": "gots.clarify_response", "run_id": run_id, "clarify_id": clarify_id, "resolved": True}
        )

    async def answer_approval(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        run_id = request.match_info["run_id"]
        choice = body.get("choice")
        try:
            answered = await bot_chat.answer_approval(run_id, choice)
        except Exception:
            logger.debug("gots: couldn't answer a delivered approval", exc_info=True)
            answered = False
        if not answered:
            return _error(web, f"That approval isn't waiting any more: {run_id}", 409)
        return web.json_response(
            {"object": "gots.approval_response", "run_id": run_id, "choice": choice, "resolved": True}
        )

    async def hold_answers(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        clarify_answers.loop = asyncio.get_running_loop()
        try:
            answers = clarify_answers.clean(body.get("answers"))
            held = clarify_answers.hold(
                request.match_info["run_id"],
                answers,
                _request_profile(),
                request.headers.get("Authorization"),
                store_path(),
            )
        except clarify_answers.HoldError as error:
            return _error(web, str(error), error.status)
        return web.json_response(held, status=202)

    async def read_answers(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        return web.json_response(clarify_answers.state(request.match_info["run_id"]))

    async def upload_attachment(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        name = request.query.get("name", "")
        try:
            data = await request.read()
        except web.HTTPRequestEntityTooLarge:
            return _error(web, "The file is too large.", 413)
        if not data:
            return _error(web, "The file is empty.", 400)
        if len(data) > attachments.MAX_BYTES:
            return _error(web, "The file is too large.", 413)
        try:
            saved = await asyncio.to_thread(
                attachments.save, hermes_home(), request.match_info["session_id"], name, data
            )
        except ValueError as exc:
            return _error(web, str(exc), 400)
        except OSError:
            logger.warning("gots: couldn't save an attachment", exc_info=True)
            return _error(web, "Couldn't save the file on the server.", 500)
        return web.json_response(
            {"object": "gots.attachment", "name": saved.name, "path": str(saved), "size": len(data)}
        )

    async def dictation_piece(request: "web.Request") -> "web.Response":
        """One Piece of a take, uploaded blind: the host records it and answers with no words."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            data = await request.read()
        except web.HTTPRequestEntityTooLarge:
            return _error(web, "The recording is too long.", 413)
        try:
            index = int(request.query.get("index", ""))
            ms = int(request.query.get("ms") or 0)
        except ValueError:
            index = -1
            ms = 0
        if index < 0 or ms < 0:
            return _error(web, "A Piece needs its index in the take.", 400)
        path = store_path()
        try:
            recorded = await asyncio.to_thread(
                dictation.upload,
                path,
                request.match_info["take"],
                index,
                data,
                request.headers.get("content-type"),
                hint=dictation.clean_hint(request.query.get("hint")),
                vocabulary=dictation.clean_vocabulary(request.query.getall("vocabulary", [])),
                ms=ms,
            )
        except dictation.DictationError as error:
            return _error(web, str(error), error.status)
        except Exception:
            logger.warning("gots: couldn't take a dictation Piece", exc_info=True)
            return _error(web, "Transcription failed.", 502)
        return web.json_response({"object": "gots.dictation_piece", **recorded}, status=202)

    async def warm_dictation(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        result = await asyncio.to_thread(dictation.warm)
        return web.json_response({"object": "gots.dictation_warm", **result})

    async def confirm_dictation(request: "web.Request") -> "web.Response":
        """The one call that carries a take's words: what was heard, tidied at the bot's level,
        whichever route heard it (ADR 0263)."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        path = store_path()
        # The level and the pick are independent, and each is its own store open: read them together.
        level, cleanup_model = await asyncio.to_thread(
            lambda: (_cleanup_level(path), _cleanup_pick(path))
        )
        try:
            result = await asyncio.to_thread(
                dictation.confirm,
                path,
                request.match_info["take"],
                body.get("pieces"),
                level=level,
                model=cleanup_model,
            )
        except dictation.MissingPieces as error:
            # The app sends exactly these once more and confirms again; a second miss fails the take.
            return web.json_response(
                {"error": {"message": str(error)}, "missing": error.missing}, status=409
            )
        except dictation.DictationError as error:
            return _error(web, str(error), error.status)
        except Exception:
            logger.warning("gots: couldn't answer a dictation take", exc_info=True)
            return _error(web, "Transcription failed.", 502)
        return web.json_response({"object": "gots.dictation", **result})

    async def live_dictation(request: "web.Request") -> "web.Response":
        """The same authenticated profile routes as uploaded takes; no dashboard or vendor token."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        path, take = store_path(), request.match_info["take"]
        action = request.match_info["action"]
        try:
            if action == "frame":
                data = await request.read()
                try:
                    index = int(request.query.get("index", ""))
                except ValueError:
                    index = -1
                result = await asyncio.to_thread(dictation.stream_frame, path, take, index, data)
            else:
                body = await json_body(request)
                if body is None:
                    if action == "finish":
                        await asyncio.to_thread(dictation.abort_live, path, take)
                    return _error(web, "Body must be a JSON object", 400)
                if action == "start":
                    result = await asyncio.to_thread(dictation.stream_start, path, take, body.get("provider"))
                elif action == "finish":
                    level, cleanup_model = await asyncio.to_thread(
                        lambda: (_cleanup_level(path), _cleanup_pick(path))
                    )
                    result = await asyncio.to_thread(
                        dictation.stream_finish, path, take, body.get("frames"),
                        level=level, model=cleanup_model,
                    )
                else:
                    return _error(web, "Unknown live dictation action.", 404)
        except dictation.DictationError as error:
            return _error(web, str(error), error.status)
        except web.HTTPRequestEntityTooLarge:
            if action in ("frame", "finish"):
                await asyncio.to_thread(dictation.abort_live, path, take)
            return _error(web, "The live audio frame is too long.", 413)
        except Exception:
            logger.warning("gots: live dictation failed", exc_info=True)
            return _error(web, "Live transcription failed.", 502)
        return web.json_response({"object": "gots.dictation_live", **result})

    async def cancel_dictation(request: "web.Request") -> "web.Response":
        """Takes a take off the host at once, rather than leaving its audio to expire."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        removed = await asyncio.to_thread(
            dictation.cancel, store_path(), request.match_info["take"]
        )
        return web.json_response({"object": "gots.dictation_cancelled", "removed": bool(removed)})

    async def served_file(request: "web.Request", resolve: Any) -> "web.StreamResponse":
        """Serves the file a query's ``path`` names, once ``resolve`` has validated it. What the
        platform shows is served in place; anything else is handed over as a download named as the
        file. aiohttp's own file response answers a ``Range`` with the span asked for, which is what
        lets a player seek.

        It takes no view on who may ask: each route below says who it lets in, so no caller can
        serve a file by handing this helper a flag.
        """
        try:
            file = await asyncio.to_thread(resolve, request.query.get("path", ""))
        except media.MediaError as error:
            return _error(web, str(error), error.status)
        headers = media.response_headers(file.name, media.content_type(file), ranges="bytes")
        return web.FileResponse(file, headers=headers)

    async def sign_media_url(request: "web.Request") -> "web.Response":
        """Mints a URL for one file: a signature over the path, this profile and an expiry.

        The app can't send its key with an ``<img>`` or a ``<video>``, so it asks here for a URL and
        keeps it only while the expiry this answer names is worth drawing from — a page outlives the
        minutes a signature lives for, so it mints another when one runs out (ADR 0075). What it mints
        is worth one path until it expires.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        path = (body or {}).get("path")
        if not isinstance(path, str) or not path:
            return _error(web, "Body needs a path.", 400)
        try:
            file = await asyncio.to_thread(media.media_file, path)
        except media.MediaError as error:
            return _error(web, str(error), error.status)
        key = await asyncio.to_thread(media.signing_key, store_path())
        # The media route beside this one: one mint tail for both addresses (media.py), so a bot at
        # /p/<profile> keeps its prefix.
        url, expires = media.signed_url(
            request, key, path, _request_profile() or "", {"path": path}
        )
        answer = {
            "object": "gots.media_url",
            "path": path,
            "url": url,
            "expires": expires,
            "type": media.content_type(file),
            "size": await asyncio.to_thread(lambda: file.stat().st_size),
        }
        if answer["type"] == "text/html":
            # A page also gets its folder's address, which the Previewer puts in its `<base href>` so
            # the page loads its own files from there and below (ADR 0135). Same life as the URL.
            answer["folder"], _ = media.page_url(
                request, key, file.parent.resolve(), _request_profile() or ""
            )
        return web.json_response(answer)

    async def serve_media(request: "web.Request") -> "web.StreamResponse":
        """The media route: this bot's key, or — where an element can't carry one — a URL it signed."""
        path = request.query.get("path", "")
        signed = request.query.get(media.URL_PARAM, "")
        # A request with no signature is the ordinary one, behind the key like every other route.
        if signed:
            key = await asyncio.to_thread(media.signing_key, store_path())
            permitted = await asyncio.to_thread(
                media.covers, key, signed, path, _request_profile() or ""
            )
            if not permitted:
                return _error(web, "Unauthorized", 401)
        else:
            denied = unauthorized(request)
            if denied is not None:
                return denied
        return await served_file(request, media.media_file)

    async def serve_page_file(request: "web.Request") -> "web.StreamResponse":
        """A page's own file: one under the folder its token was signed for (ADR 0135).

        The token is the address's own segment, so the page's ``<base href>`` resolves every relative
        URL — the ones its markup names and the ones its scripts build — to a request here. Nothing
        above the folder is served, and nothing through a link out of it. The answer says ``*`` for
        CORS: the frame asking has an opaque origin (``null``), a font or a module script is only
        read with CORS, and the token, not the origin, is what lets a request in.
        """
        key = await asyncio.to_thread(media.signing_key, store_path())
        folder = await asyncio.to_thread(
            media.folder_covered, key, request.match_info.get("token", ""), _request_profile() or ""
        )
        cors = {"Access-Control-Allow-Origin": "*"}
        if folder is None:
            response = _error(web, "Unauthorized", 401)
            response.headers.update(cors)
            return response
        try:
            file = await asyncio.to_thread(
                media.folder_file, folder, request.match_info.get("rest", "")
            )
        except media.MediaError as error:
            response = _error(web, str(error), error.status)
            response.headers.update(cors)
            return response
        headers = {
            "content-type": media.page_content_type(file),
            "accept-ranges": "bytes",
            "cache-control": f"private, max-age={media.URL_LIFETIME_S}",
            "x-content-type-options": "nosniff",
            **cors,
        }
        return web.FileResponse(file, headers=headers)

    app.router.add_get(f"{PREFIX}/media", serve_media)
    app.router.add_get(f"{PREFIX}/media/{media.PAGE_SEGMENT}/{{token}}/{{rest:.*}}", serve_page_file)
    app.router.add_post(f"{PREFIX}/media/url", sign_media_url)

    app.router.add_post(f"{PREFIX}/dictation/warm", warm_dictation)
    # A take's three verbs (ADR 0074): a Piece goes up blind, the Confirm answers for the whole take,
    # and Cancel takes its audio away at once.
    app.router.add_post(f"{PREFIX}/dictation/{{take}}/piece", dictation_piece)
    app.router.add_post(f"{PREFIX}/dictation/{{take}}/confirm", confirm_dictation)
    app.router.add_post(f"{PREFIX}/dictation/{{take}}/live/{{action}}", live_dictation)
    app.router.add_delete(f"{PREFIX}/dictation/{{take}}", cancel_dictation)
    app.router.add_post(f"{PREFIX}/sessions/{{session_id}}/attachments", upload_attachment)
    app.router.add_get(f"{PREFIX}/runs/live", live_runs)
    app.router.add_get(f"{PREFIX}/events", stream_events)
    app.router.add_get(f"{PREFIX}/host/events", stream_host_events)
    app.router.add_get(f"{PREFIX}/host/runs/live", host_runs_live)
    app.router.add_get(f"{PREFIX}/host/jobs", host_jobs)
    app.router.add_post(f"{PREFIX}/push", push_subscribe)
    app.router.add_post(f"{PREFIX}/push/remove", push_unsubscribe)
    app.router.add_post(f"{PREFIX}/push/mute", push_mute)
    app.router.add_post(f"{PREFIX}/push/dismiss", push_dismiss)
    app.router.add_post(f"{PREFIX}/push/key", push_key)
    app.router.add_post(f"{PREFIX}/push/key/remove", push_key_remove)
    app.router.add_get(f"{PREFIX}/push/ntfy", push_ntfy_read)
    app.router.add_post(f"{PREFIX}/push/ntfy", push_ntfy_write)
    app.router.add_post(f"{PREFIX}/push/ntfy/remove", push_ntfy_remove)
    app.router.add_get(f"{PREFIX}/account", account_read)
    app.router.add_post(f"{PREFIX}/account", account_write)
    app.router.add_post(f"{PREFIX}/account/device", account_device)
    app.router.add_delete(f"{PREFIX}/account", account_remove)
    # A button's own link (answers.py): the one route outside `unauthorized()`, POST alone, so a
    # read of it spends nothing. Every route gains its /p/<profile> twin with the rest.
    app.router.add_post(f"{PREFIX}/push/answer/{{token}}", push_answer)
    # A reply typed in the tray: the same kind of link, redeemed only as a reply.
    app.router.add_post(f"{PREFIX}/push/reply/{{token}}", push_reply)
    app.router.add_post(f"{PREFIX}/runs/{{run_id}}/clarify", answer_clarify)
    # An approval a turn the Bot Chat's owner runs waits on: Hermes's own run route cannot answer it
    # (a delivered turn has no admission), so the plugin settles it where the session lives.
    app.router.add_post(f"{PREFIX}/runs/{{run_id}}/approval", answer_approval)
    app.router.add_post(f"{PREFIX}/runs/{{run_id}}/answers", hold_answers)
    app.router.add_get(f"{PREFIX}/runs/{{run_id}}/answers", read_answers)
    async def get_speech(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        config_path = host_config_path()
        path = store_path()
        gate = await asyncio.to_thread(research.llm_gate)
        scope = profile_scope()

        def run() -> Dict[str, Any]:
            with scope():
                # The page's other rows ride on the one read it already makes (ADR 0063).
                return speech.read(config_path, path, gate, with_stt=True)

        try:
            payload = await asyncio.to_thread(run)
        except Exception:
            logger.warning("gots: couldn't read the host's speech settings", exc_info=True)
            return _error(web, "Couldn't read the host's speech settings.", 502)
        return web.json_response({"object": "gots.speech", "speech": payload})

    async def set_speech(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if not body or not any(
            key in body for key in ("model", "cleanup_model", "cleanup_level")
        ):
            return _error(web, "Body needs a model, a cleanup_model or a cleanup_level.", 400)
        config_path = host_config_path()
        path = store_path()
        scope = profile_scope()
        gate = await asyncio.to_thread(research.llm_gate)

        def run() -> Dict[str, Any]:
            with scope():
                if "model" in body:
                    speech.set_model(config_path, body.get("model"))
                if "cleanup_model" in body:
                    speech.set_cleanup(path, body.get("cleanup_model"), gate, config_path)
                if "cleanup_level" in body:
                    speech.set_level(path, body.get("cleanup_level"))
                return speech.read(config_path, path, gate, with_stt=True)

        try:
            payload = await asyncio.to_thread(run)
        except speech.Withheld as error:
            return _error(web, str(error), 403)
        except ValueError as error:
            return _error(web, str(error), 400)
        except ImportError:
            return _error(web, "This Hermes version can't read speech settings from here.", 501)
        except Exception as error:
            logger.warning("gots: couldn't save the speech settings", exc_info=True)
            return _error(web, f"The host couldn't save the speech setting: {error}", 502)
        return web.json_response({"object": "gots.speech", "speech": payload})

    app.router.add_get(f"{PREFIX}/speech", get_speech)
    app.router.add_post(f"{PREFIX}/speech", set_speech)

    async def probe_speech(request: "web.Request") -> "web.Response":
        """Times this host's own hearing on the models it has, and answers the page it draws.

        A measurement is the host's and is taken once: this route is how a page asks for it, and
        the answer is the same ``speech`` block, with the rows carrying their factor and the one
        row the measurement recommends. A host already hearing a take is asked again later rather
        than timed under it.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        config_path = host_config_path()
        path = store_path()
        scope = profile_scope()
        gate = await asyncio.to_thread(research.llm_gate)

        def run() -> Dict[str, Any]:
            with scope():
                return speech.probe(config_path, path, gate)

        try:
            payload = await asyncio.to_thread(run)
        except speech_probe.Busy as error:
            return _error(web, str(error), 409)
        except speech_probe.Unavailable as error:
            return _error(web, str(error), 501)
        except Exception as error:
            logger.warning("gots: couldn't measure this host's speech models", exc_info=True)
            return _error(web, f"The host couldn't measure its speech models: {error}", 502)
        return web.json_response({"object": "gots.speech", "speech": payload})

    app.router.add_post(f"{PREFIX}/speech/probe", probe_speech)

    def keyed_settings_route(
        *,
        write: Callable[..., Any],
        read: Callable[[Path], Dict[str, Any]],
        object_name: str,
        field: str,
        no_schema: str,
        failed: str,
    ):
        """A POST that writes one key of the bot's own ``config.yaml`` and answers the fresh block.

        Speech-to-text, the General page and the provider picks on that page all write one dotted key
        and answer what the host now holds, so they share one ladder: the body's own refusal, the
        profile's scope, the thread the write runs on, and the three answers a refused write can have.
        """

        async def handler(request: "web.Request") -> "web.Response":
            denied = unauthorized(request)
            if denied is not None:
                return denied
            body = await json_body(request)
            if not body or "key" not in body:
                return _error(web, "Body needs a key and a value.", 400)
            config_path = host_config_path()
            scope = profile_scope()

            def run() -> Dict[str, Any]:
                with scope():
                    write(config_path, body.get("key"), body.get("value"))
                    # The page answers as it now stands: one read, so the row shows what the file
                    # holds rather than what the app hoped it wrote.
                    return read(config_path)

            try:
                payload = await asyncio.to_thread(run)
            except ValueError as error:
                return _error(web, str(error), 400)
            except ImportError:
                return _error(web, no_schema, 501)
            except Exception as error:
                logger.warning(failed, exc_info=True)
                return _error(web, f"{failed}: {error}", 502)
            # What this write changed is drawn on devices this one will never touch — the mic in
            # another phone's composer, which keeps its answer for five minutes — so the write is
            # noted for them, the way a title is (ADR 0164). Not throttled: two settings written a
            # moment apart are two changes, and a device told to read only once would keep the state
            # between them.
            events.note("settings", path=store_path(), force=True)
            return web.json_response({"object": object_name, field: payload})

        return handler

    set_stt = keyed_settings_route(
        write=speech.set_stt_value,
        read=speech.stt_settings,
        object_name="gots.stt",
        field="stt",
        no_schema="This Hermes version can't read speech settings from here.",
        failed="The host couldn't save the speech setting",
    )
    app.router.add_post(f"{PREFIX}/stt", set_stt)

    # A speech provider's API key (speech.py): written and removed through Hermes's credential
    # lifecycle, and answered as the stt block, in which a key is only ever `key_set`. The key is
    # neither logged nor echoed, and this route's 502 is the plugin's sentence, since the host's own
    # could hold the value.
    def stt_key_route(*, needs_body: bool, failed: str, logged: str, unavailable: str):
        async def handler(request: "web.Request") -> "web.Response":
            denied = unauthorized(request)
            if denied is not None:
                return denied
            given: Dict[str, Any] = {}
            if needs_body:
                given = await json_body(request) or {}
                if not isinstance(given.get("provider"), str) or not isinstance(
                    given.get("key"), str
                ):
                    return _error(web, "Body needs a provider and a key.", 400)
            provider = given.get("provider") or str(request.match_info.get("provider") or "")
            config_path = host_config_path()
            scope = profile_scope()

            def run() -> Dict[str, Any]:
                with scope():
                    if needs_body:
                        return speech.write_key(config_path, provider, given["key"])
                    return speech.remove_key(config_path, provider)

            try:
                payload = await asyncio.to_thread(run)
            except ValueError as error:
                return _error(web, str(error), 400)
            except ImportError:
                return _error(web, unavailable, 501)
            except Exception as error:
                # The type alone: a traceback's message could carry the key.
                logger.warning("%s (%s)", logged, type(error).__name__)
                return _error(web, failed, 502)
            return web.json_response({"object": "gots.stt", "stt": payload})

        return handler

    app.router.add_post(
        f"{PREFIX}/stt/key",
        stt_key_route(
            needs_body=True,
            failed="The host couldn't save the key.",
            logged="gots: couldn't write a speech provider's key",
            unavailable="This Hermes version can't write an API key from here.",
        ),
    )
    app.router.add_delete(
        f"{PREFIX}/stt/key/{{provider}}",
        stt_key_route(
            needs_body=False,
            failed="The host couldn't remove the key.",
            logged="gots: couldn't remove a speech provider's key",
            unavailable="This Hermes version can't remove an API key from here.",
        ),
    )

    # A speech provider's address (speech.py): the `base_url` in its own `stt.<name>` block, for the
    # providers whose runtime reads one. An empty address takes it out again and leaves the provider
    # dialling the vendor's own, so the same route clears what it sets.
    async def stt_base_url(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request) or {}
        if not isinstance(body.get("provider"), str) or not isinstance(body.get("base_url"), str):
            return _error(web, "Body needs a provider and a base URL.", 400)
        config_path = host_config_path()
        scope = profile_scope()

        def run() -> Dict[str, Any]:
            with scope():
                return speech.write_base_url(config_path, body["provider"], body["base_url"])

        try:
            payload = await asyncio.to_thread(run)
        except ValueError as error:
            return _error(web, str(error), 400)
        except ImportError:
            return _error(web, "This Hermes version can't set a speech provider's address.", 501)
        except Exception as error:
            logger.warning("gots: couldn't write a speech provider's address", exc_info=True)
            return _error(web, f"The host couldn't save the address: {error}", 502)
        return web.json_response({"object": "gots.stt", "stt": payload})

    app.router.add_post(f"{PREFIX}/stt/base-url", stt_base_url)

    def keyed_settings_read(
        *,
        read: Callable[[Path], Dict[str, Any]],
        object_name: str,
        field: str,
        no_schema: str,
        failed: str,
    ):

        async def handler(request: "web.Request") -> "web.Response":
            denied = unauthorized(request)
            if denied is not None:
                return denied
            config_path = host_config_path()
            scope = profile_scope()

            def run() -> Dict[str, Any]:
                with scope():
                    return read(config_path)

            try:
                payload = await asyncio.to_thread(run)
            except ImportError:
                return _error(web, no_schema, 501)
            except Exception as error:
                logger.warning(failed, exc_info=True)
                return _error(web, f"The host couldn't read its config: {error}", 502)
            return web.json_response({"object": object_name, field: payload})

        return handler

    # A bot's Hermes settings are the host's config tabs (`general.py`'s table), so one route pair per
    # tab answers the same block under `config/<tab>`. `/general` and `/delegation-settings` are the
    # addresses the app asked for before the list, and they stay for the apps that still ask for them.
    # Fields are the host's own schema, so there is no table here to drift from it. A null value
    # clears the key.
    routes = [(tab, f"config/{tab}", "config") for tab in general.HOST_TABS]
    routes += [
        (general.TAB, "general", "general"),
        (general.DELEGATION, "delegation-settings", "delegation"),
    ]
    for tab, route, field in routes:
        read_tab = partial(general.read, tab=tab)
        # A tab's own route answers `gots.config`; the two addresses the app has always asked answer
        # the names they always have, so an app from before the list reads what it expects.
        object_name = (
            "gots.config" if route.startswith("config/") else f"gots.{route.replace('-', '_')}"
        )
        label = general.LABELS[tab]
        no_schema = f"This Hermes version can't show its own {label} settings."
        app.router.add_get(
            f"{PREFIX}/{route}",
            keyed_settings_read(
                read=read_tab,
                object_name=object_name,
                field=field,
                no_schema=no_schema,
                failed=f"gots: couldn't read the host's {label} settings",
            ),
        )
        app.router.add_post(
            f"{PREFIX}/{route}",
            keyed_settings_route(
                write=partial(general.set_value, tab=tab),
                read=read_tab,
                object_name=object_name,
                field=field,
                no_schema=no_schema,
                failed="The host couldn't save that setting",
            ),
        )

    # The bot's LLM providers, each key as the mask the host made of it (llm_providers.py): the page
    # is drawn from the host's own catalog and its own custom-endpoint list, so a provider Hermes
    # adds later is a row without an app release. All five routes answer the one block, so the page
    # has one loading state, one refusal banner and no cache.
    def llm_route(
        *,
        action: Callable[..., Dict[str, Any]],
        unavailable: str,
        failed: str,
        logged: str,
        needs_body: Optional[str] = None,
        whole: Optional[Callable[[Dict[str, Any]], bool]] = None,
        target: bool = False,
    ):
        """One LLM Providers route: the page's own ladder, and the block every answer carries.

        ``action`` is the domain call. It is handed the profile's ``config.yaml`` and then what the
        route reads — the body, where ``needs_body`` is the sentence for one this route can't use
        and ``whole`` what a body has to carry for it; or the target its address names (``target``);
        or nothing at all. Everything else is the same on all five, so it is written once: the API
        server's own auth check, the profile's scope, the thread the work runs on, a ``ValueError``
        as the 400 in the domain's sentence, an ``EndpointInUse`` as the plan's 409 under
        ``endpoint_in_use``, an ``ImportError`` as the 501 that says this host can't do it at all,
        and anything else as this route's own 502 (``logged`` is the warning it leaves behind) —
        never the host's exception text, which the app promises never to draw.
        """

        async def handler(request: "web.Request") -> "web.Response":
            denied = unauthorized(request)
            if denied is not None:
                return denied
            given: Optional[Dict[str, Any]] = None
            if needs_body is not None:
                given = await json_body(request)
                if not given or (whole is not None and not whole(given)):
                    return _error(web, needs_body, 400)
            segment = str(request.match_info.get("target") or "").strip() if target else ""
            config_path = host_config_path()
            scope = profile_scope()

            def run() -> Dict[str, Any]:
                with scope():
                    if needs_body is not None:
                        return action(config_path, given)
                    if target:
                        return action(config_path, segment)
                    return action(config_path)

            try:
                payload = await asyncio.to_thread(run)
            except llm_providers.EndpointInUse as error:
                return _error(web, str(error), 409, code="endpoint_in_use")
            except ValueError as error:
                return _error(web, str(error), 400)
            except ImportError:
                return _error(web, unavailable, 501)
            except Exception:
                logger.warning(logged, exc_info=True)
                return _error(web, failed, 502)
            return web.json_response({"object": "gots.llm_providers", "llm": payload})

        return handler

    # The page's one read. The 502 is this route's own sentence: what is read is the host's catalog,
    # its env and its endpoint list, not the bot's General config the settings pages' read speaks of.
    app.router.add_get(
        f"{PREFIX}/llm-providers",
        llm_route(
            action=llm_providers.read,
            unavailable="This Hermes version can't show its API-key providers.",
            failed="The host couldn't list its API-key providers.",
            logged="gots: couldn't read the host's API-key providers",
        ),
    )

    # One key replaced, addressed by a catalog slug or an endpoint's `custom:<id>`: one address, one
    # key, whatever kind of row owns it. A body whose key is a mask is refused by the domain's own
    # host rule, and the key is neither logged nor echoed — this route's 502 is the plugin's
    # sentence, since the host's own could hold the value.
    app.router.add_post(
        f"{PREFIX}/llm-providers/key",
        llm_route(
            action=lambda config_path, body: llm_providers.write_key(
                config_path, body["target"], body["key"]
            ),
            needs_body="Body needs a target and a key.",
            whole=lambda one: isinstance(one.get("target"), str)
            and bool(one["target"].strip())
            and isinstance(one.get("key"), str),
            unavailable="This Hermes version can't write an API key from here.",
            failed="The host couldn't save the key.",
            logged="gots: couldn't write this bot's provider key",
        ),
    )

    # One provider pointed at another address: the base URL its catalog entry names a variable for,
    # written to the bot's `.env` through the host's own writer (llm_providers.py). An empty URL
    # takes the override out again, and a URL with no scheme or host is a 400 in the host's own
    # sentence. A provider with no such variable, and a target that names a custom endpoint, are
    # refused the same way rather than writing a variable nobody reads.
    app.router.add_post(
        f"{PREFIX}/llm-providers/base-url",
        llm_route(
            action=lambda config_path, body: llm_providers.write_base_url(
                config_path, body["target"], body["base_url"]
            ),
            needs_body="Body needs a target and a base URL.",
            whole=lambda one: isinstance(one.get("target"), str)
            and bool(one["target"].strip())
            and isinstance(one.get("base_url"), str),
            unavailable="This Hermes version can't set a provider's base URL from here.",
            failed="The host couldn't save that base URL.",
            logged="gots: couldn't write this bot's provider base URL",
        ),
    )

    # One provider's key removed: the address names it and there is no body, since a removal has no
    # key in it to send, log or echo. The lifecycle's own removal is idempotent, so a key that was
    # already absent answers the block rather than a refusal.
    app.router.add_delete(
        f"{PREFIX}/llm-providers/key/{{target}}",
        llm_route(
            action=llm_providers.remove_key,
            target=True,
            unavailable="This Hermes version can't remove an API key from here.",
            failed="The host couldn't remove the key.",
            logged="gots: couldn't remove this bot's provider key",
        ),
    )

    # One custom endpoint added or edited: the body's name, base URL and model, with the transport and
    # affinity header where it sends them and its id where the page is editing one. The entry is built
    # by the host's own builder and laid over the one stored (llm_providers.py), so a refusal — a URL
    # with no host, a name an endpoint already carries, an id this host doesn't list — is answered as a
    # 400 the user can read. The key is optional, and an absent one leaves the stored key alone.
    app.router.add_post(
        f"{PREFIX}/llm-providers/endpoints",
        llm_route(
            action=llm_providers.add_endpoint,
            needs_body="Body needs a name, a base URL and a model.",
            unavailable="This Hermes version can't add a custom endpoint from here.",
            failed="The host couldn't add that endpoint.",
            logged="gots: couldn't add this bot's custom endpoint",
        ),
    )

    # One custom endpoint removed, its id in the address and no body at all. The row the bot's model
    # runs on is the plan's 409 under `endpoint_in_use` — switching a model is Hermes's own picker's
    # decision — and every other refusal is a 400. The route never sees a key.
    app.router.add_delete(
        f"{PREFIX}/llm-providers/endpoints/{{target}}",
        llm_route(
            action=llm_providers.remove_endpoint,
            target=True,
            unavailable="This Hermes version can't remove a custom endpoint from here.",
            failed="The host couldn't remove that endpoint.",
            logged="gots: couldn't remove this bot's custom endpoint",
        ),
    )

    # The bot's provider accounts, the model providers its Hermes signs in to (llm_accounts.py):
    # the host's own dashboard OAuth catalog filtered to the device-code flows, each row carrying
    # its login state and its disconnect hint. The read answers the whole block from this profile's
    # scope; a host without the catalog answers 501 and advertises no `llm_accounts` feature.
    async def accounts_read(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        scope = profile_scope()

        def run() -> Dict[str, Any]:
            with scope():
                return llm_accounts.read()

        try:
            payload = await asyncio.to_thread(run)
        except ImportError:
            return _error(web, "This Hermes version can't sign in to provider accounts.", 501)
        except Exception:
            logger.warning("gots: couldn't read this bot's provider accounts", exc_info=True)
            return _error(web, "The host couldn't list its provider accounts.", 502)
        return web.json_response({"object": "gots.llm_accounts", "accounts": payload["accounts"]})

    app.router.add_get(f"{PREFIX}/llm-providers/accounts", accounts_read)

    async def accounts_start(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        target = str(request.match_info.get("target") or "").strip()
        scope = profile_scope()

        async def run() -> Dict[str, Any]:
            # The host's starter spawns its poller on a copy of this context, so the sign-in lands
            # in the profile the request named.
            with scope():
                return await llm_accounts.start(target)

        try:
            session = await run()
        except ValueError as error:
            return _error(web, str(error), 400)
        except ImportError:
            return _error(web, "This Hermes version can't sign in to provider accounts.", 501)
        except Exception:
            logger.warning("gots: couldn't start a provider account sign-in", exc_info=True)
            return _error(web, "The host couldn't start that sign-in.", 502)
        return web.json_response({"object": "gots.llm_accounts.session", "session": session})

    async def accounts_poll(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        target = str(request.match_info.get("target") or "").strip()
        session_id = str(request.match_info.get("session") or "").strip()
        try:
            wait = max(0.0, float(request.query.get("wait") or 0))
        except (TypeError, ValueError):
            wait = 0.0
        scope = profile_scope()

        async def run() -> Dict[str, Any]:
            with scope():
                return await llm_accounts.poll(target, session_id, wait)

        try:
            answer = await run()
        except ValueError as error:
            return _error(web, str(error), 400)
        except ImportError:
            return _error(web, "This Hermes version can't sign in to provider accounts.", 501)
        except Exception:
            logger.warning("gots: couldn't read a provider account sign-in", exc_info=True)
            return _error(web, "The host couldn't read that sign-in.", 502)
        return web.json_response({"object": "gots.llm_accounts.session", "session": answer})

    async def accounts_cancel(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        session_id = str(request.match_info.get("session") or "").strip()
        scope = profile_scope()

        def run() -> bool:
            with scope():
                return llm_accounts.cancel(session_id)

        try:
            cancelled = await asyncio.to_thread(run)
        except ValueError as error:
            return _error(web, str(error), 400)
        except ImportError:
            return _error(web, "This Hermes version can't sign in to provider accounts.", 501)
        except Exception:
            logger.warning("gots: couldn't cancel a provider account sign-in", exc_info=True)
            return _error(web, "The host couldn't cancel that sign-in.", 502)
        return web.json_response({"object": "gots.llm_accounts.session", "ok": cancelled})

    app.router.add_post(f"{PREFIX}/llm-providers/accounts/{{target}}/start", accounts_start)
    app.router.add_get(
        f"{PREFIX}/llm-providers/accounts/{{target}}/poll/{{session}}", accounts_poll
    )
    app.router.add_delete(
        f"{PREFIX}/llm-providers/accounts/sessions/{{session}}", accounts_cancel
    )

    # One provider account signed out through the host's own rules: a login the host says cannot
    # be disconnected from here answers its hint sentence as the 400, and a cleared login answers
    # the fresh block so the page draws the row as the host now reads it.
    async def accounts_disconnect(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        target = str(request.match_info.get("target") or "").strip()
        scope = profile_scope()

        def run() -> Dict[str, Any]:
            with scope():
                return llm_accounts.disconnect(target)

        try:
            payload = await asyncio.to_thread(run)
        except ValueError as error:
            return _error(web, str(error), 400)
        except ImportError:
            return _error(web, "This Hermes version can't sign in to provider accounts.", 501)
        except Exception:
            logger.warning("gots: couldn't disconnect a provider account", exc_info=True)
            return _error(web, "The host couldn't disconnect that account.", 502)
        return web.json_response({"object": "gots.llm_accounts", "accounts": payload["accounts"]})

    app.router.add_delete(f"{PREFIX}/llm-providers/accounts/{{target}}", accounts_disconnect)

    async def queue_response(session_id: str, path: Path) -> "web.Response":
        found = await asyncio.to_thread(outbox.read, path, session_id)
        runs = outbox.session_runs(adapter, await outbox.session_ids(adapter, session_id))
        statuses = {run.get("run_id"): run.get("status") for run in runs}
        for item in found["sent"]:
            item["run_status"] = statuses.get(item["run_id"])
        state = outbox.state(runs, found["resumed_at"])
        return web.json_response(
            {
                "object": "gots.queue",
                "items": found["items"],
                "sent": found["sent"],
                "paused": state == "paused",
            }
        )

    def follow_queue(request: "web.Request", session_id: str, path: Path) -> None:
        outbox.watch(session_id, _request_profile(), path, request.headers.get("Authorization"))
        events.note("session", session_id, path, True)

    async def get_queue(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        return await queue_response(request.match_info["session_id"], store_path())

    async def add_queued(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        session_id = request.match_info["session_id"]
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        files = body.get("attachments") or []
        if not isinstance(files, list) or not all(isinstance(file, dict) for file in files):
            return _error(web, "attachments must be a list", 400)
        files = outbox.clean_files(files)
        path = store_path()
        try:
            run = outbox.clean_body(session_id, body.get("body"))
            item = await asyncio.to_thread(
                outbox.add, path, session_id, _request_profile(), body.get("text", ""), files, run
            )
        except ValueError as error:
            return _error(web, str(error), 400)
        follow_queue(request, session_id, path)
        return web.json_response({"object": "gots.queued", "item": item})

    async def remove_queued(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        session_id = request.match_info["session_id"]
        path = store_path()
        removed = await asyncio.to_thread(outbox.remove, path, session_id, request.match_info["item_id"])
        events.note("session", session_id, path, True)
        return web.json_response({"object": "gots.queue.removed", "removed": removed})

    async def send_queued(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        session_id = request.match_info["session_id"]
        path = store_path()
        if not await asyncio.to_thread(outbox.promote, path, session_id, request.match_info["item_id"]):
            return _error(web, "That message isn't waiting any more.", 404)
        follow_queue(request, session_id, path)
        return await queue_response(session_id, path)

    async def steer_queued(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        session_id = request.match_info["session_id"]
        path = store_path()
        steered, failed = await outbox.steer(
            adapter,
            _request_profile(),
            path,
            session_id,
            request.match_info["item_id"],
            request.headers.get("Authorization"),
        )
        if failed is not None:
            return _error(web, failed[0], failed[1])
        follow_queue(request, session_id, path)
        return web.json_response(steered)

    app.router.add_get(f"{PREFIX}/sessions/{{session_id}}/queue", get_queue)
    app.router.add_post(f"{PREFIX}/sessions/{{session_id}}/queue", add_queued)
    app.router.add_post(f"{PREFIX}/sessions/{{session_id}}/queue/{{item_id}}/remove", remove_queued)
    app.router.add_post(f"{PREFIX}/sessions/{{session_id}}/queue/{{item_id}}/send", send_queued)
    app.router.add_post(f"{PREFIX}/sessions/{{session_id}}/queue/{{item_id}}/steer", steer_queued)

    # The queue Hermes itself keeps for a session: what waits there, and the turn a restart lost
    # (``plugin/pending.py``). The app reads it beside its own queue, and discards a lost one so the
    # messages behind it run — the TUI's ``/discard``, from the phone.
    async def get_pending(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        home = profile_home()
        try:
            found = await asyncio.to_thread(
                pending.read_for, adapter, home, request.match_info["session_id"]
            )
        except pending.PendingError as error:
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.pending", **found})

    async def discard_pending(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        session_id = request.match_info["session_id"]
        try:
            found = await pending.discard_for(
                adapter, profile_home(), session_id, request.match_info["admission_id"]
            )
        except pending.PendingError as error:
            return _error(web, str(error), error.status)
        path = store_path()
        # The discarded row can let a queued turn start at once: screens read the run and the queue.
        events.note("runs", session_id, path, True)
        events.note("session", session_id, path, True)
        return web.json_response({"object": "gots.pending.discarded", **found})

    app.router.add_get(f"{PREFIX}/sessions/{{session_id}}/pending", get_pending)
    app.router.add_post(
        f"{PREFIX}/sessions/{{session_id}}/pending/{{admission_id}}/discard", discard_pending
    )

    async def research_view(path: Path, mission_id: str) -> "web.Response":
        found = await asyncio.to_thread(research.mission, path, mission_id)
        if found is None:
            return _error(web, "No such mission.", 404)
        return web.json_response({"object": "gots.research.mission", "mission": found})

    async def research_step(request: "web.Request", step, *args) -> "web.Response":
        """Runs a step on a mission and answers with the mission as it now is."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        path, mission_id = store_path(), request.match_info["mission_id"]
        try:
            found = await asyncio.to_thread(step, path, mission_id, *args)
        except research.ResearchError as error:
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.research.mission", "mission": found})

    async def list_canvases(request: "web.Request") -> "web.Response":
        """Every canvas this bot has, drawn from its own record (canvases.py, ADR 0113).

        A record carries the build working in it, where one is: a phone's edit screen draws the
        record and never the document, so the build's phase and its activity line have to ride it —
        the one read both screens already poll.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        path = store_path()
        rows = await asyncio.to_thread(canvases.listing, path)
        working = await asyncio.to_thread(builds.open_map, path)
        if working:
            rows = [
                {**row, **({"build": working[row["id"]]} if row["id"] in working else {})}
                for row in rows
            ]
        return web.json_response({"object": "gots.canvases", "canvases": rows})

    async def create_canvas(request: "web.Request") -> "web.Response":
        """A canvas from a prompt: the record, its chat, and the run that builds it, queued.

        A start that carries files names the chat it made for the canvas and the records it saved
        under that chat's session, and both go to the store as they came; one that names neither
        is a start with a prompt alone, which the store mints a chat for.

        ``builds`` is what an app that knows the ``canvas_builds`` feature says: this canvas's
        requests are builds on their own sessions, and the queue hands them to the canvas's open
        build (builds.py, ADR 0170). An app that says nothing keeps the one-session path, so a
        canvas it made is written by its own session exactly as it was before.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        path = store_path()
        try:
            found = await asyncio.to_thread(
                canvases.create,
                path,
                request_profile=_request_profile(),
                bot_id=body.get("profile_id"),
                prompt=body.get("prompt"),
                body=body.get("body"),
                chat_id=body.get("chat_id"),
                files=body.get("files"),
                builds=body.get("builds") is True,
            )
        except canvases.CanvasError as error:
            return _error(web, str(error), error.status, error.code)
        # The run is the queue's to start, and the request that made the canvas follows it so the
        # first turn runs with the app closed; a failure here is not the canvas's.
        try:
            follow_queue(request, found["session_id"], path)
        except Exception:
            logger.debug("gots: couldn't follow a new canvas's queue", exc_info=True)
        return web.json_response({"object": "gots.canvas", "canvas": found}, status=202)

    async def canvas_answer(
        request: "web.Request",
        read,
        *args,
        kind: str = "gots.canvas",
        key: Optional[str] = "canvas",
    ) -> "web.Response":
        """A canvas's route answered by one read of it — the auth, the read and the refusal in one
        place, so a new read of a canvas cannot answer differently from the rest.

        ``kind`` is the object the answer says it is, and ``key`` the field a record of it rides: none
        where the read's own answer is the body, which is what a catalogue and a page of documents are.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            found = await asyncio.to_thread(
                read, store_path(), request.match_info["canvas_id"], *args
            )
        except canvases.CanvasError as error:
            return _error(web, str(error), error.status, error.code)
        return web.json_response({"object": kind, **({key: found} if key else found)})

    async def get_canvas(request: "web.Request") -> "web.Response":
        """One canvas: the version its record points at, which is what the app draws.

        Its documents ride it unless the caller asks ``?docs=none``: an app from before the paged
        read needs them with the page, while the app this bot ships asks for the record alone and
        then sweeps each collection a page at a time — a canvas of five thousand documents is never
        one answer. Either way the whole-array read is bounded to what that older app could hold.
        """
        return await canvas_answer(
            request, canvases.current, request.query.get("docs") != "none"
        )

    async def canvas_builds(request: "web.Request") -> "web.Response":
        """Every build this canvas has had, newest first, as the lane draws them (G10).

        A build's row is its request, the summary it ended on, what its checks said and the
        version it published — which is the lane's whole row — and a working build says where it
        is and what it is doing now. The transcript is not here: it stays behind the build's own
        session, which ``ready`` on the lane's line opens read-only.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            rows = await asyncio.to_thread(
                builds.listing, store_path(), request.match_info["canvas_id"]
            )
        except canvases.CanvasError as error:
            return _error(web, str(error), error.status, error.code)
        return web.json_response({"object": "gots.canvas.builds", "builds": rows})

    async def canvas_data(request: "web.Request") -> "web.Response":
        """A canvas's data as a catalogue: one row a collection, and what the whole of it weighs.

        The first read of a sweep (``canvases.data_catalogue``, canvases.py). No document rides
        it, so it costs the same for five thousand documents as for five — the documents themselves
        are asked for a page at a time, one collection at a time, from the route below.
        """
        return await canvas_answer(
            request, canvases.data_catalogue, kind="gots.canvas.data", key=None
        )

    async def canvas_documents(request: "web.Request") -> "web.Response":
        """One page of one collection, the key the next page starts after, and the collection's size.

        ``after`` is the last id the caller holds — the keyset every page here is cut on — and
        ``limit`` the page's size: ``PAGE_ROWS`` documents when the caller names none, clamped to
        ``PAGE_MAX`` past it, and refused where it is not a whole number of documents (``_limit``,
        canvases.py). A page past the collection's end is an empty one with ``next`` null. ``id``
        asks for that one document instead, in the same shape.
        """
        return await canvas_answer(
            request,
            canvases.data_page,
            request.match_info["collection"],
            request.query.get("after") or None,
            request.query.get("limit") or None,
            request.query.get("id") or None,
            kind="gots.canvas.documents",
            key=None,
        )

    async def undo_canvas(request: "web.Request") -> "web.Response":
        """Restores the version before the one drawn, which is what the app's Undo asks
        (canvases.py): a copy forward, so the page it walks off stays in the history."""
        return await canvas_answer(request, canvases.undo, request.query.get("docs") != "none")

    async def canvas_version(request: "web.Request") -> "web.Response":
        """One kept version of a canvas, which the app's Preview draws read-only (canvases.py).

        A version past the ones kept answers 404 in the words the app shows under its card.
        """
        return await canvas_answer(
            request,
            canvases.version_of,
            request.match_info["version"],
            kind="gots.canvas.version",
            key="version",
        )

    async def restore_canvas(request: "web.Request") -> "web.Response":
        """Copies a kept version forward as the canvas's next one (canvases.py), refused with 409
        while a build is working on the canvas or for the version it already draws. Its documents
        ride it unless the caller asks ``?docs=none``, as the canvas's own read does."""
        return await canvas_answer(
            request,
            canvases.restore,
            request.match_info["version"],
            request.query.get("docs") != "none",
        )

    async def check_update(request: "web.Request") -> "web.Response":
        """Whether the Gallery holds a newer version of this canvas (gallery.py), from the index the
        list keeps: ``{current, listed, latest?, needs?}``."""
        return await canvas_answer(
            request, gallery.check, VERSION, kind="gots.canvas_update", key=None
        )

    async def take_update(request: "web.Request") -> "web.Response":
        """Writes the Gallery's newer page as the canvas's next version (gallery.py), refused with
        409 while a build is working on it or where it is already the newest."""
        return await canvas_answer(request, gallery.update, VERSION)

    async def approve_build(request: "web.Request") -> "web.Response":
        """Approves the canvas's waiting plan: the draft opens, and the approval turn is queued on
        the build's own session (builds.py, G6).

        The turn is queued rather than posted so a run still working when the reader approves holds
        it behind that run, exactly as a message does. It rides the build's session rather than the
        canvas chat's, and the dispatcher posts it without taking it as a request: every request a
        build took rides the version it publishes, and an approval is not one.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        canvas_id = request.match_info["canvas_id"]
        try:
            found = await asyncio.to_thread(builds.approve, store_path(), canvas_id)
        except canvases.CanvasError as error:
            return _error(web, str(error), error.status, error.code)
        if found is None:
            return _error(web, "There is no such canvas.", 404)
        session = found["session_id"]
        try:
            await asyncio.to_thread(
                outbox.add,
                store_path(),
                session,
                _request_profile(),
                builds.APPROVAL,
                [],
                {"input": [{"role": "user", "content": builds.APPROVAL}], "approval": found["id"]},
            )
        except ValueError as error:
            return _error(web, str(error), 400)
        follow_queue(request, session, store_path())
        return web.json_response({"object": "gots.canvas.build", "build": found})

    async def stop_build(request: "web.Request") -> "web.Response":
        """Stops the canvas's build: nothing is published and the draft is kept (builds.py, G6)."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            found = await asyncio.to_thread(builds.stop, store_path(), request.match_info["canvas_id"])
        except canvases.CanvasError as error:
            return _error(web, str(error), error.status, error.code)
        if found is None:
            return _error(web, "There is no such canvas.", 404)
        # The run still at work is stopped with it, so the bot stops writing a draft nobody wants;
        # one that already ended answers a refusal, which changes nothing.
        run_id = found.get("run_id")
        if run_id:
            try:
                await outbox.post(
                    adapter,
                    _request_profile(),
                    f"/v1/runs/{run_id}/stop",
                    {},
                    authorization=request.headers.get("Authorization"),
                )
            except outbox.StartError:
                logger.debug("gots: couldn't stop the run of build %s", found["id"], exc_info=True)
        return web.json_response({"object": "gots.canvas.build", "build": found})

    async def update_canvas(request: "web.Request") -> "web.Response":
        """A canvas's name and its place in the list, written on the host so every device agrees.

        The answer is the canvas's record as the GET carries it, and no document: the screen that
        pinned, hid or renamed it already holds the version it draws.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        return await canvas_answer(request, canvases.update, body)

    async def export_canvas(request: "web.Request") -> "web.Response":
        """A canvas as one file (canvas_transfer.py): its page, memory and tests, data if asked.

        ``?data=1`` carries the canvas's documents; ``?summary=1`` answers only how many there are
        and what the file would weigh with them, which is what the Export sheet says before the
        user picks. The file itself is the body, the bytes the cap was checked against.
        """
        if request.query.get("summary") == "1":
            return await canvas_answer(
                request, canvas_transfer.summary, kind="gots.canvas.export", key="summary"
            )
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            body = await asyncio.to_thread(
                canvas_transfer.export,
                store_path(),
                request.match_info["canvas_id"],
                request.query.get("data") == "1",
            )
        except canvases.CanvasError as error:
            return _error(web, str(error), error.status, error.code)
        return web.Response(body=body, content_type="application/json", charset="utf-8")

    async def import_canvas(request: "web.Request") -> "web.Response":
        """A canvas from a file: its record, a fresh chat and version 1, marked foreign.

        Refused over ``MAX_IMPORT_BYTES`` before it is read, since Hermes's own cap would refuse a
        little more without words. ``unmet_tools`` names the declared tools this bot has no MCP
        server for, or is null where its servers couldn't be read: not knowing is not having none.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        size = getattr(request, "content_length", None)
        if size is not None and size > canvas_transfer.MAX_IMPORT_BYTES:
            return _error(web, canvas_transfer.too_big(size), 413)
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        path = store_path()
        try:
            found = await asyncio.to_thread(
                canvas_transfer.import_,
                path,
                bot_id=body.get("profile_id"),
                package=body.get("package"),
                plugin_version=VERSION,
            )
        except canvases.CanvasError as error:
            return _error(web, str(error), error.status, error.code)
        unmet: Optional[list] = []
        if found.get("tools"):
            # The servers of the profile this request is scoped to, which is the store the canvas
            # was just made in: ``profile_id`` is the app's name for the same bot, not a Hermes one.
            unmet = None
            try:
                if mcp.available() is None:
                    rows = await asyncio.to_thread(mcp.read, _request_profile())
                    servers = [row.get("name") for row in rows if isinstance(row, dict)]
                    unmet = canvas_transfer.unmet_tools(found["tools"], servers)
            except Exception:
                logger.warning("gots: couldn't read MCP servers for an import", exc_info=True)
        return web.json_response(
            {"object": "gots.canvas", "canvas": found, "unmet_tools": unmet}, status=201
        )

    async def gallery_list(request: "web.Request") -> "web.Response":
        """The store's canvases (gallery.py)."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            found = await asyncio.to_thread(gallery.listing, VERSION)
        except canvases.CanvasError as error:
            return _error(web, str(error), error.status, error.code)
        return web.json_response({"object": "gots.gallery", **found})

    async def gallery_install(request: "web.Request") -> "web.Response":
        """One store canvas installed as a foreign canvas of this bot's, from its pinned bytes."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        try:
            found = await asyncio.to_thread(
                gallery.install,
                store_path(),
                bot_id=body.get("profile_id"),
                slug=body.get("slug"),
                plugin_version=VERSION,
            )
        except canvases.CanvasError as error:
            return _error(web, str(error), error.status, error.code)
        return web.json_response({"object": "gots.canvas", "canvas": found}, status=201)

    async def delete_canvas(request: "web.Request") -> "web.Response":
        """Takes a canvas out of the store, and its chat and Hermes session with it (canvases.py)."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            found = await asyncio.to_thread(
                canvases.delete,
                store_path(),
                request.match_info["canvas_id"],
                home=profile_home(),
                db=await session_db(),
            )
        except canvases.CanvasError as error:
            return _error(web, str(error), error.status, error.code)
        return web.json_response({"object": "gots.canvas.deleted", **found})

    # One table of act locks per wiring: a lock is one server's, held in the thread the call runs
    # on, and a table made for a server this app no longer serves is nobody's to hold.
    canvas_locks: Dict[str, threading.Lock] = {}

    def canvas_readers(path: Path) -> Dict[str, page_calls.Read]:
        """The four host reads a canvas's page and its widget may ask for."""

        async def read_usage_shape(args: Dict[str, Any]) -> Dict[str, Any]:
            provider = str(args.get("provider") or "").strip().lower()
            if not provider:
                # The host's own rule, kept where the page's call reaches it: usage is one
                # provider's account, never every provider's.
                raise ValueError("A usage read names the provider it is for: pass one in args.")
            return await read_usage(provider)

        async def read_routines_shape(args: Dict[str, Any]) -> Dict[str, Any]:
            return {"routines": await asyncio.to_thread(_routine_summaries)}

        async def read_projects_shape(args: Dict[str, Any]) -> Dict[str, Any]:
            return {"projects": await read_projects()}

        async def read_sessions_shape(args: Dict[str, Any]) -> Dict[str, Any]:
            return {"sessions": await asyncio.to_thread(chats.summaries, path, CANVAS_READS_MAX)}

        readers = {
            "usage": read_usage_shape,
            "routines": read_routines_shape,
            "projects": read_projects_shape,
            "sessions": read_sessions_shape,
        }
        return {shape: readers[shape] for shape in page_calls.HOST_SHAPES}

    async def call_canvas(request: "web.Request") -> "web.Response":
        """A call a canvas's page makes: its own data, the four host reads, or a declared tool.

        The page owns its data (ADR 0113) and reads the bot's own facts, so those shapes are
        answered without consent — they write, read and query the canvas's own store and read what
        the app itself renders. A tool named ``<server>.<tool>`` is answered only where the version
        the page is drawn from declares it and the user allowed it (ADR 0114): ``canvases.may_call``
        reads both off the store, and a refusal's verdict rides back as the error's ``code``. The tab
        is told nothing it could call for any other canvas, since the id is this route's and not the
        body's.

        Each read answers the shape the app's own screens draw, and no more. ``sessions`` is this
        bot's chat list — flat, newest first, tombstones dropped — and not the Host's rooms, a
        project session or a canvas's own chat: each of those is its own screen's row, and the app's
        own rule (``listsAsChat``) is what the answer holds to. ``routines`` is each job's name, state
        and schedule in words, never its run ledger: a page that drew one row per routine would
        otherwise cost one SQLite connection per job, on every call.

        A canvas this store doesn't hold — one deleted since, whose tab may still be open — is a 404
        for every shape, read before anything is dispatched.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        canvas_id = request.match_info["canvas_id"]
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        path = store_path()

        # One read of the record before anything is dispatched. A tab left open on a canvas the
        # user deleted would otherwise keep answering its four free reads — the user's own chats
        # among them — while every write to it is a 404.
        if await asyncio.to_thread(canvases.record, path, canvas_id) is None:
            return _error(web, "There is no such canvas.", 404)

        own = {
            "data.put": lambda args: canvases.put_call(path, canvas_id, args),
            "data.remove": lambda args: canvases.remove_call(path, canvas_id, args),
            "data.query": lambda args: canvases.data_query(path, canvas_id, args),
        }
        try:
            result = await page_calls.answer(
                body,
                reads=canvas_readers(path),
                own=own,
                may_call=partial(canvases.may_call, path, canvas_id),
                may_read=partial(canvases.may_read, path, canvas_id),
                profile=_request_profile(),
                locks=canvas_locks,
            )
        except page_calls.CallRefused as error:
            return _error(web, str(error), error.status, error.reason)
        return web.json_response({"object": "gots.canvas.call", "result": result})

    async def grant_canvas(request: "web.Request") -> "web.Response":
        """The user's answer for one tool a canvas's page declares, and the canvas's answers after it.

        The answer is written on the host rather than kept by the device that gave it — the page
        calls from every device the user has — and it is the canvas's, so the version a bot writes
        next inherits it (ADR 0114). The list comes back with the row so a screen that asked never
        has to read the canvas again to draw the answers it now holds.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        canvas_id = request.match_info["canvas_id"]
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        path = store_path()
        try:
            found = await asyncio.to_thread(
                canvases.grant, path, canvas_id, body.get("tool"), body.get("allow")
            )
        except canvases.CanvasError as error:
            return _error(web, str(error), error.status, error.code)
        return web.json_response(
            {
                "object": "gots.canvas.grant",
                "grant": found["grant"],
                "grants": found["grants"],
            }
        )

    async def canvas_widget_source(request: "web.Request") -> "web.Response":
        """A widget's page and its canvas's documents, which a device draws it from (ADR 0317)."""
        return await canvas_answer(
            request, canvases.widget_payload, kind="gots.canvas.widget.source", key="widget"
        )

    async def list_research(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        path = store_path()
        # A /p/<profile> bot's missions are only seen once it asks.
        await asyncio.to_thread(research.resume, path)
        rows = await asyncio.to_thread(research.missions, path)
        return web.json_response(
            {"object": "gots.research", "missions": rows, "unavailable": research.available()}
        )

    async def create_research(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        reason = research.available()
        if reason:
            return _error(web, reason, 501)
        path, profile = store_path(), _request_profile()
        try:
            found = await asyncio.to_thread(
                research.create, path, profile, body.get("input"), body.get("type")
            )
        except research.ResearchError as error:
            return _error(web, str(error), error.status)
        research.spawn(path, found["id"], profile)
        return web.json_response({"object": "gots.research.mission", "mission": found}, status=202)

    async def get_research(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        return await research_view(store_path(), request.match_info["mission_id"])

    async def start_researcher(request: "web.Request", path: Path, found: Dict[str, Any]) -> None:
        """Starts each of the mission's lanes that has no run as an ordinary run, with the key the app
        asked with. A lane that can't be started fails the mission and starts nothing after it."""
        profile = _request_profile()
        if research.reads_itself(found):
            # The plugin reads a review itself, on its own thread: no run is posted for it.
            research.spawn(path, found["id"], profile)
            return
        research.watch(path, found["id"], profile)
        for lane in await asyncio.to_thread(research.unstarted_lanes, path, found):
            try:
                started = await outbox.post(
                    adapter,
                    profile,
                    "/v1/runs",
                    research.run_body(found, lane),
                    authorization=request.headers.get("Authorization"),
                )
            except outbox.StartError as error:
                await asyncio.to_thread(
                    research.set_run, path, found["id"], None, f"Couldn't start the research: {error}",
                    lane.name,
                )
                return
            run_id = started.get("run_id")
            if not (isinstance(run_id, str) and run_id):
                await asyncio.to_thread(
                    research.set_run, path, found["id"], None, "Hermes didn't start the research.",
                    lane.name,
                )
                return
            await asyncio.to_thread(research.set_run, path, found["id"], run_id, None, lane.name)

    async def research_brief(request: "web.Request") -> "web.Response":
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        answer = await research_step(request, research.confirm_brief, body)
        if answer.status == 200:
            research.spawn(store_path(), request.match_info["mission_id"], _request_profile())
        return answer

    async def research_edit(request: "web.Request") -> "web.Response":
        return await research_step(request, research.edit_brief)

    async def research_start(request: "web.Request") -> "web.Response":
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        answer = await research_step(request, research.approve_scope, body)
        if answer.status != 200:
            return answer
        path, mission_id = store_path(), request.match_info["mission_id"]
        found = await asyncio.to_thread(research.mission, path, mission_id)
        await start_researcher(request, path, found)
        return await research_view(path, mission_id)

    async def research_format(request: "web.Request") -> "web.Response":
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        answer = await research_step(request, research.make_format, body.get("format"))
        if answer.status == 200:
            research.spawn(store_path(), request.match_info["mission_id"], _request_profile())
        return answer

    async def research_followup(request: "web.Request") -> "web.Response":
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        answer = await research_step(request, research.followup, body)
        if answer.status != 200:
            return answer
        path, mission_id = store_path(), request.match_info["mission_id"]
        found = await asyncio.to_thread(research.mission, path, mission_id)
        # The same session, so the researcher knows what it already read.
        await start_researcher(request, path, found)
        return await research_view(path, mission_id)

    async def research_rewrite(request: "web.Request") -> "web.Response":
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        answer = await research_step(request, research.rewrite, body)
        if answer.status == 200:
            research.spawn(store_path(), request.match_info["mission_id"], _request_profile())
        return answer

    async def research_points(request: "web.Request") -> "web.Response":
        # The reader opened a part of a visit guide: its map points are looked up now, on request.
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        return await research_step(request, research.locate, body.get("part"), _request_profile())

    async def research_retry(request: "web.Request") -> "web.Response":
        answer = await research_step(request, research.retry)
        if answer.status != 200:
            return answer
        path, mission_id = store_path(), request.match_info["mission_id"]
        found = await asyncio.to_thread(research.mission, path, mission_id)
        if found["stage"] == "reading":
            # The lanes that didn't complete, each in its own session, so a researcher carries on
            # from what it already recorded.
            await start_researcher(request, path, found)
        else:
            research.spawn(path, mission_id, _request_profile())
        return await research_view(path, mission_id)

    async def remove_research(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        path, mission_id = store_path(), request.match_info["mission_id"]
        found = await asyncio.to_thread(research.remove, path, mission_id)
        if found is None:
            return _error(web, "No such mission.", 404)
        for run_id in found["runs"].values():
            if research._run_status(run_id) not in research.ACTIVE:
                continue
            try:
                await outbox.post(
                    adapter,
                    _request_profile(),
                    f"/v1/runs/{run_id}/stop",
                    {},
                    authorization=request.headers.get("Authorization"),
                )
            except outbox.StartError:
                logger.debug("gots: couldn't stop the researcher of %s", mission_id, exc_info=True)
        return web.json_response({"object": "gots.research.removed", "removed": True})

    async def meeting_view(path: Path, meeting_id: str) -> "web.Response":
        found = await asyncio.to_thread(meetings.meeting, path, meeting_id)
        if found is None:
            return _error(web, "No such meeting.", 404)
        return web.json_response({"object": "gots.meeting", "meeting": found})

    async def list_meetings(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        path = store_path()
        await asyncio.to_thread(meetings.resume, path)
        rows = await asyncio.to_thread(meetings.meetings, path, _request_profile())
        return web.json_response(
            {"object": "gots.meetings", "meetings": rows, "unavailable": meetings.available()}
        )

    async def create_meeting(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        try:
            found = await asyncio.to_thread(
                meetings.create,
                store_path(),
                _request_profile(),
                body.get("title"),
                body.get("project_id"),
                body.get("parts"),
                body.get("transcript"),
            )
        except meetings.MeetingError as error:
            return _error(web, str(error), error.status)
        if found["stage"] == "writing":
            meetings.spawn(store_path(), found["id"])
        return web.json_response({"object": "gots.meeting", "meeting": found}, status=201)

    async def get_meeting(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        return await meeting_view(store_path(), request.match_info["meeting_id"])

    async def meeting_part(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            n = int(request.query.get("n", ""))
        except ValueError:
            return _error(web, "n must be a whole number.", 400)
        try:
            data = await request.read()
        except web.HTTPRequestEntityTooLarge:
            return _error(web, "The chunk is too large.", 413)
        try:
            found = await asyncio.to_thread(
                meetings.add_part,
                store_path(),
                request.match_info["meeting_id"],
                n,
                data,
                request.headers.get("content-type"),
            )
        except meetings.MeetingError as error:
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.meeting", "meeting": found})

    async def meeting_step(request: "web.Request", step) -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        path, meeting_id = store_path(), request.match_info["meeting_id"]
        try:
            found = await asyncio.to_thread(step, path, meeting_id)
        except meetings.MeetingError as error:
            return _error(web, str(error), error.status)
        if found["stage"] in ("transcribing", "writing") and not found["error"]:
            meetings.spawn(path, meeting_id)
        return web.json_response({"object": "gots.meeting", "meeting": found})

    async def ask_meeting(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        path, meeting_id = store_path(), request.match_info["meeting_id"]
        try:
            found = await asyncio.to_thread(meetings.ask, path, meeting_id, body.get("question"))
        except meetings.MeetingError as error:
            return _error(web, str(error), error.status)
        meetings.spawn_answer(path, meeting_id)
        return web.json_response({"object": "gots.meeting", "meeting": found}, status=202)

    async def mark_meeting_item(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        try:
            found = await asyncio.to_thread(
                meetings.set_done,
                store_path(),
                request.match_info["meeting_id"],
                body.get("item"),
                body.get("done"),
            )
        except meetings.MeetingError as error:
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.meeting", "meeting": found})

    async def meeting_audio(request: "web.Request") -> "web.StreamResponse":
        """The kept recording, with ranges, so a player can seek to a line's second."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        found = await asyncio.to_thread(meetings.recording, store_path(), request.match_info["meeting_id"])
        if found is None:
            return _error(web, "This meeting has no recording kept.", 404)
        headers = media.response_headers(
            found.name, media.content_type(found), ranges="bytes", cache="private, max-age=3600"
        )
        return web.FileResponse(found, headers=headers)

    async def finish_meeting(request: "web.Request") -> "web.Response":
        return await meeting_step(request, meetings.finish)

    async def retry_meeting(request: "web.Request") -> "web.Response":
        return await meeting_step(request, meetings.retry)

    async def remove_meeting(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        found = await asyncio.to_thread(meetings.remove, store_path(), request.match_info["meeting_id"])
        if found is None:
            return _error(web, "No such meeting.", 404)
        return web.json_response({"object": "gots.meeting.removed", "removed": True})

    def shelf_here() -> tuple:
        # On the loop thread, for the reason store_path is: the host's one shelf, the asking bot.
        home = profile_home()
        return shelf.shelf_path(home), shelf.bot_of(home), _request_profile()

    async def shelf_list(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        path, _bot, _scope = shelf_here()
        await asyncio.to_thread(shelf.resume, path)
        rows = await asyncio.to_thread(shelf.items, path)
        return web.json_response({"object": "gots.shelf", "items": rows, "unavailable": shelf.no_model()})

    async def shelf_save(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        path, bot, scope = shelf_here()
        how = body.get("how") if body.get("how") in ("share", "app") else "app"
        try:
            found = await asyncio.to_thread(
                shelf.save, path, bot, scope, "you", how, body.get("url"), body.get("text"),
                body.get("title"), body.get("why"),
            )
        except shelf.ShelfError as error:
            return _error(web, str(error), error.status)
        if found["state"] == "reading":
            shelf.spawn(path, found["id"])
        return web.json_response({"object": "gots.shelf.item", "item": found}, status=201)

    async def shelf_upload(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            data = await request.read()
        except web.HTTPRequestEntityTooLarge:
            return _error(web, "The file is larger than 10 MB.", 413)
        path, bot, scope = shelf_here()
        try:
            found = await asyncio.to_thread(
                shelf.save_file, path, bot, scope, "you", "upload", request.query.get("name"), data,
                request.headers.get("content-type") or "", request.query.get("why"),
            )
        except shelf.ShelfError as error:
            return _error(web, str(error), error.status)
        shelf.spawn(path, found["id"])
        return web.json_response({"object": "gots.shelf.item", "item": found}, status=201)

    async def shelf_get(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        path, _bot, _scope = shelf_here()
        found = await asyncio.to_thread(shelf.item, path, request.match_info["item_id"])
        if found is None:
            return _error(web, "No such item on the shelf.", 404)
        return web.json_response({"object": "gots.shelf.item", "item": found})

    async def shelf_text(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        path, _bot, _scope = shelf_here()
        try:
            found = await asyncio.to_thread(shelf.text_of, path, request.match_info["item_id"])
        except shelf.ShelfError as error:
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.shelf.text", **found})

    async def shelf_file(request: "web.Request") -> "web.StreamResponse":
        """An uploaded file's bytes: this bot's key, or an address ``shelf_file_url`` signed, since
        the phone's browser opens the file and can't carry the key."""
        item_id = request.match_info["item_id"]
        signed = request.query.get(media.URL_PARAM, "")
        if signed:
            key = await asyncio.to_thread(media.signing_key, store_path())
            permitted = await asyncio.to_thread(
                media.covers, key, signed, shelf.signed_path(item_id), _request_profile() or ""
            )
            if not permitted:
                return _error(web, "Unauthorized", 401)
        else:
            denied = unauthorized(request)
            if denied is not None:
                return denied
        path, _bot, _scope = shelf_here()
        try:
            found = await asyncio.to_thread(shelf.kept_file, path, item_id)
        except shelf.ShelfError as error:
            return _error(web, str(error), error.status)
        if found is None:
            return _error(web, "This item has no file.", 404)
        file, content_type, name = found
        headers = media.response_headers(name, content_type, ranges="bytes", cache="private, max-age=3600")
        return web.FileResponse(file, headers=headers)

    async def shelf_file_url(request: "web.Request") -> "web.Response":
        """Mints an address for an uploaded file, for the phone's browser to open without the key:
        this item's file alone, for the minutes a signature lives for."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        path, _bot, _scope = shelf_here()
        item_id = request.match_info["item_id"]
        try:
            found = await asyncio.to_thread(shelf.kept_file, path, item_id)
        except shelf.ShelfError as error:
            return _error(web, str(error), error.status)
        if found is None:
            return _error(web, "This item has no file.", 404)
        key = await asyncio.to_thread(media.signing_key, store_path())
        url, expires = media.signed_url(
            request, key, shelf.signed_path(item_id), _request_profile() or "", {}
        )
        return web.json_response({"object": "gots.shelf.file_url", "url": url, "expires": expires})

    async def shelf_change(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        path, _bot, _scope = shelf_here()
        changes = {
            key: body[key]
            for key in ("why", "title", "summary", "tags", "done", "later_until", "opened")
            if key in body
        }
        try:
            found = await asyncio.to_thread(shelf.set_fields, path, request.match_info["item_id"], **changes)
        except shelf.ShelfError as error:
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.shelf.item", "item": found})

    async def shelf_step(request: "web.Request", step, *args) -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        path, _bot, _scope = shelf_here()
        item_id = request.match_info["item_id"]
        try:
            found = await asyncio.to_thread(step, path, item_id, *args)
        except shelf.ShelfError as error:
            return _error(web, str(error), error.status)
        if found["state"] == "reading":
            shelf.spawn(path, item_id)
        return web.json_response({"object": "gots.shelf.item", "item": found})

    async def shelf_retry(request: "web.Request") -> "web.Response":
        return await shelf_step(request, shelf.retry)

    async def shelf_paste(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        return await shelf_step(request, shelf.paste, body.get("text"))

    async def shelf_keep_link(request: "web.Request") -> "web.Response":
        return await shelf_step(request, shelf.keep_link)

    async def shelf_remove(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        path, _bot, _scope = shelf_here()
        if not await asyncio.to_thread(shelf.remove, path, request.match_info["item_id"]):
            return _error(web, "No such item on the shelf.", 404)
        return web.json_response({"object": "gots.shelf.removed", "removed": True})

    async def shelf_find(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        path, _bot, _scope = shelf_here()
        try:
            found = await asyncio.to_thread(
                shelf.search, path, request.query.get("q"), request.query.get("kind") or None
            )
        except shelf.ShelfError as error:
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.shelf.search", **found})

    async def find_inside(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        path, home, shelved = store_path(), profile_home(), shelf_here()[0]
        try:
            found = await asyncio.to_thread(
                search.search, path, home, shelved, request.query.get("q"), _request_profile()
            )
        except search.SearchError as error:
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.search", **found})

    async def shelf_ask(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        path, bot, scope = shelf_here()
        reason = shelf.no_model()
        if reason:
            return _error(web, reason, 501)
        try:
            found = await asyncio.to_thread(shelf.ask, path, bot, scope, body.get("question"))
        except shelf.ShelfError as error:
            return _error(web, str(error), error.status)
        shelf.spawn_answer(path, found["id"])
        return web.json_response({"object": "gots.shelf.ask", "ask": found}, status=202)

    async def shelf_asked(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        path, _bot, _scope = shelf_here()
        try:
            found = await asyncio.to_thread(shelf.asked, path, request.match_info["ask_id"])
        except shelf.ShelfError as error:
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.shelf.ask", "ask": found})

    async def list_take_day(request: "web.Request") -> "web.Response":
        """One day note: the takes whose own clock and offset put them on `day`, oldest first.

        The day is the phone's to name, since only it knows the reader's zone; the host holds each
        entry's own instant and offset and applies the same midnight rule the app does. A day with
        nothing answers an empty list, and that is an answer rather than a refusal.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        key = request.query.get("day")
        try:
            entries = await asyncio.to_thread(
                takes.day_entries, store_path(), _request_profile(), key
            )
        except takes.TakeError as error:
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.takes.day", "day": key, "entries": entries})

    async def post_take(request: "web.Request") -> "web.Response":
        """One capture the phone drained: the Ogg as the body, its instant, offset, ms and stamp in the address.

        The address says whether the instant is the phone's clock rather than the charm's, because a
        charm never linked to one hands over 0 and the phone stamps those at the drain. The entry is
        answered at ``hearing`` — 202 — because the words are a decode, and the charm is told `Landed`
        on this answer rather than on the words: a host that has the take has it, and a host that
        can't hear refuses here with its reason so the phone keeps its copy on the charm.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            data = await request.read()
        except web.HTTPRequestEntityTooLarge:
            return _error(web, "The recording is too large.", 413)
        try:
            found = await asyncio.to_thread(
                takes.post,
                store_path(),
                _request_profile(),
                data,
                request.query.get("at"),
                request.query.get("offset"),
                request.query.get("ms"),
                request.query.get("stamped"),
            )
        except takes.TakeError as error:
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.takes", "entry": found}, status=202)

    async def post_take_act(request: "web.Request") -> "web.Response":
        """The one tap a waiting proposal takes: `do=start` starts the work it named, `do=dismiss` puts it down.

        A reading proposes at most one act that waits, of either kind, so a tap is spent by its own
        answer: a second one, or one on a take that proposed nothing, is a conflict (409) rather
        than a second start. A bot to-do's session and run are posted with the request's own key,
        threaded in here because a mission's tap has no use for one. The entry is answered as the
        day note draws it.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            found = await asyncio.to_thread(
                takes.act,
                store_path(),
                request.match_info["id"],
                request.query.get("do", "start"),
                request.headers.get("Authorization"),
            )
        except takes.TakeError as error:
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.takes", "entry": found})

    async def post_take_header(request: "web.Request") -> "web.Response":
        """Two sentences over one day's entries, in the bot's own words: asked for, never drawn unasked.

        The day is the address's only word, validated the way the day's own read validates it. A day
        with nothing said answers no header and calls no model; an unchanged day answers what it holds
        from an earlier ask, so pressing again costs nothing. A model that answered nothing useful
        stores nothing, and the app says so in its own words where it asked.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        key = request.query.get("day")
        try:
            found = await asyncio.to_thread(
                takes.header, store_path(), _request_profile(), key
            )
        except takes.TakeError as error:
            return _error(web, str(error), error.status)
        return web.json_response(
            {"object": "gots.takes.header", "day": key, "header": found}
        )

    async def list_dictations(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            limit = int(request.query.get("limit", dictations.DEFAULT_LIMIT))
        except ValueError:
            return _error(web, "limit must be a whole number.", 400)
        before = request.query.get("before")
        try:
            bound = int(before) if before is not None else None
        except ValueError:
            return _error(web, "before must be a whole number.", 400)
        rows = await asyncio.to_thread(
            dictations.rows,
            store_path(),
            _request_profile(),
            bound,
            request.query.get("before_id"),
            limit,
        )
        return web.json_response({"object": "gots.dictations", "dictations": rows})

    async def dictation_stats(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        answer = await asyncio.to_thread(dictations.stats, store_path(), _request_profile())
        return web.json_response({"object": "gots.dictations.stats", "stats": answer})

    async def write_dictation(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        body = await json_body(request)
        if body is None:
            return _error(web, "Body must be a JSON object", 400)
        try:
            found = await asyncio.to_thread(
                dictations.record, store_path(), _request_profile(), body
            )
        except dictations.DictationLogError as error:
            return _error(web, str(error), error.status)
        return web.json_response({"object": "gots.dictation", "dictation": found}, status=201)

    async def remove_dictation(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        removed = await asyncio.to_thread(
            dictations.remove,
            store_path(),
            _request_profile(),
            request.match_info["dictation_id"],
        )
        return web.json_response({"object": "gots.dictation.removed", "removed": bool(removed)})

    async def clear_dictations(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        answer = await asyncio.to_thread(dictations.clear, store_path(), _request_profile())
        return web.json_response({"object": "gots.dictations.cleared", "stats": answer})

    app.router.add_get(f"{PREFIX}/dictations", list_dictations)
    app.router.add_get(f"{PREFIX}/dictations/stats", dictation_stats)
    app.router.add_post(f"{PREFIX}/dictations", write_dictation)
    app.router.add_delete(f"{PREFIX}/dictations/{{dictation_id}}", remove_dictation)
    app.router.add_delete(f"{PREFIX}/dictations", clear_dictations)

    app.router.add_get(f"{PREFIX}/meetings", list_meetings)
    app.router.add_post(f"{PREFIX}/meetings", create_meeting)
    app.router.add_get(f"{PREFIX}/meetings/{{meeting_id}}", get_meeting)
    app.router.add_post(f"{PREFIX}/meetings/{{meeting_id}}/parts", meeting_part)
    app.router.add_post(f"{PREFIX}/meetings/{{meeting_id}}/ask", ask_meeting)
    app.router.add_post(f"{PREFIX}/meetings/{{meeting_id}}/finish", finish_meeting)
    app.router.add_post(f"{PREFIX}/meetings/{{meeting_id}}/retry", retry_meeting)
    app.router.add_post(f"{PREFIX}/meetings/{{meeting_id}}/remove", remove_meeting)
    app.router.add_post(f"{PREFIX}/meetings/{{meeting_id}}/done", mark_meeting_item)
    app.router.add_get(f"{PREFIX}/meetings/{{meeting_id}}/audio", meeting_audio)
    # The words typed, found inside everything this bot holds; see search.py.
    app.router.add_get(f"{PREFIX}/search", find_inside)
    # The host's shelf; see shelf.py. The fixed paths come before {item_id}.
    app.router.add_get(f"{PREFIX}/shelf", shelf_list)
    app.router.add_post(f"{PREFIX}/shelf", shelf_save)
    app.router.add_post(f"{PREFIX}/shelf/upload", shelf_upload)
    app.router.add_get(f"{PREFIX}/shelf/search", shelf_find)
    app.router.add_post(f"{PREFIX}/shelf/ask", shelf_ask)
    app.router.add_get(f"{PREFIX}/shelf/asks/{{ask_id}}", shelf_asked)
    app.router.add_get(f"{PREFIX}/shelf/{{item_id}}", shelf_get)
    app.router.add_post(f"{PREFIX}/shelf/{{item_id}}", shelf_change)
    app.router.add_get(f"{PREFIX}/shelf/{{item_id}}/text", shelf_text)
    app.router.add_get(f"{PREFIX}/shelf/{{item_id}}/file", shelf_file)
    app.router.add_post(f"{PREFIX}/shelf/{{item_id}}/file/url", shelf_file_url)
    app.router.add_post(f"{PREFIX}/shelf/{{item_id}}/retry", shelf_retry)
    app.router.add_post(f"{PREFIX}/shelf/{{item_id}}/paste", shelf_paste)
    app.router.add_post(f"{PREFIX}/shelf/{{item_id}}/link", shelf_keep_link)
    app.router.add_post(f"{PREFIX}/shelf/{{item_id}}/remove", shelf_remove)
    app.router.add_post(f"{PREFIX}/takes", post_take)
    app.router.add_post(f"{PREFIX}/takes/header", post_take_header)
    app.router.add_post(f"{PREFIX}/takes/{{id}}/act", post_take_act)
    app.router.add_get(f"{PREFIX}/takes", list_take_day)
    app.router.add_get(f"{PREFIX}/research", list_research)
    app.router.add_post(f"{PREFIX}/research", create_research)
    app.router.add_get(f"{PREFIX}/canvases", list_canvases)
    app.router.add_post(f"{PREFIX}/canvases", create_canvas)
    # Before the record's own routes: `import` would otherwise be read as a canvas's id.
    app.router.add_post(f"{PREFIX}/canvases/import", import_canvas)
    app.router.add_get(f"{PREFIX}/gallery", gallery_list)
    app.router.add_post(f"{PREFIX}/gallery/install", gallery_install)
    app.router.add_get(f"{PREFIX}/canvases/{{canvas_id}}", get_canvas)
    app.router.add_get(f"{PREFIX}/canvases/{{canvas_id}}/export", export_canvas)
    app.router.add_get(f"{PREFIX}/canvases/{{canvas_id}}/builds", canvas_builds)
    app.router.add_get(f"{PREFIX}/canvases/{{canvas_id}}/data", canvas_data)
    app.router.add_get(f"{PREFIX}/canvases/{{canvas_id}}/data/{{collection}}", canvas_documents)
    app.router.add_post(f"{PREFIX}/canvases/{{canvas_id}}", update_canvas)
    app.router.add_delete(f"{PREFIX}/canvases/{{canvas_id}}", delete_canvas)
    app.router.add_post(f"{PREFIX}/canvases/{{canvas_id}}/undo", undo_canvas)
    app.router.add_get(f"{PREFIX}/canvases/{{canvas_id}}/versions/{{version}}", canvas_version)
    app.router.add_post(
        f"{PREFIX}/canvases/{{canvas_id}}/versions/{{version}}/restore", restore_canvas
    )
    app.router.add_get(f"{PREFIX}/canvases/{{canvas_id}}/update", check_update)
    app.router.add_post(f"{PREFIX}/canvases/{{canvas_id}}/update", take_update)
    app.router.add_post(f"{PREFIX}/canvases/{{canvas_id}}/build/approve", approve_build)
    app.router.add_post(f"{PREFIX}/canvases/{{canvas_id}}/build/stop", stop_build)
    app.router.add_post(f"{PREFIX}/canvases/{{canvas_id}}/call", call_canvas)
    app.router.add_post(f"{PREFIX}/canvases/{{canvas_id}}/grants", grant_canvas)
    app.router.add_get(f"{PREFIX}/canvases/{{canvas_id}}/widget/source", canvas_widget_source)
    app.router.add_get(f"{PREFIX}/research/{{mission_id}}", get_research)
    app.router.add_post(f"{PREFIX}/research/{{mission_id}}/brief", research_brief)
    app.router.add_post(f"{PREFIX}/research/{{mission_id}}/edit", research_edit)
    app.router.add_post(f"{PREFIX}/research/{{mission_id}}/start", research_start)
    app.router.add_post(f"{PREFIX}/research/{{mission_id}}/formats", research_format)
    app.router.add_post(f"{PREFIX}/research/{{mission_id}}/followup", research_followup)
    app.router.add_post(f"{PREFIX}/research/{{mission_id}}/rewrite", research_rewrite)
    app.router.add_post(f"{PREFIX}/research/{{mission_id}}/retry", research_retry)
    app.router.add_post(f"{PREFIX}/research/{{mission_id}}/points", research_points)
    app.router.add_post(f"{PREFIX}/research/{{mission_id}}/remove", remove_research)
    async def list_agent_roster(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        home = home_of(store_path())
        data = await asyncio.to_thread(agents.roster, home)
        return web.json_response(data)

    async def list_external_agents(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        home = home_of(store_path())
        items = await asyncio.to_thread(external_agents.list_agents_for_home, home)
        return web.json_response({"object": "gots.external_agents", "agents": items})

    async def upsert_external_agent(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        payload = await json_body(request)
        if payload is None:
            return _error(web, "Expected a JSON object.", 400)
        path = store_path()
        try:
            saved = await asyncio.to_thread(external_agents.upsert_agent, path, payload)
        except external_agents.ExternalAgentError as err:
            return _error(web, str(err), err.status)
        return web.json_response({"object": "gots.external_agent", "agent": saved})

    async def delete_external_agent(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        agent_id = request.match_info.get("agent_id", "")
        path = store_path()
        removed = await asyncio.to_thread(external_agents.remove_agent, path, agent_id)
        if not removed:
            return _error(web, f"No external agent named {agent_id!r}.", 404)
        return web.json_response({"object": "gots.external_agent.deleted", "id": agent_id})

    async def list_mcp_bridge_peers(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        path = store_path()
        peers = await asyncio.to_thread(mcp_bridge.list_peers, path)
        return web.json_response({"object": "gots.mcp_bridge.peers", "peers": peers})

    async def mint_mcp_bridge_peer(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        payload = await json_body(request)
        if payload is None:
            return _error(web, "Expected a JSON object.", 400)
        path = store_path()
        try:
            minted = await asyncio.to_thread(
                mcp_bridge.mint_peer, path, payload.get("id"), name=payload.get("name")
            )
        except mcp_bridge.BridgeError as err:
            return _error(web, str(err), err.status)
        return web.json_response({"object": "gots.mcp_bridge.peer", **minted})

    async def revoke_mcp_bridge_peer(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        peer_id = request.match_info.get("peer_id", "")
        path = store_path()
        revoked = await asyncio.to_thread(mcp_bridge.revoke_peer, path, peer_id)
        if not revoked:
            return _error(web, f"No MCP bridge peer named {peer_id!r}.", 404)
        return web.json_response({"object": "gots.mcp_bridge.peer.revoked", "id": peer_id})

    async def post_mcp_bridge(request: "web.Request") -> "web.Response":
        path = store_path()
        home = home_of(path)
        profile = _request_profile()
        peer = await asyncio.to_thread(
            mcp_bridge.authenticate, path, request.headers.get("Authorization")
        )
        if peer is None:
            return _error(web, "Unauthorized MCP bridge peer.", 401)
        try:
            body = await request.json()
        except Exception:
            return web.json_response(
                {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}},
                status=400,
            )
        try:
            hop_count = int(request.headers.get("X-Gots-Hop-Count") or "0")
        except ValueError:
            hop_count = 0

        def _read_run_state(run_id: str, session_id: Optional[str]) -> Dict[str, Any]:
            statuses = getattr(adapter, "_run_statuses", None)
            run = statuses.get(run_id) if isinstance(statuses, dict) else None
            if not isinstance(run, dict):
                return {"status": "unknown", "run_id": run_id, "session_id": session_id or ""}
            out: Dict[str, Any] = {
                "status": str(run.get("status") or "running"),
                "run_id": run_id,
                "session_id": str(run.get("session_id") or session_id or ""),
            }
            output_val = run.get("output")
            if isinstance(output_val, str) and output_val:
                out["reply"] = output_val
            err_val = run.get("error")
            if err_val:
                out["error"] = str(err_val)
            return out

        async def _submit_async(session_id: str, text: str, wait_s: int) -> Dict[str, Any]:
            started = await outbox.post(
                adapter,
                profile,
                "/v1/runs",
                {"session_id": session_id, "input": text},
            )
            run_id = started.get("run_id")
            if not isinstance(run_id, str) or not run_id:
                return {"status": "failed", "session_id": session_id, "error": "Run did not start."}
            deadline = time.monotonic() + float(wait_s)
            while time.monotonic() < deadline:
                state = _read_run_state(run_id, session_id)
                if state["status"] not in outbox.ACTIVE and state["status"] != "unknown":
                    return state
                await asyncio.sleep(0.25)
            return _read_run_state(run_id, session_id)

        status_code, rpc_reply = await mcp_bridge.handle_rpc(
            home,
            peer,
            body,
            version=VERSION,
            hop_count=hop_count,
            submit_turn=_submit_async,
            read_turn=_read_run_state,
        )
        if rpc_reply is None:
            return web.Response(status=status_code)
        return web.json_response(rpc_reply, status=status_code)

    async def list_host_peers(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        home = home_of(store_path())
        rows = await asyncio.to_thread(peers.list_peers, home)
        return web.json_response({"object": "gots.hermes_peers", "peers": rows})

    async def upsert_host_peer(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        payload = await json_body(request)
        if payload is None:
            return _error(web, "Expected a JSON object.", 400)
        home = home_of(store_path())
        try:
            saved = await asyncio.to_thread(peers.upsert_peer, home, payload)
        except peers.PeerError as err:
            return _error(web, str(err), err.status)
        return web.json_response({"object": "gots.hermes_peer", "peer": saved})

    async def delete_host_peer(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        peer_name = request.match_info.get("peer_name", "")
        home = home_of(store_path())
        try:
            removed = await asyncio.to_thread(peers.remove_peer, home, peer_name)
        except peers.PeerError as err:
            return _error(web, str(err), err.status)
        if not removed:
            return _error(web, f"No Hermes peer named {peer_name!r}.", 404)
        return web.json_response({"object": "gots.hermes_peer.deleted", "name": peer_name})

    async def create_host_profile(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        payload = await json_body(request)
        if payload is None:
            return _error(web, "Expected a JSON object.", 400)
        try:
            created = await asyncio.to_thread(
                profiles.create_profile,
                payload.get("name"),
                description=payload.get("description"),
                adapter=adapter,
            )
        except profiles.ProfileError as err:
            return _error(web, str(err), err.status, err.code)
        return web.json_response(created, status=201)

    async def rename_host_profile(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        payload = await json_body(request)
        if payload is None:
            return _error(web, "Expected a JSON object.", 400)
        scoped_profile = request.match_info.get("profile")
        target = payload.get("name")
        if not target:
            target = scoped_profile or link.profile_name(home_of(store_path()))
        if scoped_profile and str(target).strip().lower() != scoped_profile.lower():
            return _error(web, "This route can only rename its own profile.", 403, "forbidden")
        try:
            renamed = await asyncio.to_thread(
                profiles.rename_profile,
                target,
                payload.get("new_name"),
                adapter=adapter,
            )
        except profiles.ProfileError as err:
            return _error(web, str(err), err.status, err.code)
        return web.json_response(renamed)

    async def delete_host_profile(request: "web.Request") -> "web.Response":
        denied = unauthorized(request)
        if denied is not None:
            return denied
        target = request.match_info.get("name", "")
        scoped_profile = request.match_info.get("profile")
        if scoped_profile and target.strip().lower() != scoped_profile.lower():
            return _error(web, "This route can only delete its own profile.", 403, "forbidden")
        try:
            deleted = await asyncio.to_thread(
                profiles.delete_profile,
                target,
                adapter=adapter,
            )
        except profiles.ProfileError as err:
            return _error(web, str(err), err.status, err.code)
        return web.json_response(deleted)

    async def list_host_profiles(request: "web.Request") -> "web.Response":
        """Every profile this host serves, listed to the app that links it.

        Only the default profile owns the host's address and the list of profiles it serves. A
        named profile's own key must not learn its siblings, so a request scoped to one is refused.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        home = home_of(store_path())
        if request.match_info.get("profile") or link.profile_name(home) != "default":
            return _error(
                web,
                "Only the default profile lists this host's profiles.",
                403,
                "not_default_profile",
            )
        rows = await asyncio.to_thread(profiles.list_profiles, home, adapter=adapter)
        return web.json_response({"object": "gots.profiles", "profiles": rows})

    app.router.add_post(f"{PREFIX}/profiles", create_host_profile)
    app.router.add_get(f"{PREFIX}/profiles", list_host_profiles)
    app.router.add_post(f"{PREFIX}/profiles/rename", rename_host_profile)
    app.router.add_delete(f"{PREFIX}/profiles/{{name}}", delete_host_profile)

    # The mesh writes this process is working, held so the loop never drops a task it was handed. One
    # at a time: two devices pressing at once would otherwise run two load-mutate-save cycles on one
    # config.yaml and lose one of them.
    mesh_tasks: Set["asyncio.Task[None]"] = set()
    mesh_lock = asyncio.Lock()

    async def work_mesh(home: Path, connect: bool, rows: List[Dict[str, str]]) -> None:
        try:
            async with mesh_lock:
                failed = await asyncio.to_thread(peers.apply_mesh, home, connect, rows)
        except Exception:  # noqa: BLE001 - a background task's error has no caller to reach
            logger.warning("gots: Connect all failed", exc_info=True)
            return
        for name, error in failed.items():
            logger.warning(
                "gots: Connect all couldn't %s peer %s: %s", "add" if connect else "remove", name, error
            )

    async def apply_host_mesh(request: "web.Request") -> "web.Response":
        """Connect all, for this host: every other host added as a peer, or every one removed.

        Answers 202 before any peer is written: the writes run on this host whether the app that asked
        stays open or not (ADR 0248). Each write is the one `POST peers` and `DELETE peers/{name}`
        make, so pressing it twice writes nothing new.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            connect, rows = peers.parse_mesh(await json_body(request))
        except peers.PeerError as err:
            return _error(web, str(err), err.status)
        home = home_of(store_path())
        task = asyncio.get_running_loop().create_task(work_mesh(home, connect, rows))
        mesh_tasks.add(task)
        task.add_done_callback(mesh_tasks.discard)
        return web.json_response(
            {"object": "gots.hermes_peers.mesh", "connect": connect, "peers": len(rows)},
            status=202,
        )

    app.router.add_post(f"{PREFIX}/peers/mesh", apply_host_mesh)
    app.router.add_get(f"{PREFIX}/agents", list_agent_roster)
    app.router.add_get(f"{PREFIX}/peers", list_host_peers)
    app.router.add_post(f"{PREFIX}/peers", upsert_host_peer)
    app.router.add_delete(f"{PREFIX}/peers/{{peer_name}}", delete_host_peer)
    app.router.add_get(f"{PREFIX}/external-agents", list_external_agents)
    app.router.add_post(f"{PREFIX}/external-agents", upsert_external_agent)
    app.router.add_delete(f"{PREFIX}/external-agents/{{agent_id}}", delete_external_agent)
    app.router.add_get(f"{PREFIX}/peers/mcp/tokens", list_mcp_bridge_peers)
    app.router.add_post(f"{PREFIX}/peers/mcp/tokens", mint_mcp_bridge_peer)
    app.router.add_delete(f"{PREFIX}/peers/mcp/tokens/{{peer_id}}", revoke_mcp_bridge_peer)
    app.router.add_post(f"{PREFIX}/peers/mcp", post_mcp_bridge)
    app.router.add_get(f"{PREFIX}/mcp-bridge/peers", list_mcp_bridge_peers)
    app.router.add_post(f"{PREFIX}/mcp-bridge/peers", mint_mcp_bridge_peer)
    app.router.add_delete(f"{PREFIX}/mcp-bridge/peers/{{peer_id}}", revoke_mcp_bridge_peer)
    app.router.add_post(f"{PREFIX}/mcp-bridge", post_mcp_bridge)
    mirror_for_profiles(app, web)
    logger.info("gots: serving %s on the API server", PREFIX)


def register(ctx) -> None:
    """Hermes's entry point: this profile's registrations, made by the process's one copy of Gots."""
    import sys

    here = sys.modules[__name__]
    owner = process.primary(here, VERSION)
    if owner is not here:
        logger.info("gots: %s registers through %s, the copy this process runs", __name__, owner.__name__)
        owner._register(ctx)
        return
    _register(ctx)


def _register(ctx) -> None:
    # Off unless the host set GOTS_SENTRY_DSN; see reporting.py.
    reporting.start(VERSION)
    register_hook = getattr(ctx, "register_hook", None)
    if register_hook is not None:
        register_hook("post_api_request", context.record)
        register_hook("post_api_request", model_changes.record)
        register_hook("post_api_request", community.record)
        register_hook("post_api_request", speed_test.record)
        # A run with a todo list is asked to bring it up to date, and to say what has landed, at a
        # fixed interval; see progress.py. Registered before the policy hooks below because the first
        # block wins, and a reminder swallowed by plan mode's own block would never reach the model.
        register_hook("pre_tool_call", progress.before_tool)
        register_hook("post_tool_call", progress.after_tool)
        register_hook("pre_llm_call", progress.turn_started)
        register_hook("pre_tool_call", sessions.before_tool)
        register_hook("pre_tool_call", research.before_tool)
        # A canvas's session changes the canvas and nothing that leaves the host; see canvases.py.
        register_hook("pre_tool_call", canvases.before_tool)
        # A routine created in this chat names where it delivers, unless the model said so itself;
        # see platform_gots.py.
        register_hook("pre_tool_call", platform_gots.fill_deliver)
        register_hook("pre_llm_call", sessions.before_llm)
        register_hook("post_llm_call", sessions.after_llm)
        register_hook("on_session_end", sessions.after_run)
        # A build's run is over, so it publishes its draft as one version — or ends failed, keeping
        # the draft for the next request (builds.py, ADR 0170). Before the queue's own wake, so the
        # build is settled by the time the next item is looked for.
        register_hook("on_session_end", builds.ended)
        # What a turn that gave up ended with, kept for every device that opens the chat: the
        # transcript's notice says nothing of the reason (failures.py, ADR 0157).
        register_hook("on_session_end", failures.after_run)
        # After the hooks above, so a turn's plan is pending by the time its end is announced.
        register_hook("pre_llm_call", alerts.turn_started)
        # The reply a run gives, kept until its news is told or held (alerts.py).
        register_hook("post_llm_call", alerts.after_llm)
        # A build's final reply, kept as the summary of the version it publishes (builds.py).
        register_hook("post_llm_call", builds.reply)
        register_hook("on_session_end", alerts.turn_finished)
        register_hook("pre_llm_call", events.on_turn_start)
        register_hook("post_api_request", events.on_model_call)
        register_hook("pre_tool_call", events.on_tool)
        register_hook("post_tool_call", events.on_tool)
        register_hook("pre_approval_request", events.on_approval_request)
        register_hook("post_approval_response", events.on_approval)
        register_hook("post_approval_response", approvals.settled)
        # A prompt opening wakes the held answers at once; a Hermes without the hook is read on a
        # short timer instead (clarify_answers.py).
        try:
            register_hook("on_session_prompt", clarify_answers.on_prompt)
        except Exception:
            logger.debug("gots: this Hermes has no on_session_prompt hook", exc_info=True)
        # A prompt of a turn the Bot Chat's owner runs is published onto the run the app follows, so
        # a Main shows what it waits on; see bot_chat.py. Its own hook only makes that a tick faster.
        # A turn's start is swept too, so the turn has its answering viewer before it can ask.
        register_hook("pre_llm_call", bot_chat.on_turn)
        try:
            register_hook("on_session_prompt", bot_chat.on_prompt)
            register_hook("on_session_prompt_settled", bot_chat.on_prompt)
        except Exception:
            logger.debug("gots: this Hermes has no session-prompt hooks", exc_info=True)
        # How long a prompt has left and whether it ran out unanswered, for the lists; see waits.py.
        try:
            register_hook("on_session_prompt", waits.opened)
            register_hook("on_session_prompt_settled", waits.closed)
            register_hook("on_human_input_resolved", waits.resolved)
        except Exception:
            logger.debug("gots: this Hermes doesn't say how a prompt ended", exc_info=True)
        register_hook("on_session_end", events.on_turn_end)
        # The run is over, so a queued message can go now rather than at the next tick.
        register_hook("on_session_end", lambda **_kwargs: outbox.wake())
        # A subagent's own session id and core's, so a card's Stop can name the live child it stops;
        # see delegation.py. Its end is also the moment there is a wake to post, so the watcher looks
        # again rather than waiting out its tick.
        register_hook("subagent_start", delegation.started)
        # Hermes v1.0.8 reports subagent start/stop through a typed observer; a host without it
        # keeps reading core's live-subagent registry (delegation.py).
        delegation.register_observer(ctx)
        register_hook("on_session_end", lambda **_kwargs: delegation.wake())
        # A room member's turn, tool or approval, so a device with the room on screen hears it: the
        # Host runs the rounds with no client attached (rooms.py, ADR 0117).
        register_hook("on_room_member_activity", rooms.on_member_activity)
        # Automatic memory/skill reviews may rewrite installed skills; the four bundled craft
        # skills are plugin content, so the review keeps to memory where this host knows the hook
        # (canvas_guide.py, ADR 0300). Feature-detected so an older host logs no unknown hook.
        canvas_guide.register_review_hook(register_hook)
    # The bot's browser: Hermes's browser calls drive the one the phone draws, and a human holding
    # it keeps the bot's browser tools out of the page until they hand it back (browser_gots.py).
    # The provider's default is named lazily — `before_tool` on a bot's first browser call, or the
    # open route — never here: register() runs inside the gateway's own config load, where a
    # config READ is harmless but a config WRITE waits on the env bridge the load is still
    # building, and the load deadlocks until its deadline sweeps the plugin (seen on a container
    # host, 2026-12-13).
    browser_gots.register(ctx)
    register_hook("pre_tool_call", browser_gots.before_tool)
    # A browser tool the bot's WebBridge mode switched off is refused on every surface.
    register_hook("pre_tool_call", webbridge_tools.before_tool)
    # The same for browse, and browse's own MCP tools while the user holds a tab.
    register_hook("pre_tool_call", browse_tools.before_tool)
    # A phone tool on a bot with no phone paired; see phone_tools.py.
    register_hook("pre_tool_call", phone_tools.before_tool)
    register_cli = getattr(ctx, "register_cli_command", None)
    if register_cli is not None:
        register_cli(
            name="gots",
            help="Link this profile to the Gots app",
            setup_fn=link.setup_cli,
            description="hermes gots link <code> --site <url>, unlink or status",
        )
    ship.register(ctx)
    library.register(ctx)
    webbridge_tools.register(ctx)
    browse_tools.register(ctx)
    phone_tools.register(ctx)
    agents.register(ctx)
    automation_calls.register(ctx)
    continuous_talk.register(ctx)
    research.register(ctx)
    canvases.register(ctx)
    hermes_media.register(ctx)
    meetings.register(ctx)
    shelf.register(ctx)
    takes.register(ctx)
    take_reading.register(ctx)
    dictation_cleanup.register(ctx)
    canvas_guide.register(ctx)
    # Gots is a delivery platform, so a routine's run is a row of this bot's chats
    # (platform_gots.py).
    platform_gots.register(ctx)
    platform_gots.register_section(ctx)
    # A reply is read in the app's markdown, and the host's plain-text default is wrong here
    # (replies.py, ADR 0122).
    replies.register_section(ctx)
    # A locked password manager is unlocked from the app, never through the chat (vault.py).
    vault.register_section(ctx)
    # Tell new sessions how to execute bot-mediated @agent handoffs (agents.py).
    agents.register_section(ctx)
    register_handler = getattr(ctx, "register_platform_handler", None)
    if register_handler is None:
        logger.warning("gots: this Hermes version can't add API server routes; update Hermes")
        return
    register_handler("api_server", _wire_api_server)
