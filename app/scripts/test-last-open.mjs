/**
 * The conversation this device last drew (`lib/last-open.ts`, ADR 0240): a conversation read back
 * while it was drawn within the hour and forgotten once the hour is out, a value that is not the
 * shape opening nothing rather than throwing, a second draw taking the first's place, and storage that
 * refuses a write costing the screen nothing. Pure but for the store and the clock it is handed.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { LAST_OPEN_KEY, LAST_OPEN_WINDOW_MS, readLastOpen, writeLastOpen } from "../src/lib/last-open.ts"

const NOON = 1_790_000_000_000

function store(seed) {
  const values = new Map(seed ? [[LAST_OPEN_KEY, seed]] : [])
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    raw: values,
  }
}

test("a conversation drawn a moment ago is the one to open", () => {
  const disk = store()
  writeLastOpen("c-1", disk, NOON - 60_000)
  assert.equal(readLastOpen(disk, NOON), "c-1")
})

test("a conversation drawn this very moment counts, and one at the hour's edge still does", () => {
  const disk = store()
  writeLastOpen("c-1", disk, NOON)
  assert.equal(readLastOpen(disk, NOON), "c-1")
  assert.equal(readLastOpen(disk, NOON + LAST_OPEN_WINDOW_MS), "c-1")
  assert.equal(readLastOpen(disk, NOON + LAST_OPEN_WINDOW_MS + 1), null, "and not a breath later")
})

test("a memory older than the hour opens nothing", () => {
  const disk = store()
  writeLastOpen("c-1", disk, NOON - 2 * 60 * 60 * 1000)
  assert.equal(readLastOpen(disk, NOON), null)
})

test("a second draw takes the first's place", () => {
  const disk = store()
  writeLastOpen("c-1", disk, NOON - 60_000)
  writeLastOpen("c-2", disk, NOON - 30_000)
  assert.equal(readLastOpen(disk, NOON), "c-2")
})

test("a first visit opens nothing", () => {
  assert.equal(readLastOpen(store(), NOON), null)
})

test("a value that is not the shape opens nothing, and never throws", () => {
  assert.equal(readLastOpen(store("{"), NOON), null)
  assert.equal(readLastOpen(store("null"), NOON), null)
  assert.equal(readLastOpen(store('{"id":"c-1"}'), NOON), null, "no clock")
  assert.equal(readLastOpen(store('{"at":1}'), NOON), null, "no id")
  assert.equal(readLastOpen(store('{"id":"","at":1}'), NOON), null, "an empty id")
  assert.equal(readLastOpen(store(`{"id":7,"at":${NOON}}`), NOON), null, "an id that is no id")
})

test("a clock the device moved backwards reads as fresh, not as years old", () => {
  const disk = store()
  writeLastOpen("c-1", disk, NOON + 60_000)
  assert.equal(readLastOpen(disk, NOON), "c-1")
})

test("a store that refuses a write is not a screen that failed", () => {
  const blocked = {
    getItem: () => null,
    setItem: () => {
      throw new Error("quota")
    },
  }
  assert.doesNotThrow(() => writeLastOpen("c-1", blocked, NOON))
  assert.equal(readLastOpen(blocked, NOON), null)
})

test("a store that refuses a read is no memory, and never a throw", () => {
  const refusing = {
    getItem: () => {
      throw new Error("SecurityError: the document is sandboxed")
    },
    setItem: () => {},
  }
  assert.doesNotThrow(() => readLastOpen(refusing, NOON))
  assert.equal(readLastOpen(refusing, NOON), null)
})
