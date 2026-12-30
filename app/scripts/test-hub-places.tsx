/**
 * A bot's hub runs a place's hook from the place's first visit, not before: opening one chat (as
 * Lineup does, with a fresh hub each time) used to run every place's hook on every draw. A place
 * that has been drawn stays mounted, so what it holds is still there when you come back to it.
 */
import { countRenders } from "./component-renders.mjs"

import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes, useNavigate, type NavigateFunction } from "react-router"

import { setLayout } from "@/lib/layout-choice"
import { db, type Profile } from "@/lib/db"
import { BotHubScreen } from "@/screens/bot-hub"
import { click, find, mount, settle } from "./component-kit"

setLayout("spotlight")

// Hosts that never answer, so a test doesn't wait on the network.
globalThis.fetch = () => new Promise(() => undefined)

let go: NavigateFunction = () => undefined
function Steer() {
  go = useNavigate()
  return null
}

const bot: Profile = {
  id: "p1",
  name: "Hermes",
  baseUrl: "https://p1.invalid/v1",
  apiKey: "",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
}

async function type(box: HTMLTextAreaElement, words: string) {
  assert.ok(box, "the box is on screen")
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
  await act(async () => {
    set?.call(box, words)
    box.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await settle()
}

const place = (name: string) => find(`nav[aria-label="Places"] button[aria-label="${name}"]`)

test("a place's hook runs from its first visit, and the place stays once drawn", async () => {
  await db.profiles.bulkPut([bot, { ...bot, id: "p2", botId: "p2", name: "Scout", createdAt: 2 }])
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/chat"]}>
      <Steer />
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await settle()
      const places = countRenders("Place")
      const hub = countRenders("BotHubFor")

      await type(find('textarea[aria-label="Message Hermes"]') as HTMLTextAreaElement, "/")
      assert.ok(hub() > 0, "the hub drew")
      assert.equal(places(), 0, "no place other than Chat ran while Chat was the page")

      await click(place("Canvas"))
      assert.equal(find("main h1")?.textContent, "Canvas", "Canvas opened")
      assert.ok(places() > 0, "Canvas runs once it is visited")

      // Back on Chat, Canvas stays: it draws with the hub, drawing nothing, and keeps its state.
      await click(place("Chat"))
      const left = places()
      await type(find('textarea[aria-label="Message Hermes"]') as HTMLTextAreaElement, "plan /")
      assert.ok(places() > left, "Canvas is still there, kept, while Chat is the page")

      // Another bot starts from its own first visits: Hermes's Canvas doesn't run for Scout.
      await act(async () => void go("/bot/p2/chat"))
      await settle()
      const before = places()
      await type(find('textarea[aria-label="Message Scout"]') as HTMLTextAreaElement, "plan /")
      assert.equal(places(), before, "no place runs for Scout until Scout's is visited")
    },
  )
  await db.profiles.clear()
})

test("a hosted page with no box draws no foot", async () => {
  await db.profiles.bulkPut([bot])
  const wasRect = HTMLElement.prototype.getBoundingClientRect
  // A desktop, where the foot is drawn only around a box.
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width: 1400, height: 900, top: 0, left: 0, right: 1400, bottom: 900, x: 0, y: 0 }) as DOMRect
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/chat"]}>
        <Steer />
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        assert.ok(find('aside[aria-label="Sidebar"]'), "a desktop draws the sidebar")
        const feet = () => document.querySelectorAll(".m-foot").length
        assert.equal(feet(), 1, "Chat's box stands in a foot")
        await act(async () => void go("/bot/p1/profile"))
        await settle()
        assert.equal(feet(), 0, "Profile, which has no box, has no foot")
      },
    )
  } finally {
    HTMLElement.prototype.getBoundingClientRect = wasRect
    await db.profiles.clear()
  }
})
