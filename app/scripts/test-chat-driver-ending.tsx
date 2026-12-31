/**
 * A turn's end draws its reply: a Main's delivered turn says its reply only on `run.completed`, the
 * host's transcript can be a beat behind the run's end, and a turn this page never followed ends with
 * nothing but the shared poll saying so.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { ChatDriver } from "@/chat-next/driver"
import { db } from "@/lib/db"
import { NO_RUNS, type LiveRuns } from "@/lib/live-runs"
import { holdMain } from "./hold-main"

const HOST = "https://h.invalid"

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

/** A stream that sends `events` and then ends, as a finished run's does. */
const events = (...sent: object[]) =>
  new Response(
    new ReadableStream({
      start(controller) {
        for (const one of sent)
          controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(one)}\n\n`))
        controller.close()
      },
    }),
    { headers: { "Content-Type": "text/event-stream" } },
  )

const wait = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms))

const asked = { id: 1, role: "user", content: "Go" }
const answered = { id: 2, role: "assistant", content: "The answer.", finish_reason: "stop" }

/** The words the thread's last turn draws. */
const said = (driver: ChatDriver) =>
  (driver.get().turns.at(-1)?.parts ?? [])
    .flatMap((part) => (part.kind === "text" ? [part.text] : []))
    .join("")

async function until(check: () => boolean, tries = 150) {
  for (let i = 0; i < tries && !check(); i++) await wait()
}

test("a delivered turn's reply, said only on run.completed, is drawn at its end", async () => {
  await db.conversations.clear()
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    if (method === "POST" && url.endsWith("/v1/runs")) return json({ run_id: "r1" })
    if (url.endsWith("/v1/runs/r1/events"))
      return events({ event: "run.completed", run_id: "r1", output: "The answer." })
    // The host has not written the reply's row yet.
    if (url.includes("/messages?")) return json({ data: [asked] })
    return json({}, 404)
  }) as typeof fetch
  await holdMain()
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" })
  await driver.send("Go")
  await until(() => !driver.get().busy)
  assert.equal(driver.get().busy, false)
  assert.equal(said(driver), "The answer.")
  assert.equal(driver.get().turns.length, 1, "the reply is not drawn as a second turn")
  driver.close()
})

test("a reply the relay carried only part of is drawn whole from run.completed", async () => {
  await db.conversations.clear()
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    if (method === "POST" && url.endsWith("/v1/runs")) return json({ run_id: "r1" })
    if (url.endsWith("/v1/runs/r1/events"))
      return events(
        { event: "message.delta", delta: "The ans" },
        { event: "run.completed", run_id: "r1", output: "The answer." },
      )
    if (url.includes("/messages?")) return json({ data: [asked] })
    return json({}, 404)
  }) as typeof fetch
  await holdMain()
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" })
  await driver.send("Go")
  await until(() => !driver.get().busy)
  assert.equal(said(driver), "The answer.")
  driver.close()
})

test("a streamed reply stays drawn when the transcript read at the end is a beat behind", async () => {
  await db.conversations.clear()
  let reads = 0
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    if (method === "POST" && url.endsWith("/v1/runs")) return json({ run_id: "r1" })
    if (url.endsWith("/v1/runs/r1/events"))
      return events(
        { event: "message.delta", delta: "The answer." },
        { event: "run.completed", run_id: "r1" },
      )
    if (url.includes("/messages?")) {
      reads++
      // The first read at the end lands before the host wrote the reply; the next one has it.
      return json({ data: reads === 1 ? [asked] : [asked, answered] })
    }
    return json({}, 404)
  }) as typeof fetch
  await holdMain()
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" })
  await driver.send("Go")
  await until(() => !driver.get().busy)
  assert.equal(said(driver), "The answer.", "the reply never leaves the screen")
  await until(() => reads >= 2)
  assert.ok(reads >= 2, "the transcript is read again until it holds the reply")
  await wait(50)
  assert.equal(said(driver), "The answer.")
  assert.equal(driver.get().turns.at(-1)?.done, true)
  assert.equal(driver.get().thread.live, undefined, "the transcript's copy took over")
  driver.close()
})

test("a turn this page never followed is read when the host says it stopped working", async () => {
  await db.conversations.clear()
  await db.conversations.put({
    id: "c1",
    profileId: "p1",
    title: "Main",
    hermesSessionId: "s1",
    main: true,
    createdAt: 1,
    updatedAt: 1,
  } as never)
  let rows: object[] = [asked]
  let reads = 0
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes("/sessions/s1/messages?")) {
      reads++
      return json({ data: rows })
    }
    return json({}, 404)
  }) as typeof fetch
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" }, "c1")
  await driver.open()
  const before = reads
  const working: LiveRuns = { ...NO_RUNS, running: new Set(["s1"]) }
  driver.see(working)
  assert.equal(driver.get().working, true)
  // The turn ran where this page could not follow it, and wrote its reply.
  rows = [asked, answered]
  driver.see({ ...NO_RUNS, ended: { s1: Date.now() } })
  await until(() => said(driver) === "The answer.")
  assert.ok(reads > before, "the rows were read again")
  assert.equal(said(driver), "The answer.")
  assert.equal(driver.get().working, false)
  driver.close()
})

/** Main, held on this device: the chat a page opens by its id. */
async function seedMain() {
  await db.conversations.clear()
  await db.conversations.put({
    id: "c1",
    profileId: "p1",
    title: "Main",
    hermesSessionId: "s1",
    main: true,
    createdAt: 1,
    updatedAt: 1,
  } as never)
}

test("a run end on the first poll after opening reads the rows the open read missed", async () => {
  await seedMain()
  let rows: object[] = [asked]
  let reads = 0
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes("/sessions/s1/messages?")) {
      reads++
      return json({ data: rows })
    }
    return json({}, 404)
  }) as typeof fetch
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" }, "c1")
  await driver.open()
  assert.equal(reads, 1)
  // The host wrote the reply a beat after the open's read, and its run ended then.
  rows = [asked, answered]
  driver.see({ ...NO_RUNS, ended: { s1: Date.now() + 1 } })
  await until(() => said(driver) === "The answer.")
  assert.equal(said(driver), "The answer.")
  driver.close()
})

test("a run end the open's read already held reads nothing more on the first poll", async () => {
  await seedMain()
  let reads = 0
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes("/sessions/s1/messages?")) {
      reads++
      return json({ data: [asked, answered] })
    }
    return json({}, 404)
  }) as typeof fetch
  const before = Date.now() - 60_000
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" }, "c1")
  await driver.open()
  driver.see({ ...NO_RUNS, ended: { s1: before } })
  await wait(100)
  assert.equal(reads, 1)
  driver.close()
})

test("a read that moved past the ended turn takes its streamed copy away", async () => {
  await db.conversations.clear()
  let reads = 0
  const other = { id: 3, role: "user", content: "Other message" }
  const otherReply = { id: 4, role: "assistant", content: "Another answer.", finish_reason: "stop" }
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    if (method === "POST" && url.endsWith("/v1/runs")) return json({ run_id: "r1" })
    if (url.endsWith("/v1/runs/r1/events"))
      return events(
        { event: "message.delta", delta: "The answer." },
        { event: "run.completed", run_id: "r1" },
      )
    if (url.includes("/messages?")) {
      reads++
      return json({ data: reads === 1 ? [asked] : [asked, answered, other, otherReply] })
    }
    return json({}, 404)
  }) as typeof fetch
  await holdMain()
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" })
  await driver.send("Go")
  await until(() => reads >= 2)
  await wait(50)
  const turns = driver.get().turns
  assert.deepEqual(
    turns.map((turn) => turn.user),
    ["Go", "Other message"],
  )
  assert.equal(said(driver), "Another answer.", "the newer turn keeps its own reply")
  const copies = turns.filter((turn) =>
    turn.parts.some((part) => part.kind === "text" && part.text === "The answer."),
  ).length
  assert.equal(copies, 1, "the ended reply is drawn once")
  assert.equal(driver.get().thread.live, undefined)
  driver.close()
})

test("an unfollowed run that failed reads the host's reason beside its rows", async () => {
  await seedMain()
  let failureReads = 0
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes("/sessions/s1/messages?"))
      return json({
        data: [asked, { id: 2, role: "assistant", content: "", display_kind: "failed_turn" }],
      })
    if (url.includes("/sessions/s1/failure")) {
      failureReads++
      return json({ text: "Usage limit reached.", failure_class: "usage_limit" })
    }
    return json({}, 404)
  }) as typeof fetch
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" }, "c1")
  await driver.open()
  const before = failureReads
  driver.see({ ...NO_RUNS, running: new Set(["s1"]) })
  driver.see({ ...NO_RUNS, ended: { s1: Date.now() + 1 } })
  await until(() => failureReads > before)
  assert.ok(failureReads > before, "the failure was read after the catch-up")
  driver.close()
})
