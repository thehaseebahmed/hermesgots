"""A Hermes sign-in links the host, on Hermes's own Webapp and API server.

Skips where Hermes is not installed, as in the plugin's CI suite. Run it with Hermes's interpreter:
``PYTHONPATH=<hermes>:. <hermes>/.venv/bin/python -m unittest plugin.tests.test_signin_webapp -v``.
"""

from __future__ import annotations

import http.client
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
from plugin.tests.signin_host import API_KEY, APP_ORIGIN, HOST_URL, PASSWORD, free_port, new_secret

HERMES = importlib.util.find_spec("hermes_cli") is not None
PAGE = "/dashboard-plugins/gots/signin.html"
GRANT = "/api/plugins/gots/signin/grant"
TRADE = "/api/plugins/gots/signin/trade"
WEBAPP = "/api/plugins/gots/signin/webapp"
RETURN = f"{APP_ORIGIN}/link/return"


class Host:
    """The two servers in a process of their own, and everything that process logged."""

    def __init__(
        self, profile: str = "default", isolation: str = "in_process",
        root_isolation: str | None = None, login: bool = True, linked: bool = True,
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
                 isolation, root_isolation or isolation, "login" if login else "no-login",
                 "linked" if linked else "unlinked"],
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
        self.assertEqual(
            (checked.status_code, checked.json()), (200, {**browser.values(), "skip": "always"})
        )
        native = browser.check(return_to="gots://link").json()
        self.assertEqual(native["skip"], "after_login", "a password session")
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

        [saved] = self.host.codes()
        self.assertNotIn(API_KEY, saved.read_text())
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
        native = browser.check(return_to="gots://link").json()
        self.assertEqual(native["skip"], "never", "a session an identity provider made")

        granted = browser.grant()
        self.assertEqual(granted.status_code, 200)
        code = self.redeem(browser, granted.json()["location"])

        self.assert_logs_hold_no(code, browser.secret, API_KEY)

    def test_a_repeated_value_gets_no_check(self) -> None:
        browser = Browser(self.host)
        browser.redirect_sign_in()
        asked = browser.values(host=HOST_URL)
        for name, value in asked.items():
            repeated = [*asked.items(), (name, "gots://link" if name == "return_to" else value)]

            answer = browser.http.get(GRANT, params=repeated)

            self.assertEqual(answer.status_code, 400, name)
            self.assertEqual(answer.json()["error"]["code"], "bad_request", name)

    def test_a_declared_length_past_the_cap_is_refused_before_the_body_arrives(self) -> None:
        browser = Browser(self.host)
        browser.redirect_sign_in()
        address = urllib.parse.urlsplit(self.host.web)
        sending = http.client.HTTPConnection(address.hostname, address.port, timeout=10)
        self.addCleanup(sending.close)
        sending.putrequest("POST", GRANT)
        sending.putheader("Cookie", "; ".join(f"{k}={v}" for k, v in browser.http.cookies.items()))
        sending.putheader("Origin", self.host.web)
        sending.putheader("Content-Type", "application/json")
        sending.putheader("Content-Length", "10000000")
        sending.endheaders()

        answer = sending.getresponse()

        self.assertEqual(answer.status, 400)
        self.assertEqual(json.loads(answer.read())["error"]["code"], "bad_request")

    def test_a_body_that_cannot_be_decoded_is_a_bad_request_without_a_traceback(self) -> None:
        import httpx

        before = self.host.logs().count("Traceback")

        answer = httpx.post(
            self.host.api + TRADE, content=b"notgzip", headers={"Content-Encoding": "gzip"}
        )

        self.assertEqual(answer.status_code, 400)
        self.assertEqual(answer.json()["error"]["code"], "bad_request")
        time.sleep(0.5)
        self.assertEqual(self.host.logs().count("Traceback"), before)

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
    """Hermes loads none of the plugin's API server half in this mode, which needs
    register_platform_handler, so no code could be traded and none is given."""

    isolation = "host"

    def test_no_sign_in_gets_a_code(self) -> None:
        password, redirected = Browser(self.host, "127.0.0.2"), Browser(self.host)
        self.assertEqual(password.password(PASSWORD).status_code, 200)
        self.assertEqual(redirected.redirect_sign_in().url.path, PAGE)

        for browser in (password, redirected):
            for answer in (browser.check(), browser.grant()):
                self.assertEqual(answer.status_code, 403)
                self.assertEqual(answer.json()["error"]["message"], signin.NOT_HERE)
        self.assertEqual(self.host.codes(), [])
        self.assert_logs_hold_no(PASSWORD, password.secret, redirected.secret, API_KEY)

    def test_the_plugin_ran_in_a_host_of_its_own(self) -> None:
        self.assertIn("Mounted plugin API routes via the plugin host", self.host.logs())


@unittest.skipUnless(HERMES, "Hermes is not installed")
class NeverLinkedTest(unittest.TestCase):
    """A host nobody ran ``hermes gots link`` on: no origin listed and no address saved."""

    def test_an_app_origin_signs_in_and_the_host_keeps_the_address(self) -> None:
        import httpx
        import yaml

        host = Host(linked=False)
        self.addCleanup(host.close)
        before = yaml.safe_load((host.home / "config.yaml").read_text())
        saved = host.home / "plugin-data" / "gots" / "link.json"
        self.assertFalse(saved.exists())
        for origin in (APP_ORIGIN, "https://localhost", "tauri://localhost"):
            answer = httpx.get(host.api + WEBAPP, headers={"Origin": origin}, timeout=30)
            self.assertEqual(answer.status_code, 200, origin)
            self.assertEqual(answer.headers["access-control-allow-origin"], origin)
        refused = httpx.get(host.api + WEBAPP, headers={"Origin": "https://evil.example"})
        self.assertEqual(refused.status_code, 403)
        browser = Browser(host)
        self.assertEqual(browser.password(PASSWORD).status_code, 200)
        self.assertEqual(browser.grant().status_code, 409)

        other_port = host.api.rpartition(":")[0] + ":9"
        self.assertEqual(browser.check(host=host.api).json()["skip"], "always")
        self.assertEqual(browser.check(host=other_port).json()["skip"], "never")

        granted = browser.grant(host=host.api)

        self.assertEqual(granted.status_code, 200)
        location = granted.json()["location"]
        values = dict(urllib.parse.parse_qsl(location.partition("#")[2]))
        self.assertEqual(values["url"], host.api)
        self.assertEqual(browser.trade(location)[1].json(), {"key": API_KEY})
        self.assertEqual(json.loads(saved.read_text())["url"], host.api)
        after = yaml.safe_load((host.home / "config.yaml").read_text())
        self.assertTrue(after["platforms"]["gots"]["enabled"])
        for section in ("webapp", "dashboard"):
            self.assertEqual(after[section], before[section])
        self.assertEqual(after["platforms"]["api_server"], before["platforms"]["api_server"])


@unittest.skipUnless(HERMES, "Hermes is not installed")
class PlatformTurnedOffTest(unittest.TestCase):
    """A first sign-in asks the owner nothing, so it leaves what they turned off as it is."""

    def enable(self, home: Path, unless_off: bool) -> bool:
        """In a process of its own, so Hermes' modules stay out of the faked tests here."""
        code = (
            "import sys; from pathlib import Path; from plugin import host_env; "
            f"sys.exit(0 if host_env.enable_platform(Path(sys.argv[1]), unless_off={unless_off}) else 3)"
        )
        ran = subprocess.run(
            [sys.executable, "-c", code, str(home)],
            cwd=Path(__file__).resolve().parents[2], env={**os.environ, "HERMES_HOME": str(home)},
            capture_output=True, text=True,
        )
        self.assertIn(ran.returncode, (0, 3), ran.stderr)
        return ran.returncode == 0

    def test_only_the_link_command_turns_it_back_on(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        home = Path(folder.name)
        config = home / "config.yaml"
        config.write_text("platforms:\n  gots:\n    enabled: false\n")
        before = config.read_text()

        self.assertFalse(self.enable(home, unless_off=True))
        self.assertEqual(config.read_text(), before)
        self.assertTrue(self.enable(home, unless_off=False))
        self.assertNotEqual(config.read_text(), before)


@unittest.skipUnless(HERMES, "Hermes is not installed")
class NoLoginTest(unittest.TestCase):
    """Hermes serves no Webapp that needs a sign-in and has none."""

    def test_the_app_is_told_there_is_no_sign_in_until_a_password_is_set(self) -> None:
        import httpx
        import yaml

        host = Host(login=False)
        self.addCleanup(host.close)

        self.assertEqual(httpx.get(host.api + WEBAPP, timeout=30).json(), {"reason": "no_sign_in"})

        config = host.home / "config.yaml"
        changed = yaml.safe_load(config.read_text())
        changed["dashboard"] = {"basic_auth": {"username": "admin", "password": PASSWORD}}
        config.write_text(yaml.safe_dump(changed))
        time.sleep(signin.WEBAPP_SECONDS + 0.5)
        self.assertEqual(
            httpx.get(host.api + WEBAPP, timeout=30).json(), {"reason": "webapp_unreachable"}
        )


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

    def test_a_named_profile_webapp_beside_a_default_profile_with_a_plugin_host(self) -> None:
        self.refuses("in_process", root_isolation="host")


if __name__ == "__main__":
    unittest.main()
