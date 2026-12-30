/**
 * The pure rule that reads a routine's row: Hermes's cron wrapper on a Bot Chat note, the when label
 * above the routine's words, and the run the note belongs to (ADR 0210).
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  isRoutineRow,
  routineNoteOf,
  routineOfRow,
  routineRunAddress,
  routineRunFor,
  routineWhen,
} from "../src/lib/routine-message.ts"

const WRAPPED =
  "Cronjob Response: Morning brief\n" +
  "(job_id: 76a5e831347e)\n" +
  "-------------\n" +
  "\n" +
  "Main is green. Build 1.9.2 went to testers.\n" +
  "\n" +
  "To stop or manage this job, send me a new message (e.g. \"stop reminder Morning brief\")."

test("a cron wrapper gives the routine its name, job and words without the framing", () => {
  const note = routineNoteOf(WRAPPED)
  assert.equal(note?.name, "Morning brief")
  assert.equal(note?.jobId, "76a5e831347e")
  assert.equal(note?.text, "Main is green. Build 1.9.2 went to testers.")
})

test("a wrapped user row is a routine note and a plain user row is not", () => {
  const note = routineOfRow({
    role: "user",
    content: WRAPPED,
    display_kind: "internal_notification",
  })
  assert.equal(note?.name, "Morning brief")
  assert.equal(note?.jobId, "76a5e831347e")
  assert.equal(note?.text, "Main is green. Build 1.9.2 went to testers.")
  assert.equal(
    routineOfRow({ role: "user", content: "check the feeds", display_kind: null }),
    undefined,
    "the user's own words stay a request",
  )
  assert.equal(routineOfRow({ role: "assistant", content: "A plain reply.", display_kind: null }), undefined)
})

test("an old marked row is a routine note even without a wrapper", () => {
  const note = routineOfRow({
    role: "assistant",
    content: "Morning watch: three new items.",
    display_kind: "routine_message",
  })
  assert.equal(note?.text, "Morning watch: three new items.")
  assert.equal(note?.name, undefined)
  assert.equal(isRoutineRow({ display_kind: "routine_message" }), true)
})

test("a line says today's clock, this week's weekday and an older date", () => {
  const at = new Date(2026, 11, 17, 7, 0).getTime()
  const today = routineWhen(at, new Date(2026, 11, 17, 9, 30).getTime())
  assert.equal(today, new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }))
  assert.ok(!/\d{4}/.test(today), "today carries no date")

  const week = routineWhen(at, new Date(2026, 11, 19, 9, 30).getTime())
  assert.ok(
    week.startsWith(new Date(at).toLocaleDateString(undefined, { weekday: "short" }) + " "),
    `this week starts with its weekday: ${week}`,
  )
  assert.ok(week.endsWith(new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })))

  const older = routineWhen(at, new Date(2027, 0, 5, 9, 30).getTime())
  assert.ok(
    older.startsWith(new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" }) + ", "),
    `an older line starts with its date: ${older}`,
  )
})

test("a note takes the latest run that started at or before it", () => {
  const runs = [
    { id: "e1", session: "s1", at: 1_000 },
    { id: "e2", session: "s2", at: 5_000 },
    { id: "e3", session: "s3", at: 9_000 },
  ]
  assert.equal(routineRunFor(runs, 6_000)?.id, "e2", "the newest run before the note")
  assert.equal(routineRunFor(runs, 5_000)?.id, "e2", "a row stamped the same moment matches")
  assert.equal(routineRunFor(runs, 9_500)?.id, "e3")
  assert.equal(routineRunFor(runs, 500), undefined, "no run before the first is no match")
  assert.equal(routineRunAddress({ id: "e2", session: "s2" }), "s2")
  assert.equal(routineRunAddress({ id: "e2" }), "e2")
})
