/**
 * Home's kept expansion (`lib/home-open.ts`): a first visit opens nothing, a toggle is one branch and
 * survives a reload, a value that is not the shape opens nothing rather than throwing, and storage
 * that refuses to write costs the press nothing. Pure but for the store it is handed.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  HOME_OPEN_KEY,
  NOTHING_OPEN,
  isOpen,
  openBranch,
  readHomeOpen,
  toggleOpen,
  writeHomeOpen,
} from "../src/lib/home-open.ts"

function store(seed) {
  const values = new Map(seed ? [[HOME_OPEN_KEY, seed]] : [])
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    raw: values,
  }
}

test("a first visit has everything closed", () => {
  assert.deepEqual(readHomeOpen(store()), NOTHING_OPEN)
  assert.equal(isOpen(NOTHING_OPEN, "agents", "alpha"), false)
})

test("a toggle opens one branch, survives a reload, and closes again", () => {
  const disk = store()
  const opened = toggleOpen(NOTHING_OPEN, "agents", "alpha")
  writeHomeOpen(opened, disk)
  const read = readHomeOpen(disk)
  assert.equal(isOpen(read, "agents", "alpha"), true)
  assert.equal(isOpen(read, "projects", "alpha"), false)
  const closed = toggleOpen(read, "agents", "alpha")
  writeHomeOpen(closed, disk)
  assert.equal(isOpen(readHomeOpen(disk), "agents", "alpha"), false)
})

test("a value that is not the shape opens nothing, and never throws", () => {
  assert.deepEqual(readHomeOpen(store("{")), NOTHING_OPEN)
  assert.deepEqual(readHomeOpen(store('{"agents":"alpha"}')), NOTHING_OPEN)
  assert.deepEqual(readHomeOpen(store('{"agents":["alpha",7],"projects":null}')), {
    agents: ["alpha"],
    projects: [],
  })
})

test("a store that refuses a write is not a press that failed", () => {
  const blocked = {
    getItem: () => null,
    setItem: () => {
      throw new Error("quota")
    },
  }
  assert.doesNotThrow(() => writeHomeOpen(toggleOpen(NOTHING_OPEN, "projects", "p"), blocked))
})

test("a write keeps each bucket a set", () => {
  const disk = store()
  writeHomeOpen({ agents: ["a", "a", "b"], projects: ["p", "p"] }, disk)
  assert.deepEqual(readHomeOpen(disk), { agents: ["a", "b"], projects: ["p"] })
})

test("a branch opens once, and a press on an open one leaves the set it was given", () => {
  const opened = openBranch(NOTHING_OPEN, "projects", "p")
  assert.deepEqual(opened, { agents: [], projects: ["p"] })
  // The same set back, so a screen can skip the write: nothing changed.
  assert.equal(openBranch(opened, "projects", "p"), opened)
  assert.equal(openBranch(opened, "projects", "q").projects.length, 2)
})
