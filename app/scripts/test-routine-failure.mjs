/**
 * The Routines row's dot: this device's record of what each bot last answered — the flag and the
 * moment, per bot — and the slow pass that asks each due bot for its jobs **alone**, no run ledger,
 * at most once every ten minutes measured from that bot's own moment.
 *
 * The pass reads through the real client (`syncJobs` over a faked HTTP boundary), so "jobs and no
 * ledger" is read off the requests the host was actually asked, not off a stand-in for them.
 */
import assert from "node:assert/strict"
import { register } from "node:module"
import test from "node:test"

import { installLocalStorage, refuseWrites } from "./local-storage.mjs"

// The record is read once, when the module is first imported, so the store it reads is installed here.
const stored = installLocalStorage()

// The record's pass reads through the app's own client, which speaks the app's aliases: a unit test
// is given the app's resolver, as `test-session-start.mjs` is.
register("./component-loader.mjs", import.meta.url)

const { ROUTINE_DOT_MS } = await import("../src/lib/freshness.ts")
const { syncCron, syncJobs } = await import("../src/lib/cron.ts")
const {
  KEY,
  failingIn,
  isStale,
  noteRoutineState,
  parseRecord,
  passRoutineDot,
  routineDotSnapshot,
  withAnswers,
} = await import("../src/lib/routine-dot.ts")

/** The moment the cases measure the pass from: one fixed clock, so no case waits on a real one. */
const T = 1_760_000_000_000

/**
 * A clock each later case moves forward, so an answer it writes is always newer than the case before
 * it: the record keeps the newer answer per bot (and so does the one a second window writes), so a
 * case that seeded an older moment would be refused rather than overwrite.
 */
let CLOCK = T
const later = (ms = 86_400_000) => (CLOCK += ms)

/** The answer a bot's host gives: a job of its own, failing or healthy, in Hermes's own shape. */
const job = (id, failing = false) => ({
  id,
  name: id,
  enabled: true,
  failure_streak: failing ? 2 : 0,
  last_status: failing ? "error" : "ok",
})

/** A job as the app holds it, for the reads a test hands the record directly. */
const held = (id, failing = false, enabled = true) => ({
  id,
  name: id,
  enabled,
  failureStreak: failing ? 2 : 0,
  lastStatus: failing ? "error" : "ok",
})

/** A bot as its host is asked: an address, and the key a request carries. */
const bot = (name) => ({
  id: `bot-${name}`,
  name,
  baseUrl: `http://${name}.test/v1`,
  apiKey: "test-key",
  model: "test/model",
  botId: `bot-${name}`,
  createdAt: 1,
  updatedAt: 1,
})

const BOT_A = bot("a")
const BOT_B = bot("b")

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })

/** Each bot's host, answering the jobs route alone, and every path it was asked. */
function host(jobsByHost) {
  const asked = []
  globalThis.fetch = async (input) => {
    const url = new URL(String(input))
    asked.push(url.pathname)
    if (url.pathname === "/api/jobs") return json({ jobs: jobsByHost[url.host] ?? [] })
    return json({ error: { message: `No route for ${url.pathname}` } }, 404)
  }
  return asked
}

/** The entry one bot holds, or `undefined` where this device has none. */
const entryOf = (botId) => routineDotSnapshot().bots[botId]

test("a pass asks each bot for its jobs alone, and reads no ledger", async () => {
  const asked = host({
    "a.test": [job("job-a", true)],
    "b.test": [job("job-b")],
  })
  await passRoutineDot([BOT_A, BOT_B], { now: () => T })

  assert.deepEqual(asked, ["/api/jobs", "/api/jobs"], "one jobs read per bot, one at a time")
  assert.ok(
    asked.every((path) => path === "/api/jobs"),
    "no ledger route — `/plugins/gots/cron/runs` — was asked at all",
  )
  assert.deepEqual(
    entryOf(BOT_A.id),
    { failing: true, at: T },
    "each bot's answer is kept with the moment it answered",
  )
  assert.deepEqual(entryOf(BOT_B.id), { failing: false, at: T }, "and its own flag")
  assert.equal(
    failingIn(routineDotSnapshot(), [BOT_A.id]),
    true,
    "a failing job is recorded for its bot",
  )
  assert.equal(failingIn(routineDotSnapshot(), [BOT_B.id]), false, "and a healthy one for its own")
})

test("a second pass inside ten minutes asks nothing; one at ten minutes asks again", async () => {
  const asked = host({ "a.test": [job("job-a", true)], "b.test": [job("job-b")] })
  await passRoutineDot([BOT_A, BOT_B], { now: () => T + ROUTINE_DOT_MS - 1 })
  assert.deepEqual(asked, [], "inside each bot's own pace, the pass asks nothing")

  await passRoutineDot([BOT_A, BOT_B], { now: () => T + ROUTINE_DOT_MS })
  assert.equal(asked.length, 2, "ten minutes after each bot's moment, every bot is asked again")
})

test("one bot's read does not postpone another bot's pass", async () => {
  // One bot was answered a minute ago, the other over ten minutes ago: only the old one is due.
  const at = later()
  noteRoutineState(BOT_A.id, [held("job-a")], at - 60_000)
  noteRoutineState(BOT_B.id, [held("job-b")], at - ROUTINE_DOT_MS - 1)
  const asked = []
  await passRoutineDot([BOT_A, BOT_B], {
    read: async (profile) => {
      asked.push(profile.id)
      return [held("job-a", true)]
    },
    now: () => at,
  })

  assert.deepEqual(asked, [BOT_B.id], "only the bot whose own answer is a full pace old")
  assert.deepEqual(
    entryOf(BOT_A.id),
    { failing: false, at: at - 60_000 },
    "the fresh bot keeps its own answer and moment",
  )
  assert.deepEqual(entryOf(BOT_B.id), { failing: true, at }, "and the due one answers")
})

test("an unanswered bot keeps the entry and the moment it had: silence is not recovery", async () => {
  const at = later()
  noteRoutineState(BOT_A.id, [held("job-a", true)], at - ROUTINE_DOT_MS)
  noteRoutineState(BOT_B.id, [held("job-b")], at - ROUTINE_DOT_MS)
  const read = async (profile) => {
    if (profile.id === BOT_A.id) throw new Error("offline")
    return [held("job-b")]
  }
  await passRoutineDot([BOT_A, BOT_B], { read, now: () => at })

  assert.deepEqual(
    entryOf(BOT_A.id),
    { failing: true, at: at - ROUTINE_DOT_MS },
    "the unreachable bot keeps its mark and moment",
  )
  assert.deepEqual(
    entryOf(BOT_B.id),
    { failing: false, at },
    "the one that answered says what it found",
  )
  assert.equal(
    failingIn(routineDotSnapshot(), [BOT_A.id]),
    true,
    "so the dot still wears its failure",
  )
})

test("a paused routine's failure counts for nothing: the marker is for a routine failing now", async () => {
  const at = later()
  // Paused after it failed, a routine keeps its streak: that streak is history, and the marker is
  // about what the bot is doing now.
  noteRoutineState(BOT_A.id, [held("job-a", true, false)], at)
  assert.equal(
    entryOf(BOT_A.id).failing,
    false,
    "a routine paused with a failure streak behind it draws no marker",
  )

  noteRoutineState(BOT_A.id, [held("job-a", true), held("job-b", false, false)], at + 1)
  assert.equal(
    entryOf(BOT_A.id).failing,
    true,
    "while a failing routine that still runs wears it, whatever is paused beside it",
  )

  // The pass's own read answers the same way as a screen's read.
  await passRoutineDot([BOT_B], {
    read: async () => [held("job-c", true, false)],
    now: () => at + ROUTINE_DOT_MS,
  })
  assert.deepEqual(
    entryOf(BOT_B.id),
    { failing: false, at: at + ROUTINE_DOT_MS },
    "a pass that finds only a paused failure writes no marker either",
  )
})

test("a bot's answer replaces the entry it had", async () => {
  const at = later()
  noteRoutineState(BOT_A.id, [held("job-a", true)], at)
  assert.equal(
    failingIn(routineDotSnapshot(), [BOT_A.id]),
    true,
    "the failure stands before the read",
  )

  await passRoutineDot([BOT_A], {
    read: async () => [held("job-a")],
    now: () => at + ROUTINE_DOT_MS,
  })
  assert.equal(
    failingIn(routineDotSnapshot(), [BOT_A.id]),
    false,
    "a later answer that finds nothing failing is the one that stands",
  )
  assert.deepEqual(
    entryOf(BOT_A.id),
    { failing: false, at: at + ROUTINE_DOT_MS },
    "with its own moment",
  )
})

test("a bot no longer enabled stops counting even while its entry says failing", () => {
  const at = later()
  noteRoutineState(BOT_A.id, [held("job-a", true)], at)
  noteRoutineState(BOT_B.id, [held("job-b")], at)
  assert.equal(
    failingIn(routineDotSnapshot(), [BOT_A.id]),
    true,
    "the bot's own entry still says so",
  )
  assert.equal(
    failingIn(routineDotSnapshot(), [BOT_B.id]),
    false,
    "a failing entry for a bot this device no longer enables is no dot",
  )
  assert.equal(failingIn(routineDotSnapshot(), []), false, "and no enabled bot is no dot at all")
})

test("a record this build cannot read is no entry at all", () => {
  assert.deepEqual(parseRecord(null), { bots: {} }, "nothing stored")
  assert.deepEqual(parseRecord('{"bots":'), { bots: {} }, "a truncated record")
  assert.deepEqual(parseRecord("[1]"), { bots: {} }, "a list is not this record")
  assert.deepEqual(
    parseRecord(
      '{"bots":{"bot-a":{"failing":true,"at":12},"bot-b":{"failing":"yes","at":1},"bot-c":7}}',
    ),
    { bots: { "bot-a": { failing: true, at: 12 } } },
    "a readable entry stands while an unreadable one is no claim",
  )
  assert.deepEqual(
    parseRecord('{"bots":{"bot-a":{"failing":false}}}'),
    { bots: { "bot-a": { failing: false, at: 0 } } },
    "an entry with no moment is kept, and is due a read",
  )
})

test("staleness is per bot: one fresh entry does not cover another bot", () => {
  const record = { bots: { "bot-a": { failing: false, at: T } } }
  assert.equal(
    isStale(record, ["bot-a"], T + ROUTINE_DOT_MS - 1),
    false,
    "a bot inside its pace is not due",
  )
  assert.equal(isStale(record, ["bot-a"], T + ROUTINE_DOT_MS), true, "at its pace it is")
  assert.equal(
    isStale(record, ["bot-a", "bot-b"], T + 1),
    true,
    "a bot with no entry is due at once",
  )
  assert.equal(
    isStale(parseRecord(null), ["bot-a"], T),
    true,
    "a device that never asked is due a pass",
  )
  assert.equal(isStale(record, [], T), false, "and no enabled bot is nothing to ask")
})

test("storage that refuses the write still keeps the record for this session", () => {
  const at = later()
  const restore = refuseWrites()
  try {
    noteRoutineState(BOT_B.id, [held("job-b", true)], at)
    assert.equal(
      failingIn(routineDotSnapshot(), [BOT_B.id]),
      true,
      "the dot holds while the app is open",
    )
  } finally {
    restore()
    noteRoutineState(BOT_B.id, [held("job-b")], at + 1)
  }
  assert.equal(stored.has(KEY), true, "a write that lands keeps the record on this device")
})

test("a pass writes once at its end, with every answer it got", async () => {
  const at = later()
  noteRoutineState(BOT_A.id, [], at)
  let writes = 0
  const setItem = globalThis.localStorage.setItem
  globalThis.localStorage.setItem = (key, value) => {
    writes += 1
    setItem(key, value)
  }
  try {
    await passRoutineDot([BOT_A, BOT_B], {
      read: async (profile) => (profile.id === BOT_A.id ? [held("job-a", true)] : [held("job-b")]),
      now: () => at + ROUTINE_DOT_MS,
    })
  } finally {
    globalThis.localStorage.setItem = setItem
  }

  assert.equal(writes, 1, "one storage write for the whole pass")
  assert.deepEqual(
    entryOf(BOT_A.id),
    { failing: true, at: at + ROUTINE_DOT_MS },
    "the failing bot's answer stands, with the moment it answered",
  )
  assert.deepEqual(
    entryOf(BOT_B.id),
    { failing: false, at: at + ROUTINE_DOT_MS },
    "and the healthy one's",
  )
})

test("a host that never answers cannot wedge the pass: it settles on the deadline and a later pass runs", async () => {
  const at = later()
  noteRoutineState(BOT_A.id, [held("job-a")], at - ROUTINE_DOT_MS)
  const realTimeout = AbortSignal.timeout
  const realFetch = globalThis.fetch
  // The app's own deadline, shortened to something a test can wait for: the read the pass makes is
  // the real `syncJobs`, so this is the timeout it really carries.
  AbortSignal.timeout = () => realTimeout(20)
  globalThis.fetch = (_input, init) =>
    new Promise((_resolve, reject) => {
      const signal = init?.signal
      const fail = () => reject(new DOMException("The operation timed out.", "TimeoutError"))
      if (signal?.aborted) return fail()
      signal?.addEventListener("abort", fail, { once: true })
    })
  try {
    // The deadline's own timer is unref'd, so a test that awaited it alone would empty the event
    // loop before it fired; this timer keeps the loop up and says whether the pass settled in time.
    let patience
    const pass = passRoutineDot([BOT_A], { now: () => at })
    const settled = await Promise.race([
      pass.then(() => true),
      new Promise((resolve) => (patience = setTimeout(() => resolve(false), 2_000))),
    ])
    clearTimeout(patience)
    assert.equal(
      settled,
      true,
      "the pass settled rather than waiting forever on a host that never answered",
    )
  } finally {
    AbortSignal.timeout = realTimeout
    globalThis.fetch = realFetch
  }
  assert.deepEqual(
    entryOf(BOT_A.id),
    { failing: false, at: at - ROUTINE_DOT_MS },
    "a read that timed out wrote nothing, so the bot keeps the answer it had",
  )

  // The guard is cleared: the pass after it asks again and lands its answer.
  const asked = host({ "a.test": [job("job-a", true)] })
  await passRoutineDot([BOT_A], { now: () => at })
  assert.deepEqual(asked, ["/api/jobs"], "a later pass still runs")
  assert.deepEqual(entryOf(BOT_A.id), { failing: true, at })
})

test("two jobs reads for one connection share one request, and the next read asks again", async () => {
  let release
  const gate = new Promise((resolve) => (release = resolve))
  let jobsAsked = 0
  globalThis.fetch = async (input) => {
    const url = new URL(String(input))
    if (url.pathname !== "/api/jobs") return json({ object: "cron_runs", jobs: {} })
    jobsAsked += 1
    await gate
    return json({ jobs: [job("job-a")] })
  }

  // A pass and a screen asking one connection at once, as first open does.
  const one = syncJobs(BOT_A)
  const two = syncCron(BOT_A)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(jobsAsked, 1, "the two asks joined the one jobs request already out")

  release()
  const [jobs, state] = await Promise.all([one, two])
  assert.deepEqual(
    jobs.map((one) => one.id),
    ["job-a"],
    "both callers get the one answer",
  )
  assert.deepEqual(
    state.jobs.map((one) => one.id),
    ["job-a"],
    "and the sync's jobs half too",
  )
  assert.equal(state.ledger, "ok", "with the ledger it read beside it")

  await syncJobs(BOT_A)
  assert.equal(jobsAsked, 2, "once it settled, the next read asks the host again")
})

test("a pass's older answer never moves a bot's newer answer back", () => {
  const at = later()
  noteRoutineState(BOT_A.id, [held("job-a")], at + 1)

  const stale = withAnswers(routineDotSnapshot(), { [BOT_A.id]: { failing: true, at } })
  assert.deepEqual(
    stale.bots[BOT_A.id],
    { failing: false, at: at + 1 },
    "a screen's answer at t+1 survives a pass carrying t",
  )

  const fresh = withAnswers(stale, { [BOT_A.id]: { failing: true, at: at + 2 } })
  assert.deepEqual(
    fresh.bots[BOT_A.id],
    { failing: true, at: at + 2 },
    "and a later answer still replaces it",
  )
})

test("a second window's newer answer survives this window's next write", () => {
  const at = later()
  noteRoutineState(BOT_A.id, [held("job-a")], at)
  // Another window answered bot-b after this window loaded; its answer is what storage holds.
  stored.set(KEY, JSON.stringify({ bots: { [BOT_B.id]: { failing: true, at: at + 5 } } }))

  noteRoutineState(BOT_A.id, [held("job-a")], at)

  assert.deepEqual(
    entryOf(BOT_B.id),
    { failing: true, at: at + 5 },
    "the other window's answer is not clobbered by this window's older snapshot",
  )
  assert.deepEqual(entryOf(BOT_A.id), { failing: false, at }, "and this window's own answer stands")
})
