/**
 * The words a routine's times are said in (ADR 0242): the next run as a day and a clock over how far
 * off it is, how long ago it last ran, and how long a run took.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { dayWords, durationWords, statusWords } from "../src/lib/routine-words.ts"

const MIN = 60_000
const at = (days, hour, minute = 0) => {
  const day = new Date(2026, 11, 9, 12, 0)
  day.setDate(day.getDate() + days)
  day.setHours(hour, minute, 0, 0)
  return day.getTime()
}
const NOW = at(0, 18, 10)

const standing = (state, extra = {}) => ({ state, streak: 0, deliveryFailed: false, ...extra })

test("the page's status: the next run over how far off it is, else where the routine stands", () => {
  const next = statusWords(standing("healthy", { nextAt: at(1, 7, 30) }), NOW)
  assert.match(next.headline, /^Tomorrow at 7:30\sAM$/)
  assert.match(next.sub, /^in \d+ hr/)
  assert.deepEqual(
    statusWords(standing("paused", { lastAt: NOW - 5 * MIN }), NOW).headline,
    "Paused",
  )
  assert.match(
    statusWords(standing("paused", { lastAt: NOW - 5 * MIN }), NOW).sub,
    /^Last ran .*ago/,
  )
  assert.equal(statusWords(standing("running"), NOW).headline, "Running now")
  assert.equal(statusWords(standing("healthy"), NOW).headline, "Not scheduled")
  assert.equal(statusWords(standing("healthy"), NOW).sub, "No runs yet")
})

test("a day is Today, Yesterday or Tomorrow by the device's own midnight, else its date", () => {
  assert.equal(dayWords(at(0, 7, 30), NOW), "Today")
  assert.equal(dayWords(at(1, 7, 30), NOW), "Tomorrow")
  assert.equal(dayWords(at(-1, 23, 59), NOW), "Yesterday")
  assert.notEqual(dayWords(at(-3, 9), NOW), "Yesterday", "an older day names its date")
})

test("how long a run took: seconds, then minutes and seconds", () => {
  assert.equal(durationWords(47_400), "47s")
  assert.equal(durationWords(212_000), "3m 32s")
})
