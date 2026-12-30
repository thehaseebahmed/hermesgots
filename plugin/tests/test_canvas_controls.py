"""The two standard controls a canvas page copies, held to what the craft skill promises them.

They live as marked regions of `plugin/skills/canvas-craft/references/controls-demo.html` — the page a
reader is shown and the one file the app would draw — with each reference file holding those regions'
own bytes. So the checks read the demo, and what the reader approved cannot drift from what passes
without the identity test going red.
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

from plugin.canvases import CanvasError, FILE_BYTES, scan

ROOT = Path(__file__).resolve().parents[2]
SKILL = ROOT / "plugin" / "skills" / "canvas-craft"
REFERENCES = SKILL / "references"
DEMO = REFERENCES / "controls-demo.html"
DOCUMENT = ROOT / "app" / "src" / "lib" / "canvas-document.ts"

# A control's block: `gots:<control>:<part>` opens it and `:end` closes it, in either comment syntax,
# since the css blocks sit in a `<style>` and the markup and script blocks in the page.
OPEN = re.compile(r"(?:<!--|/\*)\s*gots:(?P<control>[a-z]+):(?P<part>[a-z]+)\s*(?:-->|\*/)")
END = re.compile(r"(?:<!--|/\*)\s*gots:(?P<control>[a-z]+):(?P<part>[a-z]+):end\s*(?:-->|\*/)")
# The controls the shelf ships, and the three parts each one is: the class rule and the region check
# are both built from these, so a third control joins them in one place.
CONTROLS = ("sheet", "tabbar")
PARTS = ("css", "markup", "script")
# The file each control is written down in, since one of the two is hyphenated in its own name.
FILE_FOR = {"sheet": "bottom-sheet.md", "tabbar": "bottom-tab-bar.md"}
# Every class a block may name, and nothing else: the family, and a part of one.
CLASS = re.compile(rf"^gots-(?:{'|'.join(CONTROLS)})(?:__[a-z-]+)?$")
# A colour written by hand. Black is the one the controls may write, and only as a literal of its own.
LITERAL = re.compile(r"(?i)(#[0-9a-f]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color)\([^)]*\))")
BLACK = re.compile(r"(?i)^rgb\(0 0 0 / 0?\.\d+\)$")
FENCE = re.compile(r"```[a-z]*\n(.*?)```", re.S)
LINK = re.compile(r"\]\(([^)\s]+)\)")
TOKEN_USE = re.compile(r"var\((--[a-z-]+)")
PROPERTY = re.compile(r"^\s*(--[a-z-]+)\s*:", re.M)


def tokens() -> set[str]:
    """The names the app writes onto a canvas, read from the one place that sends them."""
    source = DOCUMENT.read_text(encoding="utf-8")
    block = re.search(r"export const TOKENS = \[(.*?)\]", source, re.S)
    assert block, "canvas-document.ts no longer declares TOKENS where this reads it"
    return set(re.findall(r'"([a-z-]+)"', block.group(1)))


def demo() -> str:
    return DEMO.read_text(encoding="utf-8")


def regions(text: str) -> dict[tuple[str, str], str]:
    """Every marked region of the demo, by control and part."""
    found: dict[tuple[str, str], str] = {}
    for marker in OPEN.finditer(text):
        control, part = marker.group("control"), marker.group("part")
        close = END.search(text, marker.end())
        assert close, f"gots:{control}:{part} opens and never closes"
        assert (close.group("control"), close.group("part")) == (control, part), (
            f"gots:{control}:{part} is closed by gots:{close.group('control')}:{close.group('part')}"
        )
        found[(control, part)] = text[marker.end() : close.start()].strip()
    return found


def blocks() -> dict[tuple[str, str], str]:
    found = regions(demo())
    expected = {(control, part) for control in CONTROLS for part in PARTS}
    assert set(found) == expected, f"the demo's regions are {sorted(found)}, not {sorted(expected)}"
    return found


def classes_in(source: str) -> set[str]:
    names: set[str] = set()
    for value in re.findall(r'class="([^"]*)"', source):
        names.update(value.split())
    return names


def defined_in(css: str) -> set[str]:
    return set(re.findall(r"\.(gots-[a-z_-]+)", css))


class ThePageTest(unittest.TestCase):
    """The demo is a page the app would draw, and both controls are on it."""

    def test_the_demo_page_is_a_canvas(self) -> None:
        text = demo()
        try:
            scan(text)
        except CanvasError as refused:
            self.fail(f"the app would refuse this page: {refused}")
        self.assertLess(len(text.encode()), FILE_BYTES, "a canvas is 256 KB at most")

    def test_every_part_of_both_controls_is_marked(self) -> None:
        blocks()

    def test_the_palette_is_the_apps_and_is_scoped_to_the_demo(self) -> None:
        text = demo()
        declared = set(PROPERTY.findall(text))
        self.assertEqual(
            {name for name in declared if not name.startswith("--gots-")},
            {"--" + name for name in tokens()},
            "the demo declares the app's eighteen names and no others",
        )
        # Scoped and at zero specificity: the demo draws on its own, and the app's own :root still
        # wins inside the app, so a hosted copy is never painted with these values.
        self.assertRegex(text, r":where\(html\.demo\) \{", "the palette is scoped to the demo")


class TheTokensTest(unittest.TestCase):
    """Colour is the app's, spent by name — with black as the one literal the controls may write."""

    def spenders(self) -> list[tuple[str, str]]:
        found = [(f"demo:{c}:{p}", text) for (c, p), text in blocks().items()]
        for path in sorted(REFERENCES.glob("*.md")):
            for index, body in enumerate(FENCE.findall(path.read_text(encoding="utf-8"))):
                found.append((f"{path.name}#{index}", body))
        return found

    def test_every_block_spends_the_tokens_the_page_is_given(self) -> None:
        allowed = tokens()
        for where, text in self.spenders():
            for name in TOKEN_USE.findall(text):
                bare = name[2:]
                # A block may declare its own property under its own name, and read that.
                if bare.startswith("gots-"):
                    self.assertIn(f"{name}:", text, f"{where} reads {name} and never declares it")
                    continue
                self.assertIn(bare, allowed, f"{where} spends {name}, which a canvas is not given")

    def test_the_only_colour_written_by_hand_is_black(self) -> None:
        for where, text in self.spenders():
            for literal in LITERAL.findall(text):
                self.assertTrue(
                    BLACK.match(literal),
                    f"{where} writes the colour {literal}: a canvas spends tokens, and black for a scrim",
                )


class TheSheetTest(unittest.TestCase):
    """The sheet is Material's modal sheet, in the app's measures, at three widths."""

    def setUp(self) -> None:
        self.blocks = blocks()
        self.css = self.blocks[("sheet", "css")]
        self.markup = self.blocks[("sheet", "markup")]

    def test_a_phone_gets_a_sheet_and_a_tablet_a_centred_one_and_a_desk_a_drawer(self) -> None:
        for measure, why in (
            ("28px 28px", "the sheet's top corners are 28px"),
            ("85dvh", "a sheet takes 85% of the height at most"),
            ("max-width: 640px", "a sheet is 640px at most"),
            ("min-width: 1024px", "the drawer starts at 1024px"),
            ("clamp(412px, 33.33vw, 549px)", "the drawer is a third of the viewport, floored like the app"),
            ("border-radius: 16px 0 0 16px", "a drawer's inner corners are 16px"),
            ("env(safe-area-inset-bottom)", "the last row stays clear of the home bar"),
            ("prefers-reduced-motion", "motion is guarded"),
        ):
            self.assertIn(measure, self.css, why)

    def test_the_sheet_is_a_dialog_that_closes_by_its_own_means(self) -> None:
        self.assertIn('<dialog class="gots-sheet"', self.markup, "the sheet is a native dialog")
        self.assertIn("::backdrop", self.css, "the scrim is the dialog's backdrop")
        script = self.blocks[("sheet", "script")]
        self.assertIn("showModal()", script, "a modal dialog goes to the top layer")
        self.assertIn('addEventListener("click"', script, "a press on the scrim closes it")
        self.assertIn("pointerdown", script, "the handle drags")

    def test_the_sheet_is_a_card_because_a_canvas_has_no_popover(self) -> None:
        self.assertIn("background: var(--card)", self.css)
        self.assertNotIn("var(--popover)", self.css, "a canvas is given no --popover")

    def test_where_the_panel_sits_is_never_an_open_state(self) -> None:
        """A closing dialog keeps `display: flex` for the length of its exit, and every other
        property on `[open]` falls back at once. Alignment declared there drops on the exit's first
        frame: the sheet stretches to its `max-height` as it leaves and the drawer jumps across the
        screen. It belongs on the dialog, where it holds for the whole way out."""
        for selector, body in re.findall(r"(\.gots-sheet(?:\[open\])?)\s*\{([^}]*)\}", self.css):
            if not selector.endswith("[open]"):
                continue
            for alignment in ("align-items", "justify-content"):
                self.assertNotIn(
                    alignment,
                    body,
                    f"{selector} carries {alignment}: the exit keeps the display and loses the alignment",
                )


class TheTabBarTest(unittest.TestCase):
    """The bar holds three to five destinations, one of them current, in memory only."""

    def setUp(self) -> None:
        self.blocks = blocks()
        self.markup = self.blocks[("tabbar", "markup")]
        self.script = self.blocks[("tabbar", "script")]
        self.html = demo()

    def test_three_to_five_destinations_and_one_current(self) -> None:
        keys = re.findall(r'data-gots-tab="([a-z-]+)"', self.markup)
        self.assertGreaterEqual(len(keys), 3, "a tab bar is three destinations at least")
        self.assertLessEqual(len(keys), 5, "a tab bar is five destinations at most")
        self.assertEqual(self.markup.count('aria-current="page"'), 1, "exactly one destination is current")

    def test_every_destination_has_its_panel(self) -> None:
        keys = set(re.findall(r'data-gots-tab="([a-z-]+)"', self.markup))
        panels = set(re.findall(r'data-gots-panel="([a-z-]+)"', self.html))
        self.assertEqual(keys, panels, "each destination reveals a panel, and each panel has a destination")

    def test_the_state_is_on_the_page_and_never_in_its_data(self) -> None:
        self.assertNotIn("canvas.data", self.script, "a tab is not something a canvas stores")
        self.assertIn("aria-current", self.script, "the current destination is ARIA, so a reader hears it")

    def test_the_icons_are_asked_for_inside_the_block(self) -> None:
        self.assertIn('<script data-canvas-lib="icons"></script>', self.script)
        self.assertIn("lucide.createIcons()", self.script)
        self.assertIn('data-lucide="', self.markup, "a block that asks for icons draws some")


class TheContractTest(unittest.TestCase):
    """One family of names, parts inside it, and no class carrying a state."""

    def test_every_class_a_block_names_is_the_family_and_a_part(self) -> None:
        for (control, part), text in blocks().items():
            if part != "markup":
                continue
            for name in classes_in(text):
                self.assertTrue(CLASS.match(name), f"gots:{control}:markup names the class {name}")

    def test_every_class_a_block_names_is_defined_by_its_own_css(self) -> None:
        for control in CONTROLS:
            defined = defined_in(blocks()[(control, "css")])
            for name in classes_in(blocks()[(control, "markup")]):
                self.assertIn(name, defined, f"{name} is in the markup and in no rule of its own block")

    def test_no_class_carries_a_state(self) -> None:
        for (control, _), text in blocks().items():
            for name in classes_in(text):
                for state in ("is-", "open", "active", "closing", "current"):
                    self.assertNotIn(
                        state,
                        name.split("__")[-1],
                        f"{control}'s class {name} carries a state: a state is an attribute",
                    )


class TheReferenceTest(unittest.TestCase):
    """Each control's reference holds the demo's own bytes, so the page shown is the page copied."""

    def references(self) -> dict[str, str]:
        """Each control's file — the index is prose about them, not one of them."""
        return {
            path.name: path.read_text(encoding="utf-8")
            for path in sorted(REFERENCES.glob("*.md"))
            if path.name != "controls.md"
        }

    def test_each_reference_block_is_a_region_of_its_own_control(self) -> None:
        page = regions(demo())
        references = self.references()
        self.assertEqual(
            set(references),
            set(FILE_FOR.values()),
            "the shelf ships one file per control, named for it",
        )
        for control, file in FILE_FOR.items():
            fenced = [body.strip("\n") for body in FENCE.findall(references[file])]
            self.assertEqual(
                fenced,
                [page[(control, part)].strip("\n") for part in PARTS],
                f"{file}'s blocks are not its own control's regions, byte for byte, in css, markup and script order",
            )


class ShelfTest(unittest.TestCase):
    """The craft skill stays something a session reads mid-task, and names every control it ships."""

    def test_the_skill_stays_under_its_cap(self) -> None:
        text = (SKILL / "SKILL.md").read_text(encoding="utf-8")
        # 3,335 bytes before the controls section; 4,200 leaves room for the table and the next control.
        self.assertLessEqual(len(text.encode()), 4_200, "canvas-craft/SKILL.md is read in the middle of a task")

    def test_the_skill_points_at_the_controls(self) -> None:
        text = (SKILL / "SKILL.md").read_text(encoding="utf-8")
        for name in ("references/controls.md", "references/bottom-sheet.md", "references/bottom-tab-bar.md"):
            self.assertIn(name, text, f"SKILL.md never names {name}")

    def test_every_reference_is_reachable(self) -> None:
        index = (REFERENCES / "controls.md").read_text(encoding="utf-8")
        for path in sorted(REFERENCES.iterdir()):
            if path.name in {"controls.md"}:
                continue
            self.assertIn(path.name, index, f"references/{path.name} is shipped and never named")

    def test_every_link_in_the_shelf_resolves(self) -> None:
        for markdown in [SKILL / "SKILL.md", *sorted(REFERENCES.glob("*.md"))]:
            links = [link for link in LINK.findall(markdown.read_text(encoding="utf-8")) if not link.startswith(("http", "#"))]
            for link in links:
                target = (markdown.parent / link).resolve()
                self.assertTrue(target.is_file(), f"{markdown.name} links to {link}, which is not there")
        index = LINK.findall((REFERENCES / "controls.md").read_text(encoding="utf-8"))
        self.assertGreaterEqual(len(index), 2, "the index links to each control's file")


if __name__ == "__main__":
    unittest.main()
