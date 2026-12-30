/**
 * Opening a code session draws its last turn once, also when the shared runs/live answer still
 * names the run that wrote that turn.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { ChatDriver } from "@/chat-next/driver"
import { db, type Conversation, type Profile } from "@/lib/db"
import { parseLiveRuns } from "@/lib/live-runs"
import { fixture, recorded } from "./chat-next-fixtures"

const HOST = "https://h.invalid"
const SESSION = "gots-fixture-live-1"

interface FixtureRow {
  id: number
  role: string
  content: string | null
  timestamp: number
  finish_reason?: string | null
  display_kind?: string | null
  [key: string]: unknown
}

const profile: Profile = {
  id: "p1",
  name: "Hermes",
  baseUrl: `${HOST}/v1`,
  apiKey: "k",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
}

const chat: Conversation = {
  id: "c1",
  profileId: "p1",
  hermesSessionId: SESSION,
  projectId: "proj",
  title: "Code",
  createdAt: 1,
  updatedAt: 1,
  changedAt: 1,
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })

const wait = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms))

/** A complete SSE stream, as a finished run's is. */
const sse = (events: object[]) =>
  new Response(
    new ReadableStream({
      start(controller) {
        const encoder = new TextEncoder()
        events.forEach((event, index) =>
          controller.enqueue(
            encoder.encode(`id: ${index}\ndata: ${JSON.stringify(event)}\n\n`),
          ),
        )
        controller.close()
      },
    }),
    { headers: { "Content-Type": "text/event-stream" } },
  )

/** A complete SSE stream served verbatim from a recorded fixture. */
const sseText = (text: string) =>
  new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(text))
        controller.close()
      },
    }),
    { headers: { "Content-Type": "text/event-stream" } },
  )

interface Run {
  id: string
  createdAt?: number
  events?: object[]
  sse?: string
}

/** A host holding `rows` and answering the open's run as none, then serving `run` when asked. */
function host(rows: FixtureRow[], run: Run) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/health")) return json({ status: "ok" })
    if (url.pathname.includes("/plugins/gots/info")) return json({})
    if (url.pathname.endsWith("/runs/live")) return json({ run_ids: {} })
    if (url.pathname.endsWith("/agents")) return json({ agents: [] })
    if (url.pathname.endsWith("/queue")) return json({ items: [] })
    if (url.pathname.endsWith(`/sessions/${SESSION}/failure`)) return json({})
    if (url.pathname.endsWith(`/sessions/${SESSION}/context`)) return json({}, 404)
    if (url.pathname.endsWith(`/sessions/${SESSION}/messages`)) {
      const offset = Number(url.searchParams.get("offset") ?? 0)
      const limit = Number(url.searchParams.get("limit") ?? 50)
      const end = Math.max(0, rows.length - offset)
      return json({ data: rows.slice(Math.max(0, end - limit), end) })
    }
    if (url.pathname.endsWith(`/v1/runs/${run.id}/events`))
      return run.sse !== undefined ? sseText(run.sse) : sse(run.events ?? [])
    if (url.pathname === `/v1/runs/${run.id}`)
      return json({
        status: "running",
        ...(run.createdAt !== undefined ? { created_at: run.createdAt } : {}),
      })
    return json({}, 404)
  }) as typeof fetch
}

async function seed() {
  await db.profiles.clear()
  await db.conversations.clear()
  await db.sessionRows.clear()
  await db.sessionStates.clear()
  await db.profiles.put(profile)
  await db.conversations.put(chat)
}

const copiesOf = (driver: ChatDriver, text: string, exact = true) =>
  driver
    .get()
    .turns.flatMap((turn) => turn.parts)
    .filter((part) =>
      part.kind === "text" && (exact ? part.text === text : part.text.trim() === text),
    ).length

test("a wake reply is drawn once when the poll still names the run that wrote it", async () => {
  const rows: FixtureRow[] = recorded("live.transcript.json").data
  const wake = rows.at(-1)!
  const text = wake.content!
  // The user notification row that opened the wake turn.
  const delivery = rows.at(-2)!
  const realFetch = globalThis.fetch
  await seed()
  host(rows, {
    id: "r2",
    createdAt: delivery.timestamp,
    events: [
      { event: "message.delta", run_id: "r2", delta: text },
      { event: "run.completed", run_id: "r2", output: text },
    ],
  })
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" }, "c1")
  try {
    await driver.open()
    driver.see(
      parseLiveRuns({ sessions: { [SESSION]: "running" }, run_ids: { [SESSION]: "r2" } }),
    )
    await wait(200)
    assert.equal(copiesOf(driver, text), 1, "the wake reply is drawn once")
  } finally {
    driver.close()
    globalThis.fetch = realFetch
  }
})

test("the last turn is drawn once when the poll still names the run that wrote it", async () => {
  const parent: FixtureRow[] = recorded("live.transcript.json").data
  const rows = parent.slice(0, 4)
  const realFetch = globalThis.fetch
  await seed()
  host(rows, {
    id: "r1",
    createdAt: parent[0].timestamp - 0.5,
    sse: fixture("live.events.sse"),
  })
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" }, "c1")
  try {
    await driver.open()
    driver.see(
      parseLiveRuns({
        sessions: { [SESSION]: "running" },
        run_ids: { [SESSION]: "r1" },
        subagents: { [SESSION]: 1 },
      }),
    )
    await wait(200)
    assert.equal(copiesOf(driver, "Delegated.", false), 1, "the Delegated. turn is drawn once")
  } finally {
    driver.close()
    globalThis.fetch = realFetch
  }
})
