"""The sign-in page's own script, drawn by a real Chromium over faked answers.

Skips where there is no Playwright or no Chromium. ``GOTS_SIGNIN_SHOTS`` names a folder to leave a
screenshot of the page in, light and dark, at a phone's width.
"""

from __future__ import annotations

import json
import os
import unittest
import urllib.parse
from pathlib import Path

from plugin import browser as browsers

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None

CHROMIUM = browsers.chromium_executable()
HOST = "https://host.example"
PAGE = "/hermes/dashboard-plugins/gots/signin.html"
GRANT = "/hermes/api/plugins/gots/signin/grant"
ASKED = {
    "return_to": "https://app.hermesgots.dev/link/return",
    "state": "s" * 43,
    "challenge": "c" * 43,
}
QUERY = urllib.parse.urlencode(ASKED)
SOURCE = Path(__file__).resolve().parents[1] / "dashboard" / "signin.html"


@unittest.skipUnless(sync_playwright and CHROMIUM, "no Playwright or no Chromium on this machine")
class SignInPageTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        playwright = sync_playwright().start()
        cls.addClassCleanup(playwright.stop)
        cls.browser = playwright.chromium.launch(executable_path=CHROMIUM)
        cls.addClassCleanup(cls.browser.close)

    def setUp(self) -> None:
        self.check = (200, dict(ASKED))
        self.grant: tuple | None = None
        self.location = ASKED["return_to"] + "#code=abc"
        self.asked: list = []
        self.page = self.browser.new_page(viewport={"width": 390, "height": 700})
        self.addCleanup(self.page.close)
        self.page.route("**/*", self.answer)

    def answer(self, route) -> None:
        request = route.request
        url = urllib.parse.urlsplit(request.url)
        if url.path == GRANT:
            self.asked.append((request.method, url.query, request.post_data))
            status, body = self.check
            if request.method == "POST":
                status, body = self.grant or (200, {"location": self.location})
            if isinstance(body, str):
                route.fulfill(status=status, content_type="text/html", body=body)
            else:
                route.fulfill(status=status, json=body)
        elif url.path == PAGE:
            route.fulfill(content_type="text/html", body=SOURCE.read_text(encoding="utf-8"))
        elif url.netloc == "evil.example":
            frame = f'<iframe src="{HOST}{PAGE}?{QUERY}"></iframe>'
            route.fulfill(content_type="text/html", body=frame)
        else:
            route.fulfill(content_type="text/html", body="<!doctype html>")

    def open(self, query: str = QUERY) -> None:
        self.page.goto(f"{HOST}{PAGE}?{query}")
        self.page.wait_for_load_state("networkidle")

    def test_the_page_names_where_the_code_goes_and_waits_for_the_press(self) -> None:
        self.open()

        self.assertEqual(self.page.inner_text("#return-to"), ASKED["return_to"])
        self.assertEqual(self.asked, [("GET", QUERY, None)])
        with self.page.expect_navigation():
            self.page.click("#link")
        self.assertEqual(self.page.url, self.location)
        method, _, body = self.asked[1]
        self.assertEqual((method, json.loads(body)), ("POST", ASKED))

    def test_the_code_goes_only_where_the_page_says(self) -> None:
        """The server and the page read a repeated value differently, so the page posts what was
        checked and shown, whatever its own address holds."""
        other = urllib.parse.urlencode(
            {"return_to": "gots://link", "state": "o" * 43, "challenge": "o" * 43}
        )
        self.open(f"{other}&{QUERY}")

        self.assertEqual(self.page.inner_text("#return-to"), ASKED["return_to"])
        with self.page.expect_navigation():
            self.page.click("#link")
        self.assertEqual(json.loads(self.asked[1][2]), ASKED)

    def test_a_failure_the_plugin_did_not_word_is_not_shown_raw(self) -> None:
        for answer in (
            (500, "<h1>Internal Server Error</h1>"),
            (403, {"detail": "Cross-origin request refused"}),
            (502, {"error": "bad_gateway"}),
            (200, "<html>"),
        ):
            with self.subTest(answer=answer):
                self.check = answer
                self.open()

                self.assertEqual(
                    self.page.inner_text("#status"), "Couldn’t link. Reload and try again."
                )

    def test_a_failed_press_says_what_the_plugin_says_or_to_reload(self) -> None:
        for answer, said in (
            ((409, {"error": {"message": "Run the link first.", "code": "no_address"}}),
             "Run the link first."),
            ((500, "boom"), "Couldn’t link. Reload and try again."),
        ):
            with self.subTest(said):
                self.grant = answer
                self.open()
                self.page.click("#link")
                self.page.wait_for_selector("#status:not(:empty)")

                self.assertEqual(self.page.inner_text("#status"), said)

    def test_a_refused_return_address_gets_no_button(self) -> None:
        self.check = (400, {"error": {"message": "No.", "code": "return_not_allowed"}})
        self.open()

        self.assertFalse(self.page.is_visible("#link"))
        self.assertFalse(self.page.is_visible("#destination"))
        self.assertEqual(self.page.inner_text("#status"), "No.")

    def test_a_person_not_signed_in_goes_to_sign_in_and_comes_back(self) -> None:
        self.check = (401, {"detail": "Unauthorized"})
        self.open()
        self.page.wait_for_url("**/hermes/login?*")

        query = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(self.page.url).query))
        self.assertEqual(query, {"next": f"{PAGE}?{QUERY}"})

    def test_a_framed_page_shows_no_button_and_asks_nothing(self) -> None:
        self.page.goto("https://evil.example/")
        self.page.wait_for_load_state("networkidle")
        framed = self.page.frames[1]
        framed.wait_for_selector("#status:not(:empty)")

        self.assertFalse(framed.is_visible("#link"))
        self.assertEqual(self.asked, [])

    @unittest.skipUnless(os.environ.get("GOTS_SIGNIN_SHOTS"), "no folder to draw into")
    def test_the_page_in_light_and_dark_at_a_phones_width(self) -> None:
        folder = Path(os.environ["GOTS_SIGNIN_SHOTS"])
        folder.mkdir(parents=True, exist_ok=True)
        for scheme in ("light", "dark"):
            self.page.emulate_media(color_scheme=scheme)
            self.open()
            self.page.screenshot(path=str(folder / f"signin-{scheme}-390.png"))
            box = self.page.locator("#link").bounding_box()
            self.assertGreaterEqual(box["height"], 44)


if __name__ == "__main__":
    unittest.main()
