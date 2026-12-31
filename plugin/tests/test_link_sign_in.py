"""``hermes gots link`` and the host's Hermes sign-in, on planted Hermes modules."""

from __future__ import annotations

import io
import socket
import sys
import threading
import types
import unittest
from contextlib import redirect_stdout
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest import mock

from plugin import link, link_sign_in
from plugin.tests._helpers import temp_hermes_home
from plugin.tests.test_link_cli import parser

URL = "https://host.example:8642"


def serve(case: unittest.TestCase, status: int) -> str:
    class Answer(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            self.send_response(status)
            self.end_headers()
            self.wfile.write(b'{"providers": [{"name": "basic"}]}')

        def log_message(self, *args: object) -> None:
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Answer)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    case.addCleanup(server.server_close)
    case.addCleanup(server.shutdown)
    return f"http://127.0.0.1:{server.server_port}"


def provider(name: str, *, password: bool = False, single: bool = True) -> types.SimpleNamespace:
    return types.SimpleNamespace(name=name, supports_password=password, single_account=single)


class Terminal(io.StringIO):
    def __init__(self, tty: bool) -> None:
        super().__init__()
        self.tty = tty

    def isatty(self) -> bool:
        return self.tty


class Host:
    """A Hermes 1.0 host as far as the link reads it, and the person at its terminal."""

    def __init__(self, case: unittest.TestCase) -> None:
        self.home = temp_hermes_home(case)
        self.providers: list = []
        self.answers: list = []
        self.questions: list = []
        self.commands: list = []
        self.exit_code = 0
        self.public_url = ""
        self.nous_client = None
        self.nous_account = False
        modules = {name: types.ModuleType(name) for name in (
            "gateway",
            "gateway.webapp_listener",
            "hermes_cli",
            "hermes_cli.dashboard_auth",
            "hermes_cli.dashboard_auth.registry",
            "hermes_cli.dashboard_auth.single_owner",
            "hermes_cli.webapp_access",
        )}
        modules["gateway.webapp_listener"].webapp_settings = lambda home: types.SimpleNamespace(
            public_url=self.public_url
        )
        modules["hermes_cli.dashboard_auth.registry"].list_interactive_providers = lambda: list(
            self.providers
        )
        modules["hermes_cli.dashboard_auth.single_owner"].multi_account_providers = lambda: [
            one.name for one in self.providers if not one.single_account
        ]
        modules["hermes_cli.webapp_access"].sign_in_client = lambda home: self.nous_client
        modules["hermes_cli.webapp_access"].nous_signed_in = lambda: self.nous_account
        self.modules = modules
        for patcher in (
            mock.patch.dict(sys.modules, modules),
            mock.patch.object(link, "enable_platform", return_value=False),
            mock.patch("builtins.input", self._input),
            mock.patch("subprocess.run", self._run),
        ):
            patcher.start()
            case.addCleanup(patcher.stop)

    def _input(self, question: str = "") -> str:
        self.questions.append(question)
        self.printed_before_asking = sys.stdout.getvalue()
        answer = self.answers.pop(0)
        if isinstance(answer, BaseException):
            raise answer
        return answer

    def _run(self, argv, **kwargs):
        self.commands.append((list(argv), kwargs))
        if isinstance(self.exit_code, BaseException):
            raise self.exit_code
        return types.SimpleNamespace(returncode=self.exit_code)

    def link(
        self, *argv: str, stdin_tty: "bool | None" = True, stdout_tty: bool = True
    ) -> tuple[int, str]:
        """``stdin_tty=None`` is a process started with its stdin closed."""
        args = parser().parse_args(["link", "--url", URL, *argv])
        out = Terminal(stdout_tty)
        stdin = None if stdin_tty is None else Terminal(stdin_tty)
        with mock.patch("sys.stdin", stdin), redirect_stdout(out):
            code = args.func(args)
        return code, out.getvalue()


class LinkSignInTest(unittest.TestCase):
    def setUp(self) -> None:
        self.host = Host(self)

    def test_link_offers_to_set_a_password(self) -> None:
        self.host.answers = [""]

        code, output = self.host.link()

        self.assertEqual(code, 0, output)
        self.assertEqual(len(self.host.commands), 1, output)
        argv, kwargs = self.host.commands[0]
        self.assertEqual(argv[-4:], ["-p", "default", "webapp", "password"])
        self.assertEqual(kwargs["env"]["HERMES_HOME"], str(self.host.home))
        for stream in ("stdin", "stdout", "stderr", "input", "capture_output"):
            self.assertNotIn(stream, kwargs, "the password stays between Hermes and the terminal")
        self.assertIn("gots://link?", self.host.printed_before_asking)

    def test_link_leaves_a_set_password_alone(self) -> None:
        self.host.providers = [provider("basic", password=True)]

        code, output = self.host.link()

        self.assertEqual((code, self.host.questions, self.host.commands), (0, [], []), output)

    def test_link_offers_nothing_on_hermes_older_than_1_0(self) -> None:
        with mock.patch.dict(sys.modules, {"gateway.webapp_listener": None}):
            code, output = self.host.link()

        self.assertEqual((code, self.host.questions, self.host.commands), (0, [], []), output)
        self.assertEqual(output.strip().splitlines()[-1], link.RESTART_HINT)

    def test_link_leaves_another_login_alone_unless_asked(self) -> None:
        others = {
            "Nous Portal": {"providers": [provider("nous")]},
            "a Nous client registered for the Webapp": {"nous_client": ("agent:1", "https://p")},
            "a custom provider": {"providers": [provider("acme")]},
        }
        for name, held in others.items():
            with self.subTest(name):
                self.host.providers = held.get("providers", [])
                self.host.nous_client = held.get("nous_client")
                self.host.commands.clear()
                self.host.answers = ["", "y"]

                self.host.link()
                self.assertEqual(self.host.commands, [], "Enter means No beside another login")
                self.host.link()
                self.assertEqual(len(self.host.commands), 1)

    def test_link_only_prints_the_command_where_nobody_can_answer(self) -> None:
        for name, argv, streams in (
            ("--yes", ["--yes"], {}),
            ("stdin is not a terminal", [], {"stdin_tty": False}),
            ("stdin is closed", [], {"stdin_tty": None}),
            ("stdout is not a terminal", [], {"stdout_tty": False}),
        ):
            with self.subTest(name):
                code, output = self.host.link(*argv, **streams)

                self.assertEqual((code, self.host.questions, self.host.commands), (0, [], []))
                self.assertIn("hermes -p default webapp password", output)

    def test_link_takes_end_of_input_for_no(self) -> None:
        for stopped in (EOFError(), KeyboardInterrupt()):
            with self.subTest(type(stopped).__name__):
                self.host.answers = [stopped]

                code, output = self.host.link()

                self.assertEqual((code, self.host.commands), (0, []), output)
                self.assertIn(link.RESTART_HINT, output)

    def test_link_succeeds_when_the_password_command_does_not(self) -> None:
        for stopped in (1, 2, KeyboardInterrupt(), FileNotFoundError("no python")):
            with self.subTest(stopped):
                self.host.answers = ["y"]
                self.host.exit_code = stopped

                code, output = self.host.link()

                self.assertEqual(code, 0, output)
                self.assertIn(link_sign_in.PASSWORD_FAILED, output)
                self.assertNotIn(link_sign_in.address_line(URL), output)
                self.assertEqual(output.strip().splitlines()[-1], link.RESTART_HINT)

    def test_link_says_what_to_type_once_a_password_is_set(self) -> None:
        self.host.answers = ["y"]

        code, output = self.host.link()

        lines = output.strip().splitlines()
        self.assertEqual(code, 0, output)
        self.assertEqual(lines.count(link_sign_in.address_line(URL)), 1, output)
        self.assertEqual(lines[-1], link_sign_in.PASSWORD_RESTART_HINT)
        self.assertNotIn(link.RESTART_HINT, lines)

    def test_link_says_what_to_type_where_a_sign_in_exists(self) -> None:
        for name, held in (("password", provider("basic", password=True)), ("other", provider("nous"))):
            with self.subTest(name):
                self.host.providers = [held]
                self.host.answers = [""]

                _, output = self.host.link()

                self.assertIn(link_sign_in.address_line(URL), output.splitlines())
                self.assertEqual(output.strip().splitlines()[-1], link.RESTART_HINT)

    def test_link_names_no_sign_in_address_without_a_sign_in(self) -> None:
        self.host.answers = ["n"]

        _, output = self.host.link()

        self.assertNotIn(link_sign_in.address_line(URL), output)

    def test_link_names_a_public_address_that_does_not_answer(self) -> None:
        self.host.providers = [provider("basic", password=True)]
        with socket.socket() as taken:
            taken.bind(("127.0.0.1", 0))
            self.host.public_url = f"http://127.0.0.1:{taken.getsockname()[1]}"

        code, output = self.host.link()

        self.assertEqual(code, 0, output)
        self.assertIn(link_sign_in.unanswered_line(self.host.public_url), output.splitlines())

    def test_link_says_nothing_about_a_public_address_that_answers(self) -> None:
        self.host.providers = [provider("basic", password=True)]
        for status in (200, 503):
            with self.subTest(status):
                self.host.public_url = serve(self, status)

                _, output = self.host.link()

                self.assertNotIn(self.host.public_url, output)

    def test_link_warns_about_a_login_that_admits_more_than_one_account(self) -> None:
        self.host.providers = [
            provider("basic", password=True),
            provider("self-hosted", single=False),
            provider("acme", single=False),
        ]

        _, output = self.host.link()

        self.assertIn(link_sign_in.many_accounts_line(["self-hosted", "acme"]), output.splitlines())

    def test_link_prints_the_register_command_for_a_nous_account_with_no_sign_in(self) -> None:
        cases = {
            "a Nous account and no sign-in": (True, [], None, True),
            "no Nous account": (False, [], None, False),
            "registered already": (True, [], ("agent:1", "https://p"), False),
            "a password set": (True, [provider("basic", password=True)], None, False),
        }
        for name, (account, providers, client, printed) in cases.items():
            with self.subTest(name):
                self.host.nous_account, self.host.providers = account, providers
                self.host.nous_client, self.host.answers = client, ["n"]

                _, output = self.host.link()

                self.assertEqual("hermes -p default webapp register" in output, printed, output)

    def test_link_still_works_when_hermes_cannot_be_read(self) -> None:
        def broken(*args):
            raise RuntimeError("renamed")

        for module, name in (
            ("gateway.webapp_listener", "webapp_settings"),
            ("hermes_cli.dashboard_auth.registry", "list_interactive_providers"),
            ("hermes_cli.dashboard_auth.single_owner", "multi_account_providers"),
            ("hermes_cli.webapp_access", "nous_signed_in"),
        ):
            with self.subTest(name), mock.patch.object(self.host.modules[module], name, broken):
                self.host.answers = ["n"]

                code, output = self.host.link()

                self.assertEqual(code, 0, output)
                self.assertEqual(output.strip().splitlines()[-1], link.RESTART_HINT)


if __name__ == "__main__":
    unittest.main()
