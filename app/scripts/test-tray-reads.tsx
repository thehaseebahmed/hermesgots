/**
 * Mark as read, pressed in the Android tray, as the app's own unread dot answers it: the Chat list's
 * row and the sidebar's Chat row both lose their dot once the press is taken, even where the reply it
 * covered synced after the press with clocks newer than it, and a reply the host wrote after the
 * notice keeps its dot.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { ConversationList } from "@/components/conversation-list"
import { db, type Message } from "@/lib/db"
import { forgetRead } from "@/lib/read-marks"
import { acknowledgeRead, forgetReadState } from "@/lib/read-state"
import { followHeldReads, releaseHeld, takeTrayReads } from "@/lib/tray-marks"
import { ChatsPage } from "@/routes/chats"
import { botProfile, find, json, mount, seedSettings, until } from "./component-kit.tsx"

const bot = botProfile("tray-reads", { id: "bot-1", name: "Tray" })
const CHAT = "trip"
/** The notice reported the turn that ended here, on the host's clock. */
const NOTICE = 1_000_000
/** And the reader pressed Mark as read a little after, on this device's. */
const PRESS = NOTICE + 5_000

function reply(at: number, hermesAt: number, words = "Booked."): Message {
  return {
    id: `${CHAT}-${at}`,
    conversationId: CHAT,
    role: "assistant",
    content: words,
    status: "done",
    createdAt: at,
    hermesAt,
  }
}

/** One bot with one chat it has spoken in, read on this device before its newest turn. */
async function seed(rows = true) {
  // Marks and holds live in the page's memory as well as its storage: each case starts from neither.
  forgetRead(CHAT)
  forgetReadState(CHAT)
  releaseHeld(CHAT)
  await seedSettings({ developer: true, activeProfileId: bot.id })
  await db.profiles.clear()
  await db.profiles.put(bot)
  await db.conversations.clear()
  await db.messages.clear()
  await db.conversations.put({
    id: CHAT,
    profileId: bot.id,
    title: "Trip",
    hermesSessionId: `gots-${CHAT}`,
    createdAt: 10,
    updatedAt: 500,
    // The run that said "Earlier." stopped at that moment: what a dot is dated by (ADR 0267).
    newsAt: 500,
    changedAt: 10,
  })
  // chat-next keeps a thread's rows in its own tables and writes no `db.messages`, so a list on it
  // reads the record's clock alone.
  if (rows) await db.messages.put(reply(500, 400, "Earlier."))
  acknowledgeRead(CHAT, 100)
  globalThis.fetch = async () => json({})
}

/** What a sync landing later writes: the reply, floored forward on this device, and the record's clock. */
async function sync(hermesAt: number) {
  const at = PRESS + 10_000
  await db.messages.put(reply(at, hermesAt))
  await db.conversations.update(CHAT, { updatedAt: at + 500 })
}

const listRow = () => find(`ul a[href="/c/${CHAT}"]`)
const chatRow = () => find('a[href="/chat"]')
const dotted = (row: Element | null) => Boolean(row?.querySelector("[data-unread]"))

const list = (
  <MemoryRouter initialEntries={["/chat"]}>
    <Routes>
      <Route path="chat" element={<ChatsPage />} />
      <Route path="c/:id" element={<p data-chat />} />
    </Routes>
  </MemoryRouter>
)
const sidebar = (
  <MemoryRouter initialEntries={["/"]}>
    <ConversationList />
  </MemoryRouter>
)

const press = (through: number) => takeTrayReads(async () => [{ chat: CHAT, at: PRESS, through }])

let stop: (() => void) | undefined
test.afterEach(() => {
  stop?.()
  stop = undefined
})

test("a mark pressed in the tray clears the list row's dot on the next launch", async () => {
  await seed()
  await mount(list, async () => {
    await until(async () => dotted(listRow()), "the chat to read as news first")
    await press(NOTICE)
    await until(async () => !dotted(listRow()), "the press to take the dot off")
  })
})

test("a mark pressed before the reply synced clears the list row's and the sidebar's dot once the sync lands", async () => {
  await seed()
  stop = followHeldReads()
  await press(NOTICE)
  await mount(list, async () => {
    await until(async () => Boolean(listRow()), "the chat's row")
    // The reply the notice was about, written by the host before the notice, synced after the press.
    await sync(NOTICE - 1_000)
    await new Promise((resolve) => setTimeout(resolve, 300))
    await until(async () => !dotted(listRow()), "the synced reply to stay read")
  })
  await seedSidebar()
  await mount(sidebar, async () => {
    await until(async () => Boolean(chatRow()), "the Chat row")
    await new Promise((resolve) => setTimeout(resolve, 300))
    assert.equal(dotted(chatRow()), false, "and the sidebar's row reads it the same way")
  })
})

test("a reply that lands after the press dots the row once its run's end is reported", async () => {
  await seed()
  stop = followHeldReads()
  await press(NOTICE)
  await mount(list, async () => {
    await until(async () => Boolean(listRow()), "the chat's row")
    // A turn ran after the notice was answered: its reply lands here, and its words are no dot — the
    // run that said them is what the row waits for (`noteRunNews`, ADR 0267).
    await sync(NOTICE + 2_000)
    await new Promise((resolve) => setTimeout(resolve, 300))
    assert.equal(dotted(listRow()), false, "a reply is no run stopping")
    await db.conversations.update(CHAT, { newsAt: NOTICE + 3_600_000 })
    await until(async () => dotted(listRow()), "and the run's end is news")
  })
  await seedSidebar()
  await mount(sidebar, async () => {
    await until(async () => dotted(chatRow()), "and the sidebar to say so")
  })
})

test("a record that moved is no news, and the run that stopped after the press is", async () => {
  await seed()
  stop = followHeldReads()
  await press(NOTICE)
  await mount(list, async () => {
    await until(async () => Boolean(listRow()), "the chat's row")
    // The reply the notice covered syncs after the press with clocks newer than it, and the record
    // with them: neither is a run that stopped, so the row stays bare (ADR 0267).
    await sync(NOTICE - 1_000)
    await until(async () => !dotted(listRow()), "the notice's own reply to stay read")
    // An hour on, another device's run stops: its record lands before any of the turn's rows.
    await db.conversations.update(CHAT, { updatedAt: NOTICE + 3_600_000, newsAt: NOTICE + 3_600_000 })
    await until(async () => dotted(listRow()), "the newer run's end to be news")
  })
  await seedSidebar()
  await mount(sidebar, async () => {
    await until(async () => dotted(chatRow()), "and the sidebar to say so")
  })
})

test("with no rows on the device, the notice's own turn landing later stays read", async () => {
  // The record's own clock moving is not news: only the run's end is, and the notice carried it.
  await seed(false)
  stop = followHeldReads()
  await press(NOTICE)
  await mount(list, async () => {
    await until(async () => Boolean(listRow()), "the chat's row")
    // The device that sent the turn stamped its end on its own clock, a little ahead of the host's.
    await db.conversations.update(CHAT, { updatedAt: NOTICE + 30_000 })
    await new Promise((resolve) => setTimeout(resolve, 300))
    await until(async () => !dotted(listRow()), "the notice's turn to stay read")
  })
  await seedSidebar()
  await mount(sidebar, async () => {
    await until(async () => Boolean(chatRow()), "the Chat row")
    await new Promise((resolve) => setTimeout(resolve, 300))
    assert.equal(dotted(chatRow()), false, "and the sidebar's row reads it the same way")
  })
})

test("with no rows on the device, a newer run's end keeps its dot", async () => {
  await seed(false)
  stop = followHeldReads()
  await press(NOTICE)
  await mount(list, async () => {
    await until(async () => Boolean(listRow()), "the chat's row")
    await db.conversations.update(CHAT, { updatedAt: NOTICE + 3_600_000, newsAt: NOTICE + 3_600_000 })
    await until(async () => dotted(listRow()), "a run that stopped an hour after the notice to be news")
  })
  await seedSidebar()
  await mount(sidebar, async () => {
    await until(async () => dotted(chatRow()), "and the sidebar to say so")
  })
})

/** The sidebar's Chat row, over the same device: the mark a list's row reads, read again there. */
async function seedSidebar() {
  await seedSettings({ developer: true, activeProfileId: bot.id })
}
