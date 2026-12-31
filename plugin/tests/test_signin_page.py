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
        self.check = (200, {"return_to": ASKED["return_to"]})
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
                body = {"location": self.location}
            route.fulfill(status=status, json=body)
        elif url.path == PAGE:
            route.fulfill(content_type="text/html", body=SOURCE.read_text(encoding="utf-8"))
        elif url.netloc == "evil.example":
            frame = f'<iframe src="{HOST}{PAGE}?{QUERY}"></iframe>'
            route.fulfill(content_type="text/html", body=frame)
        else:
            route.fulfill(content_type="text/html", body="<!doctype html>")

    def open(self) -> None:
        self.page.goto(f"{HOST}{PAGE}?{QUERY}")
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
