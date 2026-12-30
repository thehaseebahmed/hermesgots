/**
 * The read status as it travels between the account's devices (ADR 0188, ADR 0254): a read on one
 * device clears the marker on another, a pulled status is never adopted into this device's marks,
 * and the point a dot measures is the later of the two facts.
 *
 * One device is this process's stores; another device is what its host answered — `adoptReadState`
 * with the moments the plugin holds. Every case draws the sidebar over a seeded device, so the row
 * is read where a reader reads it.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter } from "react-router"

import { ConversationList } from "@/components/conversation-list"
import { db, type Conversation } from "@/lib/db"
import { useReadPoint } from "@/lib/read-point"
import { forgetRead, markRead, readMark, readMarksSnapshot } from "@/lib/read-marks"
import {
  acknowledgeRead,
  adoptReadState,
  forgetReadState,
  readAt,
  readStateSnapshot,
} from "@/lib/read-state"
import { readPointOf, type ReadPoint } from "@/lib/session-work"

import { botProfile, json, mount, seedSettings, settle, until } from "./component-kit.tsx"

const bot = botProfile("read-status", { id: "bot-1", name: "Statuses" })
const CHAT = "read-status-chat"

/**
 * A chat drawn by the list, said in at 600: a read at 500 is behind it, and so is the moment this
 * device's screen renders it to.
 */
const chat = (): Conversation =>
  ({
    id: CHAT,
    profileId: bot.id,
    title: "A chat",
    hermesSessionId: `gots-${CHAT}`,
    createdAt: 1,
    updatedAt: 600,
    // The run that last said something here stopped at 600: the moment the row's dot is dated by
    // (ADR 0267).
    newsAt: 600,
    changedAt: 1,
  }) as Conversation

/** The sidebar over an empty screen, which is the whole of what a case reads. */
const screen = () => (
  <MemoryRouter initialEntries={["/"]}>
    <ConversationList />
  </MemoryRouter>
)

/** The Chat row, and the mark it wears while a chat it leads to holds news. */
const chatRow = () => document.querySelector('a[href="/chat"]')
const dotted = () => Boolean(chatRow()?.querySelector("[data-unread]"))

/** A device with one bot and its chat, and neither of the read stores holding the chat. */
async function reset() {
  // A write a case reported lands after it, so it is let through before the settings row is seeded.
  await settle()
  forgetRead(CHAT)
  forgetReadState(CHAT)
  await seedSettings({ activeProfileId: bot.id })
  await db.profiles.clear()
  await db.profiles.put(bot)
  await db.conversations.clear()
  await db.conversations.put(chat())
  await db.messages.clear()
  await db.drafts.clear()
  await db.roomLog.clear()
  globalThis.fetch = async () => json({})
}

test("a read on one device clears the other's marker, and a pulled status is never a mark", async () => {
  await reset()
  // This device read the chat up to its first turn, a while ago.
  acknowledgeRead(CHAT, 500)
  const mine = readMarksSnapshot()[CHAT]
  assert.equal(mine, 500, "the read here wrote this device's mark")
  await mount(screen(), async () => {
    await until(dotted, "the dot before the other device's read")
    // The phone read the chat up to its newest turn; its host answers with that moment.
    await act(async () => adoptReadState({ [CHAT]: 600 }))
    await until(async () => !dotted(), "the dot to clear on the other device's read")
    assert.equal(readAt(CHAT), 600, "the other device's moment is the status this device holds")
    assert.equal(readMarksSnapshot()[CHAT], mine, "a pulled status is never adopted into the marks")
    assert.equal(
      readPointOf(readMark(CHAT), readAt(CHAT)),
      600,
      "so the read point is the later of the two facts",
    )
  })
})

test("this device's own later mark clears the row the account's status still draws", async () => {
  await reset()
  acknowledgeRead(CHAT, 500)
  await mount(screen(), async () => {
    await until(dotted, "the dot the account's status draws")
    // The thread rendered here up to its newest turn, on this device's clock: a mark, not a status.
    await act(async () => markRead(CHAT, 600))
    await until(async () => !dotted(), "the row to clear on this device's own mark")
    // A pull of a moment behind that mark never moves the point back, whatever the account says.
    await act(async () => adoptReadState({ [CHAT]: 550 }))
    assert.equal(readAt(CHAT), 550, "the status moved forward with the pull")
    assert.equal(readMarksSnapshot()[CHAT], 600, "and the mark stands where this device wrote it")
    await settle()
    assert.equal(dotted(), false, "a stale status leaves the read row bare")
  })
})

test("a mark that raises no read point leaves the lookup the same", async () => {
  await reset()
  // The account read the chat; this device's own mark is behind that status.
  adoptReadState({ [CHAT]: 600 })
  let drawn = 0
  let lookup: ReadPoint | undefined
  /** A screen that holds the lookup, as a list holding rows does. */
  function Probe() {
    drawn += 1
    lookup = useReadPoint()
    return <span>{lookup(CHAT) ?? "none"}</span>
  }
  await mount(<Probe />, async () => {
    await settle()
    const before = lookup
    const renders = drawn
    // This device's screen had the chat up to 550: the mark moves, and the read point does not.
    await act(async () => markRead(CHAT, 550))
    await settle()
    assert.equal(readMarksSnapshot()[CHAT], 550, "the mark moved on this device")
    assert.ok(drawn > renders, "the screen holding the lookup drew again")
    assert.equal(lookup, before, "and the lookup it was handed is the same function")
    assert.equal(lookup?.(CHAT), 600, "still answering the account's later moment")
  })
})

test("a read of an item older than five hundred newer statuses is still a status this device holds", async () => {
  await reset()
  // The account holds a status for five hundred items, every one of them newer than the read below.
  // A bound over this store would drop the read the moment it was written, before any batch could
  // carry it — so the marker would never clear on the device that read the item.
  adoptReadState(
    Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`item-${i}`, 1_000 + i])),
  )
  acknowledgeRead("an-older-item", 1)
  assert.equal(readAt("an-older-item"), 1, "the read is a status this device holds")
  const held = readStateSnapshot()
  assert.equal(held["an-older-item"], 1, "however old it is beside the rest")
  assert.equal(Object.keys(held).length, 501, "and the store drops none of the statuses it holds")
})
