/** The routine line's tokens stay the hand-off's two values, in both modes and in DESIGN.md. */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
const design = readFileSync(new URL("../DESIGN.md", import.meta.url), "utf8")
const root = css.slice(css.indexOf(":root {"), css.indexOf("\n.dark {"))
const dark = css.slice(css.indexOf("\n.dark {"), css.indexOf("\n@keyframes"))
const token = (block, name) => new RegExp(`--${name}:\\s*([^;]+);`).exec(block)?.[1].trim()

test("the routine line has its own ink and pressed wash in light and dark", () => {
  assert.equal(token(root, "routine-ink"), "oklch(0.48 0.22 297.02)")
  assert.equal(token(root, "routine-soft"), "oklch(0.48 0.22 297.02 / 12%)")
  assert.equal(token(dark, "routine-ink"), "oklch(0.7871 0.1187 304.77)")
  assert.equal(token(dark, "routine-soft"), "oklch(0.7871 0.1187 304.77 / 16%)")
})

test("DESIGN.md lists the routine line's tokens", () => {
  assert.match(design, /  routine-ink: "oklch\(0\.48 0\.22 297\.02\)"/)
  assert.match(design, /  routine-soft: "oklch\(0\.48 0\.22 297\.02 \/ 12%\)"/)
})
