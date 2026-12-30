/**
 * A section's picker opens on the bot last picked in that section — never the bot a chat or another
 * section last moved to — and on the first bot its picker lists until one is picked there.
 *
 * The fixtures' ids and linking order both run against their names (Zed is linked first and has the
 * smallest id), so a screen that fell back to either would open on Zed rather than on Ava.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes } from "react-router"

import { MeetingsPage } from "@/routes/meetings"
import { ResearchPage } from "@/routes/research"
import { db, deleteProfile, getSettings } from "@/lib/db"

import {
  atMode,
  botProfile,
  click,
  find,
  findAll,
  findText,
  json,
  mount,
  PHONE_AND_TABLET_IN_BOTH_MODES,
  seedSettings,
  until,
  wordsOf,
} from "./component-kit.tsx"

const fetchStub = async (input: RequestInfo | URL) => {
  const url = new URL(String(input))
  if (url.pathname.endsWith("/plugins/gots/info"))
    return json({ name: "gots", features: ["meetings", "research"] })
  if (url.pathname.endsWith("/plugins/gots/projects")) return json({ projects: [] })
  if (url.pathname.endsWith("/plugins/gots/meetings"))
    return json({ object: "gots.meetings", meetings: [], unavailable: null })
  if (url.pathname.endsWith("/plugins/gots/research"))
    return json({ missions: [], unavailable: null })
  return json({ error: { message: `no route for ${url.pathname}` } }, 404)
}

/** Zed is active, linked first and holds the smallest id; Ava is first by name. */
async function seed() {
  await seedSettings({ developer: true, meetings: true, activeProfileId: "bot-a" })
  await db.profiles.clear()
  await db.profiles.bulkPut([
    botProfile("a", { id: "bot-a", botId: "bot-1", name: "Zed", createdAt: 1 }),
    botProfile("m", { id: "bot-m", botId: "bot-2", name: "Mia", createdAt: 2 }),
    botProfile("z", { id: "bot-z", botId: "bot-3", name: "Ava", createdAt: 3 }),
  ])
  globalThis.fetch = fetchStub as typeof fetch
}

const meetings = (
  <MemoryRouter initialEntries={["/meetings"]}>
    <Routes>
      <Route path="meetings" element={<MeetingsPage />} />
    </Routes>
  </MemoryRouter>
)

const research = (
  <MemoryRouter initialEntries={["/research"]}>
    <Routes>
      <Route path="research" element={<ResearchPage />} />
    </Routes>
  </MemoryRouter>
)

/** The bot the sheet's pick stands on, as its pill says it: the section's picker is one dropdown. */
const chosen = () => pill()?.getAttribute("aria-label")?.replace(/^Bot: /, "") ?? null
const offered = () => findAll("[data-bot-picker] [data-bot] button")

/** The sheet's pick is the app's one dropdown (ADR 0258): open it, press the bot's row. */
async function pickBot(name: string) {
  await click(pill())
  await until(() => offered().length === 3, "the picker's bots")
  await click(offered().find((one) => wordsOf(one).includes(name)) ?? null)
}

async function openSheet() {
  await until(async () => Boolean(findText("button", "New meeting")), "the list's button")
  await click(findText("button", "New meeting"))
  await until(async () => Boolean(pill()), "the sheet's bot pick")
}

async function closeSheet() {
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
  })
  await until(async () => !find('[role="dialog"]'), "the sheet closed")
}

const pill = () => find('button[aria-label^="Bot: "]')
const pillSays = () => pill()?.getAttribute("aria-label")

for (const { width, dark, said } of PHONE_AND_TABLET_IN_BOTH_MODES) {
  test(`Meetings opens on its own last pick, else the first bot listed, at ${said}`, async () => {
    await atMode(width, dark, async () => {
      await seed()
      await mount(meetings, async () => {
        await openSheet()
        assert.equal(chosen(), "Ava", "the first bot listed, not the active or first linked")
        await pickBot("Mia")
        await until(async () => chosen() === "Mia", "the pick lands")
        await closeSheet()
        await openSheet()
        assert.equal(chosen(), "Mia", "the section's own pick, kept")
      })
      const settings = await getSettings()
      assert.equal(settings.sectionBots?.meetings, "bot-m")
      assert.equal(settings.activeProfileId, "bot-a", "the active bot never moved")

      await db.profiles.update("bot-m", { disabled: true })
      await mount(meetings, async () => {
        await openSheet()
        assert.equal(chosen(), "Ava", "a pick turned off falls back to the first listed")
      })
    })
  })
}

test("Research keeps a pick of its own, apart from Meetings' and from the active bot", async () => {
  await atMode(390, false, async () => {
    await seed()
    await mount(research, async () => {
      await until(async () => Boolean(pill()), "the picker's pill")
      assert.equal(pillSays(), "Bot: Ava", "the first bot listed, not the active or first linked")
      await click(pill())
      const offered = () => findAll('[role="dialog"] [role="radio"]')
      await until(async () => offered().length === 3, "the picker's bots")
      await click(offered().find((one) => wordsOf(one) === "Mia") ?? null)
      await until(async () => pillSays() === "Bot: Mia", "the pick lands")
    })
    const settings = await getSettings()
    assert.equal(settings.sectionBots?.research, "bot-m")
    assert.equal(settings.sectionBots?.meetings, undefined, "Meetings picked nothing")
    assert.equal(settings.activeProfileId, "bot-a", "the active bot never moved")

    await mount(research, async () => {
      await until(async () => Boolean(pill()), "the picker's pill again")
      assert.equal(pillSays(), "Bot: Mia", "the section's own pick, kept across a mount")
    })
    await mount(meetings, async () => {
      await openSheet()
      assert.equal(chosen(), "Ava", "Research's pick is not Meetings'")
    })
  })
})

test("a deleted bot is forgotten by every section that picked it", async () => {
  await atMode(390, false, async () => {
    await seed()
    await seedSettings({ sectionBots: { research: "bot-m", meetings: "bot-m", canvas: "bot-z" } })
    await deleteProfile("bot-m")
    assert.deepEqual((await getSettings()).sectionBots, { canvas: "bot-z" })
  })
})
