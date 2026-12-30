/** A chat's read marker travels to its host (`POST reads`, ADR 0254) and its host's statuses come
 * back into this device's chats without moving the chat-list merge clock. */
import assert from "node:assert/strict"
import test from "node:test"

import { db, type Conversation, type Profile } from "@/lib/db"
import { syncChats } from "@/lib/chat-sync"
import { readTrayPresses } from "@/lib/notice-news"
import { flushReads, keepsReads, parseReads, recordRead, sendReads } from "@/lib/read-sync"

const profile = (id: string): Profile => ({
  id,
  name: "Hermes",
  baseUrl: `https://${id}.invalid/v1`,
  apiKey: "key-" + id,
  model: "",
  botId: id,
  createdAt: 1,
  updatedAt: 1,
})

const chat = (id: string, profileId: string, extra: Partial<Conversation> = {}): Conversation => ({
  id,
  profileId,
  hermesSessionId: `s-${id}`,
  title: id,
  createdAt: 1,
  updatedAt: 2,
  changedAt: 2,
  ...extra,
})

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  })

async function flushWhen(check: () => boolean, words: string) {
  for (let i = 0; i < 100 && !check(); i++) {
    await new Promise((done) => setTimeout(done, 10))
    await flushReads()
  }
  assert.ok(check(), words)
}

test("parseReads keeps only valid moments", () => {
  assert.deepEqual(parseReads({ a: 5, b: "later", c: 0, d: -1, e: 2.7, f: null }), { a: 5, e: 2 })
  assert.deepEqual(parseReads({ tiny: 0.5 }), {}, "a fraction below one is no moment")
  assert.deepEqual(parseReads(null), {})
  assert.deepEqual(parseReads([]), {})
})

test("a read reaches its host and the host's answer clears a chat read elsewhere", async () => {
  const bot = profile("reads-one")
  await db.profiles.put(bot)
  await db.conversations.bulkPut([
    chat("car", bot.id),
    chat("garden", bot.id, { readAt: 1000 }),
  ])
  const realFetch = globalThis.fetch
  const posts: Record<string, number>[] = []
  const asks: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.includes("/api/plugins/gots/info")) {
      asks.push("info")
      return json({ features: ["read_sync"] })
    }
    if (url.includes("/api/plugins/gots/reads")) {
      asks.push("reads")
      const body = JSON.parse(String(init?.body)) as { reads: Record<string, number> }
      posts.push(body.reads)
      return json({ object: "gots.reads", reads: { car: 5000, garden: 4000 } })
    }
    return json({})
  }) as typeof fetch
  try {
    await keepsReads(bot)
    await recordRead("car", 5000)
    const here = await db.conversations.get("car")
    assert.equal(here?.readAt, 5000, "the dot clears here at once")
    assert.equal(here?.changedAt, 2, "a read never moves the chat-list merge clock")
    await flushWhen(() => posts.length === 1, "the read reaches the chat's host")
    assert.deepEqual(posts, [{ car: 5000 }])
    assert.equal(asks.filter((one) => one === "reads").length, 1)
    const elsewhere = await db.conversations.get("garden")
    assert.equal(elsewhere?.readAt, 4000, "the host's status is adopted")
    const after = await db.conversations.get("car")
    assert.equal(after?.readAt, 5000, "a read never moves backwards")
  } finally {
    globalThis.fetch = realFetch
    await flushReads()
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a host without read_sync is sent nothing", async () => {
  const bot = profile("reads-old")
  await db.profiles.put(bot)
  await db.conversations.put(chat("car", bot.id))
  const realFetch = globalThis.fetch
  const asks: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes("/api/plugins/gots/info")) {
      asks.push("info")
      return json({ features: [] })
    }
    if (url.includes("/api/plugins/gots/reads")) {
      asks.push("reads")
      return json({ reads: {} })
    }
    return json({})
  }) as typeof fetch
  try {
    await keepsReads(bot)
    await recordRead("car", 3000)
    await new Promise((done) => setTimeout(done, 30))
    await flushReads()
    assert.equal((await db.conversations.get("car"))?.readAt, 3000, "the local read stands")
    assert.deepEqual(asks, ["info"], "no reads route is asked")
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a batch merges forward and one POST carries it", async () => {
  const bot = profile("reads-batch")
  await db.profiles.put(bot)
  await db.conversations.bulkPut([chat("car", bot.id), chat("garden", bot.id)])
  const realFetch = globalThis.fetch
  const bodies: Record<string, number>[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes("/api/plugins/gots/reads")) {
      bodies.push((JSON.parse(String(init?.body)) as { reads: Record<string, number> }).reads)
      return json({ reads: {} })
    }
    return json({})
  }) as typeof fetch
  try {
    sendReads(bot, { car: 5000, garden: 1000 })
    sendReads(bot, { car: 4000, garden: 2000 })
    await flushReads()
    assert.deepEqual(bodies, [{ car: 5000, garden: 2000 }], "the later moment wins in one batch")
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a tray press crosses to the chat's host with the moment its notice covered", async () => {
  const bot = profile("reads-tray")
  await db.profiles.put(bot)
  await db.conversations.put(chat("car", bot.id, { readAt: 1000 }))
  const realFetch = globalThis.fetch
  const posts: Record<string, number>[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.includes("/api/plugins/gots/info")) return json({ features: ["read_sync"] })
    if (url.includes("/api/plugins/gots/reads")) {
      posts.push((JSON.parse(String(init?.body)) as { reads: Record<string, number> }).reads)
      return json({ reads: {} })
    }
    return json({})
  }) as typeof fetch
  try {
    await keepsReads(bot)
    await readTrayPresses([{ chat: "car", at: 1500, through: 2500 }])
    await flushWhen(() => posts.length === 1, "the tray read reaches the host")
    assert.equal((await db.conversations.get("car"))?.readAt, 2500)
    assert.deepEqual(posts, [{ car: 2500 }])
  } finally {
    globalThis.fetch = realFetch
    await flushReads()
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a page closing flushes the queued read with keepalive", async () => {
  const bot = profile("reads-close")
  await db.profiles.put(bot)
  const realFetch = globalThis.fetch
  const posts: Record<string, number>[] = []
  const kept: boolean[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes("/api/plugins/gots/reads")) {
      posts.push((JSON.parse(String(init?.body)) as { reads: Record<string, number> }).reads)
      kept.push(Boolean(init?.keepalive))
      return json({ reads: {} })
    }
    return json({})
  }) as typeof fetch
  try {
    sendReads(bot, { car: 5000 })
    window.dispatchEvent(new Event("pagehide"))
    for (let i = 0; i < 50 && !posts.length; i++) await new Promise((done) => setTimeout(done, 10))
    assert.deepEqual(posts, [{ car: 5000 }], "a close within the batch window sends the read")
    assert.deepEqual(kept, [true], "the read travels keepalive")
  } finally {
    globalThis.fetch = realFetch
    await flushReads()
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("chat sync seeds local reads, keeps readAt through the merge, then adopts the host's statuses", async () => {
  const bot = profile("reads-sync")
  await db.profiles.put(bot)
  await db.conversations.bulkPut([
    chat("car", bot.id, { readAt: 3000 }),
    chat("garden", bot.id, { readAt: 2000 }),
    chat("fraction", bot.id, { readAt: 0.5 }),
  ])
  const realFetch = globalThis.fetch
  const readPosts: Record<string, number>[] = []
  let chats = 0
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.includes("/api/plugins/gots/info")) return json({ features: ["read_sync"] })
    if (url.includes("/api/plugins/gots/chats")) {
      chats += 1
      return json({
        object: "gots.chats",
        chats: {
          car: {
            at: 10,
            value: {
              title: "Car new",
              hermesSessionId: "s-car",
              createdAt: 1,
              updatedAt: 10,
              changedAt: 10,
            },
          },
          fresh: {
            at: 5,
            value: {
              title: "Fresh",
              hermesSessionId: "s-fresh",
              createdAt: 1,
              updatedAt: 5,
              changedAt: 5,
            },
          },
        },
      })
    }
    if (url.includes("/api/plugins/gots/reads")) {
      readPosts.push((JSON.parse(String(init?.body)) as { reads: Record<string, number> }).reads)
      return json({ reads: { car: 2500, garden: 9000, fresh: 7000 } })
    }
    return json({})
  }) as typeof fetch
  try {
    await syncChats([bot.id])
    assert.equal(chats, 1)
    assert.deepEqual(readPosts, [{ car: 3000, garden: 2000 }], "local chat moments are seeded")
    const car = await db.conversations.get("car")
    const garden = await db.conversations.get("garden")
    const fresh = await db.conversations.get("fresh")
    assert.equal(car?.title, "Car new", "the chat list merged")
    assert.equal(car?.readAt, 3000, "the merge keeps readAt and a lower status never takes it back")
    assert.equal(garden?.readAt, 9000, "the host's later status is adopted")
    assert.equal(fresh?.readAt, 7000, "a chat that arrived with the list takes its status")
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("chat sync asks a host without read_sync for no read statuses", async () => {
  const bot = profile("reads-sync-old")
  await db.profiles.put(bot)
  await db.conversations.put(chat("car", bot.id, { readAt: 3000 }))
  const realFetch = globalThis.fetch
  const asked: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes("/api/plugins/gots/info")) return json({ features: [] })
    if (url.includes("/api/plugins/gots/chats")) {
      asked.push("chats")
      return json({ chats: {} })
    }
    if (url.includes("/api/plugins/gots/reads")) {
      asked.push("reads")
      return json({ reads: {} })
    }
    return json({})
  }) as typeof fetch
  try {
    await syncChats([bot.id])
    assert.deepEqual(asked, ["chats"], "no reads route is asked")
    assert.equal((await db.conversations.get("car"))?.readAt, 3000, "the local marker stands")
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})
