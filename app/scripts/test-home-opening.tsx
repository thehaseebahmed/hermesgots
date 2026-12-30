/**
 * Home's item lane at a two-pane width (`routes/home.tsx`): the conversation this device drew last
 * opens beside the tree, the bot the device was last on opens on its Main once that memory has lapsed,
 * a device that has never opened a conversation opens the first bot the picker lists, a bot this
 * device holds no Main for opens its doorway, and a phone keeps the tree and opens nothing (ADR 0240).
 *
 * The memory is written by the chat screen; this test writes it as that screen would, so what is
 * proved here is the choice Home makes of it and not the write itself (`test-main-navigation.tsx`).
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { AppShell } from "@/components/app-shell"
import { db, type Conversation, type Profile } from "@/lib/db"
import { writeLastOpen } from "@/lib/last-open"
import { HomePage } from "@/routes/home"

import {
  Nav,
  Path,
  botProfile,
  find,
  findAll,
  json,
  laptop,
  missing,
  mount,
  nav,
  path,
  seedSettings,
  until,
} from "./component-kit.tsx"

const alpha = botProfile("shared", {
  id: "bot-a",
  botId: "crumb",
  name: "Alpha",
  hermesProfile: "alpha",
  createdAt: 1,
})
const zeta = botProfile("shared", {
  id: "bot-z",
  botId: "pixel",
  name: "Zeta",
  hermesProfile: "zeta",
  createdAt: 2,
})

const chat = (
  id: string,
  profileId: string,
  patch: Partial<Conversation> = {},
): Conversation =>
  ({
    id,
    profileId,
    title: id,
    titleEdited: true,
    hermesSessionId: `gots-${id}`,
    createdAt: 1,
    updatedAt: 2,
    changedAt: 2,
    ...patch,
  }) as Conversation

/** Two bots, each holding a Main, and one side chat of the first. */
async function seed({
  bots = [alpha, zeta],
  chats = [chat("main-a", alpha.id, { main: true }), chat("main-z", zeta.id, { main: true })],
  active,
}: {
  bots?: Profile[]
  chats?: Conversation[]
  active?: string
} = {}) {
  await seedSettings(active ? { activeProfileId: active } : {})
  await db.profiles.clear()
  await db.conversations.clear()
  await db.messages.clear()
  await db.profiles.bulkPut(bots)
  await db.conversations.bulkPut(chats)
  globalThis.fetch = async () => json({})
}

/**
 * The shell over Home's address and the two addresses its panes can land on, stubbed: what is read
 * here is which address Home takes the reader to, and what the lane draws beside it.
 */
const screen = () => (
  <MemoryRouter initialEntries={["/"]}>
    <Path />
    <Nav />
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/" element={<HomePage />} />
        <Route path="c/:id" element={<p data-chat />} />
        <Route path="b/:id" element={<p data-door />} />
      </Route>
    </Routes>
  </MemoryRouter>
)

const LANE = '[data-slot="list-lane"]'
const item = () => find('[data-slot="item-lane"]')

/** The row Home marks as the one its lane holds open. */
const openRow = () => find(`${LANE} ul a[aria-current="page"]`)

test(
  "a conversation this device drew within the hour opens beside the tree",
  laptop(async () => {
    localStorage.clear()
    await seed({ active: alpha.id, chats: [chat("main-a", alpha.id, { main: true }), chat("c-1", alpha.id)] })
    writeLastOpen("c-1")
    await mount(screen(), async () => {
      await until(async () => path() === "/c/c-1", "the conversation last drawn")
      assert.equal(nav(), "REPLACE:/c/c-1", "taken in the root's place, so back is where the reader was")
      assert.ok(find(LANE), "the tree keeps its lane beside it")
      assert.ok(find(`${LANE} [data-slot="home-agents"]`), "and the lane holds the tree")
      assert.ok(item(), "the conversation stands in the item lane")
      assert.equal(
        findAll(`${LANE} ul a[aria-current="page"]`).length,
        0,
        "and no agent's row is marked: the item is a side chat, not a Main",
      )
    })
  }),
)

test(
  "a memory past its hour falls back to the bot the device was last on",
  laptop(async () => {
    localStorage.clear()
    await seed({ active: zeta.id })
    writeLastOpen("c-1", undefined, Date.now() - 2 * 60 * 60 * 1000)
    await mount(screen(), async () => {
      await until(async () => path() === "/c/main-z", "the bot's Main")
      assert.equal(nav(), "REPLACE:/c/main-z", "and the hour-old conversation is not opened")
      assert.equal(openRow()?.getAttribute("href"), "/c/main-z", "the agent's row marked open")
    })
  }),
)

test(
  "a device that has never opened a conversation opens the first bot the picker lists",
  laptop(async () => {
    localStorage.clear()
    await seed()
    await mount(screen(), async () => {
      await until(async () => path() === "/c/main-a", "the first bot's Main")
      assert.equal(openRow()?.getAttribute("href"), "/c/main-a", "in the picker's label order, Alpha before Zeta")
    })
  }),
)

test(
  "a remembered conversation the app cannot draw is not opened",
  laptop(async () => {
    localStorage.clear()
    await seed({
      active: alpha.id,
      chats: [
        chat("main-a", alpha.id, { main: true }),
        chat("main-z", zeta.id, { main: true }),
        chat("canvas-chat", alpha.id, { canvasId: "canvas-1" }),
        chat("run-chat", alpha.id, { routine: "job-1" }),
        chat("gone", "bot-gone"),
      ],
    })
    for (const id of ["canvas-chat", "run-chat", "gone"]) {
      writeLastOpen(id)
      await mount(screen(), async () => {
        await until(async () => path() !== "/", "the item Home chose instead")
        assert.equal(
          path(),
          "/c/main-a",
          `${id} is no conversation of Home's, so the bot's Main opens`,
        )
      })
    }
  }),
)

test(
  "a conversation of a bot that was turned off is not opened",
  laptop(async () => {
    localStorage.clear()
    await seed({
      active: alpha.id,
      bots: [alpha, { ...zeta, disabled: true }],
      chats: [chat("main-a", alpha.id, { main: true }), chat("c-z", zeta.id)],
    })
    writeLastOpen("c-z")
    await mount(screen(), async () => {
      await until(async () => path() === "/c/main-a", "the bot that is still on")
      assert.equal(path(), "/c/main-a", "a turned-off bot's conversation is no place to land")
    })
  }),
)

test(
  "a bot this device holds no Main for opens its doorway",
  laptop(async () => {
    localStorage.clear()
    await seed({ active: alpha.id, chats: [] })
    await mount(screen(), async () => {
      await until(async () => path() === "/b/bot-a", "the bot's doorway")
      assert.ok(find(LANE), "with the tree still beside it")
      assert.ok(find(`${LANE} [data-slot="home-agents"]`), "and the doorway in the item lane")
    })
  }),
)

test(
  "a phone keeps the tree and opens nothing",
  async () => {
    const before = window.innerWidth
    window.innerWidth = 390
    try {
      localStorage.clear()
      await seed({ active: zeta.id })
      writeLastOpen("main-a")
      await mount(screen(), async () => {
        await until(async () => Boolean(find('[data-slot="home-agents"]')), "the tree")
        assert.equal(path(), "/", "a single pane opens nothing")
        assert.equal(missing('[data-slot="home-pane-empty"]'), true, "no pane to fill")
        assert.equal(missing(LANE), true, "the tree is the screen")
      })
    } finally {
      window.innerWidth = before
    }
  },
)
