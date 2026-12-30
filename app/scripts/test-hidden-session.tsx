/**
 * The chat a bot adds a take's to-dos in is the plugin's own working session, not a chat the reader
 * asked for, so no list draws a row for it.
 *
 * The plugin marks the record `hidden` when it mints it (`plugin/takes.py`), and this is the app's
 * half of that rule: the list's read leaves it out — and so does the record read a badge is counted
 * from — while the record still answers for its session, which is the `/s/<session>` address a bot
 * to-do's card opens. A bot to-do's tap makes a session the reader did ask for, and that one lists.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { readBotChats, readListedChats } from "@/lib/chat-rows"
import { chatIdForSession, db, type Conversation } from "@/lib/db"

import { botProfile } from "./component-kit.tsx"

const bot = botProfile("hidden-session", { id: "bot-1" })

/** One chat this device holds, said in, so the listing rule is not what keeps it off the list. */
const chat = (id: string, patch: Partial<Conversation> = {}): Conversation => ({
  id,
  profileId: bot.id,
  title: id,
  hermesSessionId: id,
  createdAt: 10,
  updatedAt: 20,
  changedAt: 20,
  ...patch,
})

const ids = (chats: Conversation[]) => chats.map((one) => one.id).sort()

test.beforeEach(async () => {
  await db.delete()
  await db.open()
})

test("the plumbing chat is no row of the list and still opens by its address", async () => {
  await db.profiles.put(bot)
  await db.conversations.bulkPut([
    chat("charm-user-todos", { hidden: true }),
    chat("take-r1-0", { title: "Find a good cafe" }),
  ])

  assert.deepEqual(
    ids(await readListedChats(bot.id)),
    ["take-r1-0"],
    "the list's read leaves the plugin's own working session out",
  )
  assert.deepEqual(
    ids(await readBotChats(bot.id)),
    ["take-r1-0"],
    "and so does the read a badge is counted from, so no dot stands for it",
  )
  assert.equal(
    await chatIdForSession("charm-user-todos"),
    "charm-user-todos",
    "while the session's record still answers, so the address a card links to opens it",
  )
})
