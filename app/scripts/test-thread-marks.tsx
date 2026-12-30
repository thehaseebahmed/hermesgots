/**
 * A thread's Archive and Unarchive survive the host's answering merge: Hermes's archive flag is the
 * truth the list lays back over a chat (ADR 0159), so the flag has to be written before the archive
 * mark is merged. The host here carries that flag the way the plugin does, and the tests pin that
 * the merged row stays archived or unarchived on this device.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { db, type Conversation, type Profile } from "@/lib/db"
import { archiveThreads, reopenThread, resolveThreads } from "@/lib/thread-marks"

const FEATURES = [
  "projects",
  "prs_batch",
  "sessions",
  "todos",
  "session_merge",
  "batch",
  "session_archive",
  "closes",
  "chats",
]
const T = Date.now()

type Value = Record<string, unknown>
type Rec = { at: number; value?: Value; deleted?: true }

const same = (one: Value, other: Value) =>
  JSON.stringify(
    Object.keys(one)
      .sort()
      .map((key) => [key, one[key]]),
  ) ===
  JSON.stringify(
    Object.keys(other)
      .sort()
      .map((key) => [key, other[key]]),
  )

/** Hermes's archive flag laid over a record, spelled as `chats._with_archive` spells it. */
function withArchive(value: Value, archived: boolean): Value {
  if (archived) return { ...value, archived: true }
  const kept: Value = {}
  for (const [key, item] of Object.entries(value))
    if (!["archived", "discardedAt", "archivedAt"].includes(key)) kept[key] = item
  return kept
}

function profile(id: string, base: string): Profile {
  return {
    id,
    name: "Hermes",
    baseUrl: `https://${base}.invalid/v1`,
    apiKey: "k",
    model: "",
    botId: id,
    createdAt: 1,
    updatedAt: 1,
  }
}

function conversation(id: string, over: Partial<Conversation> = {}): Conversation {
  return {
    id,
    profileId: "p1",
    hermesSessionId: `s-${id}`,
    title: id === "run" ? "Smoother drawer" : `Thread ${id}`,
    createdAt: T - 86_400_000 * 3,
    updatedAt: T - 60_000,
    changedAt: T - 60_000,
    ...over,
  }
}

function seeded(chat: Conversation): Rec {
  const value: Value = {
    title: chat.title,
    hermesSessionId: chat.hermesSessionId,
    createdAt: chat.createdAt,
    updatedAt: chat.updatedAt,
  }
  if (chat.projectId) value.projectId = chat.projectId
  if (chat.archived) value.archived = true
  if (chat.archivedAt !== undefined) value.archivedAt = chat.archivedAt
  return { at: chat.changedAt, value }
}

/**
 * A Gots plugin stand-in for chat merges and archives: POST `/chats` merges by clock and lays
 * Hermes's flag over the answer (bumping the clock when it changes a row), an archive route writes
 * the flag and the record, and a batch archives its rows and can finish after a read-back.
 */
function host(
  options: {
    batchDelayed?: boolean
    /** Rows the batch turns back, finishing done with them listed as the plugin does. */
    refuse?: string[]
    /** Features the host answers in place of the full set. */
    features?: string[]
    /** What an old plugin's `/close` answers. */
    close?: Value
  } = {},
) {
  const chats = new Map<string, Rec>()
  const flags = new Map<string, boolean>()
  const batches = new Map<
    string,
    { state: string; rows: { id: string; kind: string; session?: string }[] }
  >()
  const posts: string[] = []
  const dismisses: { session_id?: string }[] = []
  let clock = 0
  const tick = (after = 0) => {
    clock = Math.max(clock, after, Date.now()) + 1
    return clock
  }
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
  const refuse = new Set(options.refuse ?? [])
  const refusedOf = (rows: { id: string }[]) =>
    rows.filter((row) => refuse.has(row.id)).map((row) => ({ id: row.id, error: "Not now." }))
  const archiveRows = (rows: { id: string; kind: string; session?: string }[]) => {
    for (const row of rows) {
      if (row.kind === "room" || refuse.has(row.id)) continue
      const rec = chats.get(row.id)
      const sid = rec?.value?.hermesSessionId
      if (!rec || typeof sid !== "string") continue
      flags.set(sid, true)
      chats.set(row.id, { ...rec, at: tick(rec.at), value: withArchive(rec.value ?? {}, true) })
    }
  }
  return {
    posts,
    dismisses,
    seed(...chatsToSeed: Conversation[]) {
      for (const chat of chatsToSeed) {
        chats.set(chat.id, seeded(chat))
        flags.set(chat.hermesSessionId, Boolean(chat.archived))
      }
    },
    flag(sessionId: string) {
      return flags.get(sessionId)
    },
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const at = url.indexOf("/api/plugins/gots")
      const path = at >= 0 ? url.slice(at + "/api/plugins/gots".length) : new URL(url).pathname
      const method = init?.method ?? "GET"
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
      if (method === "POST") posts.push(path)
      if (path === "/push/dismiss" && method === "POST") {
        dismisses.push(body as { session_id?: string })
        return json({})
      }
      if (path === "/info") return json({ features: options.features ?? FEATURES })
      if (/^\/sessions\/[^/]+\/close$/.test(path) && method === "POST")
        return json(options.close ?? { kept: [] })
      if (path === "/chats" && method === "POST") {
        for (const [id, incoming] of Object.entries((body.chats ?? {}) as Record<string, Rec>)) {
          const held = chats.get(id)
          if (!held || incoming.at > held.at) chats.set(id, incoming)
        }
        const out: Record<string, Rec> = {}
        for (const [id, rec] of chats) {
          let one = rec
          const value = rec.value
          const sid = value?.hermesSessionId
          if (value && typeof sid === "string" && flags.has(sid)) {
            const updated = withArchive(value, flags.get(sid) === true)
            if (!same(updated, value)) one = { ...rec, at: tick(rec.at), value: updated }
          }
          out[id] = one
        }
        return json({ object: "gots.chats", chats: out })
      }
      const single = /^\/chats\/([^/]+)\/archived$/.exec(path)
      if (single && method === "POST") {
        const id = decodeURIComponent(single[1])
        const archived = body.archived === true
        const rec = chats.get(id)
        const sid = rec?.value?.hermesSessionId
        if (!rec || typeof sid !== "string") return json({ error: "No such chat." }, 404)
        flags.set(sid, archived)
        chats.set(id, { ...rec, at: tick(rec.at), value: withArchive(rec.value ?? {}, archived) })
        return json({ object: "gots.chat.archived", archived, host: true })
      }
      if (path === "/batch" && method === "POST") {
        const id = String(body.id ?? "")
        const rows = (body.rows ?? []) as { id: string; kind: string; session?: string }[]
        const done = {
          object: "gots.batch",
          id,
          verb: body.verb,
          total: rows.length,
          done: rows.length,
          refused: refusedOf(rows),
          started_at: Date.now(),
          ended_at: Date.now(),
        }
        if (options.batchDelayed) {
          batches.set(id, { state: "running", rows })
          return json({ ...done, state: "running", done: 0, ended_at: null }, 202)
        }
        archiveRows(rows)
        return json({ ...done, state: "done" }, 202)
      }
      const read = /^\/batch\/([^/]+)$/.exec(path)
      if (read && method === "GET") {
        const id = decodeURIComponent(read[1])
        const held = batches.get(id)
        if (!held) return json({ object: "gots.batch", id, state: "none" })
        archiveRows(held.rows)
        batches.delete(id)
        return json({
          object: "gots.batch",
          id,
          state: "done",
          total: held.rows.length,
          done: held.rows.length,
          refused: refusedOf(held.rows),
        })
      }
      if (path === "/reads") return json({ object: "gots.reads", reads: {} })
      if (path.length && !path.startsWith("/api/")) return json({})
      if (path.startsWith("/api/")) return json({})
      return json({})
    }) as typeof fetch,
  }
}

let hostNo = 0

async function withHost(
  server: ReturnType<typeof host>,
  seed: Conversation[],
  run: (bot: Profile) => Promise<void>,
  { onHost = true }: { onHost?: boolean } = {},
) {
  const real = globalThis.fetch
  hostNo += 1
  const bot = profile("p1", `archive-host-${hostNo}`)
  if (onHost) server.seed(...seed)
  globalThis.fetch = server.fetch
  try {
    await db.conversations.clear()
    await db.profiles.clear()
    await db.tombstones.clear()
    await db.profiles.put(bot)
    await db.conversations.bulkPut(seed)
    await run(bot)
  } finally {
    globalThis.fetch = real
    await db.conversations.clear()
    await db.profiles.clear()
    await db.tombstones.clear()
  }
}

for (const kind of ["session", "chat"] as const) {
  test(`archiving a ${kind} keeps it archived after the host's merge answers`, async () => {
    const chat = conversation(
      kind === "session" ? "run" : "c1",
      kind === "session" ? { projectId: "gots" } : {},
    )
    const server = host()
    await withHost(server, [chat], async (bot) => {
      await archiveThreads(bot, [chat.id], true)
      const row = await db.conversations.get(chat.id)
      assert.equal(row?.archived, true, "the row stays archived on this device")
      assert.equal(server.flag(chat.hermesSessionId), true, "and the host has Hermes's flag")
    })
  })

  test(`unarchiving a ${kind} keeps it unarchived after the host's merge answers`, async () => {
    const chat = conversation(kind === "session" ? "run" : "c1", {
      ...(kind === "session" ? { projectId: "gots" } : {}),
      archived: true,
      archivedAt: T - 3_600_000,
    })
    const server = host()
    await withHost(server, [chat], async (bot) => {
      await archiveThreads(bot, [chat.id], false)
      const row = await db.conversations.get(chat.id)
      assert.equal(Boolean(row?.archived), false, "the row stays unarchived on this device")
      assert.equal(server.flag(chat.hermesSessionId), false, "and the host cleared Hermes's flag")
    })
  })
}

test("archiving a chat the host has not seen yet merges it and lands the flag", async () => {
  const chat = conversation("fresh", { title: "Just started" })
  const server = host()
  await withHost(
    server,
    [chat],
    async (bot) => {
      const said = await archiveThreads(bot, [chat.id], true)
      assert.equal(said, undefined, "archiving says nothing on success")
      const row = await db.conversations.get(chat.id)
      assert.equal(row?.archived, true, "the row stays archived on this device")
      assert.equal(server.flag(chat.hermesSessionId), true, "and the host has Hermes's flag")
    },
    { onHost: false },
  )
})

test("archiving a selection through the batch waits for the host and keeps every row archived", async () => {
  const one = conversation("c1", { title: "First" })
  const two = conversation("c2", { title: "Second" })
  const server = host({ batchDelayed: true })
  await withHost(server, [one, two], async (bot) => {
    await archiveThreads(bot, [one.id, two.id], true)
    const rows = await db.conversations.bulkGet([one.id, two.id])
    assert.deepEqual(
      rows.map((row) => row?.archived),
      [true, true],
      "both rows stay archived on this device",
    )
    assert.equal(server.flag(one.hermesSessionId), true, "and both carry Hermes's flag")
    assert.equal(server.flag(two.hermesSessionId), true)
    assert.ok(server.posts.includes("/batch"), "the selection went through the batch route")
  })
})

test("a row the batch refuses is said and keeps the host's flag", async () => {
  const one = conversation("c1", { title: "First" })
  const two = conversation("c2", { title: "Second" })
  const server = host({ batchDelayed: true, refuse: [two.id] })
  await withHost(server, [one, two], async (bot) => {
    const said = await archiveThreads(bot, [one.id, two.id], true)
    assert.ok(said, "the refusal is said")
    const rows = await db.conversations.bulkGet([one.id, two.id])
    assert.equal(rows[0]?.archived, true, "the row the host took stays archived")
    assert.equal(Boolean(rows[1]?.archived), false, "the refused row takes its host flag back")
    assert.equal(server.flag(two.hermesSessionId), false)
  })
})

test("a session whose close the host reports failed is not archived on an older plugin", async () => {
  const chat = conversation("run", { projectId: "gots" })
  const server = host({
    features: FEATURES.filter((feature) => feature !== "batch" && feature !== "closes"),
    close: { error: "The worktree is busy.", kept: [] },
  })
  await withHost(server, [chat], async (bot) => {
    const said = await archiveThreads(bot, [chat.id], true)
    assert.ok(said, "the failed close is said")
    assert.equal(server.flag(chat.hermesSessionId), false, "the host's flag was never written")
    const row = await db.conversations.get(chat.id)
    assert.equal(Boolean(row?.archived), false, "and the row is back in the list")
  })
})

test("a failed close leaves the marks alone on a plugin without the archive flag", async () => {
  const chat = conversation("run", { projectId: "gots", pinned: true, pinnedAt: T - 5_000 })
  const server = host({
    features: FEATURES.filter((f) => !["batch", "closes", "session_archive"].includes(f)),
    close: { error: "The worktree is busy.", kept: [] },
  })
  await withHost(server, [chat], async (bot) => {
    assert.ok(await archiveThreads(bot, [chat.id], true), "the failed close is said")
    const row = await db.conversations.get(chat.id)
    assert.equal(Boolean(row?.archived), false, "the row is not archived")
    assert.equal(row?.pinned, true, "and keeps its pin")
  })
})

/** Lets a browser dismissal reach the account through a registered service worker. */
async function withServiceWorker(run: () => Promise<void>) {
  const had = Object.getOwnPropertyDescriptor(navigator, "serviceWorker")
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { getRegistration: async () => ({ getNotifications: async () => [] }) },
  })
  try {
    await run()
  } finally {
    if (had) Object.defineProperty(navigator, "serviceWorker", had)
    else delete (navigator as unknown as { serviceWorker?: unknown }).serviceWorker
  }
}

async function waitFor(ok: () => boolean, words: string) {
  for (let i = 0; i < 100 && !ok(); i += 1) await new Promise((resolve) => setTimeout(resolve, 10))
  assert.ok(ok(), words)
}

test("archive and resolve dismiss pushes for the thread", async () => {
  const chat = conversation("dismiss-chat", {
    title: "Settled chat",
    hermesSessionId: "s-dismiss-chat",
  })
  const session = conversation("dismiss-session", {
    title: "Settled session",
    hermesSessionId: "s-dismiss-session",
    projectId: "gots",
  })
  const server = host()
  await withServiceWorker(async () => {
    await withHost(server, [chat, session], async (bot) => {
      await archiveThreads(bot, [chat.id], true)
      await waitFor(
        () => server.dismisses.some((d) => d.session_id === chat.hermesSessionId),
        "archiving tells every device to dismiss the chat's pushes",
      )
      await resolveThreads([session.id])
      await waitFor(
        () => server.dismisses.some((d) => d.session_id === session.hermesSessionId),
        "resolving tells every device to dismiss the session's pushes",
      )
    })
  })
  assert.deepEqual(
    server.dismisses.map((d) => d.session_id).sort(),
    [chat.hermesSessionId, session.hermesSessionId].sort(),
    "one dismissal names each settled thread's session",
  )
})

test("unarchive and reopen dismiss nothing", async () => {
  const chat = conversation("keep-chat", {
    title: "Archived chat",
    hermesSessionId: "s-keep-chat",
    archived: true,
    archivedAt: T - 3_600_000,
  })
  const session = conversation("keep-session", {
    title: "Resolved session",
    hermesSessionId: "s-keep-session",
    projectId: "gots",
    resolvedAt: T - 3_600_000,
  })
  const server = host()
  await withServiceWorker(async () => {
    await withHost(server, [chat, session], async (bot) => {
      await archiveThreads(bot, [chat.id], false)
      await reopenThread(session.id)
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
  })
  assert.deepEqual(server.dismisses, [], "bringing a thread back leaves its notifications alone")
})
