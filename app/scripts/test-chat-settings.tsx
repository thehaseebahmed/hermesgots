/**
 * A bot's own chat: its bar carries no way to its bot's list, and what it trails is its context ring
 * and then its `…` — the menu that holds the chat's pin, its archive and its delete (ADR 0196, G7).
 * The press its title answers opens the chat's settings, which is now only what a chat's record says
 * about itself: its name and its mute.
 *
 * A bot's **Main** is the exception on the sheet: its title opens the bot's settings page instead of
 * a sheet (G3, G13) — its case stands near the end.
 *
 * A project session draws the same bar with its own `…`: Pin, Resolve and Archive over Delete, and
 * a sheet that keeps only its name, its repositories and its mute. That is what the case before Main
 * holds.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { ChatPage } from "@/routes/chat"
import { setArchived, setPinned } from "@/lib/chat-marks"
import { PIN_FULL_SUBTITLE } from "@/lib/chat-list"
import { db, type Conversation } from "@/lib/db"
import {
  absentText,
  atWidth,
  botProfile,
  click,
  find,
  findAll,
  findText,
  json,
  missing,
  mount,
  Path,
  path,
  seedSettings,
  settle,
  until,
  withToasts,
  wordsOf,
} from "./component-kit.tsx"

const bot = botProfile("chat-settings", { id: "bot-settings", name: "Settler" })
const CHAT = "c-settings"
const SESSION = "c-session"

const chatRow = (patch: Partial<Conversation> = {}): Conversation =>
  ({
    id: CHAT,
    profileId: bot.id,
    title: "A chat of the bot's",
    hermesSessionId: SESSION,
    createdAt: 10,
    updatedAt: 10,
    changedAt: 10,
    ...patch,
  }) as Conversation

async function seed(patch: Partial<Conversation> = {}) {
  localStorage.clear()
  await seedSettings({ developer: true, activeProfileId: bot.id })
  await db.profiles.clear()
  await db.profiles.put(bot)
  await db.messages.clear()
  await db.conversations.clear()
  await db.conversations.put(chatRow(patch))
}

/**
 * The same bot, already holding `count` pins besides this chat — the cap is counted over the list the
 * chat is drawn in, so the pins have to be rows of it.
 */
async function seedPins(count: number, patch: Partial<Conversation> = {}) {
  await seed(patch)
  for (let i = 0; i < count; i += 1)
    await db.conversations.put(
      chatRow({
        id: `c-pin-${i}`,
        title: `A pinned chat ${i}`,
        hermesSessionId: `s-pin-${i}`,
        updatedAt: 20 + i,
        pinned: true,
        pinnedAt: 100 + i,
      }),
    )
}

const screen = (id = CHAT) => (
  <MemoryRouter initialEntries={[`/c/${id}`]}>
    <Path />
    <Routes>
      <Route path="/c/:id" element={<ChatPage slot="route" />} />
      {/* The step an archive takes: the app's one Chat list. */}
      <Route path="/chat" element={<p data-list />} />
      <Route path="/" element={<Path />} />
    </Routes>
  </MemoryRouter>
)

/** The bar's title, as the one press a chat's header answers with. */
const titlePress = () => find("[data-chat-settings-open]")
/** The sheet the press opens, by the name it wears. */
const sheet = () => findText("[role=dialog]", "Edit chat")
/** The bar's `…`, and what it opened. A session's menu is the same control under its own name. */
const menuPress = (label = "Chat options") => find(`button[aria-label="${label}"]`)
const menuRows = () => findAll('[role="menuitem"]').map((one) => wordsOf(one))

async function openMenu(label = "Chat options") {
  await until(async () => Boolean(menuPress(label)), "the bar's `…`")
  await click(menuPress(label))
  await until(async () => findAll('[role="menuitem"]').length > 0, "the menu open")
}

/** Presses the menu's row that says `label`. */
async function choose(label: string) {
  await click(findAll('[role="menuitem"]').find((one) => wordsOf(one) === label) ?? null)
}

test("a bot's chat draws no way to its list, and trails the ring and its menu", async () => {
  await seed()
  globalThis.fetch = async () => json({})
  await mount(screen(), async () => {
    await until(async () => Boolean(titlePress()), "the chat's bar")
    assert.equal(findAll('[aria-label^="Chats with"]').length, 0, "no list control")
    assert.equal(
      findAll('[data-slot="header-actions"] button[aria-label^="Context"]').length,
      1,
      "its context, as the ring the bar keeps at every width",
    )
    assert.equal(findAll('[aria-label="Chat options"]').length, 1, "and its `…`, after the ring")
  })
})

/**
 * The ring is the bar's own control, and it opens the same use the sheet used to hold a row for: the
 * sheet would rather the reader saw it while reading, not after a press.
 */
test("the bar's ring opens the chat's usage at 1280 as it does on a phone", async () => {
  await seed()
  globalThis.fetch = async () => json({})
  await atWidth(1280, async () => {
    await mount(screen(), async () => {
      await until(
        () => Boolean(find('[data-slot="header-actions"] button[aria-label^="Context"]')),
        "the ring in the bar",
      )
      await click(find('[data-slot="header-actions"] button[aria-label^="Context"]'))
      await until(
        async () => Boolean(findText("[role=dialog]", "Usage")),
        "the usage sheet the ring opens",
      )
    })
  })
})

test("the bar's title opens the chat's settings, holding its name and its mute", async () => {
  await seed()
  globalThis.fetch = async () => json({})
  await mount(screen(), async () => {
    await until(async () => Boolean(titlePress()), "the chat's bar")
    assert.equal(findAll("[role=dialog]").length, 0, "nothing is open until the title is pressed")
    await click(titlePress())
    await until(async () => Boolean(sheet()), "the chat's settings")
    const name = find("[data-chat-name]")
    assert.equal(name?.tagName, "INPUT", "its name, as the field it is typed in")
    assert.equal(
      name?.closest("[data-settings-group]"),
      null,
      "and not in a card, which a field is not",
    )
    const mute = find('[role="switch"]')?.closest("[data-settings-group]")
    assert.ok(mute, "its notifications, as a switch in a card of its own")
    assert.equal(
      findAll("[data-settings-group]").length,
      1,
      "one card in the sheet, holding the mute",
    )
    assert.equal(missing("[data-chat-context]"), true, "no context row: the bar draws the ring")
    // The marks and the delete are the bar's `…` now (G7): a chat's record holds no mark the sheet
    // can write, and ending it is an action of the menu that offers it.
    assert.equal(missing("[data-chat-pin]"), true, "no pin in the sheet")
    assert.equal(missing("[data-chat-archive]"), true, "no archive either")
    absentText("button", "Delete chat")
  })
})

test("the sheet's switch mutes the chat, and unmutes it again", async () => {
  await seed()
  globalThis.fetch = async () => json({})
  await mount(screen(), async () => {
    await until(async () => Boolean(titlePress()), "the chat's bar")
    await click(titlePress())
    await until(async () => Boolean(sheet()), "the chat's settings")
    const toggle = () => find('[role="switch"]')
    assert.equal(toggle()?.getAttribute("aria-checked"), "false", "a chat starts unmuted")
    await click(toggle())
    await until(async () => (await db.conversations.get(CHAT))?.muted === true, "the chat muted")
    await settle()
    await click(find('[role="switch"]'))
    await until(
      async () => (await db.conversations.get(CHAT))?.muted === undefined,
      "unmuted again",
    )
  })
})

test("the menu's Pin writes the flag and its clock, and clears both when turned off", async () => {
  await seed()
  globalThis.fetch = async () => json({})
  await mount(screen(), async () => {
    await until(async () => Boolean(titlePress()), "the chat's bar")
    await openMenu()
    assert.ok(menuRows().includes("Pin"), "a chat starts unpinned, so the row offers the pin")
    await choose("Pin")
    await until(async () => {
      const row = await db.conversations.get(CHAT)
      return row?.pinned === true && typeof row.pinnedAt === "number"
    }, "the pin and the clock its place is ordered by, written together")
    await settle()
    await openMenu()
    assert.ok(menuRows().includes("Unpin"), "the mark made, the row offers the way off")
    await choose("Unpin")
    await until(async () => {
      const row = await db.conversations.get(CHAT)
      return row?.pinned === undefined && row.pinnedAt === undefined
    }, "and both cleared when the pin is turned off")
  })
})

/**
 * Archiving is a way out of the conversation: the mark is written at once, the menu goes with the
 * step and the screen steps back onto the bot's list — the move the bar's back control answers with
 * (ADR 0154). A pin behind the Archived pill could not be turned off from any list, so archiving
 * takes it in the same write.
 */
test("Archive steps back onto the list, with no pin left stranded", async () => {
  await seed({ pinned: true, pinnedAt: 7, updatedAt: 11 })
  globalThis.fetch = async () => json({})
  await mount(screen(), async () => {
    await until(async () => Boolean(titlePress()), "the chat's bar")
    await openMenu()
    assert.ok(menuRows().includes("Archive"), "a chat of the list is archived, not unarchived")
    assert.equal(path(), `/c/${CHAT}`, "the chat's own screen, until the press")
    await choose("Archive")
    await until(async () => {
      const row = await db.conversations.get(CHAT)
      return row?.archived === true && row.pinned === undefined && row.pinnedAt === undefined
    }, "archived at once, with no pin left stranded behind the pill")
    await until(
      async () => path() === "/chat",
      "the Chat list, the step the bar's back control takes",
    )
  })
})

/**
 * A pin on an archived row could never be drawn — the row is out of the pinned group every list
 * draws, and archiving already cleared the pin it had — so neither the sheet nor the menu offers one.
 * What the sheet keeps is its name and its mute; the way back is the menu's Unarchive.
 */
test("an archived chat's sheet draws no Pin, only its name and its mute", async () => {
  await seed({ archived: true, updatedAt: 11 })
  globalThis.fetch = async () => json({})
  await mount(screen(), async () => {
    await until(async () => Boolean(titlePress()), "the chat's bar")
    await click(titlePress())
    await until(async () => Boolean(sheet()), "the chat's settings")
    assert.equal(findAll('[role="switch"]').length, 1, "one switch: the mute, and no pin beside it")
    assert.equal(
      missing("[data-chat-pin]"),
      true,
      "no pin: a mark on a row out of every list is a mark nothing could draw",
    )
    assert.equal(missing("[data-chat-archive]"), true, "and no Unarchive in the sheet either")
    absentText("button", "Unarchive")
  })
})

test("a chat nothing was said in is offered no way to put it away", async () => {
  // Nothing was said in it, so its sheet is the only way into it: a control that put it out of every
  // list would be the one thing that lost it (ADR 0158). Its menu offers no Archive for that reason,
  // and the sheet keeps only what its record holds.
  await seed()
  globalThis.fetch = async () => json({})
  await mount(screen(), async () => {
    await until(async () => Boolean(titlePress()), "the chat's bar")
    const row = await db.conversations.get(CHAT)
    assert.equal(row?.updatedAt, row?.createdAt, "the record a New chat press mints")
    await click(titlePress())
    await until(async () => Boolean(sheet()), "the chat's settings")
    assert.equal(missing("[data-chat-archive]"), true, "no Archive, and no Unarchive either")
    assert.ok(find("[data-chat-name]"), "its name stands")
    assert.ok(find('[role="switch"]'), "and its mute")
  })
})

/**
 * The app's cap is five pins, and a bar's `…` does not read the book that counts them: that read
 * mounts a live query over every room's row and its Host's log on every bar, which a sheet can afford
 * only because it unmounts. So a sixth pin is not a shut row but a refused write, answered with the
 * app's own sentence for it, and the mark stays off.
 */
test("a sixth pin reads off, with the app's sentence said instead", async () => {
  await seedPins(5)
  globalThis.fetch = async () => json({})
  await withToasts(async (said) => {
    await mount(screen(), async () => {
      await until(async () => Boolean(titlePress()), "the chat's bar")
      await openMenu()
      await choose("Pin")
      await until(
        async () => said.includes(PIN_FULL_SUBTITLE),
        "the app's sentence for a full book",
      )
      await settle()
      const row = await db.conversations.get(CHAT)
      assert.equal(row?.pinned, undefined, "and the pin stays off")
      assert.equal(row?.pinnedAt, undefined, "nor a clock for a pin it never made")
    })
  })
})

test("a pinned chat's menu offers Unpin at five, and the row is not shut", async () => {
  await seedPins(4, { pinned: true, pinnedAt: 99 })
  globalThis.fetch = async () => json({})
  await mount(screen(), async () => {
    await until(async () => Boolean(titlePress()), "the chat's bar")
    await openMenu()
    assert.ok(menuRows().includes("Unpin"), "this chat reads as one of the five")
    const unpin = findAll('[role="menuitem"]').find((one) => wordsOf(one) === "Unpin")
    assert.equal(
      unpin?.getAttribute("data-disabled") ?? null,
      null,
      "and unpinning it is how room is made, so it is not shut",
    )
    await choose("Unpin")
    await until(async () => (await db.conversations.get(CHAT))?.pinned === undefined, "the pin off")
  })
})

/**
 * The menu's row is only one way in, and a refused press is not a rule: a sixth pin written straight
 * through the writer would spend a slot the list does not have, so the writer counts the list itself
 * and refuses. The count is over the pins the list holds — the one this row already made is no sixth
 * — so the same write lands the moment one is freed, and a pin already made is never taken away by a
 * full list.
 */
test("a sixth pin written straight through the writer is refused, and a fifth lands", async () => {
  // The chat is a row of the list — started, so it is counted among them — and unpinned.
  await seedPins(5, { updatedAt: 11 })
  globalThis.fetch = async () => json({})
  assert.equal(
    await setPinned(CHAT, true),
    false,
    "five pins is one list's whole room, so the writer refuses a sixth",
  )
  const refused = await db.conversations.get(CHAT)
  assert.equal(refused?.pinned, undefined, "and writes nothing: the chat is still unpinned")
  assert.equal(refused?.pinnedAt, undefined, "nor a clock for a pin it never made")
  // One of the five unpinned: the cap is a count, not a shut door.
  await db.conversations.update("c-pin-0", { pinned: undefined, pinnedAt: undefined })
  assert.equal(await setPinned(CHAT, true), true, "the fifth lands")
  const pinned = await db.conversations.get(CHAT)
  assert.equal(pinned?.pinned, true, "the chat is pinned")
  assert.equal(typeof pinned?.pinnedAt, "number", "with the clock its place is ordered by")
  // The same press again on the list's five: a pin already made is no sixth, and unpinning is the
  // one way to make room — so the writer is never the reason a pin cannot be kept.
  assert.equal(await setPinned(CHAT, true), true, "a row keeps the pin it holds")
  assert.equal((await db.conversations.get(CHAT))?.pinned, true, "still pinned")
  // And a sixth, written straight through for the count the menu would not offer.
  await db.conversations.put(
    chatRow({ id: "c-late", title: "A late chat", hermesSessionId: "s-late", updatedAt: 30 }),
  )
  assert.equal(await setPinned("c-late", true), false, "the list is full")
  assert.equal(
    (await db.conversations.get("c-late"))?.pinned,
    undefined,
    "and the late chat stays out",
  )
})

/**
 * The app's cap, G11: five pins across every bot — one book of pins for the app, not five per list.
 *
 * Five pins are spread over three bots, and the sixth is pressed in a chat of the third, whose own
 * list holds none of them. The press is refused and the app says so, since a bar's `…` reads no book
 * to shut a row with — and the write behind it refuses the pin too, so the menu is one way in, not
 * the rule. A device that already held more than five keeps every pin it had: nothing is unpinned by
 * this change, and only new pins are refused.
 */
test("the cap is five across every bot", async () => {
  const other = botProfile("chat-settings-b", { id: "bot-b", botId: "bot-b", name: "Other" })
  const third = botProfile("chat-settings-c", { id: "bot-c", botId: "bot-c", name: "Third" })
  /** A chat of one of the three bots, started, and pinned where asked. */
  const row = (id: string, profileId: string, at: number, pinned = false): Conversation =>
    chatRow({
      id,
      profileId,
      title: `A chat of ${profileId}`,
      hermesSessionId: `s-${id}`,
      createdAt: 1,
      updatedAt: at,
      changedAt: at,
      ...(pinned ? { pinned: true, pinnedAt: at } : {}),
    })
  /** Three bots this device holds, and the rows they draw. */
  const seedBots = async (rows: Conversation[]) => {
    localStorage.clear()
    await seedSettings({ developer: true, activeProfileId: bot.id })
    await db.profiles.clear()
    await db.profiles.bulkPut([bot, other, third])
    await db.messages.clear()
    await db.conversations.clear()
    await db.conversations.bulkPut(rows)
  }
  const SIXTH = "c-sixth"
  // Five pins over the three bots: two of each of the first two's, one of the third's.
  await seedBots([
    row("c-pin-a1", bot.id, 21, true),
    row("c-pin-a2", bot.id, 22, true),
    row("c-pin-b1", other.id, 23, true),
    row("c-pin-b2", other.id, 24, true),
    row("c-pin-c1", third.id, 25, true),
    row(SIXTH, third.id, 26),
  ])
  globalThis.fetch = async () => json({})
  await withToasts(async (said) => {
    await mount(screen(SIXTH), async () => {
      await until(async () => Boolean(titlePress()), "the sixth chat's bar")
      await openMenu()
      assert.ok(menuRows().includes("Pin"), "the row is offered, though the book is full")
      await choose("Pin")
      await until(
        async () => said.includes(PIN_FULL_SUBTITLE),
        "the sentence saying the app's five, not one list's",
      )
      await settle()
      assert.equal(
        (await db.conversations.get(SIXTH))?.pinned,
        undefined,
        "the press wrote nothing: this chat stays out",
      )
    })
  })
  // The menu is one way in: the write behind it counts the same book and refuses a sixth.
  assert.equal(await setPinned(SIXTH, true), false, "the app's book is full, so the writer refuses")
  const refused = await db.conversations.get(SIXTH)
  assert.equal(refused?.pinned, undefined, "and writes nothing: the chat stays unpinned")
  assert.equal(refused?.pinnedAt, undefined, "nor a clock for a pin it never made")
  // Pins already made are never unpinned by the cap: a device that holds more than five keeps them
  // all, and only new ones are refused until the count comes back under five.
  const over = [1, 2, 3, 4, 5, 6, 7].map((n) =>
    row(`c-over-${n}`, [bot.id, other.id, third.id][n % 3], 40 + n, true),
  )
  await seedBots([...over, row(SIXTH, third.id, 50)])
  assert.equal(
    (await db.conversations.filter((chat) => Boolean(chat.pinned)).toArray()).length,
    7,
    "seven pins across the three bots, all kept as they were",
  )
  assert.equal(await setPinned(SIXTH, true), false, "an eighth is refused")
  assert.equal(
    (await db.conversations.filter((chat) => Boolean(chat.pinned)).toArray()).length,
    7,
    "and nothing was unpinned to make room for it",
  )
  // Unpinning is what makes room, and a pin already made is no sixth: the count is a count.
  await db.conversations.update("c-over-1", { pinned: undefined, pinnedAt: undefined })
  await db.conversations.update("c-over-2", { pinned: undefined, pinnedAt: undefined })
  await db.conversations.update("c-over-3", { pinned: undefined, pinnedAt: undefined })
  assert.equal(await setPinned(SIXTH, true), true, "with the book back under five, the pin lands")
  assert.equal((await db.conversations.get(SIXTH))?.pinned, true, "the chat is pinned")
})

/**
 * A bot turned off is hidden from every list, but its chats are still on the device — and a pin on one
 * of them is still a pin the app holds. Counting only the bots the lists draw would free those slots
 * the moment a bot was switched off, so a reader could pin five more of another bot and then turn the
 * first back on into a book of ten, with every new pin refused. The book counts every bot's rows.
 */
test("a bot turned off still holds the pins its chats wear", async () => {
  const off = botProfile("chat-settings-off", { id: "bot-off", botId: "bot-off", name: "Off" })
  const pinnedRow = (id: string, profileId: string, at: number): Conversation =>
    chatRow({
      id,
      profileId,
      title: `A chat of ${profileId}`,
      hermesSessionId: `s-${id}`,
      createdAt: 1,
      updatedAt: at,
      changedAt: at,
      pinned: true,
      pinnedAt: at,
    })
  localStorage.clear()
  await seedSettings({ developer: true, activeProfileId: bot.id })
  await db.profiles.clear()
  await db.profiles.bulkPut([bot, { ...off, disabled: true }])
  await db.messages.clear()
  await db.conversations.clear()
  await db.conversations.bulkPut([
    ...[0, 1, 2, 3, 4].map((n) => pinnedRow(`c-off-${n}`, off.id, 20 + n)),
    chatRow({ updatedAt: 30 }),
  ])
  globalThis.fetch = async () => json({})
  await withToasts(async (said) => {
    await mount(screen(), async () => {
      await until(async () => Boolean(titlePress()), "the chat's bar")
      await openMenu()
      await choose("Pin")
      await until(
        async () => said.includes(PIN_FULL_SUBTITLE),
        "the sentence: the bot's five pins are the app's, though it is turned off",
      )
      await settle()
      assert.equal((await db.conversations.get(CHAT))?.pinned, undefined, "and the pin stays off")
    })
  })
  // The writer counts the same book, so the menu is not the only thing standing in the way.
  assert.equal(await setPinned(CHAT, true), false, "and the write behind the menu is refused")
  // Turning the bot back on finds the book exactly as full as it was: nothing was freed meanwhile.
  await db.profiles.update(off.id, { disabled: undefined })
  assert.equal(
    await setPinned(CHAT, true),
    false,
    "a bot turned on again frees no pin it never lost",
  )
})

test("Delete in the menu asks first, and takes the chat away only when answered", async () => {
  await seed()
  globalThis.fetch = async () => json({})
  await mount(screen(), async () => {
    await until(async () => Boolean(titlePress()), "the chat's bar")
    await openMenu()
    await choose("Delete")
    await until(async () => Boolean(findText("[role=alertdialog]", "Delete this chat?")), "the ask")
    assert.ok(await db.conversations.get(CHAT), "a confirmation asked is not a chat deleted")
    await click(findText("[role=alertdialog] button", "Delete"))
    await until(async () => path() === "/", "the way out once it is gone")
    assert.equal(await db.conversations.get(CHAT), undefined, "and the chat with it")
  })
})

/**
 * A project session's bar trails the ring and then its own `…` — Pin, Resolve and Archive over
 * Delete — and its sheet is only what its record and its repositories are: its name, its
 * repositories and its mute. Every action the sheet used to hold stands in the menu that offers it,
 * with its question (ADR 0196, G7, G8).
 */
test("a project session's bar holds its menu, and its sheet no action", async () => {
  await seed({
    projectId: "p-1",
    title: "A session",
    updatedAt: 11,
    worktree: {
      branch: "gots/x",
      repos: [
        { name: "gots/app", branch: "gots/x" },
        { name: "gots/docs", branch: "gots/x" },
        { name: "gots/site", branch: "gots/x" },
      ],
      instructions: "",
    },
  })
  globalThis.fetch = async () => json({})
  await mount(screen(), async () => {
    await until(async () => Boolean(titlePress()), "the session's bar")
    assert.equal(
      findAll('[data-slot="header-actions"] button[aria-label^="Context"]').length,
      1,
      "its context, as the ring the bar keeps at every width",
    )
    await until(
      async () => (document.body.textContent ?? "").includes("app +2 more"),
      "the header to name the first repository and count the rest",
    )
    await openMenu("Session options")
    assert.deepEqual(
      menuRows(),
      ["Pin", "Resolve", "Archive", "Delete"],
      "the session's set in the one order there is",
    )
    // Resolve is the write the sheet made, moved: the row's `resolvedAt` flips, and the item reads
    // Reopen until it is cleared again.
    await choose("Resolve")
    await until(
      async () => typeof (await db.conversations.get(CHAT))?.resolvedAt === "number",
      "the session resolved",
    )
    await settle()
    await openMenu("Session options")
    assert.ok(menuRows().includes("Reopen"), "a resolved session offers the way back")
    await choose("Reopen")
    await until(
      async () => (await db.conversations.get(CHAT))?.resolvedAt === undefined,
      "reopened",
    )
    await settle()
    await click(titlePress())
    await until(
      async () => Boolean(findText("[role=dialog]", "Edit session")),
      "the session's settings",
    )
    assert.deepEqual(
      [...findAll("[data-session-repos] span.truncate")].map((row) => row.textContent),
      ["gots/app", "gots/docs", "gots/site"],
      "the sheet lists every repository",
    )
    assert.equal(missing("[data-session-context]"), true, "context stays in the header's ring")
    assert.ok(find("[data-chat-name]"), "its name")
    assert.ok(find('[role="switch"]'), "and its mute, the one card the sheet holds")
    // The marks and the two endings are the bar's `…` now: the sheet draws none of them.
    assert.equal(missing("[data-chat-pin]"), true, "no Pin")
    assert.equal(missing("[data-session-resolve]"), true, "no Resolve")
    absentText("button", "Delete session")
    assert.equal(
      missing("[data-chat-archive]"),
      true,
      "and no archive: the session's Archive and Unarchive are the bar's `…`",
    )
  })
})

/**
 * Main is the bot's own conversation with its host, and it stays that: it may not be renamed, pinned,
 * archived or deleted from any surface (G2). Since its bar answers its title with the bot's settings
 * page rather than an Edit sheet (G13), it is offered no sheet at all — and no `…` either, since
 * there is nothing in it that is the reader's to mark or end.
 */
test("Main is offered no name, no pin, no archive, no menu and no sheet at all", async () => {
  await seed({
    id: "main-1",
    title: "Bot Chat",
    main: true,
    updatedAt: 11,
    hermesSessionId: "s-main",
  })
  globalThis.fetch = async () => json({})
  await mount(screen("main-1"), async () => {
    await until(async () => Boolean(find('[data-slot="header-title"]')), "Main's bar")
    assert.equal(missing("[data-chat-settings-open]"), true, "no press that opens an Edit sheet")
    assert.equal(
      missing("[data-chat-name]"),
      true,
      "no name field: the host's title is not ours to write",
    )
    assert.equal(missing("[data-chat-pin]"), true, "no pin: Main stands where it stands")
    assert.equal(missing("[data-chat-archive]"), true, "and no way to put it away")
    assert.equal(missing('[aria-label="Chat options"]'), true, "and no `…` at all")
    absentText("button", "Delete chat")
    assert.equal(missing('[role="dialog"]'), true, "and nothing a press on its title opens")
    // What the title answers instead is the page a bot itself is configured on.
    assert.equal(
      find('[data-slot="header-title"] a')?.getAttribute("href"),
      `/settings/bots/${bot.id}`,
      "the bot's own settings page, as the sidebar's Settings row opens it",
    )
  })
})

/**
 * The menu and the marks' writers are two ways in, so the refusal lives in the writers rather than in
 * the surface that offers the press: a pin or an archive written straight through — by a screen, a
 * queue or a caller this build has not written yet — is refused, and nothing is written at all.
 */
test("the writers refuse Main, and write nothing", async () => {
  await seed({ id: "main-1", title: "Bot Chat", main: true, createdAt: 1, updatedAt: 11 })
  globalThis.fetch = async () => json({})
  assert.equal(await setPinned("main-1", true), false, "a pin on Main is refused")
  await setArchived("main-1", true)
  const row = await db.conversations.get("main-1")
  assert.equal(row?.pinned, undefined, "and nothing was pinned")
  assert.equal(row?.pinnedAt, undefined)
  assert.equal(row?.archived, undefined, "nor put away")
  assert.equal(row?.main, true, "Main is still Main")
})
