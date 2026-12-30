/**
 * A bot's Main as the record keeps it now (G1): a chat like any other, with two things of its own —
 * it cannot be deleted from this device, and its bar names the bot it belongs to.
 * Nothing makes one any more, so nothing here asks for one to be made. Its title is Hermes's, and its
 * bar opens no Edit sheet at all: the press leads to the bot's settings page, so there is no name to
 * write over it, nothing to mute and nothing to delete (G2, G13, `chat-settings.tsx`).
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { ChatPage } from "@/routes/chat"
import { db, deleteConversation, type Conversation } from "@/lib/db"

import {
  Path,
  botProfile,
  click,
  find,
  findText,
  json,
  mount,
  path,
  seedSettings,
  until,
  wordsOf,
} from "./component-kit.tsx"

const bot = botProfile("main-thread", { id: "bot-1", name: "Mainly" })

const MAIN: Conversation = {
  id: "main-bot-1",
  profileId: bot.id,
  title: "Main",
  titleEdited: true,
  main: true,
  hermesSessionId: "gots-main-bot-1",
  createdAt: 10,
  updatedAt: 10,
  changedAt: 10,
}

async function seed() {
  // Main's own bar — no name, no Delete — is the one rule: its title names the bot and presses onto
  // its settings page, since the Settings menu carries no bots.
  await seedSettings({
    developer: true,
    activeProfileId: bot.id,
  })
  await db.profiles.clear()
  await db.profiles.put(bot)
  await db.messages.clear()
  await db.conversations.clear()
  await db.conversations.put(MAIN)
}

test("a Main is titled with its bot's name, not its own", async () => {
  await seed()
  globalThis.fetch = async () => json({})
  await mount(
    <MemoryRouter initialEntries={[`/c/${MAIN.id}`]}>
      <Routes>
        <Route path="/c/:id" element={<ChatPage slot="route" />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await until(
        async () => wordsOf(find('[data-slot="header-title"]')) === "Mainly",
        "the bot's name over Main",
      )
    },
  )
})

test("Main's title opens its bot's settings, and no Edit sheet", async () => {
  await seed()
  globalThis.fetch = async () => json({})
  await mount(
    <MemoryRouter initialEntries={[`/c/${MAIN.id}`]}>
      <Path />
      <Routes>
        <Route path="/c/:id" element={<ChatPage slot="route" />} />
        <Route path="/settings/bots/:botId" element={<p>the bot's settings</p>} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await until(
        async () => Boolean(find('[data-slot="header-title"] a')),
        "the title's press onto the bot",
      )
      assert.equal(wordsOf(find('[data-slot="header-title"]')), "Mainly", "the bot's own name")
      assert.ok(!find("[data-chat-settings-open]"), "and no Edit sheet's control")
      assert.ok(!findText("button", "Mute notifications"), "nor a mute to switch on a Main")
      await click(find('[data-slot="header-title"] a'))
      await until(async () => path() === `/settings/bots/${bot.id}`, "the bot's settings")
    },
  )
})

test("Main has no Delete, and no name to write, in its settings", async () => {
  await seed()
  globalThis.fetch = async () => json({})
  await mount(
    <MemoryRouter initialEntries={[`/c/${MAIN.id}`]}>
      <Routes>
        <Route path="/c/:id" element={<ChatPage slot="route" />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await until(async () => Boolean(find('[data-slot="header-title"]')), "the bar's title")
      // Main's title answers with the bot's settings page, not a sheet (G3, G13): there is nothing
      // here to write a name into, and nothing to delete.
      assert.ok(!find("[data-chat-settings-open]"), "no press that opens an Edit sheet")
      assert.ok(!find("[role=dialog]"), "and nothing opened in its place")
      assert.ok(!find("[data-chat-name]"), "with no field to write over the host's title")
      assert.ok(!findText("button", "Delete chat"), "and no way to delete a Main among them")
    },
  )
  await deleteConversation(MAIN.id)
  assert.ok(await db.conversations.get(MAIN.id), "a local delete leaves it")
  await deleteConversation(MAIN.id, { remote: true })
  assert.equal(
    await db.conversations.get(MAIN.id),
    undefined,
    "another device's delete still applies",
  )
})
