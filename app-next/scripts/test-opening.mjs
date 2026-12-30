/** Which bot the hub opens on, and the recent list Roster reads. */
import assert from "node:assert/strict"
import test from "node:test"

import { afterVisit, openingBot } from "../src/lib/opening.ts"

const bots = [{ id: "a" }, { id: "b" }, { id: "c" }]

test("opens on the last bot opened", () => {
  assert.equal(openingBot(bots, ["c", "a"])?.id, "c")
})

test("skips a bot that's gone, to the one opened before it", () => {
  assert.equal(openingBot(bots, ["gone", "b"])?.id, "b")
})

test("with nothing remembered, opens the first bot", () => {
  assert.equal(openingBot(bots, [])?.id, "a")
  assert.equal(openingBot(bots, ["gone"])?.id, "a")
})

test("with no bots, opens nothing", () => {
  assert.equal(openingBot([], ["a"]), undefined)
})

test("a visit moves the bot to the front once", () => {
  assert.deepEqual(afterVisit(["a", "b", "c"], "c", 9), ["c", "a", "b"])
  assert.deepEqual(afterVisit(["a"], "b", 9), ["b", "a"])
})

test("the list keeps the most recent few", () => {
  assert.deepEqual(afterVisit(["a", "b", "c"], "d", 3), ["d", "a", "b"])
})
