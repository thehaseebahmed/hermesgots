/**
 * A message's age as the row under it says it: one letter of unit from a minute up, and never a
 * negative age for a clock that runs ahead of the moment it is measuring.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { sinceAgeWords, sinceWords } from "../src/lib/since.ts"

const NOW = Date.UTC(2026, 11, 19, 12, 0, 0)
const ago = (ms) => sinceWords(NOW - ms, NOW)

test("a message written a moment ago reads now", () => {
  assert.equal(ago(0), "now")
  assert.equal(ago(1_000), "now")
  assert.equal(ago(59_000), "now")
})

test("minutes, hours and days each carry one letter of unit", () => {
  assert.equal(ago(60_000), "1m ago")
  assert.equal(ago(5 * 60_000), "5m ago")
  assert.equal(ago(59 * 60_000), "59m ago")
  assert.equal(ago(60 * 60_000), "1h ago")
  assert.equal(ago(3 * 60 * 60_000), "3h ago")
  assert.equal(ago(23 * 60 * 60_000), "23h ago")
  assert.equal(ago(24 * 60 * 60_000), "1d ago")
  assert.equal(ago(20 * 24 * 60 * 60_000), "20d ago")
})

test("a moment ahead of the clock reads now, never a negative age", () => {
  assert.equal(sinceWords(NOW + 5 * 60_000, NOW), "now")
})

test("full and compact ages share every unit cutoff, including a future clock", () => {
  for (const [ms, short, full] of [
    [-60_000, "now", "just now"],
    [0, "now", "just now"],
    [59_999, "now", "just now"],
    [60_000, "1m ago", "1 minute ago"],
    [6 * 60_000, "6m ago", "6 minutes ago"],
    [3_599_999, "59m ago", "59 minutes ago"],
    [3_600_000, "1h ago", "1 hour ago"],
    [23 * 3_600_000, "23h ago", "23 hours ago"],
    [86_399_999, "23h ago", "23 hours ago"],
    [86_400_000, "1d ago", "1 day ago"],
    [3 * 86_400_000, "3d ago", "3 days ago"],
  ]) {
    assert.deepEqual(sinceAgeWords(NOW - ms, NOW), { short, full })
    assert.equal(sinceWords(NOW - ms, NOW), short)
  }
})
