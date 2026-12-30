/** A thread row's last line: the newest words in a page the host answers oldest first, and Hermes's
 * title landing on the chat's synced title field so every device reads it from the chat list. */
import assert from "node:assert/strict"
import test from "node:test"

import { NEW_CHAT_TITLE } from "@/lib/chats"
import { db, type Profile } from "@/lib/db"
import { NO_RUNS } from "@/lib/live-runs"
import { fillLines, lastLineOf } from "@/lib/thread-lines"
import { titleOf } from "@/lib/threads"

const bot: Profile = {
  id: "p1",
  name: "Hermes",
  baseUrl: "https://p1.invalid/v1",
  apiKey: "k",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
}

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  })

async function untilSent(sent: unknown[], wanted: number) {
  for (let i = 0; i < 100 && sent.length < wanted; i++)
    await new Promise((done) => setTimeout(done, 5))
}

test("the last line is the newest words, past tool rows, from a page that runs oldest first", () => {
  assert.equal(
    lastLineOf([
      { id: 1, role: "user", content: "older message" },
      { id: 2, role: "assistant", content: "newest **message**" },
      { id: 3, role: "tool", content: "{}" },
    ]),
    "newest message",
  )
  assert.equal(lastLineOf([{ id: 1, role: "tool", content: "{}" }]), undefined)
})

test("Hermes's title is written as the chat's synced title", async () => {
  await db.profiles.put(bot)
  await db.conversations.put({
    id: "car",
    profileId: "p1",
    hermesSessionId: "s1",
    title: NEW_CHAT_TITLE,
    createdAt: 1,
    updatedAt: 5,
    changedAt: 5,
  })
  const realFetch = globalThis.fetch
  const sent: unknown[] = []
  let hostTitle = "Plumber search"
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith("/api/sessions/s1")) return json({ session: { title: hostTitle } })
    if (url.includes("/api/sessions/s1/messages"))
      return json({ data: [{ id: 1, role: "assistant", content: "Hello there" }] })
    if (url.includes("/api/plugins/gots/chats") && init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as {
        chats?: Record<string, { value?: { title?: unknown } }>
      }
      sent.push(body.chats?.car?.value?.title)
      return json({ chats: {} })
    }
    if (url.includes("/api/plugins/gots/info")) return json({ features: [] })
    return json({})
  }) as typeof fetch
  try {
    const chat = await db.conversations.get("car")
    await fillLines(bot, [chat!], NO_RUNS)
    const row = await db.conversations.get("car")
    assert.equal(row?.title, "Plumber search", "the synced title field holds Hermes's title")
    assert.ok((row?.changedAt ?? 0) > 5, "the change clock moves so the chat list carries it")
    assert.equal(titleOf(row!), "Plumber search")
    await untilSent(sent, 1)
    assert.deepEqual(sent, ["Plumber search"], "the chat list merge is sent the title")

    // The same title on a later pass writes nothing; a refined one replaces it.
    await db.conversations.update("car", { updatedAt: 6 })
    await fillLines(bot, [(await db.conversations.get("car"))!], NO_RUNS)
    assert.equal((await db.conversations.get("car"))?.changedAt, row?.changedAt, "no churn")
    hostTitle = "Plumbing quotes"
    await db.conversations.update("car", { updatedAt: 7 })
    await fillLines(bot, [(await db.conversations.get("car"))!], NO_RUNS)
    const refined = await db.conversations.get("car")
    assert.equal(refined?.title, "Plumbing quotes", "Hermes's later title replaces its placeholder")
    assert.ok((refined?.changedAt ?? 0) > (row?.changedAt ?? 0), "and is sent on")
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a title kept in the old local field lands on the chat's synced title without a host read", async () => {
  await db.profiles.put(bot)
  await db.conversations.put({
    id: "car",
    profileId: "p1",
    hermesSessionId: "s1",
    title: NEW_CHAT_TITLE,
    hermesTitle: "Plumber search",
    createdAt: 1,
    updatedAt: 5,
    changedAt: 5,
    lineAt: 5,
  })
  const realFetch = globalThis.fetch
  const seen: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    seen.push(url)
    if (url.includes("/api/plugins/gots/chats") && init?.method === "POST") return json({ chats: {} })
    if (url.includes("/api/plugins/gots/info")) return json({ features: [] })
    return json({})
  }) as typeof fetch
  try {
    const chat = await db.conversations.get("car")
    await fillLines(bot, [chat!], NO_RUNS)
    const row = await db.conversations.get("car")
    assert.equal(row?.title, "Plumber search")
    assert.equal(titleOf(row!), "Plumber search")
    assert.ok(
      !seen.some((url) => url.includes("/api/sessions/s1")),
      "no host read for a title it holds",
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a title held in the old local field lands even while its host is away", async () => {
  await db.profiles.put(bot)
  await db.conversations.put({
    id: "car",
    profileId: "p1",
    hermesSessionId: "s1",
    title: NEW_CHAT_TITLE,
    hermesTitle: "Plumber search",
    createdAt: 1,
    updatedAt: 5,
    changedAt: 5,
  })
  const realFetch = globalThis.fetch
  globalThis.fetch = ((input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes("/api/plugins/gots/chats")) return Promise.resolve(json({ chats: {} }))
    if (url.includes("/api/plugins/gots/info")) return Promise.resolve(json({ features: [] }))
    return Promise.reject(new Error("host away"))
  }) as typeof fetch
  try {
    const chat = await db.conversations.get("car")
    await fillLines(bot, [chat!], NO_RUNS)
    const row = await db.conversations.get("car")
    assert.equal(row?.title, "Plumber search")
    assert.equal(titleOf(row!), "Plumber search")
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a chat the reader renamed is never given Hermes's title", async () => {
  await db.profiles.put(bot)
  await db.conversations.put({
    id: "car",
    profileId: "p1",
    hermesSessionId: "s1",
    title: "My name",
    titleEdited: true,
    hermesTitle: "Plumber search",
    createdAt: 1,
    updatedAt: 5,
    changedAt: 5,
  })
  const realFetch = globalThis.fetch
  const seen: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    seen.push(url)
    if (url.includes("/api/sessions/s1/messages"))
      return json({ data: [{ id: 1, role: "assistant", content: "Hello there" }] })
    if (url.endsWith("/api/sessions/s1")) return json({ session: { title: "Plumber search" } })
    if (url.includes("/api/plugins/gots/info")) return json({ features: [] })
    return json({})
  }) as typeof fetch
  try {
    const chat = await db.conversations.get("car")
    await fillLines(bot, [chat!], NO_RUNS)
    const row = await db.conversations.get("car")
    assert.equal(row?.title, "My name")
    assert.ok(!seen.some((url) => url.endsWith("/api/sessions/s1")), "no title is read")
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})
