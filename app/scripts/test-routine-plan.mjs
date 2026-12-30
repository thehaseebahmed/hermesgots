import assert from "node:assert/strict"
import test from "node:test"

import {
  formOf,
  formProblem,
  kindOf,
  patchOf,
  planOf,
  routinesOf,
  runsByJob,
  runsLine,
  saidWords,
  standingOf,
  streakOf,
  stripOf,
  bodyOf,
  newForm,
} from "../src/lib/routine-plan.ts"

const NOW = new Date(2026, 11, 15, 9, 0).getTime()
const at = (h, m = 0, day = 0) => new Date(2026, 11, 15 + day, h, m).getTime()

const job = (id, more = {}) => ({
  id,
  name: id,
  prompt: `Do ${id}`,
  skills: ["web-search"],
  deliver: "gots",
  schedule: { kind: "cron", expr: "0 8 * * 1-5", display: "0 8 * * 1-5" },
  enabled: true,
  state: "scheduled",
  ...more,
})

test("a host's jobs read field by field, and a broken one is left out", () => {
  const [r] = routinesOf({
    jobs: [
      job("brief", {
        next_run_at: "2026-12-16T08:00:00Z",
        failure_streak: "2",
        last_status: "error",
      }),
      { name: "no id" },
    ],
  })
  assert.equal(r.id, "brief")
  assert.equal(r.failureStreak, 2)
  assert.equal(r.nextRunAt, Date.parse("2026-12-16T08:00:00Z"))
  assert.equal(routinesOf({ jobs: "nope" }).length, 0)
})

test("a finished run whose delivery failed counts as failed, a claimed one as running", () => {
  const runs = runsByJob({
    jobs: {
      a: [
        {
          id: "2",
          status: "completed",
          delivery_outcome: "failed",
          started_at: 20,
          finished_at: 30,
        },
        { id: "1", status: "completed", started_at: 10, finished_at: 14, session_id: "s1" },
        { id: "3", status: "claimed", claimed_at: 40 },
      ],
    },
  })
  assert.deepEqual(
    runs.a.map((r) => [r.id, r.status, r.dur]),
    [
      ["1", "ok", 4],
      ["2", "failed", 10],
      ["3", "running", undefined],
    ],
  )
  assert.equal(runs.a[0].session, "s1")
})

test("standing: running beats paused, paused beats failing", () => {
  const [running, paused, failing, fine] = routinesOf({
    jobs: [
      job("r", { state: "running", enabled: false }),
      job("p", { enabled: false, last_status: "error" }),
      job("f", { last_status: "delivery_failed" }),
      job("ok"),
    ],
  })
  assert.equal(standingOf(running), "running")
  assert.equal(standingOf(paused), "paused")
  assert.equal(standingOf(failing), "fail")
  assert.equal(standingOf(fine), "ok")
  assert.equal(streakOf(failing), 1)
})

test("the day plan: fails, the next run large, the rest of today, later, paused", () => {
  const routines = routinesOf({
    jobs: [
      job("later", { next_run_at: at(8, 0, 1) }),
      job("soon", { next_run_at: at(9, 30) }),
      job("tonight", { next_run_at: at(21) }),
      job("broken", { failure_streak: 3, next_run_at: at(10) }),
      job("off", { enabled: false }),
      job("unplanned"),
    ],
  })
  const plan = planOf(routines, {}, NOW)
  assert.deepEqual(
    plan.fails.map((r) => r.id),
    ["broken"],
  )
  assert.equal(plan.hero?.routine.id, "soon")
  assert.deepEqual(
    plan.today.map((p) => p.routine.id),
    ["tonight"],
  )
  assert.deepEqual(
    plan.later.map((p) => p.routine.id),
    ["later", "unplanned"],
  )
  assert.deepEqual(
    plan.paused.map((r) => r.id),
    ["off"],
  )
})

test("How often files each schedule", () => {
  const cron = (expr) => ({ kind: "cron", expr, display: expr })
  assert.equal(kindOf({ kind: "interval", minutes: 30, display: "every 30m" }), "often")
  assert.equal(kindOf(cron("0 8 * * *")), "daily")
  assert.equal(kindOf(cron("0 8 * * 1-5")), "daily")
  assert.equal(kindOf(cron("0 9 * * 1")), "weekly")
  assert.equal(kindOf(cron("0 9 1 * *")), "other")
  assert.equal(kindOf(cron("*/15 * * * *")), "often")
})

test("the strip pads the start with grey and leaves a running run out", () => {
  const runs = [
    { id: "1", status: "ok", at: 1 },
    { id: "2", status: "failed", at: 2 },
    { id: "3", status: "running", at: 3 },
  ]
  assert.deepEqual(stripOf(runs, 4), [null, null, "ok", "fail"])
  assert.equal(runsLine(runs), "Last 2 runs · 1 failed")
  assert.equal(runsLine([]), "No runs yet")
})

test("a silent run reads friendly instead of its raw marker", () => {
  assert.equal(saidWords("[SILENT]"), "No response")
  assert.equal(saidWords("  [silent]\n"), "No response")
  assert.equal(saidWords("All good."), "All good.")
  assert.equal(saidWords("  "), "")
})

test("the form opens with what the host holds, and a save sends only what changed", () => {
  const [r] = routinesOf({ jobs: [job("brief", { deliver: "telegram" })] })
  const form = formOf(r)
  assert.equal(form.preset, "weekdays")
  assert.equal(form.at, "08:00")
  assert.equal(form.deliver, "keep")
  assert.deepEqual(patchOf(r, form), {}, "nothing changed, nothing sent")
  assert.deepEqual(patchOf(r, { ...form, at: "09:30", skills: ["web-search", "files"] }), {
    schedule: "30 9 * * 1-5",
    skills: ["web-search", "files"],
  })
  assert.deepEqual(patchOf(r, { ...form, deliver: "none" }), { deliver: "local" })
})

test("a new routine needs a name, what it does and a time it can read", () => {
  const blank = newForm()
  assert.equal(formProblem(blank, true), "Name the routine.")
  assert.equal(formProblem({ ...blank, name: "Brief" }, true), "Say what the routine does.")
  const filled = { ...blank, name: "Brief", prompt: "Sum up my mail" }
  assert.equal(formProblem({ ...filled, at: "25:00" }, true), "Say the time as HH:MM, like 08:00.")
  assert.equal(
    formProblem({ ...filled, preset: "minutes", at: "0" }, true),
    "Say how many, as a whole number.",
  )
  assert.equal(formProblem(filled, true), undefined)
  assert.deepEqual(bodyOf({ ...filled, preset: "minutes", at: "45" }), {
    name: "Brief",
    prompt: "Sum up my mail",
    schedule: "45m",
    deliver: "gots",
    skills: [],
  })
})
