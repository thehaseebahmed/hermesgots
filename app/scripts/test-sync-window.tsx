/**
 * A device that has just signed in to an account with years of code sessions: the merge writes the
 * newest sessions first and holds the ones older than a month until the reader asks for them.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { db } from "@/lib/db"
import { syncChatsOf, useSyncState } from "@/lib/sync"
import { botProfile, json, mount, seedSettings } from "./component-kit.tsx"

const DAY = 86_400_000
const bot = botProfile("sync-window", { id: "bot-window", name: "Windowed" })
const now = Date.now()

/** What the sync says it is holding, as the screen that offers the press reads it. */
function HeldProbe() {
  const { heldChats } = useSyncState()
  return <span data-slot="held">{JSON.stringify(heldChats)}</span>
}

/** The host's chat store, as its own table answers it: insertion order, the oldest session first. */
const store: Record<string, { at: number; value: Record<string, unknown> }> = {}

function session(id: string, daysAgo: number) {
  const at = now - daysAgo * DAY
  store[id] = {
    at,
    value: {
      title: `Session ${id}`,
      hermesSessionId: `${id}-hermes`,
      projectId: "p-1",
      createdAt: at,
      updatedAt: at,
    },
  }
}

session("four-hundred-days", 400)
session("sixty-days", 60)
session("twenty-days", 20)
session("two-days", 2)

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input))
  if (url.pathname.endsWith("/plugins/gots/info")) return json({ name: "gots", features: [] })
  if (url.pathname.endsWith("/plugins/gots/chats")) {
    const sent = JSON.parse(String(init?.body ?? "{}")) as { chats?: Record<string, unknown> }
    return json({ object: "gots.chats", chats: { ...sent.chats, ...store } })
  }
  return json({})
}) as typeof fetch

test("a device signing in writes its newest sessions first and holds the older ones back", async () => {
  await seedSettings({ developer: true, activeProfileId: bot.id })
  await db.profiles.clear()
  await db.profiles.put(bot)
  await db.conversations.clear()
  // The order the rows arrive in, as the list watching the store would see them.
  const written: string[] = []
  db.conversations.hook("creating", (key) => written.push(String(key)))

  await syncChatsOf([bot.id])

  const landed = (await db.conversations.toArray()).map((c) => c.id).sort()
  assert.deepEqual(
    landed,
    ["twenty-days", "two-days"],
    "only the month's sessions are on the device",
  )
  assert.equal(written[0], "two-days", "and the newest session is the first one written")
  // The screen offers the press off this count rather than off the rows it has: it is what says the
  // host still holds two sessions, without asking the host again.
  await mount(<HeldProbe />, async () => {
    const held = JSON.parse(
      document.querySelector("[data-slot=held]")?.textContent ?? "{}",
    ) as Record<string, number>
    assert.equal(held[bot.id], 2, "the sync names the two sessions it held back, for this bot")
  })
})
