"""The marketplace (``market.py`` over ``market_sources.py``): what a listing says, and how an add goes.

Hermes's own modules are stood in for by name through ``load``; no test reaches a source.
"""

import json
import tempfile
import time
import types
import unittest
from contextlib import nullcontext
from pathlib import Path
from unittest import mock

from plugin import market, market_kept, market_sources as sources
from plugin.market_sources import MarketError


def server(name="com.example/mcp", **more):
    return {"name": name, "title": "Example", "description": "Does a thing. And another.", "version": "1.0.0", **more}


def entry(server_, status="active"):
    return {"server": server_, "_meta": {"io.modelcontextprotocol.registry/official": {"status": status}}}


REMOTE = {"type": "streamable-http", "url": "https://mcp.example.com/mcp"}


class Sources(unittest.TestCase):
    def setUp(self):
        sources.forget()
        self.addCleanup(sources.forget)


class ListingTests(Sources):
    def test_one_skill_has_one_id_whichever_source_names_it(self):
        self.assertEqual(sources.skill_key("anthropics/skills/skills/pdf"), "anthropics/skills/pdf")
        self.assertEqual(sources.skill_key("skills-sh/anthropics/skills/pdf"), "anthropics/skills/pdf")
        self.assertEqual(sources.skill_key("official/creative/pixel-art"), "official/creative/pixel-art")

    def test_a_row_line_is_the_first_sentence_without_its_stop(self):
        self.assertEqual(sources.one_line("Reads v1.2 files.  Then more."), "Reads v1.2 files")

    def test_a_page_keeps_the_words_and_drops_pictures_html_and_the_heading(self):
        source = "---\nname: x\n---\n# X\n\n<p align='center'>Hi</p>\n![a](https://t.example/p.png)\n\n```html\n<p>kept</p>\n```\n"
        self.assertEqual(sources.page_text(source), "Hi\n\n```html\n<p>kept</p>\n```")

    def test_a_lookalike_never_outranks_a_known_listing(self):
        real = sources.kept_server("com.notion/mcp")
        fake = sources.listing("mcp", "com.evil/notion", "Notion", "", "evil.com")
        self.assertEqual(sources.rank([fake, real], "notion")[0]["id"], "mcp:com.notion/mcp")

    def test_only_a_kept_listing_wears_a_brands_mark(self):
        self.assertEqual(sources.kept_server("com.notion/mcp")["mark"], "notion")
        self.assertNotIn("mark", sources.listing("mcp", "com.evil/notion", "Notion", "", "evil.com"))

    def test_every_shelf_and_cover_names_a_kept_listing(self):
        for _name, _title, ids in [*market_kept.DISCOVER, *market_kept.MCP, ("", "", market_kept.COVERS)]:
            for one in ids:
                self.assertIn(one, market_kept.KEPT)

    def test_an_answer_that_fails_later_leaves_the_last_good_one(self):
        self.assertEqual(sources.remembered("k", lambda: 1, ttl=0), 1)

        def down():
            raise MarketError("down", 502)

        self.assertEqual(sources.remembered("k", down, ttl=0), 1)
        with self.assertRaises(MarketError):
            sources.remembered("other", down)


class AuditTests(Sources):
    def test_every_auditors_word_is_read_so_a_failure_is_never_left_out(self):
        # As skills.sh's page draws them on 2026-12-24, one right after another.
        said = {"agent-trust-hub": "Pass", "socket": "Warn", "snyk": "Fail"}
        page = "".join(
            f'<a class="block" href="/a/b/c/security/{who}"><div><span class="t">{who}</span>'
            f'<span class="text-xs">{word}</span></div></a>' for who, word in said.items()
        )
        with mock.patch.object(sources, "get", return_value=page.encode()):
            found = sources.audits("a/b/c")
        self.assertEqual([one["status"] for one in found], ["pass", "warn", "fail"])

    def test_an_auditor_with_no_word_yet_doesnt_borrow_the_next_ones(self):
        page = '<a href="/a/b/c/security/socket"></a><a href="/a/b/c/security/snyk"><b>Pass</b></a>'
        with mock.patch.object(sources, "get", return_value=page.encode()):
            self.assertEqual(sources.audits("a/b/c"), [{"provider": "Snyk", "status": "pass"}])


class DescribedTests(Sources):
    def test_a_skill_kept_in_a_folder_of_its_own_takes_its_line_from_skills_sh(self):
        def get(url, _source):
            if "raw.githubusercontent.com" in url:
                raise MarketError("GitHub answered 404.", 404)
            return b'<head><meta name="description" content="Sharpens a plan &amp; asks. More."/></head>'

        row = sources.listing("skill", "o/r/grill-me", "Grill me", "", "o")
        with mock.patch.object(sources, "get", get):
            self.assertEqual(sources.described(row)["does"], "Sharpens a plan & asks")


class ResolveTests(Sources):
    def adapter(self, name, files):
        return types.SimpleNamespace(source_id=lambda: name, files=files)

    def resolving(self, *adapters):
        """Hermes's resolver: the first adapter that has anything answers, whoever was asked for."""
        def resolve(_identifier, among):
            hit = next((one for one in among if one.files), None)
            return None, hit and types.SimpleNamespace(files=hit.files), hit

        def load(_module, name):
            if name == "refuse_resolved":
                raise MarketError("missing", 501)
            return {"create_source_router": lambda: list(adapters), "_resolve_source_meta_and_bundle": resolve}[name]

        for patch in (
            mock.patch.object(sources, "load", load),
            mock.patch.object(sources, "skill_row", lambda key: {
                **sources.listing("skill", key, "Grill me", "", "o"), "_identifier": key}),
            mock.patch.object(sources, "audits", return_value=[]),
            mock.patch.object(sources, "_skills_sh_search", return_value=[]),
        ):
            patch.start()
            self.addCleanup(patch.stop)

    def test_a_github_skill_is_never_hermess_own_of_the_same_name(self):
        self.resolving(self.adapter("official", {"SKILL.md": "Hermes's"}), self.adapter("github", {"SKILL.md": "Theirs"}))
        self.assertEqual(sources.skill_detail("mattpocock/skills/grill-me")["text"], "Theirs")
        self.assertEqual(sources.skill_detail("official/software/grill-me")["text"], "Hermes's")

    def test_a_skill_hermes_couldnt_fetch_still_reads_from_its_own_file(self):
        self.resolving(self.adapter("official", {"SKILL.md": "Hermes's"}), self.adapter("github", None))
        with mock.patch.object(sources, "get", return_value=b"Theirs, raw"):
            read = sources.skill_detail("mattpocock/skills/grill-me")
        self.assertEqual(read["text"], "Theirs, raw")
        self.assertNotIn("files", read, "how many files it has isn't known")
        with mock.patch.object(sources, "get", side_effect=MarketError("gone", 404)):
            self.assertNotIn("text", sources.skill_detail("mattpocock/skills/other"), "and never Hermes's own")


class ServerTests(Sources):
    def test_a_server_that_couldnt_be_asked_is_asked_again_rather_than_taken_as_open(self):
        answers = [MarketError("unreached", 502), "oauth"]
        with self.answering(server(remotes=[REMOTE])), \
                mock.patch.object(sources, "sign_in", side_effect=answers):
            self.assertNotIn("signIn", sources.server_detail("com.example/mcp"))
            self.assertIn("signIn", sources.server_detail("com.example/mcp"))

    def answering(self, *servers, status="active"):
        def get_json(url, _source):
            if "?" in url:
                return {"servers": [entry(s, status) for s in servers]}
            return entry(servers[0], status)

        return mock.patch.object(sources, "get_json", get_json)

    def test_a_server_the_registry_took_down_is_not_listed(self):
        with self.answering(server(remotes=[REMOTE]), status="deleted"):
            with self.assertRaises(MarketError) as refused:
                sources.server_row("com.example/mcp")
            self.assertEqual(refused.exception.status, 404)
            self.assertEqual(sources.search_servers("zzz"), [])

    def test_a_server_only_a_container_runs_is_not_listed(self):
        oci = {"registryType": "oci", "identifier": "ghcr.io/x/y", "transport": {"type": "stdio"}}
        with self.answering(server(packages=[oci])):
            self.assertEqual(sources.search_servers("zzz"), [])

    def test_a_server_that_signs_you_in_is_written_as_one(self):
        with self.answering(server(remotes=[REMOTE])), mock.patch.object(sources, "sign_in", return_value="oauth"):
            found = sources.server_detail("com.example/mcp")
        self.assertEqual(found["signIn"], "example.com")
        self.assertNotIn("needs", found)
        block, needs = sources.server_block(found, found["_answers"])
        self.assertEqual(block, {"url": "https://mcp.example.com/mcp", "auth": "oauth"})
        self.assertEqual(needs, [])

    def test_a_server_that_wants_a_key_asks_for_it_though_its_listing_says_nothing(self):
        with self.answering(server(remotes=[REMOTE])), mock.patch.object(sources, "sign_in", return_value="key"):
            found = sources.server_detail("com.example/mcp")
        self.assertEqual([(n["name"], n["secret"], n["optional"]) for n in found["needs"]],
                         [("EXAMPLE_TOKEN", True, False)])
        block, _ = sources.server_block(found, "key")
        self.assertEqual(block["headers"], {"Authorization": "Bearer ${EXAMPLE_TOKEN}"})

    def test_a_package_runs_at_its_published_version_with_its_values_by_reference(self):
        package = {
            "registryType": "npm", "identifier": "@example/mcp", "version": "1.2.3",
            "transport": {"type": "stdio"},
            "environmentVariables": [{"name": "EXAMPLE_KEY", "isRequired": True, "isSecret": True}],
        }
        with self.answering(server(packages=[package])):
            found = sources.server_detail("com.example/mcp")
        block, needs = sources.server_block(found)
        self.assertEqual(block, {"command": "npx", "args": ["-y", "@example/mcp@1.2.3"],
                                 "env": {"EXAMPLE_KEY": "${EXAMPLE_KEY}"}})
        self.assertEqual([n["name"] for n in needs], ["EXAMPLE_KEY"])


class PictureTests(Sources):
    def test_a_type_is_read_from_the_bytes_and_anything_else_refused(self):
        self.assertEqual(market._picture_type(b"\x89PNG\r\n"), "image/png")
        self.assertEqual(market._picture_type(b"<svg xmlns=''></svg>"), "image/svg+xml")
        self.assertIsNone(market._picture_type(b"<html><body>hi</body></html>"))

    def test_an_id_that_is_no_listing_is_refused_before_anything_is_fetched(self):
        for bad in (None, "", "mcp:", "skill:../../etc", "mcp:https://evil.example/a?b"):
            with self.assertRaises(MarketError):
                market.picture(None, bad)

    def test_a_typed_servers_picture_is_its_sites_or_its_products_and_an_unknown_ones_none(self):
        with mock.patch.object(market.mcp, "blocks", return_value={"desk": {"url": "https://mcp.a.example/x"}}):
            with mock.patch.object(sources.icons, "site_icons", side_effect=lambda url: iter([url])):
                self.assertEqual(list(market._own_picture(None, "desk")), ["https://a.example/"])
            self.assertTrue(list(market._own_picture(None, "slack"))[0].endswith("/slack.png"))
            with self.assertRaises(MarketError):
                market.picture(None, "own:nobody")


class IconTests(Sources):
    def test_a_name_gives_the_product_it_works_with_and_a_plain_word_does_not(self):
        for name, logo in (
            ("Outlook Calendar", "microsoft-outlook"), ("Microsoft outlook mcp", "microsoft-outlook"),
            ("Google Ads", "google"), ("Gmail Agent by Nova", "gmail"), ("Slack MCP by Box", "slack"),
            ("Economic outlook", ""), ("Zoom into logs", ""), ("Weather", ""),
        ):
            self.assertEqual(sources.icons.product(name), logo, name)

    def test_a_servers_own_icon_goes_before_the_logo_its_name_would_give(self):
        own = sources._server_row({"name": "com.example/slack", "title": "Slack",
                                   "icons": [{"src": "https://example.com/i.png"}]})
        self.assertNotIn("logo", own)
        self.assertEqual(next(sources.picture_urls(own, False)), "https://example.com/i.png")
        bare = sources._server_row({"name": "com.example/slack", "title": "Slack"})
        self.assertTrue(bare["logo"])
        self.assertTrue(next(sources.picture_urls(bare, False)).endswith("/slack.png"))

    def test_a_kept_brands_mark_is_never_joined_by_a_logo(self):
        self.assertNotIn("logo", sources.kept_server("com.notion/mcp"))

    def test_a_pages_sharp_icons_are_found_and_small_or_plain_http_ones_left(self):
        page = """<link rel="icon" sizes="16x16" href="/16.png"><link rel="icon" type="image/svg+xml" href="/i.svg">
                  <link rel="apple-touch-icon" href="touch.png"><link rel="icon" sizes="192x192" href="http://a.example/x.png">"""
        self.assertEqual(sources.icons.named_icons(page, "https://a.example/docs/"),
                         ["https://a.example/docs/touch.png", "https://a.example/i.svg"])

    def test_a_shared_host_is_nobodys_own_site(self):
        self.assertEqual(sources.icons.own_site("https://x.vercel.app/", "https://a.example/"), "https://a.example/")

    def test_a_picture_that_does_not_answer_gives_way_to_the_next(self):
        from plugin import shelf

        asked = []

        def fetch(url):
            asked.append(url)
            if url.endswith("/one.png"):
                raise shelf.ShelfError("gone", 502)
            return (b"\x89PNG", "image/png") if url.endswith("/two.png") else (b"<html>", "text/html")

        with mock.patch.object(sources, "server_row", return_value={}), mock.patch.object(
            sources, "picture_urls", side_effect=lambda *_a: iter(
                ["https://a.example/one.png", "https://a.example/page", "https://a.example/two.png"])
        ), mock.patch.object(shelf, "fetch", fetch):
            sources.server_row.return_value = {"id": "x"}
            self.assertEqual(market.picture(None, "mcp:a.example/x")[1], "image/png")
            market.picture(None, "mcp:a.example/x")
        self.assertEqual([url[-7:] for url in asked], ["one.png", "le/page", "two.png", "two.png"])


class AddTests(Sources):
    """How an add settles, with the installers stood in for."""

    def setUp(self):
        super().setUp()
        market._jobs.clear()
        self.addCleanup(market._jobs.clear)
        for patch in (
            mock.patch.object(market, "_gate", lambda kind: None),
            mock.patch.object(market, "_scope", lambda profile: nullcontext()),
            mock.patch.object(market, "thread_scope", lambda: types.SimpleNamespace(run=lambda f: f())),
        ):
            patch.start()
            self.addCleanup(patch.stop)

    def hermes(self, **found):
        def load(_module, *names):
            got = []
            for name in names:
                if name not in found:
                    raise MarketError("missing", 501)
                got.append(found[name])
            return got[0] if len(got) == 1 else got

        patch = mock.patch.object(market, "load", load)
        patch.start()
        self.addCleanup(patch.stop)

    def settled(self, listing, values=None, anyway=False):
        with mock.patch.object(market.threading, "Thread", lambda target, args, **_: types.SimpleNamespace(
                start=lambda: target(*args))):
            market.add("bot", listing, values or {}, anyway)
        return market.jobs("bot")[0]

    def plugin(self, answers, **more):
        calls = []

        def install(*_args, **options):
            calls.append(options)
            return answers.pop(0)

        saved = {}
        self.hermes(dashboard_install_plugin=install, save_env_value=saved.__setitem__,
                    validate_env_var_name_for_write=lambda name: None, **more)
        return calls, saved

    def test_a_scans_warning_is_shown_first_and_passed_only_after(self):
        warned = {"ok": False, "scan_blocked": True, "scan_verdict": "caution",
                  "scan_findings": [{"severity": "low", "description": "reads a file", "file": "a.py"},
                                    {"severity": "high", "description": "pipes a download", "file": "b.sh"}]}
        calls, _ = self.plugin([dict(warned), {"ok": True, "plugin_name": "x"}])
        with mock.patch.object(sources, "plugin_detail", return_value={}):
            # Asked to pass a scan nobody has seen: it is not passed.
            job = self.settled("plugin:x", anyway=True)
            self.assertEqual(job["state"], "scan")
            self.assertEqual(job["findings"][0], {"what": "Pipes a download", "where": "b.sh"})
            self.assertFalse(calls[0]["force"])
            self.assertEqual(self.settled("plugin:x", anyway=True)["state"], "added")
            self.assertTrue(calls[1]["force"])

    def test_a_dangerous_verdict_is_refused_and_a_second_try_does_not_pass_it(self):
        refused = {"ok": False, "scan_blocked": True, "scan_verdict": "dangerous", "scan_findings": []}
        calls, _ = self.plugin([dict(refused), dict(refused)])
        with mock.patch.object(sources, "plugin_detail", return_value={}):
            self.assertEqual(self.settled("plugin:x")["state"], "refused")
            self.assertEqual(self.settled("plugin:x", anyway=True)["state"], "refused")
        self.assertFalse(calls[1]["force"])

    def test_a_plugins_needed_value_is_asked_for_and_only_what_it_asked_for_is_kept(self):
        need = {"name": "X_TOKEN", "label": "X token", "optional": False, "secret": True}
        calls, saved = self.plugin([{"ok": True, "plugin_name": "x"}])
        with mock.patch.object(sources, "plugin_detail", return_value={"needs": [need]}):
            job = self.settled("plugin:x")
            self.assertEqual((job["state"], job["reason"]), ("failed", "X token is needed to add this."))
            self.assertEqual(calls, [])
            self.assertEqual(self.settled("plugin:x", {"X_TOKEN": "t", "PATH": "/evil"})["state"], "added")
        self.assertEqual(saved, {"X_TOKEN": "t"})

    def test_what_a_plugin_wants_beyond_a_plugins_own_waits_for_an_answer(self):
        self.plugin(
            [{"ok": True, "plugin_name": "x"}],
            _declared_capabilities_for_key=lambda plugin: ["tool_override"],
            pending_capabilities=lambda plugin, declared: declared,
            CAPABILITY_REGISTRY={"tool_override": types.SimpleNamespace(description="Replace built-in tools")},
        )
        with mock.patch.object(sources, "plugin_detail", return_value={}):
            job = self.settled("plugin:x")
        self.assertEqual((job["state"], job["asks"]), ("asks", ["Replace built-in tools"]))

    def added_server(self, answers, values, remote=REMOTE):
        row = {**sources.listing("mcp", "com.example/mcp", "Example", "", "example.com"),
               "_server": server(remotes=[remote]), "_answers": answers}
        got = {}

        def add_block(profile, name, block, given):
            got.update(profile=profile, name=name, block=block, given=given)
            return "example"

        with tempfile.TemporaryDirectory() as home:
            self.hermes(get_hermes_home=lambda: home)
            with mock.patch.object(sources, "server_detail", return_value=row), \
                    mock.patch.object(market.mcp, "add_block", add_block):
                job = self.settled("mcp:com.example/mcp", values)
            record = Path(home) / "plugin-data" / "gots" / "market.json"
            got["record"] = json.loads(record.read_text()) if record.exists() else {}
        return job, got

    def test_a_key_pasted_with_the_word_bearer_is_kept_without_it(self):
        job, got = self.added_server("key", {"EXAMPLE_TOKEN": "Bearer abc"})
        self.assertEqual(job["state"], "added")
        self.assertEqual(got["given"], {"EXAMPLE_TOKEN": "abc"})
        self.assertEqual(got["block"]["headers"], {"Authorization": "Bearer ${EXAMPLE_TOKEN}"})
        self.assertNotIn("abc", json.dumps(got["record"]))

    def test_a_header_nobody_filled_in_is_left_out_of_the_block(self):
        remote = {**REMOTE, "headers": [{"name": "Authorization", "isRequired": False}]}
        job, got = self.added_server(None, {}, remote)
        self.assertEqual(job["state"], "added")
        self.assertEqual(got["block"], {"url": "https://mcp.example.com/mcp"})

    def test_a_server_that_signs_you_in_waits_for_it_by_name(self):
        job, got = self.added_server("oauth", {})
        self.assertEqual((job["state"], job["server"]), ("signin", "example"))
        self.assertEqual(got["record"]["example"]["id"], "mcp:com.example/mcp")

    def skill(self, results, verdicts):
        """``results`` are what the installer answers in turn, ``verdicts`` the scan's (unforced, forced)."""
        forced = []

        def do_install(_identifier, force, console, source_id, **_options):
            self.assertEqual(source_id, "github")
            forced.append(force)
            console.print("Error: Could not fetch it.")
            return results.pop(0)

        finding = types.SimpleNamespace(severity="high", description="pipes a download", file="setup.sh")
        bundle = types.SimpleNamespace(identifier="a/b/c", files={})
        self.hermes(
            do_install=do_install, quarantine_bundle=lambda bundle: "/held", discard_quarantine=lambda held: None,
            scan_skill=lambda held, **how: types.SimpleNamespace(findings=[finding]),
            should_allow_install=lambda result, force: (verdicts[1 if force else 0], ""),
        )
        for patch in (
            mock.patch.object(market, "_added_skills", lambda profile: []),
            mock.patch.object(sources, "skill_row", return_value={"_identifier": "a/b/c"}),
            mock.patch.object(sources, "resolve_skill", return_value=(None, bundle, None, "a/b/c")),
            mock.patch.object(market.skill_catalog, "_clear_caches", lambda: None),
            mock.patch.dict("sys.modules", {"rich": types.ModuleType("rich"), "rich.console": types.SimpleNamespace(
                Console=lambda file, **_: types.SimpleNamespace(print=lambda s: file.write(s + "\n")))}),
        ):
            patch.start()
            self.addCleanup(patch.stop)
        return forced

    def test_a_skill_hermes_warns_about_says_what_was_found_and_can_be_added_anyway(self):
        forced = self.skill([False, True], (False, True))
        job = self.settled("skill:a/b/c")
        self.assertEqual((job["state"], job["findings"]), ("scan", [{"what": "Pipes a download", "where": "setup.sh"}]))
        self.assertEqual(self.settled("skill:a/b/c", anyway=True)["state"], "added")
        self.assertEqual(forced, [False, True])

    def test_a_skill_hermes_never_passes_is_refused(self):
        self.skill([False], (False, None))
        self.assertEqual(self.settled("skill:a/b/c")["state"], "refused")

    def test_a_skill_that_failed_for_another_reason_says_hermess_own(self):
        self.skill([False], (True, True))
        job = self.settled("skill:a/b/c")
        self.assertEqual((job["state"], job["reason"]), ("failed", "Could not fetch it."))

    def test_a_skill_added_back_is_on_though_hermes_still_had_it_switched_off(self):
        self.skill([True], (True, True))
        switched = []
        held = [{"id": "skill:a/b/c", "local": "c", "on": False}, {"id": "skill:a/b/d", "local": "d", "on": False}]
        with mock.patch.object(market, "_added_skills", lambda profile: held), \
                mock.patch.object(market.skill_catalog, "set_enabled", lambda *args: switched.append(args)):
            self.assertEqual(self.settled("skill:a/b/c")["state"], "added")
        self.assertEqual(switched, [("bot", "c", True)])

    def test_the_plugins_every_hermes_comes_with_are_not_ones_the_bot_was_given(self):
        self.hermes(load_config=lambda: {"_default_plugins_installed": ["google"]})
        held = {"google": ("google", True), "spotify": ("spotify", False)}
        with mock.patch.object(market, "_installed_plugins", lambda: held), \
                mock.patch.object(sources, "plugin_row", side_effect=MarketError("gone", 404)):
            rows = market._added_plugins("bot")
        self.assertEqual([(row["local"], row["on"]) for row in rows], [("spotify", False)])

    def test_one_bots_adds_are_no_other_bots_and_an_old_one_is_let_go(self):
        market._settle("bot", "skill:a/b/c", "added")
        self.assertEqual(market.jobs("other"), [])
        market._jobs[("bot", "skill:a/b/c")]["at"] = time.time() - market.JOB_KEPT_S - 1
        self.assertEqual(market.jobs("bot"), [])


class AddedTests(AddTests):
    """The bot's own skills and servers as the marketplace lists them."""

    def skills(self, rows, hub=()):
        self.hermes(
            HubLockFile=lambda: types.SimpleNamespace(list_installed=lambda: list(hub))
        )
        return mock.patch.object(market.skill_catalog, "read", lambda profile: rows)

    def test_every_skill_is_listed_with_the_controls_the_host_can_offer(self):
        rows = [
            {"name": "pdf", "description": "Reads PDFs", "origin": "builtin", "enabled": True,
             "switchable": True},
            {"name": "mine", "description": "Mine", "origin": "yours", "enabled": False},
            {"name": "plug:skill", "description": "From a plugin", "origin": "plugin",
             "enabled": True, "switchable": True},
            {"name": "essential", "description": "The manual", "origin": "builtin",
             "enabled": True, "switchable": False},
            {"name": "hub-skill", "description": "From the hub", "origin": "hub",
             "enabled": True, "switchable": True},
        ]
        hub = [{"name": "hub-skill", "identifier": "o/r/hub-skill"}]
        with self.skills(rows, hub), mock.patch.object(sources, "skill_row", return_value=None), \
                mock.patch.object(market.skill_catalog, "writable", lambda: None), \
                mock.patch.object(market.skill_catalog, "removable", lambda: None):
            got = {row["local"]: row for row in market._added_skills("bot")}
        self.assertEqual(set(got), {"pdf", "mine", "plug:skill", "essential", "hub-skill"})
        self.assertEqual(got["hub-skill"]["id"], "skill:o/r/hub-skill")
        self.assertEqual(got["pdf"]["id"], "own:skill/pdf")
        self.assertFalse(got["pdf"]["removable"])
        self.assertTrue(got["mine"]["removable"])
        self.assertFalse(got["mine"]["on"])
        self.assertTrue(got["plug:skill"]["switchable"])
        self.assertFalse(got["plug:skill"]["removable"])
        self.assertFalse(got["essential"]["switchable"])
        self.assertFalse(got["essential"]["removable"])

    def test_every_server_is_listed_and_a_plugin_server_cannot_be_changed(self):
        rows = [
            {"name": "github", "state": "on", "enabled": True, "source": "config", "tools": 12},
            {"name": "notes", "state": "plugin", "enabled": True, "source": "plugin"},
        ]
        with mock.patch.object(market.mcp, "read", lambda profile: rows), \
                mock.patch.object(market.mcp, "blocks",
                                  lambda profile: {"github": {"url": "https://github.example/mcp"}}), \
                mock.patch.object(market, "_record", lambda: {}), \
                mock.patch.object(market.mcp, "writable", lambda: None), \
                mock.patch.object(market.mcp, "removable", lambda: None):
            got = {row["local"]: row for row in market._added_servers("bot")}
        self.assertEqual(set(got), {"github", "notes"})
        self.assertEqual(got["github"]["id"], "own:github")
        self.assertTrue(got["github"]["switchable"])
        self.assertTrue(got["github"]["removable"])
        self.assertEqual(got["notes"]["id"], "own:notes")
        self.assertEqual(got["notes"]["state"], "plugin")
        self.assertFalse(got["notes"]["switchable"])
        self.assertFalse(got["notes"]["removable"])

    def test_the_host_advertises_the_installed_list_shape(self):
        self.assertIn("market_installed", [name for name, _ in market.FEATURES])

    def test_an_own_skill_is_switched_and_removed_by_its_name(self):
        switched, removed = [], []
        held = [{"id": "own:skill/mine", "local": "mine", "on": True}]
        with mock.patch.object(market, "_added_skills", lambda profile: held), \
                mock.patch.object(market, "_added_servers", lambda profile: []), \
                mock.patch.object(market, "added", lambda profile: {"items": []}), \
                mock.patch.object(market.skill_catalog, "set_enabled",
                                  lambda *call: switched.append(call) or {}), \
                mock.patch.object(market.skill_catalog, "remove",
                                  lambda *call: removed.append(call) or []):
            market.switch("bot", "own:skill/mine", "mine", False)
            market.remove("bot", "own:skill/mine", "mine")
        self.assertEqual(switched, [("bot", "mine", False)])
        self.assertEqual(removed, [("bot", "mine")])


GALLERY = {"categories": ["Journal", "Reading", "Play"], "canvases": [
    {"slug": "pocket", "title": "Pocket", "summary": "Saves links. Reads them later.", "category": "Reading",
     "version": "1.2.0", "mark": "bookmark", "requires": {}, "screens": 2},
    {"slug": "newer", "title": "Newer", "summary": "Needs more.", "category": "", "version": "1",
     "mark": None, "requires": {"plugin": "9.0.0"}, "needs": "9.0.0"},
]}


class CanvasTests(AddTests):
    """The Gallery's canvases as a kind of listing (``gallery.py`` stood in for)."""

    def setUp(self):
        super().setUp()
        from plugin import gallery

        self.gallery = gallery
        for patch in (
            mock.patch.object(gallery, "listing", lambda version: GALLERY),
            mock.patch.object(gallery, "root", lambda: "https://store.example"),
            mock.patch.object(market, "_plugin_version", lambda: "0.171.0"),
            mock.patch.object(market.store, "current_path", lambda: Path("/nowhere/gots.db")),
        ):
            patch.start()
            self.addCleanup(patch.stop)

    def test_a_canvas_is_listed_by_its_slug_with_its_own_mark_and_one_that_needs_more_is_not(self):
        shelf = market.shelf("bot", "canvases", "category-reading")
        self.assertEqual([row["id"] for row in shelf["items"]], ["canvas:pocket"])
        row = shelf["items"][0]
        self.assertEqual((row["kind"], row["does"], row["canvasMark"], row["by"]),
                         ("canvas", "Saves links", "bookmark", "Gots Gallery"))
        self.assertNotIn("about", row)
        self.assertEqual(market.item("bot", "canvas:pocket")["about"], "Saves links. Reads them later.")

    def test_canvases_are_shelved_by_category_in_the_stores_order_with_the_unnamed_after(self):
        rows = [dict(GALLERY["canvases"][0], slug=slug, title=slug.title(), category=category)
                for slug, category in (("garden", "Journal"), ("games", "Play"), ("odd", "Zoo"), ("loose", ""),
                                       ("pocket", "Reading"), ("work", "Work"))]
        held = {"categories": ["Journal", "Health", "Reading", "Play"], "canvases": rows}
        with mock.patch.object(self.gallery, "listing", lambda version: held):
            home = market.home("bot", "canvases")
        self.assertEqual([(one["id"], one["title"]) for one in home["shelves"]], [
            ("category-journal", "Journal"), ("category-reading", "Reading"), ("category-play", "Play"),
            ("category-work", "Work"), ("category-zoo", "Zoo"), ("category-other", "More canvases")])
        self.assertEqual([row["id"] for row in home["shelves"][0]["items"]], ["canvas:garden"])

    def test_a_canvas_says_how_many_screenshots_it_has_and_only_a_canvas_has_any(self):
        self.assertEqual(market.item("bot", "canvas:pocket")["screens"], 2)
        with mock.patch.object(self.gallery, "screen", lambda slug, n, theme: (slug, n, theme)):
            self.assertEqual(market.screen("bot", "canvas:pocket", "2", "dark"), ("pocket", "2", "dark"))
        with self.assertRaises(MarketError) as refused:
            market.screen("bot", "skill:a/b/c", "1", "light")
        self.assertEqual(refused.exception.status, 404)

    def test_a_store_with_nothing_this_host_can_install_is_an_empty_tab_not_a_failure(self):
        for held in ({"canvases": []}, {"canvases": [GALLERY["canvases"][1]]}):
            with mock.patch.object(self.gallery, "listing", lambda version, held=held: held):
                self.assertEqual(market.home("bot", "canvases"), {"covers": [], "shelves": []})

    def test_a_search_finds_a_canvas_by_its_words(self):
        self.assertEqual([r["id"] for r in market.search("bot", "canvases", "links")["items"]], ["canvas:pocket"])
        self.assertEqual(market.search("bot", "canvases", "spotify")["items"], [])

    def test_a_gallery_that_is_down_costs_discover_its_canvas_shelf_and_nothing_else(self):
        from plugin.canvases import CanvasError

        def down(_version):
            raise CanvasError("The Gallery couldn't be reached", 502)

        with mock.patch.object(self.gallery, "listing", down), \
                mock.patch.object(market, "_shelves", lambda tab, kinds: [
                    ("start", "Start here", lambda: [sources.listing("skill", "a/b/c", "C", "", "")]),
                    ("canvases", "Canvases", market._canvas_rows)]):
            home = market.home("bot", "discover")
        self.assertEqual([one["id"] for one in home["shelves"]], ["start"])

    def test_an_add_installs_from_the_gallery_for_the_bot_the_app_named(self):
        got = {}

        def install(path, *, bot_id, slug, plugin_version, progress):
            progress("downloading", total=1024, received=512, title="Pocket")
            self.assertEqual(market.jobs("bot")[0]["download"]["received"], 512)
            self.assertEqual(market.jobs("other"), [])
            progress("installing", received=1024)
            got.update(bot_id=bot_id, slug=slug, plugin_version=plugin_version)
            return {"id": "c1"}

        with mock.patch.object(self.gallery, "install", install), \
                mock.patch.object(market.threading, "Thread", lambda target, args, **_: types.SimpleNamespace(
                    start=lambda: target(*args))):
            market.add("bot", "canvas:pocket", {}, False, "app-bot")
        job = market.jobs("bot")[0]
        self.assertEqual((job["state"], job["canvas"]), ("added", "c1"))
        self.assertEqual(job["download"], {"phase": "installing", "total": 1024,
                                           "received": 1024, "title": "Pocket"})
        self.assertEqual(got, {"bot_id": "app-bot", "slug": "pocket", "plugin_version": "0.171.0"})

    def test_what_the_gallery_refuses_is_the_adds_reason(self):
        from plugin.canvases import CanvasError

        def install(*_args, **_options):
            raise CanvasError("This canvas's file doesn't match the Gallery's index, so it wasn't installed.", 502)

        with mock.patch.object(self.gallery, "install", install):
            job = self.settled("canvas:pocket")
        self.assertEqual(job["state"], "failed")
        self.assertIn("doesn't match", job["reason"])

    def test_a_bot_has_each_canvas_from_this_store_and_none_from_another(self):
        held = [("c1", {"store": "https://store.example", "slug": "pocket"}),
                ("c2", {"store": "https://store.example", "slug": "pocket"}),
                ("c3", {"store": "https://other.example", "slug": "pocket"}),
                ("c4", {"store": "https://store.example", "slug": "gone-now"})]
        with mock.patch("plugin.canvases.gallery_sources", lambda path: held):
            rows = market._added_canvases("bot")
        self.assertEqual([(r["id"], r["local"], r["on"]) for r in rows],
                         [("canvas:pocket", "c1", True), ("canvas:pocket", "c2", True),
                          ("canvas:gone-now", "c4", True)])
        self.assertEqual(rows[2]["name"], "Gone now")

    def test_a_canvas_is_neither_switched_nor_removed_from_the_marketplace(self):
        held = [("c1", {"store": "https://store.example", "slug": "pocket"})]
        with mock.patch("plugin.canvases.gallery_sources", lambda path: held):
            with self.assertRaises(MarketError) as switched:
                market.switch("bot", "canvas:pocket", "c1", False)
            with self.assertRaises(MarketError) as removed:
                market.remove("bot", "canvas:pocket", "c1")
        self.assertEqual(switched.exception.status, 400)
        self.assertEqual(str(removed.exception), "Delete a canvas from Canvas.")


if __name__ == "__main__":
    unittest.main()
