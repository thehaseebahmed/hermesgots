/**
 * A sync in two parts, over a seeded device database with the HTTP boundary faked: the chat lists
 * merge whether Netlify is slow or away, the account documents are read only once they're stale, a
 * change made here still reaches them, and a bot the registry adds gets its chat list in the same
 * pass — while a bot that never answers can't hold the sync open.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { createRoot } from "react-dom/client"

import { db, type Profile } from "@/lib/db"
import { draftKey } from "@/lib/drafts"
import { acknowledgeRead, adoptReadState, readAt } from "@/lib/read-state"
import { startLive } from "@/lib/live"
import { forgetPluginAnswer } from "@/lib/hermes"
import {
  inboxPublic,
  signOut,
  startSync,
  setUpSync,
  syncNow,
  useSyncState,
  wakeSync,
} from "@/lib/sync"
import { fromBase64, toBase64 } from "@/lib/vault"
import { botProfile, json, seedSettings, settle, until } from "./component-kit.tsx"

const USER = "11111111-2222-4333-8444-555555555555"
const HOST = "sync-host"
const BASE = `http://${HOST}.test/v1`
const REGISTRY_BOT = "bot-registered"

/** How the sync function answers: at once, slowly, or never well. */
type Netlify = "fast" | "slow" | "down"

const netlify = { mode: "fast" as Netlify, calls: [] as string[] }
/** What each bot's host answers, and what it was asked. */
const hosts = new Map<
  string,
  {
    chats: number
    reachable: boolean
    /** The features that host's plugin advertises in `info`. */
    features: string[]
    /** The read statuses it keeps, and every batch it was sent. */
    reads: Record<string, number>
    readPosts: Record<string, number>[]
    /** The frames its stream sends when the app connects to it. */
    events: [string, unknown][]
  }
>()
/** Records the fake plugin answers with beside this device's own, as another device's would look. */
const incoming = new Map<string, unknown>()
/** The bots the registry holds, as the sealed records a plugin checks in. */
let registry: Record<string, unknown> = {}

function host(name: string) {
  const held = hosts.get(name) ?? {
    chats: 0,
    reachable: true,
    features: ["draft_text"],
    reads: {},
    readPosts: [],
    events: [],
  }
  hosts.set(name, held)
  return held
}

// The account's sync function: one document per name, written over the etag it was read at.
const docs = new Map<string, { data: unknown; etag: string }>()
let etag = 0

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

/**
 * Waits for the sync to go quiet: a whole debounce's length with no bot's chat list asked for. A
 * pass another case's writes scheduled fires into the next one's window otherwise, and a case about
 * what a change schedules cannot tell that pass from its own.
 */
async function quiet() {
  for (let attempt = 0; attempt < 6; attempt++) {
    const seen = host(HOST).chats
    await sleep(1_800)
    if (host(HOST).chats === seen) return
  }
}

/** A host that never answers: the read runs out its own timeout, as it does on a phone. */
function neverAnswers(signal?: AbortSignal | null) {
  return new Promise<Response>((_, reject) => {
    const keep = setInterval(() => undefined, 1_000)
    const timeout = (error: Error) => {
      clearInterval(keep)
      clearTimeout(giveUp)
      reject(error)
    }
    const giveUp = setTimeout(() => timeout(new DOMException("timeout", "TimeoutError")), 20_000)
    signal?.addEventListener("abort", () => timeout(new DOMException("timeout", "TimeoutError")))
  })
}

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  // The sync function's URL is relative, as a browser resolves it against the page.
  const raw = input instanceof Request ? input.url : String(input)
  const url = new URL(raw, "http://localhost:3000")
  const method = init?.method ?? "GET"
  const body = init?.body ? JSON.parse(String(init.body)) : undefined

  if (url.pathname.startsWith("/.netlify/identity/")) {
    if (url.pathname.endsWith("/settings"))
      return json({ external: { github: true }, autoconfirm: false, disable_signup: false })
    if (url.pathname.endsWith("/user"))
      return json({
        id: USER,
        email: "tester@example.com",
        user_metadata: {},
        app_metadata: {},
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      })
    return json({}, 404)
  }

  if (url.pathname === "/.netlify/functions/registry") return json({ bots: registry })

  // The account a sign-in belongs to: here this identity's own (`netlify/lib/accounts.ts`).
  if (url.pathname === "/.netlify/functions/account") return json({ owner: USER })

  if (url.pathname === "/.netlify/functions/sync") {
    const doc = url.searchParams.get("doc") ?? ""
    netlify.calls.push(`${method} ${doc}`)
    if (netlify.mode === "down") return json({ error: "Netlify is having a day" }, 500)
    if (netlify.mode === "slow") await sleep(5_000)
    if (method === "PUT") {
      if (body.etag && body.etag !== docs.get(doc)?.etag) return json({}, 412)
      docs.set(doc, { data: body.data, etag: `e${++etag}` })
      return json({ ok: true })
    }
    if (method === "DELETE") {
      docs.delete(doc)
      return json({ ok: true })
    }
    const held = docs.get(doc)
    return held ? json(held) : json({}, 404)
  }

  const fake = host(url.host.split(".")[0])
  if (fake.reachable) {
    if (url.pathname.endsWith("/capabilities"))
      return json({ features: { run_submission: true, run_events_sse: true } })
    if (url.pathname.endsWith("/plugins/gots/info")) return json({ features: fake.features })
    if (url.pathname.endsWith("/plugins/gots/events")) return streamed(fake.events)
    if (url.pathname.endsWith("/plugins/gots/reads")) {
      if (method !== "POST") return json({ object: "gots.reads", reads: fake.reads })
      const sent = (body?.reads ?? {}) as Record<string, number>
      fake.readPosts.push(sent)
      // Forward-only, as the host's own table is: the later moment of each stands.
      for (const [id, at] of Object.entries(sent)) fake.reads[id] = Math.max(fake.reads[id] ?? 0, at)
      return json({ object: "gots.reads", reads: fake.reads })
    }
    if (url.pathname.endsWith("/plugins/gots/chats")) {
      fake.chats += 1
      return json({
        object: "gots.chats",
        chats: { ...(body?.chats ?? {}), ...Object.fromEntries(incoming) },
      })
    }
    return json({})
  }
  return neverAnswers(init?.signal)
}) as typeof fetch

/** One stream of server-sent frames, and then a quiet one the read waits on. */
function streamed(frames: [string, unknown][]) {
  const encoder = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const [event, data] of frames)
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
    },
  })
  return new Response(body, { headers: { "content-type": "text/event-stream" } })
}

/** A signed-in account: the session Identity's user read is asked for, from the page's cookie. */
function signIn() {
  const exp = Math.floor(Date.now() / 1000) + 3_600
  const payload = Buffer.from(JSON.stringify({ sub: USER, exp })).toString("base64url")
  document.cookie = `nf_jwt=h.${payload}.s`
}

/**
 * Seals a bot record to the account's inbox, as a plugin does when it checks in: ECDH to the
 * inbox's public key, then AES-GCM over the record.
 */
async function sealToInbox(publicKey: string, value: unknown, aad: string) {
  const encoder = new TextEncoder()
  const inbox = await crypto.subtle.importKey(
    "spki",
    fromBase64(publicKey),
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  )
  const ephemeral = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ])
  const epk = new Uint8Array(await crypto.subtle.exportKey("raw", ephemeral.publicKey))
  const shared = await crypto.subtle.deriveBits(
    { name: "ECDH", public: inbox },
    ephemeral.privateKey,
    256,
  )
  const material = await crypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"])
  const key = await crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: epk, info: encoder.encode("gots-inbox-v1") },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"],
  )
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(aad) },
    key,
    encoder.encode(JSON.stringify(value)),
  )
  return { v: 1, epk: toBase64(epk), iv: toBase64(iv), ct: toBase64(ct) }
}

/** The sync's own state, as a screen reads it. */
function SyncProbe() {
  const state = useSyncState()
  return (
    <span id="sync-state">
      {JSON.stringify({
        error: state.error,
        syncingChats: state.syncingChats,
        syncingAccount: state.syncingAccount,
        chatStores: state.chatStores,
      })}
    </span>
  )
}

const bot: Profile = botProfile(HOST, { id: "bot-1", name: "A bot", baseUrl: BASE })

let ready = false

/** A signed-in device with a vault of its own and one bot, with the sync's state on screen. */
async function device() {
  if (ready) return
  ready = true
  signIn()
  await seedSettings({ onboarded: true })
  await db.profiles.clear()
  await db.profiles.put(bot)
  await db.conversations.clear()
  const holder = document.createElement("div")
  document.body.append(holder)
  await act(async () => createRoot(holder).render(<SyncProbe />))
  await startSync()
  await settle()
  await (await setUpSync()).confirm()
  await settle()
  await until(
    async () => !syncState().syncingAccount && !syncState().syncingChats,
    "the setup's own sync to finish",
  )
}

function syncState() {
  const text = document.getElementById("sync-state")?.textContent
  assert.ok(text, "the sync's state is on screen")
  return JSON.parse(text) as {
    error?: string
    syncingChats: boolean
    syncingAccount: boolean
    chatStores: Record<string, string>
  }
}

test.after(async () => {
  // Ends Identity's session, and with it the refresh timer that would otherwise hold the process.
  await signOut()
})

test("a wake inside the documents' freshness merges the chat lists alone", async () => {
  await device()
  // The setup's own sync read and wrote them, so this return is well inside the minute.
  const before = netlify.calls.length
  host(HOST).chats = 0
  await wakeSync()
  await settle()
  assert.deepEqual(netlify.calls.slice(before), [], "a return makes no Netlify request")
  assert.equal(host(HOST).chats, 1, "and still merges the bot's chat list")
})

test("a change made here reads the documents however recent the last read was", async () => {
  await device()
  const before = netlify.calls.length
  host(HOST).chats = 0
  await syncNow()
  await settle()
  const calls = netlify.calls.slice(before)
  assert.ok(calls.includes("GET bots"), "a whole sync ignores the throttle")
  assert.equal(host(HOST).chats, 1, "and merges the chat list beside it")
})

test("a pass asks for no bot's old chat document", async () => {
  await device()
  host(HOST).chats = 0
  // Every request the sync function answers is recorded, so a name the pass no longer asks for
  // leaves no call of its own behind.
  netlify.calls.length = 0
  await syncNow()
  await settle()
  assert.equal(host(HOST).chats, 1, "the pass merged the bot's chat list")
  assert.deepEqual(
    netlify.calls.filter((call) => call.startsWith("GET chats/")),
    [],
    "and asked for no bot's old chat document",
  )
})

test("a read no host here can place stays on this device, and asks nothing of anyone", async () => {
  await device()
  await quiet()
  const before = netlify.calls.length
  host(HOST).chats = 0
  host(HOST).readPosts.length = 0
  // An item this device holds no row for: there is no bot to send it to, and no document carries it
  // either — the status is this device's alone (ADR 0254).
  acknowledgeRead("a-read-item", Date.now())
  await sleep(2_500)
  assert.ok(readAt("a-read-item"), "the status is this device's")
  assert.deepEqual(
    netlify.calls.slice(before).filter((call) => call === "PUT reads"),
    [],
    "no read document was written",
  )
  assert.deepEqual(host(HOST).readPosts, [], "and no host was asked for anything")
  assert.equal(host(HOST).chats, 0, "while no bot's chat list merged for a read")
})

test("a renamed bot still pushes the bots document, throttle or no throttle", async () => {
  await device()
  const before = netlify.calls.length
  // The fingerprint's subscriber waits out the composer's own debounce before it asks.
  await db.profiles.update(bot.id, { name: "Renamed", updatedAt: Date.now() })
  await until(
    async () => netlify.calls.slice(before).includes("PUT bots"),
    "the bots document's PUT",
    4_000,
  )
  assert.ok(
    netlify.calls.slice(before).includes("PUT bots"),
    "the rename reached the account's bots document",
  )
  assert.equal((await db.profiles.get(bot.id))?.name, "Renamed")
})

test("a mission's links travel in the shares document, a deletion with them, a lapsed one not", async () => {
  await device()
  const now = Date.now()
  const link = (id: string, expiresAt: number) => ({
    id,
    missionId: "r_1",
    profileId: bot.id,
    link: `https://share.hermesgots.dev/r/${id}#key-${id}`,
    deleteToken: `token-${id}`,
    createdAt: now,
    expiresAt,
    updatedAt: now,
  })
  await db.missionShares.clear()
  await db.missionShares.bulkPut([link("live", now + 86_400_000), link("gone", now + 86_400_000)])
  const before = netlify.calls.length
  await until(
    async () => netlify.calls.slice(before).includes("PUT shares"),
    "the shares document's PUT",
    4_000,
  )
  await quiet()

  // Another device: it holds none of the links, and the document brings them, key and token alike.
  await db.missionShares.clear()
  await syncNow()
  await settle()
  const live = await db.missionShares.get("live")
  assert.equal(live?.link, "https://share.hermesgots.dev/r/live#key-live")
  assert.equal(live?.deleteToken, "token-live")
  assert.equal(live?.deletedAt, undefined)

  // Taken down on that device, the link reaches the first one as a deletion, not a live link.
  await db.missionShares.update("gone", { deletedAt: now + 1, updatedAt: now + 1 })
  await syncNow()
  await settle()
  await db.missionShares.clear()
  await syncNow()
  await settle()
  assert.equal((await db.missionShares.get("gone"))?.deletedAt, now + 1)

  // A link that lapses is let go of on every device, and no device's pull brings it back.
  await db.missionShares.put(link("brief", Date.now() + 1_500))
  await syncNow()
  await settle()
  await sleep(1_600)
  await syncNow()
  await settle()
  assert.equal(await db.missionShares.get("brief"), undefined, "a lapsed row is let go of here")
  await db.missionShares.clear()
  await syncNow()
  await settle()
  assert.equal(await db.missionShares.get("brief"), undefined, "and no pull brings it back")
  await quiet()
})

test("a slow sync function doesn't hold the chat lists back", async () => {
  await device()
  netlify.mode = "slow"
  host(HOST).chats = 0
  try {
    // A whole sync, so the documents really are read: asked, not awaited, since the chat list has
    // to land while they're still out.
    const sync = syncNow()
    await sleep(1_500)
    assert.equal(host(HOST).chats, 1, "the chat list merged while Netlify still hadn't answered")
    assert.equal(syncState().syncingChats, false, "its lane has ended")
    assert.equal(syncState().syncingAccount, true, "while the documents' lane is still out")
    await sync
  } finally {
    netlify.mode = "fast"
  }
  assert.equal(host(HOST).chats, 1, "and only once")
})

test("a failing sync function still merges the chat lists, and reports the failure", async () => {
  await device()
  netlify.mode = "down"
  host(HOST).chats = 0
  try {
    await syncNow()
    await settle()
  } finally {
    netlify.mode = "fast"
  }
  assert.equal(host(HOST).chats, 1, "the chat list merged with Netlify away")
  assert.equal(syncState().error, "Netlify is having a day", "and its failure is reported")
})

test("a bot that never answers doesn't hold the sync open", async () => {
  await device()
  const dead: Profile = botProfile("dead-host", {
    id: "bot-dead",
    name: "Dead host",
    baseUrl: "http://dead-host.test/v1",
  })
  await db.profiles.put(dead)
  host("dead-host").reachable = false
  host(HOST).chats = 0
  try {
    const at = Date.now()
    await syncNow()
    const took = Date.now() - at
    assert.ok(took < 15_000, `the sync reported done in ${took}ms, not after a read timeout`)
    assert.ok(host(HOST).chats >= 1, "the bot that answered still merged")
    assert.equal(syncState().chatStores[dead.id], undefined, "the dead bot hasn't answered yet")
    assert.equal(syncState().syncingChats, false, "the chat lists stopped merging with them")
    assert.equal(syncState().syncingAccount, false, "and the documents' lane ended too")
  } finally {
    // The shared device is left as it was found: a bot that never answers can't be in every test.
    await db.profiles.delete(dead.id)
    hosts.delete("dead-host")
  }
})

test("a bot the registry adds is merged in the same pass", async () => {
  await device()
  const publicKey = inboxPublic()
  assert.ok(publicKey, "the account has an inbox key")
  registry = {
    [REGISTRY_BOT]: {
      hostId: "host-1",
      keyId: (await db.vault.get("inbox"))?.keyId,
      sealed: await sealToInbox(
        publicKey!,
        { name: "Registered", profile: "default", baseUrl: "http://registered.test", apiKey: "k" },
        `gots:${USER}:bot:${REGISTRY_BOT}`,
      ),
      enabled: true,
    },
  }
  host("registered").chats = 0
  await syncNow()
  await settle()
  assert.ok(await db.profiles.get(REGISTRY_BOT), "the bot is on the device")
  assert.ok(host("registered").chats >= 1, "and its chat list was merged")
  assert.equal(
    syncState().chatStores[REGISTRY_BOT],
    "plugin",
    "before the pass it landed in reported done",
  )
})

test("a mode another device wrote is read the way this app reads one", async () => {
  await device()
  await db.conversations.clear()
  incoming.set("yolo-chat", { at: Date.now(), value: { title: "Yolo", mode: "yolo" } })
  incoming.set("theseus-chat", { at: Date.now(), value: { title: "Old", mode: "theseus" } })
  try {
    await syncNow()
    await settle()
    assert.equal(
      (await db.conversations.get("yolo-chat"))?.mode,
      "accept_edits",
      "a word nothing knows lands as the mode that grants nothing",
    )
    assert.equal(
      (await db.conversations.get("theseus-chat"))?.mode,
      "auto",
      "and the pre-0.42 name reads as Auto",
    )
  } finally {
    incoming.clear()
    await db.conversations.delete("yolo-chat")
    await db.conversations.delete("theseus-chat")
  }
})

test("a record's text with no saved draft is kept out of this device's row and drafts", async () => {
  await device()
  await db.conversations.clear()
  incoming.set("legacy-chat", {
    at: Date.now(),
    value: { title: "Legacy", hermesSessionId: "s-legacy", draftText: "half a thought" },
  })
  try {
    await syncNow()
    await settle()
    const row = await db.conversations.get("legacy-chat")
    assert.ok(row, "the record itself is taken")
    assert.equal(row?.draftText, undefined, "a live composer's text is not")
    assert.equal(
      await db.drafts.get(draftKey("legacy-chat")),
      undefined,
      "and is never adopted here",
    )
  } finally {
    incoming.clear()
    await db.conversations.delete("legacy-chat")
  }
})

test("a read reaches its item's host instead of the sync function", async () => {
  await device()
  await quiet()
  // This bot's plugin keeps read statuses, which the first ask — made before the row existed —
  // answered that it didn't. The answer is dropped so the host is asked again (ADR 0254).
  host(HOST).features = ["draft_text", "read_sync"]
  forgetPluginAnswer(bot)
  await db.conversations.put({
    id: "read-chat",
    profileId: bot.id,
    title: "A chat",
    hermesSessionId: "read-chat-hermes",
    createdAt: 1,
    updatedAt: 1,
    changedAt: 1,
  })
  host(HOST).readPosts.length = 0
  try {
    // A read of a chat this device holds, which its host keeps: it is batched for the request
    // rather than stamped into the account's `reads` document.
    acknowledgeRead("read-chat", 5_000)
    await until(async () => host(HOST).readPosts.length === 1, "the read's request", 15_000)
    assert.deepEqual(host(HOST).readPosts[0], { "read-chat": 5_000 }, "the moment travelled alone")
    assert.equal(readAt("read-chat"), 5_000, "while this device still draws its own dot from it")
    // A second read of the same chat, on a later moment, rides the next batch.
    acknowledgeRead("read-chat", 6_000)
    await until(async () => host(HOST).readPosts.length === 2, "the second read", 15_000)
    assert.deepEqual(host(HOST).reads, { "read-chat": 6_000 }, "the later moment is the one kept")
  } finally {
    host(HOST).features = ["draft_text"]
    host(HOST).reads = {}
    forgetPluginAnswer(bot)
    await db.conversations.delete("read-chat")
    await quiet()
  }
})

test("a bot whose plugin keeps no statuses keeps the read on this device", async () => {
  await device()
  await quiet()
  // A host from before the row: its plugin advertises no `read_sync`, so there is nowhere to send
  // the read and nothing else carries it (ADR 0254).
  host(HOST).features = ["draft_text"]
  forgetPluginAnswer(bot)
  await db.conversations.put({
    id: "old-chat",
    profileId: bot.id,
    title: "An older bot's chat",
    hermesSessionId: "old-chat-hermes",
    createdAt: 1,
    updatedAt: 1,
    changedAt: 1,
  })
  const before = netlify.calls.length
  host(HOST).readPosts.length = 0
  try {
    acknowledgeRead("old-chat", 4_000)
    await sleep(2_500)
    assert.equal(readAt("old-chat"), 4_000, "the status is this device's")
    assert.deepEqual(host(HOST).readPosts, [], "its host was asked for nothing")
    assert.deepEqual(
      netlify.calls.slice(before).filter((call) => call === "PUT reads"),
      [],
      "and no read document carried it",
    )
  } finally {
    await db.conversations.delete("old-chat")
    await quiet()
  }
})

test("a reads event on a bot's stream clears a dot from another device", async () => {
  await device()
  host(HOST).features = ["draft_text", "read_sync"]
  forgetPluginAnswer(bot)
  // What another device read, as the host holds it and its stream announces.
  host(HOST).reads = { "read-elsewhere": 9_000 }
  host(HOST).events = [
    ["hello", { cursor: 1 }],
    ["reads", { cursor: 2 }],
  ]
  try {
    startLive()
    await until(
      async () => readAt("read-elsewhere") === 9_000,
      "the read the stream reported",
      15_000,
    )
  } finally {
    host(HOST).reads = {}
    host(HOST).events = []
    host(HOST).features = ["draft_text"]
    forgetPluginAnswer(bot)
    await quiet()
  }
})

test("a pass gives a host the statuses this device already held", async () => {
  await device()
  await quiet()
  // A second bot whose plugin keeps statuses, so the seed is its own and no earlier case's.
  const keeper: Profile = botProfile("read-host", {
    id: "bot-read",
    name: "A reader",
    baseUrl: "http://read-host.test/v1",
  })
  host("read-host").features = ["draft_text", "read_sync"]
  await db.profiles.put(keeper)
  await db.conversations.put({
    id: "seed-chat",
    profileId: keeper.id,
    title: "A chat read before the upgrade",
    hermesSessionId: "seed-chat-hermes",
    createdAt: 1,
    updatedAt: 1,
    changedAt: 1,
  })
  // A status this device held while the account's document was the only carrier: no host has it,
  // and without the seed it would reach no other device at all.
  adoptReadState({ "seed-chat": 7_000 })
  host("read-host").readPosts.length = 0
  try {
    await syncNow()
    await settle()
    await until(
      async () => host("read-host").readPosts.some((batch) => batch["seed-chat"] === 7_000),
      "the statuses this device held",
      15_000,
    )
    assert.deepEqual(host("read-host").reads, { "seed-chat": 7_000 }, "and the host kept them")
  } finally {
    await db.conversations.delete("seed-chat")
    await db.profiles.delete(keeper.id)
    hosts.delete("read-host")
    await quiet()
  }
})
