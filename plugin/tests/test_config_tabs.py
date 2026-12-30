"""Tests for the host's config tabs (``plugin/general.py``).

A bot's Hermes settings are the host's own config tabs, one page each, and every page is the same
three answers: the rows are the keys the tab's own category files and no other tab's, a key the page
cannot write back is left out rather than drawn as a dead field, and a write is one dotted path with
its siblings untouched. The tab's feature is advertised only where the host's schema carries that
category, so a host without one draws no row rather than a page that could only fail.
"""

from __future__ import annotations

from pathlib import Path

import unittest

from plugin import general

from .test_general import GeneralHost

SCHEMA = {
    "browser.inactivity_timeout": {"type": "number", "category": "browser"},
    "browser.command_timeout": {"type": "number", "category": "browser"},
    "browser.headed": {"type": "boolean", "category": "browser"},
    "browser.executable_path": {"type": "string", "category": "browser"},
    "browser.chromium_args": {"type": "list", "category": "browser"},
    "browser.camofox": {"type": "object", "category": "browser"},
    "terminal.backend": {
        "type": "select",
        "category": "terminal",
        "options": ["local", "docker"],
    },
    "terminal.timeout": {"type": "number", "category": "terminal"},
    "tts.provider": {"type": "string", "category": "tts"},
    "tts.edge.voice": {"type": "string", "category": "tts"},
    "vault.onepassword.enabled": {"type": "boolean", "category": "vault"},
    "vault.bitwarden.binary_path": {"type": "string", "category": "vault"},
    "delegation.max_iterations": {"type": "number", "category": "delegation"},
    # General's own keys, and the two the app writes on its own rows.
    "session.terminal_continue": {"type": "boolean", "category": "general"},
    "timezone": {"type": "select", "category": "general", "options": ["", "UTC"]},
    # The tab with its own page: none of the config tabs draws it.
    "stt.enabled": {"type": "boolean", "category": "stt"},
}

DEFAULTS = {
    "browser": {
        "inactivity_timeout": 120,
        "command_timeout": 30,
        "headed": False,
        "engine": "auto",
        "executable_path": "",
        "chromium_args": [],
    },
    "terminal": {"backend": "local", "timeout": 300},
    "tts": {"provider": "edge"},
    "vault": {"onepassword": {"enabled": True}, "bitwarden": {"binary_path": ""}},
    "delegation": {"max_iterations": 250},
    "stt": {"enabled": True},
}

CONFIG = {"browser": {"headed": True, "inactivity_timeout": 240}, "terminal": {"timeout": 600}}


def read(tab: str, **kwargs):
    options = {"schema": SCHEMA, "defaults": DEFAULTS}
    options.update(kwargs)
    with GeneralHost(**options):
        return general.read(Path("/tmp/config.yaml"), tab)


class TabTableTest(unittest.TestCase):

    def test_the_tabs_are_the_hosts_config_tabs_in_the_dashboards_order(self) -> None:
        self.assertEqual(
            general.HOST_TABS,
            ("general", "terminal", "delegation", "browser", "tts", "stt", "vault"),
            "one row per tab the app draws, in the order the Dashboard lists them",
        )

    def test_each_tab_names_its_page_and_its_words(self) -> None:
        self.assertEqual(
            tuple(general.LABELS[tab] for tab in general.HOST_TABS),
            ("General", "Terminal", "Delegation", "Browser", "Text-to-speech", "Speech-to-text", "Vault"),
        )


class TabReadTest(unittest.TestCase):

    def test_a_tab_draws_its_own_keys_and_no_other_tab_s(self) -> None:
        payload = read("browser")
        keys = [row["key"] for row in payload["fields"]]
        self.assertIn("browser.headed", keys)
        self.assertIn("browser.chromium_args", keys)
        self.assertNotIn("terminal.backend", keys)
        self.assertNotIn("timezone", keys)

    def test_a_shape_the_page_cannot_write_is_left_out(self) -> None:
        payload = read("browser")
        keys = [row["key"] for row in payload["fields"]]
        self.assertNotIn("browser.camofox", keys, "an object is another page's shape, not a row")

    def test_a_type_this_app_has_no_row_for_is_the_text_it_holds(self) -> None:
        schema = dict(SCHEMA)
        schema["browser.notes"] = {"type": "multiline", "category": "browser"}
        defaults = {"browser": {**DEFAULTS["browser"], "notes": ""}}
        with GeneralHost(schema=schema, defaults=defaults) as host:
            payload = general.read(Path("/tmp/config.yaml"), "browser")
        rows = {row["key"]: row for row in payload["fields"]}
        self.assertEqual(
            rows["browser.notes"]["kind"],
            "string",
            "a host that names a type differently gets a row, not a hole",
        )

    def test_only_the_keys_the_file_holds_are_values(self) -> None:
        payload = read("browser", config=dict(CONFIG))
        self.assertEqual(payload["values"]["browser.headed"], True)
        self.assertEqual(payload["values"]["browser.inactivity_timeout"], 240)
        self.assertNotIn("browser.command_timeout", payload["values"], "the file doesn't hold it")
        self.assertEqual(payload["defaults"]["browser.command_timeout"], 30)

    def test_each_tab_draws_only_its_own_category(self) -> None:
        for tab in general.HOST_TABS:
            payload = read(tab)
            for row in payload["fields"]:
                self.assertEqual(
                    SCHEMA[row["key"]]["category"],
                    tab,
                    f"{row['key']} is filed on {tab}'s page and nowhere else",
                )


class SectionTest(unittest.TestCase):
    """The card a row is filed under: the path segment after the tab's own name."""

    def sections(self, tab):
        return {row["key"]: row["section"] for row in read(tab)["fields"]}

    def test_a_tabs_own_name_is_not_a_caption(self) -> None:
        for tab in ("browser", "terminal", "delegation"):
            for key, section in self.sections(tab).items():
                self.assertEqual(section, "", f"{key} sits in {tab}'s one card")

    def test_a_nested_key_is_filed_under_the_segment_after_the_tab(self) -> None:
        self.assertEqual(self.sections("tts")["tts.edge.voice"], "edge")
        self.assertEqual(self.sections("tts")["tts.provider"], "", "a bare key has no section")
        self.assertEqual(self.sections("vault")["vault.onepassword.enabled"], "onepassword")
        self.assertEqual(self.sections("vault")["vault.bitwarden.binary_path"], "bitwarden")

    def test_general_keeps_the_first_segment_of_a_key_it_does_not_own(self) -> None:
        sections = self.sections("general")
        self.assertEqual(sections["session.terminal_continue"], "session")
        self.assertEqual(sections["timezone"], "")


class TabWriteTest(unittest.TestCase):

    def write(self, tab, key, value, config=None):
        with GeneralHost(schema=SCHEMA, defaults=DEFAULTS, config=config if config else {}):
            general.set_value(Path("/tmp/config.yaml"), key, value, tab=tab)

    def test_a_write_is_one_dotted_path_and_leaves_its_siblings(self) -> None:
        with GeneralHost(
            schema=SCHEMA, defaults=DEFAULTS, config={"browser": {"headed": False, "engine": "auto"}}
        ) as host:
            general.set_value(Path("/tmp/config.yaml"), "browser.headed", True, tab="browser")
        self.assertEqual(host.writes, [("browser.headed", True)])
        self.assertEqual(host.config["browser"], {"headed": True, "engine": "auto"})

    def test_a_key_of_another_tab_is_refused_before_any_write(self) -> None:
        with self.assertRaises(ValueError):
            self.write("browser", "terminal.timeout", 600)

    def test_clearing_a_key_hands_it_back_to_the_host(self) -> None:
        with GeneralHost(schema=SCHEMA, defaults=DEFAULTS, config=dict(CONFIG)) as host:
            general.set_value(Path("/tmp/config.yaml"), "browser.headed", None, tab="browser")
        self.assertEqual(host.writes, [("browser.headed", None)])
        self.assertNotIn("headed", host.config["browser"])


class TabGateTest(unittest.TestCase):

    def test_every_tab_carries_the_feature_its_page_is_gated_on(self) -> None:
        self.assertEqual(
            [name for name, _ in general.FEATURES],
            [
                "general_page",
                "terminal_page",
                "delegation_page",
                "browser_page",
                "tts_page",
                "stt_page",
                "vault_page",
            ],
            "the first entry gates the family, so a host with no schema offers none of them",
        )

    def test_a_tab_the_host_has_no_category_for_is_not_advertised(self) -> None:
        gates = dict(general.FEATURES)
        without_vault = {
            key: entry for key, entry in SCHEMA.items() if entry.get("category") != "vault"
        }
        with GeneralHost(schema=without_vault, defaults=DEFAULTS):
            self.assertIsNone(gates["general_page"]())
            self.assertIsNone(gates["browser_page"]())
            self.assertIsNotNone(gates["vault_page"](), "no vault category on this host")

    def test_a_host_without_a_schema_offers_nothing(self) -> None:
        gates = dict(general.FEATURES)
        with GeneralHost(schema_available=False):
            self.assertIsNotNone(gates["browser_page"]())
