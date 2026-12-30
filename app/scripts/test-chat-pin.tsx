/**
 * A chat's pin is Hermes's own: the pin switch asks the bot to set the session's pin flag, and the
 * row is written here at once so the screen does not wait for a merge (ADR 0204).
 *
 * The flag is what spares the chat from Hermes's idle auto-archive sweep — the sweep knows nothing of
 * the app's own record — and what stands it at the top of `hermes sessions list`. A bot whose plugin
 * advertises `session_pin` is told; a plugin from before it leaves the device's own pin, exactly as
 * every device pinned before the route existed. A room is not this: its pin is the reader's own mark
 * on the room's record (ADR 0157), and no session flag is written for it.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { setPinned } from "@/lib/chat-marks"
import { db, type Conversation } from "@/lib/db"

import { botProfile, json, seedSettings } from "./component-kit.tsx"

const CHAT = "c-pin"
const SESSION = "c-session"

/** What the bot's plugin advertises, and whether Hermes's own session took the flag. */
let features: string[] = ["chats"]
let host = true
/** Whether the host refuses the write — Main is the one chat it will not pin (409). */
let refuse = false
/** Every request that reached the pin route, so a case can hold the wire to what it did. */
let posts: { path: string; body?: { pinned?: boolean } }[] = []

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input))
  const body = init?.body ? JSON.parse(String(init.body)) : undefined
  if (url.pathname.endsWith("/plugins/gots/info")) return json({ features })
  if (url.pathname.includes("/plugins/gots/chats/") && url.pathname.endsWith("/pinned")) {
    posts.push({ path: url.pathname, body })
    if (refuse)
      return new Response(JSON.stringify({ error: { message: "Main can't be pinned." } }), {
        status: 409,
        headers: { "Content-Type": "application/json" },
      })
    return json({ object: "gots.chat.pinned", pinned: body?.pinned === true, host })
  }
  return json({})
}) as typeof fetch

async function seed(
  name: string,
  patch: Partial<Conversation> = {},
  advertised: string[] = ["chats", "session_pin"],
) {
  const bot = botProfile(name, { id: `bot-${name}`, name: "Pinner" })
  features = advertised
  host = true
  refuse = false
  posts = []
  localStorage.clear()
  await seedSettings({ developer: true, activeProfileId: bot.id })
  await db.profiles.clear()
  await db.profiles.put(bot)
  await db.messages.clear()
  await db.conversations.clear()
  await db.conversations.put({
    id: CHAT,
    profileId: bot.id,
    title: "A chat of the bot's",
    hermesSessionId: SESSION,
    createdAt: 10,
    updatedAt: 11,
    changedAt: 11,
    ...patch,
  } as Conversation)
  return bot
}

test("the pin switch tells Hermes, and the row here lands at once", async () => {
  await seed("pin-posts")
  assert.equal(await setPinned(CHAT, true), true)
  assert.deepEqual(
    posts,
    [{ path: `/api/plugins/gots/chats/${CHAT}/pinned`, body: { pinned: true } }],
    "the chat's own id, and the flag it is being given",
  )
  const row = await db.conversations.get(CHAT)
  assert.equal(row?.pinned, true, "the row written here, without waiting for a merge")
  assert.equal(typeof row?.pinnedAt, "number", "and the clock its place in the pinned group is read by")
})

test("unpinning asks the host to take the flag off too", async () => {
  await seed("pin-back", { pinned: true, pinnedAt: 5 })
  assert.equal(await setPinned(CHAT, false), true)
  assert.deepEqual(posts.map((one) => one.body), [{ pinned: false }])
  const row = await db.conversations.get(CHAT)
  assert.equal(row?.pinned, undefined, "the pin comes off the row")
  assert.equal(row?.pinnedAt, undefined, "and its clock with it")
})

test("a plugin from before session_pin pins on this device alone", async () => {
  await seed("pin-old", {}, ["chats"])
  assert.equal(await setPinned(CHAT, true), true)
  assert.deepEqual(posts, [], "a host that can't take the flag is not asked for it")
  assert.equal((await db.conversations.get(CHAT))?.pinned, true, "and the pin still stands here")
})

test("a host whose store can't hold the flag still leaves the chat pinned here", async () => {
  await seed("pin-hostless")
  host = false
  assert.equal(await setPinned(CHAT, true), true)
  assert.equal(posts.length, 1, "the ask was made")
  assert.equal((await db.conversations.get(CHAT))?.pinned, true, "the device keeps its own pin")
})

test("a host that refuses the flag takes the pin back off, and the press may be made again", async () => {
  await seed("pin-refused")
  refuse = true
  assert.equal(await setPinned(CHAT, true), false, "the refusal is the answer")
  assert.equal((await db.conversations.get(CHAT))?.pinned, undefined, "nothing is pinned here either")
  refuse = false
  assert.equal(await setPinned(CHAT, true), true, "and a second press is accepted")
  assert.equal(posts.length, 2)
})

test("a room's pin is still the reader's own mark, and no session flag is written", async () => {
  const room = "room-pin"
  const bot = await seed("pin-room")
  await db.conversations.put({
    id: room,
    profileId: bot.id,
    title: "A room",
    createdAt: 10,
    updatedAt: 11,
    changedAt: 11,
    room: { id: room, members: [{ memberId: "m1", profile: "default", handle: "hermes" }] },
  } as Conversation)
  assert.equal(await setPinned(room, true), true)
  assert.equal((await db.conversations.get(room))?.pinned, true, "the room's own mark")
  assert.deepEqual(posts, [], "a room has no session of its own to pin (ADR 0157)")
})
