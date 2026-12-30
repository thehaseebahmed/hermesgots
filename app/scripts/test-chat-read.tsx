/**
 * An open chat writes its own read point: opening a chat whose run already ended clears its dot,
 * and a run that ends while the chat stays open is read as it lands. A run that ends while its
 * chat is shut still dots the row.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes, useNavigate } from "react-router"

import { db, type Conversation, type Profile } from "@/lib/db"
import { refreshRuns } from "@/lib/live-runs"
import { BotHubScreen } from "@/screens/bot-hub"
import { click, find, mount, settle, until } from "./component-kit"

const T = Date.now()
const HOUR = 3_600_000

const profile: Profile = {
  id: "p1",
  name: "Hermes",
  baseUrl: "https://p1.invalid/v1",
  apiKey: "k",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
}

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  })

/** A host whose chats are asleep, with the moment each session's last run ended. */
function fakeHost(ended: { [session: string]: number }) {
  return (async (input: RequestInfo | URL) => {
    const url = String(input)
    const path = new URL(url).pathname
    if (path === "/api/jobs") return json({ jobs: [] })
    if (path.endsWith("/health")) return json({ ok: true })
    if (path.endsWith("/info")) return json({ features: ["read_sync"] })
    if (path.endsWith("/runs/live")) return json({ ended })
    if (path.endsWith("/agents")) return json({ agents: [] })
    if (path.includes("/messages?")) return json({ data: [] })
    if (path.endsWith("/reads")) return json({ reads: {} })
    return json({})
  }) as typeof fetch
}

const chat = (over: Partial<Conversation> = {}): Conversation => ({
  id: "side",
  profileId: "p1",
  hermesSessionId: "s-side",
  title: "side",
  createdAt: T - 3 * HOUR,
  updatedAt: T - 2 * HOUR,
  changedAt: T - 2 * HOUR,
  readAt: T - 2 * HOUR,
  ...over,
})

/** Goes to a path the way a screen's own link does. */
function Go({ to }: { to: string }) {
  const navigate = useNavigate()
  return (
    <button type="button" data-go={to} onClick={() => navigate(to)}>
      go
    </button>
  )
}

async function seed(over: Partial<Conversation> = {}) {
  await db.profiles.clear()
  await db.conversations.clear()
  await db.profiles.put(profile)
  await db.conversations.put(chat(over))
}

const screen = (path: string, to?: string) => (
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route
        path="/bot/:botId/*"
        element={
          <>
            <BotHubScreen />
            {to ? <Go to={to} /> : null}
          </>
        }
      />
    </Routes>
  </MemoryRouter>
)

const openChat = () =>
  until(() => Boolean(find('textarea[aria-label="Message Hermes"]')), "the chat opens")

test("an opened chat records its run's end", async () => {
  const ended = T - 60_000
  globalThis.fetch = fakeHost({ "s-side": ended })
  await seed()
  try {
    await mount(screen("/bot/p1/threads/side"), async () => {
      await openChat()
      for (let i = 0; i < 60; i++) {
        await settle()
        if (((await db.conversations.get("side"))?.readAt ?? 0) >= ended) break
        await new Promise((done) => setTimeout(done, 20))
      }
      const after = await db.conversations.get("side")
      assert.ok(
        (after?.readAt ?? 0) >= ended,
        `the opened chat's readAt (${after?.readAt}) must pass its run's end (${ended})`,
      )
    })
  } finally {
    await db.profiles.clear()
    await db.conversations.clear()
  }
})

test("a run ending open leaves its chat read", async () => {
  const ended = { "s-side": T - 2 * HOUR }
  globalThis.fetch = fakeHost(ended)
  await seed()
  try {
    await mount(screen("/bot/p1/threads/side", "/bot/p1/threads"), async () => {
      await openChat()
      // The reader is watching the chat when its run ends.
      ended["s-side"] = Date.now()
      refreshRuns({ ...profile })
      for (let i = 0; i < 60; i++) {
        await settle()
        const now = await db.conversations.get("side")
        if ((now?.readAt ?? 0) >= ended["s-side"]) break
        await new Promise((done) => setTimeout(done, 20))
      }
      const after = await db.conversations.get("side")
      assert.ok(
        (after?.readAt ?? 0) >= ended["s-side"],
        `the chat was open when its run ended (${ended["s-side"]}) but readAt is ${after?.readAt}`,
      )
      await click(find(`button[data-go="/bot/p1/threads"]`))
      await until(
        () => Boolean(find('button[aria-label^="Chat, side."]')),
        "the threads list draws the chat's row",
      )
      assert.doesNotMatch(
        find('button[aria-label^="Chat, side."]')?.getAttribute("aria-label") ?? "",
        / Unread\./,
        "the row carries no unread marker",
      )
    })
  } finally {
    await db.profiles.clear()
    await db.conversations.clear()
  }
})

test("a run ending in a closed chat still dots its row", async () => {
  globalThis.fetch = fakeHost({ "s-side": T - 60_000 })
  await seed()
  try {
    await mount(screen("/bot/p1/threads"), async () => {
      await until(
        () => Boolean(find('button[aria-label^="Chat, side."]')),
        "the threads list draws the chat's row",
      )
      assert.match(
        find('button[aria-label^="Chat, side."]')?.getAttribute("aria-label") ?? "",
        / Unread\./,
        "the closed chat keeps its unread marker",
      )
      assert.equal((await db.conversations.get("side"))?.readAt, T - 2 * HOUR)
    })
  } finally {
    await db.profiles.clear()
    await db.conversations.clear()
  }
})
