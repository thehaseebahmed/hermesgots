"""The Browser screen's routes (``plugin/browser_routes.py``), over a real browser.

What the screen relies on: the key opens the page, a frame needs the session's token and is a JPEG,
a tap moves the page, a bad action is refused in words, and a human holding the browser keeps the
bot's browser tools out until it is given back.
"""

from __future__ import annotations

import sys
import types
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import mock
from urllib.parse import urlsplit

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

from plugin import browser as browsers
from plugin import browser_gots, browser_routes, browser_sessions

from .test_browser_session import CHROMIUM, PAGE, wait_for


def temp_home() -> TemporaryDirectory:
    """A home the browser writes into.

    Chromium may still be letting go of its profile when a test ends, and a directory it is still
    touching a moment later must not fail a case that passed.
    """
    return TemporaryDirectory(ignore_cleanup_errors=True)


KEY = "test-key"


def build_app(home: Path):
    app = web.Application()

    def unauthorized(request):
        if request.headers.get("X-Key") != KEY:
            return web.json_response({"error": {"message": "Unauthorized"}}, status=401)
        return None

    def refuse(message: str, status: int):
        return web.json_response({"error": {"message": message}}, status=status)

    browser_routes.register(
        app,
        prefix="/api/plugins/gots",
        web=web,
        unauthorized=unauthorized,
        home=lambda: home,
        profile=lambda: None,
        refuse=refuse,
    )
    return app


@unittest.skipUnless(CHROMIUM, "no Chromium on this machine")
class RoutesTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.home = temp_home()
        self.patch = mock.patch.object(browsers, "chromium_executable", lambda *a, **k: CHROMIUM)
        self.patch.start()
        self.client = TestClient(TestServer(build_app(Path(self.home.name))))
        await self.client.start_server()

    async def asyncTearDown(self) -> None:
        await self.client.close()
        browsers.stop_all()
        self.patch.stop()
        self.home.cleanup()

    async def open_browser(self) -> dict:
        answer = await self.client.post("/api/plugins/gots/browser/open", headers={"X-Key": KEY})
        self.assertEqual(answer.status, 200, await answer.text())
        return await answer.json()

    async def test_the_state_needs_the_key(self) -> None:
        answer = await self.client.get("/api/plugins/gots/browser")
        self.assertEqual(answer.status, 401)

    async def test_opening_answers_the_page_and_a_frame_address(self) -> None:
        found = await self.open_browser()
        self.assertTrue(found["alive"])
        self.assertIn("/browser/frame?token=", found["frame_url"])
        self.assertEqual(found["control"], "bot")

    async def open_page(self):
        """Send the browser to the test page and answer it once the page has loaded, not painted."""
        session = browsers.existing(Path(self.home.name))
        session.act({"type": "go", "url": PAGE})
        self.assertTrue(wait_for(lambda: session.state()["url"].startswith("data:text/html")))
        self.assertTrue(
            wait_for(lambda: session.state()["title"].startswith("ready-")), "the page never loaded"
        )
        return session

    async def test_a_frame_is_a_jpeg_and_needs_its_token(self) -> None:
        found = await self.open_browser()
        session = await self.open_page()
        self.assertTrue(wait_for(lambda: session.frame()))
        where = urlsplit(found["frame_url"])
        drawn = await self.client.get(f"{where.path}?{where.query}")
        self.assertEqual(drawn.status, 200)
        self.assertEqual(drawn.content_type, "image/jpeg")
        self.assertEqual((await drawn.read())[:2], b"\xff\xd8")
        refused = await self.client.get("/api/plugins/gots/browser/frame?token=nonsense")
        self.assertEqual(refused.status, 403)

    async def test_a_tap_from_the_screen_lands_in_the_page(self) -> None:
        await self.open_browser()
        session = await self.open_page()
        answer = await self.client.post(
            "/api/plugins/gots/browser/input",
            headers={"X-Key": KEY},
            json={"action": {"type": "click", "x": 0.5, "y": 0.5}},
        )
        self.assertEqual(answer.status, 200, await answer.text())
        self.assertTrue(wait_for(lambda: session.state()["title"] == "hit"), "the tap never landed")

    async def test_a_tap_answers_the_field_it_landed_in(self) -> None:
        """The dialog the phone opens on a tap is this answer: the field, or nothing to type into."""
        await self.open_browser()
        await self.open_page()
        answer = await self.client.post(
            "/api/plugins/gots/browser/input",
            headers={"X-Key": KEY},
            json={"action": {"type": "click", "x": 0.5, "y": 0.02}},
        )
        self.assertEqual(answer.status, 200, await answer.text())
        found = await answer.json()
        self.assertEqual(found["object"], "gots.browser.input")
        self.assertEqual(found["focus"], {"label": "Email", "multiline": False})
        nothing = await self.client.post(
            "/api/plugins/gots/browser/input",
            headers={"X-Key": KEY},
            json={"action": {"type": "click", "x": 0.5, "y": 0.5}},
        )
        self.assertIsNone((await nothing.json())["focus"])

    async def test_a_tab_closes_from_its_session_row(self) -> None:
        """The row a reader closes in the profile's Browser tab closes that page in the browser."""
        await self.open_browser()
        session = browsers.existing(Path(self.home.name))
        session.asked("task-close", "", "")
        # A page the turn opened: the pump sees the target and ties it to that turn's row.
        session._send("Target.createTarget", {"url": PAGE})
        row = wait_for(
            lambda: (browser_sessions.find(Path(self.home.name), "task-close") or {}).get("target")
        )
        self.assertTrue(row, "the row never took the tab the turn opened")
        answer = await self.client.post(
            "/api/plugins/gots/browser/sessions/close",
            headers={"X-Key": KEY},
            json={"id": "task-close"},
        )
        self.assertEqual(answer.status, 200, await answer.text())
        found = await answer.json()
        self.assertEqual(found["object"], "gots.browser.session.close")
        self.assertTrue(found["closed"], "the page was there to close")
        self.assertIsNone(browser_sessions.find(Path(self.home.name), "task-close"))

    async def test_a_turn_that_reuses_the_live_tab_can_still_close_it(self) -> None:
        """A turn that finds a page open reuses it; its row still names the tab it works in."""
        await self.open_browser()
        session = browsers.existing(Path(self.home.name))
        session.asked("turn-reuse", "about:blank", "")
        # The pump learns of the page as it starts: the row takes it as soon as either path knows it.
        self.assertTrue(
            wait_for(
                lambda: (browser_sessions.find(Path(self.home.name), "turn-reuse") or {}).get("target")
            ),
            "the row took the page the turn found",
        )
        answer = await self.client.post(
            "/api/plugins/gots/browser/sessions/close",
            headers={"X-Key": KEY},
            json={"id": "turn-reuse"},
        )
        self.assertEqual(answer.status, 200, await answer.text())
        self.assertTrue((await answer.json())["closed"], "the page was there to close")
        self.assertIsNone(browser_sessions.find(Path(self.home.name), "turn-reuse"))
        self.assertTrue(wait_for(lambda: session.state()["alive"]), "the browser is still up")

    async def test_closing_a_session_nothing_knows_is_a_miss(self) -> None:
        await self.open_browser()
        answer = await self.client.post(
            "/api/plugins/gots/browser/sessions/close",
            headers={"X-Key": KEY},
            json={"id": "task-none"},
        )
        self.assertEqual(answer.status, 404, await answer.text())

    async def test_an_action_nothing_knows_is_refused(self) -> None:
        await self.open_browser()
        answer = await self.client.post(
            "/api/plugins/gots/browser/input",
            headers={"X-Key": KEY},
            json={"action": {"type": "teleport"}},
        )
        self.assertEqual(answer.status, 400)

    async def test_input_before_anything_is_open_is_a_conflict(self) -> None:
        answer = await self.client.post(
            "/api/plugins/gots/browser/input",
            headers={"X-Key": KEY},
            json={"action": {"type": "click", "x": 0.5, "y": 0.5}},
        )
        self.assertEqual(answer.status, 409)

    async def test_a_human_holding_it_keeps_the_bots_tools_out(self) -> None:
        with mock.patch.object(browser_gots, "_home", lambda: Path(self.home.name)), mock.patch.object(
            browser_gots, "ensure_setting", lambda *a, **k: False
        ):
            await self.open_browser()
            held = await self.client.post(
                "/api/plugins/gots/browser/control",
                headers={"X-Key": KEY},
                json={"control": "human"},
            )
            self.assertEqual((await held.json())["control"], "human")
            refused = browser_gots.before_tool("browser_exec")
            self.assertEqual(refused.get("action"), "block")
            given_back = await self.client.post(
                "/api/plugins/gots/browser/control",
                headers={"X-Key": KEY},
                json={"control": "bot"},
            )
            self.assertEqual((await given_back.json())["control"], "bot")
            self.assertIsNone(browser_gots.before_tool("browser_exec"))

    async def test_a_tool_that_cannot_drive_nothing_is_never_blocked(self) -> None:
        with mock.patch.object(browser_gots, "_home", lambda: Path(self.home.name)):
            self.assertIsNone(browser_gots.before_tool("read_file"))


class SessionsRouteTest(unittest.IsolatedAsyncioTestCase):
    """The list of sessions needs no browser: it is the record of the ones already opened."""

    async def asyncSetUp(self) -> None:
        self.tmp = temp_home()
        self.addCleanup(self.tmp.cleanup)
        self.home = Path(self.tmp.name)
        self.client = TestClient(TestServer(build_app(self.home)))
        await self.client.start_server()

    async def asyncTearDown(self) -> None:
        await self.client.close()

    async def test_the_sessions_need_the_key(self) -> None:
        answer = await self.client.get("/api/plugins/gots/browser/sessions")
        self.assertEqual(answer.status, 401)

    async def test_the_newest_session_stands_first(self) -> None:
        browser_sessions.record(self.home, "task-1", "https://example.com/", "Example", at=1_700_000_000)
        browser_sessions.record(self.home, "task-2", "https://example.com/two", at=1_700_000_060)
        answer = await self.client.get(
            "/api/plugins/gots/browser/sessions", headers={"X-Key": KEY}
        )
        self.assertEqual(answer.status, 200)
        found = await answer.json()
        self.assertEqual(found["object"], "gots.browser.sessions")
        self.assertEqual([row["id"] for row in found["sessions"]], ["task-2", "task-1"])
        self.assertEqual(found["sessions"][0]["url"], "https://example.com/two")

    async def test_a_host_that_has_opened_none_answers_an_empty_list(self) -> None:
        answer = await self.client.get(
            "/api/plugins/gots/browser/sessions", headers={"X-Key": KEY}
        )
        self.assertEqual(await answer.json(), {"object": "gots.browser.sessions", "sessions": []})
