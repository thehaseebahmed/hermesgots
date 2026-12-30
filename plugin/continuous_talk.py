"""A profile-scoped call (Calls) and its independently owned work.

No call can approve protected actions or grant a Code session Auto mode. A call has its own normal
chat; its short foreground turns create ordinary chats/Code sessions/research missions. The host
outbox owns the background turns, so hanging up or losing the client cannot stop them.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import re
import threading
import time
import uuid
from urllib.parse import urlsplit
from pathlib import Path
from typing import Any, Optional

from . import chats, dictation, link, new_chats, outbox, prompt_builder, research, sessions, tools_common
from .store import current_path, get_setting, home_of, put_setting
from .profile_scope import profile_scope
from .host_env import split_profile_url

logger = logging.getLogger(__name__)
FEATURE = "continuous_talk"
TOOL = "talk_manage"
CALL_PREFIX = "continuous-talk:"
MAX_WORK = 24
MAX_AGE = 2 * 60 * 60
LIVE_MODES = ("gpt-live", "grok-live", "gemini-live", "elevenlabs-live")
# Only record reservations are locked; a worktree fetch or provider call never holds this lock.
_PENDING: dict[tuple[Path, str], set[str]] = {}
_LOCK = threading.RLock()
_adapter: Any = None
_registered = False
INSTRUCTIONS = """You are in a live conversation with the user. Keep spoken replies brief, natural and factual.
For work that will take more than a short conversational answer, if the user requests it, use talk_manage to
start a separate chat, Code session, or research mission. Do not execute long work in this voice turn.
Use projects to identify the project; ask if ambiguous. Use status to read actual background state before
reporting progress; use follow_up to queue further instructions, or steer only when the user explicitly wants
to redirect the named running chat or Code session. Never invent
a started task or a status. Research starts at its ordinary brief; the user reviews its scope in Research.
Never answer approvals, merge, deploy, install software, share data, or grant broader permission on the
user's behalf merely because they are speaking. A request to install software means plan or code work unless
the user explicitly authorizes a particular installation under normal permissions. Ask the user to open
the relevant session if it needs an approval. Finishing the call never cancels background work."""
SCHEMA = tools_common.tool_schema(
    TOOL,
    "Start or check background work in the user's live call. Only for explicit user requests; "
    "answers permission and status from the host, never waits for the task to finish.",
    {
        "action": {"type": "string", "enum": ["projects", "start_chat", "start_code", "start_research", "status", "follow_up", "steer"]},
        "title": {"type": "string", "description": "Short session title for a new task."},
        "message": {"type": "string", "description": "User-authorized request, with necessary context."},
        "project_id": {"type": "string", "description": "Exact id from projects; required for start_code."},
        "research_type": {"type": "string", "enum": ["learn", "compare", "verify", "review", "visit"]},
        "work_id": {"type": "string", "description": "Exact id returned by a previous start/status."},
    },
    ["action"],
)


class TalkError(ValueError):
    pass


def _key(session_id: str) -> str:
    return CALL_PREFIX + session_id


def _read(path: Path, session_id: Any, *, active: bool = False) -> dict:
    if not isinstance(session_id, str) or not session_id.startswith("gots-") or len(session_id) > 100:
        raise TalkError("Unknown call.")
    rec = get_setting(path, _key(session_id))
    if not isinstance(rec, dict):
        raise TalkError("Unknown call.")
    if active and (rec.get("ended") or time.time() - rec.get("started", 0) > MAX_AGE):
        raise TalkError("This call ended. Start a new call.")
    return rec


def _scope(path: Path, *ids: Any) -> Optional[str]:
    """The original session (or its own compression tip), and never a different chat's id."""
    for original in ids:
        at = original
        for _ in range(12):
            if not isinstance(at, str) or not at:
                break
            try:
                _read(path, at, active=True)
                return at
            except TalkError:
                at = sessions._parent_of(home_of(path), at)
    return None


def app_bot_id(path: Path, asked: Any, request_profile: Any = None) -> str:
    """The app's chat-list id, not an address to dial or a credential.

    The authenticated API route already fixes the profile and its store, just as a new Canvas
    does. The app supplies its own stable profile id so a call and delegated chats appear under
    that bot. Unlike the external Charm, it need not provision a separate token or link record.
    A named profile's explicitly multiplexed address must name that profile (or its former name).
    """
    if (not isinstance(asked, str) or not asked or len(asked) > 512
            or any(c.isspace() or ord(c) < 32 or ord(c) == 127 for c in asked)):
        raise TalkError("Open a call from the bot’s Main chat.")
    if not asked.startswith("host:"):
        # Legacy app profile ids are opaque UUIDs or short alphanumeric identifiers.
        if not re.fullmatch(r"[A-Za-z0-9._-]{1,200}", asked):
            raise TalkError("Not a bot id.")
        return asked
    address = asked[len("host:"):]
    try:
        valid = link.base_address(address, exact=True)
    except ValueError:
        valid = None
    if not valid:
        raise TalkError("Not a bot id.")
    # Match the app's hostBotId for case, default ports, trailing slashes and the API suffix.
    # This address is metadata only; do not lower-case the path or the profile name.
    parts = urlsplit(valid)
    host = parts.hostname or ""
    try:
        if ":" in host:
            from ipaddress import IPv6Address

            host = f"[{IPv6Address(host).compressed}]"
        else:
            host = host.encode("idna").decode("ascii").lower()
    except (UnicodeError, ValueError):
        raise TalkError("Not a bot id.") from None
    port = parts.port
    if port is not None and port != (443 if parts.scheme == "https" else 80):
        host = f"{host}:{port}"
    pathname = parts.path.rstrip("/")
    if pathname.lower().endswith("/v1"):
        pathname = pathname[:-3].rstrip("/")
    # The browser has already resolved dot segments before it writes a bot id. Refuse ambiguous
    # raw paths rather than letting a noncanonical profile suffix slip past the guard.
    if any(segment.lower().replace("%2e", ".") in (".", "..") for segment in pathname.split("/")):
        raise TalkError("Not a bot id.")
    valid = f"{parts.scheme}://{host}{pathname}"
    _, named = split_profile_url(valid)
    home = home_of(path)
    profile = link.profile_name(home)
    if named is not None and named != profile and named not in link.previous_names(home):
        raise TalkError("This is not the selected bot’s profile.")
    if request_profile and profile != "default" and named is None:
        raise TalkError("This is not the selected bot’s profile.")
    return f"host:{valid}"


def open_call(path: Path, bot_id: str, call_id: str, mode: str = "chained") -> dict:
    try:
        call_id = str(uuid.UUID(call_id))
    except (ValueError, TypeError, AttributeError):
        raise TalkError("A valid call id is required.") from None
    with _LOCK:
        session = f"gots-{call_id}"
        existing = get_setting(path, _key(session))
        if existing:
            return _read(path, session, active=True)
        chat, session = new_chats.open_thread(path, bot_id, title="Call", chat_id=call_id)
        rec = {"chat_id": chat, "session_id": session, "bot_id": bot_id, "started": time.time(), "work": [], "mode": mode}
        put_setting(path, _key(session), rec)
        return rec


def end_call(path: Path, session: str) -> dict:
    with _LOCK:
        rec = _read(path, session)
        rec["ended"] = True
        put_setting(path, _key(session), rec)
    return rec


def _text(value: Any, name: str, limit: int) -> str:
    if not isinstance(value, str) or not value.strip() or len(value) > limit:
        raise TalkError(f"{name} must be a nonempty string of at most {limit} characters.")
    return value.strip()


def _job_status(path: Path, row: dict, runs: Optional[list] = None, asked: Optional[dict] = None) -> dict:
    result = dict(row)
    if row["kind"] == "research":
        mission = research.mission(path, row["id"])
        result["status"] = ("working" if mission.get("busy") else "needs_you" if mission.get("stage") in ("brief", "scope") else mission.get("stage", "unknown")) if mission else "unknown"
        result["detail"] = str(mission.get("title", "")) if mission else ""
        return result
    session = row["session_id"]
    queue = outbox.read(path, session)
    waiting = queue.get("items") or []
    if runs is None:
        tip = sessions.live_session(home_of(path), session)
        runs = outbox.session_runs(_adapter, {session, tip}) if _adapter is not None else []
    latest = max(runs, key=lambda x: float(x.get("created_at") or 0), default=None)
    if waiting and any(item.get("error") for item in waiting):
        result["status"] = "failed"
        result["detail"] = next(str(item["error"]) for item in waiting if item.get("error"))
    elif latest:
        result["status"] = str(latest.get("status", "unknown"))
        # Only the actual most recent host turn; bounded for spoken status.
        if isinstance(latest.get("output"), str):
            result["detail"] = latest["output"][:2000]
        if (result["status"] == "waiting_for_approval" or (asked or {}).get(session)
                or latest.get("pending_controls") or latest.get("approval") or latest.get("clarify")):
            result["status"] = "needs_you"
        elif result["status"] == "completed" and waiting:
            result["status"] = "queued"
    elif waiting:
        result["status"] = "queued"
    else:
        # The host may have forgotten a finished run; never invent completion.
        result["status"] = "unknown"
        from .talk import last_reply
        try:
            last = last_reply(home_of(path), session, 1)
        except Exception:
            last = None
        result["detail"] = (last[:2000] if isinstance(last, str) and last else
                            "Open the session for its latest transcript.")
    if row["kind"] == "code" and (sessions.record_of(path, session) or {}).get("plan_pending"):
        result["status"] = "needs_you"
    if chats.by_session(path, session) is None:
        result["status"] = "closed"
    return result


def work(path: Path, session: str) -> list:
    rec = _read(path, session)
    return _statuses(path, rec.get("work", []))


def _statuses(path: Path, rows: list) -> list:
    rows = [row for row in rows if isinstance(row, dict)]
    roots = {}
    for row in rows:
        if row.get("session_id"):
            root = row["session_id"]
            roots[root] = root
            roots[sessions.live_session(home_of(path), root)] = root
    by_root = {root: [] for root in roots.values()}
    run_ids = {}
    for run in outbox.session_runs(_adapter, set(roots)) if _adapter is not None and roots else []:
        root = roots[run["session_id"]]
        by_root[root].append(run)
        if run.get("status") in ("running", "waiting_for_approval") and run.get("run_id"):
            run_ids[root] = run["run_id"]
    with profile_scope(home_of(path)):
        asked = sessions.prompts(_adapter, run_ids) if run_ids else {}
    return [_job_status(path, row, by_root.get(row.get("session_id"), []), asked) for row in rows]


def _new_job(path: Path, rec: dict, args: dict) -> dict:
    if len(rec["work"]) >= MAX_WORK:
        raise TalkError("This conversation has reached its background work limit.")
    action = args["action"]
    message = _text(args.get("message"), "Request", 12000)
    title = new_chats.one_line(args.get("title"), 100) or new_chats.one_line(message, 100)
    home = home_of(path)
    profile = link.profile_name(home)
    if action == "start_research":
        reason = research.available()
        if reason:
            raise TalkError(reason)
        mission = research.create(path, profile, message, args.get("research_type", "learn"))
        research.spawn(path, mission["id"], profile)
        return {"id": mission["id"], "kind": "research", "title": title}
    project = None
    record = None
    chat_id = str(uuid.uuid4())
    session = f"gots-{chat_id}"
    if action == "start_code":
        project = _text(args.get("project_id"), "Project", 128)
        selected = sessions.projects(home).get(project)
        if selected is None or getattr(selected, "archived", False):
            raise TalkError("Choose an existing active project.")
        # Same worktree and permission mode as a normal Code start. No automatic approvals.
        record = sessions.ensure(path, home, session, project, message, "accept_edits")
        with profile_scope(home):
            sessions.apply_cwd(session, record["path"])
    # The shared thread writer publishes the project and mode atomically; sessions.after_run stamps
    # the Hermes row when it actually exists, just like Code started from the app.
    new_chats.open_thread(path, rec["bot_id"], title=title, opener=message,
                          opener_at=int(time.time()*1000), chat_id=chat_id,
                          project_id=project, mode="accept_edits" if project else None)
    instructions = prompt_builder.run_instructions(record) + "\nKeep the existing approval policy; do not merge or deploy without explicit permission."
    body = outbox.turn_body(session, message, None, instructions)
    item = new_chats.queue_first_turn(path, profile, chat_id, session, message, [], body)
    outbox.watch(session, profile, path, link.authorization(home))
    return {"id": chat_id, "kind": "code" if project else "chat", "title": title,
            "session_id": session, "queue_id": item["id"]}


def dispatch(path: Path, session: str, args: dict) -> dict:
    action = args.get("action")
    with _LOCK:
        rec = _read(path, session, active=True)
    if action == "projects":
        return {"projects": [{"id": key, "name": obj.name} for key, obj in sessions.projects(home_of(path)).items()
                             if not getattr(obj, "archived", False)]}
    if action == "status":
        target = args.get("work_id")
        return {"work": _statuses(path, [r for r in rec["work"] if not target or r["id"] == target])}
    if action in ("start_chat", "start_code", "start_research"):
        fingerprint = json.dumps([action, args.get("title"), args.get("message"), args.get("project_id"), args.get("research_type")], ensure_ascii=False)
        key = hashlib.sha256(fingerprint.encode()).hexdigest()
        slot = (path, session)
        with _LOCK:
            rec = _read(path, session, active=True)
            existing = next((r for r in rec["work"] if r.get("request_key") == key), None)
            if existing is None:
                pending = _PENDING.setdefault(slot, set())
                if key in pending:
                    return {"work": [], "pending": True, "message": "That request is already being started."}
                if len(rec["work"]) + len(pending) >= MAX_WORK:
                    raise TalkError("This conversation has reached its background work limit.")
                pending.add(key)
        if existing is not None:
            return {"work": _statuses(path, [existing])}
        try:
            with profile_scope(home_of(path)):
                row = _new_job(path, rec, args)
            row["request_key"] = key
            with _LOCK:
                # Record an admitted job even if the caller ended the call while it was starting.
                latest = _read(path, session)
                latest["work"].append(row)
                put_setting(path, _key(session), latest)
            return {"work": _statuses(path, [row])}
        finally:
            with _LOCK:
                pending = _PENDING.get(slot)
                if pending is not None:
                    pending.discard(key)
                    if not pending:
                        _PENDING.pop(slot, None)
    if action in ("follow_up", "steer"):
        row = next((r for r in rec["work"] if r["id"] == args.get("work_id")), None)
        if not row or row.get("kind") == "research":
            raise TalkError("Choose a chat or Code session started in this call.")
        target = row["session_id"]
        if chats.by_session(path, target) is None:
            raise TalkError("This session is closed.")
        text = _text(args.get("message"), "Request", 12000)
        profile = link.profile_name(home_of(path))
        item = outbox.add(path, target, profile, text, [],
                          outbox.turn_body(target, text, chats.pin(path, target)))
        steered = False
        reason = None
        if action == "steer":
            reason = "The message was queued; immediate steering is unavailable."
            if _adapter is not None:
                try:
                    asyncio.get_running_loop()
                except RuntimeError:
                    with profile_scope(home_of(path)):
                        result, failure = asyncio.run(outbox.steer(_adapter, profile, path, target, item["id"],
                                                                   link.authorization(home_of(path))))
                    steered = result is not None
                    reason = failure[0] if failure else None
        outbox.watch(target, profile, path, link.authorization(home_of(path)))
        return {"steered": steered, "queued": not steered, "work_id": row["id"], "queue_id": item["id"],
                **({"reason": reason} if reason else {})}
    raise TalkError("Unknown work action.")


def handle(args: dict, task_id=None, session_id=None, **_kwargs) -> str:
    path = current_path()
    session = _scope(path, session_id, task_id)
    if not session:
        return json.dumps({"error": "This tool is only available during an active call."})
    try:
        return json.dumps(dispatch(path, session, args), ensure_ascii=False)
    except (ValueError, sessions.WorkspaceError, research.ResearchError) as error:
        return json.dumps({"error": str(error)})
    except Exception:
        logger.exception("gots: call work failed")
        return json.dumps({"error": "Couldn't perform that background action. Check the project or session."})


def register(ctx: Any) -> bool:
    global _registered
    _registered = tools_common.register_tools(ctx, {TOOL: SCHEMA}, lambda _name: handle, "🎙️")
    return _registered


def registered() -> bool:
    return _registered


def _is_call(session: Any) -> bool:
    try:
        return bool(_scope(current_path(), session))
    except (ImportError, OSError, ValueError):
        return False


def wire(adapter: Any) -> bool:
    global _adapter
    _adapter = adapter
    return tools_common.wire_tool(adapter, TOOL, SCHEMA, "talk_manage",
                                  when=_is_call)


def capability(path: Optional[Path] = None) -> dict:
    if path is not None:
        with profile_scope(home_of(path)):
            return capability()
    # Provider discovery is profile scoped and secret-free. Chained mode is available on older
    # supported Hermes installations; prefer the configured GPT-Live when the upstream helper exists.
    try:
        from speech.voice.live_engines import resolve_voice_live_status
        live = resolve_voice_live_status()
        mode = live.get("mode") if live.get("available") else "chained"
    except Exception:
        mode = "chained"
    try:
        info = dictation.info()
    except Exception:
        info = {"ready": False, "reason": "Could not read the host speech configuration."}
    # The read-aloud route uses Hermes's own speech provider. Its absence is explicit.
    try:
        from tools.tts_tool import text_to_speech_tool
        voice = callable(text_to_speech_tool)
    except ImportError:
        voice = False
    realtime = mode in LIVE_MODES
    return {"ready": bool(_registered and (realtime or (info.get("ready") and voice))),
            "mode": mode if realtime else "chained",
            "streaming": bool(info.get("live")), "provider": (info.get("provider") or {}).get("name"),
            "reason": (info.get("reason") or "This host has no configured voice.") if not realtime and (not voice or not info.get("ready")) else None,
            "configured_mode": mode}


def live_session(path: Path, session: str, sdp: str) -> dict:
    with profile_scope(home_of(path)):
        ready = capability()
        with _LOCK:
            rec = _read(path, session, active=True)
            mode = rec.get("mode")
            if mode not in LIVE_MODES or ready["mode"] != mode:
                raise TalkError("The configured live voice changed. Start another call.")
            if rec.get("live_opening") or rec.get("live_opened"):
                raise TalkError("This call already has a live voice.")
            if mode == "gpt-live" and (not isinstance(sdp, str) or not sdp.strip() or len(sdp) > 200000):
                raise TalkError("A valid WebRTC offer is required.")
            rec["live_opening"] = True
            put_setting(path, _key(session), rec)
        response = {}
        accepted = False
        try:
            from speech.voice.live_engines import LiveSessionRequest, create_live_session, release_live_session
            response = create_live_session(LiveSessionRequest(engine=mode, sdp=sdp or "", no_search=True))
            if mode == "gpt-live":
                answer = (response.get("transport") or {}).get("sdp")
                if not isinstance(answer, str) or not answer:
                    raise TalkError("The live voice provider did not return an audio connection.")
                result = {"sdp": answer, "greeting": response.get("greeting", ""), "protocol": response.get("protocol", "live"),
                          "fallback": bool(response.get("auth_fallback")), "engine": mode}
            else:
                # Fail closed when the provider could not mint a temporary client credential.
                if response.get("auth_fallback") or not response.get("token"):
                    raise TalkError("The live voice provider could not issue a temporary credential.")
                allowed = ("token", "expires_at", "url", "ws_url", "model", "voice", "session_update", "greeting")
                result = {"engine": mode, **{k: response[k] for k in allowed if k in response}}
            with _LOCK:
                rec = _read(path, session, active=True)
                rec["live_opened"] = True
                if response.get("release_id"):
                    rec["release_id"] = response["release_id"]
                put_setting(path, _key(session), rec)
                accepted = True
            return result
        finally:
            with _LOCK:
                rec = _read(path, session)
                rec.pop("live_opening", None)
                put_setting(path, _key(session), rec)
            if not accepted and response.get("release_id"):
                try:
                    release_live_session(mode, response["release_id"])
                except Exception:
                    logger.warning("gots: couldn't release failed live voice", exc_info=True)


def release(path: Path, session: str) -> None:
    with _LOCK:
        rec = end_call(path, session)
        release_id = rec.pop("release_id", None)
        put_setting(path, _key(session), rec)
    if release_id:
        try:
            from speech.voice.live_engines import release_live_session
            with profile_scope(home_of(path)):
                release_live_session(rec.get("mode", "gpt-live"), release_id)
        except Exception:
            logger.warning("gots: couldn't release the call's voice session", exc_info=True)


def register_routes(app: Any, prefix: str, adapter: Any, unauthorized, store_path, request_profile, shared_error) -> None:
    """Use the same profile-scoped bearer protection as every other Gots API route."""
    from aiohttp import web

    def error(message: str, status: int = 400):
        return shared_error(web, message, status, "continuous_talk_ended" if message.startswith("This call ended") else None)

    async def status(request):
        return web.json_response(await asyncio.to_thread(capability, store_path()))

    async def start(request):
        try:
            body = await request.json()
            if not isinstance(body, dict):
                return error("A call request must be an object.")
            path = store_path()
            bot = await asyncio.to_thread(app_bot_id, path, request.query.get("bot"), request_profile())
            ready = await asyncio.to_thread(capability, path)
            if not ready["ready"]:
                return error(ready["reason"] or "Calls are unavailable.", 503)
            rec = await asyncio.to_thread(open_call, path, bot, body.get("call_id"), ready["mode"])
            return web.json_response({"chat_id": rec["chat_id"], "session_id": rec["session_id"], **ready})
        except (ValueError, TypeError) as exc:
            return error(str(exc))

    async def turn(request):
        path, profile = store_path(), request_profile()
        session = request.match_info["session"]
        try:
            await asyncio.to_thread(_read, path, session, active=True)
            body = await request.json()
            text = _text(body.get("text"), "Message", 12000)
            key = str(uuid.UUID(body.get("request_id")))
            started = await outbox.post(adapter, profile, "/v1/runs",
                outbox.turn_body(session, text, await asyncio.to_thread(chats.pin, path, session), INSTRUCTIONS),
                authorization=request.headers.get("Authorization"), idempotency_key=f"talk-{session}-{key}")
            if not isinstance(started.get("run_id"), str):
                return error("The host didn't start the turn.", 502)
            return web.json_response({"run_id": started["run_id"]}, status=202)
        except (ValueError, TypeError, AttributeError) as exc:
            return error(str(exc))
        except outbox.StartError as exc:
            return error(str(exc), 409 if exc.permanent else 502)

    async def items(request):
        try:
            rows = await asyncio.to_thread(work, store_path(), request.match_info["session"])
            for row in rows:
                row.pop("request_key", None)
                row.pop("queue_id", None)
            return web.json_response({"work": rows})
        except TalkError as exc:
            return error(str(exc), 404)

    async def rtc(request):
        try:
            body = await request.json()
            return web.json_response(await asyncio.to_thread(live_session, store_path(), request.match_info["session"], body.get("sdp")))
        except (ValueError, TypeError, AttributeError) as exc:
            return error(str(exc))
        except Exception:
            logger.warning("gots: live call could not connect")
            return error("The configured live voice could not connect.", 502)

    async def end(request):
        try:
            await asyncio.to_thread(release, store_path(), request.match_info["session"])
            return web.json_response({"ended": True})
        except TalkError as exc:
            return error(str(exc), 404)

    def guarded(handler):
        async def route(request):
            denied = unauthorized(request)
            return denied if denied is not None else await handler(request)
        return route

    app.router.add_get(f"{prefix}/continuous-talk/status", guarded(status))
    app.router.add_post(f"{prefix}/continuous-talk", guarded(start))
    app.router.add_post(f"{prefix}/continuous-talk/{{session}}/turn", guarded(turn))
    app.router.add_get(f"{prefix}/continuous-talk/{{session}}/work", guarded(items))
    app.router.add_post(f"{prefix}/continuous-talk/{{session}}/live", guarded(rtc))
    app.router.add_post(f"{prefix}/continuous-talk/{{session}}/end", guarded(end))
