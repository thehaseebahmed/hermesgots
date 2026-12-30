/** The empty start's greeting: the reader's own part of day, a few variations each, rotating by day. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  DAY_PARTS,
  dayPart,
  dayPartGreetings,
  greeting,
} from "../src/lib/start-greeting.ts"

test("each hour belongs to the right part of the reader's day", () => {
  assert.equal(dayPart(4), "night")
  assert.equal(dayPart(5), "morning")
  assert.equal(dayPart(11), "morning")
  assert.equal(dayPart(12), "afternoon")
  assert.equal(dayPart(16), "afternoon")
  assert.equal(dayPart(17), "evening")
  assert.equal(dayPart(20), "evening")
  assert.equal(dayPart(21), "night")
  assert.equal(dayPart(0), "night")
  assert.deepEqual([...DAY_PARTS], ["morning", "afternoon", "evening", "night"])
})

test("every part of the day has several distinct variations, and night never says good night", () => {
  for (const part of DAY_PARTS) {
    const pool = dayPartGreetings(part)
    assert.ok(pool.length >= 3, `${part} has a few variations`)
    assert.equal(new Set(pool).size, pool.length, `${part}'s variations are distinct`)
    for (const line of pool) assert.ok(line.trim().length > 0, `${part} variation is not empty`)
  }
  const night = dayPartGreetings("night")
  for (const line of night) assert.doesNotMatch(line, /good night/i, "night does not say good night")
  assert.ok(
    night.some((line) => /night owl/i.test(line)),
    "night has its night-owl variation",
  )
})

test("the greeting comes from the pool for the hour it is given", () => {
  const at = (hour) => new Date(2026, 11, 20, hour, 30)
  for (const hour of [2, 8, 13, 19, 23]) {
    const pool = dayPartGreetings(dayPart(hour))
    assert.ok(pool.includes(greeting(at(hour))), `hour ${hour} greets from its own pool`)
  }
})

test("one day keeps one greeting and turns over to every variation across days", () => {
  const same = new Date(2026, 11, 20, 8, 0)
  assert.equal(greeting(same), greeting(new Date(2026, 11, 20, 10, 45)), "the same day keeps its greeting")
  const seen = new Set()
  for (let day = 1; day <= 60; day++) seen.add(greeting(new Date(2026, 0, day, 9, 0)))
  assert.equal(seen.size, dayPartGreetings("morning").length, "every morning variation appears over time")
})
