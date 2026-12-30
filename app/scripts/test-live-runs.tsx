import assert from "node:assert/strict"
import test from "node:test"

import { parseLiveRuns, sameLiveRuns, withExpected } from "@/lib/live-runs"

test("sameLiveRuns detects identical and changed live-runs snapshots", () => {
  const a = parseLiveRuns({
    sessions: { s1: "running", s2: "waiting_for_approval" },
    run_ids: { s1: "r1" },
    waiting: { s2: { kind: "approval", command: "rm -rf /tmp/x" } },
    subagents: { s1: 1 },
    waking: {},
    ended: { s3: 1000 },
  })
  const b = parseLiveRuns({
    sessions: { s1: "running", s2: "waiting_for_approval" },
    run_ids: { s1: "r1" },
    waiting: { s2: { kind: "approval", command: "rm -rf /tmp/x" } },
    subagents: { s1: 1 },
    waking: {},
    ended: { s3: 1000 },
  })
  assert.equal(sameLiveRuns(undefined, a), false)
  assert.equal(sameLiveRuns(a, b), true)

  const c = parseLiveRuns({
    sessions: { s1: "running" },
    run_ids: { s1: "r1" },
    waiting: {},
    subagents: { s1: 1 },
    waking: {},
    ended: { s3: 1000 },
  })
  assert.equal(sameLiveRuns(a, c), false)
})

test("an expected session counts running and leaves the host answer alone", () => {
  const host = parseLiveRuns({
    sessions: { s1: "running" },
    run_ids: { s1: "r1" },
    waiting: {},
    subagents: {},
    waking: {},
    ended: {},
  })
  assert.equal(
    withExpected(host, undefined),
    host,
    "no expectation leaves the host answer as it was",
  )
  assert.equal(
    withExpected(host, new Set(["s1"])),
    host,
    "a session the host already counts leaves the answer as it was",
  )
  const merged = withExpected(host, new Set(["s1", "s2"]))
  assert.equal(merged.running.has("s2"), true, "the expected session counts running")
  assert.equal(merged.running.has("s1"), true)
  assert.equal(host.running.has("s2"), false, "the host answer keeps its own running set")
  assert.equal(merged.runs.s1, "r1", "the host run id still stands")
})

test("a wait's end is told on this device's clock, and a poll's jitter changes nothing", () => {
  const answer = (now: number) =>
    parseLiveRuns({
      waiting: { s1: { kind: "question", count: 1, ends_at: 1_000_000 }, s2: { kind: "plan" } },
      ran_out: { s3: { kind: "approval", at: 5 }, s4: { kind: "sudo", at: 5 } },
      now,
    })
  const near = answer(Date.now() + 800)
  assert.equal(near.waiting.s1.endsAt, 1_000_000, "a second is travel, not a wrong clock")
  assert.equal(near.waiting.s2.endsAt, undefined, "no limit, no time")
  assert.equal(sameLiveRuns(near, answer(Date.now() - 900)), true)
  assert.equal(answer(Date.now() + 3_600_000).waiting.s1.endsAt, 1_000_000 - 3_600_000)
  assert.deepEqual(near.ranOut, { s3: { kind: "approval", at: 5 } }, "only kinds a row can say")
})

test("background jobs are read by chat, and a host that lists none has none", () => {
  const job = { id: "b1", description: "pnpm dev", started_at: 5 }
  const read = parseLiveRuns({ jobs: { s1: [job, { id: 4 }, "x"], s2: [], s3: "no" } })
  assert.deepEqual(read.jobs, { s1: [{ id: "b1", description: "pnpm dev" }] })
  assert.deepEqual(parseLiveRuns({}).jobs, {})
  assert.equal(sameLiveRuns(read, parseLiveRuns({ jobs: { s1: [job] } })), true)
  assert.equal(sameLiveRuns(read, parseLiveRuns({})), false)
})
