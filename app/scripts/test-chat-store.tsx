/**
 * The chat store (ADR 0292): the version-10 upgrade adds the transcript tables without moving what
 * the device already holds, a session keeps its rows and sidecars, and every chat removal path
 * clears the session's kept copy.
 */
import assert from "node:assert/strict"
import test from "node:test"
import Dexie from "dexie"

const HOST = "https://store.example:8642"
const BASE = `${HOST}/v1`

const AGENT = { id: "a1", goal: "Check the logs", started_at: 1, status: "running" }

async function openStore() {
  await Dexie.delete("gots-next")
  const legacy = new Dexie("gots-next")
  legacy.version(1).stores({ settings: "key" })
  legacy.version(2).stores({
    settings: "key",
    profiles: "id, hostId",
    conversations: "id, profileId, hermesSessionId",
    vault: "id",
    tombstones: "id",
  })
  legacy.version(3).stores({
    conversations: "id, profileId, hermesSessionId, [profileId+updatedAt]",
  })
  legacy.version(4).stores({ meetingRecordings: "id, profileId" })
  legacy.version(5).stores({ missionShares: "id, missionId, profileId" })
  legacy.version(6).stores({ meetingChunks: "[recordingId+index], recordingId" })
  legacy.version(7).stores({ mediaCache: "key, at" })
  legacy.version(8).stores({
    conversations: "id, profileId, hermesSessionId, [profileId+updatedAt], _isRoom, _pinned",
  })
  legacy.version(9).stores({
    hostAnswers: "key, host, usedAt, [host+kind]",
  })

  const now = Date.now()
  await legacy.table("settings").put({ key: "theme", value: "dark" })
  await legacy.table("profiles").put({
    id: "bot1",
    name: "Hermes",
    baseUrl: BASE,
    apiKey: "k",
    model: "hermes-agent",
    botId: "bubble",
    createdAt: now,
    updatedAt: now,
  })
  await legacy.table("conversations").put({
    id: "chat1",
    profileId: "bot1",
    hermesSessionId: "s-chat1",
    title: "Kept chat",
    createdAt: now,
    updatedAt: now,
    changedAt: now,
  })
  legacy.close()

  const { db } = await import("@/lib/db")
  return { db }
}

let opening: ReturnType<typeof openStore> | undefined
const opened = () => (opening ??= openStore())

async function clean(db: Awaited<ReturnType<typeof openStore>>["db"]) {
  await db.conversations.clear()
  await db.profiles.clear()
  await db.sessionRows.clear()
  await db.sessionStates.clear()
  await db.tombstones.clear()
}

const row = (id: number) => ({ id, role: id % 2 ? "user" : "assistant", content: `row ${id}` })

async function seedSession(
  db: Awaited<ReturnType<typeof openStore>>["db"],
  { profileId = "p1", chatId = "c1", session = "s-c1" } = {},
) {
  const profile = {
    id: profileId,
    name: "Hermes",
    baseUrl: BASE,
    apiKey: "k",
    model: "",
    botId: profileId,
    createdAt: 1,
    updatedAt: 1,
  }
  await db.profiles.put(profile)
  await db.conversations.put({
    id: chatId,
    profileId,
    hermesSessionId: session,
    title: "Chat",
    createdAt: 1,
    updatedAt: 1,
    changedAt: 1,
  })
  await db.sessionRows.put({ session, set: "live", id: 1, pos: 0, row: row(1) })
  await db.sessionStates.put({ session, agents: [AGENT] })
  return profile
}

test("the version-10 upgrade adds the transcript tables and keeps stored rows", async () => {
  const { db } = await opened()
  assert.ok(db.verno >= 10, `the store is at version ${db.verno}`)
  assert.equal((await db.settings.get("theme"))?.value, "dark")
  assert.equal((await db.profiles.get("bot1"))?.name, "Hermes")
  assert.equal((await db.conversations.get("chat1"))?.title, "Kept chat")
  assert.equal(await db.sessionRows.count(), 0, "the new rows table starts empty")
  assert.equal(await db.sessionStates.count(), 0, "the new states table starts empty")
})

test("the chat store keeps a session's rows and sidecars", async () => {
  const { db } = await opened()
  await clean(db)
  const { SessionCopy } = await import("@/chat-next/session-store")
  const { initial } = await import("@/chat-next/state")
  const copy = new SessionCopy("s-store")
  const fresh = await copy.load()
  assert.equal(fresh.hasCopy, false, "an unopened session has no device copy")
  copy.confirm()

  const state = {
    ...initial,
    status: "ready",
    rows: [row(1), row(2)],
    partial: true,
    agents: [AGENT],
  } as Parameters<typeof copy.keep>[0]
  copy.keep(state)
  await copy.settled()

  const loaded = await new SessionCopy("s-store").load()
  assert.equal(loaded.hasCopy, true)
  assert.deepEqual(
    loaded.state.rows.map((one) => one.id),
    [1, 2],
  )
  assert.deepEqual(loaded.state.agents, [AGENT])
  assert.equal(loaded.state.partial, true)

  // An older page read above the held rows keeps the rows below at their positions.
  const grown = { ...state, rows: [row(0), ...state.rows] } as typeof state
  copy.keep(grown)
  await copy.settled()
  const second = await new SessionCopy("s-store").load()
  assert.deepEqual(
    second.state.rows.map((one) => one.id),
    [0, 1, 2],
  )
})

test("a failed turn's detail persists beside the old build's plain failure words", async () => {
  const { db } = await opened()
  await clean(db)
  const { SessionCopy } = await import("@/chat-next/session-store")
  const { initial } = await import("@/chat-next/state")
  const copy = new SessionCopy("s-fail")
  await copy.load()
  copy.confirm()
  const detail = {
    text: "429 from the provider",
    failureClass: "rate_limit",
    retryable: true,
    resetsAt: 1_800_000_720_000,
    attempts: 2,
  }
  const state = {
    ...initial,
    status: "ready",
    rows: [row(1), row(2)],
    failures: { "2": detail },
  } as Parameters<typeof copy.keep>[0]
  copy.keep(state)
  await copy.settled()

  const kept = await db.sessionStates.get("s-fail")
  assert.deepEqual(kept?.failures, { "2": "429 from the provider" }, "an older build reads plain words")
  assert.deepEqual(kept?.failureDetails, { "2": detail }, "this build keeps the typed fields")
  const loaded = await new SessionCopy("s-fail").load()
  assert.deepEqual(loaded.state.failures, { "2": detail })

  const older = { ...kept! }
  delete older.failureDetails
  await db.sessionStates.put(older)
  const fromOlder = await new SessionCopy("s-fail").load()
  assert.deepEqual(fromOlder.state.failures, { "2": { text: "429 from the provider" } })
})

test("deleting a chat removes its kept transcript", async () => {
  const { db } = await opened()
  await clean(db)
  await seedSession(db)
  const { dropChats } = await import("@/lib/chat-sync")
  await dropChats(["c1"])
  assert.equal(await db.conversations.get("c1"), undefined)
  assert.equal(await db.sessionRows.count(), 0)
  assert.equal(await db.sessionStates.get("s-c1"), undefined)
})

test("a chat deleted from the host's merged list removes its kept transcript", async () => {
  const { db } = await opened()
  await clean(db)
  await seedSession(db)
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes("/api/plugins/gots/info")) return new Response(JSON.stringify({ features: [] }))
    if (url.includes("/api/plugins/gots/chats"))
      return new Response(
        JSON.stringify({ chats: { c1: { at: 99, deleted: true } } }),
        { headers: { "Content-Type": "application/json" } },
      )
    return new Response(JSON.stringify({}))
  }) as typeof fetch
  try {
    const { syncChats } = await import("@/lib/chat-sync")
    await syncChats(["p1"])
    assert.equal(await db.conversations.get("c1"), undefined, "the merged list dropped the chat")
    assert.equal(await db.sessionRows.count(), 0, "and its kept rows")
    assert.equal(await db.sessionStates.get("s-c1"), undefined, "and its kept state")
  } finally {
    globalThis.fetch = realFetch
  }
})

test("removing a bot removes its chats' kept transcripts", async () => {
  const { db } = await opened()
  await clean(db)
  await seedSession(db)
  const { deleteProfile } = await import("@/lib/db")
  await deleteProfile("p1")
  assert.equal(await db.sessionRows.count(), 0)
  assert.equal(await db.sessionStates.get("s-c1"), undefined)
})

test("forgetting the device clears the kept transcripts", async () => {
  const { db } = await opened()
  await clean(db)
  await seedSession(db)
  const { clearDeviceData } = await import("@/lib/db")
  await clearDeviceData()
  assert.equal(await db.sessionRows.count(), 0)
  assert.equal(await db.sessionStates.count(), 0)
})
