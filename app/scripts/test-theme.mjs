/**
 * The AMOLED theme and the device's stored theme choice: its true-white and true-black tokens,
 * the contrast of its inks on those surfaces, the bot colours on its card, the AMOLED default, and
 * the record the account sync carries.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import { HUES, hubStyle } from "../src/components/coin.ts"
import { CATPPUCCIN } from "../src/lib/catppuccin.ts"
import {
  DEFAULT_THEME,
  THEMES,
  THEME_PREVIEWS,
  adoptTheme,
  applyStoredTheme,
  currentTheme,
  isThemeName,
  readThemeRecord,
  setThemeChoice,
  themeDoc,
} from "../src/lib/theme.ts"

const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")

const block = (selector) => {
  const start = css.indexOf(`${selector} {`)
  assert.notEqual(start, -1, `${selector} is declared`)
  return css.slice(start, css.indexOf("\n}", start))
}
const root = block(":root")
const dark = block(".dark")
const amoledLight = block('[data-theme="amoled"]')
const amoledDark = block('.dark[data-theme="amoled"]')

const token = (from, name) => new RegExp(`--${name}:\\s*([^;]+);`).exec(from)?.[1].trim()

/** The declared value of a token for a theme and mode, falling through the blocks that inherit it. */
function valueOf(name, theme, darkMode, depth = 0) {
  const chain =
    theme === "amoled"
      ? darkMode
        ? [amoledDark, dark, root]
        : [amoledLight, root]
      : darkMode
        ? [dark, root]
        : [root]
  for (const from of chain) {
    const found = token(from, name)
    if (!found) continue
    const alias = /^var\(--([^)]+)\)$/.exec(found)
    if (!alias) return found
    assert.ok(depth < 4, `--${name} aliases in a loop`)
    return valueOf(alias[1], theme, darkMode, depth + 1)
  }
  assert.fail(`--${name} is declared for ${theme} in ${darkMode ? "dark" : "light"}`)
}

const oklch = (value) => {
  const match = /^oklch\(([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+)%)?\)$/.exec(value)
  assert.ok(match, `not an oklch colour: ${value}`)
  return { l: Number(match[1]), c: Number(match[2]), h: Number(match[3]) }
}
const near = (actual, wanted, message) =>
  assert.ok(Math.abs(actual - wanted) < 0.0006, `${message}: ${actual} is not ${wanted}`)

const toRgb = ({ l: L, c: C, h: H }) => {
  const turn = (H * Math.PI) / 180
  const a = C * Math.cos(turn)
  const b = C * Math.sin(turn)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const linear = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
  return linear.map((one) => {
    const held = Math.max(0, Math.min(1, one))
    return held <= 0.0031308 ? 12.92 * held : 1.055 * held ** (1 / 2.4) - 0.055
  })
}
const luminance = (colour) => {
  const [r, g, b] = toRgb(colour).map((one) =>
    one <= 0.04045 ? one / 12.92 : ((one + 0.055) / 1.055) ** 2.4,
  )
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
const colourOf = (name, theme, darkMode) => oklch(valueOf(name, theme, darkMode))

test("AMOLED moves the neutral surfaces to true white in the light and true black in the dark", () => {
  near(colourOf("background", "amoled", false).l, 1, "light background")
  near(colourOf("background", "amoled", false).c, 0, "light background chroma")
  near(colourOf("card", "amoled", false).l, 1, "light card")
  near(colourOf("foreground", "amoled", false).l, 0.145, "light foreground")
  near(colourOf("muted", "amoled", false).l, 0.955, "light muted")
  near(colourOf("muted-foreground", "amoled", false).l, 0.44, "light muted foreground")
  near(colourOf("sidebar", "amoled", false).l, 0.97, "light sidebar")

  near(colourOf("background", "amoled", true).l, 0, "dark background")
  near(colourOf("background", "amoled", true).c, 0, "dark background chroma")
  near(colourOf("card", "amoled", true).l, 0.145, "dark card")
  near(colourOf("foreground", "amoled", true).l, 0.985, "dark foreground")
  near(colourOf("muted", "amoled", true).l, 0.2, "dark muted")
  near(colourOf("muted-foreground", "amoled", true).l, 0.78, "dark muted foreground")
  near(colourOf("sidebar", "amoled", true).l, 0.145, "dark sidebar")
  // Catppuccin still holds when the device has not picked AMOLED.
  near(colourOf("background", "catppuccin", true).l, 0.2429, "Mocha background")
  near(colourOf("background", "catppuccin", false).l, 0.9578, "Latte background")
})

test("AMOLED's surfaces and inks clear 4.5:1 contrast in both modes", () => {
  const pairs = [
    ["foreground", "background"],
    ["muted-foreground", "background"],
    ["destructive-ink", "background"],
    ["warning-ink", "background"],
    ["success-ink", "background"],
    ["info-ink", "background"],
    ["primary-foreground", "primary"],
  ]
  for (const darkMode of [false, true]) {
    for (const [ink, plate] of pairs) {
      const ratio = contrast(colourOf(ink, "amoled", darkMode), colourOf(plate, "amoled", darkMode))
      assert.ok(
        ratio >= 4.5,
        `${ink} on ${plate} in the ${darkMode ? "dark" : "light"}: ${ratio.toFixed(2)}`,
      )
    }
    const card = contrast(
      colourOf("foreground", "amoled", darkMode),
      colourOf("card", "amoled", darkMode),
    )
    assert.ok(card >= 4.5, `foreground on card: ${card.toFixed(2)}`)
    const mutedCard = contrast(
      colourOf("muted-foreground", "amoled", darkMode),
      colourOf("card", "amoled", darkMode),
    )
    assert.ok(mutedCard >= 4.5, `muted foreground on card: ${mutedCard.toFixed(2)}`)
  }
})

test("every bot colour reads on AMOLED's surface in both modes", () => {
  for (const darkMode of [false, true]) {
    const plate = colourOf("card", "amoled", darkMode)
    for (const { name, hue } of HUES) {
      const style = hubStyle(hue)
      const ink = oklch(String(style[darkMode ? "--hub-fg-d" : "--hub-fg-l"]))
      const ratio = contrast(ink, plate)
      assert.ok(ratio >= 4.5, `${name} in the ${darkMode ? "dark" : "light"}: ${ratio.toFixed(2)}`)
    }
  }
})

const memory = new Map()
globalThis.localStorage = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: (key) => memory.delete(key),
  clear: () => memory.clear(),
  key: (index) => [...memory.keys()][index] ?? null,
  get length() {
    return memory.size
  },
}
globalThis.document = { documentElement: { dataset: {} } }

test("the cards' previews draw each theme's own palette in both modes", () => {
  assert.equal(THEME_PREVIEWS.catppuccin.light.background, CATPPUCCIN.latte.base.hex)
  assert.equal(THEME_PREVIEWS.catppuccin.dark.background, CATPPUCCIN.mocha.base.hex)
  assert.equal(THEME_PREVIEWS.catppuccin.light.accent, CATPPUCCIN.latte.green.hex)
  assert.equal(THEME_PREVIEWS.catppuccin.dark.accent, CATPPUCCIN.mocha.green.hex)
  assert.equal(THEME_PREVIEWS.amoled.light.background, "#ffffff")
  assert.equal(THEME_PREVIEWS.amoled.light.foreground, "#0a0a0a")
  assert.equal(THEME_PREVIEWS.amoled.dark.background, "#000000")
  assert.equal(THEME_PREVIEWS.amoled.dark.card, "#0a0a0a")
  assert.equal(THEME_PREVIEWS.amoled.dark.accent, CATPPUCCIN.mocha.green.hex)
  assert.equal(THEME_PREVIEWS.catppuccin.light.mutedForeground, CATPPUCCIN.latte.subtext1.hex)
  assert.equal(THEME_PREVIEWS.catppuccin.dark.mutedForeground, CATPPUCCIN.mocha.subtext1.hex)
  const darkMuted = colourOf("muted-foreground", "catppuccin", true)
  near(darkMuted.l, CATPPUCCIN.mocha.subtext1.l, "dark muted foreground lightness")
  near(darkMuted.c, CATPPUCCIN.mocha.subtext1.c, "dark muted foreground chroma")
  assert.ok(
    Math.abs(darkMuted.h - CATPPUCCIN.mocha.subtext1.h) < 0.006,
    "dark muted foreground hue",
  )
})

test("the stored theme is AMOLED until a device picks one, and the pick keeps its clock", () => {
  memory.clear()
  assert.equal(DEFAULT_THEME, "amoled")
  assert.deepEqual(
    THEMES.map((theme) => theme.label),
    ["AMOLED", "Catppuccin"],
    "the themes stand alphabetically",
  )
  assert.deepEqual(readThemeRecord(), { value: "amoled", at: 0 })
  applyStoredTheme()
  assert.equal(globalThis.document.documentElement.dataset.theme, "amoled")

  const picked = setThemeChoice("catppuccin", 1000)
  assert.deepEqual(picked, { value: "catppuccin", at: 1000 })
  assert.equal(currentTheme(), "catppuccin")
  assert.equal(globalThis.document.documentElement.dataset.theme, "catppuccin")
  assert.ok(memory.has("gots-next:theme-choice"), "kept under the theme choice key")
  assert.ok(!memory.has("gots-next:theme"), "apart from next-themes' mode key")

  // A clock behind the stored one still moves forward, so the two devices cannot tie.
  const back = setThemeChoice("amoled", 500)
  assert.deepEqual(back, { value: "amoled", at: 1001 })
  // Picking the theme already in use writes nothing.
  assert.deepEqual(setThemeChoice("amoled", 2000), back)
})

test("the account's theme record replaces this device's choice and an unknown value changes nothing", () => {
  memory.clear()
  setThemeChoice("catppuccin", 1000)
  assert.deepEqual(themeDoc(), { theme: { at: 1000, value: "catppuccin" } })

  assert.equal(adoptTheme({ at: 2000, value: "amoled" }), true)
  assert.deepEqual(readThemeRecord(), { value: "amoled", at: 2000 })
  assert.equal(globalThis.document.documentElement.dataset.theme, "amoled")

  assert.equal(adoptTheme({ at: 3000, value: "neon" }), false)
  assert.equal(adoptTheme(undefined), false)
  assert.deepEqual(readThemeRecord(), { value: "amoled", at: 2000 })
  assert.equal(isThemeName("catppuccin"), true)
  assert.equal(isThemeName("neon"), false)
})
