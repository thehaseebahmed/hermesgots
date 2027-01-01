"""A bot's Main is the profile's own Bot Chat, published as one record of its chat list.

Main is the conversation Hermes Bot Mode keeps for a profile and the Hermes Desktop shows as the
bot's own chat, so it is Hermes's — the plugin resolves it out of the profile's ``state.db``
(``sessions.bot_chat``), never invents one, and lays exactly one record flagged ``main``
over the list answer both doors pass (``chats.carrying_main``). Where a host has no such chat the
gateway is asked to mint one, the way the Desktop's own roster does; where it cannot be asked, Main
is a Gots chat of the bot's own, minted once into this store and derived from the bot so a wiped
store mints the same one again. A host that names one later takes the flag with it, leaving the old
record as a side chat with everything it had. The gateway mints as the host owner, and a Bot Chat an
earlier build minted as ``gots-main`` is the one row this plugin retitles: moved aside, so the owner's
own can be minted (ADR 0252).

A Bot Chat archived on the Dashboard is a retired Main, never an archived one: the projection strips
the archive from the record it flags, and the archive route refuses a record carrying ``main``.

Run: python3 -m unittest plugin.tests.test_main_chat -v
"""

from __future__ import annotations

import asyncio
import json
import sqlite3
import sys
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from types import ModuleType, SimpleNamespace
from typing import Any, Dict, Iterable, List, Optional
from unittest import mock

import plugin
from plugin import chats, rooms, sessions
from plugin.store import db_path
from plugin.tests._helpers import FakeWeb, RouteAdapter, route, temp_hermes_home, wire

BOT_CHAT = "Bot Chat"
# The subject a host names its owner by (`gateway.owner_identity.host_owner_subject`): the Desktop's
# own, a POSIX user's `uid:<n>`.
OWNER = "uid:1000"
MAIN = "main"
# The bot an answer is for, as a chat id may carry it: a minted Main's id names the bot as well as the
# session, so two bots never key one record. A throwaway home is the default profile
# (`link.profile_name`), which is what the routes answer with.
BOT = "default"
MAIN_ID = f"main-{BOT}-bot-1"
LIST = plugin.PREFIX + "/chats"
ARCHIVE_PATH = plugin.PREFIX + "/chats/{chat_id}/archived"


def store(
    home: Path,
    rows: Iterable[Dict[str, Any]],
    *,
    archived: bool = True,
    hidden: bool = True,
    activity: bool = True,
) -> Path:
    """A Hermes ``state.db`` holding these sessions.

    ``archived`` and ``hidden`` off build a schema from before those columns (``hidden`` off also
    leaves out ``user_id``), which the read of the canonical chat has to answer through rather than
    fail on.
    """
    home.mkdir(parents=True, exist_ok=True)
    path = home / "state.db"
    columns = (
        "id TEXT PRIMARY KEY, title TEXT, started_at REAL NOT NULL DEFAULT 0,"
        " parent_session_id TEXT, end_reason TEXT, model_config TEXT, source TEXT"
    )
    if archived:
        columns += ", archived INTEGER NOT NULL DEFAULT 0"
    if hidden:
        columns += ", hidden INTEGER NOT NULL DEFAULT 0, user_id TEXT"
    if activity:
        columns += ", last_activity_at REAL NOT NULL DEFAULT 0"
    with closing(sqlite3.connect(path)) as conn:
        conn.execute(f"CREATE TABLE sessions ({columns})")
        for row in rows:
            conn.execute(
                f"INSERT INTO sessions ({', '.join(row)}) VALUES ({', '.join('?' for _ in row)})",
                tuple(row.values()),
            )
        conn.commit()
    return path


def bot_chat_row(session_id: str = "bot-1", **fields: Any) -> Dict[str, Any]:
    """The row Hermes keeps for a profile's canonical Bot Chat: titled so, hidden, unarchived."""
    return {
        "id": session_id,
        "title": BOT_CHAT,
        "started_at": 1_700_000_000.0,
        "hidden": 1,
        "archived": 0,
        **fields,
    }


def rows(path: Path) -> List[Dict[str, Any]]:
    """Every row of a ``state.db`` as it stands now, so a case can prove what a read left alone."""
    with closing(sqlite3.connect(path)) as conn:
        conn.row_factory = sqlite3.Row
        return [dict(row) for row in conn.execute("SELECT * FROM sessions ORDER BY id")]


def record(**value: Any) -> Dict[str, Any]:
    """One chat-list record, clock and value."""
    return {"at": 5, "value": value}


class SessionActor:
    """Hermes's own session actor, as the mint is handed one.

    ``gateway.session_contract`` names it ``SessionActor`` today and ``Principal`` on the hosts
    before that rename; the fields are the same four, in the same order, either way.
    """

    def __init__(self, subject: str, profile_id: str, capabilities: Any, transport_id: str) -> None:
        self.subject = subject
        self.profile_id = profile_id
        self.capabilities = capabilities
        self.transport_id = transport_id


class Authority:
    """The session authority a mint reaches: the profile it serves, and what its mint does.

    ``refused`` is a host that will not mint (an owner draining, a session writer holding the chat),
    which is a capability answer and never an exception across the route.
    """

    def __init__(self, home: Path, *, refused: bool = False, retitles: bool = True) -> None:
        self.profile_id = str(home)
        self.home = home
        self.refused = refused
        self.actors: List[SessionActor] = []
        self.retitled: List[str] = []
        sessions_api = SimpleNamespace()
        if retitles:
            sessions_api.retitle_canonical_bot_chat = self.retitle
        self.persistence = SimpleNamespace(sessions=sessions_api)

    def retitle(self, session_id: str, title: str) -> bool:
        """Hermes's ``retitle_canonical_bot_chat``: the title moves only while it is the canonical one."""
        self.retitled.append(session_id)
        with closing(sqlite3.connect(self.home / "state.db")) as conn:
            moved = conn.execute(
                "UPDATE sessions SET title = ?, hidden = 0 WHERE id = ? AND title = ?",
                (title, session_id, BOT_CHAT),
            ).rowcount
            conn.commit()
        return bool(moved)

    def _require_admission_open(self) -> None:
        pass

    async def create(self, actor: SessionActor, *, displace: Any = None) -> Any:
        """Hermes's mint, which makes the chat its own title lookup found no row for."""
        self.actors.append(actor)
        if self.refused:
            raise RuntimeError("runtime_draining")
        if sessions.bot_chat(self.home) is not None:
            return None  # Hermes's mint defers to a title another row already holds
        return SimpleNamespace(session_id=inserted(self.home, actor.subject))


def inserted(home: Path, owner: Optional[str] = None) -> str:
    """Puts a canonical Bot Chat row in the store the way Hermes's own creation does, stamped with
    the subject that minted it as its owner."""
    path = home / "state.db"
    if not path.exists():
        store(home, [])
    with closing(sqlite3.connect(path)) as conn:
        count = conn.execute("SELECT COUNT(*) FROM sessions").fetchone()[0]
        session_id = f"bot-{count + 1}"
        conn.execute(
            "INSERT INTO sessions (id, title, started_at, hidden, archived, user_id)"
            " VALUES (?, ?, ?, 1, 0, ?)",
            (session_id, BOT_CHAT, 1_700_000_100.0, owner),
        )
        conn.commit()
    return session_id


def host(
    case: unittest.TestCase,
    authority: Optional[Authority],
    *,
    older: bool = False,
    actor: str = "SessionActor",
    owner: Optional[str] = OWNER,
) -> None:
    """The gateway modules a mint imports, planted for the case.

    ``authority`` None is a home this process serves no authority for; ``older`` is a Hermes from
    before the call this plugin makes existed at all; ``actor`` is the name that host gives the
    session actor it hands that call, ``SessionActor`` on a current one and ``Principal`` before it;
    ``owner`` is the subject the host names its owner by, None on a host that names none.
    """
    gateways = ModuleType("gateway")
    authorities = ModuleType("gateway.session_authorities")
    authorities.authority_for_home = lambda runner, home: authority
    contract = ModuleType("gateway.session_contract")
    setattr(contract, actor, SessionActor)
    workers = ModuleType("gateway.session_runtime_workers")
    # The owner runs the write; a stub returns it to be awaited as it stands.
    workers.track_mutation = lambda given, operation: operation

    async def tracked_write(given: Any, write: Any) -> Any:
        return write()

    workers.tracked_write = tracked_write
    persistence = ModuleType("gateway.session_persistence")
    persistence.authority_persistence = lambda given: given.persistence
    gateways.session_authorities = authorities
    gateways.session_contract = contract
    gateways.session_runtime_workers = workers
    gateways.session_persistence = persistence
    planted = {
        "gateway": gateways,
        "gateway.session_authorities": authorities,
        "gateway.session_contract": contract,
        "gateway.session_runtime_workers": workers,
        "gateway.session_persistence": persistence,
    }
    if owner is not None:
        identity = ModuleType("gateway.owner_identity")
        identity.host_owner_subject = lambda: owner
        gateways.owner_identity = identity
        planted["gateway.owner_identity"] = identity
    else:
        # A host from before either name: the import must fail as it would there, not find a real one.
        planted["gateway.owner_identity"] = None
        planted["gateway.session_worker_reservation"] = None
    if not older:
        bot = ModuleType("gateway.session_bot")

        async def _create_bot_chat(given: Any, actor: Any, *, displace: Any = None) -> Any:
            return await given.create(actor, displace=displace)

        bot._create_bot_chat = _create_bot_chat
        gateways.session_bot = bot
        planted["gateway.session_bot"] = bot
    patcher = mock.patch.dict(sys.modules, planted)
    patcher.start()
    case.addCleanup(patcher.stop)


class HostAdapter(RouteAdapter):
    """The API server as far as a mint reaches it: the gateway runner it was wired to."""

    def __init__(self, runner: Any = None) -> None:
        super().__init__()
        if runner is not None:
            self.gateway_runner = runner


class _Url:
    """A request's URL, as far as a chat route reads one."""

    def __init__(self, path: str) -> None:
        self.path = path
        self.query: Dict[str, Any] = {}

    def __str__(self) -> str:
        return f"http://host{self.path}"


def ask(
    case: unittest.TestCase,
    path: str,
    *,
    method: Optional[str] = None,
    match: Optional[Dict[str, str]] = None,
    body: Any = None,
    adapter: Any = None,
) -> Dict[str, Any]:
    """One request through the plugin's own wiring, answered as the route answers it."""
    request = FakeWeb.Request()
    request.headers = {}
    request.match_info = dict(match or {})
    request.query = {}
    request.content_length = None
    request.path = path
    request.url = _Url(path)

    async def read() -> Any:
        return body

    async def text() -> str:
        return "" if body is None else json.dumps(body)

    request.json = read
    request.text = text
    app = wire(case, adapter if adapter is not None else HostAdapter(object()))
    with mock.patch.object(rooms, "chat_records", return_value={}):
        return asyncio.run(route(app, path, method)(request))


class TempHome(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)

    def listed(self, adapter: Any = None) -> Dict[str, Dict[str, Any]]:
        answer = ask(self, LIST, adapter=adapter)
        self.assertEqual(answer["status"], 200)
        return answer["payload"]["chats"]

    def seed(self, **value: Any) -> Dict[str, Dict[str, Any]]:
        return chats.merge(db_path(self.home), value)


class TheHostsBotChat(TempHome):
    """`sessions.bot_chat`: the unarchived session titled "Bot Chat", read-only, or nothing."""

    def test_the_canonical_chat_is_the_unarchived_session_titled_so(self) -> None:
        store(self.home, [bot_chat_row()])
        found = sessions.bot_chat(self.home)
        self.assertEqual(found["id"], "bot-1")
        self.assertTrue(found["hidden"], "Hermes holds its own canonical chat hidden")
        self.assertEqual(found["at"], 1_700_000_000_000, "when the chat began, in the app's millis")

    def test_the_owner_hermes_stamped_on_it_is_read_with_it(self) -> None:
        store(self.home, [bot_chat_row(user_id=sessions.GOTS_MINT_SUBJECT)])
        self.assertEqual(sessions.bot_chat(self.home)["owner"], sessions.GOTS_MINT_SUBJECT)

    def test_a_reaped_bot_chat_is_still_the_main(self) -> None:
        # Hermes ends a session its restart found with no viewer (`startup_orphan_reap`), and treats
        # that end as an accident: the next turn reopens it. It is still the bot's chat, so a stamped
        # end is never a reason to read it as absent the way an archive is.
        store(self.home, [bot_chat_row(end_reason="startup_orphan_reap")])
        self.assertEqual(sessions.bot_chat(self.home)["id"], "bot-1")

    def test_when_the_chat_last_moved_is_read_with_it(self) -> None:
        # The Desktop and the TUI write this session too, so its start says nothing about whether it
        # has spoken since a device last read it: a Main is dated at this clock, and the app re-reads
        # a row's words only when the row's clock moves.
        store(self.home, [bot_chat_row(last_activity_at=1_700_000_900.0)])
        self.assertEqual(sessions.bot_chat(self.home)["last"], 1_700_000_900_000)

    def test_an_archived_bot_chat_is_a_retired_one_and_not_a_main(self) -> None:
        # Archived on the Dashboard: Hermes lists it nowhere, and the reader has put it away.
        store(self.home, [bot_chat_row(archived=1)])
        self.assertIsNone(sessions.bot_chat(self.home))

    def test_a_store_from_before_those_columns_still_answers(self) -> None:
        store(
            self.home,
            [{"id": "bot-1", "title": BOT_CHAT, "started_at": 1_700_000_000.0}],
            archived=False,
            hidden=False,
            activity=False,
        )
        self.assertEqual(
            sessions.bot_chat(self.home),
            {"id": "bot-1", "hidden": False, "at": 1_700_000_000_000, "last": 0, "owner": None},
            "a store from before the activity clock says nothing about it",
        )

    def test_a_row_titled_anything_else_is_no_bot_chat(self) -> None:
        store(self.home, [bot_chat_row(title="A chat")])
        self.assertIsNone(sessions.bot_chat(self.home))

    def test_no_store_is_no_bot_chat_and_plants_none(self) -> None:
        self.assertIsNone(sessions.bot_chat(self.home))
        self.assertFalse((self.home / "state.db").exists(), "a read never makes a store")

    def test_a_store_with_no_sessions_table_answers_nothing(self) -> None:
        with closing(sqlite3.connect(self.home / "state.db")) as conn:
            conn.execute("CREATE TABLE something_else (id TEXT)")
            conn.commit()
        self.assertIsNone(sessions.bot_chat(self.home))


class TheStorePass(unittest.TestCase):
    """`sessions.list_state`: the archive flags and the Bot Chat, in one pass over one store."""

    def setUp(self) -> None:
        self.home = temp_hermes_home(self)

    def test_one_pass_answers_every_flag_and_the_one_main(self) -> None:
        store(
            self.home,
            [
                bot_chat_row(),
                {"id": "gots-a", "title": "A chat", "started_at": 1.0, "hidden": 0, "archived": 1},
            ],
        )
        state = sessions.list_state(self.home)
        self.assertEqual(state.archived, {"bot-1": False, "gots-a": True})
        self.assertEqual(state.bot_chat["id"], "bot-1")

    def test_a_store_from_before_those_columns_still_answers(self) -> None:
        # A host that can't say keeps every row as the device holds it (ADR 0159), and still names the
        # one row titled so — the store this plugin has to keep working on rather than guess about.
        store(
            self.home,
            [{"id": "bot-1", "title": BOT_CHAT, "started_at": 1_700_000_000.0}],
            archived=False,
            hidden=False,
        )
        state = sessions.list_state(self.home)
        self.assertEqual(state.archived, {}, "no archive column, no flags")
        self.assertIsNotNone(state.bot_chat, "and the Bot Chat is still the store's answer")
        self.assertEqual(state.bot_chat["id"], "bot-1")

    def test_no_store_answers_nothing_and_plants_none(self) -> None:
        state = sessions.list_state(self.home)
        self.assertEqual(state.archived, {})
        self.assertIsNone(state.bot_chat)
        self.assertFalse((self.home / "state.db").exists(), "a read never makes a store")


class TheChatsAncestry(unittest.TestCase):
    """`sessions.is_chat`: a turn in Main is asked in the walk the ancestry already makes."""

    def test_a_compaction_child_of_the_bot_chat_is_a_turn_in_main(self) -> None:
        home = temp_hermes_home(self)
        store(
            home,
            [
                bot_chat_row(),
                {
                    "id": "bot-1-child",
                    "title": None,
                    "started_at": 2.0,
                    "parent_session_id": "bot-1",
                    "end_reason": "compression",
                    "hidden": 0,
                    "archived": 0,
                },
            ],
        )
        self.assertTrue(
            sessions.is_chat(home, "bot-1-child"),
            "a compaction of Main is still Main's conversation",
        )
        self.assertFalse(sessions.is_chat(home, "sess_9f2c41"), "and a session off the store is nobody's")

    def test_a_store_from_before_the_archive_column_still_reads_main(self) -> None:
        # `archived` came to `sessions` after the Bot Chat did, and Main's check was written as
        # `archived = 0`: on a store without the column that statement raises, the walk answers
        # `False`, and every turn in Main went unpushed. The check is `bot_chat`'s own rule, which
        # reads the columns the store has — the same rule `list_state` answers with.
        home = temp_hermes_home(self)
        store(
            home,
            [{"id": "bot-1", "title": BOT_CHAT, "started_at": 1_700_000_000.0}],
            archived=False,
            hidden=False,
        )
        self.assertTrue(sessions.is_chat(home, "bot-1"), "Main is Main on the older store too")
        self.assertFalse(
            sessions.is_chat(home, "sess_9f2c41"), "and the walk still fails closed on a stranger"
        )


class Minting(TempHome):
    """`sessions.mint_bot_chat`: the gateway's own creation, asked and never written here."""

    def mint(self, adapter: Any) -> Optional[str]:
        with mock.patch.object(sessions, "adapter", adapter):
            return asyncio.run(sessions.mint_bot_chat(self.home))

    def test_a_host_that_can_mint_answers_its_new_sessions_id(self) -> None:
        store(self.home, [])
        authority = Authority(self.home)
        host(self, authority)
        minted = self.mint(HostAdapter(object()))
        self.assertEqual(minted, "bot-1", "the row the gateway's own creation wrote")
        self.assertEqual([row["title"] for row in rows(self.home / "state.db")], [BOT_CHAT])
        self.assertEqual(
            authority.actors[0].capabilities,
            frozenset({"session:create", "session:read", "session:submit"}),
            "creation is the actor's own capability, as the Desktop's roster is granted it",
        )

    def test_the_chat_is_minted_as_the_host_owner_and_gots_is_only_the_transport(self) -> None:
        # Hermes checks every write into a local session against the subject that minted it. Minted
        # as `gots-main`, the chat answered `permission_denied` to the Desktop and to every delivery
        # acting as the owner; minted as the owner, every surface can write it.
        store(self.home, [])
        authority = Authority(self.home)
        host(self, authority)
        self.mint(HostAdapter(object()))
        self.assertEqual(authority.actors[0].subject, OWNER, "the subject the Desktop's own mint carries")
        self.assertEqual(authority.actors[0].transport_id, sessions.GOTS_MINT_SUBJECT)
        self.assertEqual(rows(self.home / "state.db")[0]["user_id"], OWNER)

    def test_a_host_that_names_no_owner_is_not_minted_on(self) -> None:
        store(self.home, [])
        authority = Authority(self.home)
        host(self, authority, owner=None)
        self.assertIsNone(self.mint(HostAdapter(object())))
        self.assertEqual(authority.actors, [], "never as a subject of Gots's own")
        self.assertEqual(rows(self.home / "state.db"), [])

    def test_a_host_that_names_its_actor_principal_still_mints(self) -> None:
        # The rename went the other way round: `SessionActor` is the name a current host uses, and
        # `Principal` is what the same four fields were called before it. A mint that asked for one
        # name by hand answered None on the other host and left every Main a Gots chat of its own.
        store(self.home, [])
        authority = Authority(self.home)
        host(self, authority, actor="Principal")
        self.assertEqual(self.mint(HostAdapter(object())), "bot-1")

    def test_a_host_that_will_not_mint_is_a_capability_answer_and_not_an_exception(self) -> None:
        store(self.home, [])
        host(self, Authority(self.home, refused=True))
        self.assertIsNone(self.mint(HostAdapter(object())))

    def test_a_hermes_with_no_such_call_is_a_capability_answer_too(self) -> None:
        store(self.home, [])
        host(self, Authority(self.home), older=True)
        self.assertIsNone(self.mint(HostAdapter(object())))
        self.assertEqual(rows(self.home / "state.db"), [], "nothing was minted by this plugin")

    def test_a_profile_this_process_serves_no_authority_for_cannot_be_asked(self) -> None:
        store(self.home, [])
        host(self, None)
        self.assertIsNone(self.mint(HostAdapter(object())))

    def test_a_plugin_wired_nowhere_cannot_be_asked(self) -> None:
        store(self.home, [])
        self.assertIsNone(self.mint(None), "no API server, no gateway runner, no mint")
        self.assertIsNone(self.mint(RouteAdapter()), "an adapter with no gateway runner")


class Reowning(TempHome):
    """`sessions.reown_bot_chat`: a chat an earlier build minted as `gots-main`, moved aside."""

    def reown(self) -> Optional[Dict[str, Any]]:
        chat = sessions.bot_chat(self.home)
        with mock.patch.object(sessions, "adapter", HostAdapter(object())):
            return asyncio.run(sessions.reown_bot_chat(self.home, chat))

    def test_the_chat_is_moved_aside_with_its_history_and_the_owners_own_minted(self) -> None:
        store(self.home, [bot_chat_row(user_id=sessions.GOTS_MINT_SUBJECT)])
        authority = Authority(self.home)
        host(self, authority)
        self.assertEqual(self.reown()["id"], "bot-2", "the answer is the chat Main is now")
        held = {row["id"]: row for row in rows(self.home / "state.db")}
        self.assertEqual(held["bot-1"]["title"], sessions.reowned_title("bot-1"))
        self.assertEqual(held["bot-1"]["hidden"], 0, "listed where the reader can find it")
        self.assertEqual((held["bot-2"]["title"], held["bot-2"]["user_id"]), (BOT_CHAT, OWNER))
        self.assertEqual(sessions.bot_chat(self.home)["id"], "bot-2")

    def test_the_moved_title_is_cut_as_hermes_cuts_its_own(self) -> None:
        long = "local-" + "a" * 64
        self.assertEqual(sessions.reowned_title(long), f"Bot Chat (Gots {long})")
        self.assertLessEqual(len(sessions.reowned_title(long * 2)), 100)
        self.assertTrue(sessions.reowned_title(long * 2).endswith("…)"))

    def test_a_host_that_cannot_move_a_title_moves_nothing_and_mints_nothing(self) -> None:
        store(self.home, [bot_chat_row(user_id=sessions.GOTS_MINT_SUBJECT)])
        authority = Authority(self.home, retitles=False)
        host(self, authority)
        self.assertEqual(self.reown()["id"], "bot-1", "the chat it was given stays Main")
        self.assertEqual([row["title"] for row in rows(self.home / "state.db")], [BOT_CHAT])
        self.assertEqual(authority.actors, [])

    def test_a_profile_this_process_serves_no_authority_for_is_left_alone(self) -> None:
        store(self.home, [bot_chat_row(user_id=sessions.GOTS_MINT_SUBJECT)])
        host(self, None)
        self.assertEqual(self.reown()["id"], "bot-1")
        self.assertEqual(rows(self.home / "state.db")[0]["title"], BOT_CHAT)


class CarryingMain(unittest.TestCase):
    """`chats.carrying_main`: exactly one Main laid over a list answer, shaped like the archive's."""

    def session(self, session_id: str = "bot-1", at: int = 1_700_000_000_000) -> Dict[str, Any]:
        return {"id": session_id, "hidden": True, "at": at}

    def test_a_record_already_bound_to_the_session_is_the_one_flagged(self) -> None:
        records = {"device-chat": record(hermesSessionId="bot-1", title="My chat", createdAt=1)}
        laid = chats.carrying_main(records, self.session(), BOT)
        self.assertEqual(
            laid["device-chat"]["value"],
            {"hermesSessionId": "bot-1", "title": "My chat", "createdAt": 1, MAIN: True},
            "the record a device made keeps its id and everything it carries",
        )
        self.assertNotIn("bot-1", laid, "and no second record is minted for the same session")

    def test_a_session_with_no_record_is_minted_under_an_id_naming_bot_and_session(self) -> None:
        laid = chats.carrying_main({"a": record(title="A")}, self.session(), BOT)
        self.assertEqual(
            laid[MAIN_ID],
            {
                "at": 1_700_000_000_000,
                "value": {
                    "title": BOT_CHAT,
                    "hermesSessionId": "bot-1",
                    "createdAt": 1_700_000_000_000,
                    "updatedAt": 1_700_000_000_000,
                    MAIN: True,
                },
            },
        )
        self.assertEqual(laid["a"], record(title="A"), "every other record stands as it was")

    def test_a_main_is_dated_at_its_sessions_newest_activity(self) -> None:
        # A Main left at the session's start would never move again, and the app re-reads a row's
        # words only when the row's clock does: Main's words would stand stale while it spoke.
        records = {
            MAIN_ID: {"at": 5, "value": {"hermesSessionId": "bot-1", "updatedAt": 1_000, MAIN: True}}
        }
        session = {**self.session(), "last": 1_700_000_900_000}
        laid = chats.carrying_main(records, session, BOT)
        self.assertEqual(laid[MAIN_ID]["value"]["updatedAt"], 1_700_000_900_000)
        self.assertGreater(laid[MAIN_ID]["at"], 5, "the clock moves, so a device takes it")
        self.assertEqual(chats.carrying_main(laid, session, BOT), laid, "nothing new is no news")
        ahead = {MAIN_ID: {"at": 5, "value": {"hermesSessionId": "bot-1", "updatedAt": 1_800_000_000_000, MAIN: True}}}
        self.assertEqual(
            chats.carrying_main(ahead, session, BOT)[MAIN_ID]["value"]["updatedAt"],
            1_800_000_000_000,
            "a record already ahead of the session keeps its own clock",
        )

    def test_two_bots_over_one_profile_key_their_own_mains(self) -> None:
        # The app keeps a chat with the bot that holds it, so a record keyed by the session alone
        # reached the first bot whose store answered it and the second bot's address drew its list for
        # ever. One record per bot, and each answer still carries exactly one Main.
        one = chats.carrying_main({}, self.session(), "a-bot")
        two = chats.carrying_main({}, self.session(), "another-bot")
        self.assertEqual(list(one), ["main-a-bot-bot-1"])
        self.assertEqual(list(two), ["main-another-bot-bot-1"], "the second bot's own record")
        self.assertEqual(
            [chat_id for chat_id, held in one.items() if held["value"].get(MAIN)],
            ["main-a-bot-bot-1"],
            "exactly one flagged record per bot",
        )
        self.assertNotIn("/", list(one)[0], "and an id a screen can open as an address")

    def test_a_second_answer_mints_the_very_same_record(self) -> None:
        once = chats.carrying_main({"a": record(title="A")}, self.session(), BOT)
        twice = chats.carrying_main({"a": record(title="A")}, self.session(), BOT)
        self.assertEqual(once, twice, "a projection, so asking again mints the same one")

    def test_every_other_record_carrying_the_flag_loses_it_and_keeps_the_rest(self) -> None:
        records = {
            "bot-1": record(hermesSessionId="bot-1", title="Bot Chat"),
            "main-old": record(hermesSessionId="memento-main-x", title="Main", pinned=True, createdAt=9),
        }
        laid = chats.carrying_main(records, self.session(), BOT)
        self.assertNotIn(MAIN, laid["main-old"]["value"])
        self.assertEqual(
            laid["main-old"]["value"],
            {"hermesSessionId": "memento-main-x", "title": "Main", "pinned": True, "createdAt": 9},
            "an older Main stays a chat of the reader's, with everything it had",
        )
        self.assertEqual(
            [chat_id for chat_id, held in laid.items() if held["value"].get(MAIN)], ["bot-1"]
        )

    def test_the_record_it_flags_carries_no_archive(self) -> None:
        # A Bot Chat archived on the Dashboard is a retired Main: G2 forbids an archived Main, and
        # the app reads one flag, so the archive is dropped from the record Main is.
        records = {"bot-1": record(hermesSessionId="bot-1", title=BOT_CHAT, archived=True, pinnedAt=2)}
        laid = chats.carrying_main(records, self.session(), BOT)
        self.assertEqual(laid["bot-1"]["value"], {"hermesSessionId": "bot-1", "title": BOT_CHAT, "pinnedAt": 2, MAIN: True})

    def test_an_adopted_main_is_dated_past_the_record_it_flags(self) -> None:
        # The gateway retitles an existing Gots session `Bot Chat`: the record is already on every
        # device, dated later than the session began, and the app applies a remote record only when
        # its clock is strictly newer (theirs.at > mine.at) — so a flag at the record's own clock
        # never reached one, and no device ever learned Main.
        records = {"device-chat": {"at": 9_000, "value": {"title": "A chat", "hermesSessionId": "bot-1"}}}
        laid = chats.carrying_main(records, self.session(), BOT)
        self.assertTrue(laid["device-chat"]["value"][MAIN], "the record bound to the session is Main")
        self.assertGreater(laid["device-chat"]["at"], 9_000, "and dated past the record it flags")

        # A record that already carries the flag is no news: its clock stays the store's, so an answer
        # after the first one writes nothing new on any device.
        held = {"at": 9_000, "value": {"title": "A chat", "hermesSessionId": "bot-1", MAIN: True}}
        self.assertEqual(
            chats.carrying_main({"device-chat": held}, self.session(), BOT)["device-chat"]["at"],
            9_000,
            "a flag the store already holds is laid at its own clock",
        )

    def test_a_room_and_a_tombstone_are_left_alone(self) -> None:
        records = {
            "room-1": record(**{chats.ROOM_MARKS: {"pinned": False}}),
            "gone": {"at": 5, "deleted": True},
        }
        self.assertEqual(
            chats.carrying_main(records, self.session(), BOT)["room-1"], records["room-1"]
        )
        self.assertEqual(chats.carrying_main(records, self.session(), BOT)["gone"], records["gone"])

    def test_a_retired_main_is_retracted_on_a_clock_the_merge_takes(self) -> None:
        # The flag is a projection, so stripping it changes only the value, and the app applies a
        # remote record only when its clock is strictly newer (theirs.at > mine.at). A strip dated at
        # the record's own clock never lands: every device that synced the retired Main keeps two.
        records = {
            "main-a": record(title="Main", hermesSessionId="bot-a", **{MAIN: True}),
            "bot-b": record(hermesSessionId="bot-b", title=BOT_CHAT),
        }
        held_at = records["main-a"]["at"]
        laid = chats.carrying_main(records, self.session("bot-b"), BOT)
        self.assertNotIn(MAIN, laid["main-a"]["value"])
        self.assertGreater(laid["main-a"]["at"], held_at, "dated past the record it rewrites")
        self.assertEqual(
            [chat_id for chat_id, held in laid.items() if held["value"].get(MAIN)],
            ["bot-b"],
            "and the answer carries exactly one Main: the host's",
        )

    def test_no_session_lays_nothing(self) -> None:
        records = {"main-old": record(title="Main", **{MAIN: True})}
        self.assertEqual(
            chats.carrying_main(records, None, BOT),
            records,
            "with no session to bind there is no Main to publish, and no flag is taken away",
        )


class TheBotsOwnMain(unittest.TestCase):
    """`chats.own_main`: a Gots chat of the bot's own, for a host that cannot be asked."""

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = db_path(Path(self.tmp.name))

    def test_it_mints_a_record_the_store_keeps(self) -> None:
        made = chats.own_main({}, self.path, 1_700_000_000_000, BOT)
        self.assertTrue(made["id"].startswith("gots-"), "a Gots session, which every reader knows")
        self.assertEqual(made["at"], 1_700_000_000_000, "minted at the clock it was asked for")
        key = chats.main_id(BOT, made["id"])
        held = chats.read(self.path)
        self.assertEqual(list(held), [key], "and it is this store's record, keyed by the bot")
        self.assertEqual(held[key]["value"][MAIN], True)
        self.assertEqual(held[key]["value"]["hermesSessionId"], made["id"], "about that session")
        self.assertEqual(held[key]["at"], made["at"])

    def test_a_second_answer_finds_it_and_writes_nothing(self) -> None:
        made = chats.own_main({}, self.path, 1_700_000_000_000, BOT)
        before = chats.read(self.path)
        again = chats.own_main(before, self.path, 1_800_000_000_000, BOT)
        self.assertEqual(again, made, "the clock it was minted at, not the one it is asked at")
        self.assertEqual(chats.read(self.path), before)

    def test_two_bots_never_share_the_record(self) -> None:
        one = chats.own_main({}, db_path(Path(self.tmp.name) / "one"), 7, "one")
        two = chats.own_main({}, db_path(Path(self.tmp.name) / "two"), 7, "two")
        self.assertNotEqual(one["id"], two["id"], "the id is derived from the bot, not from the clock")


class TheListAnswer(TempHome):
    """The one door both list answers pass: exactly one Main per bot, whatever the host says."""

    def flagged(self, listed: Dict[str, Dict[str, Any]]) -> List[str]:
        return [chat_id for chat_id, held in listed.items() if (held.get("value") or {}).get(MAIN)]

    def test_the_bots_main_is_the_hosts_bot_chat_and_it_is_the_only_record_flagged(self) -> None:
        store(self.home, [bot_chat_row()])
        self.seed(
            **{
                "a-chat": {"at": 4, "value": {"title": "A chat", "hermesSessionId": "gots-a"}},
                "main-old": {
                    "at": 3,
                    "value": {"title": "Main", "hermesSessionId": "memento-main-x", MAIN: True},
                },
            }
        )
        listed = self.listed()
        self.assertEqual(self.flagged(listed), [MAIN_ID])
        self.assertEqual(
            listed[MAIN_ID]["value"],
            {
                "title": BOT_CHAT,
                "hermesSessionId": "bot-1",
                "createdAt": 1_700_000_000_000,
                "updatedAt": 1_700_000_000_000,
                MAIN: True,
            },
        )
        self.assertEqual(
            listed["main-old"]["value"],
            {"title": "Main", "hermesSessionId": "memento-main-x"},
            "an older Main keeps its history as an ordinary side chat",
        )
        self.assertEqual(listed["a-chat"]["value"]["title"], "A chat")

    def test_a_host_with_no_bot_chat_is_asked_once_and_the_mint_bound(self) -> None:
        store(self.home, [])
        authority = Authority(self.home)
        host(self, authority)
        listed = self.listed(HostAdapter(object()))
        self.assertEqual(self.flagged(listed), [MAIN_ID], "the chat the gateway minted is Main")
        self.assertEqual(len(authority.actors), 1, "the mint is the gateway's own creation")
        self.listed(HostAdapter(object()))
        self.assertEqual(len(authority.actors), 1, "and a host that has one now is never asked again")

    def test_a_main_minted_as_gots_main_is_moved_aside_and_the_owners_becomes_main(self) -> None:
        store(self.home, [bot_chat_row(user_id=sessions.GOTS_MINT_SUBJECT)])
        authority = Authority(self.home)
        host(self, authority)
        # The record every device already holds for the old Main.
        self.seed(**{MAIN_ID: {"at": 3, "value": {"title": BOT_CHAT, "hermesSessionId": "bot-1", MAIN: True}}})
        listed = self.listed(HostAdapter(object()))
        self.assertEqual(self.flagged(listed), ["main-default-bot-2"], "the owner's own chat is Main")
        self.assertNotIn(MAIN, listed[MAIN_ID]["value"], "the old one stays a side chat with all it had")
        self.assertEqual(authority.retitled, ["bot-1"], "moved once")
        self.listed(HostAdapter(object()))
        self.assertEqual(authority.retitled, ["bot-1"], "and never again")

    def test_a_misowned_main_a_host_cannot_move_stays_main_and_is_asked_once_a_window(self) -> None:
        # The chat still answers Gots's own turns, so it is Main until a host can move it; the ask is
        # paced like a mint, or every list read would take the gateway's titled-create lock.
        store(self.home, [bot_chat_row(user_id=sessions.GOTS_MINT_SUBJECT)])
        authority = Authority(self.home, retitles=False)
        host(self, authority)
        with mock.patch.object(sessions, "reown_bot_chat", wraps=sessions.reown_bot_chat) as asked:
            self.assertEqual(self.flagged(self.listed(HostAdapter(object()))), [MAIN_ID])
            self.assertEqual(self.flagged(self.listed(HostAdapter(object()))), [MAIN_ID])
        self.assertEqual(asked.call_count, 1)

    def test_a_main_the_owner_minted_is_never_moved(self) -> None:
        store(self.home, [bot_chat_row(user_id=OWNER)])
        authority = Authority(self.home)
        host(self, authority)
        self.assertEqual(self.flagged(self.listed(HostAdapter(object()))), [MAIN_ID])
        self.assertEqual((authority.retitled, authority.actors), ([], []))

    def test_two_answers_in_a_row_ask_the_host_once(self) -> None:
        # A host that answers no Bot Chat is asked once, not on every list read: the mint is awaited
        # on the API server's loop and takes the gateway's titled-create lock, and a profile whose
        # store cannot hold a record would otherwise be asked for ever. Main is a Gots chat of its own
        # here, so the records never gain one and only the remembered answer can stop the retry.
        store(self.home, [])
        authority = Authority(self.home, refused=True)
        host(self, authority)
        own = {"id": "bot-main-own", "hidden": False, "at": 5}
        with mock.patch.object(chats, "own_main", return_value=own):
            self.listed(HostAdapter(object()))
            self.listed(HostAdapter(object()))
        self.assertEqual(len(authority.actors), 1, "one attempt, then the answer stands for a while")

    def test_a_mint_refused_once_is_asked_again_when_the_window_opens(self) -> None:
        # A refusal is a moment's — an owner draining, a writer holding the title — and not a state.
        # The window opened, the host answered, and a bot that had been left on a Gots chat of its own
        # was moved onto the Bot Chat Hermes minted for it.
        store(self.home, [])
        authority = Authority(self.home, refused=True)
        host(self, authority)
        first = self.flagged(self.listed(HostAdapter(object())))
        self.assertEqual(len(authority.actors), 1, "the first window is spent on a refusal")
        self.assertEqual(len(first), 1, "and the bot is given a Main of its own meanwhile")
        authority.refused = False
        with mock.patch.object(plugin, "MAIN_ABSENT_TTL_S", 0):
            listed = self.listed(HostAdapter(object()))
        self.assertEqual(len(authority.actors), 2, "the next window asks again")
        self.assertEqual(self.flagged(listed), [MAIN_ID], "and the minted chat is Main")
        self.assertNotIn(MAIN, listed[first[0]]["value"], "the fallback stays a side chat with all it had")

    def test_a_store_that_will_not_take_the_write_still_answers_the_list(self) -> None:
        # Main of the bot's own is a write the list read does not need: a store another writer holds,
        # or one mounted read-only, raises out of `own_main`'s merge — and this route answered 500 for
        # a list whose answer was in hand all along.
        store(self.home, [])
        with mock.patch.object(
            chats, "merge", side_effect=sqlite3.OperationalError("attempt to write a readonly database")
        ):
            listed = self.listed(HostAdapter())
        self.assertEqual(
            self.flagged(listed),
            [chats.main_id(BOT, chats.own_main_id(db_path(self.home)))],
            "Main is still the answer",
        )

    def test_a_title_another_surface_holds_is_deferred_to_and_never_overwritten(self) -> None:
        # A conversation the gateway can never own holding the canonical title: Hermes's own mint
        # answers nothing rather than displacing it, so the chat it named is Main and nothing moved.
        store(self.home, [{"id": "api-1", "title": BOT_CHAT, "started_at": 1_700_000_500.0, "hidden": 0, "archived": 0}])
        authority = Authority(self.home)
        host(self, authority)
        listed = self.listed(HostAdapter(object()))
        self.assertEqual(self.flagged(listed), ["main-default-api-1"], "the deferred row, keyed by the bot and the session")
        self.assertEqual(authority.actors, [], "nothing is minted over a title another surface holds")
        self.assertEqual(
            [(row["id"], row["title"], row["hidden"], row["archived"]) for row in rows(self.home / "state.db")],
            [("api-1", BOT_CHAT, 0, 0)],
            "and its own row is exactly as it was: not retitled, not displaced, nothing added",
        )

    def test_a_host_that_cannot_mint_is_answered_with_a_gots_chat_of_its_own(self) -> None:
        self.seed(**{"a-chat": {"at": 4, "value": {"title": "A chat", "hermesSessionId": "gots-a"}}})
        listed = self.listed(HostAdapter())
        main = self.flagged(listed)[0]
        self.assertEqual(
            main,
            chats.main_id(BOT, listed[main]["value"]["hermesSessionId"]),
            "keyed by the bot and the session Main is",
        )
        self.assertTrue(
            listed[main]["value"]["hermesSessionId"].startswith("gots-"),
            "a Gots chat, so every reader already knows it for one",
        )
        self.assertEqual(listed[main]["value"]["title"], BOT_CHAT)
        self.assertGreater(listed[main]["at"], 0, "a real clock, so the row is dated by when it began")
        again = self.listed(HostAdapter())
        self.assertEqual(self.flagged(again), [main], "and the bot is not given a second Main")
        self.assertEqual(again, listed, "a second answer says the same thing")

    def test_a_host_that_later_names_a_bot_chat_rebinds_and_the_old_record_stays(self) -> None:
        self.seed(**{"a-chat": {"at": 4, "value": {"title": "A chat", "hermesSessionId": "gots-a"}}})
        first = self.flagged(self.listed(HostAdapter()))[0]
        self.assertTrue(self.listed(HostAdapter())[first]["value"]["hermesSessionId"].startswith("gots-"))
        store(self.home, [bot_chat_row()])
        host(self, Authority(self.home))
        listed = self.listed(HostAdapter(object()))
        self.assertEqual(self.flagged(listed), [MAIN_ID], "Main is the host's chat now")
        self.assertIn(first, listed, "the conversation it was is still a chat of this bot's")
        self.assertNotIn(MAIN, listed[first]["value"])
        self.assertEqual(
            listed[first]["value"]["hermesSessionId"],
            chats.own_main_id(db_path(self.home)),
            "and keeps the session its history is in",
        )
        self.assertEqual(listed[first]["value"]["title"], BOT_CHAT)

    def test_a_bot_chat_archived_on_the_dashboard_retires_main_rather_than_archiving_it(self) -> None:
        store(self.home, [bot_chat_row(archived=1)])
        self.seed(
            **{"archived-one": {"at": 3, "value": {"title": BOT_CHAT, "hermesSessionId": "bot-1", MAIN: True}}}
        )
        authority = Authority(self.home, refused=True)
        host(self, authority)
        listed = self.listed(HostAdapter(object()))
        main = self.flagged(listed)[0]
        self.assertNotEqual(main, "archived-one", "a retired Bot Chat is nobody's Main")
        self.assertNotIn("archived", listed[main]["value"], "and Main is never an archived chat")
        self.assertEqual(listed["archived-one"]["value"]["archived"], True, "the reader put it away")
        self.assertNotIn(MAIN, listed["archived-one"]["value"])

    def test_one_answer_lays_the_hosts_flags_and_the_bots_main(self) -> None:
        # The flags and the Bot Chat are read in one pass, and both are laid as they always were: an
        # archive made on the Dashboard hides the row, and exactly one record is Main.
        store(
            self.home,
            [
                bot_chat_row(),
                {"id": "gots-a", "title": "A chat", "started_at": 1.0, "hidden": 0, "archived": 1},
                {"id": "gots-b", "title": "Another chat", "started_at": 2.0, "hidden": 0, "archived": 0},
            ],
        )
        self.seed(
            **{
                "a-chat": {"at": 4, "value": {"title": "A chat", "hermesSessionId": "gots-a"}},
                "b-chat": {"at": 3, "value": {"title": "Another chat", "hermesSessionId": "gots-b"}},
            }
        )
        listed = self.listed()
        self.assertEqual(listed["a-chat"]["value"]["archived"], True, "the Dashboard's archive")
        self.assertNotIn("archived", listed["b-chat"]["value"])
        self.assertEqual(self.flagged(listed), [MAIN_ID], "and the same one Main")

    def test_a_second_answer_writes_nothing_new(self) -> None:
        store(self.home, [bot_chat_row()])
        self.seed(**{"a-chat": {"at": 4, "value": {"title": "A chat", "hermesSessionId": "gots-a"}}})
        before = chats.read(db_path(self.home))
        first = self.listed(HostAdapter(object()))
        self.assertEqual(chats.read(db_path(self.home)), before, "a read of the list stores nothing")
        self.assertEqual(self.listed(HostAdapter(object())), first)

    def test_the_list_flags_the_own_Main_and_keeps_it_through_host_Bot_Chat_changes(self) -> None:
        # A bot's Main is Gots's own chat, minted once into this store, not Hermes's Bot Chat.
        own = chats.own_main_id(db_path(self.home))
        expected = chats.main_id(BOT, own)
        first = self.listed(HostAdapter())
        self.assertEqual(self.flagged(first), [expected])
        self.assertEqual(first[expected]["value"]["hermesSessionId"], own)

        store(self.home, [bot_chat_row()])
        second = self.listed(HostAdapter(object()))
        self.assertEqual(self.flagged(second), [expected], "a host Bot Chat does not steal Main")
        self.assertEqual(second[expected]["value"]["hermesSessionId"], own)

        with closing(sqlite3.connect(self.home / "state.db")) as conn:
            conn.execute("UPDATE sessions SET archived = 1")
            conn.commit()
        self.assertEqual(self.flagged(self.listed(HostAdapter(object()))), [expected])

        with closing(sqlite3.connect(self.home / "state.db")) as conn:
            conn.execute(
                "UPDATE sessions SET archived = 0, user_id = ?", (sessions.GOTS_MINT_SUBJECT,)
            )
            conn.commit()
        fourth = self.listed(HostAdapter(object()))
        self.assertEqual(self.flagged(fourth), [expected], "a misowned Bot Chat does not steal Main")
        self.assertEqual(fourth[expected]["value"]["hermesSessionId"], own)


class TheArchiveRoute(TempHome):
    """Main is never offered an archive, and a device that asks anyway is refused."""

    def test_the_route_refuses_a_record_carrying_main(self) -> None:
        store(self.home, [bot_chat_row()])
        self.seed(**{"bot-1": {"at": 5, "value": {"title": BOT_CHAT, "hermesSessionId": "bot-1", MAIN: True}}})
        answer = ask(
            self, ARCHIVE_PATH, method="POST", match={"chat_id": "bot-1"}, body={"archived": True}
        )
        self.assertEqual(answer["status"], 409)
        self.assertEqual(
            chats.one(db_path(self.home), "bot-1")["value"],
            {"title": BOT_CHAT, "hermesSessionId": "bot-1", MAIN: True},
            "and its own record is untouched",
        )
        self.assertEqual(rows(self.home / "state.db")[0]["archived"], 0, "and so is the host's row")

    def test_the_route_refuses_main_before_any_device_echoes_the_flag(self) -> None:
        # The flag is projection-only until a device merges it back, so a record carrying no `main`
        # can still be Main. Read from the record, the route archived the bot's canonical chat and
        # retired Main with a 200; it asks the resolver the projection asks instead.
        store(self.home, [bot_chat_row()])
        self.seed(**{"bot-1": {"at": 5, "value": {"title": BOT_CHAT, "hermesSessionId": "bot-1"}}})
        answer = ask(
            self, ARCHIVE_PATH, method="POST", match={"chat_id": "bot-1"}, body={"archived": True}
        )
        self.assertEqual(answer["status"], 409)
        self.assertEqual(
            chats.one(db_path(self.home), "bot-1")["value"],
            {"title": BOT_CHAT, "hermesSessionId": "bot-1"},
            "and its own record is untouched",
        )
        self.assertEqual(rows(self.home / "state.db")[0]["archived"], 0, "and so is the host's row")

    def test_a_chat_that_is_not_main_archives_as_it_did(self) -> None:
        store(self.home, [bot_chat_row(), {"id": "gots-a", "title": "A chat", "started_at": 1_700_000_400.0, "hidden": 0, "archived": 0}])
        self.seed(**{"a-chat": {"at": 5, "value": {"title": "A chat", "hermesSessionId": "gots-a"}}})
        answer = ask(
            self, ARCHIVE_PATH, method="POST", match={"chat_id": "a-chat"}, body={"archived": True}
        )
        self.assertEqual(answer["status"], 200)
        self.assertEqual(answer["payload"]["host"], True)

    def test_an_unarchive_of_main_is_allowed(self) -> None:
        # A device that put a Main away before the plugin's flag reached it has to be able to bring it
        # back, or the row is stranded under the Archived pill for ever and no list can reach it. The
        # refusal is Main being *archived* — an unarchive is always allowed.
        store(self.home, [bot_chat_row()])
        self.seed(
            **{
                "bot-1": {
                    "at": 5,
                    "value": {"title": BOT_CHAT, "hermesSessionId": "bot-1", "archived": True},
                }
            }
        )
        answer = ask(
            self, ARCHIVE_PATH, method="POST", match={"chat_id": "bot-1"}, body={"archived": False}
        )
        self.assertEqual(answer["status"], 200)
        self.assertEqual(answer["payload"]["host"], True, "the host took the flag off")
        self.assertEqual(rows(self.home / "state.db")[0]["archived"], 0)
        self.assertNotIn(
            "archived",
            chats.one(db_path(self.home), "bot-1")["value"],
            "and the record's own copy of the flag came off with it",
        )


if __name__ == "__main__":
    unittest.main()
