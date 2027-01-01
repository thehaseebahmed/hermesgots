"""Unit tests for Hermes profile CRUD via built-in Hermes APIs (`plugin/profiles.py`).

Run: python3 -m unittest plugin.tests.test_profiles -v
"""

from __future__ import annotations

import asyncio
import sys
import tempfile
import types
import unittest
from contextvars import ContextVar
from dataclasses import dataclass, field
from pathlib import Path
from types import ModuleType, SimpleNamespace
from typing import Any, Dict, List, Optional
from unittest.mock import patch

import plugin
from plugin import host_env, link, platform_gots, profiles, propagate
from plugin.tests import _host
from plugin.tests._helpers import FakeWeb, RouteAdapter, route, temp_hermes_home, wire


class FakeSettlementPending(RuntimeError):
    def __init__(self, canon: str, profile_dir: Path) -> None:
        super().__init__(f"Identity settlement pending for {canon}")
        self.path = profile_dir
        self.retry_command = f"hermes profile delete {canon}"


def _install_fake_hermes(root: Path, *, allow_delete: bool = True) -> Dict[str, Any]:
    """Plants fake ``hermes_cli.profiles`` and ``hermes_cli.profile_provision`` in ``sys.modules``."""
    calls: Dict[str, Any] = {
        "provision": [],
        "rename": [],
        "delete": [],
        "meta": {},
    }

    @dataclass(frozen=True)
    class FakeProfileCreateRequest:
        name: str
        clone_from: Optional[str] = None
        clone_all: bool = False
        clone_config: bool = False
        clone_channels: bool = False
        no_skills: bool = False
        sync_imports: bool = False
        description: Optional[str] = None
        soul: Optional[str] = None
        alias: bool = True
        quiet: bool = True
        mirror_credentials: bool = True
        share_auth: bool = True

    @dataclass
    class FakeProvisionResult:
        path: Path
        warnings: List[str] = field(default_factory=list)

    def normalize_profile_name(name: str) -> str:
        s = str(name).strip()
        if not s:
            raise ValueError("profile name cannot be empty")
        return "default" if s.casefold() == "default" else s.lower()

    def get_profile_dir(name: str) -> Path:
        canon = normalize_profile_name(name)
        return root if canon == "default" else root / "profiles" / canon

    def read_profile_meta(profile_dir: Path) -> Dict[str, Any]:
        return dict(calls["meta"].get(str(profile_dir), {}))

    def provision_profile(req: FakeProfileCreateRequest) -> FakeProvisionResult:
        calls["provision"].append(req)
        canon = normalize_profile_name(req.name)
        if canon == "default":
            raise ValueError("Cannot create a profile named 'default'")
        if " " in canon:
            raise ValueError(f"Invalid profile name {canon!r}")
        pdir = get_profile_dir(canon)
        if pdir.exists():
            raise FileExistsError(f"Profile '{canon}' already exists.")
        pdir.mkdir(parents=True, exist_ok=True)
        (pdir / "config.yaml").write_text("model:\n  default: test\n", encoding="utf-8")
        return FakeProvisionResult(path=pdir, warnings=[])

    def rename_profile(old_name: str, new_name: str) -> Path:
        calls["rename"].append((old_name, new_name))
        old_canon = normalize_profile_name(old_name)
        if old_canon == "default":
            cleaned = new_name.strip()
            if not cleaned:
                raise ValueError("Display name cannot be empty.")
            calls["meta"][str(root)] = {"display_name": cleaned}
            return root
        new_canon = normalize_profile_name(new_name)
        if new_canon == "default":
            raise ValueError("Cannot rename to 'default'")
        old_dir = get_profile_dir(old_canon)
        new_dir = get_profile_dir(new_canon)
        if not old_dir.is_dir():
            raise FileNotFoundError(f"Unknown profile '{old_canon}'")
        if new_dir.exists():
            raise FileExistsError(f"Profile '{new_canon}' already exists.")
        old_dir.rename(new_dir)
        return new_dir

    def delete_profile(name: str, yes: bool = False) -> Path:
        calls["delete"].append((name, yes))
        canon = normalize_profile_name(name)
        if canon == "default":
            raise ValueError("Cannot delete the default profile (~/.hermes).")
        pdir = get_profile_dir(canon)
        if not pdir.is_dir():
            raise FileNotFoundError(f"Unknown profile '{canon}'")
        import shutil

        shutil.rmtree(pdir)
        if not allow_delete:
            raise FakeSettlementPending(canon, pdir)
        return pdir

    pkg = types.ModuleType("hermes_cli")
    profiles_mod = types.ModuleType("hermes_cli.profiles")
    profiles_mod.normalize_profile_name = normalize_profile_name  # type: ignore[attr-defined]
    profiles_mod.get_profile_dir = get_profile_dir  # type: ignore[attr-defined]
    profiles_mod.read_profile_meta = read_profile_meta  # type: ignore[attr-defined]
    profiles_mod.rename_profile = rename_profile  # type: ignore[attr-defined]
    profiles_mod.delete_profile = delete_profile  # type: ignore[attr-defined]

    provision_mod = types.ModuleType("hermes_cli.profile_provision")
    provision_mod.ProfileCreateRequest = FakeProfileCreateRequest  # type: ignore[attr-defined]
    provision_mod.provision_profile = provision_profile  # type: ignore[attr-defined]

    remove_mod = types.ModuleType("hermes_cli.profiles_remove")
    remove_mod.ProfileIdentitySettlementPending = FakeSettlementPending  # type: ignore[attr-defined]

    calls["modules"] = {
        "hermes_cli": pkg,
        "hermes_cli.profiles": profiles_mod,
        "hermes_cli.profile_provision": provision_mod,
        "hermes_cli.profiles_remove": remove_mod,
    }
    return calls


class ProfilesTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.root.mkdir(parents=True, exist_ok=True)
        self.fake = _install_fake_hermes(self.root)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_feature_gates_follow_hermes_imports(self) -> None:
        with patch.dict(sys.modules, self.fake["modules"]):
            self.assertEqual(
                profiles.offered(),
                [profiles.CREATE_FEATURE, profiles.RENAME_FEATURE, profiles.DELETE_FEATURE],
            )

        with patch.dict(
            sys.modules,
            {
                **self.fake["modules"],
                "hermes_cli.profile_provision": None,
            },
        ):
            self.assertEqual(profiles.create_available(), profiles.NO_CREATE)
            self.assertEqual(
                profiles.offered(),
                [profiles.RENAME_FEATURE, profiles.DELETE_FEATURE],
            )

        with patch.dict(
            sys.modules,
            {
                "hermes_cli.profile_provision": None,
                "hermes_cli.profiles": None,
            },
        ):
            self.assertEqual(profiles.create_available(), profiles.NO_CREATE)
            self.assertEqual(profiles.rename_available(), profiles.NO_RENAME)
            self.assertEqual(profiles.delete_available(), profiles.NO_DELETE)
            self.assertEqual(profiles.offered(), [])

    def test_create_profile_calls_provision_profile_and_mints_key(self) -> None:
        with (
            patch.dict(sys.modules, self.fake["modules"]),
            patch.object(link, "served_homes", return_value=[self.root]),
        ):
            created = profiles.create_profile("Researcher", description="Deep dives")
            self.assertEqual(created["name"], "researcher")
            self.assertFalse(created["linked"])
            self.assertEqual(len(created["api_key"]), 64)
            self.assertEqual(len(self.fake["provision"]), 1)
            req = self.fake["provision"][0]
            self.assertEqual(req.name, "Researcher")
            self.assertEqual(req.description, "Deep dives")
            self.assertTrue(req.mirror_credentials)
            self.assertTrue(req.share_auth)
            with self.assertRaises(profiles.ProfileError) as ctx:
                profiles.create_profile("researcher")
            self.assertEqual(ctx.exception.status, 409)

    def test_create_profile_links_through_the_host_address_and_keeps_no_link_state(self) -> None:
        link.set_url(self.root, link.load_state(self.root), "https://hermes.example")
        with (
            patch.dict(sys.modules, self.fake["modules"]),
            patch.object(link, "served_homes", return_value=[self.root]),
        ):
            created = profiles.create_profile("coder")
        self.assertTrue(created["linked"])
        self.assertEqual(created["base_url"], "https://hermes.example/p/coder")
        self.assertEqual(len(created["api_key"]), 64)
        self.assertNotIn("bot_id", created)
        self.assertFalse(link.state_path(self.root / "profiles" / "coder").exists())

    def test_provision_propagates_new_profile(self) -> None:
        """A profile created here is armed in the same flow, before its first load (ADR 0289)."""
        source = propagate.plugin_dir(self.root)
        source.mkdir(parents=True)
        (source / "plugin.yaml").write_text('name: gots\nversion: "0.157.0"\n', encoding="utf-8")
        configs = {
            self.root / "config.yaml": {"plugins": {"enabled": ["gots"], "disabled": []}},
            self.root / "profiles" / "coder" / "config.yaml": {
                "plugins": {"enabled": ["other"], "disabled": []},
                "platforms": {"gots": {"enabled": False}},
            },
        }
        host, calls, _ = _host.hermes({}, others=configs)
        host.start()
        self.addCleanup(host.stop)
        with (
            patch.dict(sys.modules, self.fake["modules"]),
            patch.object(link, "served_homes", return_value=[self.root]),
        ):
            created = profiles.create_profile("coder")
        target = propagate.plugin_dir(self.root / "profiles" / "coder")
        self.assertEqual(created["name"], "coder")
        self.assertTrue(target.is_symlink())
        self.assertEqual(target.resolve(), source.resolve())
        self.assertEqual(configs[self.root / "profiles" / "coder" / "config.yaml"]["plugins"]["enabled"],
                         ["other", "gots"])
        self.assertIs(configs[self.root / "profiles" / "coder" / "config.yaml"]["platforms"]["gots"]["enabled"],
                      True)
        self.assertEqual(
            host_env.read_env(self.root / "profiles" / "coder").get(platform_gots.HOME_ENV_VAR),
            platform_gots.HOME_CHANNEL,
        )
        self.assertEqual([key for _, key, _ in calls["write"]], ["plugins.enabled", "platforms.gots.enabled"])

    def test_a_failed_propagation_keeps_the_new_profile(self) -> None:
        with (
            patch.dict(sys.modules, self.fake["modules"]),
            patch.object(link, "served_homes", return_value=[self.root]),
            patch.object(propagate, "converge", side_effect=OSError("read-only home")),
            self.assertLogs("plugin.profiles", level="WARNING") as logs,
        ):
            created = profiles.create_profile("coder")
        self.assertEqual(created["name"], "coder")
        self.assertTrue((self.root / "profiles" / "coder").is_dir())
        self.assertTrue(any("coder" in line for line in logs.output))



    def test_rename_default_sets_display_name_only(self) -> None:
        link.set_url(self.root, link.load_state(self.root), "https://hermes.example")
        with patch.dict(sys.modules, self.fake["modules"]):
            renamed = profiles.rename_profile("default", "My Hermes")
        self.assertEqual(renamed["name"], "default")
        self.assertEqual(renamed["display_name"], "My Hermes")
        self.assertEqual(self.fake["rename"], [("default", "My Hermes")])
        self.assertNotIn("bot_id", renamed)


    def test_rename_named_profile_moves_dir_and_answers_the_new_address(self) -> None:
        coder_dir = self.root / "profiles" / "coder"
        coder_dir.mkdir(parents=True)
        link.set_env(coder_dir, "API_SERVER_KEY", "secret-key-1234567890")
        link.set_url(self.root, link.load_state(self.root), "https://hermes.example")
        with patch.dict(sys.modules, self.fake["modules"]):
            renamed = profiles.rename_profile("coder", "writer")
        self.assertEqual(renamed["name"], "writer")
        self.assertEqual(renamed["renamed_from"], "coder")
        self.assertEqual(renamed["base_url"], "https://hermes.example/p/writer")
        self.assertTrue((self.root / "profiles" / "writer").is_dir())
        self.assertFalse(link.state_path(self.root / "profiles" / "writer").exists())


    def test_delete_named_profile_removes_it_and_refuses_default(self) -> None:
        coder_dir = self.root / "profiles" / "coder"
        coder_dir.mkdir(parents=True)
        with patch.dict(sys.modules, self.fake["modules"]):
            with self.assertRaises(profiles.ProfileError) as ctx:
                profiles.delete_profile("default")
            self.assertEqual(ctx.exception.status, 400)

            deleted = profiles.delete_profile("coder")
            self.assertEqual(deleted["name"], "coder")
            self.assertTrue(deleted["deleted"])
            self.assertFalse(deleted["settlement_pending"])
            self.assertFalse(coder_dir.exists())
            self.assertEqual(self.fake["delete"], [("default", True), ("coder", True)])


    def test_delete_profile_handles_settlement_pending(self) -> None:
        fake = _install_fake_hermes(self.root, allow_delete=False)
        coder_dir = self.root / "profiles" / "coder"
        coder_dir.mkdir(parents=True)
        with patch.dict(sys.modules, fake["modules"]):
            deleted = profiles.delete_profile("coder")
            self.assertTrue(deleted["deleted"])
            self.assertTrue(deleted["settlement_pending"])
            self.assertIn("hermes profile delete coder", deleted["retry_command"])




class ProfilesRouteTest(unittest.TestCase):
    """The default profile answers every profile the host serves, with its own key and history."""

    def setUp(self) -> None:
        self.home = temp_hermes_home(self)
        link.set_url(self.home, link.load_state(self.home), "https://hermes.example")
        self.alpha = self.home / "profiles" / "alpha"
        self.alpha.mkdir(parents=True)
        link.set_env(self.alpha, "API_SERVER_KEY", "k_alpha_1234567890")
        self.fake = _install_fake_hermes(self.home)
        self.fake["meta"][str(self.alpha)] = {"display_name": "Alpha", "previous_names": ["old-alpha"]}
        self.adapter = RouteAdapter()
        # The fake app has no profile mirroring; only the route under test is wired here.
        self.mirror = patch.object(plugin, "mirror_for_profiles", lambda app, web: None)
        self.mirror.start()
        self.addCleanup(self.mirror.stop)

    def request(self) -> Any:
        request = FakeWeb.Request()
        request.query = {}
        request.headers = {}
        request.match_info = {}
        request.body = b""
        return request

    def call(self, *, profile: str | None = None) -> Any:
        request = self.request()
        request.match_info = {"profile": profile} if profile else {}
        handler = route(self.app, plugin.PREFIX + "/profiles", "GET")
        answer = asyncio.run(handler(request))
        if not isinstance(answer, dict):
            return {"status": answer.status, "payload": answer.body}
        return answer

    def test_default_profile_lists_every_profile_with_its_previous_names(self) -> None:
        with (
            patch.dict(sys.modules, self.fake["modules"]),
            patch.object(link, "served_homes", return_value=[self.home, self.alpha]),
        ):
            self.app = wire(self, self.adapter)
            answer = self.call()

        self.assertEqual(answer["status"], 200)
        info = asyncio.run(route(self.app, plugin.PREFIX + "/info", "GET")(self.request()))
        self.assertIn("profiles_list", info["payload"]["features"])
        rows = {row["name"]: row for row in answer["payload"]["profiles"]}
        self.assertEqual(list(rows), ["default", "alpha"])
        self.assertEqual(rows["default"]["base_url"], "https://hermes.example")
        self.assertEqual(rows["alpha"]["base_url"], "https://hermes.example/p/alpha")
        self.assertEqual(rows["alpha"]["display_name"], "Alpha")
        self.assertEqual(rows["alpha"]["api_key"], "k_alpha_1234567890")
        self.assertEqual(rows["alpha"]["previous_names"], ["old-alpha"])

    def _call_route(
        self,
        path: str,
        method: str = "GET",
        *,
        profile: str | None = None,
        match_info: dict[str, str] | None = None,
        body: dict[str, Any] | None = None,
    ) -> Any:
        request = self.request()
        request.match_info = dict(match_info or {})
        if profile:
            request.match_info["profile"] = profile
        if body is not None:

            async def _json() -> dict[str, Any]:
                return body

            request.json = _json  # type: ignore[attr-defined]
        handler = route(self.app, plugin.PREFIX + path, method)
        answer = asyncio.run(handler(request))
        if not isinstance(answer, dict):
            return {"status": answer.status, "payload": answer.body}
        return answer

    def _standalone_home(self, profile_home: Path) -> Any:
        constants = ModuleType("hermes_constants")
        constants.get_hermes_home = lambda: str(profile_home)  # type: ignore[attr-defined]
        return patch.dict(sys.modules, {"hermes_constants": constants})

    def test_a_profile_scoped_request_lists_nothing(self) -> None:
        with (
            patch.dict(sys.modules, self.fake["modules"]),
            patch.object(link, "served_homes", return_value=[self.home, self.alpha]),
        ):
            self.app = wire(self, self.adapter)
            answer = self.call(profile="alpha")

        self.assertEqual(answer["status"], 403)

    def test_create_profile_is_not_mirrored_for_named_profiles(self) -> None:
        with (
            patch.dict(sys.modules, self.fake["modules"]),
            patch.object(link, "served_homes", return_value=[self.home, self.alpha]),
        ):
            self.app = wire(self, self.adapter)
        create_handler = route(self.app, plugin.PREFIX + "/profiles", "POST")
        self.assertFalse(getattr(create_handler, "gots_mirror", True))
        routes = [
            SimpleNamespace(
                method=method, resource=SimpleNamespace(canonical=path), handler=handler
            )
            for method, path, handler in self.app.router.added
        ]
        mirrored: list[tuple[str, str]] = []
        router = SimpleNamespace(
            routes=lambda: routes,
            add_route=lambda method, path, handler: mirrored.append((method, path)),
        )
        api_server = ModuleType("gateway.platforms.api_server")
        api_server._api_request_profile = ContextVar("api_request_profile", default=None)
        with patch.dict(sys.modules, {"gateway.platforms.api_server": api_server}):
            plugin.mirror_for_profiles(SimpleNamespace(router=router), FakeWeb())
        self.assertNotIn(("POST", plugin.PREFIX + "/p/{profile}/profiles"), mirrored)

    def test_create_profile_refuses_scoped_and_standalone_named_profiles(self) -> None:
        with (
            patch.dict(sys.modules, self.fake["modules"]),
            patch.object(link, "served_homes", return_value=[self.home, self.alpha]),
        ):
            self.app = wire(self, self.adapter)
            scoped = self._call_route(
                "/profiles", "POST", profile="alpha", body={"name": "escalated"}
            )
            self.assertEqual(scoped["status"], 403)
            self.assertEqual(scoped["payload"]["error"]["code"], "not_default_profile")
            with self._standalone_home(self.alpha):
                standalone = self._call_route("/profiles", "POST", body={"name": "escalated"})
            self.assertEqual(standalone["status"], 403)
            self.assertEqual(standalone["payload"]["error"]["code"], "not_default_profile")
            self.assertEqual(self.fake["provision"], [])
            created = self._call_route("/profiles", "POST", body={"name": "researcher"})
            self.assertEqual(created["status"], 201)
            self.assertEqual(created["payload"]["name"], "researcher")

    def test_info_withholds_profiles_create_on_named_profile_home(self) -> None:
        with (
            patch.dict(sys.modules, self.fake["modules"]),
            patch.object(link, "served_homes", return_value=[self.home, self.alpha]),
        ):
            self.app = wire(self, self.adapter)
            default_info = self._call_route("/info", "GET")
            self.assertIn("profiles_create", default_info["payload"]["features"])
            self.assertIn("profiles_list", default_info["payload"]["features"])
            self.assertIn("profiles_rename", default_info["payload"]["features"])
            self.assertIn("profiles_delete", default_info["payload"]["features"])
            with self._standalone_home(self.alpha):
                named_info = self._call_route("/info", "GET")
            self.assertNotIn("profiles_create", named_info["payload"]["features"])
            self.assertNotIn("profiles_list", named_info["payload"]["features"])
            self.assertIn("profiles_rename", named_info["payload"]["features"])
            self.assertIn("profiles_delete", named_info["payload"]["features"])

    def test_standalone_named_profile_can_only_rename_or_delete_itself(self) -> None:
        beta = self.home / "profiles" / "beta"
        beta.mkdir(parents=True)
        with (
            patch.dict(sys.modules, self.fake["modules"]),
            patch.object(link, "served_homes", return_value=[self.home, self.alpha, beta]),
        ):
            self.app = wire(self, self.adapter)
            with self._standalone_home(self.alpha):
                rename_default = self._call_route(
                    "/profiles/rename", "POST", body={"name": "default", "new_name": "pwned"}
                )
                rename_beta = self._call_route(
                    "/profiles/rename", "POST", body={"name": "beta", "new_name": "pwned"}
                )
                delete_beta = self._call_route(
                    "/profiles/{name}", "DELETE", match_info={"name": "beta"}
                )
                self.assertEqual(rename_default["status"], 403)
                self.assertEqual(rename_beta["status"], 403)
                self.assertEqual(delete_beta["status"], 403)
                self.assertEqual(self.fake["rename"], [])
                self.assertEqual(self.fake["delete"], [])

                rename_self_implicit = self._call_route(
                    "/profiles/rename", "POST", body={"new_name": "alpha2"}
                )
                self.assertEqual(rename_self_implicit["status"], 200)
                self.assertEqual(rename_self_implicit["payload"]["name"], "alpha2")

            alpha2 = self.home / "profiles" / "alpha2"
            with self._standalone_home(alpha2):
                rename_self_explicit = self._call_route(
                    "/profiles/rename", "POST", body={"name": "alpha2", "new_name": "alpha"}
                )
                self.assertEqual(rename_self_explicit["status"], 200)
                self.assertEqual(rename_self_explicit["payload"]["name"], "alpha")
            with self._standalone_home(self.alpha):
                delete_self = self._call_route(
                    "/profiles/{name}", "DELETE", match_info={"name": "alpha"}
                )
                self.assertEqual(delete_self["status"], 200)
                self.assertTrue(delete_self["payload"]["deleted"])

            # Default profile still renames and deletes sibling profiles.
            rename_sibling = self._call_route(
                "/profiles/rename", "POST", body={"name": "beta", "new_name": "gamma"}
            )
            self.assertEqual(rename_sibling["status"], 200)
            delete_sibling = self._call_route(
                "/profiles/{name}", "DELETE", match_info={"name": "gamma"}
            )
            self.assertEqual(delete_sibling["status"], 200)


if __name__ == "__main__":
    unittest.main()
