/**
 * Today's own actions, over a host this test plays: Done resolves or archives and its undo takes
 * that back, and Ask again sends the bot a message without opening the thread.
 */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"

import type { Thread } from "@/components/threads-data"
import { db, type Conversation, type Profile } from "@/lib/db"
import { todayActions } from "@/lib/today-actions"
import { until } from "./component-kit"

const realFetch = globalThis.fetch
afterEach(async () => {
  globalThis.fetch = realFetch
  await db.conversations.clear()
  await db.profiles.clear()
})

const bot: Profile = {
  id: "p1",
  name: "Hermes",
  baseUrl: "https://today.invalid/v1",
  apiKey: "k",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
}
const chat: Conversation = {
  id: "c1",
  profileId: "p1",
  hermesSessionId: "s1",
  title: "Free up disk space",
  createdAt: 1,
  updatedAt: 2,
  changedAt: 2,
}
const row = (kind: Thread["kind"]): Thread => ({
  id: "c1",
  kind,
  title: chat.title,
  line: "",
  when: "",
  day: 0,
})

/** The host: `run` is what `POST /v1/runs` answers with. */
async function host(run = 202) {
  const posted: { url: string; body: string }[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (init?.method === "POST") posted.push({ url, body: String(init.body) })
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      })
    if (url.endsWith("/info")) return json({ features: [] })
    if (url.endsWith("/runs/live")) return json({ sessions: {}, run_ids: {} })
    if (url.includes("/messages")) return json({ data: [] })
    if (url.endsWith("/v1/runs")) return json({ run_id: "r1", status: "started" }, run)
    if (url.endsWith("/events"))
      return new Response(new ReadableStream({ start() {} }), {
        headers: { "Content-Type": "text/event-stream" },
      })
    return json({}, 404)
  }) as typeof fetch
  await db.profiles.put(bot)
  await db.conversations.put(chat)
  return posted
}
const actions = todayActions((id) => (id === "c1" ? bot : undefined))
const stored = async () => (await db.conversations.get("c1"))!

for (const [kind, mark] of [
  ["session", "resolvedAt"],
  ["chat", "archived"],
] as const)
  test(`Done on a ${kind} sets ${mark}, and its undo takes it back`, async () => {
    await host()
    const undo = actions.onDone(row(kind))
    let held: unknown
    await until(() => {
      void stored().then((c) => (held = c[mark]))
      return Boolean(held)
    }, "the mark lands")
    undo()
    await until(() => {
      void stored().then((c) => (held = c[mark]))
      return !held
    }, "the undo lands")
  })

test("Ask again sends the thread's bot a message and marks the thread read", async () => {
  const posted = await host()
  actions.onAskAgain(row("chat"))
  let readAt: unknown
  await until(() => {
    void stored().then((c) => (readAt = c.readAt))
    return Boolean(readAt)
  }, "the thread is read")
  const runs = posted.filter((one) => one.url.endsWith("/v1/runs"))
  assert.equal(runs.length, 1)
  assert.match(runs[0].body, /"session_id":"s1"/)
  assert.match(runs[0].body, /timed out/)
})

test("a host that won't take it leaves the row as it was", async () => {
  const posted = await host(503)
  actions.onAskAgain(row("chat"))
  await until(() => posted.some((one) => one.url.endsWith("/v1/runs")), "the host is asked")
  await new Promise((r) => setTimeout(r, 50))
  assert.equal((await stored()).readAt, undefined)
})
