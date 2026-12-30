/**
 * The news a feature's row reports (ADR 0188): an item is news while its last activity is later than
 * its read point, and one read nowhere is never news — the one comparison the sidebar's four feature
 * rows share, so a feature's list can grow a row without every caller learning it again.
 *
 * `newsOf` is pure but for `hasNews` in `session-work.ts`, so the unit tier runs it as a rule.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { newsOf } from "../src/lib/sidebar-news.ts"

/** A read point that names only the ids it is handed, as an item read nowhere has none. */
const points = (at) => (id) => at[id]

test("an item past its read point is news", () => {
  assert.equal(newsOf([{ id: "a", at: 600 }], points({ a: 500 })), true)
})

test("any one item past its read point is news for the feature", () => {
  const items = [
    { id: "a", at: 600 },
    { id: "b", at: 900 },
  ]
  assert.equal(newsOf(items, points({ a: 600, b: 800 })), true)
})

test("an item at its read point is not news", () => {
  assert.equal(newsOf([{ id: "a", at: 600 }], points({ a: 600 })), false)
})

test("an item read nowhere holds no news", () => {
  assert.equal(newsOf([{ id: "a", at: 600 }], points({})), false)
})

test("a feature with no items holds no news", () => {
  assert.equal(newsOf([], points({ a: 1 })), false)
})
