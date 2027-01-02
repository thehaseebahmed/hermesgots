/**
 * The routine inbox data layer: parsing what a host answered, unread ordering, optimistic reads
 * with pending resends, feature gating, hosts read side by side, and starting a thread from an
 * answer.
 */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"
import { act, useEffect } from "react"

import { db, type Profile } from "@/lib/db"
import { forgetHeld } from "@/lib/host-answers"
import { forgetPluginInfo } from "@/lib/plugin-info"
import { forgetReach } from "@/lib/reach"
import {
  readInbox,
  startFromInbox,
  useInboxItem,
  useInboxes,
  type InboxItem,
} from "@/lib/routine-inbox"
import { mount, until } from "./component-kit"

const realFetch = globalThis.fetch

let seq = 0
function newBot(tag: string): Profile {
  seq += 1
  return {
    id: `${tag}-${seq}`,
    name: "Hermes",
    baseUrl: `https://${tag}-${seq}.invalid/v1`,
    apiKey: "k",
    model: "",
    botId: "b",
    createdAt: 1,
    updatedAt: 1,
  }
}

function item(id: string, at: number, over: Partial<InboxItem> = {}): InboxItem {
  return {
    id,
    jobId: `job-${id}`,
    run: `run-${id}`,
    name: `Routine ${id}`,
    text: `Answer ${id}`,
    at,
    ...over,
  }
}

const wire = (one: InboxItem) => ({
  id: one.id,
  job_id: one.jobId,
  run: one.run,
  name: one.name,
  text: one.text,
  at: one.at,
  read_at: one.readAt ?? null,
  chat_id: one.chatId ?? null,
})

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })

async function waitFor(ok: () => boolean, words: string) {
  for (let i = 0; i < 100 && !ok(); i += 1) await new Promise((done) => setTimeout(done, 10))
  assert.ok(ok(), words)
}

/** Sets the page's visibility for a test and restores it afterwards. */
function overrideVisibility() {
  const previous = Object.getOwnPropertyDescriptor(document, "visibilityState")
  let visible = "visible"
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => visible,
  })
  return {
    set(next: "visible" | "hidden") {
      visible = next
      document.dispatchEvent(new Event("visibilitychange"))
    },
    restore() {
      if (previous) Object.defineProperty(document, "visibilityState", previous)
      else delete (document as { visibilityState?: string }).visibilityState
      document.dispatchEvent(new Event("visibilitychange"))
    },
  }
}

let latestInboxes: Map<string, InboxItem[]> = new Map()
function InboxesProbe({ bots }: { bots: Profile[] }) {
  const inboxes = useInboxes(bots)
  useEffect(() => {
    latestInboxes = inboxes
  })
  return (
    <p data-slot="inboxes">
      {[...inboxes].map(([id, items]) => `${id}:${items.map((one) => one.id).join(",")}`).join(" ")}
    </p>
  )
}

let latestItem: InboxItem | null | undefined
function ItemProbe({ bot, run }: { bot?: Profile; run?: string }) {
  const one = useInboxItem(bot, run)
  useEffect(() => {
    latestItem = one
  })
  return <p data-slot="item">{one === undefined ? "reading" : one === null ? "none" : one.id}</p>
}

afterEach(async () => {
  globalThis.fetch = realFetch
  forgetReach()
  forgetPluginInfo()
  forgetHeld()
  latestInboxes = new Map()
  latestItem = undefined
  await Promise.all([
    db.profiles.clear(),
    db.conversations.clear(),
    db.tombstones.clear(),
    db.hostAnswers.clear(),
    db.sessionRows.clear(),
    db.sessionStates.clear(),
    db.settings.clear(),
  ])
})

test("inbox reads keep only well-formed items and sort them newest first", async () => {
  const bot = newBot("parse")
  await db.profiles.put(bot)
  const older = item("older", 100)
  const newer = item("newer", 200)
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/info")) return json({ features: ["routine_inbox"] })
    if (url.pathname.endsWith("/api/plugins/gots/inbox")) {
      return json({
        object: "gots.inbox",
        items: [
          null,
          "junk",
          7,
          { id: "bad-time", job_id: "j", run: "r", name: "n", text: "t", at: "later" },
          { id: "no-time", job_id: "j", run: "r", name: "n", text: "t" },
          { id: "", job_id: "j", run: "r", name: "n", text: "t", at: 1 },
          { ...wire(older), read_at: "not-a-time", chat_id: 9 },
          wire(newer),
          {
            id: "already-read",
            job_id: "j",
            run: "r",
            name: "n",
            text: "t",
            at: 300,
            read_at: 250,
          },
        ],
      })
    }
    return json({}, 404)
  }) as typeof fetch
  await mount(<InboxesProbe bots={[bot]} />, async () => {
    await until(() => latestInboxes.has(bot.id), "the parsed inbox answers")
    assert.deepEqual(
      latestInboxes.get(bot.id),
      [newer, older],
      "malformed and read items are dropped and the rest are newest first",
    )
  })
})

test("a bot whose host lacks the feature is absent and its inbox is never read", async () => {
  const bot = newBot("no-feature")
  await db.profiles.put(bot)
  const asked: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    asked.push(url.pathname)
    if (url.pathname.endsWith("/info")) return json({ features: [] })
    if (url.pathname.endsWith("/api/plugins/gots/inbox"))
      return json({ items: [wire(item("one", 100))] })
    return json({}, 404)
  }) as typeof fetch
  await mount(<InboxesProbe bots={[bot]} />, async () => {
    await until(() => asked.some((path) => path.endsWith("/info")), "the feature is asked")
    await act(async () => {
      await new Promise((done) => setTimeout(done, 40))
    })
    assert.equal(latestInboxes.has(bot.id), false, "the bot is absent from the map")
    assert.equal(
      asked.some((path) => path.endsWith("/inbox")),
      false,
      "its inbox route is never asked",
    )
  })
})

test("no bots reads nothing and unread answers are ordered newest first", async () => {
  const bot = newBot("order")
  await db.profiles.put(bot)
  let reads = 0
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/info")) return json({ features: ["routine_inbox"] })
    if (url.pathname.endsWith("/api/plugins/gots/inbox")) {
      reads += 1
      return json({
        items: [wire(item("a", 10)), wire(item("c", 300)), wire(item("b", 200))],
      })
    }
    return json({}, 404)
  }) as typeof fetch
  await mount(<InboxesProbe bots={[]} />, async () => {
    await act(async () => {
      await new Promise((done) => setTimeout(done, 30))
    })
    assert.equal(reads, 0, "no hosts are asked with no bots")
    assert.equal(latestInboxes.size, 0)
  })
  await mount(<InboxesProbe bots={[bot]} />, async () => {
    await until(() => latestInboxes.has(bot.id), "the inbox answers")
    assert.deepEqual(
      latestInboxes.get(bot.id)?.map((one) => one.id),
      ["c", "b", "a"],
      "newest first",
    )
  })
})

test("readInbox hides the item at once and then tells the host", async () => {
  const bot = newBot("optimistic")
  await db.profiles.put(bot)
  const one = item("one", 200)
  const two = item("two", 100)
  const posted: { ids?: string[] }[] = []
  let release: () => void = () => undefined
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/info")) return json({ features: ["routine_inbox"] })
    if (url.pathname.endsWith("/api/plugins/gots/inbox"))
      return json({ items: [wire(one), wire(two)] })
    if (url.pathname.endsWith("/api/plugins/gots/inbox/read") && init?.method === "POST") {
      posted.push(JSON.parse(String(init.body)) as { ids?: string[] })
      await gate
      return json({ object: "gots.inbox", items: [wire(two)] })
    }
    return json({}, 404)
  }) as typeof fetch
  await mount(<InboxesProbe bots={[bot]} />, async () => {
    await until(() => latestInboxes.has(bot.id), "the inbox answers")
    let reading: Promise<void> = Promise.resolve()
    await act(async () => {
      reading = readInbox(bot, [one.id])
    })
    await until(
      () => latestInboxes.get(bot.id)?.some((entry) => entry.id === one.id) === false,
      "the item is gone at once",
    )
    await until(() => posted.length === 1, "the host is told")
    assert.deepEqual(posted[0], { ids: [one.id] })
    await act(async () => {
      release()
      await reading
    })
    assert.deepEqual(
      latestInboxes.get(bot.id)?.map((entry) => entry.id),
      [two.id],
      "the other item stays",
    )
  })
})

test("a failed read stays hidden, is resent on the next read, and is not resurrected", async () => {
  const bot = newBot("failed-read")
  await db.profiles.put(bot)
  const one = item("one", 500)
  const sent: string[][] = []
  let fail = true
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/info")) return json({ features: ["routine_inbox"] })
    if (url.pathname.endsWith("/api/plugins/gots/inbox")) return json({ items: [wire(one)] })
    if (url.pathname.endsWith("/api/plugins/gots/inbox/read") && init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as { ids: string[] }
      sent.push(body.ids)
      if (fail) return json({ error: "Not now." }, 503)
      return json({ object: "gots.inbox", items: [wire(one)] })
    }
    return json({}, 404)
  }) as typeof fetch
  const visibility = overrideVisibility()
  try {
    await mount(<InboxesProbe bots={[bot]} />, async () => {
      await until(() => latestInboxes.has(bot.id), "the inbox answers")
      fail = true
      await act(async () => {
        await readInbox(bot, [one.id])
      })
      assert.deepEqual(latestInboxes.get(bot.id), [], "the item stays hidden here")
      const stored = await db.hostAnswers.toArray()
      assert.ok(
        stored.some(
          (row) => Array.isArray(row.body) && (row.body as unknown[]).includes(one.id),
          "the pending read is kept on the device",
        ),
        "the pending read is stored",
      )
      fail = false
      await act(async () => {
        visibility.set("hidden")
      })
      await act(async () => {
        visibility.set("visible")
      })
      await until(() => sent.length >= 2, "the pending ids are resent")
      assert.deepEqual(sent[1], [one.id], "the next read resends the read id")
      await act(async () => {
        await new Promise((done) => setTimeout(done, 30))
      })
      assert.deepEqual(
        latestInboxes.get(bot.id),
        [],
        "a server answer still naming the read id does not bring it back",
      )
    })
  } finally {
    visibility.restore()
  }
})

test("a hanging host never holds up another bot's inbox", async () => {
  const slow = newBot("slow")
  const fast = newBot("fast")
  await db.profiles.bulkPut([slow, fast])
  const slowItem = item("slow", 100)
  const fastItem = item("fast", 200)
  let releaseSlow: () => void = () => undefined
  const slowGate = new Promise<void>((resolve) => {
    releaseSlow = resolve
  })
  let slowAsked = false
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.hostname === new URL(slow.baseUrl).hostname) {
      if (url.pathname.endsWith("/info")) return json({ features: ["routine_inbox"] })
      if (url.pathname.endsWith("/api/plugins/gots/inbox")) {
        slowAsked = true
        await slowGate
        return json({ items: [wire(slowItem)] })
      }
    } else if (url.hostname === new URL(fast.baseUrl).hostname) {
      if (url.pathname.endsWith("/info")) return json({ features: ["routine_inbox"] })
      if (url.pathname.endsWith("/api/plugins/gots/inbox")) return json({ items: [wire(fastItem)] })
    }
    return json({}, 404)
  }) as typeof fetch
  try {
    await mount(<InboxesProbe bots={[fast, slow]} />, async () => {
      await until(() => latestInboxes.has(fast.id), "the answering host's inbox arrives")
      await until(() => slowAsked, "the hanging host was asked")
      assert.deepEqual(
        latestInboxes.get(fast.id)?.map((one) => one.id),
        [fastItem.id],
        "the fast host's answer landed",
      )
      assert.equal(latestInboxes.has(slow.id), false, "the hanging host has not answered yet")
    })
  } finally {
    releaseSlow()
    await new Promise((done) => setTimeout(done, 20))
  }
})

test("an inbox frame reads again while a cron frame does not", async () => {
  const origin = `https://frames-${++seq}.invalid`
  const bot: Profile = { ...newBot("frame"), baseUrl: `${origin}/v1` }
  await db.profiles.put(bot)
  const one = item("one", 100)
  let reads = 0
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  const encoder = new TextEncoder()
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname === "/api/plugins/gots/info")
      return json({ version: "0.1.0", features: ["routine_inbox", "host_events"] })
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
                since: "first",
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
    if (url.pathname === "/api/plugins/gots/inbox") {
      reads += 1
      return json({ items: [wire(one)] })
    }
    return json({}, 404)
  }) as typeof fetch
  try {
    await mount(<InboxesProbe bots={[bot]} />, async () => {
      await until(() => latestInboxes.has(bot.id), "the inbox answers")
      await until(() => streams.length > 0, "the host stream opens")
      await act(async () => {
        await new Promise((done) => setTimeout(done, 50))
      })
      const before = reads
      await act(async () => {
        streams[0]?.enqueue(
          encoder.encode(`event: cron\ndata: ${JSON.stringify({ profile: "default" })}\n\n`),
        )
      })
      await act(async () => {
        await new Promise((done) => setTimeout(done, 60))
      })
      assert.equal(reads, before, "a cron frame does not read the inbox")
      await act(async () => {
        streams[0]?.enqueue(
          encoder.encode(`event: inbox\ndata: ${JSON.stringify({ profile: "default" })}\n\n`),
        )
      })
      await until(() => reads > before, "an inbox frame reads the inbox again")
    })
  } finally {
    for (const controller of streams) {
      try {
        controller.close()
      } catch {
        // Already closed by the aborted stream.
      }
    }
  }
})

test("useInboxItem reads a run whether read or not, and is null when none or unsupported", async () => {
  const bot = newBot("one-run")
  await db.profiles.put(bot)
  const readOne = item("read-one", 100, { run: "run-read", readAt: 120, chatId: "chat-9" })
  let release: () => void = () => undefined
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/info")) return json({ features: ["routine_inbox"] })
    if (url.pathname.endsWith("/api/plugins/gots/inbox")) {
      const run = url.searchParams.get("run")
      if (run === "run-read") {
        await gate
        return json({ items: [wire(readOne)] })
      }
      return json({ items: [] })
    }
    return json({}, 404)
  }) as typeof fetch
  await mount(<ItemProbe bot={bot} run="run-read" />, async () => {
    assert.equal(latestItem, undefined, "undefined while the read is on its way")
    release()
    await until(() => latestItem !== undefined, "the item answers")
    assert.deepEqual(latestItem, readOne, "a read item still answers its run")
  })
  await mount(<ItemProbe bot={bot} run="run-none" />, async () => {
    await until(() => latestItem === null, "a run with no item answers null")
  })
  const old = newBot("no-feature-run")
  await db.profiles.put(old)
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/info")) return json({ features: [] })
    return json({}, 404)
  }) as typeof fetch
  await mount(<ItemProbe bot={old} run="run-any" />, async () => {
    await until(() => latestItem === null, "a host without the feature answers null")
  })
})

function startHost(one: InboxItem, options: { seedFails?: boolean; sendFails?: boolean } = {}) {
  const events: string[] = []
  const seeds: Record<string, unknown>[] = []
  const runs: Record<string, unknown>[] = []
  const chatsSent: Record<string, unknown>[] = []
  const uploads: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const method = init?.method ?? "GET"
    const body =
      typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {}
    if (url.pathname.endsWith("/info")) return json({ features: ["routine_inbox"] })
    if (/\/api\/plugins\/gots\/inbox\/[^/]+\/chat$/.test(url.pathname) && method === "POST") {
      events.push("seed")
      seeds.push(body)
      if (options.seedFails) return json({ error: "The store cannot take it." }, 502)
      return json({ object: "gots.inbox.chat", chat_id: body.chat_id, session_id: body.session_id })
    }
    if (
      url.pathname.includes("/api/plugins/gots/sessions/") &&
      url.pathname.endsWith("/attachments")
    ) {
      uploads.push(String(url.searchParams.get("name") ?? ""))
      return json({ path: "/tmp/notes.txt" })
    }
    if (url.pathname.endsWith("/api/plugins/gots/chats") && method === "POST") {
      chatsSent.push(body)
      return json({ object: "gots.chats", chats: body.chats ?? {} })
    }
    if (url.pathname.includes("/api/sessions/") && url.pathname.endsWith("/messages")) {
      return json({
        data: [
          {
            id: 1,
            role: "assistant",
            content: one.text,
            display_kind: "routine_message",
            timestamp: Math.floor(one.at / 1000),
          },
        ],
      })
    }
    if (url.pathname.endsWith("/v1/runs") && method === "POST") {
      events.push("run")
      runs.push(body)
      if (options.sendFails) return json({ error: "The host is down." }, 503)
      return json({ run_id: "r1" })
    }
    if (url.pathname.endsWith("/v1/runs/r1/events"))
      return new Response(new ReadableStream({ start() {} }), {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      })
    if (url.pathname.endsWith("/runs/live")) return json({ run_ids: {}, sessions: {}, ended: {} })
    if (url.pathname.endsWith("/reads")) return json({ reads: {} })
    return json({}, 404)
  }) as typeof fetch
  return { events, seeds, runs, chatsSent, uploads }
}

test("startFromInbox seeds the answer before the first run and keeps the seeded chat", async () => {
  const bot = newBot("start-ok")
  await db.profiles.put(bot)
  const one = item("brief", 100, { name: "Morning brief", text: "All quiet." })
  const host = startHost(one)
  const chatId = await startFromInbox(bot, one, "What's up?")
  assert.ok(chatId, "the chat starts")
  assert.ok(host.events.includes("seed"), "the inbox answer was seeded")
  assert.ok(
    host.events.indexOf("seed") < host.events.indexOf("run"),
    "the seed call lands before the first run",
  )
  const chat = await db.conversations.get(chatId)
  assert.equal(chat?.title, one.name, "the chat takes the routine's name")
  assert.equal(chat?.titleEdited, undefined, "and is not marked title-edited")
  assert.ok(String(chat?.hermesSessionId).startsWith("gots-"), "the app made the session id")
  assert.deepEqual(
    host.seeds[0],
    { chat_id: chat?.id, session_id: chat?.hermesSessionId },
    "the seed call carries the chat's ids",
  )
  assert.equal(host.runs.length, 1, "one first message was sent")
  assert.equal(
    host.runs[0]?.session_id,
    chat?.hermesSessionId,
    "the message went into the seeded session",
  )
  assert.match(JSON.stringify(host.runs[0]?.input), /What's up\?/)
  assert.equal(await db.conversations.count(), 1, "the seeded session was not replaced")
  await waitFor(() => host.chatsSent.length > 0, "the chat record reaches the host through sync")
  const sent = (host.chatsSent[0]?.chats ?? {}) as Record<string, { value?: { title?: string } }>
  assert.equal(sent[chatId]?.value?.title, one.name, "the synced chat carries its title")
})

test("startFromInbox sends files with the first message", async () => {
  const bot = newBot("start-files")
  await db.profiles.put(bot)
  const one = item("file", 100, { name: "Files brief", text: "See attached." })
  const host = startHost(one)
  const file = new File(["hello"], "notes.txt", { type: "text/plain" })
  const chatId = await startFromInbox(bot, one, "Read this", { files: [file] })
  assert.ok(chatId, "the chat starts with a file")
  assert.deepEqual(host.uploads, ["notes.txt"], "the file is saved on the host for the session")
  assert.match(JSON.stringify(host.runs[0]?.input), /notes\.txt/, "the run names the file")
})

test("startFromInbox leaves no chat when the seed call fails", async () => {
  const bot = newBot("seed-fail")
  await db.profiles.put(bot)
  const one = item("brief", 100)
  const host = startHost(one, { seedFails: true })
  const chatId = await startFromInbox(bot, one, "Hello")
  assert.equal(chatId, undefined, "no chat is answered")
  assert.equal(await db.conversations.count(), 0, "the local chat record is gone")
  assert.equal(host.events.includes("run"), false, "no first message is tried")
})

test("startFromInbox leaves no chat when the first message is not taken", async () => {
  const bot = newBot("send-fail")
  await db.profiles.put(bot)
  const one = item("brief", 100)
  const host = startHost(one, { sendFails: true })
  const chatId = await startFromInbox(bot, one, "Hello")
  assert.equal(chatId, undefined, "no chat is answered")
  assert.equal(await db.conversations.count(), 0, "the local chat record is gone")
  assert.equal(await db.sessionStates.count(), 0, "the session's kept copy is gone too")
  assert.ok(host.events.includes("seed"), "the seed call had succeeded")
  assert.ok(host.events.includes("run"), "and the message was tried")
})
