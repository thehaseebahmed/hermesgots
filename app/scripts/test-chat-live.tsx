/**
 * Chat lists follow the host stream: a chats frame starts a sync of the chat list of the bot its
 * profile names.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { startChatSync } from "@/lib/chat-sync"
import type { Profile } from "@/lib/db"
import { db } from "@/lib/db"

const profile = (origin: string, id: string, slug: string, createdAt: number): Profile => ({
  id,
  name: slug === "default" ? "Hermes" : slug,
  baseUrl: slug === "default" ? `${origin}/v1` : `${origin}/p/${slug}/v1`,
  apiKey: slug === "default" ? "default-key" : `key-${slug}`,
  model: "",
  botId: id,
  hermesProfile: slug,
  createdAt,
  updatedAt: createdAt,
})

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })

async function waitFor(ok: () => boolean, ms: number, words: string) {
  for (let waited = 0; waited <= ms && !ok(); waited += 50)
    await new Promise((resolve) => setTimeout(resolve, 50))
  assert.ok(ok(), words)
}

test("a chats event starts a chat sync", async () => {
  const origin = "https://chat-live.invalid"
  const profiles = [
    profile(origin, "host-default", "default", 1),
    profile(origin, "bot-2", "p2", 2),
  ]
  const realFetch = globalThis.fetch
  const asked: { path: string; authorization: string | null }[] = []
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  const encoder = new TextEncoder()
  try {
    await db.profiles.bulkPut(profiles)
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      const authorization = new Headers(init?.headers).get("Authorization")
      asked.push({ path: url.pathname, authorization })
      if (url.pathname === "/health") return json({ status: "ok" })
      if (
        url.pathname === "/api/plugins/gots/info" ||
        /^\/api\/plugins\/gots\/p\/[^/]+\/info$/.test(url.pathname)
      )
        return json({ version: "0.1.0", features: ["host_events"] })
      if (url.pathname === "/api/plugins/gots/host/events") {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            streams.push(controller)
            controller.enqueue(
              encoder.encode(
                `event: hello\ndata: ${JSON.stringify({
                  version: "0.1.0",
                  profiles: ["default", "p2"],
                  cursors: { default: 1, p2: 1 },
                  since: "first-token",
                })}\n\n`,
              ),
            )
          },
        })
        return new Response(body, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        })
      }
      if (url.pathname.endsWith("/chats")) return json({ chats: {} })
      if (url.pathname.endsWith("/reads")) return json({ reads: {} })
      return json({}, 404)
    }) as typeof fetch
    startChatSync()
    await waitFor(
      () => asked.some((one) => one.path === "/api/plugins/gots/host/events"),
      3000,
      "the chat sync watches the host stream",
    )
    await waitFor(
      () => asked.filter((one) => one.path === "/api/plugins/gots/p/p2/chats").length === 1,
      2000,
      "the chat list reads once as it starts",
    )
    await new Promise((resolve) => setTimeout(resolve, 100))
    asked.length = 0
    await new Promise((resolve) => setTimeout(resolve, 0))
    streams[0]?.enqueue(
      encoder.encode(`event: chats\ndata: ${JSON.stringify({ profile: "p2", cursor: 2 })}\n\n`),
    )
    await waitFor(
      () => asked.some((one) => one.path === "/api/plugins/gots/p/p2/chats"),
      2000,
      "a chats frame starts a sync for the bot it names",
    )
    const chats = asked.filter((one) => one.path.endsWith("/chats"))
    assert.equal(chats.length, 1, "only the named bot's chat list is synced")
    assert.equal(chats[0].path, "/api/plugins/gots/p/p2/chats")
    assert.equal(chats[0].authorization, "Bearer key-p2", "the sync uses that bot's key")
  } finally {
    for (const controller of streams) {
      try {
        controller.close()
      } catch {
        // Already closed by the aborted reader.
      }
    }
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})
