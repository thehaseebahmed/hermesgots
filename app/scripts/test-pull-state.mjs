/**
 * Which of a project's pull requests its tab still draws: everything unfinished, and the merges from
 * the last week. A merge's moment is GitHub's, since a device reading a project's history for the
 * first time sees every merge it finds at once — and a host that doesn't report one falls back to
 * this device's stamp rather than dropping the row.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { MERGED_WINDOW_MS, prInWindow } from "../src/lib/pull-state.ts"

const DAY = 24 * 60 * 60_000
const now = 1_000 * DAY
const pr = (patch = {}) => ({
  repo: "acme/gots",
  number: 7,
  title: "A change",
  state: "open",
  checks: null,
  url: null,
  at: now - 400 * DAY,
  ...patch,
})

test("a merge inside the week is drawn", () => {
  assert.ok(prInWindow(pr({ state: "merged", mergedAt: now - 2 * DAY }), now))
})

test("a merge older than a week is past the window", () => {
  assert.ok(!prInWindow(pr({ state: "merged", mergedAt: now - 8 * DAY }), now))
})

test("the week's own edge is still inside it", () => {
  assert.ok(prInWindow(pr({ state: "merged", mergedAt: now - MERGED_WINDOW_MS }), now))
  assert.ok(!prInWindow(pr({ state: "merged", mergedAt: now - MERGED_WINDOW_MS - 1 }), now))
})

test("a host that sends no merge date falls back to the device's stamp", () => {
  assert.ok(prInWindow(pr({ state: "merged", at: now - 2 * DAY }), now))
  assert.ok(!prInWindow(pr({ state: "merged", at: now - 30 * DAY }), now))
})

test("an unfinished pull request is drawn however old its branch is", () => {
  assert.ok(prInWindow(pr({ state: "open" }), now))
  assert.ok(prInWindow(pr({ state: "draft" }), now))
  assert.ok(prInWindow(pr({ state: "closed" }), now), "a closed one was never merged")
})
