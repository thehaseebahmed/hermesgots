/**
 * A bot's routines under the head of how often they run: Daily, Weekly, Monthly, then Custom, with
 * the empty heads dropped and each head A to Z. A schedule's shape decides the head, not its words.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { routineGroupOf, routineGroups } from "../src/lib/routine-groups.ts"

const cron = (expr) => ({ kind: "cron", expr })
const every = (minutes) => ({ kind: "interval", minutes })
const job = (title, schedule) => ({ id: title.toLowerCase().replace(/\s+/g, "-"), title, schedule })
const shape = (groups) => groups.map((group) => [group.label, group.items.map((one) => one.title)])

test("a day or less is Daily, a week is Weekly, a month is Monthly", () => {
  assert.equal(routineGroupOf(every(15)), "daily")
  assert.equal(routineGroupOf(every(1440)), "daily")
  assert.equal(routineGroupOf(every(10080)), "weekly")
  assert.equal(routineGroupOf(every(20160)), "weekly")
  assert.equal(routineGroupOf(every(43200)), "monthly")
})

test("an interval with no honest name among the three is Custom", () => {
  assert.equal(routineGroupOf(every(2880)), "custom", "every two days")
  assert.equal(routineGroupOf(every(2160)), "custom", "every thirty-six hours")
  assert.equal(routineGroupOf(every(43201)), "custom", "a month and a minute")
  assert.equal(routineGroupOf(every(86400)), "custom", "every sixty days")
  assert.equal(routineGroupOf(every(129600)), "custom", "every ninety days")
})

test("a cron expression's fields name its head", () => {
  assert.equal(routineGroupOf(cron("0 9 * * *")), "daily")
  assert.equal(routineGroupOf(cron("*/15 * * * *")), "daily")
  assert.equal(routineGroupOf(cron("0 9 * * 1")), "weekly")
  assert.equal(routineGroupOf(cron("0 9 * * 1-5")), "weekly")
  assert.equal(routineGroupOf(cron("0 9 1 * *")), "monthly")
  assert.equal(routineGroupOf(cron("0 9 1 1 *")), "custom", "a yearly date")
  assert.equal(routineGroupOf(cron("0 9 1 * 1")), "custom", "a day of the month and a weekday")
  assert.equal(routineGroupOf(cron("0 9 * * MON-FRI")), "weekly")
})

test("a one-shot, a stored display and a shape no cron reads are Custom", () => {
  assert.equal(routineGroupOf({ kind: "once", runAt: "2026-12-20T09:00:00Z" }), "custom")
  assert.equal(routineGroupOf({ display: "whenever I say so" }), "custom")
  assert.equal(routineGroupOf(cron("0 9 * * * *")), "custom", "six fields")
})

test("the profile's groups run Daily, Weekly, Monthly, Custom, each A to Z, empty ones dropped", () => {
  const jobs = [
    job("Zebra check", every(30)),
    job("Pay the bills", cron("0 9 1 * *")),
    job("Apple check", every(60)),
    job("Tidy the notes", cron("0 9 * * 1")),
    job("One day only", { kind: "once", runAt: "2026-12-20T09:00:00Z" }),
  ]
  assert.deepEqual(shape(routineGroups(jobs)), [
    ["Daily", ["Apple check", "Zebra check"]],
    ["Weekly", ["Tidy the notes"]],
    ["Monthly", ["Pay the bills"]],
    ["Custom", ["One day only"]],
  ])
})

test("a head nothing holds is never drawn, and nothing is no group at all", () => {
  assert.deepEqual(shape(routineGroups([job("Only weekly", cron("0 9 * * 3"))])), [
    ["Weekly", ["Only weekly"]],
  ])
  assert.deepEqual(routineGroups([]), [])
})
