/**
 * The sidebar is the app's screens and its waiting sessions: it draws no bot row and no chat's
 * words, since the Bots section and its bot rows left with Bot Chat v1 (ADR 0269).
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter } from "react-router"

import { ConversationList } from "@/components/conversation-list"
import { db } from "@/lib/db"
import { botProfile, find, json, missing, mount, seedSettings, until } from "./component-kit.tsx"

const bot = botProfile("bot-chrome", { id: "bot-1", name: "Chrome" })
const other = botProfile("bot-other", { id: "bot-2", name: "Other" })
const HOUR = 3_600_000

/** Two bots with chats, each carrying words the sidebar must not preview. */
async function seedSidebar() {
  const now = Date.now()
  await seedSettings({ developer: true, activeProfileId: bot.id })
  await db.profiles.clear()
  await db.profiles.bulkPut([bot, other])
  await db.messages.clear()
  await db.conversations.clear()
  await db.conversations.bulkPut([
    {
      id: "main-bot-1",
      profileId: bot.id,
      title: "Main",
      main: true,
      titleEdited: true,
      hermesSessionId: "gots-main-bot-1",
      createdAt: now - 6 * HOUR,
      updatedAt: now - 5 * HOUR,
      changedAt: 0,
    },
    {
      id: "t-newer",
      profileId: bot.id,
      title: "A newer chat",
      hermesSessionId: "gots-t-newer",
      createdAt: now - 2 * HOUR,
      updatedAt: now - 60_000,
      changedAt: 0,
    },
    {
      id: "o-1",
      profileId: other.id,
      title: "Its only chat",
      hermesSessionId: "gots-o-1",
      createdAt: now - HOUR,
      updatedAt: now - HOUR,
      changedAt: 0,
    },
  ])
  await db.messages.bulkPut([
    {
      id: "m-1",
      conversationId: "main-bot-1",
      role: "user",
      content: "An old thing said in Main",
      status: "done",
      createdAt: now - 5 * HOUR,
    },
    {
      id: "t-1",
      conversationId: "t-newer",
      role: "user",
      content: "The newest chat's opener",
      status: "done",
      createdAt: now - 2 * HOUR,
    },
  ])
}

test("the sidebar draws no bot row and no chat's words", async () => {
  await seedSidebar()
  globalThis.fetch = async () => json({})
  await mount(
    <MemoryRouter initialEntries={["/"]}>
      <ConversationList />
    </MemoryRouter>,
    async () => {
      await until(async () => Boolean(find('a[href="/chat"]')), "the sidebar's rows")
      assert.ok(missing(`a[href="/b/${bot.id}"]`), "no bot row")
      assert.ok(missing(`a[href="/b/${other.id}"]`), "not for any bot")
      const said = document.body.textContent ?? ""
      assert.ok(!said.includes("The newest chat's opener"), "and no chat's words")
      assert.ok(!said.includes("An old thing said in Main"), "nor an older chat's words")
    },
  )
})
