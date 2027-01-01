"""The sign-in page's own script, drawn by a real Chromium over faked answers.

Skips where there is no Playwright or no Chromium. ``GOTS_SIGNIN_SHOTS`` names a folder to leave
screenshots of its states in, light and dark, at three widths.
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
DASHBOARD = Path(__file__).resolve().parents[1] / "dashboard"
SOURCE = DASHBOARD / "signin.html"
ASSETS = {"signin-threads.js": "application/javascript", "figtree-latin.woff2": "font/woff2"}
LOGIN = "/hermes/login"
NATIVE = {**ASKED, "return_to": "gots://link"}
NATIVE_LOCATION = "gots://link?code=abc"
# Hermes's login page signs in by fetch and then sends the browser on by script, and its other
# sign-ins are links through another site.
LOGIN_PAGE = """<!doctype html>
<button id="password">Sign in</button>
<a id="provider" href="https://idp.example/authorize">Sign in with a provider</a>
<script>
  document.getElementById('password').onclick = async () => {
    await fetch('password-login', { method: 'POST' })
    location.assign(new URLSearchParams(location.search).get('next'))
  }
</script>"""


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
        self.assets_missing = False
        self.asked: list = []
        self.launched: list = []
        self.signed_in_at = f"{HOST}{PAGE}?{QUERY}"
        context = self.browser.new_context(viewport={"width": 390, "height": 700})
        self.addCleanup(context.close)
        context.route("**/*", self.answer)
        self.page = context.new_page()
        self.watch(self.page)

    def watch(self, page) -> None:
        """Every ``gots://`` address a page tries to open, allowed by the browser or not."""
        watching = page.context.new_cdp_session(page)
        watching.send("Page.enable")
        watching.on(
            "Page.frameRequestedNavigation",
            lambda asked: self.launched.append(asked["url"])
            if asked["url"].startswith("gots:") else None,
        )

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
        elif (name := url.path.rpartition("/")[2]) in ASSETS and not self.assets_missing:
            route.fulfill(content_type=ASSETS[name], body=(DASHBOARD / name).read_bytes())
        elif url.path == LOGIN:
            route.fulfill(content_type="text/html", body=LOGIN_PAGE)
        elif url.netloc == "idp.example":
            route.fulfill(status=302, headers={"Location": self.signed_in_at})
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

        self.assertEqual(self.page.inner_text("#return-to"), "app.hermesgots.dev")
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

        self.assertEqual(self.page.inner_text("#return-to"), "app.hermesgots.dev")
        with self.page.expect_navigation():
            self.page.click("#link")
        self.assertEqual(json.loads(self.asked[1][2]), ASKED)

    def test_a_return_to_the_apps_is_named_in_words(self) -> None:
        self.native("never")
        self.check[1]["host"] = "http://host.example:9322"
        self.open()

        self.assertNotIn("gots:", self.page.inner_text("#card"))
        self.assertIn("this device", self.page.inner_text("#return-to"))
        self.assertEqual(self.page.inner_text("#host"), "host.example:9322")

    def test_the_host_named_is_the_one_the_browser_is_on(self) -> None:
        """The typed address comes with the link, so a link could name another host."""
        self.native("never")
        self.check[1]["host"] = "https://bank.example"
        self.open()

        self.assertEqual(self.page.inner_text("#host"), "host.example")

    def test_a_return_over_plain_http_says_so(self) -> None:
        self.check = (200, {**ASKED, "return_to": "http://localhost:5173/link/return"})
        self.open()

        self.assertEqual(self.page.inner_text("#return-to"), "http://localhost:5173")

    def test_the_page_links_without_its_drawing_or_its_font(self) -> None:
        self.assets_missing = True
        self.open()

        with self.page.expect_navigation():
            self.page.click("#link")
        self.assertEqual(self.page.url, self.location)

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
            ((409, {"error": {"message": "Run `hermes gots link`, then try again."}}),
             "Run hermes gots link, then try again."),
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

    def posted(self) -> list:
        return [json.loads(body) for method, _, body in self.asked if method == "POST"]

    def native(self, skip: str = "after_login") -> None:
        """The host answers for a return to the apps, as it does a password session."""
        self.check = (200, {**NATIVE, "skip": skip})
        self.location = NATIVE_LOCATION

    def sign_in(self, how: str = "#password") -> None:
        next_page = urllib.parse.quote(f"{PAGE}?{QUERY}", safe="")
        self.page.goto(f"{HOST}{LOGIN}?next={next_page}")
        self.page.click(how)
        self.page.wait_for_url(f"**{PAGE}?*", wait_until="commit")
        self.settle()

    def settle(self) -> None:
        self.page.wait_for_load_state("networkidle")
        self.page.wait_for_timeout(300)

    def assert_waits_for_the_press(self) -> None:
        self.assertEqual((self.posted(), self.launched), ([], []))
        self.assertTrue(self.page.is_visible("#link"))
        self.assertTrue(self.page.is_visible("#destination"))

    def test_a_web_return_goes_without_a_press(self) -> None:
        self.check = (200, {**ASKED, "host": "https://host.example:8642", "skip": "always"})

        self.page.goto(f"{HOST}{PAGE}?{QUERY}")
        self.page.wait_for_url(self.location)

        self.assertEqual(self.posted(), [{**ASKED, "host": "https://host.example:8642"}])

    def test_the_apps_get_the_code_without_a_press_once_the_password_is_typed(self) -> None:
        self.native()

        self.sign_in()

        self.assertEqual((self.posted(), self.launched), ([NATIVE], [NATIVE_LOCATION]))
        self.assertFalse(self.page.is_visible("#link"))

    def test_open_gots_goes_to_the_same_place_and_makes_no_second_code(self) -> None:
        self.native()
        self.sign_in()

        self.assertTrue(self.page.is_visible("#open"))
        # Headless Chromium takes no more input once a page has asked for another app, so the
        # button's own click is sent.
        self.page.dispatch_event("#open", "click")
        self.settle()

        self.assertEqual(self.launched, [NATIVE_LOCATION] * 2)
        self.assertEqual(len(self.posted()), 1)
        self.assertGreaterEqual(self.page.locator("#open").bounding_box()["height"], 44)

    def test_a_press_for_the_apps_leaves_open_gots_in_place_of_link(self) -> None:
        self.native("never")
        self.open()

        self.page.click("#link")
        self.settle()

        self.assertEqual((len(self.posted()), self.launched), (1, [NATIVE_LOCATION]))
        self.assertTrue(self.page.is_visible("#open"))
        self.assertFalse(self.page.is_visible("#link"))

    def test_a_page_opened_while_signed_in_keeps_the_press(self) -> None:
        self.native()

        self.open()

        self.assert_waits_for_the_press()

    def test_a_session_the_host_does_not_trust_keeps_the_press(self) -> None:
        self.native("never")

        self.sign_in()

        self.assert_waits_for_the_press()

    def test_a_sign_in_through_another_site_keeps_the_press(self) -> None:
        self.native()

        self.sign_in("#provider")

        self.assert_waits_for_the_press()

    def test_a_forged_referrer_keeps_the_press(self) -> None:
        """What another app can try when it opens the page: naming the login page as referrer."""
        self.native()

        self.page.goto(f"{HOST}{PAGE}?{QUERY}", referer=f"{HOST}{LOGIN}?next=x")
        self.settle()

        self.assertIn(LOGIN, self.page.evaluate("document.referrer"), "the forgery reached the page")
        self.assert_waits_for_the_press()

    def test_another_site_moving_a_login_page_along_keeps_the_press(self) -> None:
        """What another site can try: open the login page, then send that window on itself."""
        self.native()
        self.page.goto("https://evil.example/plain")
        with self.page.context.expect_page() as opening:
            self.page.evaluate(f"window.held = window.open('{HOST}{LOGIN}?next=x')")
        opened = opening.value
        self.watch(opened)
        opened.wait_for_load_state("networkidle")

        self.page.evaluate(f"window.held.location = '{HOST}{PAGE}?{QUERY}'")
        opened.wait_for_url(f"**{PAGE}?*")
        self.page = opened
        self.settle()

        self.assert_waits_for_the_press()

    def test_a_page_come_back_to_keeps_the_press(self) -> None:
        self.native()
        self.sign_in()
        again = {
            "a reload": lambda: self.page.reload(),
            "back to the login page and forward": lambda: (
                self.page.go_back(), self.page.wait_for_url(f"**{LOGIN}?*"), self.page.go_forward()
            ),
            "back and forward": lambda: (
                self.page.goto(f"{HOST}/elsewhere"), self.page.go_back()
            ),
        }
        for name, come_back in again.items():
            with self.subTest(name):
                self.asked, self.launched = [], []

                come_back()
                self.settle()

                self.assertEqual((self.posted(), self.launched), ([], []))

    def test_a_browser_that_cannot_say_where_it_came_from_keeps_the_press(self) -> None:
        self.native()
        self.page.context.add_init_script(
            "Object.defineProperty(window, 'navigation', { value: undefined })"
        )

        self.sign_in()

        self.assert_waits_for_the_press()

    def test_a_refused_grant_without_a_press_says_why_and_offers_one(self) -> None:
        self.check = (200, {**ASKED, "skip": "always"})
        self.grant = (409, {"error": {"message": "Run the link first.", "code": "no_address"}})

        self.open()

        self.assertEqual(self.page.inner_text("#status"), "Run the link first.")
        self.assertTrue(self.page.is_visible("#link"))

    @unittest.skipUnless(os.environ.get("GOTS_SIGNIN_SHOTS"), "no folder to draw into")
    def test_each_state_in_light_and_dark_at_each_width(self) -> None:
        folder = Path(os.environ["GOTS_SIGNIN_SHOTS"])
        folder.mkdir(parents=True, exist_ok=True)
        refused = (409, {"error": {"message": "Run `hermes gots link` on this host, then try again."}})
        for width, height in ((390, 844), (834, 1112), (1440, 900)):
            self.page.set_viewport_size({"width": width, "height": height})
            for scheme in ("light", "dark"):
                self.page.emulate_media(color_scheme=scheme)
                for state in ("link", "failed", "open"):
                    self.native("never")
                    self.check[1]["host"] = "http://host.example:9322"
                    self.grant = refused if state == "failed" else None
                    self.open()
                    self.assertGreaterEqual(self.page.locator("#link").bounding_box()["height"], 44)
                    # Headless Chromium takes no more input once a page has asked for another app.
                    if state != "link":
                        self.page.dispatch_event("#link", "click")
                    shown = {"link": "#link", "failed": "#status", "open": "#open"}[state]
                    self.page.wait_for_selector(shown, state="visible")
                    self.page.wait_for_timeout(1500)
                    self.page.screenshot(path=str(folder / f"signin-{state}-{width}-{scheme}.png"))


if __name__ == "__main__":
    unittest.main()
