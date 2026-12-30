/** The app's tokens are Catppuccin's Latte in the light and Mocha in the dark. */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
const design = readFileSync(new URL("../../DESIGN.md", import.meta.url), "utf8")
const root = css.slice(css.indexOf(":root {"), css.indexOf("\n.dark {"))
const dark = css.slice(css.indexOf("\n.dark {"), css.indexOf("\n@keyframes"))

const token = (block, name) => new RegExp(`--${name}:\\s*([^;]+);`).exec(block)?.[1].trim()

const LATTE = {
  background: "oklch(0.9578 0.0058 264.53)",
  foreground: "oklch(0.4355 0.0430 279.33)",
  primary: "oklch(0.6250 0.1772 140.44)",
  ring: "oklch(0.6638 0.1751 273.13)",
}
const MOCHA = {
  background: "oklch(0.2429 0.0304 283.91)",
  foreground: "oklch(0.8787 0.0426 272.28)",
  primary: "oklch(0.8577 0.1092 142.72)",
  ring: "oklch(0.8166 0.0910 277.31)",
}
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

test("light tokens are Catppuccin Latte", () => {
  for (const [name, value] of Object.entries(LATTE)) {
    assert.ok(sameColour(token(root, name), value), name)
    const listed = new RegExp(`  ${name}: "([^"]+)"`).exec(design)?.[1]
    assert.ok(sameColour(listed, value), `DESIGN.md lists ${name}`)
  }
})

test("dark tokens are Catppuccin Mocha", () => {
  for (const [name, value] of Object.entries(MOCHA)) {
    assert.ok(sameColour(token(dark, name), value), name)
  }
})

test("the app and canvas spec copies stay byte-identical", () => {
  assert.equal(
    readFileSync(new URL("../../plugin/canvas/DESIGN.md", import.meta.url), "utf8"),
    design,
  )
})
