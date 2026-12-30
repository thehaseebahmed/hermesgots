/**
 * The Charm behind Developer Settings' switch, as the APK sees it. `android-bridge` stands in for the
 * phone, so `charmAvailable()` is true and the switch is the only thing left between the app and the
 * charm's surfaces: off draws none of them, on draws every one it drew before the switch existed.
 *
 * The web's half of the rule is `test-charm-settings.tsx`'s: with no radio to reach a charm with, no
 * switch can put a row on the menu, whatever this file's settings say.
 */
import "./android-bridge.ts"
// A charm this phone paired, written before the app's own charm store is read.
import "./linked-charm.ts"
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { ConversationList } from "@/components/conversation-list"
import { CharmRoute } from "@/routes/charm"
import { SettingsPage } from "@/routes/settings"
import { db, getSettings } from "@/lib/db"
import { click, find, mount, seedSettings, settle, text, until } from "./component-kit.tsx"

const at = (entry: string) => (
  <MemoryRouter initialEntries={[entry]}>
    <Routes>
      <Route path="/settings/:section?/:botId?/:tab?/:sub?" element={<SettingsPage />} />
    </Routes>
  </MemoryRouter>
)

test.beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedSettings({ developer: true })
})

test("Developer's Charm switch is off until someone turns it on, and writes the setting", async () => {
  await mount(at("/settings/developer"), async () => {
    await settle()
    const toggle = switchOf("charm")
    assert.ok(toggle, "the page draws the switch")
    assert.equal(toggle.getAttribute("aria-checked"), "false", "off on a device nobody set up")
    assert.ok(
      text().includes("Its settings, its firmware and the Charm it feeds"),
      "the row says what it holds",
    )
    await click(toggle)
    await until(async () => (await getSettings()).charm === true, "the switch is written")
    await settle()
    assert.equal(switchOf("charm")?.getAttribute("aria-checked"), "true", "and the row shows it on")
  })
})

/**
 * The switch a `SwitchRow` draws for `id`. The row hands its id to base-ui's own root, which puts it
 * on the input it hides and leaves the control beside it nameless — so the control is the one the
 * row's label holds.
 */
const switchOf = (id: string) =>
  find(`#${id}`)?.closest("label")?.querySelector('[role="switch"]') ?? null

test("with the switch off, the menu carries no charm row and no charm section", async () => {
  await mount(at("/settings"), async () => {
    await settle()
    assert.ok(text().includes("Appearance"), "the menu drew")
    assert.ok(!text().includes("Charm"), "no Charm row")
  })
  await mount(at("/settings/charm"), async () => {
    await settle()
    assert.ok(text().includes("Appearance"), "the charm's address is the menu")
    assert.ok(!text().includes("pairs with the Android app"), "and not the section")
  })
  await mount(at("/settings/charm-firmware"), async () => {
    await settle()
    assert.ok(text().includes("Appearance"), "the firmware's address is the menu too")
  })
})

test("with the switch on, the menu carries the charm row and its section", async () => {
  await seedSettings({ developer: true, charm: true })
  await mount(at("/settings"), async () => {
    await settle()
    assert.ok(text().includes("Charm"), "the menu's row is back")
  })
  await mount(at("/settings/charm"), async () => {
    await settle()
    assert.ok(text().includes("Desk charm"), "and the section behind it names the paired charm")
  })
})

test("Developer's own charm rows follow the switch: Debug Charm and the tests are off with it", async () => {
  await mount(at("/settings/developer"), async () => {
    await settle()
    assert.ok(!text().includes("Debug Charm"), "no Debug Charm row")
    assert.ok(!text().includes("Charm tests"), "and no Charm tests")
  })
  await seedSettings({ developer: true, charm: true })
  await mount(at("/settings/developer"), async () => {
    await settle()
    const page = text()
    assert.ok(page.includes("Debug Charm"), "the Debug Charm row is back")
    assert.ok(page.includes("Charm tests"), "and the Charm tests with it")
    assert.ok(page.includes("Test Approval Alert"), "an approval can be drawn on demand")
    assert.ok(page.includes("Test Question Alert"), "and so can a question")
    // Each row says what the charm will draw, so the developer knows which card is coming: the
    // approval's pair and the handoff, or the handoff alone.
    assert.ok(
      page.includes("Allow once, Deny and Show on Phone"),
      "the approval's buttons are named",
    )
    assert.ok(page.includes("Show on Phone alone"), "and the question's one")
  })
  await mount(at("/settings/debug-charm"), async () => {
    await settle()
    assert.ok(text().includes("Debug Charm"), "and its screen, at its own address")
  })
})

/** The drawer, as the app draws it: the sidebar's rows, with nothing else of the shell around them. */
const drawer = () => (
  <MemoryRouter initialEntries={["/"]}>
    <ConversationList />
  </MemoryRouter>
)

/**
 * `/charm`, behind the gate the app's route puts in front of it, and `/` to land on when it refuses.
 */
const charmScreen = () => (
  <MemoryRouter initialEntries={["/charm"]}>
    <Routes>
      <Route path="/" element={<p>the home screen</p>} />
      <Route path="/charm" element={<CharmRoute />} />
    </Routes>
  </MemoryRouter>
)

test("the Charm row and /charm follow the switch, with a charm already paired", async () => {
  await mount(drawer(), async () => {
    await settle()
    assert.ok(!text().includes("Charm"), "no Charm row with the switch off")
  })
  await mount(charmScreen(), async () => {
    await settle()
    assert.equal(text(), "the home screen", "and its address is the home screen")
  })
  await seedSettings({ developer: true, charm: true })
  await mount(drawer(), async () => {
    await settle()
    assert.ok(text().includes("Charm"), "the row is back with the switch on")
  })
  await mount(charmScreen(), async () => {
    await settle()
    assert.ok(text().includes("Charm"), "and the screen its row opens")
  })
})
