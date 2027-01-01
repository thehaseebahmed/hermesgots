/** The app's colours come from Catppuccin: Latte in the light, Mocha in the dark, bots included. */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import { HUB_CLASS, HUES, accentForHue, hubColor, hubStyle } from "../src/components/coin.ts"
import { CATPPUCCIN } from "../src/lib/catppuccin.ts"

const Oklch = (colour) =>
  `oklch(${colour.l.toFixed(4)} ${colour.c.toFixed(4)} ${colour.h.toFixed(2)})`
const numbers = (value) => {
  const match = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(value ?? "")
  assert.ok(match, `not an oklch colour: ${value}`)
  return match.slice(1).map(Number)
}
const sameColour = (a, b) => {
  const [al, ac, ah] = numbers(a)
  const [bl, bc, bh] = numbers(b)
  return Math.abs(al - bl) < 0.00006 && Math.abs(ac - bc) < 0.00006 && Math.abs(ah - bh) < 0.006
}

const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
const design = readFileSync(new URL("../DESIGN.md", import.meta.url), "utf8")
const root = css.slice(css.indexOf(":root {"), css.indexOf("\n.dark {"))
const dark = css.slice(css.indexOf("\n.dark {"), css.indexOf("\n@keyframes"))

const token = (block, name) => new RegExp(`--${name}:\\s*([^;]+);`).exec(block)?.[1].trim()

test("the palette carries Catppuccin's Latte and Mocha values", () => {
  assert.equal(CATPPUCCIN.latte.base.hex, "#eff1f5")
  assert.equal(CATPPUCCIN.latte.text.hex, "#4c4f69")
  assert.equal(CATPPUCCIN.latte.green.hex, "#40a02b")
  assert.equal(CATPPUCCIN.mocha.base.hex, "#1e1e2e")
  assert.equal(CATPPUCCIN.mocha.text.hex, "#cdd6f4")
  assert.equal(CATPPUCCIN.mocha.green.hex, "#a6e3a1")
})

test("the theme tokens are Latte in the light and Mocha in the dark", () => {
  const check = (block, name, colour) =>
    assert.ok(
      sameColour(token(block, name), Oklch(colour)),
      `${name}: ${token(block, name)} is not ${Oklch(colour)}`,
    )
  check(root, "background", CATPPUCCIN.latte.base)
  check(root, "foreground", CATPPUCCIN.latte.text)
  check(root, "primary", CATPPUCCIN.latte.green)
  check(root, "card", CATPPUCCIN.latte.base)
  check(root, "muted", CATPPUCCIN.latte.mantle)
  check(root, "ring", CATPPUCCIN.latte.lavender)

  check(dark, "background", CATPPUCCIN.mocha.base)
  check(dark, "foreground", CATPPUCCIN.mocha.text)
  check(dark, "primary", CATPPUCCIN.mocha.green)
  check(dark, "card", CATPPUCCIN.mocha.surface0)
  check(dark, "muted", CATPPUCCIN.mocha.surface1)
  check(dark, "ring", CATPPUCCIN.mocha.lavender)
})

test("DESIGN.md lists the light tokens the stylesheet declares", () => {
  for (const name of ["background", "foreground", "primary", "card", "muted", "ring"]) {
    const listed = new RegExp(`  ${name}: "([^"]+)"`).exec(design)?.[1]
    assert.ok(sameColour(listed, token(root, name)), `DESIGN.md's ${name} is not the stylesheet's`)
  }
})

test("every bot colour wears a Catppuccin accent, a Latte one in the light and its Mocha twin in the dark", () => {
  const expected = {
    Green: "Green",
    Purple: "Mauve",
    Red: "Red",
    Teal: "Teal",
    Olive: "Yellow",
    Leaf: "Leaf",
    Amber: "Peach",
    Sky: "Sky",
    Pink: "Pink",
    Plum: "Lavender",
    Indigo: "Blue",
    Blue: "Sapphire",
  }
  for (const { name, hue } of HUES) {
    const light = accentForHue(hue, false)
    const dark = accentForHue(hue, true)
    assert.equal(light.name, expected[name], `${name} in the light`)
    assert.equal(dark.name, expected[name], `${name} in the dark`)
    assert.notEqual(light.hex, dark.hex, `${name}'s modes are distinct`)
    assert.ok(
      Object.values(CATPPUCCIN.latte).some((c) => c.hex === light.hex) || name === "Leaf",
      `${name}'s light colour is on the palette`,
    )
    assert.ok(
      Object.values(CATPPUCCIN.mocha).some((c) => c.hex === dark.hex) || name === "Leaf",
      `${name}'s dark colour is on the palette`,
    )
  }
})

test("a hue of its own takes the nearest accent rather than a literal", () => {
  const accent = accentForHue(200, false)
  assert.ok(Object.values(CATPPUCCIN.latte).some((c) => c.hex === accent.hex))
})

test("hubStyle writes both modes' accents and HUB_CLASS swaps them on --hub", () => {
  const green = HUES.find((h) => h.name === "Green")
  const style = hubStyle(green.hue)
  assert.equal(style["--hub-l"], CATPPUCCIN.latte.green.hex)
  assert.equal(style["--hub-d"], CATPPUCCIN.mocha.green.hex)
  assert.equal(style["--hub-soft-l"], hubColor(green.hue, 0.12, false))
  assert.equal(style["--hub-soft-d"], hubColor(green.hue, 0.22, true))
  assert.ok(HUB_CLASS.includes("[--hub:var(--hub-l)]"))
  assert.ok(HUB_CLASS.includes("dark:[--hub:var(--hub-d)]"))
  assert.ok(HUB_CLASS.includes("[--hub-soft:var(--hub-soft-l)]"))
  assert.ok(HUB_CLASS.includes("dark:[--hub-soft:var(--hub-soft-d)]"))
  assert.equal(hubColor(green.hue), CATPPUCCIN.latte.green.hex)
  assert.equal(hubColor(green.hue, undefined, true), CATPPUCCIN.mocha.green.hex)
  assert.equal(hubColor(green.hue, 0.12), `${CATPPUCCIN.latte.green.hex}1f`)
})
