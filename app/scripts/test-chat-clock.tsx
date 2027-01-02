/**
 * A reply landing moves the chat's own clock at once: the Code list and the thread rows date a row
 * at `updatedAt`, so an ended turn writes the chat's clock rather than leaving the row at its send
 * until the next list sync (ADR 0371).
 */
import assert from "node:assert/strict"
import test from "node:test"

import { ChatDriver } from "@/chat-next/driver"
import { db } from "@/lib/db"
import { NO_RUNS, type LiveRuns } from "@/lib/live-runs"

const HOST = "https://h.invalid"
const OLD = Date.now() - 15 * 60_000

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

const asked = { id: 1, role: "user", content: "Go", timestamp: OLD / 1000 }
const answered = {
  id: 2,
  role: "assistant",
  content: "The answer.",
  finish_reason: "stop",
  timestamp: OLD / 1000 + 5,
}

/** The words the thread's last turn draws. */
const said = (driver: ChatDriver) =>
  (driver.get().turns.at(-1)?.parts ?? [])
    .flatMap((part) => (part.kind === "text" ? [part.text] : []))
    .join("")

async function until(check: () => boolean, tries = 150) {
  for (let i = 0; i < tries && !check(); i++) await wait()
}

async function seedCodeSession() {
  await db.conversations.clear()
  await db.conversations.put({
    id: "c1",
    profileId: "p1",
    title: "Fix the flapping",
    hermesSessionId: "s1",
    projectId: "p1",
    createdAt: OLD - 5 * 60_000,
    updatedAt: OLD,
    changedAt: OLD,
  } as never)
}

test("opening a chat on a finished turn leaves its clock alone", async () => {
  await seedCodeSession()
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes("/sessions/s1/messages?")) return json({ data: [asked, answered] })
    return json({}, 404)
  }) as typeof fetch
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" }, "c1")
  await driver.open()
  await wait(60)
  const chat = await db.conversations.get("c1")
  assert.equal(said(driver), "The answer.")
  assert.equal(chat?.updatedAt, OLD, "a read of an old chat is not news")
  driver.close()
})

test("an ended turn moves the chat's clock at once", async () => {
  await seedCodeSession()
  let rows: object[] = [asked]
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes("/sessions/s1/messages?")) return json({ data: rows })
    return json({}, 404)
  }) as typeof fetch
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" }, "c1")
  await driver.open()
  driver.see({ ...NO_RUNS, running: new Set(["s1"]) })
  rows = [asked, answered]
  driver.see({ ...NO_RUNS, ended: { s1: Date.now() } })
  await until(() => said(driver) === "The answer.")
  await wait(60)
  const chat = await db.conversations.get("c1")
  assert.ok((chat?.updatedAt ?? 0) > OLD, "the row's time followed the turn's end")
  assert.ok((chat?.changedAt ?? 0) > OLD, "and sync takes the new clock to the host")
  driver.close()
})

test("a followed run's end moves the chat's clock at once", async () => {
  await seedCodeSession()
  const live: LiveRuns = {
    ...NO_RUNS,
    running: new Set(["s1"]),
    runs: { s1: "r1" },
  }
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/runs/live")) return json({ sessions: { s1: "running" }, run_ids: { s1: "r1" } })
    if (url.includes("/sessions/s1/messages?")) return json({ data: [asked, answered] })
    if (url.endsWith("/v1/runs/r1/events"))
      return events(
        { event: "message.delta", seq: 0, delta: "The answer." },
        { event: "run.completed", seq: 1, run_id: "r1", output: "The answer." },
      )
    if (url.endsWith("/v1/runs/r1")) return json({ status: "running" })
    return json({}, 404)
  }) as typeof fetch
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" }, "c1")
  await driver.open()
  driver.see(live)
  await until(() => !driver.get().busy && said(driver) === "The answer.")
  await wait(80)
  const chat = await db.conversations.get("c1")
  assert.equal(said(driver), "The answer.")
  assert.ok((chat?.updatedAt ?? 0) > OLD, "the followed run's end dated the row")
  driver.close()
  await db.conversations.clear()
})
