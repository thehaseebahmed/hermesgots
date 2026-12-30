/**
 * The day note's own rules, as the unit tier reads them: which day an entry belongs to and what its
 * clock says, both taken from the entry's own instant and its own offset. Nothing here asks this
 * device's clock or its timezone, which is the whole point of the rule — an entry spoken in Lisbon
 * stays on the day it was spoken, read from a phone in Auckland.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { clockOf, dayOf, takeBotOf, shiftDay, todayKey } from "../src/lib/takes.ts"

const at = (iso) => Math.floor(Date.parse(iso) / 1000)

test("02:30 is the day it was spoken, in the entry's own offset", () => {
  // 02:30 at +01:00: a take made in the small hours belongs to the date it was spoken on, so the
  // note it opens is the 29th rather than the evening that led to it.
  const spoken = { at: at("2026-11-29T01:30:00Z"), offset: 60 }
  assert.equal(clockOf(spoken), "02:30", "the row reads the clock where it was spoken")
  assert.equal(dayOf(spoken), "2026-11-29", "and the day is the one that clock is on")

  // Midnight is the only line a day turns over on: 23:59 is the day before, 00:00 the day itself.
  assert.equal(dayOf({ at: at("2026-11-28T22:59:00Z"), offset: 60 }), "2026-11-28")
  assert.equal(dayOf({ at: at("2026-11-28T23:00:00Z"), offset: 60 }), "2026-11-29")

  // The same instant, read in the offset the entry itself carries, lands on its own day: no phone
  // is consulted, and an entry at 22:30 at -05:00 is the 28th there while it is the 29th in UTC.
  assert.equal(dayOf({ at: at("2026-11-29T03:30:00Z"), offset: -300 }), "2026-11-28")
  assert.equal(clockOf({ at: at("2026-11-29T03:30:00Z"), offset: -300 }), "22:30")
})

test("an entry's day never changes when the phone's offset does", () => {
  // 01:45 at +05:30 is the 28th in the entry's own offset. Whatever zone this device is set to, and
  // whatever it thinks its own offset is, the entry's day is its own.
  const spoken = { at: at("2026-11-27T20:15:00Z"), offset: 330 }
  assert.equal(clockOf(spoken), "01:45")
  const held = dayOf(spoken)
  assert.equal(held, "2026-11-28")
  const was = process.env.TZ
  try {
    for (const zone of ["Pacific/Kiritimati", "America/Los_Angeles", "Asia/Kolkata"]) {
      process.env.TZ = zone
      assert.equal(dayOf(spoken), held, `the entry's day, read in ${zone}`)
      assert.equal(clockOf(spoken), "01:45", `and its clock, read in ${zone}`)
    }
  } finally {
    process.env.TZ = was
  }
})

test("today is this phone's own day, and a step is one date at a time", () => {
  // The phone's clock, given as the instant it is: 23:30 at -05:00 is still the 28th there, though
  // UTC has already turned the 29th.
  const late = new Date("2026-11-29T04:30:00Z")
  const was = process.env.TZ
  try {
    process.env.TZ = "America/New_York"
    assert.equal(todayKey(late), "2026-11-28", "the day the reader is still living in")
    assert.equal(shiftDay("2026-11-28", 1), "2026-11-29", "a step forward is one date")
    assert.equal(shiftDay("2026-12-01", -1), "2026-11-30", "and one back crosses the month")
  } finally {
    process.env.TZ = was
  }
})

test("the bot that reads takes is the pick, else the active bot, else the first enabled one", () => {
  const bot = (id, disabled = false) => ({ id, name: id, disabled })
  const bots = [bot("synced"), bot("picked")]
  assert.equal(takeBotOf(bots, { activeProfileId: "synced" })?.id, "synced", "the default")
  assert.equal(
    takeBotOf(bots, { activeProfileId: "synced", takeBotId: "picked" })?.id,
    "picked",
    "a pick wins",
  )
  assert.equal(
    takeBotOf(bots, { activeProfileId: "synced", takeBotId: "gone" })?.id,
    "synced",
    "a pick whose bot has gone falls back to the synced one",
  )
  assert.equal(
    takeBotOf([bot("synced", true), bot("picked")], { activeProfileId: "synced" })?.id,
    "picked",
    "and never a bot this device turned off",
  )
})
