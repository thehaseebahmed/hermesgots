import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { ConversationList } from "@/components/conversation-list"
import { db } from "@/lib/db"
import {
  Path,
  botProfile,
  click,
  find,
  findAll,
  json,
  missing,
  mount,
  path,
  seedSettings,
  until,
  wordsOf,
} from "./component-kit.tsx"

const bot = botProfile("bot-rows", { id: "bot-1", name: "Mainly" })

/**
 * The device a case starts from: the one bot on it and a thread of its own, with the app's switches
 * as the case wants them and a host that answers nothing.
 */
async function seed({ id, at = 2 }: { id: string; at?: number }) {
  await seedSettings({ developer: true, activeProfileId: bot.id })
  await db.profiles.clear()
  await db.profiles.put(bot)
  await db.messages.clear()
  await db.drafts.clear()
  await db.conversations.clear()
  await db.conversations.put({
    id,
    profileId: bot.id,
    title: "A thread",
    hermesSessionId: `gots-${id}`,
    createdAt: 2,
    updatedAt: at,
    newsAt: at,
    changedAt: 2,
  })
  globalThis.fetch = async () => json({})
}

/** The sidebar over a screen, with the Routines screen the sidebar's row leads to. */
const screen = (entry: string) => (
  <MemoryRouter initialEntries={[entry]}>
    <Path />
    <ConversationList />
    <Routes>
      <Route path="routines" element={<p data-routines-screen />} />
    </Routes>
  </MemoryRouter>
)

test("the sidebar draws Home and Chat and no Bots", async () => {
  // The sidebar draws Home and Chat's own screens, with no Bots section (ADR 0269).
  await seed({ id: "sidebar-thread", at: 2 })
  await mount(screen("/"), async () => {
    await until(
      async () => Boolean(find('nav[aria-label="Main"] a[href="/projects"]')),
      "the sidebar's rows",
    )
    const rows = findAll('nav[aria-label="Main"] a')
    assert.deepEqual(
      rows.map((row) => row.getAttribute("data-sidebar-row")),
      ["home", "chat", "projects", "code", "routines", "research", "canvas"],
      "Home leads the list, and the Chat row follows it",
    )
    assert.equal(missing(`a[href="/b/${bot.id}"]`), true, "and no Bots section: the bots are Settings' to open")
    assert.equal(findAll("h2").some((one) => wordsOf(one) === "Bots"), false, "not even its heading")
  })
})

/**
 * The sidebar is the app's screens and its waiting sessions: a device that still holds the retired
 * `botChatV1` key draws the same Home and Chat rows, with no Bots section (ADR 0269).
 */
test("the sidebar draws Home and Chat and no Bots while the app holds the retired key", async () => {
  await seed({ id: "retired-key-thread", at: 2 })
  await db.settings.update("settings", { botChatV1: true } as never)
  await mount(screen("/"), async () => {
    await until(
      async () => Boolean(find('nav[aria-label="Main"] a[href="/projects"]')),
      "the sidebar's rows",
    )
    const rows = findAll('nav[aria-label="Main"] a')
    assert.deepEqual(
      rows.map((row) => row.getAttribute("data-sidebar-row")),
      ["home", "chat", "projects", "code", "routines", "research", "canvas"],
      "Home leads the list, and the Chat row follows it",
    )
    assert.equal(
      missing(`a[href="/b/${bot.id}"]`),
      true,
      "and no Bots section: the bots are Settings' to open",
    )
    assert.equal(findAll("h2").some((one) => wordsOf(one) === "Bots"), false, "not even its heading")
  })
})

test("the sidebar draws the Routines row at Code's foot", async () => {
  // Routines is one screen for every bot, and its door is the sidebar's rather than a bot's
  // settings (ADR 0198): one row directly under Code, at the app's own address.
  await seed({ id: "routines-row", at: 2 })
  const rows = () =>
    findAll('nav[aria-label="Main"] a').map((row) => row.getAttribute("data-sidebar-row"))
  await mount(screen("/"), async () => {
    await until(async () => Boolean(find('a[href="/routines"]')), "the Routines row")
    const ids = rows()
    assert.equal(
      ids.indexOf("routines"),
      ids.indexOf("code") + 1,
      `directly under Code (${ids.join(", ")})`,
    )
    assert.equal(wordsOf(find('a[href="/routines"]')), "Routines", "named Routines")
    await click(find('a[href="/routines"]'))
    await until(async () => path() === "/routines", "the screen the row leads to")
  })
})

test("the sidebar draws no Recents, a Rooms section or New chat", async () => {
  // The sidebar is the app's screens and its waiting sessions (ADR 0161). The Recents list, its
  // bands, the Rooms section only it drew and its New chat button left with the layout that held
  // them (ADR 0162): a chat is started from the list it belongs to, and a room is a row of every
  // list whose roster seats it. Routines is no such leftover — it is the app's own row at Code's
  // foot, above.
  await seed({ id: "sidebar", at: 2 })
  await mount(
    <MemoryRouter initialEntries={["/"]}>
      <ConversationList />
    </MemoryRouter>,
    async () => {
      await until(async () => Boolean(find('a[href="/chat"]')), "the sidebar's rows")
      assert.equal(missing('[aria-labelledby="recents-heading"]'), true, "no Recents list")
      assert.equal(findAll("[data-band]").length, 0, "and no band of one")
      assert.equal(missing('button[aria-label="New chat"]'), true, "and no New chat button")
      assert.equal(missing('[data-slot="new-room"]'), true, "nor a Rooms section's New room")
      assert.equal(findAll("h2").filter((one) => wordsOf(one) === "Rooms").length, 0, "nor Rooms")
    },
  )
})
