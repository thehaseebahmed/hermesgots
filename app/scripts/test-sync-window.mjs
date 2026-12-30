/**
 * The rule a chat-list merge is written by: newest first, and a code session older than the window
 * left on the host until the reader asks for it — while a pinned one, a plain chat, a room's marks and
 * a deletion are written as they always were.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { SESSION_WINDOW_MS, activityOf, heldBack, pullWindow } from "../src/lib/sync-window.ts"

const DAY = 24 * 60 * 60 * 1000
const now = 1_800_000_000_000
const at = (daysAgo) => now - daysAgo * DAY

const record = (value, patch = {}) => ({ at: value.updatedAt ?? now, value, ...patch })

const session = (daysAgo, patch = {}) => ({
  title: `Session ${daysAgo}`,
  projectId: "p-1",
  hermesSessionId: `s-${daysAgo}`,
  createdAt: at(daysAgo),
  updatedAt: at(daysAgo),
  ...patch,
})

test("a pull is applied newest first, whatever order the host answered in", () => {
  const pull = [
    ["middle", record(session(20))],
    ["new", record(session(1))],
    ["older", record(session(25))],
  ]
  assert.deepEqual(
    pullWindow(pull, { now, open: false }).apply.map(([id]) => id),
    ["new", "middle", "older"],
  )
})

test("two records dated at one moment keep one order by id, so two devices agree", () => {
  const pull = [
    ["b", record(session(2))],
    ["a", record(session(2))],
  ]
  assert.deepEqual(
    pullWindow(pull, { now, open: false }).apply.map(([id]) => id),
    ["a", "b"],
  )
})

test("a code session older than the window is held, and counted", () => {
  const pull = [
    ["inside", record(session(29))],
    ["outside", record(session(31))],
  ]
  const { apply, held } = pullWindow(pull, { now, open: false })
  assert.deepEqual(
    apply.map(([id]) => id),
    ["inside"],
  )
  assert.equal(held, 1, "the count is what the screen offers to load")
  assert.equal(SESSION_WINDOW_MS, 30 * DAY, "a month is thirty days")
})

test("a session begun long ago and worked in since is not held", () => {
  const pull = [["worked", record(session(0, { createdAt: at(400) }))]]
  assert.equal(
    heldBack("worked", pull[0][1], { now, open: false }),
    false,
    "the row's own clock is its last activity",
  )
  assert.equal(activityOf(pull[0][1]), at(0))
})

test("a session this device already holds is written, not held", () => {
  const pull = [["met", record(session(400))]]
  assert.deepEqual(
    pullWindow(pull, { now, open: false, known: new Set(["met"]) }).apply.map(([id]) => id),
    ["met"],
  )
})

test("a pinned session is never held, whatever its age", () => {
  const pull = [["pinned", record(session(400, { pinned: true }))]]
  assert.deepEqual(
    pullWindow(pull, { now, open: false }).apply.map(([id]) => id),
    ["pinned"],
  )
})

test("a plain chat and a room's marks are written as they always were", () => {
  const pull = [
    ["chat", record({ title: "A chat", createdAt: at(400), updatedAt: at(400) })],
    [
      "room",
      record({ roomMarks: { pinned: true, pinnedAt: at(400), archived: false, marksAt: at(400) } }),
    ],
  ]
  const { apply, held } = pullWindow(pull, { now, open: false })
  assert.deepEqual(apply.map(([id]) => id).sort(), ["chat", "room"])
  assert.equal(held, 0)
})

test("a deletion is never held: a session thrown away elsewhere leaves here too", () => {
  const pull = [["thrown", { at: at(400), deleted: true }]]
  assert.deepEqual(
    pullWindow(pull, { now, open: false }).apply.map(([id]) => id),
    ["thrown"],
  )
})

test("an open window applies everything, so the reader's press brings the rest in", () => {
  const pull = [
    ["outside", record(session(31))],
    ["ancient", record(session(900))],
  ]
  const { apply, held } = pullWindow(pull, { now, open: true })
  assert.equal(apply.length, 2)
  assert.equal(held, 0)
})

test("a record with no value dates its row by its change clock", () => {
  assert.equal(activityOf({ at: at(3) }), at(3))
})
