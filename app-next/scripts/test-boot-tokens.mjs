/**
 * The first paint in `index.html` runs before the stylesheet that holds the tokens has loaded, so
 * its colours and motion are literals. Each one must still be a token's value: a background that
 * drifts from its theme's would flash at startup, and an intro colour that drifts from the Android
 * splash would show a seam at the hand-over.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import { THEME_PREVIEWS } from "../src/lib/theme.ts"

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8")
const html = read("../index.html")
const style = html.slice(html.indexOf("<style>"), html.indexOf("</style>"))
const css = read("../src/index.css")
const splash = (dir) =>
  read(`../android/app/src/main/res/${dir}/splash.xml`)
    .match(/name="splash_background">(#[0-9A-Fa-f]{6})</)[1]
    .toLowerCase()

/** The background `index.html` paints for a selector, exactly as written. */
function background(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const found = style.match(
    new RegExp(`(?:^|\\n)\\s*${escaped} \\{ background: (#[0-9a-f]{6}); \\}`),
  )
  assert.ok(found, `index.html paints no background for ${selector}`)
  return found[1]
}

test("the first paint is each theme's own background in each mode", () => {
  assert.equal(background("html"), THEME_PREVIEWS.amoled.light.background)
  assert.equal(background("html.dark"), THEME_PREVIEWS.amoled.dark.background)
  assert.equal(
    background('html[data-theme="catppuccin"]'),
    THEME_PREVIEWS.catppuccin.light.background.toLowerCase(),
  )
  assert.equal(
    background('html.dark[data-theme="catppuccin"]'),
    THEME_PREVIEWS.catppuccin.dark.background.toLowerCase(),
  )
})

test("the intro is the Android splash's colour in each mode", () => {
  assert.equal(background(".dark #boot"), splash("values-night"))
  assert.equal(background("html[data-boot-native] #boot"), splash("values"))
  const dark = style.match(
    /@media \(prefers-color-scheme: dark\) \{\s*html\[data-boot-native\] #boot \{ background: (#[0-9a-f]{6}); \}/,
  )
  assert.ok(dark, "the native intro does not follow the phone's dark mode")
  assert.equal(dark[1], splash("values-night"))
})

test("the intro moves on the app's motion tokens", () => {
  const tokens = Object.fromEntries(
    [...css.matchAll(/--((?:dur|ease)-[a-z0-9-]+):\s*([^;]+);/g)].map(([, name, value]) => [
      name,
      value.trim(),
    ]),
  )
  const durations = new Set(
    Object.entries(tokens)
      .filter(([n]) => n.startsWith("dur-"))
      .map(([, v]) => v),
  )
  const curves = new Set(
    Object.entries(tokens)
      .filter(([n]) => n.startsWith("ease-"))
      .map(([, v]) => v),
  )
  const moves = [...style.matchAll(/boot-[a-z-]+ (\d+ms) (cubic-bezier\([^)]*\)|linear)/g)]
  assert.ok(moves.length >= 5, "the intro's animations were not found")
  for (const [move, duration, curve] of moves) {
    assert.ok(durations.has(duration), `${move}: ${duration} is no --dur-* token`)
    if (curve !== "linear") assert.ok(curves.has(curve), `${move}: ${curve} is no --ease-* token`)
  }
})
