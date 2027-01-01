"""Shared test helpers for plugin tests."""

from __future__ import annotations

import contextvars
import json
import re
import sqlite3
import sys
import tempfile
import unittest
from contextlib import contextmanager
from pathlib import Path
from types import ModuleType, SimpleNamespace
from typing import Any, Dict, Iterable, Iterator, List, Optional, Tuple
from unittest.mock import MagicMock, patch

import plugin
from plugin import dictation_cleanup
from plugin.store import connect
from plugin.tasks import READY_LABEL

PNG = b"\x89PNG\r\n\x1a\n" + b"\0" * 8


class FakePage:
    """A tab in the plugin's own headless Chromium, as the harness page answers it.

    The browser's own side, a Chromium drawing the harness, is what most plugin tests cannot run
    (``test_headless`` draws a real one where the machine has it). This stands in for ``headless.Page``:
    it keeps every call in order, answers the harness's two entry points with what the test hands it,
    and writes a PNG for every screenshot, so a caller's own reading of the drawing is what is tested.
    """

    def __init__(self, check=None, widget=None, *, raises: Optional[BaseException] = None) -> None:
        self.calls: List[Tuple[Any, ...]] = []
        self.kept: Dict[str, Any] = {}
        self._check = check
        self._widget = widget
        self._raises = raises

    def keep(self, name: str, value: Dict[str, Any]) -> Any:
        from plugin import headless

        self.calls.append(("keep", name))
        self.kept[name] = json.loads(json.dumps(value))
        return headless.Kept(name)

    def open(self, url: str) -> None:
        self.calls.append(("open", url))

    def emulate(self, width: int, height: int, mode: str, scale: float = 1) -> None:
        self.calls.append(("emulate", width, height, mode, scale))

    def call(self, function: str, *args: Any) -> Any:
        """Kept values are handed on as the page would see them: what was kept, with the call's own
        fields laid over it."""
        from plugin import headless

        args = tuple(
            {**self.kept[one.name], **one.extra} if isinstance(one, headless.Kept) else one
            for one in args
        )
        self.calls.append(("call", function, *args))
        if self._raises is not None:
            raise self._raises
        if function.endswith(".check"):
            return self._check(args[0]) if self._check else {"tests": [], "console": []}
        if function.endswith(".renderWidget"):
            return self._widget(*args) if self._widget else {"ready": True, "console": []}
        return None

    def evaluate(self, expression: str) -> Any:
        self.calls.append(("evaluate", expression))
        return None

    def screenshot(self, path: Path) -> None:
        self.calls.append(("screenshot", str(path)))
        Path(path).write_bytes(PNG)

    def requests(self, function: str) -> List[Tuple[Any, ...]]:
        """The arguments each call of ``function`` was handed, in order."""
        return [one[2:] for one in self.calls if one[0] == "call" and one[1] == function]


def plant_chromium(found: bool = True) -> patch:
    """A host with a Chromium to draw canvas pages with, or (``found=False``) one without.

    ``headless.available`` is what both the check and the widget probe read, so this is where a
    test says whether the host has a browser; nothing is launched either way.
    """
    from plugin import headless

    return patch.object(headless, "available", return_value=None if found else headless.NO_CHROMIUM)


def take_chromium_away() -> patch:
    """A host with no Chromium in reach: a check answers the reason."""
    return plant_chromium(found=False)


def plant_pages(*pages: "FakePage") -> patch:
    """``headless.page`` answering the given fake pages in turn (the last one again once spent),
    with a Chromium on the host."""
    from plugin import headless

    queue = list(pages)

    @contextmanager
    def page(timeout_s: float) -> Iterator[FakePage]:
        yield queue.pop(0) if len(queue) > 1 else queue[0]

    planted = patch.multiple(headless, page=page, available=lambda: None)
    planted.pages = list(pages)
    return planted


# Where core keeps its live-subagent registry, in the order the plugin reads them: Hermes main's
# home first, then the latest release's. A case plants one and halts the other, so a real install on
# the machine running the suite cannot answer for the home the case did not plant.
REGISTRY_HOMES = ("agent.subagents.registry", "tools.delegate_tool_registry")


def plant_subagent_registry(
    registry: ModuleType,
    *,
    at: str = REGISTRY_HOMES[0],
    also: Optional[Dict[str, Any]] = None,
) -> patch:
    """Core's live-subagent registry planted at one home, with the other home out of reach.

    ``at`` names the home the module stands at — ``agent.subagents.registry`` on Hermes main,
    ``tools.delegate_tool_registry`` on the latest release — and every package on the way to it is
    built with it (``agent`` and ``agent.subagents`` for the moved home), so the dotted import the
    plugin makes lands on this module rather than on whatever the machine has installed. The home
    not planted is held as ``None`` in ``sys.modules``, which halts an import of it: a developer's
    real Hermes install must not shadow the fixture. ``also`` plants any further modules the case
    needs under their dotted names, built into the same tree (the release's
    ``tools.async_delegation``, say). The returned patch restores every name it touched when it
    stops, whether the case overwrote one or planted a new one.
    """
    planted: Dict[str, Any] = dict(also or {})
    planted[at] = registry
    for name in list(planted):
        parts = name.split(".")
        for depth in range(1, len(parts)):
            package = ".".join(parts[:depth])
            if package not in planted:
                built = ModuleType(package)
                built.__path__ = []
                planted[package] = built
                if depth > 1:
                    setattr(planted[".".join(parts[:depth - 1])], parts[depth - 1], built)
        if len(parts) > 1:
            setattr(planted[".".join(parts[:-1])], parts[-1], planted[name])
    for other in REGISTRY_HOMES:
        if other != at:
            planted[other] = None
    return patch.dict(sys.modules, planted)


def plant_runner(answer=None) -> patch:
    """A host with a Chromium, its drawings answered the way the harness page answers a check.

    ``answer`` builds the page's report from the request the runner handed it (the tests it carries,
    the one whose script throws answered failing), and each screenshot is a file the fake writes
    where the runner asked for it. ``planted.pages`` is every page a check drew, in order.
    """
    from plugin import headless

    pages: List[FakePage] = []

    @contextmanager
    def page(timeout_s: float) -> Iterator[FakePage]:
        drawn = FakePage(answer)
        drawn.timeout_s = timeout_s
        pages.append(drawn)
        yield drawn

    planted = patch.multiple(headless, page=page, available=lambda: None)
    planted.pages = pages
    return planted

# Stands in for the host's own profile scope: `HERMES_HOME_OVERRIDE` and the secret scope are context
# variables a request sets and `copy_context()` carries. Read by a fake decode the way Hermes reads
# its own, so a test can prove the work ran as the bot it was done for.
BOT = contextvars.ContextVar("gots-test-bot", default="the launch profile")


@contextmanager
def bot_scope(value: str = "bot-a") -> Iterator[None]:
    """Enter one bot's scope, the way a request's thread has it, and take it back after."""
    token = BOT.set(value)
    try:
        yield
    finally:
        BOT.reset(token)


class FakeLlm:
    def __init__(self, *answers: Any) -> None:
        self.answers = list(answers)
        self.calls: List[Dict[str, Any]] = []

    def complete_structured(self, **kwargs: Any) -> Any:
        self.calls.append(kwargs)
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return SimpleNamespace(parsed=answer)


def with_model(*answers: Any):
    llm = FakeLlm(*answers)
    return llm, patch.object(dictation_cleanup, "ctx", SimpleNamespace(llm=llm))


class FakeWeb:
    """The little of ``aiohttp.web`` the plugin's wiring touches, answering what it was given."""

    class Response:
        """A response carrying bytes and their headers, as a route that serves a file answers one."""

        def __init__(self, *, body: Any = None, headers: Optional[Dict[str, Any]] = None,
                     status: int = 200, **extra: Any) -> None:
            self.body = body
            self.headers = dict(headers or {})
            self.status = status
            self.extra = extra

    class StreamResponse:
        pass

    class HTTPRequestEntityTooLarge(Exception):
        """The request body passed the server's own cap, which a route answers in its own words."""

    class Request:
        """A request as far as a route reads one: its query, its body, and whatever a test hangs on it.

        A real request always carries its query and its body, so a harness's bare request does too —
        empty unless the case set it, which is a caller who asked for nothing.
        """

        query: Dict[str, str] = {}
        body: bytes = b""

        async def read(self) -> bytes:
            return self.body

    @staticmethod
    def json_response(
        payload: Any, status: int = 200, headers: Optional[Dict[str, str]] = None
    ) -> Dict[str, Any]:
        answer = {"status": status, "payload": payload}
        if headers is not None:
            answer["headers"] = headers
        return answer


class Router:
    """An app's router, recording every route the plugin added."""

    def __init__(self) -> None:
        self.added: List[tuple] = []

    def add_get(self, path: str, handler: Any) -> None:
        self.added.append(("GET", path, handler))

    def add_post(self, path: str, handler: Any) -> None:
        self.added.append(("POST", path, handler))

    def add_delete(self, path: str, handler: Any) -> None:
        self.added.append(("DELETE", path, handler))

    def add_route(self, method: str, path: str, handler: Any) -> None:
        self.added.append((method, path, handler))

    def routes(self) -> List[Any]:
        return []


class App:
    """The API server's app, as far as the plugin's wiring reaches into it."""

    def __init__(self) -> None:
        self.router = Router()
        self.cleanup_ctx: List[Any] = []


class Context:
    """What Hermes hands ``register``, recording what the plugin wired."""

    def __init__(self) -> None:
        self.platforms: Dict[str, Any] = {}
        # name -> the callbacks in the order the plugin registered them, since that order is what
        # Hermes resolves a pre-tool block by (the first block wins).
        self.hooks: Dict[str, list] = {}

    def register_hook(self, name: str, callback: Any) -> None:
        self.hooks.setdefault(name, []).append(callback)

    def register_tool(self, **kwargs: Any) -> None:
        pass

    def register_cli_command(self, **kwargs: Any) -> None:
        pass

    def register_skill(self, *args: Any, **kwargs: Any) -> None:
        pass

    def register_platform_handler(self, name: str, handler: Any) -> None:
        self.platforms[name] = handler


class RouteAdapter:
    """The API server as far as a wired route reaches: its auth check, and the session store a route
    that ends a session asks for."""

    def __init__(self) -> None:
        self.denied: Any = None
        self.session_db: Any = None
        self._cors_origins: tuple = ()

    def _check_auth(self, request: Any) -> Any:
        return self.denied

    async def _ensure_session_db_async(self) -> Any:
        return self.session_db


def wire(case: unittest.TestCase, adapter: Any) -> Any:
    """The plugin's routes on a fake app, wired the way the API server wires them.

    The ``aiohttp`` stand-in and the module-level adapters the wiring leaves behind are registered
    for cleanup with the case.
    """
    aiohttp = ModuleType("aiohttp")
    aiohttp.web = FakeWeb()
    wiring = patch.dict(sys.modules, {"aiohttp": aiohttp, "aiohttp.web": aiohttp.web})
    wiring.start()
    case.addCleanup(wiring.stop)
    for module in (plugin.sessions, plugin.approvals):
        held = getattr(module, "adapter", None)
        case.addCleanup(setattr, module, "adapter", held)
    app = App()
    context = Context()
    # Registering also offers to install a Chromium on a host that has none; a test that wires the
    # routes must not start a download, and a case that needs the offer patches it itself.
    install = patch.object(plugin.browser_gots, "_start_install", lambda: None)
    install.start()
    case.addCleanup(install.stop)
    # `/info` also asks whether canvas pages can be drawn, which offers the same install whatever the
    # terminal backend.
    drawing_install = patch.object(plugin.browser, "start_install", lambda *args, **kwargs: None)
    drawing_install.start()
    case.addCleanup(drawing_install.stop)
    plugin.register(context)
    context.platforms["api_server"](app, adapter)
    return app


def route(app: Any, path: str, method: Optional[str] = None) -> Any:
    """A handler the plugin registered on a wired app, or a failure naming the missing path.

    A path that carries both a read and a write is told apart by ``method``.
    """
    for registered_method, registered, handler in app.router.added:
        if registered == path and method in (None, registered_method):
            return handler
    raise AssertionError(f"the plugin registered no {path}")


def make_fake_agent(lookup_fn, scope_already=None):
    """Inject fake agent.credential_pool and agent.secret_scope modules.

    ``lookup_fn`` is the fake get_env_prefer_dotenv.
    ``scope_already`` — when not None — simulates an already-active scope
    by making current_secret_scope return it, so token() should NOT
    build a new one.

    Returns a patch.dict context manager for sys.modules.
    """
    fake_agent = ModuleType("agent")

    fake_pool = ModuleType("agent.credential_pool")
    fake_pool.get_env_prefer_dotenv = lookup_fn
    fake_agent.credential_pool = fake_pool

    fake_scope = ModuleType("agent.secret_scope")
    fake_scope.current_secret_scope = MagicMock(return_value=scope_already)
    fake_scope.build_profile_secret_scope = MagicMock(return_value={})
    fake_scope.set_secret_scope = MagicMock(return_value="fake_scope_token")
    fake_scope.reset_secret_scope = MagicMock()
    fake_agent.secret_scope = fake_scope

    return patch.dict(
        "sys.modules",
        {
            "agent": fake_agent,
            "agent.credential_pool": fake_pool,
            "agent.secret_scope": fake_scope,
        },
    )


class _FakeProjectsContext:
    """Stands in for projects_db.connect_closing's context manager."""

    def __enter__(self) -> "_FakeProjectsContext":
        return self

    def __exit__(self, *args: object) -> bool:
        return False


def stub_projects_db(projects=None, get_project=None, list_projects=None, remove_folder=None):
    """Stands in for hermes_cli.projects_db, which only exists on a Hermes host.

    ``projects`` is what ``list_projects`` returns; ``get_project``, ``list_projects`` and
    ``remove_folder`` override those calls — a caller that removes a folder passes its own recorder.
    Returns a ``patch.dict`` for ``sys.modules``.
    """
    module = ModuleType("hermes_cli")
    projects_db = ModuleType("hermes_cli.projects_db")
    projects_db.connect_closing = lambda db_path: _FakeProjectsContext()
    projects_db.list_projects = list_projects or (
        lambda conn, include_archived=False: list(projects or [])
    )
    if get_project is not None:
        projects_db.get_project = get_project
    projects_db.remove_folder = remove_folder or (lambda conn, project_id, path: None)
    module.projects_db = projects_db
    return patch.dict(sys.modules, {"hermes_cli": module, "hermes_cli.projects_db": projects_db})


def subscribed(path: Path, categories: str) -> None:
    """A profile's push store with one device on it, asked for ``categories`` as the app sends them."""
    conn = connect(path)
    conn.execute(
        "INSERT INTO push_subscriptions (endpoint, device, p256dh, auth, vapid_key, subject,"
        " created_at, categories) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        ("https://push.example/1", "phone-1", "key", "auth", "vapid", "mailto:a@b.c", 1, categories),
    )
    conn.close()


def plant_list(
    home: Path,
    session: str,
    todos: Optional[List[Dict[str, Any]]] = None,
    tool_name: str = "todo_list",
) -> None:
    """A chat that already has a list, as Hermes stores one: the row a todo call leaves, and the
    lineage the plugin walks to find it. Committed, so the plugin's own read-only connection sees it."""
    conn = sqlite3.connect(home / "state.db")
    conn.execute(
        "CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, parent_session_id TEXT,"
        " end_reason TEXT, model_config TEXT, source TEXT)"
    )
    conn.execute(
        "CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT,"
        " session_id TEXT, role TEXT, content TEXT, tool_name TEXT)"
    )
    conn.execute("INSERT OR IGNORE INTO sessions (id) VALUES (?)", (session,))
    conn.execute(
        "INSERT INTO messages (session_id, role, content, tool_name)"
        " VALUES (?, 'tool', ?, ?)",
        (
            session,
            json.dumps(
                {
                    "revision": 1,
                    "todos": todos
                    if todos is not None
                    else [{"id": "1", "content": "x", "status": "in_progress"}],
                }
            ),
            tool_name,
        ),
    )
    conn.commit()
    conn.close()


def temp_hermes_home(case: unittest.TestCase) -> Path:
    """Give ``case`` a throwaway Hermes home that ``hermes_constants.get_hermes_home`` answers.

    The temp directory and the patch are cleaned up with the case. Returns the home as a Path;
    the host hands the plugin a string, which is what the fake answers.
    """
    # Best-effort removal: a thread the plugin started — the browser's sweep, a session record —
    # can still be writing when the case ends, and a test's temp home is not worth failing over.
    tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
    case.addCleanup(tmp.cleanup)
    home = Path(tmp.name)
    constants = ModuleType("hermes_constants")
    constants.get_hermes_home = lambda: str(home)  # type: ignore[attr-defined]
    patcher = patch.dict(sys.modules, {"hermes_constants": constants})
    patcher.start()
    case.addCleanup(patcher.stop)
    return home


def probe_record(
    models: Dict[str, float],
    *,
    host: Optional[Dict[str, Any]] = None,
    sha: Optional[str] = None,
    decode_ms: int = 700,
) -> Dict[str, Any]:
    """A stored speech measurement as ``speech_probe.measure`` writes one.

    ``models`` is what a test means — ``{model: realtime}``; the rest is the record around it, with
    this machine's own identity and the committed recording's digest unless the test names others.
    One builder, so a field the record gains lands once rather than in every suite that plants one.
    """
    from plugin import speech_probe

    return {
        "object": speech_probe.OBJECT,
        "at": "2026-11-02T10:00:00Z",
        "host": speech_probe.machine() if host is None else host,
        "fixture": {
            "bytes": 95300,
            "sha256": speech_probe.digest() if sha is None else sha,
            "ms": speech_probe.spoken_ms(),
        },
        "models": {
            name: {"realtime": realtime, "decode_ms": decode_ms, "load_ms": 900, "at": "2026-11-02T10:00:00Z"}
            for name, realtime in models.items()
        },
    }


def room_marks(**fields: Any) -> Dict[str, Any]:
    """A room's four mark fields as the record the app posts spells them.

    A projection has no way to say "no opinion" about a mark, so all four travel together: the pin,
    when it was made, the archive, and the clock they were last written at. A case names only the ones
    it means, and ``marksAt`` is the clock the record carrying them is written at.
    """
    return {"pinned": False, "pinnedAt": 0, "archived": False, "marksAt": 1, **fields}


def room_mark_record(**fields: Any) -> Dict[str, Any]:
    """The record the app posts for one marked room: ``room_marks`` under the clock it carries."""
    from plugin import chats

    marks = room_marks(**fields)
    return {"at": marks["marksAt"], "value": {chats.ROOM_MARKS: marks}}


def js_constant(source: str, name: str) -> str:
    """``name``'s value from a JavaScript or TypeScript source: its string literals, joined.

    The mock and the app's fixtures repeat a plugin's own words verbatim and are held to them from
    Python, so this is how one is read back. A constant may be one literal or several joined with
    ``+``, and each is unescaped the way the engine would.
    """
    literal = r'"(?:[^"\\]|\\.)*"'
    found = re.search(rf"const {re.escape(name)} =\s*((?:{literal}\s*\+\s*)*{literal})", source)
    if found is None:
        raise AssertionError(f"no string constant {name} in the source")
    return "".join(json.loads(piece) for piece in re.findall(literal, found.group(1)))


def js_number(source: str, name: str) -> float:
    """``name``'s value from a JavaScript or TypeScript source: a number literal, as a float.

    ``js_constant`` reads a string; a figure a fake restates — a threshold, a budget — is a number,
    and the copy is worth holding to the producer the same way.
    """
    found = re.search(rf"const {re.escape(name)} = (-?[0-9]+(?:\.[0-9]+)?)\b", source)
    if found is None:
        raise AssertionError(f"no number constant {name} in the source")
    return float(found.group(1))


def usage_window(
    label: str, used: float, resets: Optional[str] = None, scope: Optional[str] = None
) -> Dict[str, Any]:
    """A usage window as ``usage.serialize`` writes it onto the wire.

    ``resets`` is its reset time as ISO, or None for a balance; ``scope`` is what the account marked
    it with. Spelled once, so a field ``serialize`` gains is one edit here rather than one per suite.
    """
    return {
        "label": label,
        "used_percent": used,
        "resets_at": resets,
        "detail": None,
        "scope": scope,
    }


def issue_row(
    number: int,
    *,
    title: Optional[str] = None,
    created: str = "2026-10-01T00:00:00Z",
    updated: str = "2026-10-02T00:00:00Z",
    state: str = "open",
    body: Optional[str] = "",
    labels: Iterable[str] = (READY_LABEL,),
    label_colors: Optional[Dict[str, str]] = None,
    assignees: Iterable[str] = (),
    summary: Optional[int] = 0,
    open_edges: Optional[int] = None,
    pull_request: bool = False,
) -> Dict[str, Any]:
    """An issue as GitHub's list answers it, ready-marked unless the test says otherwise.

    ``summary`` is the count GitHub gives ``issue_dependencies_summary`` (``None``: no key at all,
    the shape of an issue with no native dependency to report), and ``open_edges`` how many of them
    are still open; all of them open unless the test says otherwise.
    """
    row: Dict[str, Any] = {
        "number": number,
        "title": title or f"Task {number}",
        "html_url": f"https://github.com/mock-user/gots/issues/{number}",
        "state": state,
        "created_at": created,
        "updated_at": updated,
        "body": body,
        "labels": [
            {"name": name, **({"color": label_colors[name]} if label_colors and name in label_colors else {})}
            for name in labels
        ],
        "assignees": [{"login": login} for login in assignees],
    }
    if summary is not None:
        row["issue_dependencies_summary"] = {
            "total_blocked_by": summary,
            "blocked_by": summary if open_edges is None else open_edges,
        }
    if pull_request:
        row["pull_request"] = {"url": "https://api.github.com/repos/mock-user/gots/pulls/1"}
    return row


def plant(path: Path, canvas_id: str, rows: List[Tuple[str, str, Any, int]]) -> None:
    """Rows written straight into one canvas's data, as ``(collection, id, document, at)``.

    A fixture of five thousand documents is planted rather than put one at a time: every ``put_doc``
    weighs the whole of the canvas, which is the rule its cap rests on, so a write each is a
    quadratic fixture. One transaction, because a write the connection never committed is invisible
    to the read that follows it.
    """
    conn = connect(path)
    try:
        conn.execute("BEGIN")
        conn.executemany(
            "INSERT INTO canvas_docs (canvas_id, collection, id, value, at) VALUES (?, ?, ?, ?, ?)",
            [
                (canvas_id, collection, doc_id, json.dumps(doc), at)
                for collection, doc_id, doc, at in rows
            ],
        )
        conn.execute("COMMIT")
    finally:
        conn.close()
