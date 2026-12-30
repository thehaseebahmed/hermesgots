/**
 * What a failed diagram says under it: mermaid's own first line where mermaid refused the source, and
 * one plain sentence for any other failure. Never a stack trace, and never a second paragraph.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { failureLine, NOT_DRAWN, NOT_LOADED, NotLoaded } from "../src/lib/mermaid-failure.ts"

test("mermaid's own refusal is the line, first line only", () => {
  assert.equal(
    failureLine(new Error("Parse error on line 2:\n... A --> \n----^\nExpecting 'SEMI'")),
    "Parse error on line 2:",
  )
})

test("a fence mermaid holds no diagram type for says so", () => {
  assert.equal(
    failureLine(new Error("No diagram type detected matching given configuration for text: hi")),
    "No diagram type detected matching given configuration for text: hi",
  )
})

test("any other failure is the app's own sentence", () => {
  assert.equal(failureLine(new Error("Cannot read properties of undefined")), NOT_DRAWN)
  assert.equal(failureLine("something odd"), NOT_DRAWN)
  assert.equal(failureLine(undefined), NOT_DRAWN)
})

test("a chunk that never arrived is said plainly, and never as the source's fault", () => {
  assert.equal(failureLine(new NotLoaded(new Error("Failed to fetch"))), NOT_LOADED)
  assert.notEqual(NOT_LOADED, NOT_DRAWN)
  assert.ok(!/parse|line \d/i.test(NOT_LOADED), NOT_LOADED)
})
