"""A Hermes sign-in links the host, on Hermes's own Webapp and API server.

Skips where Hermes is not installed, as in the plugin's CI suite. Run it with Hermes's interpreter:
``PYTHONPATH=<hermes>:. <hermes>/.venv/bin/python -m unittest plugin.tests.test_signin_webapp -v``.
"""

from __future__ import annotations

import base64
import hashlib
import importlib.util
import json
import os
import secrets
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.parse
from pathlib import Path

from plugin import signin
from plugin.tests.signin_host import API_KEY, APP_ORIGIN, HOST_URL, PASSWORD, free_port

HERMES = importlib.util.find_spec("hermes_cli") is not None
PAGE = "/dashboard-plugins/gots/signin.html"
GRANT = "/api/plugins/gots/signin/grant"
TRADE = "/api/plugins/gots/signin/trade"
WEBAPP = "/api/plugins/gots/signin/webapp"
RETURN = f"{APP_ORIGIN}/link/return"


def new_secret() -> tuple[str, str]:
    secret = secrets.token_urlsafe(32)
    digest = hashlib.sha256(secret.encode("ascii")).digest()
    return secret, base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")


class Host:
    """The two servers in a process of their own, and everything that process logged."""

    def __init__(
        self, profile: str = "default", isolation: str = "in_process",
        root_isolation: str | None = None,
    ) -> None:
        self.folder = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.root = Path(self.folder.name)
        self.home = self.root if profile == "default" else self.root / "profiles" / profile
        self.output = self.root / "output.log"
        env = {
            "PATH": os.environ["PATH"],
            "HOME": str(self.root),
            "PYTHONPATH": os.pathsep.join(path for path in sys.path if path),
            "PYTHONUNBUFFERED": "1",
            "PYTHONDONTWRITEBYTECODE": "1",
        }
        with self.output.open("w") as output:
            self.process = subprocess.Popen(
                [sys.executable, "-m", "plugin.tests.signin_host", str(self.root), profile,
                 isolation, root_isolation or isolation],
                env=env, stdout=subprocess.PIPE, stderr=output, text=True,
            )
        line = self.process.stdout.readline()
        while line and not line.startswith('{"web"'):
            line = self.process.stdout.readline()
        if not line:
            raise AssertionError(f"the host did not start:\n{self.output.read_text()[-4000:]}")
        addresses = json.loads(line)
        self.clients: list = []
        self.web, self.api = addresses["web"], addresses["api"]

    def close(self) -> None:
        for client in self.clients:
            client.close()
        self.process.kill()
        self.process.wait()
        self.process.stdout.close()
        self.folder.cleanup()

    def codes(self) -> list:
        return list(self.root.rglob("plugin-data/gots/signin/*"))

    def logs(self) -> str:
        files = [self.output, *self.root.rglob("*.log")]
        return "\n".join(path.read_text(errors="replace") for path in files)


class Browser:
    """A browser as Hermes sees one: its cookies, its own Origin and one loopback address."""

    def __init__(self, host: Host, address: str = "127.0.0.1") -> None:
        import httpx

        self.host = host
        self.http = httpx.Client(
            base_url=host.web, transport=httpx.HTTPTransport(local_address=address), timeout=30
        )
        host.clients.append(self.http)
        self.secret, self.challenge = new_secret()
        self.state = secrets.token_urlsafe(32)

    def values(self, **over) -> dict:
        return {"return_to": RETURN, "state": self.state, "challenge": self.challenge, **over}

    def page(self) -> str:
        return f"{PAGE}?{urllib.parse.urlencode(self.values())}"

    def password(self, password: str):
        return self.http.post(
            "/auth/password-login",
            json={"provider": "basic", "username": "admin", "password": password,
                  "next": self.page()},
            headers={"Origin": self.host.web},
        )

    def redirect_sign_in(self):
        return self.http.get(
            "/auth/login", params={"provider": "stub", "next": self.page()}, follow_redirects=True
        )

    def check(self, **over):
        return self.http.get(GRANT, params=self.values(**over))

    def grant(self, origin: str | None = None, query: str = "", **over):
        return self.http.post(
            GRANT + query, json=self.values(**over), headers={"Origin": origin or self.host.web}
        )

    def trade(self, location: str, origin: str = APP_ORIGIN):
        import httpx

        values = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(location).fragment))
        return values["code"], httpx.post(
            self.host.api + TRADE,
            json={"code": values["code"], "secret": self.secret},
            headers={"Origin": origin},
        )


@unittest.skipUnless(HERMES, "Hermes is not installed")
class SignInContract:
    """What a person signing in meets, whichever way Hermes runs the plugin."""

    isolation = "in_process"

    @classmethod
    def setUpClass(cls) -> None:
        cls.host = Host(isolation=cls.isolation)
        cls.addClassCleanup(cls.host.close)

    def assert_logs_hold_no(self, *values: str) -> None:
        logs = self.host.logs()
        self.assertIn(GRANT, logs, "the requests are in the captured logs")
        for value in values:
            self.assertNotIn(value, logs)

    def test_a_password_sign_in_links_the_host(self) -> None:
        browser = Browser(self.host, "127.0.0.2")
        page = browser.http.get(browser.page())
        self.assertEqual(page.status_code, 200)
        self.assertEqual(browser.check().status_code, 401)
        self.assertEqual(browser.grant().status_code, 401)

        self.assertEqual(browser.password("wrong-password-1").status_code, 401)
        self.assertEqual(browser.grant().status_code, 401)
        self.assertEqual(self.host.codes(), [])

        signed_in = browser.password(PASSWORD)
        self.assertEqual(signed_in.status_code, 200)
        self.assertTrue(signed_in.json()["next"].startswith(PAGE))
        checked = browser.check()
        self.assertEqual((checked.status_code, checked.json()), (200, {"return_to": RETURN}))
        self.assertEqual(self.host.codes(), [], "looking saves no code")

        self.assertEqual(browser.grant(origin="https://evil.example").status_code, 403)
        refused = browser.grant(return_to="https://evil.example/link/return")
        self.assertEqual(refused.status_code, 400)
        self.assertEqual(refused.json()["error"]["code"], "return_not_allowed")
        self.assertEqual(self.host.codes(), [])

        granted = browser.grant()
        self.assertEqual(granted.status_code, 200)
        self.assertEqual(granted.headers["cache-control"], "no-store")
        location = granted.json()["location"]
        self.assertEqual(location.partition("#")[0], RETURN)
        values = dict(urllib.parse.parse_qsl(location.partition("#")[2]))
        self.assertEqual((values["state"], values["url"]), (browser.state, HOST_URL))

        code = self.redeem(browser, location)
        self.assert_logs_hold_no(
            PASSWORD, "wrong-password-1", code, browser.secret, API_KEY
        )

    def test_a_redirect_sign_in_links_the_host(self) -> None:
        browser = Browser(self.host)
        landed = browser.redirect_sign_in()
        self.assertEqual((landed.status_code, landed.url.path), (200, PAGE))
        landed_with = dict(urllib.parse.parse_qsl(landed.url.query.decode()))
        self.assertEqual(landed_with, browser.values())

        granted = browser.grant()
        self.assertEqual(granted.status_code, 200)
        code = self.redeem(browser, granted.json()["location"])

        self.assert_logs_hold_no(code, browser.secret, API_KEY)

    def test_a_request_that_selects_a_profile_gets_no_code(self) -> None:
        browser = Browser(self.host)
        browser.redirect_sign_in()
        before = self.host.codes()

        self.assertIn(browser.grant(query="?profile=default").status_code, (403, 404))
        self.assertEqual(self.host.codes(), before)

    def test_wrong_passwords_are_limited_and_give_no_code(self) -> None:
        browser = Browser(self.host, "127.0.0.3")
        before = self.host.codes()
        statuses = [browser.password("wrong-password-2").status_code for _ in range(11)]

        self.assertEqual(statuses, [401] * 10 + [429])
        self.assertEqual(browser.password(PASSWORD).status_code, 429)
        self.assertEqual(browser.grant().status_code, 401)
        self.assertEqual(self.host.codes(), before)
        self.assert_logs_hold_no("wrong-password-2", PASSWORD)


class InProcessSignInTest(SignInContract, unittest.TestCase):
    def redeem(self, browser: Browser, location: str) -> str:
        code, traded = browser.trade(location)
        self.assertEqual(traded.status_code, 200)
        self.assertEqual(traded.json(), {"key": API_KEY})
        self.assertEqual(traded.headers["cache-control"], "no-store")
        self.assertEqual(traded.headers["access-control-allow-origin"], APP_ORIGIN)
        self.assertEqual(browser.trade(location)[1].status_code, 403)
        return code

    def test_the_trade_route_refuses_another_site_and_has_no_profile_address(self) -> None:
        import httpx

        other = httpx.post(self.host.api + TRADE, json={}, headers={"Origin": "https://evil.example"})
        self.assertEqual(other.status_code, 403)
        mirrored = TRADE.replace("/signin", "/p/alpha/signin")
        self.assertIn(httpx.post(self.host.api + mirrored, json={}).status_code, (404, 405))

    def test_the_api_server_names_the_webapp_to_sign_in_on(self) -> None:
        import httpx
        import yaml

        config = self.host.home / "config.yaml"
        before = config.read_text()
        self.addCleanup(config.write_text, before)

        def ask(**webapp) -> dict:
            if webapp:
                changed = yaml.safe_load(before)
                changed["webapp"].update(webapp)
                config.write_text(yaml.safe_dump(changed))
                time.sleep(signin.WEBAPP_SECONDS + 0.5)
            answer = httpx.get(self.host.api + WEBAPP, headers={"Origin": APP_ORIGIN}, timeout=30)
            self.assertEqual(answer.status_code, 200)
            self.assertEqual(answer.headers["access-control-allow-origin"], APP_ORIGIN)
            return answer.json()

        found = ask()
        self.assertEqual(found, {"url": self.host.web})
        login = httpx.get(f"{found['url']}/login", params={"next": PAGE})
        self.assertEqual(login.status_code, 200)

        public = "https://hermes.example"
        self.assertEqual(ask(public_url=public), {"url": public})
        self.assertEqual(ask(host="127.0.0.1"), {"reason": "webapp_off"})
        self.assertEqual(ask(port=free_port()), {"reason": "webapp_unreachable"})

    def test_the_hermes_dashboard_gets_no_tab_and_no_load_error(self) -> None:
        browser = Browser(self.host)
        browser.redirect_sign_in()
        listed = browser.http.get("/api/dashboard/plugins").json()
        manifest = next(one for one in listed if one["name"] == "gots")

        self.assertTrue(manifest["tab"]["hidden"])
        self.assertTrue(manifest["has_api"])
        entry = browser.http.get(f"/dashboard-plugins/gots/{manifest['entry']}")
        self.assertEqual(entry.status_code, 200)


class HostIsolationSignInTest(SignInContract, unittest.TestCase):
    isolation = "host"

    def redeem(self, browser: Browser, location: str) -> str:
        # Hermes loads none of the plugin's API server half in this mode, which needs
        # register_platform_handler, so the code the plugin host saved is taken from the store.
        values = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(location).fragment))
        self.assertTrue(signin.take_code(self.host.home, values["code"], browser.secret))
        return values["code"]

    def test_the_plugin_ran_in_a_host_of_its_own(self) -> None:
        self.assertIn("Mounted plugin API routes via the plugin host", self.host.logs())


@unittest.skipUnless(HERMES, "Hermes is not installed")
class NamedProfileWebappTest(unittest.TestCase):
    def refuses(self, isolation: str, root_isolation: str = "in_process") -> None:
        host = Host(profile="alpha", isolation=isolation, root_isolation=root_isolation)
        self.addCleanup(host.close)
        browser = Browser(host)
        self.assertEqual(browser.redirect_sign_in().url.path, PAGE)

        for query in ("", "?profile=default"):
            status = browser.grant(query=query).status_code
            self.assertIn(status, (401, 403, 404), query)
        self.assertEqual(host.codes(), [])

    def test_a_named_profile_webapp_gives_no_code(self) -> None:
        self.refuses("in_process")

    def test_a_named_profile_webapp_with_a_plugin_host_gives_no_code(self) -> None:
        self.refuses("host")


if __name__ == "__main__":
    unittest.main()
