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


def serve(case: unittest.TestCase, status: int, body: bytes = b'{"providers": [{"name": "basic"}]}') -> str:
    class Answer(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            self.send_response(status)
            self.end_headers()
            self.wfile.write(body)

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
        self.enabled = True
        self.bind = "0.0.0.0"
        self.reason = None
        self.gateway_pid: "int | None" = 100
        self.pid_after_command: "int | None" = 200
        self.inside_gateway = False
        self.nous_client = None
        self.nous_account = False
        modules = {name: types.ModuleType(name) for name in (
            "gateway",
            "gateway.status",
            "gateway.webapp_listener",
            "hermes_cli",
            "hermes_cli.dashboard_auth",
            "hermes_cli.dashboard_auth.registry",
            "hermes_cli.dashboard_auth.single_owner",
            "hermes_cli.gateway",
            "hermes_cli.webapp_access",
        )}
        modules["gateway.webapp_listener"].webapp_settings = lambda home: types.SimpleNamespace(
            enabled=self.enabled,
            host=self.bind,
            port=9120,
            public_url=self.public_url,
            reason=self.reason,
        )
        modules["gateway.status"].get_running_pid = lambda **kwargs: self.gateway_pid
        modules["hermes_cli.gateway"]._is_pid_ancestor_of_current_process = (
            lambda pid: self.inside_gateway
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
        self.commands_before_asking = len(self.commands)
        answer = self.answers.pop(0)
        if isinstance(answer, BaseException):
            raise answer
        return answer

    def _run(self, argv, **kwargs):
        self.commands.append((list(argv), kwargs))
        if "password" not in argv:
            self.gateway_pid = self.pid_after_command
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

    def webapp_off(self) -> None:
        self.host.enabled, self.host.bind = False, "127.0.0.1"
        self.host.providers = [provider("basic", password=True)]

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
        self.host.public_url = serve(self, 200)

        _, output = self.host.link()

        self.assertNotIn(self.host.public_url, output)

    def test_link_names_a_public_address_that_answers_as_no_working_sign_in(self) -> None:
        self.host.providers = [provider("basic", password=True)]
        for status, body in ((502, b""), (503, b""), (200, b"<html>"), (200, b'{"providers": []}')):
            with self.subTest(status=status, body=body):
                self.host.public_url = serve(self, status, body)

                _, output = self.host.link()

                self.assertIn(
                    link_sign_in.unanswered_line(self.host.public_url), output.splitlines()
                )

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
            ("gateway.status", "get_running_pid"),
            ("hermes_cli.gateway", "_is_pid_ancestor_of_current_process"),
        ):
            with self.subTest(name), mock.patch.object(self.host.modules[module], name, broken):
                if module in ("gateway.status", "hermes_cli.gateway"):
                    self.webapp_off()
                self.host.answers = ["n"]

                with self.assertLogs(link_sign_in.logger, "WARNING"):
                    code, output = self.host.link()

                self.assertEqual(code, 0, output)
                self.assertEqual(output.strip().splitlines()[-1], link.RESTART_HINT)

    def test_link_turns_the_webapp_on_only_after_a_yes(self) -> None:
        self.webapp_off()
        for refusal in ("", "n"):
            self.host.answers = [refusal]
            self.host.link()
        self.assertEqual(self.host.commands, [])
        self.host.answers = ["y"]

        code, output = self.host.link()

        self.assertEqual(code, 0, output)
        asked = self.host.questions[-1]
        self.assertEqual(asked, f"{link_sign_in.WEBAPP_QUESTION} [y/N]: ")
        for told in ("to the network", "gateway restarts"):
            self.assertIn(told, asked)
        self.assertEqual(len(self.host.commands), 1, output)
        argv, kwargs = self.host.commands[0]
        self.assertEqual(argv[-6:], ["-p", "default", "webapp", "--no-open", "--host", "0.0.0.0"])
        self.assertEqual(kwargs["env"]["HERMES_HOME"], str(self.host.home))
        for stream in ("stdin", "stdout", "stderr", "input", "capture_output"):
            self.assertNotIn(stream, kwargs)

    def test_link_keeps_a_bind_that_others_can_already_reach(self) -> None:
        cases = {
            "a public URL": ("127.0.0.1", "https://hermes.example"),
            "a specific address": ("100.64.1.5", ""),
            "a wildcard": ("::", ""),
        }
        for name, (bind, public_url) in cases.items():
            with self.subTest(name):
                self.webapp_off()
                self.host.bind, self.host.public_url = bind, public_url
                self.host.commands.clear()
                self.host.answers = ["y"]

                self.host.link()

                [(argv, _)] = self.host.commands
                self.assertNotIn("--host", argv)

    def test_link_offers_to_open_a_webapp_that_only_the_host_reaches(self) -> None:
        for bind in ("127.0.0.1", "::1", "localhost"):
            with self.subTest(bind):
                self.webapp_off()
                self.host.enabled, self.host.bind = True, bind
                self.host.commands.clear()
                self.host.answers = ["y"]

                self.host.link()

                [(argv, _)] = self.host.commands
                self.assertEqual(argv[-2:], ["--host", "0.0.0.0"])

    def test_link_leaves_a_reachable_webapp_alone(self) -> None:
        self.host.providers = [provider("basic", password=True)]
        for bind, public_url in (("0.0.0.0", ""), ("127.0.0.1", "https://hermes.example")):
            with self.subTest(bind=bind, public_url=public_url):
                self.host.bind, self.host.public_url = bind, public_url

                self.host.link()

                self.assertEqual((self.host.questions, self.host.commands), ([], []))

    def test_link_offers_the_webapp_only_with_a_sign_in(self) -> None:
        self.webapp_off()
        self.host.providers = []
        self.host.answers = ["n"]

        self.host.link()

        self.assertEqual(len(self.host.questions), 1, "only the password was asked about")
        self.assertEqual(self.host.commands, [])

    def test_link_offers_the_webapp_once_a_password_is_set(self) -> None:
        self.webapp_off()
        self.host.providers = []
        self.host.answers = ["y", "y"]

        self.host.link()

        password, webapp = (argv for argv, _ in self.host.commands)
        self.assertEqual(password[-1], "password")
        self.assertIn("--no-open", webapp)
        self.assertEqual(self.host.commands_before_asking, 1, "the password comes first")

    def test_link_gives_the_reason_a_webapp_block_cannot_be_used(self) -> None:
        self.webapp_off()
        self.host.reason = "webapp.port must be a port number (1-65535) in /h/config.yaml"

        code, output = self.host.link()

        self.assertEqual((code, self.host.questions, self.host.commands), (0, [], []), output)
        self.assertIn(link_sign_in.webapp_reason_line(self.host.reason), output.splitlines())

    def test_link_never_opens_the_webapp_where_nobody_can_answer(self) -> None:
        cases = {
            "--yes": (["--yes"], {}, "127.0.0.1", "", True),
            "no terminal": ([], {"stdin_tty": False}, "127.0.0.1", "", True),
            "a public URL": (["--yes"], {}, "127.0.0.1", "https://hermes.example", False),
        }
        for name, (argv, streams, bind, public_url, to_open) in cases.items():
            with self.subTest(name):
                self.webapp_off()
                self.host.bind, self.host.public_url = bind, public_url

                code, output = self.host.link(*argv, **streams)

                self.assertEqual((code, self.host.questions, self.host.commands), (0, [], []))
                command = "hermes -p default webapp --no-open"
                command += " --host 0.0.0.0" if to_open else ""
                self.assertIn(link_sign_in.webapp_print_line(command), output.splitlines())

    def test_link_takes_end_of_input_for_no_to_the_webapp(self) -> None:
        self.webapp_off()
        for stopped in (EOFError(), KeyboardInterrupt()):
            with self.subTest(type(stopped).__name__):
                self.host.answers = [stopped]

                code, output = self.host.link()

                self.assertEqual((code, self.host.commands), (0, []), output)
                self.assertEqual(output.strip().splitlines()[-1], link.RESTART_HINT)

    def test_link_names_the_address_only_when_signing_in_there_works(self) -> None:
        address = link_sign_in.address_line(URL)
        for name, argv, answers in (("declined", [], ["n"]), ("--yes", ["--yes"], [])):
            with self.subTest(name):
                self.webapp_off()
                self.host.answers = answers

                _, output = self.host.link(*argv)

                self.assertNotIn(address, output.splitlines())
        self.webapp_off()
        self.host.answers = ["y"]

        _, output = self.host.link()

        self.assertIn(address, output.splitlines())
        self.assertNotIn(address, self.host.printed_before_asking)

    def test_link_succeeds_when_the_webapp_command_does_not(self) -> None:
        for stopped in (1, KeyboardInterrupt(), FileNotFoundError("no python")):
            with self.subTest(stopped):
                self.webapp_off()
                self.host.exit_code, self.host.pid_after_command = stopped, self.host.gateway_pid
                self.host.answers = ["y"]

                code, output = self.host.link()

                lines = output.strip().splitlines()
                self.assertEqual(code, 0, output)
                command = "hermes -p default webapp --no-open --host 0.0.0.0"
                self.assertIn(link_sign_in.webapp_failed_line(command), lines)
                self.assertNotIn(link_sign_in.address_line(URL), lines)
                self.assertEqual(lines[-1], link.RESTART_HINT)

    def test_link_ends_by_saying_what_the_gateway_still_needs(self) -> None:
        cases = {
            "Hermes restarted it": (0, 100, 200, ["y"], link_sign_in.RESTARTED_LINE),
            "Hermes started it": (0, None, 200, ["y"], link_sign_in.RESTARTED_LINE),
            "it failed after the restart": (1, 100, 200, ["y"], link_sign_in.RESTARTED_LINE),
            "Hermes did not restart it": (0, 100, 100, ["y"], link.RESTART_HINT),
            "it failed and stopped it": (1, 100, None, ["y"], link.RESTART_HINT),
            "declined": (0, 100, 200, ["n"], link.RESTART_HINT),
        }
        for name, (exit_code, before, after, answers, last) in cases.items():
            with self.subTest(name):
                self.webapp_off()
                self.host.exit_code, self.host.answers = exit_code, answers
                self.host.gateway_pid, self.host.pid_after_command = before, after

                _, output = self.host.link()

                self.assertEqual(output.strip().splitlines()[-1], last, output)

    def test_link_ends_on_the_password_and_the_restart_as_they_happened(self) -> None:
        for answer, last in (
            ("y", link_sign_in.RESTARTED_LINE),
            ("n", link_sign_in.PASSWORD_RESTART_HINT),
        ):
            with self.subTest(answer):
                self.webapp_off()
                self.host.providers, self.host.gateway_pid = [], 100
                self.host.answers = ["y", answer]

                _, output = self.host.link()

                self.assertEqual(output.strip().splitlines()[-1], last, output)

    def test_link_does_not_restart_the_gateway_it_runs_inside(self) -> None:
        self.webapp_off()
        self.host.inside_gateway = True

        code, output = self.host.link()

        self.assertEqual((code, self.host.questions, self.host.commands), (0, [], []), output)
        command = "hermes -p default webapp --no-open --host 0.0.0.0"
        self.assertIn(link_sign_in.inside_gateway_line(command), output.splitlines())
        self.assertEqual(output.strip().splitlines()[-1], link.RESTART_HINT)

    def test_link_offers_no_restart_when_it_cannot_tell_it_runs_inside_the_gateway(self) -> None:
        def renamed(pid):
            raise RuntimeError("renamed")

        for name, broken in (
            ("the import", mock.patch.dict(sys.modules, {"hermes_cli.gateway": None})),
            (
                "the call",
                mock.patch.object(
                    self.host.modules["hermes_cli.gateway"],
                    "_is_pid_ancestor_of_current_process",
                    renamed,
                ),
            ),
        ):
            with self.subTest(name), broken:
                self.webapp_off()
                self.host.answers = ["y"]

                with self.assertLogs(link_sign_in.logger, "WARNING"):
                    code, output = self.host.link()

                self.assertEqual((code, self.host.questions, self.host.commands), (0, [], []), output)
                command = "hermes -p default webapp --no-open --host 0.0.0.0"
                self.assertIn(link_sign_in.webapp_print_line(command), output.splitlines())
                self.assertEqual(output.strip().splitlines()[-1], link.RESTART_HINT)

    def test_link_warns_who_can_sign_in_before_it_asks_to_open_the_webapp(self) -> None:
        self.webapp_off()
        self.host.providers = [provider("acme", single=False)]
        self.host.answers = ["n", "n"]

        self.host.link()

        self.assertIn(
            link_sign_in.many_accounts_line(["acme"]), self.host.printed_before_asking.splitlines()
        )

    def test_link_checks_a_public_address_only_where_the_webapp_is_on(self) -> None:
        with socket.socket() as taken:
            taken.bind(("127.0.0.1", 0))
            dead = f"http://127.0.0.1:{taken.getsockname()[1]}"
        warning = link_sign_in.unanswered_line(dead)
        for answer, warned in (("n", False), ("y", True)):
            with self.subTest(answer):
                self.webapp_off()
                self.host.public_url, self.host.answers = dead, [answer]

                _, output = self.host.link()

                self.assertEqual(warning in output.splitlines(), warned, output)

    def test_link_says_the_password_is_unencrypted_where_hermes_does_not(self) -> None:
        cases = {
            "opened to 0.0.0.0": ("127.0.0.1", "", True),
            "already a wildcard": ("::", "", True),
            "a specific address, where Hermes has its own note": ("100.64.1.5", "", False),
            "a public URL": ("127.0.0.1", "https://hermes.example", False),
        }
        for name, (bind, public_url, noted) in cases.items():
            with self.subTest(name):
                self.webapp_off()
                self.host.bind, self.host.public_url = bind, public_url
                self.host.answers = ["n"]

                self.host.link()

                before = self.host.printed_before_asking.splitlines()
                self.assertEqual(link_sign_in.PLAIN_HTTP_LINE in before, noted, before)


if __name__ == "__main__":
    unittest.main()
