/**
 * Developer's two sections are behind the switch that reveals the menu row, so a typed address with
 * the switch off lands back on the menu rather than drawing a screen the device cannot use. The menu
 * row is gated separately, which is why this reads the address rather than the list.
 *
 * The page's own switches are read here too, and no layout switch is offered: there is one layout.
 *
 * The settings row's own writes are read at the foot, beside the screen that hides them: what
 * `adoptAppearance` keeps of another device's record, and which of this device's writes move the
 * appearance clock the account carries.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import {
  adoptAppearance,
  db,
  DEFAULT_SETTINGS,
  getSettings,
  saveAppearance,
  saveSettings,
} from "@/lib/db"
import type { SidebarLayoutRecord } from "@/lib/sidebar-layout"
import { syncedAppearance } from "@/lib/sync"
import { DeveloperSettings, SettingsPage } from "@/routes/settings"
import {
  Path,
  botProfile,
  click,
  find,
  findAll,
  findText,
  mount,
  path,
  seedSettings,
  settle,
  text,
  until,
  withToasts,
  wordsOf,
} from "./component-kit.tsx"

const at = (entry: string) => (
  <MemoryRouter initialEntries={[entry]}>
    <Path />
    <Routes>
      <Route path="/settings/:section?/:botId?/:tab?/:sub?" element={<SettingsPage />} />
    </Routes>
  </MemoryRouter>
)

const LAYOUT = "Bot Chat v1"
const PICKER = "Composer Model Picker"

/** The row a title names, as the label Base UI wraps its switch in. */
const rowOf = (title: string) =>
  findAll("label").find((one) => (one.textContent ?? "").includes(title)) ?? null
const switchOf = (title: string) => rowOf(title)?.querySelector('[role="switch"]') ?? null

const developerPage = (
  <MemoryRouter initialEntries={["/settings/developer"]}>
    <DeveloperSettings />
  </MemoryRouter>
)

for (const section of ["developer", "network"])
  test(`/settings/${section} with the switch off lands on the menu`, async () => {
    await seedSettings({ developer: false })
    await mount(at(`/settings/${section}`), async () => {
      await settle()
      assert.equal(path(), "/settings", "the address falls back to the menu")
    })
  })

test("the Developer screen offers no AFK Workflows row", async () => {
  await seedSettings({ developer: true })
  await mount(at("/settings/developer"), async () => {
    await settle()
    // A boolean, not a node: a failing assertion must not print a whole DOM tree.
    assert.equal(
      Boolean(find("#afk-workflows-label")),
      false,
      "the switch is gone with the library",
    )
  })
})

test("the Developer page lists no bot by how it is heard", async () => {
  await seedSettings({ developer: true })
  await db.profiles.clear()
  await db.profiles.put(botProfile("developer-connection"))
  await mount(at("/settings/developer"), async () => {
    await settle()
    assert.equal(
      Boolean(find('[data-setting="connection"]')),
      false,
      "a bot's connection is its own page's row now, not the Developer page's",
    )
    assert.doesNotMatch(text(), /Polling/, "and no bot is listed by how it hears")
  })
})

test("the Developer section lists no Bot Chat v1 switch", async () => {
  await seedSettings({ developer: true })
  await mount(at("/settings/developer"), async () => {
    await settle()
    assert.equal(switchOf(LAYOUT), null, "the retired layout's switch is gone")
    assert.ok(!find("#bot-chat-v1"), "and no row carries its id")
  })
})

test("/settings/developer with the switch on draws it", async () => {
  await seedSettings({ developer: true })
  await mount(at("/settings/developer"), async () => {
    await settle()
    assert.equal(path(), "/settings/developer", "the address is kept")
    assert.doesNotMatch(text(), /Flat chat list/, "and nothing names the list the app has lost")
    assert.ok(switchOf("Show progress reminders"), "the page's own switches are still drawn")
    assert.equal(
      Boolean(rowOf("Show progress reminders")?.textContent?.includes("Labs")),
      false,
      "with no pill: it is no lab feature",
    )
    assert.ok(!findText("label", "Bot threads"), "the old switch is gone")
    assert.ok(
      !findText("label", "New chat screen"),
      "and the chat screen's, which every chat a bot can be called for opens on",
    )
  })
})

test("the Composer Model Picker row sits below Show progress reminders and is off until it is turned on", async () => {
  await seedSettings({ developer: true })
  await mount(at("/settings/developer"), async () => {
    await settle()
    const row = rowOf(PICKER)
    assert.ok(row, "the Developer page offers the Composer Model Picker switch")
    assert.equal(
      rowOf("Show progress reminders")?.nextElementSibling,
      row,
      "drawn directly under the reminders' own row",
    )
    assert.match(
      wordsOf(row),
      /Composer Model Picker/,
      "the row names the switch as the request did",
    )
    assert.equal(
      switchOf(PICKER)?.getAttribute("aria-checked"),
      "false",
      "off until it is turned on",
    )
    await click(switchOf(PICKER))
    assert.equal(switchOf(PICKER)?.getAttribute("aria-checked"), "true", "on once it is pressed")
  })
  const stored = await db.settings.get("settings")
  assert.equal(stored?.composerModelPicker, true, "and the press wrote the switch's own key")
  // A fresh mount reads the row back, so the write reached the store rather than one page's state.
  await mount(at("/settings/developer"), async () => {
    await settle()
    assert.equal(
      switchOf(PICKER)?.getAttribute("aria-checked"),
      "true",
      "on where the page opens again",
    )
  })
})

test("the AFK switch sits under the lab switches, off until a developer turns it on", async () => {
  await seedSettings({ developer: true, afk: false })
  await mount(at("/settings/developer"), async () => {
    await settle()
    const row = rowOf("AFK")
    assert.ok(row, "the Developer page offers AFK's switch")
    assert.equal(
      rowOf("Meetings")?.nextElementSibling,
      row,
      "drawn directly under the lab switches",
    )
    assert.equal(
      Boolean(row?.textContent?.includes("Labs")),
      false,
      "and wearing no pill: it hides a shipped feature, not a lab one",
    )
    assert.match(wordsOf(row), /AFK/, "the row names the mode it draws")
    assert.match(
      wordsOf(row),
      /A project works its own ready tasks while you are away/,
      "and says what turning it on draws",
    )
    assert.equal(
      switchOf("AFK")?.getAttribute("aria-checked"),
      "false",
      "off until it is turned on",
    )
    await click(switchOf("AFK"))
    assert.equal(switchOf("AFK")?.getAttribute("aria-checked"), "true", "on once it is pressed")
  })
  const stored = await db.settings.get("settings")
  assert.equal(stored?.afk, true, "and the press wrote the switch's own key")
  // A fresh mount reads the row back, so the write reached the store rather than one page's state.
  await mount(at("/settings/developer"), async () => {
    await settle()
    assert.equal(
      switchOf("AFK")?.getAttribute("aria-checked"),
      "true",
      "on where the page opens again",
    )
  })
})

test("the Typing animation switch sits under AFK, on until a developer turns it off", async () => {
  await seedSettings({ developer: true })
  await mount(at("/settings/developer"), async () => {
    await settle()
    const row = rowOf("Typing animation")
    assert.ok(row, "the Developer page offers the switch")
    assert.equal(rowOf("AFK")?.nextElementSibling, row, "drawn directly under AFK's own row")
    assert.match(wordsOf(row), /Typing animation/, "the row names what it paces")
    assert.match(
      wordsOf(row),
      /Replies type out a word at a time/,
      "and says what turning it on draws",
    )
    assert.equal(
      switchOf("Typing animation")?.getAttribute("aria-checked"),
      "true",
      "on until it is turned off: the pacing is what ships",
    )
    await click(switchOf("Typing animation"))
    assert.equal(
      switchOf("Typing animation")?.getAttribute("aria-checked"),
      "false",
      "off once it is pressed",
    )
  })
  const stored = await db.settings.get("settings")
  assert.equal(stored?.typingAnimation, false, "and the press wrote the switch's own key")
  // A fresh mount reads the row back, so the write reached the store rather than one page's state.
  await mount(at("/settings/developer"), async () => {
    await settle()
    assert.equal(
      switchOf("Typing animation")?.getAttribute("aria-checked"),
      "false",
      "off where the page opens again",
    )
  })
  // Back to the app as it ships, which is what the cases after this one read it as.
  await seedSettings({})
})

test("Hide developer settings writes developer and netLog alone", async () => {
  await seedSettings({ developer: true, netLog: true })
  // A device that turned the flat list on under an older build keeps the dead key in its row.
  await db.table("settings").update("settings", { legacyChat: true })
  await mount(developerPage, async () => {
    const hide = findText("button", "Hide developer settings")
    assert.ok(hide, "the hide control is on the page")
    await click(hide)
  })
  const stored = await db.settings.get("settings")
  assert.equal(stored?.developer, false, "the Developer section is hidden")
  assert.equal(stored?.netLog, false, "and the network log with it")
  assert.equal("legacyChat" in (stored ?? {}), false, "and the retired layout key is shed")
})

test("the hide button takes Remove server's shape, and Device state sits with Sync server", async () => {
  await seedSettings({ developer: true })
  await mount(developerPage, async () => {
    const hide = findText("button", "Hide developer settings")
    assert.ok(hide, "the hide control is on the page")
    assert.ok(hide.classList.contains("h-11"), "a full-height button")
    assert.ok(hide.classList.contains("rounded-full"), "in the app's pill")
    assert.equal(
      hide.classList.contains("text-destructive"),
      false,
      "not destructive: hiding a section removes nothing",
    )
    assert.ok(
      hide.querySelector('svg[data-icon="inline-start"]'),
      "with its icon at the inline start",
    )
    const groupOf = (label: string) =>
      findAll("[data-settings-group]").find((group) => (group.textContent ?? "").includes(label))
    const sync = groupOf("Sync server")
    const device = groupOf("Device state")
    assert.ok(sync && device, "both rows are drawn")
    assert.equal(sync, device, "and one group holds them")
  })
})

test("unlocking Developer says nothing in passing", async () => {
  await seedSettings({ developer: false })
  await withToasts(async (said) => {
    await mount(at("/settings"), async () => {
      const label = () => findAll("button").find((one) => one.textContent?.startsWith("Gots v"))
      assert.ok(label(), "the version label sits at the foot of the menu")
      for (let tap = 0; tap < 5; tap += 1) await click(label() as HTMLElement)
      await until(async () => Boolean((await getSettings())?.developer), "the switch to unlock")
      assert.deepEqual(said, [], "and nothing said for it: the Developer row appearing is the word")
    })
  })
})

test("a member whose shape this build knows is kept, and one it does not is dropped", async () => {
  await seedSettings({ steerByDefault: false, breakReminders: false })
  const layout: SidebarLayoutRecord = {
    version: 1,
    hidden: ["code"],
    order: ["meetings", "projects", "code", "canvas", "research"],
  }
  // The record another device wrote: a switch, a string where a switch belongs, and the layout.
  const pulled = syncedAppearance({
    ...DEFAULT_SETTINGS,
    appearanceAt: 7,
    steerByDefault: true,
    breakReminders: true,
    sidebarLayout: layout,
  })
  await adoptAppearance({ ...pulled.appearance.value, breakReminders: "yes" }, pulled.appearance.at)
  const adopted = await getSettings()
  assert.equal(adopted.steerByDefault, true, "a switch whose shape this build knows is kept")
  assert.equal(adopted.breakReminders, false, "and a value shaped like no switch is dropped")
  assert.deepEqual(adopted.sidebarLayout, layout, "the layout comes through the round trip equal")
  assert.equal(adopted.appearanceAt, 7, "with the appearance clock moved")
})

test("an appearance write moves the clock, and a write that changed nothing leaves it", async () => {
  // The clock starts a moment in the past, so "it moved" is a fact about the write rather than about
  // two reads landing in the same millisecond.
  await seedSettings({ appearanceAt: 1, steerByDefault: false })
  // Every field already matches, so there is nothing for the account to carry and the write is
  // skipped — which is what holds the sidebar's Reset where the record is today's list already
  // (`sidebar-edit.tsx`).
  await saveSettings({ steerByDefault: false })
  assert.equal(
    (await getSettings()).appearanceAt,
    1,
    "a write that changed nothing leaves the clock",
  )
  await saveAppearance({ steerByDefault: true })
  const saved = await getSettings()
  assert.equal(saved.steerByDefault, true, "a switch the account carries is written")
  assert.ok(
    (saved.appearanceAt ?? 0) > 1,
    "and the clock moves with it, which is the one thing sync reads the change from",
  )
})

/**
 * The page's per-bot cards say which host serves a bot once, as every list of bots does (ADR 0258):
 * two hosts' sealed defaults are both Hermes, so each host's card is captioned by it and its rows read
 * the name alone. The page keeps the model timeout; a bot's connection is a row on its own page now
 * (ADR 0259).
 */
test("the per-bot cards head their bots by host, and a row reads the name alone", async () => {
  await seedSettings({ developer: true })
  await db.profiles.clear()
  await db.profiles.bulkPut([
    botProfile("one", {
      id: "bot-one",
      name: "Hermes",
      baseUrl: "https://hermes.one.test/v1",
      hostId: "h-one",
      createdAt: 1,
    }),
    botProfile("two", {
      id: "bot-two",
      name: "Hermes",
      baseUrl: "https://hermes.two.test/v1",
      hostId: "h-two",
      createdAt: 2,
    }),
  ])
  await mount(developerPage, async () => {
    await settle()
    const sections = findAll('[data-slot="bot-host"]')
    assert.equal(sections.length, 2, "the model-timeout card, one per host")
    assert.deepEqual(
      [...new Set(sections.map((section) => section.querySelector("p")?.textContent))],
      ["one", "two"],
      "each card is captioned by its host, by the name that tells the two apart",
    )
    assert.ok(
      sections.every((section) => !(section.textContent ?? "").includes("Hermes (")),
      "and no row glues a host to the name it says",
    )
  })
})
