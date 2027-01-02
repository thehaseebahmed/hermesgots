/**
 * Project-family and room reads follow the host stream: a projects frame wakes the project list for
 * the bot whose profile the frame names.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"

import type { Profile } from "@/lib/db"
import { db } from "@/lib/db"
import { hostConnection, useHostStream } from "@/lib/host-stream"
import type { HostConnection } from "@/lib/plugin-info"
import { useProjectList, useWorkingTodos } from "@/screens/host-reads"
import { mount } from "./component-kit"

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
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
  assert.ok(ok(), words)
}

function ProjectList({
  host,
  bot,
  profiles,
}: {
  host: HostConnection
  bot: Profile
  profiles: Profile[]
}) {
  useHostStream(profiles)
  const list = useProjectList(host, true, bot.id, bot)
  return <p data-slot="projects">{list.projects?.map((p) => p.id).join(",") ?? "none"}</p>
}

test("a project event rereads the project list", async () => {
  const origin = "https://project-changes.invalid"
  const profiles = [
    profile(origin, "host-default", "default", 1),
    profile(origin, "bot-2", "p2", 2),
  ]
  const bot = profiles[1]
  const host: HostConnection = { baseUrl: bot.baseUrl, apiKey: bot.apiKey }
  const realFetch = globalThis.fetch
  const projectReads: { path: string; authorization: string | null }[] = []
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  const encoder = new TextEncoder()
  try {
    await db.profiles.bulkPut(profiles)
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      const authorization = new Headers(init?.headers).get("Authorization")
      if (url.pathname === "/health") return json({ status: "ok" })
      if (url.pathname === "/api/plugins/gots/info")
        return json({ version: "0.1.0", features: ["host_events"] })
      if (/^\/api\/plugins\/gots\/p\/[^/]+\/info$/.test(url.pathname))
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
      if (url.pathname.endsWith("/projects")) {
        projectReads.push({ path: url.pathname, authorization })
        return json({
          projects: [{ id: "gots", name: "Gots", created_at: 1, status: "ready", folders: [] }],
        })
      }
      return json({}, 404)
    }) as typeof fetch
    await mount(<ProjectList host={host} bot={bot} profiles={profiles} />, async () => {
      await waitFor(
        () => hostConnection(origin).state === "stream",
        3000,
        "the host stream opens for the bot's project list",
      )
      await waitFor(
        () => projectReads.length === 1,
        2000,
        "the project list reads once as the screen opens",
      )
      await act(async () => {
        streams[0]?.enqueue(
          encoder.encode(
            `event: projects\ndata: ${JSON.stringify({ profile: "p2", cursor: 2 })}\n\n`,
          ),
        )
      })
      await waitFor(
        () => projectReads.length >= 2,
        2000,
        "a projects frame rereads the bot's project list",
      )
      const last = projectReads[projectReads.length - 1]
      assert.equal(last.path, "/api/plugins/gots/p/p2/projects")
      assert.equal(last.authorization, "Bearer key-p2")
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

test("a reset frame catches up the profile whose cursor was pruned", async () => {
  const origin = "https://reset-changes.invalid"
  const profiles = [
    profile(origin, "reset-default", "default", 1),
    profile(origin, "reset-p2", "p2", 2),
  ]
  const bot = profiles[1]
  const host: HostConnection = { baseUrl: bot.baseUrl, apiKey: "key-p2" }
  const realFetch = globalThis.fetch
  const projectReads: string[] = []
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  const encoder = new TextEncoder()
  try {
    await db.profiles.bulkPut(profiles)
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      if (url.pathname === "/api/plugins/gots/info")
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
        return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } })
      }
      if (url.pathname.endsWith("/projects")) {
        projectReads.push(url.pathname)
        return json({
          projects: [{ id: "gots", name: "Gots", created_at: 1, status: "ready", folders: [] }],
        })
      }
      return json({}, 404)
    }) as typeof fetch
    await mount(<ProjectList host={host} bot={bot} profiles={profiles} />, async () => {
      await waitFor(() => hostConnection(origin).state === "stream", 3000, "the stream opens")
      await waitFor(() => projectReads.length === 1, 2000, "the list reads once")
      await act(async () => {
        streams[0]?.enqueue(
          encoder.encode(
            `event: reset\ndata: ${JSON.stringify({ profile: "p2", cursor: 9, since: "reset-token" })}\n\n`,
          ),
        )
      })
      await waitFor(
        () => projectReads.length === 2,
        1500,
        "a reset frame rereads the pruned profile's project list",
      )
    })
  } finally {
    for (const controller of streams) {
      try {
        controller.close()
      } catch {
        // already closed
      }
    }
    globalThis.fetch = realFetch
    await db.profiles.bulkDelete(["reset-default", "reset-p2"])
  }
})

function Todos({
  host,
  bot,
}: {
  host: HostConnection
  bot: Profile
}) {
  const lists = useWorkingTodos([{ host, sessions: ["s1"], profile: bot }])
  return <p data-slot="todos">{JSON.stringify(lists)}</p>
}

test("a streaming flip keeps the working todo poll instead of rebuilding it", async () => {
  const origin = "https://todo-polls.invalid"
  const bot = profile(origin, "todo-bot", "default", 1)
  const host: HostConnection = { baseUrl: bot.baseUrl, apiKey: "key-todo" }
  const realFetch = globalThis.fetch
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  let messageReads = 0
  const encoder = new TextEncoder()
  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      if (url.pathname === "/api/plugins/gots/info")
        return json({ version: "0.1.0", features: ["host_events"] })
      if (url.pathname === "/api/plugins/gots/host/events") {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            streams.push(controller)
            controller.enqueue(
              encoder.encode(
                `event: hello\ndata: ${JSON.stringify({
                  version: "0.1.0",
                  profiles: ["default"],
                  cursors: { default: 1 },
                  since: "first-token",
                })}\n\n`,
              ),
            )
          },
        })
        return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } })
      }
      if (url.pathname.includes("/messages")) {
        messageReads += 1
        return json({ data: [] })
      }
      return json({}, 404)
    }) as typeof fetch
    await mount(<Todos host={host} bot={bot} />, async () => {
      await waitFor(() => hostConnection(origin).state === "stream", 3000, "the stream opens")
      await waitFor(() => messageReads >= 2, 2000, "the todo poll makes its first read")
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 300))
      })
      assert.equal(messageReads, 2, "opening the stream keeps the same poll, not a rebuilt one")
    })
  } finally {
    for (const controller of streams) {
      try {
        controller.close()
      } catch {
        // already closed
      }
    }
    globalThis.fetch = realFetch
  }
})
