/**
 * The bot profile's plain rules: when a plugin reads as out of date, how a host's cron jobs read,
 * and the words a file tile and a visit's time say.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { cronJobsOf } from "../src/lib/cron-jobs.ts"
import { MIN_PLUGIN_VERSION, pluginOutdated } from "../src/lib/plugin-version.ts"
import { editedWhen, tileIds, whenText, words } from "../src/lib/profile-words.ts"

test("a plugin older than the floor is out of date; the floor, newer or unknown isn't", () => {
  assert.equal(pluginOutdated("0.140.9"), true)
  assert.equal(pluginOutdated(MIN_PLUGIN_VERSION), false)
  assert.equal(pluginOutdated("0.200.0"), false)
  assert.equal(pluginOutdated(undefined), false)
  assert.equal(pluginOutdated("not a version"), false)
})

test("a job reads field by field: its name or id, its schedule's words, and paused ones too", () => {
  const jobs = cronJobsOf({
    jobs: [
      { id: "a", name: "Morning brief", schedule: { kind: "cron", expr: "0 7 * * *" } },
      { id: "b", schedule_display: "every 30m", schedule: { kind: "interval", minutes: 30 } },
      { id: "c", enabled: false, schedule: "nonsense" },
      { name: "no id" },
      null,
    ],
  })
  assert.deepEqual(
    jobs.map((j) => [j.id, j.title, j.enabled, j.schedule.display]),
    [
      ["a", "Morning brief", true, "0 7 * * *"],
      ["b", "b", true, "every 30m"],
      ["c", "c", false, "nonsense"],
    ],
  )
  assert.equal(jobs[0].schedule.kind, "cron")
  assert.equal(jobs[1].schedule.minutes, 30)
  assert.deepEqual(cronJobsOf({}), [])
  assert.deepEqual(cronJobsOf(null), [])
})

test("a file tile says never written, today, yesterday, days ago or the date", () => {
  const now = new Date(2026, 11, 15, 18, 0).getTime()
  const at = (d, h = 9) => new Date(2026, 11, d, h).getTime()
  assert.equal(editedWhen(undefined, now), "Not written yet")
  assert.equal(editedWhen({ modified: null }, now), "Not written yet")
  assert.equal(editedWhen({ modified: at(15) }, now), "Edited today")
  assert.equal(editedWhen({ modified: at(14, 23) }, now), "Edited yesterday")
  assert.equal(editedWhen({ modified: at(12) }, now), "Edited 3 days ago")
  assert.match(editedWhen({ modified: at(1) }, now), /^Edited (1 Dec|Dec 1)$/)
})

test("a visit is today's or yesterday's by the clock, an older one by its day", () => {
  const now = new Date(2026, 11, 15, 18, 0).getTime()
  assert.match(whenText(new Date(2026, 11, 15, 9, 12).getTime(), now), /^Today, /)
  assert.match(whenText(new Date(2026, 11, 14, 18, 40).getTime(), now), /^Yesterday, /)
  assert.match(whenText(new Date(2026, 11, 12).getTime(), now), /^(12 Dec|Dec 12)$/)
})

test("a refusal says the host's own words, else the fallback", () => {
  assert.equal(words(new Error("  No such file. "), "Couldn’t"), "No such file.")
  assert.equal(words(new Error(""), "Couldn’t"), "Couldn’t")
  assert.equal(words("odd", "Couldn’t"), "Couldn’t")
})

test("a CLI host's profile draws User and Memory and never a Soul; a Hermes host's draws all three", () => {
  const order = ["soul", "user", "memory"]
  assert.deepEqual(tileIds(order, undefined), order)
  assert.deepEqual(tileIds(order, "claude"), ["user", "memory"])
})
