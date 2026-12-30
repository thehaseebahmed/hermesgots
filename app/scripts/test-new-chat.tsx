import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter } from "react-router"

import { AppRoutes } from "@/App"
import { SETUP_COPY } from "@/components/chat/empty-states"
import { NEW_CHAT_PATH } from "@/lib/list-screens"
import { db, getSettings, type Profile } from "@/lib/db"
import { linesFor } from "@/lib/greeting"
import { anySession } from "./chat-next-host.ts"
import {
  Nav,
  Path,
  botProfile,
  click,
  composerField,
  find,
  findAll,
  missing,
  mount,
  nav,
  path,
  requests,
  seedChats,
  text,
  type,
  until,
  wordsOf,
} from "./component-kit.tsx"

const alpha = botProfile("alpha", {
  id: "bot-alpha",
  botId: "crumb",
  name: "Alpha",
  createdAt: 2,
})
const zeta = botProfile("zeta", { id: "bot-zeta", botId: "pixel", name: "Zeta", createdAt: 1 })
const kiwi = {
  ...botProfile("kiwi", { id: "bot-kiwi", botId: "bubble", name: "Kiwi", createdAt: 3 }),
  baseUrl: "",
  apiKey: "",
}

async function seed(bots: Profile[], active: string | null = null) {
  await seedChats([], { bots, active: active ?? "" })
  await db.drafts.clear()
}

const picker = () => find('[data-slot="composer-slot"] button[aria-label^="Bot: "]')
const pickerSays = () => picker()?.getAttribute("aria-label") ?? ""
const offered = () => findAll('[data-popup-form] [role="radio"]').map((row) => wordsOf(row))
const pane = () => find("[data-new-start] .pt-24")
const face = () => pane()?.querySelector('[role="img"]')?.getAttribute("aria-label") ?? null
const line = () => wordsOf(pane()?.querySelector("p:last-of-type") ?? null)
const linesOf = (bot: Profile) => linesFor(bot.botId)

async function pickBot(name: string) {
  await click(picker())
  await until(async () => offered().length > 0, "the picker's bots")
  await click(
    findAll('[data-popup-form] [role="radio"]').find((row) => wordsOf(row) === name) ?? null,
  )
}

const screen = () => (
  <MemoryRouter initialEntries={[NEW_CHAT_PATH]}>
    <Path />
    <Nav />
    <AppRoutes />
  </MemoryRouter>
)

test("New chat opens on the last bot picked, its face over its composer", async () => {
  await seed([alpha, zeta], zeta.id)
  await mount(screen(), async () => {
    await until(async () => Boolean(picker()), "the picker above the composer")
    assert.equal(path(), NEW_CHAT_PATH, "the address the screen is drawn at")
    assert.equal(pickerSays(), "Bot: Zeta", "the picker names the bot the device last picked")
    assert.equal(face(), "Pixel", "whose face stands over the composer")
    assert.ok(linesOf(zeta).includes(line()), "and one of its own lines is said under it")
    assert.ok(
      findAll('[data-slot="header-title"]').some((one) => wordsOf(one) === "New chat"),
      "the bar names the screen an address can be reloaded at",
    )
  })
})

test("a first run opens on the first bot the picker lists, not the oldest record", async () => {
  await seed([alpha, zeta], null)
  await mount(screen(), async () => {
    await until(async () => Boolean(picker()), "the picker above the composer")
    await click(picker())
    await until(async () => offered().length === 2, "the picker's bots")
    assert.deepEqual(offered(), ["Alpha", "Zeta"], "the bots by name, Alpha first")
    assert.equal(pickerSays(), "Bot: Alpha", "and the one New chat opens on is that first bot")
    assert.equal(face(), "Crumb", "whose face is drawn")
    assert.ok(linesOf(alpha).includes(line()), "with one of its own lines")
  })
})

test("a device with no enabled bot comes to rest on Home, where one is made", async () => {
  await seed([{ ...alpha, disabled: true }], alpha.id)
  await mount(screen(), async () => {
    await until(async () => path() === "/", "Home")
    assert.equal(nav(), "REPLACE:/", "stepped onto it, so back is not the start screen again")
    assert.ok(missing('[data-slot="composer-slot"]'), "and no composer to send from")
  })
})

test("a reloaded start screen leads back to Home", async () => {
  await seed([alpha, zeta], zeta.id)
  await mount(screen(), async () => {
    await until(async () => Boolean(picker()), "the start screen")
    const back = find('button[aria-label="Back"]')
    assert.ok(back, "the bar carries a way back an address can be reloaded at")
    await click(back)
    await until(async () => path() === "/", "Home the control lands, with no step to take")
  })
})

test("a device that has never picked a bot still draws New chat", async () => {
  await seed([alpha, zeta], null)
  const row = await db.settings.get("settings")
  if (row) {
    delete row.activeProfileId
    await db.settings.put(row)
  }
  await mount(screen(), async () => {
    await until(async () => Boolean(picker()), "the picker above the composer")
    assert.equal(pickerSays(), "Bot: Alpha", "the first bot the picker lists")
    assert.equal(face(), "Crumb", "whose face is drawn")
  })
})

test("a stored pick since turned off falls to the first bot the picker lists", async () => {
  await seed([alpha, { ...zeta, disabled: true }], zeta.id)
  await mount(screen(), async () => {
    await until(async () => Boolean(picker()), "the picker above the composer")
    assert.equal(pickerSays(), "Bot: Alpha", "a bot nothing can be picked from is no default")
    assert.equal(face(), "Crumb", "so the first bot in the list is the one drawn")
    await click(picker())
    await until(async () => offered().length === 1, "the picker's bots")
    assert.deepEqual(offered(), ["Alpha"], "and the bot turned off is offered nowhere")
  })
})

test("a pick swaps the face, the line and the field, and the first bot's words come back", async () => {
  await seed([alpha, zeta], alpha.id)
  await mount(screen(), async () => {
    await until(async () => pickerSays() === "Bot: Alpha", "Alpha's new chat")
    await type(composerField(), "half a thought for Alpha")
    const said = line()
    assert.ok(linesOf(alpha).includes(said), "Alpha's own line")

    await pickBot("Zeta")
    await until(async () => pickerSays() === "Bot: Zeta", "the picker on the bot picked")
    assert.equal(face(), "Pixel", "the face the pick draws")
    assert.ok(linesOf(zeta).includes(line()), "its line under it, in place of the last one")
    assert.notEqual(line(), said, "which is no line the last bot says")
    assert.equal(composerField()?.value, "", "and the field is that bot's own, empty")
    assert.equal((await getSettings()).activeProfileId, zeta.id, "the pick is the device's bot now")

    await pickBot("Alpha")
    await until(async () => pickerSays() === "Bot: Alpha", "the picker back on Alpha")
    assert.equal(face(), "Crumb", "Alpha's face again")
    await until(
      async () => composerField()?.value === "half a thought for Alpha",
      "the words typed for Alpha, under its own draft key",
    )
  })
})

test("nothing is written before the first send, and one send makes one chat of the bot on screen", async () => {
  await seed([alpha, zeta], zeta.id)
  const host = anySession()
  await mount(screen(), async () => {
    await until(async () => pickerSays() === "Bot: Zeta", "Zeta's new chat")
    assert.equal(await db.conversations.count(), 0, "opening New chat makes nothing")
    await pickBot("Alpha")
    await until(async () => pickerSays() === "Bot: Alpha", "the pick")
    assert.equal(await db.conversations.count(), 0, "and a pick makes nothing either")

    await type(composerField(), "Where do I start?")
    await click(find('button[aria-label="Send"]'))
    await until(async () => (await db.conversations.count()) === 1, "the chat the send made")
    const [chat] = await db.conversations.toArray()
    assert.equal(chat.profileId, alpha.id, "one chat, of the bot on screen rather than the one left")
    await until(
      async () => nav() === `REPLACE:/c/${chat.id}`,
      "the address replaced by the chat's own",
    )
    const session = host.hostFor(chat.hermesSessionId)
    await until(async () => session.asked.runs === 1, "the thread sent the message as a turn")
    assert.deepEqual(
      session.latest.body?.input,
      [{ role: "user", content: "Where do I start?" }],
      "the message handed over, on the chat's own session",
    )
    await until(async () => requests().length > 0, "the turn drawn")
    assert.deepEqual(requests(), ["Where do I start?"], "as the chat's first turn")
  })
})

test("a bot with no server keeps the picker above the setup copy, and no composer", async () => {
  await seed([kiwi, zeta], kiwi.id)
  await mount(screen(), async () => {
    await until(async () => text().includes(SETUP_COPY), "the setup copy")
    assert.equal(pickerSays(), "Bot: Kiwi", "the picker still names the bot it opened on")
    assert.equal(face(), "Bubble", "and its face stands over the copy")
    assert.ok(missing('textarea[aria-label="Message"]'), "with no field to type in")
    assert.ok(missing('button[aria-label="Send"]'), "and nothing to send")

    await pickBot("Zeta")
    await until(async () => Boolean(composerField()), "the composer of a bot that answers")
    assert.equal(face(), "Pixel", "the face the pick draws")
    assert.ok(linesOf(zeta).includes(line()), "with its own line")
  })
})
