"""browse: which of the user's tabs a bot is given, who drives each one, and how a chat that waited
for a tab is sent on. The relay is a small HTTP server in the test, holding a few tabs.

Run: python3 -m unittest plugin.tests.test_browse -v
"""

from __future__ import annotations

import base64
import http.server
import json
import threading
import unittest
from typing import Any, Dict, List, Optional
from unittest import mock

from plugin import browse, browse_tools, browse_view, outbox, push, webbridge
from plugin.store import db_path
from plugin.tests._helpers import temp_hermes_home

JPEG = base64.b64encode(b"\xff\xd8\xff\xe0" + b"0" * 32).decode()
MINE, LENT, OTHER = 11, 12, 13
CHAT = "gots-chat-1"


class Relay:
    """Answers as browse's relay does: what it is, its state, and tools that act on its tabs."""

    def __init__(self, test: unittest.TestCase) -> None:
        self.calls: List[Dict[str, Any]] = []
        self.unkeyed: List[str] = []
        self.state = {"connected": True, "pairingState": "connected"}
        self.version = {"version": "0.5.1", "pairing": "opencode-browser-pairing-v3"}
        self.fails: Dict[str, str] = {}
        self.picture: Dict[str, Any] = {"width": 1265, "height": 757}
        self.tabs = [
            {"tab": MINE, "url": "https://shop.example/", "title": "Shop", "lent": False, "group": "gots-default"},
            {"tab": LENT, "url": "https://mail.example/", "title": "Mail", "lent": True},
            {"tab": OTHER, "url": "https://bank.example/", "title": "Bank", "lent": False, "group": "claude"},
        ]
        relay = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def answer(self, body: Any) -> None:
                raw = json.dumps(body).encode()
                self.send_response(200)
                self.end_headers()
                self.wfile.write(raw)

            def do_GET(self) -> None:  # noqa: N802 -- the stdlib's name
                if self.path == "/version":
                    return self.answer(relay.version)
                if self.headers.get("Authorization") != "Bearer key":
                    relay.unkeyed.append(self.path)
                return self.answer(relay.state)

            def do_POST(self) -> None:  # noqa: N802 -- the stdlib's name
                if self.headers.get("Authorization") != "Bearer key":
                    relay.unkeyed.append(self.path)
                sent = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                relay.calls.append(sent)
                self.answer(relay.tool(sent["name"], sent["arguments"]))

            def log_message(self, *_args: Any) -> None:
                pass

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, args=(0.02,), daemon=True).start()
        test.addCleanup(self.server.server_close)
        test.addCleanup(self.server.shutdown)
        self.port = self.server.server_address[1]

    def tool(self, name: str, args: Dict[str, Any]) -> Dict[str, Any]:
        if name in self.fails:
            return {"isError": True, "content": [{"type": "text", "text": self.fails[name]}]}
        if name == "tabs" and args["action"] == "list":
            return {"content": [], "structuredContent": {"tabs": self.tabs}}
        if name == "screenshot":
            size = json.dumps(self.picture)
            return {"content": [{"type": "image", "data": JPEG}, {"type": "text", "text": size}]}
        if name == "eval":
            return {"content": [], "structuredContent": {"value": {"label": "Password", "secret": True}}}
        if name == "navigate":
            return {"content": [{"type": "text", "text": json.dumps({"tab": 99, "url": args.get("url")})}]}
        return {"content": [{"type": "text", "text": "- button \"Go\" [ref=e1]"}]}

    def sent(self, name: str) -> List[Dict[str, Any]]:
        return [one["arguments"] for one in self.calls if one["name"] == name]


class BrowseCase(unittest.TestCase):
    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        self.path = db_path(self.home)
        self.ada = self.home / "profiles" / "ada"
        self.ada.mkdir(parents=True)
        self.watched: List[Any] = []
        self.relay = Relay(self)
        self.pushed: List[Any] = []
        for target, name, value in (
            (browse, "PORTS", (self.relay.port,)),
            (browse, "_token", lambda: "key"),
            (browse, "_binary", lambda: None),
            (browse_view, "_frames", {}),
            (browse_view, "FRAME_KEEP_S", -1),
            (push, "_gots_chat", lambda _path, session: str(session).startswith("gots-")),
            (push, "notify", lambda *args, **kw: self.pushed.append((args[0], args[1], kw["body"]))),
            (outbox, "watch", lambda *args, **_k: self.watched.append(args)),
        ):
            patcher = mock.patch.object(target, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        browse.set_mode(self.path, browse.ALONGSIDE)
        browse.set_mode(db_path(self.ada), browse.ALONGSIDE)

    def tool(self, name: str, session: str = CHAT, **args: Any) -> Any:
        return json.loads(browse_tools.handler(name)(args, task_id=session))

    def control(self, tab: int, who: str) -> List[str]:
        return browse_view.control(self.path, self.home, tab, who)["resumed"]

    def queued(self, session: str = CHAT) -> List[str]:
        return [item["text"] for item in outbox.read(self.path, session)["items"]]

    def row(self, tab: int) -> Dict[str, Any]:
        rows = browse_view.state(self.path, self.home)["tabs"]
        return next(row for row in rows if row["tab"] == tab)

    def assertRefused(self, code: str, work: Any, *args: Any) -> None:
        with self.assertRaises(browse.Refused) as caught:
            work(*args)
        self.assertEqual(caught.exception.code, code)


class SettingTest(BrowseCase):
    def test_a_bot_that_does_not_use_browse_asks_the_relay_nothing(self) -> None:
        browse.set_mode(self.path, browse.BUILTIN)
        self.assertEqual(browse_view.state(self.path, self.home)["status"], None)
        self.assertEqual(self.tool("browse_tab_list")["code"], "browse_off")
        self.assertRefused("browse_off", browse_view.frame, self.path, self.home, MINE)
        self.assertEqual(self.relay.calls, [])

    def test_one_way_into_the_users_chrome_at_a_time(self) -> None:
        webbridge.save(self.path, {"mode": webbridge.ONLY})
        self.assertEqual(browse.mode_of(self.path), browse.BUILTIN)
        browse.set_mode(self.path, browse.ONLY)
        self.assertEqual(webbridge.settings(self.path)["mode"], webbridge.BUILTIN)

    def test_the_mode_decides_which_tools_a_bot_has(self) -> None:
        def code(name: str) -> Optional[str]:
            return (browse_tools.before_tool(name) or {}).get("code")

        self.assertEqual((code("browse_click"), code("browser_exec")), (None, None))
        browse.set_mode(self.path, browse.ONLY)
        self.assertEqual((code("browse_click"), code("browser_exec")), (None, "browser_off"))
        browse.set_mode(self.path, browse.BUILTIN)
        self.assertEqual((code("browse_click"), code("browser_exec")), ("browse_off", None))


class RelayTest(BrowseCase):
    def test_the_token_goes_only_to_what_says_it_is_browse(self) -> None:
        self.relay.version = {"hello": "I am something else"}
        self.assertEqual(browse.status(), browse.NOT_INSTALLED)
        self.assertRefused(browse.NOT_INSTALLED, browse.tabs, self.home)
        self.assertEqual(self.relay.calls, [])

    def test_each_state_of_the_relay_has_a_word(self) -> None:
        self.assertEqual(browse.status(), browse.READY)
        self.relay.state = {"connected": False, "pairingState": "paired-offline"}
        self.assertEqual(browse.status(), browse.NO_BROWSER)
        self.relay.fails["tabs"] = "No browser is connected."
        self.assertEqual(self.tool("browse_tab_list")["code"], browse.NO_BROWSER)
        self.relay.state = {"connected": False, "pairingState": "unpaired"}
        self.assertEqual(browse.status(), browse.NOT_PAIRED)

    def test_a_sleeping_relay_is_started_with_browses_own_command(self) -> None:
        def run(command: List[str], **_: Any) -> None:
            self.assertEqual(command, ["/bin/browse", "tabs"])
            browse.PORTS = (self.relay.port,)

        with mock.patch.object(browse, "PORTS", ()), mock.patch.object(
            browse, "_binary", lambda: "/bin/browse"
        ), mock.patch.object(browse.subprocess, "run", run):
            self.assertEqual(browse.status(), browse.READY)


class TabsTest(BrowseCase):
    def test_a_bot_is_given_its_own_tabs_and_the_lent_ones(self) -> None:
        self.assertEqual([tab["tab"] for tab in self.tool("browse_tab_list")["tabs"]], [MINE, LENT])
        self.assertEqual(self.tool("browse_snapshot", tab=OTHER)["code"], "no_tab")
        self.assertRefused("no_tab", browse_view.frame, self.path, self.home, OTHER)
        self.assertRefused("no_tab", browse_view.close, self.path, self.home, OTHER)
        self.assertEqual(self.relay.unkeyed, [])

    def test_a_new_tab_joins_the_bots_group_and_stays_open(self) -> None:
        self.assertEqual(self.tool("browse_navigate", url="https://a.example/")["tab"], 99)
        self.assertEqual(
            self.relay.sent("navigate"),
            [{"url": "https://a.example/", "group": "gots-default", "keepOpen": True}],
        )

    def test_only_web_addresses_are_opened(self) -> None:
        for url in ("file:///etc/passwd", "chrome://settings", "javascript:alert(1)", ""):
            self.assertEqual(self.tool("browse_navigate", url=url)["code"], "bad_address")
            self.assertRefused(
                "bad_address", browse_view.act, self.path, self.home, MINE, {"type": "go", "url": url}
            )
        self.assertEqual(self.relay.sent("navigate"), [])

    def test_the_relays_own_words_reach_the_bot(self) -> None:
        self.relay.fails["click"] = "Covered by a dialog."
        answer = self.tool("browse_click", tab=MINE, ref="e1")
        self.assertEqual(answer, {"error": "Covered by a dialog.", "code": "browse_failed"})


class TakeOverTest(BrowseCase):
    def test_a_held_tab_is_the_users_and_the_others_stay_the_bots(self) -> None:
        self.control(MINE, "human")
        for name in ("browse_snapshot", "browse_click", "browse_tab_close", "browse_handoff"):
            self.assertEqual(self.tool(name, tab=MINE, ref="e1", message="x")["code"], "browse_held", name)
        self.assertNotIn("error", self.tool("browse_click", tab=LENT, ref="e1") or {})

    def test_the_page_takes_the_phones_input_only_while_it_is_held(self) -> None:
        tap = {"type": "click", "x": 40, "y": 60}
        self.assertRefused("not_held", browse_view.act, self.path, self.home, MINE, tap)
        self.control(MINE, "human")
        answer = browse_view.act(self.path, self.home, MINE, tap)
        self.assertEqual(answer["field"], {"label": "Password", "multiline": False, "secret": True})
        self.assertEqual(self.relay.sent("click"), [{"tab": MINE, "x": 40.0, "y": 60.0}])

    def test_a_held_page_takes_the_phones_size_until_it_is_given_back(self) -> None:
        phone = {"type": "fit", "width": 390.4, "height": 9000}
        self.assertRefused("not_held", browse_view.act, self.path, self.home, MINE, phone)
        self.control(MINE, "human")
        browse_view.act(self.path, self.home, MINE, phone)
        browse_view.act(self.path, self.home, MINE, {"type": "fit", "width": 1440, "height": 840})
        self.control(MINE, "bot")
        self.assertEqual(
            [one["viewport"] for one in self.relay.sent("emulate")],
            [
                {"width": 390, "height": 2560, "mobile": True},
                {"width": 1440, "height": 840, "mobile": False},
                "reset",
            ],
        )

    def test_a_page_that_keeps_the_phones_size_is_still_given_back(self) -> None:
        self.tool("browse_handoff", tab=MINE, message="Sign in.")
        self.control(MINE, "human")
        self.relay.fails["emulate"] = "Chrome went away."
        self.assertEqual(self.control(MINE, "bot"), [CHAT])
        self.assertFalse(browse.any_held(self.home))

    def test_a_hold_that_cannot_be_read_is_a_hold(self) -> None:
        with mock.patch.object(browse, "notes", side_effect=OSError):
            self.assertTrue(browse.held(self.home, MINE))
            self.assertTrue(browse.any_held(self.home))

    def test_a_lent_tab_one_bots_user_holds_is_held_for_every_bot(self) -> None:
        self.control(LENT, "human")
        self.assertTrue(browse.held(self.ada, LENT))
        self.assertTrue(browse.any_held(self.ada))

    def test_a_lent_tab_given_back_on_another_bots_screen_is_free_for_both(self) -> None:
        self.tool("browse_handoff", tab=LENT, message="Sign in.")
        self.control(LENT, "human")
        self.assertEqual(browse_view.control(db_path(self.ada), self.ada, LENT, "bot")["resumed"], [CHAT])
        self.assertFalse(browse.held(self.home, LENT))
        self.assertFalse(browse.any_held(self.ada))
        self.assertEqual(self.queued(), ["I’m done in “Mail”. Carry on."])

    def test_a_waiting_chat_is_sent_on_as_its_own_bots(self) -> None:
        browse.wait(self.ada, LENT, "gots-ada", "Sign in.")
        self.assertIsNone(self.row(LENT)["waiting"])
        self.assertEqual(self.control(LENT, "bot"), ["gots-ada"])
        self.assertEqual(self.queued("gots-ada"), [])
        there = outbox.read(db_path(self.ada), "gots-ada")["items"]
        self.assertEqual([item["text"] for item in there], ["I’m done in “Mail”. Carry on."])
        self.assertEqual(self.watched[-1][:2], ("gots-ada", "ada"))

    def test_a_tab_is_given_back_even_when_it_is_gone(self) -> None:
        self.control(MINE, "human")
        self.relay.tabs = []
        self.control(MINE, "bot")
        self.assertFalse(browse.any_held(self.home))

    def test_browses_own_mcp_tools_wait_while_a_tab_is_held(self) -> None:
        self.assertIsNone(browse_tools.before_tool("mcp_browse_click"))
        self.control(MINE, "human")
        self.assertEqual(browse_tools.before_tool("mcp_browse_click")["code"], "browse_held")

    def test_a_chat_stopped_by_a_hold_is_sent_on_when_it_ends(self) -> None:
        self.control(MINE, "human")
        self.tool("browse_click", tab=MINE, ref="e1")
        self.tool("browse_click", tab=MINE, ref="e1")
        self.assertEqual(self.control(MINE, "bot"), [CHAT])
        self.assertEqual(self.queued(), ["I’m done in “Shop”. Carry on."])
        self.assertEqual(self.control(MINE, "bot"), [])


class HandOffTest(BrowseCase):
    def test_a_stuck_bot_tells_the_user_and_hears_when_they_are_done(self) -> None:
        self.assertTrue(self.tool("browse_handoff", tab=MINE, message="Sign in  to Shop.")["waiting"])
        self.assertEqual(self.pushed, [("question", CHAT, "Sign in to Shop.")])
        rows = browse_view.state(self.path, self.home)["tabs"]
        self.assertEqual((rows[0]["tab"], rows[0]["waiting"]["message"]), (MINE, "Sign in to Shop."))
        self.assertEqual(rows[0]["waiting"]["session"], CHAT)
        # A look at the page is not the bot moving on.
        self.tool("browse_snapshot", tab=MINE)
        self.control(MINE, "human")
        self.assertEqual(self.row(MINE)["waiting"]["message"], "Sign in to Shop.")
        self.assertEqual(self.control(MINE, "bot"), [CHAT])
        self.assertEqual(self.queued(), ["I’m done in “Shop”. Carry on."])
        self.assertIsNone(self.row(MINE)["waiting"])

    def test_the_ask_is_settled_once_the_bot_acts_there_again(self) -> None:
        self.tool("browse_handoff", tab=MINE, message="Sign in.")
        self.tool("browse_click", tab=MINE, ref="e1")
        self.assertIsNone(self.row(MINE)["waiting"])
        self.assertEqual(self.control(MINE, "bot"), [])

    def test_two_chats_stuck_in_one_tab_both_hear(self) -> None:
        self.tool("browse_handoff", tab=MINE, message="Sign in.")
        self.tool("browse_handoff", session="gots-chat-2", tab=MINE, message="Enter the code.")
        self.assertEqual(self.row(MINE)["waiting"]["message"], "Enter the code.")
        self.assertEqual(sorted(self.control(MINE, "bot")), [CHAT, "gots-chat-2"])

    def test_closing_a_tab_sends_on_the_chat_stuck_in_it(self) -> None:
        self.tool("browse_handoff", tab=MINE, message="Sign in.")
        browse_view.close(self.path, self.home, MINE)
        self.assertEqual(self.queued(), ["“Shop” is closed. Carry on without it."])
        self.assertEqual(browse.notes(self.home), {})

    def test_a_chat_that_closes_a_tab_itself_is_not_told_so(self) -> None:
        self.tool("browse_handoff", session="gots-chat-2", tab=MINE, message="Sign in.")
        self.tool("browse_handoff", tab=MINE, message="Enter the code.")
        self.assertEqual(self.tool("browse_tab_close", tab=MINE), {"closed": MINE})
        self.assertEqual(self.queued(), [])
        self.assertEqual(self.queued("gots-chat-2"), ["“Shop” is closed. Carry on without it."])

    def test_a_chat_hears_that_its_tab_is_gone(self) -> None:
        self.tool("browse_handoff", tab=MINE, message="Sign in.")
        self.relay.tabs = []
        self.assertEqual(self.control(MINE, "bot"), [CHAT])
        self.assertEqual(self.queued(), ["That tab isn’t there any more. Carry on without it."])

    def test_a_run_that_is_no_chat_cannot_wait_for_the_user(self) -> None:
        answer = self.tool("browse_handoff", session="cron-1", tab=MINE, message="Sign in.")
        self.assertEqual(answer["code"], "no_chat")
        self.assertEqual(self.pushed, [])


class FrameTest(BrowseCase):
    def test_a_picture_already_seen_is_not_sent_again(self) -> None:
        first = browse_view.frame(self.path, self.home, str(MINE))
        self.assertEqual((first["image"], first["width"], first["title"]), (JPEG, 1265, "Shop"))
        again = browse_view.frame(self.path, self.home, MINE, first["id"])
        self.assertEqual((again["image"], again["id"]), (None, first["id"]))

    def test_a_sharp_picture_is_still_measured_in_the_pages_own_pixels(self) -> None:
        self.relay.picture = {"width": 780, "height": 1520, "scale": 2.0}
        drawn = browse_view.frame(self.path, self.home, MINE)
        self.assertEqual((drawn["width"], drawn["height"]), (390, 760))


class WatchTest(BrowseCase):
    """A phone watching a chat draws the tab that chat is at work in, named by the chat alone."""

    def drawn_for(self, chat: str = CHAT) -> int:
        return browse_view.frame(self.path, self.home, None, None, chat)["tab"]

    def test_the_tab_a_chat_works_in_is_the_one_drawn_for_it(self) -> None:
        self.tool("browse_snapshot", tab=MINE)
        self.assertEqual(self.drawn_for(), MINE)
        self.tool("browse_click", tab=LENT, ref="e1")
        self.assertEqual(self.drawn_for(), LENT)
        self.tool("browse_snapshot", tab=MINE)
        self.assertEqual(self.drawn_for(), MINE)

    def test_a_tab_the_bot_opens_is_drawn_once_it_is_open(self) -> None:
        self.relay.tabs.append({"tab": 99, "url": "https://new.example/", "title": "New", "group": "gots-default"})
        self.tool("browse_navigate", url="https://new.example/")
        self.assertEqual(self.drawn_for(), 99)

    def test_a_chat_that_used_no_tab_has_none_to_draw(self) -> None:
        self.tool("browse_snapshot", tab=MINE)
        self.assertRefused("no_tab", self.drawn_for, "gots-chat-2")

    def test_a_run_that_is_no_chat_is_not_watched(self) -> None:
        self.tool("browse_snapshot", session="routine-1", tab=MINE)
        self.assertRefused("no_tab", self.drawn_for, "routine-1")

    def test_another_bots_chat_of_the_same_name_is_not_this_ones(self) -> None:
        self.tool("browse_snapshot", tab=LENT)
        self.assertRefused("no_tab", browse_view.frame, db_path(self.ada), self.ada, None, None, CHAT)

    def test_handing_a_tab_back_keeps_it_the_chats_and_closing_it_does_not(self) -> None:
        self.tool("browse_snapshot", tab=MINE)
        self.control(MINE, "human")
        self.control(MINE, "bot")
        self.assertEqual(self.drawn_for(), MINE)
        browse_view.close(self.path, self.home, MINE)
        self.assertRefused("no_tab", self.drawn_for)

    def test_a_bot_clicking_through_one_tab_writes_once(self) -> None:
        self.tool("browse_snapshot", tab=MINE)
        with mock.patch.object(browse, "_change") as change:
            for _ in range(3):
                self.tool("browse_click", tab=MINE, ref="e1")
        self.assertEqual(change.call_count, 0)


if __name__ == "__main__":
    unittest.main()
