/**
 * A routine's run has a screen of its own, at `/routines/run/<run>`: the transcript the run wrote,
 * read-only, under a bar naming the routine and when it ran (ADR 0210).
 *
 * The address names the run alone, because a notification cannot name the bot — so the screen asks
 * every enabled bot for its jobs and their runs and takes the answer that holds the run. The boundary
 * is Hermes's own: each bot's Host answers `/api/jobs` and the plugin's `/cron/runs`, and the run's
 * transcript is a session's rows. A record an older plugin published for a run still has an address,
 * and it lands here.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { ChatPage } from "@/routes/chat"
import { RoutineRunPage } from "@/routes/routine-run"
import { db } from "@/lib/db"
import type { SessionMessage } from "@/lib/hermes"
import { RUN_GONE, RUN_UNREAD } from "@/lib/routine-transcript"
import {
  Path,
  botProfile,
  click,
  find,
  findAll,
  json,
  missing,
  mount,
  path,
  seedSettings,
  until,
  wordsOf,
} from "./component-kit.tsx"

const BOT_A = botProfile("run-a", { id: "bot-a", name: "Mainly", hermesProfile: "a" })
const BOT_B = botProfile("run-b", { id: "bot-b", name: "Otherly", hermesProfile: "b" })

const JOB = "job-morning"
const TITLE = "Morning watch"
const PROMPT = "Morning watch: check the feeds."
const ANSWER = "Checked the feeds: three things worth reading."
const AT = "2026-11-08T07:00:00Z"
const END = "2026-11-08T07:00:12Z"

/** The run a case opens: its own id, since a run that is over is read once for the process's life. */
let run = "cron_a_1"
const ownRun = (name: string) => {
  run = `cron_${name}_1767225600`
}

interface Host {
  /** The runs the bot's ledger names, by job. */
  runs?: Record<string, unknown[]>
  /** The status a host that cannot serve cron answers `/api/jobs` with. */
  refuses?: number
  /** The run's rows, or null for a host that no longer holds the session. */
  rows?: SessionMessage[] | null
  /** The status the transcript read is answered with, where it is not the 404 an empty run gets. */
  rowsStatus?: number
}

/** Each bot's host, by the hostname its profile's address carries. */
const hosts: Record<string, Host> = {}
const hostOf = (profile: typeof BOT_A) => new URL(profile.baseUrl).host

/** The run's transcript, as a host serves a session's rows. */
const RUN_ROWS: SessionMessage[] = [
  { id: 900, role: "user", content: PROMPT, timestamp: Date.parse(AT) / 1000 - 2 },
  { id: 901, role: "assistant", content: ANSWER, timestamp: Date.parse(AT) / 1000 - 1 },
]

/** A run of the morning job, as Hermes's ledger names it. */
const completed = () => ({
  id: run,
  job_id: JOB,
  status: "completed",
  started_at: AT,
  finished_at: END,
  delivery_outcome: "delivered",
})

/**
 * The bots' hosts: every bot asked for its jobs and its runs, which is how the screen finds the bot a
 * run of an address belongs to, and the run's own session asked for its rows.
 */
function serve({
  holds = true,
  hostA = {},
  hostB = {},
}: { holds?: boolean; hostA?: Host; hostB?: Host } = {}) {
  hosts[hostOf(BOT_A)] = hostA
  hosts[hostOf(BOT_B)] = hostB
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const host = hosts[url.host] ?? {}
    const method = (init?.method ?? "GET").toUpperCase()
    if (url.pathname.endsWith("/plugins/gots/info")) return json({ name: "gots", features: [] })
    if (url.pathname.endsWith("/plugins/gots/cron/runs"))
      return json({ object: "cron_runs", jobs: host.runs ?? {} })
    if (url.pathname.endsWith("/api/jobs"))
      return host.refuses
        ? json({ error: { message: "Cron scheduler is not available." } }, host.refuses)
        : json({ jobs: [{ id: JOB, name: TITLE, enabled: true, schedule_display: "Every day" }] })
    if (url.pathname.endsWith(`/api/sessions/${run}/messages`))
      return host.rows
        ? json({ data: host.rows })
        : json({ error: { message: "No such session." } }, host.rowsStatus ?? 404)
    if (method !== "GET") return json({ ok: true })
    return json({})
  }) as typeof fetch
  return holds
}

/** A device holding both bots, with the routine's run on the first of them. */
async function seed() {
  await seedSettings({ activeProfileId: BOT_A.id })
  await db.profiles.clear()
  await db.profiles.bulkPut([BOT_A, BOT_B])
  await db.conversations.clear()
  await db.messages.clear()
}

const screen = (entry: string) => (
  <MemoryRouter initialEntries={[entry]}>
    <Path />
    <Routes>
      <Route path="routines" element={<p data-routines />} />
      <Route path="routines/run/:runId" element={<RoutineRunPage />} />
      <Route path="c/:id" element={<ChatPage slot="route" />} />
    </Routes>
  </MemoryRouter>
)

const drew = (words: string) =>
  findAll("[data-slot=message]").some((row) => row.textContent?.includes(words))

test("a run's screen reads the run under the header naming the routine", async () => {
  ownRun("read")
  serve({ hostA: { runs: { [JOB]: [completed()] }, rows: RUN_ROWS } })
  await seed()
  await mount(screen(`/routines/run/${run}`), async () => {
    await until(async () => drew(ANSWER), "the run's own transcript")
    assert.ok(drew(PROMPT), "its prompt draws too: the transcript is the session's own")
    assert.equal(wordsOf(find("[data-slot=header-title]")), TITLE, "the bar names the routine")
    assert.match(
      wordsOf(find("[data-slot=header-line]")),
      /Ran Nov 8th, 2026/,
      "and says when it ran, off the ledger's own clock",
    )
    assert.equal(findAll("textarea").length, 0, "and nothing here can be sent")
    const note = wordsOf(find("[data-slot=routine-note]"))
    assert.match(note, /read-only/i, "the composer's place says what the screen is")
    assert.match(note, /won't take a reply/i, "and why: Hermes refuses a turn in a cron session")
  })
})

test("a run is found on whichever bot ran it, from the run's id alone", async () => {
  ownRun("other")
  serve({ hostA: { runs: {} }, hostB: { runs: { [JOB]: [completed()] }, rows: RUN_ROWS } })
  await seed()
  await mount(screen(`/routines/run/${run}`), async () => {
    await until(async () => drew(ANSWER), "the run the second bot ran")
    assert.equal(wordsOf(find("[data-slot=header-title]")), TITLE, "under the routine's name")
  })
})

test("a failed run says what happened and how long it took", async () => {
  ownRun("failed")
  serve({
    hostA: {
      runs: {
        [JOB]: [{ ...completed(), status: "failed", error: "The feeds were unreachable." }],
      },
      rows: [],
    },
  })
  await seed()
  await mount(screen(`/routines/run/${run}`), async () => {
    await until(
      async () => wordsOf(find("[data-slot=header-line]")).includes("Failed"),
      "the run's outcome",
    )
    const line = wordsOf(find("[data-slot=header-line]"))
    assert.match(line, /Failed · took 12\.0s/, "the outcome, and how long the run took")
    assert.match(line, /The feeds were unreachable\./, "and the host's own error")
  })
})

test("a run still in flight is not called gone, though it has written nothing yet", async () => {
  // A claimed run's session is made when its first row is: Hermes answers 404 until then. The bar says
  // Running, and the screen says nothing more — a run that is being written is not one the host swept.
  ownRun("running")
  serve({
    hostA: {
      runs: { [JOB]: [{ ...completed(), status: "running", finished_at: null }] },
      rows: null,
    },
  })
  await seed()
  await mount(screen(`/routines/run/${run}`), async () => {
    await until(
      async () => wordsOf(find("[data-slot=header-line]")).includes("Running"),
      "the run's own state",
    )
    assert.equal(
      missing("[data-slot=routine-run-note]"),
      true,
      "and nothing says the run is no longer on the host",
    )
    assert.equal(
      missing("[data-slot=run-note]"),
      true,
      "nor that it couldn't be read: it is being written",
    )
  })
})

test("a run no bot's ledger names says it is gone, rather than spinning", async () => {
  ownRun("gone")
  serve({ hostA: { runs: {} }, hostB: { runs: {} } })
  await seed()
  await mount(screen(`/routines/run/${run}`), async () => {
    await until(async () => wordsOf(find("[data-slot=run-note]")) === RUN_GONE, "the note")
    assert.equal(findAll("textarea").length, 0, "and the screen still takes nothing")
  })
})

test("a host that couldn't be read is told apart from a run that is gone", async () => {
  ownRun("unread")
  serve({ hostA: { refuses: 500 }, hostB: { refuses: 500 } })
  await seed()
  await mount(screen(`/routines/run/${run}`), async () => {
    await until(async () => wordsOf(find("[data-slot=run-note]")) === RUN_UNREAD, "the note")
  })
})

test("the way back is the routines section", async () => {
  ownRun("back")
  serve({ hostA: { runs: { [JOB]: [completed()] }, rows: RUN_ROWS } })
  await seed()
  await mount(screen(`/routines/run/${run}`), async () => {
    await until(async () => drew(ANSWER), "the run's own transcript")
    await click(find('[aria-label="Back to routines"]'))
    await until(async () => path() === "/routines", "the section the run was opened from")
  })
})

test("a run the ledger no longer names is read from the record an older plugin published for it", async () => {
  // Hermes's ledger keeps the newest runs of a job; a record an older plugin published names the bot a
  // run of that window ran for, which is the one thing the ledger was saying — so the run is still a
  // run this device can read (ADR 0210).
  ownRun("published")
  serve({ hostA: { runs: {}, rows: RUN_ROWS } })
  await seed()
  await db.conversations.put({
    id: `routine-${JOB}-${run}`,
    profileId: BOT_A.id,
    title: TITLE,
    titleEdited: true,
    hermesSessionId: run,
    createdAt: Date.parse(END),
    updatedAt: Date.parse(END),
    changedAt: Date.parse(END),
    routine: true,
    line: ANSWER,
  })
  await mount(screen(`/routines/run/${run}`), async () => {
    await until(async () => drew(ANSWER), "the run's own transcript")
    assert.equal(wordsOf(find("[data-slot=header-title]")), TITLE, "under the routine's name")
    assert.match(wordsOf(find("[data-slot=header-line]")), /Ran Nov 8th, 2026/)
  })
})

test("a record an older plugin published for a run still lands on the run's screen", async () => {
  ownRun("legacy")
  serve({ hostA: { runs: { [JOB]: [completed()] }, rows: RUN_ROWS } })
  await seed()
  await db.conversations.put({
    id: `routine-${JOB}-${run}`,
    profileId: BOT_A.id,
    title: TITLE,
    titleEdited: true,
    hermesSessionId: run,
    createdAt: Date.parse(END),
    updatedAt: Date.parse(END),
    changedAt: Date.parse(END),
    routine: true,
    line: ANSWER,
  })
  await mount(screen(`/c/routine-${JOB}-${run}`), async () => {
    await until(async () => path() === `/routines/run/${run}`, "the run's own screen")
    await until(async () => drew(ANSWER), "and the run's transcript on it")
  })
})

test("a run whose ledger execution id differs from its session_id opens from either address", async () => {
  ownRun("split-session")
  const execId = "exec-uuid-9f8e7d6c"
  serve({
    hostA: {
      runs: { [JOB]: [{ ...completed(), id: execId, session_id: run }] },
      rows: RUN_ROWS,
    },
  })
  await seed()
  await mount(screen(`/routines/run/${run}`), async () => {
    await until(async () => drew(ANSWER), "the transcript via session_id address")
    assert.equal(wordsOf(find("[data-slot=header-title]")), TITLE)
  })
  await mount(screen(`/routines/run/${execId}`), async () => {
    await until(async () => drew(ANSWER), "the transcript via execution id address")
    assert.equal(wordsOf(find("[data-slot=header-title]")), TITLE)
  })
})

