/**
 * A send whose POST /v1/runs times out is asked again with the same Idempotency-Key: a replay
 * returns the run the host already started, so the turn is followed and drawn sent.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { ChatDriver } from "@/chat-next/driver"
import { db } from "@/lib/db"
import { forgetReach } from "@/lib/reach"
import { holdMain } from "./hold-main"

const HOST = "https://send-timeout.invalid/v1"

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

test.beforeEach(async () => {
  forgetReach()
  await db.conversations.clear()
  await db.profiles.clear()
})

test("a timed-out send replays the same key and is drawn sent once the host names the run", async () => {
  const posts: { key: string | null; body: string }[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    if (method === "POST" && url.endsWith("/v1/runs")) {
      posts.push({
        key: new Headers(init?.headers).get("Idempotency-Key"),
        body: typeof init?.body === "string" ? init.body : "",
      })
      if (posts.length === 1) throw new DOMException("The operation timed out.", "TimeoutError")
      return json({ run_id: "r1" })
    }
    if (url.endsWith("/v1/runs/r1/events"))
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode(
                `data: ${JSON.stringify({ event: "message.delta", delta: "Done." })}\n\n`,
              ),
            )
            controller.close()
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      )
    if (url.includes("/messages?")) return json({ data: [] })
    if (url.endsWith("/runs/live")) return json({ run_ids: {} })
    return json({}, 404)
  }) as typeof fetch
  await holdMain()
  const driver = new ChatDriver("p1", { server: HOST, key: "k" })
  try {
    const ok = await driver.send("Go")
    assert.equal(ok, true, "the host took the send on the replay")
    assert.equal(posts.length, 2, "the POST was asked once more")
    assert.ok(posts[0].key, "the send carried an Idempotency-Key")
    assert.equal(posts[1].key, posts[0].key, "the replay carries the same Idempotency-Key")
    assert.equal(posts[1].body, posts[0].body, "and the same body")
    assert.equal(driver.get().thread.unsent, undefined, "no Not sent row is drawn")
  } finally {
    driver.close()
  }
})
