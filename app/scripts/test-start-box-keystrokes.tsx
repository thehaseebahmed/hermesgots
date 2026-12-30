/**
 * A key typed in a start box draws the box and nothing above it. The box's hook runs in the page that
 * holds it: a bot's hub, which draws every place, or Lineup, which draws every bot's lists, so words
 * read in the hook drew all of that again on every key.
 */
import { countRenders } from "./component-renders.mjs"
import { openPlaceWriter } from "./place-writer-kit"

import assert from "node:assert/strict"
import test, { afterEach } from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes } from "react-router"

import { db, type Profile } from "@/lib/db"
import { pickBot } from "@/lib/layout-choice"
import { BotHubScreen } from "@/screens/bot-hub"
import { LineupScreen } from "@/screens/lineup-hub"
import { find, mount, settle } from "./component-kit"

// Hosts that never answer, so a test doesn't wait on the network.
globalThis.fetch = () => new Promise(() => undefined)

const profile = (id: string, name: string, at: number): Profile => ({
  id,
  name,
  baseUrl: `https://${id}.invalid/v1`,
  apiKey: "",
  model: "",
  botId: id,
  createdAt: at,
  updatedAt: at,
})
const ADA = profile("ada", "Ada", 1)
const BEN = profile("ben", "Ben", 2)

afterEach(async () => {
  await db.profiles.clear()
  localStorage.clear()
})

async function type(label: string, words: string) {
  const box = find(`textarea[aria-label="${label}"]`) as HTMLTextAreaElement
  assert.ok(box, `the box "${label}" is on screen`)
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
  for (let at = 1; at <= words.length; at += 1)
    await act(async () => {
      set?.call(box, words.slice(0, at))
      box.dispatchEvent(new Event("input", { bubbles: true }))
    })
  await settle()
  assert.equal(box.value, words, "the box holds what was typed")
}

const routes = (
  <Routes>
    <Route path="/all/*" element={<LineupScreen />} />
    <Route path="/bot/:botId/*" element={<BotHubScreen />} />
  </Routes>
)

test("typing in Lineup's Threads box draws the box, not every bot's lists", async () => {
  await db.profiles.bulkPut([ADA, BEN])
  await mount(<MemoryRouter initialEntries={["/all/threads"]}>{routes}</MemoryRouter>, async () => {
    await settle()
    await openPlaceWriter()
    await settle()
    const page = countRenders("LineupFor")
    const box = countRenders("StartBoxBase")

    await type("Start a new thread", "plan")
    assert.ok(box() >= 4, `the box drew for each key (${box()} times)`)
    assert.equal(page(), 0, `Lineup drew ${page()} times for 4 keys`)

    // The count moves when Lineup has to draw: picking a bot changes the send button it shows.
    // Without this, a counter that never counts would pass the check above.
    await act(async () => pickBot(BEN.id))
    await settle()
    assert.ok(page() > 0, "Lineup draws when what it shows changes")
  })
})

test("typing in a bot's Threads box draws the box, not the hub", async () => {
  await db.profiles.bulkPut([ADA])
  await mount(
    <MemoryRouter initialEntries={["/bot/ada/threads"]}>{routes}</MemoryRouter>,
    async () => {
      await settle()
      const hub = countRenders("BotHubFor")
      const box = countRenders("StartBoxBase")

      await type("Start a new thread with Ada", "plan")
      assert.ok(box() >= 4, `the box drew for each key (${box()} times)`)
      assert.equal(hub(), 0, `the hub drew ${hub()} times for 4 keys`)

      // "/" opens the pick menu, which the hub draws.
      await type("Start a new thread with Ada", "plan /")
      assert.ok(hub() > 0, "the hub draws when what it shows changes")
    },
  )
})
