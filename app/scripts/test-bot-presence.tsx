/**
 * A bot's presence is the pass that just ran: a host this device's chat-list pass heard answer reads
 * online, one it didn't reads away at the last time it did, and a bot neither has an answer for reads
 * nothing at all — a bot that was only ever quiet is never called offline.
 *
 * The bot's row on its host's page says whether its host is answering (ADR 0250); the profile's own
 * header is the other screen that says it, and `test-bot-profile.tsx` reads that. Each is read here
 * off the screen that draws it, with the host faked and the answer driven through the sync itself.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { db, type Profile } from "@/lib/db"
import { syncChatsOf } from "@/lib/sync"
import { SettingsPage } from "@/routes/settings"
import {
  botProfile,
  findText,
  json,
  mount,
  seedSettings,
  until,
  wordsOf,
} from "./component-kit.tsx"

const HOUR = 3_600_000

/** Whether the bot's host answers this pass: its plugin's info and its chat list, or away. */
const host = { answers: true }

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input))
  if (url.pathname.endsWith("/plugins/gots/info"))
    return host.answers
      ? json({ name: "gots", features: [] })
      : json({ error: { message: "The host is away." } }, 503)
  if (url.pathname.endsWith("/plugins/gots/chats")) {
    if (!host.answers) return json({ error: { message: "The host is away." } }, 503)
    const sent = JSON.parse(String(init?.body ?? "{}")) as { chats?: unknown }
    return json({ object: "gots.chats", chats: sent.chats ?? {} })
  }
  return json({})
}) as typeof fetch

/**
 * A bot this device holds, with the last time it heard its host — and no `seenAt` at all for a bot it
 * never has. Each test names its own host, since what a connection's plugin answered is remembered
 * for the page, and its own id, so no answer another test got stands in for this one.
 */
function held(name: string, id: string, seenAt?: number): Profile {
  return botProfile(name, {
    id,
    name: "A bot",
    hostId: `host-${id}`,
    // Off the seed's clock, so the pass treats it as a bot this device linked.
    updatedAt: 2,
    ...(seenAt === undefined ? {} : { seenAt }),
  })
}

/** Puts that one bot on this device, and nothing of another test's. */
async function device(profile: Profile) {
  await seedSettings({ developer: true, activeProfileId: profile.id })
  await db.profiles.clear()
  await db.profiles.put(profile)
  await db.conversations.clear()
}

const settings = (entry: string) => (
  <MemoryRouter initialEntries={[entry]}>
    <Routes>
      <Route path="/settings/:section?/:botId?/:tab?/:sub?" element={<SettingsPage />} />
    </Routes>
  </MemoryRouter>
)

/** The bot's row on its host's page: its name over the line saying when its host last answered. */
const botRow = () => wordsOf(findText("button", "A bot"))

/** Waits for the bot's row, which is where its host's page says whether its host is answering. */
const untilBotRow = () => until(async () => Boolean(findText("button", "A bot")), "the bot's row")

test("a bot whose host answered this pass reads online, however old its last answer was", async () => {
  await device(held("presence-answer", "bot-1", Date.now() - 2 * HOUR))
  host.answers = true
  await syncChatsOf(["bot-1"])

  await mount(settings("/settings/hosts/host-bot-1"), async () => {
    await untilBotRow()
    const row = botRow()
    assert.match(row, /Online/, "the host's page says what the pass answered")
    assert.doesNotMatch(row, /Last seen/, "and the stale timestamp it kept is not what it reads")
  })
})

test("a host that didn't answer this pass reads away, though it answered a minute ago", async () => {
  await device(held("presence-away", "bot-1", Date.now() - 60_000))
  host.answers = false
  await syncChatsOf(["bot-1"])

  await mount(settings("/settings/hosts/host-bot-1"), async () => {
    await untilBotRow()
    assert.match(botRow(), /Last seen/, "and its host's page says the same sentence")
  })
})

test("a bot nothing has answered for reads nothing at all, rather than offline", async () => {
  await device(held("presence-never", "bot-2"))
  host.answers = false

  await mount(settings("/settings/hosts/host-bot-2"), async () => {
    await untilBotRow()
    assert.match(
      botRow(),
      /Not seen yet/,
      "its host's page says nothing about being away for a bot never heard from",
    )
  })
})
