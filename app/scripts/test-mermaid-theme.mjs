/**
 * A diagram is drawn in this app's own colours: the tokens the page resolves where the drawing
 * stands, mapped onto mermaid's `base` theme. Every colour mermaid is handed is a plain hex, because
 * its sanitiser drops anything else, and every colour its words are drawn on reads at 4.5:1.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  contrast,
  DIAGRAM_TOKENS,
  inkOn,
  mermaidTheme,
  readColour,
} from "../src/lib/mermaid-theme.ts"

/** The colours the page resolves in each mode, as the browser answers them, in hex. */
const LIGHT = {
  surface: "#f4f4f5",
  ink: "#23243a",
  tokens: {
    background: "#f4f4f5",
    foreground: "#23243a",
    card: "#f4f4f5",
    muted: "#ededeF",
    "muted-foreground": "#6a6b7d",
    border: "#dcdce2",
    accent: "#ededeF",
    warning: "#c98a1e",
    destructive: "#c33b4b",
  },
}

const DARK = {
  surface: "#3b3b4b",
  ink: "#dcdce8",
  tokens: {
    background: "#272733",
    foreground: "#dcdce8",
    card: "#3b3b4b",
    muted: "#4a4a5c",
    "muted-foreground": "#c6c8d4",
    border: "#4a4a5c",
    accent: "#4a4a5c",
    warning: "#e8c063",
    destructive: "#f07b81",
  },
}

const hex = /^#[0-9a-f]{6}$/

/** Every variable mermaid is handed, in each palette. */
function drawn(palette) {
  return Object.entries(mermaidTheme(palette))
}

test("every colour handed to mermaid is a plain hex", () => {
  for (const palette of [LIGHT, DARK])
    for (const [name, colour] of drawn(palette))
      assert.ok(hex.test(colour), `${name} is a plain hex (${colour})`)
})

test("the drawing stands on the surface it was read from, not on another", () => {
  assert.equal(mermaidTheme(LIGHT).background, LIGHT.surface)
  assert.equal(mermaidTheme(DARK).background, DARK.surface)
})

test("the words read against the surface, and against every box they are drawn on", () => {
  for (const palette of [LIGHT, DARK]) {
    const theme = mermaidTheme(palette)
    assert.equal(theme.textColor, palette.ink)
    for (const name of ["mainBkg", "secondaryColor", "tertiaryColor", "clusterBkg"]) {
      const ratio = contrast(theme[name], theme.primaryTextColor)
      assert.ok(ratio >= 4.5, `${name} reads under the words in ${palette === LIGHT ? "light" : "dark"} (${ratio.toFixed(2)}:1)`)
    }
  }
})

test("a box the page's own token already reads on is the page's box", () => {
  assert.equal(mermaidTheme(DARK).mainBkg, DARK.tokens.card)
})

test("a box the page's token cannot read on is a shade of the surface instead", () => {
  // A light card on a dark plate: white under near-white words is 1.03:1, so the box is derived.
  const onDark = {
    surface: "#171717",
    ink: "#fafafa",
    tokens: { card: "#ffffff", muted: "#f0f0f0", border: "#e5e5e5" },
  }
  const theme = mermaidTheme(onDark)
  assert.notEqual(theme.mainBkg, "#ffffff")
  assert.ok(contrast(theme.mainBkg, theme.primaryTextColor) >= 4.5)
  assert.ok(contrast(theme.mainBkg, onDark.surface) < 2, "and stays close to the plate it sits on")
})

test("a token with an alpha is mixed into the surface rather than handed on", () => {
  const theme = mermaidTheme({
    surface: "#ffffff",
    ink: "#0a0a0a",
    tokens: { muted: "#7c3aed22" },
  })
  assert.ok(hex.test(theme.secondaryColor), theme.secondaryColor)
  assert.notEqual(theme.secondaryColor, "#7c3aed")
})

test("a page that hands no tokens still draws, from the surface and its words", () => {
  const theme = mermaidTheme({ surface: "#ffffff", ink: "#0a0a0a", tokens: {} })
  for (const [, colour] of Object.entries(theme)) assert.ok(hex.test(colour), colour)
  assert.ok(
    contrast(theme.mainBkg, theme.primaryTextColor) >= 4.5,
    "a box with no token of its own reads under the words, and its border is what tells it from the page",
  )
  assert.notEqual(theme.lineColor, theme.background, "and connectors are not the page")
})

test("the ink is the surface's own contrast where the element brings none", () => {
  assert.equal(inkOn("#171717"), "#fafafa")
  assert.equal(inkOn("#ffffff"), "#0a0a0a")
})

test("a colour is read as hex, and anything else is not read at all", () => {
  assert.equal(readColour("#ABC"), "#aabbcc")
  assert.equal(readColour("#AABBCC"), "#aabbcc")
  assert.equal(readColour("#aabbcc80"), "#aabbcc80", "a token with an alpha keeps it")
  assert.equal(readColour("oklch(0.4 0.03 280)"), undefined)
  assert.equal(readColour(""), undefined)
  assert.equal(readColour(undefined), undefined)
})

test("every token a diagram may read is one the app's palette defines", async () => {
  assert.deepEqual(DIAGRAM_TOKENS, [
    "background",
    "foreground",
    "card",
    "muted",
    "muted-foreground",
    "border",
    "accent",
    "warning",
    "destructive",
  ])
  // A token the palette does not define resolves to nothing in the browser, and the drawing falls back.
  const { readFile } = await import("node:fs/promises")
  const css = await readFile(new URL("../src/index.css", import.meta.url), "utf8")
  for (const token of DIAGRAM_TOKENS)
    assert.ok(css.includes(`--${token}:`), `index.css defines --${token}`)
})
