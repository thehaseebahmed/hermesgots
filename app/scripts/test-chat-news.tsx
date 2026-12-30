/**
 * A chat's dot says one thing: a run of this chat stopped — it ended, successfully or not, or it
 * stopped to ask the reader something (ADR 0267). Its clock is the record's own `newsAt`, which only
 * `chat-news.ts` writes, so a run's streamed words and the reader's own send are no news at all. A
 * session leaving `runs/live` is not an end either: the host's own answer says when one landed
 * (`runs/live`'s `ended`).
 *
 * The two sources a dot is read from are the ones under test: the host's answer, and the chat's own
 * record, whose `newsAt` every dot and every sidebar badge compares against a read point.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { noteArrivals, noteRunNews } from "@/lib/chat-news"
import { connectionKey } from "@/lib/connection"
import { db } from "@/lib/db"
import type { LiveRuns } from "@/lib/hermes"
import { acknowledgeRead } from "@/lib/read-state"
import { ChatsPage } from "@/routes/chats"

import {
  Nav,
  Path,
  botProfile,
  findAll,
  mount,
  seedChats,
  until,
} from "./component-kit.tsx"

const bot = botProfile("news")
const CHAT = "news-chat"
const SESSION = `gots-${CHAT}`

/** One `runs/live` answer: the maps the poll reads, and nothing else. */
const answer = (maps: Partial<LiveRuns> = {}): LiveRuns => ({
  sessions: {},
  runIds: {},
  waiting: {},
  subagents: {},
  waking: {},
  ended: {},
  ...maps,
})

const screen = () => (
  <MemoryRouter initialEntries={["/chat"]}>
    <Path />
    <Nav />
    <Routes>
      <Route path="chat" element={<ChatsPage />} />
      <Route path="c/:id" element={<p data-chat />} />
    </Routes>
  </MemoryRouter>
)

const rowOf = (id: string) =>
  findAll('[data-slot="chat-rows"] a[href^="/c/"]').find(
    (row) => row.getAttribute("href") === `/c/${id}`,
  ) ?? null

const dotted = () => Boolean(rowOf(CHAT)?.querySelector("[data-unread]"))
const clockOf = () => db.conversations.get(CHAT).then((chat) => chat?.newsAt)

/**
 * A device with one chat at rest: its clock level with the reader's last look, so nothing is news
 * until something arrives. The read mark is this device's and monotonic, so every case seeds the
 * same pair and starts bare.
 */
async function seed() {
  await seedChats([{ id: CHAT, title: "Working", at: 500 }], { bots: [bot] })
  // A chat on the screen chat-next writes: its record is its only clock (its rows are the session's,
  // and none is held here), and it has been sent in, so it is a row of the list.
  await db.conversations.update(CHAT, { createdAt: 100 })
  acknowledgeRead(CHAT, 500)
}

test("a run still working over its calls is no news, even as the run map drops it", async () => {
  await seed()
  const before = await clockOf()
  await mount(screen(), async () => {
    await until(async () => Boolean(rowOf(CHAT)), "the chat's row")
    // The answer before held the run; this one doesn't, and the host reports no end: this is what a
    // run working through its tool calls looks like from the app, and it is not a dot.
    await noteRunNews(answer({ sessions: { [SESSION]: "running" } }), answer())
    assert.equal(await clockOf(), before, "the chat's clock has not moved")
    assert.equal(dotted(), false, "and the row wears no dot")
  })
})

test("a run the host says ended is news, and the same end is news once", async () => {
  await seed()
  await mount(screen(), async () => {
    await until(async () => Boolean(rowOf(CHAT)), "the chat's row")
    const end = Date.now()
    await noteRunNews(answer(), answer({ ended: { [SESSION]: end } }))
    await until(dotted, "the dot a run's end earns")
    const moved = await clockOf()
    assert.ok(moved! >= end, "the chat's clock moved to the end it was told")
    // The host answers the same end on the next poll: nothing more to say.
    await noteRunNews(answer({ ended: { [SESSION]: end } }), answer({ ended: { [SESSION]: end } }))
    assert.equal(await clockOf(), moved, "and it is not news a second time")
  })
})

test("an end the app never watched still lands when it comes back", async () => {
  await seed()
  await mount(screen(), async () => {
    await until(async () => Boolean(rowOf(CHAT)), "the chat's row")
    // Nothing answered before: the run ended while the app was closed, and the host's answer is the
    // first this device sees of it.
    await noteRunNews(undefined, answer({ ended: { [SESSION]: Date.now() } }))
    await until(dotted, "the dot the missed end earns")
  })
})

test("a session that starts waiting on the reader is news", async () => {
  await seed()
  await mount(screen(), async () => {
    await until(async () => Boolean(rowOf(CHAT)), "the chat's row")
    assert.equal(dotted(), false, "bare until something is asked")
    await noteRunNews(
      answer(),
      answer({ waiting: { [SESSION]: { kind: "question", count: 1 } } }),
    )
    await until(dotted, "the dot a question earns")
  })
})

test("a send of the reader's is not news, so the row stays bare", async () => {
  await seed()
  // The clock a send moves is the one that orders the row (`updatedAt`), and it is not the one the
  // dot reads: a message that reached the transcript while no run of this chat has stopped yet. A
  // turn's streamed words move that same clock, so neither is a dot.
  await db.conversations.update(CHAT, { updatedAt: Date.now() })
  await mount(screen(), async () => {
    await until(async () => Boolean(rowOf(CHAT)), "the chat's row")
    assert.equal(dotted(), false, "a send is not a run stopping")
  })
})

test("a send does not keep a run's end out of the dot", async () => {
  await seed()
  // The reader typed here a moment after the host's end, so the record's activity clock is ahead of
  // it: the news is compared with the chat's own news clock, which is where the end is later than.
  const end = Date.now()
  await db.conversations.update(CHAT, { updatedAt: end + 60_000, newsAt: 500 })
  await mount(screen(), async () => {
    await until(async () => Boolean(rowOf(CHAT)), "the chat's row")
    await noteRunNews(undefined, answer({ ended: { [SESSION]: end } }))
    await until(dotted, "the dot the end earns, whatever the activity clock says")
  })
})

test("a closed chat is left alone: nothing it says is news any more", async () => {
  await seedChats([{ id: CHAT, title: "Done", at: 500 }], { bots: [bot] })
  await db.conversations.update(CHAT, { createdAt: 100, newsAt: 400 })
  await db.conversations.update(CHAT, { resolvedAt: 600 })
  acknowledgeRead(CHAT, 400)
  const before = await clockOf()
  await mount(screen(), async () => {
    await until(async () => Boolean(rowOf(CHAT)), "the chat's row")
    await noteRunNews(answer(), answer({ ended: { [SESSION]: Date.now() } }))
    assert.equal(await clockOf(), before, "a resolved session's news stays where it is")
  })
})

test("a notice the phone took while the app was closed is the news, with no host at all", async () => {
  await seed()
  await mount(screen(), async () => {
    await until(async () => Boolean(rowOf(CHAT)), "the chat's row")
    // The host has restarted and answers no end for this run; the phone kept the notice it received,
    // and that is the record the dot is dated by (ADR 0220).
    const landed = Date.now()
    await noteArrivals([{ session: SESSION, at: landed }])
    await until(dotted, "the dot the phone's own record earns")
    assert.equal(await clockOf(), landed, "dated by when the notice landed, not when it was read")
  })
})

test("a poll of one server never moves another server's chat", async () => {
  await seed()
  await mount(screen(), async () => {
    await until(async () => Boolean(rowOf(CHAT)), "the chat's row")
    const other = botProfile("elsewhere")
    await db.profiles.put(other)
    await db.conversations.update(CHAT, { profileId: other.id })
    const before = await clockOf()
    // A session id is one host's: this server answered an end naming it, and the chat that holds it
    // is another server's — its row is not this answer's to lift.
    await noteRunNews(undefined, answer({ ended: { [SESSION]: Date.now() } }), connectionKey(bot))
    assert.equal(await clockOf(), before, "nothing moved for a chat its answer doesn't own")
    await noteRunNews(undefined, answer({ ended: { [SESSION]: Date.now() } }), connectionKey(other))
    await until(dotted, "the dot its own server's end earns")
  })
})

test("an end the phone took as a notice is not news again when the host reports it", async () => {
  await seed()
  await mount(screen(), async () => {
    await until(async () => Boolean(rowOf(CHAT)), "the chat's row")
    const landed = Date.now()
    await noteArrivals([{ session: SESSION, at: landed, kind: "run_done" }])
    await until(dotted, "the dot the notice earns")
    // The reader opens it, and only then does a poll carry the same end — still in `runs/live`.
    acknowledgeRead(CHAT, landed + 1)
    await noteRunNews(undefined, answer({ ended: { [SESSION]: landed } }))
    await new Promise((resolve) => setTimeout(resolve, 50))
    assert.equal(await dotted(), false, "the end the notice already carried is not news twice")
  })
})
