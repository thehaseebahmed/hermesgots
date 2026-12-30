/**
 * A cron job's schedule as the app reads it: the words the routines card draws. The pin is the
 * point — a stored interval, a stored expression, a stored one-shot and a display the module does
 * not know must read exactly as they read today, whatever the module does with them underneath.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  choiceOf,
  describeChoice,
  describeSchedule,
  readSchedule,
  scheduleOf,
} from "../src/lib/schedule.ts"

/** A choice, with the two fields a preset doesn't use left at what the form starts them at. */
const choice = (preset, fields = {}) => ({ preset, count: 30, time: "09:00", expr: "", ...fields })

/** Just the fields a choice's preset actually says, for comparing a reading with what it means. */
const pick = ({ preset, count, time, expr }) =>
  preset === "custom"
    ? { preset, expr }
    : preset === "minutes" || preset === "hours" || preset === "once"
      ? { preset, count }
      : { preset, time }

test("a stored interval says how often, in the unit it counts", () => {
  assert.equal(describeSchedule({ kind: "interval", minutes: 30 }), "Every 30 minutes")
  assert.equal(describeSchedule({ kind: "interval", minutes: 60 }), "Every hour")
  assert.equal(describeSchedule({ kind: "interval", minutes: 1440 }), "Every day")
})

test("a stored expression says the common 5-field shape in words", () => {
  assert.equal(describeSchedule({ kind: "cron", expr: "0 9 * * 1-5" }), "Weekdays at 9:00 AM")
})

test("a day of evenly spaced times reads as its interval, not a list of clocks", () => {
  // Six times a day, four hours apart, covers the day: the interval says it in two words.
  assert.equal(describeSchedule({ kind: "cron", expr: "0 1,5,9,13,17,21 * * *" }), "Every 4 hours")
  assert.equal(describeSchedule({ kind: "cron", expr: "0 0,6,12,18 * * *" }), "Every 6 hours")
  // A minute every quarter hour covers the hour the same way.
  assert.equal(describeSchedule({ kind: "cron", expr: "0,15,30,45 * * * *" }), "Every 15 minutes")
  assert.equal(describeSchedule({ kind: "cron", expr: "0,30 * * * *" }), "Every 30 minutes")
})

test("a day of evenly spaced hours reads as its interval even where it stops short", () => {
  // Three times in a working day are four hours apart, and the words say the window they keep: an
  // interval alone would claim the runs the evening and night do not make.
  assert.equal(
    describeSchedule({ kind: "cron", expr: "0 9,13,17 * * *" }),
    "Every 4 hours from 9:00 AM to 5:00 PM",
  )
  assert.equal(
    describeSchedule({ kind: "cron", expr: "0 8,10,12,14,16,18,20 * * *" }),
    "Every 2 hours from 8:00 AM to 8:00 PM",
  )
  assert.equal(
    describeSchedule({ kind: "cron", expr: "30 8,12,16,20 * * *" }),
    "Every 4 hours from 8:30 AM to 8:30 PM",
    "the window carries the minute all its times share",
  )
  assert.equal(
    describeSchedule({ kind: "cron", expr: "0 9,10,11 * * *" }),
    "Every hour from 9:00 AM to 11:00 AM",
  )
})

test("a list of times the interval cannot say stays a list", () => {
  // Two times a day are a morning and an evening, not an interval, and a day whose gaps differ is
  // no interval either.
  assert.equal(
    describeSchedule({ kind: "cron", expr: "0 9,15 * * *" }),
    "Every day at 9:00 AM and 3:00 PM",
  )
  assert.equal(
    describeSchedule({ kind: "cron", expr: "0 9,10,13 * * *" }),
    "Every day at 9:00 AM, 10:00 AM, and 1:00 PM",
  )
  assert.equal(
    describeSchedule({
      kind: "cron",
      expr: "0,10,20,30 * * * *",
      display: "0,10,20,30 * * * *",
    }),
    "0,10,20,30 * * * *",
    "and a quarter of the hour is not read as its interval either",
  )
})

test("a stored one-shot says the day and the time it runs", () => {
  // The words are this device's own clock, so the instant is built in it: nine in the morning on
  // the 8th of December, this year, which is the shape `describeDate` prints without a year.
  const runAt = new Date(new Date().getFullYear(), 11, 8, 9, 0).toISOString()
  assert.equal(describeSchedule({ kind: "once", runAt }), "Once on Dec 8 at 9:00 AM")
})

test("a display the module does not know is Hermes's own text, unchanged", () => {
  assert.equal(
    describeSchedule({ kind: "cron", expr: "0 9 L * *", display: "last day of the month" }),
    "last day of the month",
  )
})

// The reading behind those words: one stored schedule, as the one thing it is. A form showing a
// stored schedule as a preset reads this, rather than parsing the same grammar a second time.

test("a stored schedule reads as one value it is", () => {
  assert.deepEqual(readSchedule({ kind: "interval", minutes: 30 }), {
    kind: "interval",
    minutes: 30,
  })
  assert.deepEqual(readSchedule({ kind: "cron", expr: "0 9 * * 1-5" }), {
    kind: "cron",
    expr: "0 9 * * 1-5",
  })
})

test("an interval Hermes wrote as words, with no kind, still reads as its minutes", () => {
  assert.deepEqual(readSchedule({ display: "every 45m" }), { kind: "interval", minutes: 45 })
})

test("a one-shot reads as the instant it runs at", () => {
  const runAt = new Date(new Date().getFullYear(), 11, 8, 9, 0).toISOString()
  assert.deepEqual(readSchedule({ kind: "once", runAt }), { kind: "once", at: Date.parse(runAt) })
})

test("a display nothing here can read reads as that display", () => {
  assert.deepEqual(
    readSchedule({ kind: "cron", expr: "0 9 L * *", display: "last day of the month" }),
    {
      kind: "display",
      text: "last day of the month",
    },
  )
})

// The presets a routine's form offers: the shapes it can say, the string each one sends, and the
// words for it — the same words the card draws, because both come from this module.

test("every preset builds the expression the host parses", () => {
  assert.equal(scheduleOf(choice("minutes", { count: 30 })), "30m")
  assert.equal(scheduleOf(choice("hours", { count: 2 })), "2h")
  assert.equal(scheduleOf(choice("daily", { time: "09:30" })), "30 9 * * *")
  assert.equal(scheduleOf(choice("weekdays", { time: "10:00" })), "0 10 * * 1-5")
  assert.equal(scheduleOf(choice("once", { count: 15 })), "in 15m")
  assert.equal(scheduleOf(choice("custom", { expr: "0 9 L * *" })), "0 9 L * *")
})

test("every stored shape opens as the preset that builds it, and back again", () => {
  for (const text of ["30m", "2h", "60h", "120h", "30 9 * * *", "0 10 * * 1-5", "in 15m"]) {
    assert.equal(scheduleOf(choiceOf(text)), text, text)
  }
})

test("a stored expression no preset rebuilds opens as custom, exactly as it was stored", () => {
  assert.deepEqual(pick(choiceOf("0 9 L * *")), { preset: "custom", expr: "0 9 L * *" })
  assert.deepEqual(pick(choiceOf("0 9 * * 3")), { preset: "custom", expr: "0 9 * * 3" })
})

test("a stored shape reads as the preset it is, with its own time", () => {
  assert.deepEqual(pick(choiceOf("30 9 * * *")), { preset: "daily", time: "09:30" })
  assert.deepEqual(pick(choiceOf("0 10 * * 1-5")), { preset: "weekdays", time: "10:00" })
  assert.equal(choiceOf("30m").count, 30)
  assert.equal(choiceOf("2h").count, 2)
  assert.equal(choiceOf("in 15m").count, 15)
})

test("a preset says what it runs, in the words the card uses", () => {
  assert.equal(describeChoice(choice("minutes", { count: 30 })), "Every 30 minutes")
  assert.equal(describeChoice(choice("hours", { count: 2 })), "Every 2 hours")
  assert.equal(describeChoice(choice("daily", { time: "09:30" })), "Every day at 9:30 AM")
  assert.equal(describeChoice(choice("weekdays", { time: "10:00" })), "Weekdays at 10:00 AM")
  assert.equal(describeChoice(choice("once", { count: 15 })), "Once, in 15 minutes")
})

test("whole hours read as hours, however they were written", () => {
  // Hermes stores an hourly job as "60m"; the form says "Every few hours: 1", which is the same
  // thing the card says. A job left untouched still sends nothing, because the draft string is the
  // one the host stored, not the one the preset would build.
  assert.deepEqual(pick(choiceOf("60m")), { preset: "hours", count: 1 })
  assert.deepEqual(pick(choiceOf("every 120m")), { preset: "hours", count: 2 })
  assert.deepEqual(pick(choiceOf("90m")), { preset: "minutes", count: 90 })
})
