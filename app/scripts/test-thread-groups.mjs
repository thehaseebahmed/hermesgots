/**
 * A bot's threads under the head of when they moved: Today, Yesterday, This Week, This Month, the
 * month's name for an earlier month of this year, and the year for anything older — with archived
 * rows left out and the list's own order kept inside every group.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { threadGroups } from "../src/lib/thread-groups.ts"

/** A local noon, so every day boundary in the cases below is the one a reader's device would draw. */
const NOW = new Date(2026, 11, 20, 12, 0, 0).getTime()
const at = (year, month, day, hour = 9) =>
  new Date(year, month - 1, day, hour, 0, 0).getTime()

const row = (id, when, patch = {}) => ({ id, at: when, ...patch })
const shape = (groups) => groups.map((group) => [group.label, group.items.map((one) => one.id)])

test("each row stands under the head of the day it moved", () => {
  const rows = [
    row("today", at(2026, 12, 20)),
    row("yesterday", at(2026, 12, 19)),
    row("week", at(2026, 12, 16)),
    row("month", at(2026, 12, 4)),
    row("november", at(2026, 11, 10)),
    row("october", at(2026, 10, 2)),
    row("last-year", at(2025, 6, 1)),
  ]
  assert.deepEqual(shape(threadGroups(rows, NOW)), [
    ["Today", ["today"]],
    ["Yesterday", ["yesterday"]],
    ["This Week", ["week"]],
    ["This Month", ["month"]],
    ["November", ["november"]],
    ["October", ["october"]],
    ["2025", ["last-year"]],
  ])
})

test("an earlier year is its year even when its month is this one's", () => {
  const rows = [row("december-2026", at(2026, 12, 4)), row("december-2025", at(2025, 12, 5))]
  assert.deepEqual(shape(threadGroups(rows, NOW)), [
    ["This Month", ["december-2026"]],
    ["2025", ["december-2025"]],
  ])
})

test("a thread the reader archived is no row of this tab", () => {
  const rows = [
    row("kept", at(2026, 12, 20)),
    row("archived", at(2026, 12, 20), { archived: true }),
  ]
  assert.deepEqual(shape(threadGroups(rows, NOW)), [["Today", ["kept"]]])
  assert.deepEqual(threadGroups([row("archived", at(2026, 12, 20), { archived: true })], NOW), [])
})

test("a row is dated by the clock the list orders by: the newest word of either role", () => {
  const rows = [
    // The bot last spoke in November, but the reader wrote in it today, so it sits under Today.
    row("wrote-today", at(2026, 11, 10), { latest: at(2026, 12, 20, 8) }),
    // A row whose tail nobody read carries no `latest` and keeps its own arrival.
    row("never-read", at(2026, 12, 19)),
  ]
  assert.deepEqual(shape(threadGroups(rows, NOW)), [
    ["Today", ["wrote-today"]],
    ["Yesterday", ["never-read"]],
  ])
})

test("the order the rows arrived in is the order each group draws them in", () => {
  const rows = [
    row("newer", at(2026, 12, 20, 11)),
    row("older", at(2026, 12, 20, 8)),
  ]
  assert.deepEqual(shape(threadGroups(rows, NOW)), [["Today", ["newer", "older"]]])
})

test("a row a hair after midnight yesterday is still Yesterday, not This Week", () => {
  const rows = [
    row("late-yesterday", new Date(2026, 11, 19, 23, 59).getTime()),
    row("early-yesterday", new Date(2026, 11, 19, 0, 30).getTime()),
    row("week-start", new Date(2026, 11, 14, 0, 30).getTime()),
    row("older-than-a-week", new Date(2026, 11, 13, 23, 59).getTime()),
  ]
  assert.deepEqual(shape(threadGroups(rows, NOW)), [
    ["Yesterday", ["late-yesterday", "early-yesterday"]],
    ["This Week", ["week-start"]],
    ["This Month", ["older-than-a-week"]],
  ])
})

test("the heads run newest first, whatever order the rows arrive in", () => {
  const rows = [row("march", at(2026, 3, 2)), row("today", at(2026, 12, 20, 8))]
  assert.deepEqual(shape(threadGroups(rows, NOW)), [
    ["Today", ["today"]],
    ["March", ["march"]],
  ])
})

test("no rows, no group", () => {
  assert.deepEqual(threadGroups([], NOW), [])
})
