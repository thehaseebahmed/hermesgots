/** The chat driver as the PR 217 review found it: a stop the host refused draws nothing stopped. */
import assert from "node:assert/strict"
import test from "node:test"

import { ChatDriver } from "@/chat-next/driver"
import { db } from "@/lib/db"
import { forgetReach } from "@/lib/reach"
import { NO_RUNS, type LiveRuns } from "@/lib/live-runs"
import { events as recordedEvents, recorded } from "./chat-next-fixtures.ts"
import { holdMain } from "./hold-main"

const HOST = "https://h.invalid"

function host(stopStatus: () => number) {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    if (method === "POST" && url.endsWith("/v1/runs")) return json({ run_id: "r1" })
    if (method === "POST" && url.endsWith("/v1/runs/r1/stop")) return json({}, stopStatus())
    if (url.endsWith("/v1/runs/r1/events"))
      return new Response(new ReadableStream({ start() {} }), {
        headers: { "Content-Type": "text/event-stream" },
      })
    if (url.endsWith("/runs/live")) return json({ run_ids: {} })
    return json({}, 404)
  }) as typeof fetch
}

const wait = () => new Promise((resolve) => setTimeout(resolve, 20))

test("a stop the host refused leaves the turn as it was; one it took marks it stopped", async () => {
  await db.conversations.clear()
  let status = 500
  host(() => status)
  await holdMain()
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" })
  await driver.send("Go")
  await wait()
  assert.equal(await driver.stop(), false)
  assert.equal(driver.get().stopped.size, 0)
  status = 200
  assert.equal(await driver.stop(), true)
  const { stopped, origin, turns } = driver.get()
  assert.ok(stopped.has(origin + turns.length - 1))
  driver.close()
})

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

test("Stop pressed while the send is still on its way stops the run once the host names it", async () => {
  await db.conversations.clear()
  let take: (() => void) | undefined
  const stops: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    if (method === "POST" && url.endsWith("/v1/runs")) {
      await new Promise<void>((resolve) => (take = resolve))
      return json({ run_id: "r1" })
    }
    if (method === "POST" && url.endsWith("/stop")) {
      stops.push(url)
      return json({})
    }
    if (url.endsWith("/v1/runs/r1/events"))
      return new Response(new ReadableStream({ start() {} }), {
        headers: { "Content-Type": "text/event-stream" },
      })
    return json({}, 404)
  }) as typeof fetch
  await holdMain()
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" })
  const sending = driver.send("Go")
  await wait()
  assert.equal(driver.get().busy, true)
  const stopping = driver.stop()
  take?.()
  assert.equal(await stopping, true)
  await sending
  assert.equal(stops.length, 1)
  const { stopped, origin, turns } = driver.get()
  assert.ok(stopped.has(origin + turns.length - 1))
  driver.close()
})

test("the chat stays busy until the ended turn's transcript lands", async () => {
  await db.conversations.clear()
  let land: (() => void) | undefined
  let asked = false
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    if (method === "POST" && url.endsWith("/v1/runs")) return json({ run_id: "r1" })
    if (url.endsWith("/v1/runs/r1/events")) return events({ event: "message.delta", delta: "Hi" })
    if (url.includes("/messages?")) {
      asked = true
      await new Promise<void>((resolve) => (land = resolve))
      return json({}, 404)
    }
    return json({}, 404)
  }) as typeof fetch
  await holdMain()
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" })
  await driver.send("Go")
  for (let i = 0; i < 20 && !asked; i++) await wait()
  assert.ok(asked, "the transcript was asked for")
  assert.equal(driver.get().busy, true, "a message can't be sent over the read")
  land?.()
  await wait()
  assert.equal(driver.get().busy, false)
  driver.close()
})

test("a delegate_task call reads the helpers while the turn is still going", async () => {
  await db.conversations.clear()
  let reads = 0
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    if (method === "POST" && url.endsWith("/v1/runs")) return json({ run_id: "r1" })
    if (url.endsWith("/v1/runs/r1/events"))
      return new Response(
        new ReadableStream({
          start(controller) {
            const said = { event: "tool.started", tool: "delegate_task", tool_call_id: "c1" }
            controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(said)}\n\n`))
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      )
    if (url.endsWith("/agents")) {
      reads++
      return json({ agents: [] })
    }
    return json({}, 404)
  }) as typeof fetch
  await holdMain()
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" })
  await driver.send("Go")
  for (let i = 0; i < 60 && !reads; i++) await wait()
  assert.ok(reads > 0, "the helpers were read during the run")
  assert.equal(driver.get().busy, true)
  driver.close()
})

test("a bridged todo write refreshes the list from the transcript", async () => {
  await db.conversations.clear()
  let reads = 0
  const items = Array.from({ length: 5 }, (_, i) => ({
    id: String(i),
    content: `Step ${i} of the thread list redesign, checked on the phone and tablet widths`,
    status: "pending",
  }))
  const preview =
    JSON.stringify({ todos: items, revision: 2, summary: { total: 5, pending: 5 } }).slice(0, 497) +
    "..."
  assert.doesNotMatch(preview, /"revision"/, "the preview is cut before the revision")
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    if (method === "POST" && url.endsWith("/v1/runs")) return json({ run_id: "r1" })
    if (url.endsWith("/v1/runs/r1/events"))
      return new Response(
        new ReadableStream({
          start(controller) {
            const said = { event: "tool.completed", tool: "tool_call", preview }
            controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(said)}\n\n`))
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      )
    if (url.includes("/messages?")) {
      reads++
      return json({
        data: [
          {
            id: 1,
            role: "assistant",
            content: "",
            tool_calls: [
              {
                id: "c1",
                type: "function",
                function: { name: "todo_list", arguments: JSON.stringify({ todos: items }) },
              },
            ],
          },
          {
            id: 2,
            role: "tool",
            content: JSON.stringify({ todos: items, revision: 2 }),
            tool_call_id: "c1",
            tool_name: "todo_list",
          },
        ],
      })
    }
    return json({}, 404)
  }) as typeof fetch
  await holdMain()
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" })
  await driver.send("Go")
  for (let i = 0; i < 120 && !reads; i++) await wait()
  assert.ok(reads > 0, "the list was read from the transcript after the bridged write")
  driver.close()
})

test("a to-do read with no list keeps the one already shown", async () => {
  await db.conversations.clear()
  await db.profiles.clear()
  await db.profiles.put({
    id: "p1",
    name: "Hermes",
    baseUrl: `${HOST}/v1`,
    apiKey: "k",
    model: "",
    botId: "p1",
    createdAt: 1,
    updatedAt: 1,
  })
  await db.conversations.put({
    id: "c1",
    profileId: "p1",
    hermesSessionId: "s1",
    title: "Move",
    createdAt: 1,
    updatedAt: 1,
  })
  let pageReads = 0
  const todo = { revision: 1, todos: [{ id: "1", content: "Pack", status: "in_progress" }] }
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    if (method === "POST" && url.endsWith("/v1/runs")) return json({ run_id: "r1" })
    if (url.endsWith("/v1/runs/r1/events"))
      return new Response(
        new ReadableStream({
          start(controller) {
            const said = { event: "tool.completed", tool: "todo_list", preview: "" }
            controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(said)}\n\n`))
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      )
    if (url.includes("/messages?")) {
      pageReads += 1
      if (pageReads === 1)
        return json({
          data: [
            {
              id: 1,
              role: "assistant",
              content: "",
              tool_calls: [
                {
                  id: "c1",
                  type: "function",
                  function: { name: "todo_list", arguments: JSON.stringify({ todos: todo.todos }) },
                },
              ],
            },
            {
              id: 2,
              role: "tool",
              content: JSON.stringify(todo),
              tool_call_id: "c1",
              tool_name: "todo_list",
            },
          ],
        })
      return json({ data: [] })
    }
    return json({}, 404)
  }) as typeof fetch
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" }, "c1")
  await driver.open()
  assert.equal(driver.get().todos?.items[0]?.content, "Pack")
  await driver.send("Go")
  for (let i = 0; i < 120 && pageReads < 2; i++) await wait()
  assert.ok(pageReads >= 2, "the todo call asked again")
  assert.equal(
    driver.get().todos?.items[0]?.content,
    "Pack",
    "a page with no list keeps the one shown",
  )
  driver.close()
  await db.conversations.clear()
  await db.profiles.clear()
})

/** A chat open on a run the sidebar also sees working. */
const liveOf = (run: string): LiveRuns => ({
  ...NO_RUNS,
  running: new Set(["s1"]),
  runs: { s1: run },
})

async function seedOpenChat() {
  await db.conversations.clear()
  await db.profiles.clear()
  await db.profiles.put({
    id: "p1",
    name: "Hermes",
    baseUrl: `${HOST}/v1`,
    apiKey: "k",
    model: "",
    botId: "p1",
    createdAt: 1,
    updatedAt: 1,
  })
  await db.conversations.put({
    id: "c1",
    profileId: "p1",
    hermesSessionId: "s1",
    title: "Nightly build",
    createdAt: 1,
    updatedAt: 2,
    changedAt: 2,
  })
}

test("a stream that drops mid-run is followed again while the host still names the run", async () => {
  await seedOpenChat()
  let streams = 0
  let drop: (() => void) | undefined
  let push: ((line: string) => void) | undefined
  const rows: unknown[] = [{ id: 1, role: "user", content: "Run the build", timestamp: 1 }]
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/runs/live"))
      return json({ sessions: { s1: "running" }, run_ids: { s1: "r1" } })
    if (url.includes("/messages?")) return json({ data: rows })
    if (url.endsWith("/v1/runs/r1/events")) {
      streams += 1
      return new Response(
        new ReadableStream({
          start(controller) {
            if (streams === 1) {
              drop = () => controller.error(new TypeError("network error"))
              return
            }
            push = (line) => controller.enqueue(new TextEncoder().encode(line))
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      )
    }
    if (url.endsWith("/v1/runs/r1")) return json({ status: "running" })
    return json({}, 404)
  }) as typeof fetch
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" }, "c1")
  await driver.open()
  for (let i = 0; i < 60 && streams === 0; i++) await wait()
  assert.equal(streams, 1, "the chat followed the run")
  assert.equal(driver.get().working, true)
  drop?.()
  for (let i = 0; i < 60 && streams < 2; i++) await wait()
  assert.equal(streams, 2, "the dropped stream is reopened")
  assert.equal(driver.get().working, true, "the chat still shows the run working")
  push?.(`data: ${JSON.stringify({ event: "message.delta", seq: 0, delta: "Still going" })}\n\n`)
  await wait()
  assert.ok(
    JSON.stringify(driver.get().turns).includes("Still going"),
    "the reopened stream's words are drawn",
  )
  driver.close()
  await wait()
  await db.conversations.clear()
  await db.profiles.clear()
})

test("a dropped stream resumes after the last event instead of replaying the turn", async () => {
  await seedOpenChat()
  const rows = recorded("multi-reader.transcript.json").data.slice(0, 9)
  const evs = recordedEvents<any>("multi-reader.events.sse").slice(0, 11)
  const seen: string[] = []
  let streams = 0
  let fail: (() => void) | undefined
  const frame = (one: object) => new TextEncoder().encode(`data: ${JSON.stringify(one)}\n\n`)
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/runs/live"))
      return json({ sessions: { s1: "running" }, run_ids: { s1: "r1" } })
    if (url.includes("/messages?")) return json({ data: rows })
    if (url.includes("/v1/runs/r1/events")) {
      seen.push(url)
      streams += 1
      const since = Number(new URL(url).searchParams.get("last_seq") ?? -1)
      const replay = evs.filter((one: any) => one.seq > since)
      return new Response(
        new ReadableStream({
          start(controller) {
            for (const one of streams === 1 ? replay.slice(0, 4) : replay)
              controller.enqueue(frame(one))
            if (streams === 1) fail = () => controller.error(new TypeError("network error"))
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      )
    }
    if (url.includes("/v1/runs/r1")) return json({ status: "running" })
    return json({}, 404)
  }) as typeof fetch
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" }, "c1")
  await driver.open()
  for (let i = 0; i < 60 && streams === 0; i++) await wait()
  await wait()
  fail?.()
  for (let i = 0; i < 60 && streams < 2; i++) await wait()
  await wait()
  assert.equal(streams, 2, "the dropped stream is reopened")
  assert.match(seen[1]!, /[?&]last_seq=3(?:&|$)/, "the reopened stream resumes after seq 3")
  const turns = driver.get().turns
  assert.equal(turns.length, 1, "the turn is drawn once")
  const tools = turns[0]!.parts.filter((part: any) => part.kind === "tools") as any[]
  assert.equal(
    tools.reduce((total, part) => total + part.calls.length, 0),
    4,
    "the four calls are not drawn twice",
  )
  assert.ok(JSON.stringify(turns).includes("All four commands ran successfully"))
  driver.close()
  await db.conversations.clear()
  await db.profiles.clear()
})

test("a stream that drops while the host names no run ends the follow", async () => {
  await seedOpenChat()
  let streams = 0
  let drop: (() => void) | undefined
  let live: Record<string, unknown> = { sessions: { s1: "running" }, run_ids: { s1: "r1" } }
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/runs/live")) return json(live)
    if (url.includes("/messages?"))
      return json({ data: [{ id: 1, role: "user", content: "Run the build", timestamp: 1 }] })
    if (url.endsWith("/v1/runs/r1/events")) {
      streams += 1
      return new Response(
        new ReadableStream({
          start(controller) {
            drop = () => controller.error(new TypeError("network error"))
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      )
    }
    if (url.endsWith("/v1/runs/r1")) return json({ status: "running" })
    return json({}, 404)
  }) as typeof fetch
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" }, "c1")
  await driver.open()
  for (let i = 0; i < 60 && streams === 0; i++) await wait()
  assert.equal(streams, 1)
  live = { sessions: {}, run_ids: {} }
  drop?.()
  await wait()
  await wait()
  assert.equal(streams, 1, "a run the host no longer lists is not followed again")
  assert.equal(driver.get().busy, false)
  driver.see(liveOf("r1"))
  await wait()
  assert.equal(streams, 1, "a stale poll naming it does not reopen it either")
  driver.close()
  await db.conversations.clear()
  await db.profiles.clear()
})

test("waking the app reopens the stream the chat was following", async () => {
  await seedOpenChat()
  const seen: string[] = []
  let streams = 0
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/runs/live"))
      return json({ sessions: { s1: "running" }, run_ids: { s1: "r1" } })
    if (url.includes("/messages?"))
      return json({ data: [{ id: 1, role: "user", content: "Run the build", timestamp: 1 }] })
    if (url.includes("/v1/runs/r1/events")) {
      seen.push(url)
      streams += 1
      return new Response(
        new ReadableStream({
          start(controller) {
            if (streams === 1)
              controller.enqueue(
                new TextEncoder().encode(
                  `data: ${JSON.stringify({ event: "message.delta", seq: 5, delta: "One" })}\n\n`,
                ),
              )
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      )
    }
    if (url.endsWith("/v1/runs/r1")) return json({ status: "running" })
    return json({}, 404)
  }) as typeof fetch
  const realNow = Date.now
  let clock = realNow()
  Date.now = () => clock
  const previous = Object.getOwnPropertyDescriptor(document, "visibilityState")
  let state: "visible" | "hidden" = "visible"
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state })
  const visibility = (next: "visible" | "hidden") => {
    state = next
    document.dispatchEvent(new Event("visibilitychange"))
  }
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" }, "c1")
  try {
    await driver.open()
    for (let i = 0; i < 60 && streams === 0; i++) await wait()
    assert.equal(streams, 1)
    visibility("hidden")
    clock += 6000
    visibility("visible")
    for (let i = 0; i < 60 && streams < 2; i++) await wait()
    assert.equal(streams, 2, "the stream is reopened after the wake")
    assert.match(seen[1]!, /[?&]last_seq=5(?:&|$)/, "the stream resumes after the last event")
    assert.equal(driver.get().working, true)
  } finally {
    driver.close()
    Date.now = realNow
    if (previous) Object.defineProperty(document, "visibilityState", previous)
    else delete (document as { visibilityState?: string }).visibilityState
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a chat closed while opening opens again when it is opened a second time", async () => {
  await db.conversations.clear()
  await db.profiles.clear()
  await db.profiles.put({
    id: "p1",
    name: "Ada",
    baseUrl: `${HOST}/v1`,
    apiKey: "k",
    model: "",
    botId: "p1",
    createdAt: 1,
    updatedAt: 1,
  })
  let release: () => void = () => {}
  const gate = new Promise<void>((resolve) => (release = resolve))
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes("/api/plugins/gots/chats")) {
      await gate
      return json({ chats: {} })
    }
    return json({}, 404)
  }) as typeof fetch
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" })
  const first = driver.open()
  driver.close()
  const second = driver.open()
  release()
  await Promise.all([first, second])
  assert.equal(driver.get().thread.status, "ready", "the second open finishes the read")
  assert.equal(driver.get().noMain, true, "a bot with no Main says so")
  driver.close()
  forgetReach()
  await db.profiles.clear()
})
