/**
 * Where a routine stands (ADR 0242): one reader for the list's rows, a routine's page and a bot's
 * profile — failing, running, healthy or paused, the streak and the host's words, when it last ran and
 * runs next — and the order the list draws a heading's routines in.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { STANDING_GROUPS, byStanding, standingOf } from "../src/lib/routine-standing.ts"

const job = (over = {}) => ({
  id: "job",
  name: "Watch",
  title: "Watch",
  prompt: "",
  skills: [],
  deliver: "",
  schedule: { kind: "interval", minutes: 60 },
  enabled: true,
  failureStreak: 0,
  ...over,
})
const run = (status, startedAt, error) => ({
  id: `r${startedAt}`,
  jobId: "job",
  startedAt,
  status,
  error,
})

test("a paused routine is paused whatever it failed with, and has no next run", () => {
  const standing = standingOf(
    job({ enabled: false, failureStreak: 3, nextRunAt: "2026-12-10T07:00:00Z" }),
  )
  assert.equal(standing.state, "paused")
  assert.equal(standing.nextAt, undefined, "a paused routine runs at no time")
})

test("a failing routine counts its streak and says the host's own words", () => {
  const standing = standingOf(job({ failureStreak: 2, lastError: "503 from the status page" }), [
    run("ok", 1),
    run("failed", 2, "older words"),
    run("failed", 3, "newest words"),
  ])
  assert.equal(standing.state, "failing")
  assert.equal(standing.streak, 2)
  assert.equal(standing.error, "503 from the status page", "the job's own error first")
})

test("a streak the host did not count is counted from the runs this device holds", () => {
  const standing = standingOf(job({ lastStatus: "error" }), [
    run("ok", 1),
    run("failed", 2),
    run("failed", 3, "timed out"),
  ])
  assert.equal(standing.streak, 2)
  assert.equal(standing.error, "timed out", "the newest failed run's words where the job has none")
})

test("a run that worked and was not delivered is a failing routine that says so", () => {
  const standing = standingOf(job({ lastStatus: "delivery_failed" }), [run("ok", 1)])
  assert.equal(standing.state, "failing")
  assert.equal(standing.deliveryFailed, true)
})

test("a run in flight outranks a failure, and the next run and the last are read off the host", () => {
  assert.equal(standingOf(job({ failureStreak: 1, state: "running" })).state, "running")
  assert.equal(standingOf(job(), [run("running", 5)]).state, "running")
  const standing = standingOf(job({ nextRunAt: "2026-12-10T07:30:00Z", lastRunAt: 1_765_000_000 }))
  assert.equal(standing.state, "healthy")
  assert.equal(standing.nextAt, Date.parse("2026-12-10T07:30:00Z"))
  assert.equal(standing.lastAt, 1_765_000_000_000, "unix seconds read as ms")
})

test("the list's headings hold every state once, and a heading orders running, then soonest, then by name", () => {
  const held = STANDING_GROUPS.flatMap((group) => group.holds)
  assert.deepEqual([...held].sort(), ["failing", "healthy", "paused", "running"])
  const item = (title, state, nextAt) => ({ title, standing: { state, nextAt } })
  const sorted = [
    item("Zed", "healthy", undefined),
    item("Later", "healthy", 200),
    item("Busy", "running", undefined),
    item("Soon", "healthy", 100),
    item("Alpha", "healthy", undefined),
  ].sort(byStanding)
  assert.deepEqual(
    sorted.map((one) => one.title),
    ["Busy", "Soon", "Later", "Alpha", "Zed"],
  )
})
