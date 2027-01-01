/**
 * The host stream: thirty bots on one origin open one change stream for the host, with the
 * default-profile bot's key.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"

import { hubBot } from "@/lib/hub-bots"
import { useBotsActivity } from "@/lib/bot-activity"
import type { Profile } from "@/lib/db"
import { mount } from "./component-kit"

const ORIGIN = "https://thirty.invalid"
const DEFAULT_KEY = "default-key"

const profile = (id: string, slug: string, createdAt: number): Profile => ({
  id,
  name: slug === "default" ? "Hermes" : slug,
  baseUrl: slug === "default" ? `${ORIGIN}/v1` : `${ORIGIN}/p/${slug}/v1`,
  apiKey: slug === "default" ? DEFAULT_KEY : `key-${slug}`,
  model: "",
  botId: id,
  hermesProfile: slug,
  createdAt,
  updatedAt: createdAt,
})

const profiles: Profile[] = [
  profile("host-default", "default", 1),
  ...Array.from({ length: 29 }, (_, i) => profile(`bot-${i + 1}`, `p${i + 1}`, i + 2)),
]

const bots = profiles.map((one) => hubBot(one))

function Lineup() {
  const listed = useBotsActivity(bots, profiles)
  return <p data-slot="bots">{listed.length}</p>
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })

async function waitFor(ok: () => boolean, ms: number, words: string) {
  for (let waited = 0; waited <= ms && !ok(); waited += 50)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
  assert.ok(ok(), words)
}

test("one host stream opens for thirty bots on one origin", async () => {
  const realFetch = globalThis.fetch
  const asked: { url: URL; method: string; authorization: string | null }[] = []
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  const encoder = new TextEncoder()
  try {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      const method = init?.method ?? "GET"
      const authorization = new Headers(init?.headers).get("Authorization")
      asked.push({ url, method, authorization })
      if (url.pathname === "/health") return json({ status: "ok" })
      if (url.pathname === "/api/plugins/gots/info")
        return json({ version: "0.1.0", features: ["host_events"] })
      if (/^\/api\/plugins\/gots\/p\/[^/]+\/info$/.test(url.pathname))
        return json({ version: "0.1.0", features: [] })
      if (url.pathname.endsWith("/runs/live")) return json({ sessions: {} })
      if (url.pathname === "/api/plugins/gots/host/events") {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            streams.push(controller)
            controller.enqueue(
              encoder.encode(
                `event: hello\ndata: ${JSON.stringify({
                  version: "0.1.0",
                  profiles: profiles.map((one) => one.hermesProfile),
                  cursors: Object.fromEntries(profiles.map((one) => [one.hermesProfile, 1])),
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
      return json({ error: { message: "none" } }, 404)
    }) as typeof fetch
    await mount(<Lineup />, async () => {
      const opened = () =>
        asked.filter((one) => one.url.pathname === "/api/plugins/gots/host/events")
      await waitFor(() => opened().length > 0, 3000, "the host stream opens")
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 150))
      })
      const hostStreams = opened()
      assert.equal(hostStreams.length, 1, "one host stream opens for the origin")
      assert.equal(hostStreams[0].method, "GET", "the stream is opened with GET")
      assert.equal(
        hostStreams[0].authorization,
        `Bearer ${DEFAULT_KEY}`,
        "the stream uses the default-profile bot's key",
      )
      assert.equal(
        asked.filter(
          (one) =>
            one.url.pathname.endsWith("/events") &&
            one.url.pathname !== "/api/plugins/gots/host/events",
        ).length,
        0,
        "no per-bot change stream opens",
      )
    })
  } finally {
    for (const controller of streams) {
      try {
        controller.close()
      } catch {
        // Already closed by the aborted reader.
      }
    }
    globalThis.fetch = realFetch
  }
})
