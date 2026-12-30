/**
 * The app's one sidebar (ADR 0326): moving between Lineup and a bot's screens on a wide screen keeps
 * the same sidebar element and changes only what it shows; a screen with no hub draws none, and a
 * phone draws none beside its page.
 */
import assert from "node:assert/strict"
import test, { afterEach, beforeEach } from "node:test"
import { act, useEffect } from "react"
import { MemoryRouter, Route, Routes, useNavigate } from "react-router"

import { HubShell } from "@/components/hub"
import { db, type Profile } from "@/lib/db"
import { setLayout } from "@/lib/layout-choice"
import { BotHubScreen } from "@/screens/bot-hub"
import { LineupScreen } from "@/screens/lineup-hub"
import { find, mount, settle, until } from "./component-kit"

globalThis.fetch = (async () =>
  new Response(JSON.stringify({ error: { message: "none" } }), { status: 404 })) as typeof fetch

const profile = (id: string, name: string, at: number): Profile => ({
  id,
  name,
  baseUrl: `https://${id}.invalid/v1`,
  apiKey: "k",
  model: "",
  botId: id,
  createdAt: at,
  updatedAt: at,
})

let go: (to: string | number) => void = () => {}
function Steer() {
  const navigate = useNavigate()
  useEffect(() => {
    go = (to) => void (typeof to === "number" ? navigate(to) : navigate(to))
  }, [navigate])
  return null
}

const app = (at: string) => (
  <MemoryRouter initialEntries={[at]}>
    <Steer />
    <HubShell>
      <Routes>
        <Route path="/all/*" element={<LineupScreen />} />
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        <Route path="/away" element={<p data-away>Away</p>} />
      </Routes>
    </HubShell>
  </MemoryRouter>
)
const sidebar = () => find('aside[aria-label="Sidebar"]')
const move = async (to: string | number) => {
  await act(async () => go(to))
  await settle()
}

let wasRect: typeof HTMLElement.prototype.getBoundingClientRect
const width = (px: number) => {
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width: px, height: 900, top: 0, left: 0, right: px, bottom: 900, x: 0, y: 0 }) as DOMRect
}

beforeEach(async () => {
  wasRect = HTMLElement.prototype.getBoundingClientRect
  await db.profiles.bulkPut([profile("ada", "Ada", 1), profile("ben", "Ben", 2)])
})
afterEach(async () => {
  HTMLElement.prototype.getBoundingClientRect = wasRect
  setLayout("spotlight")
  await db.profiles.clear()
})

test("Lineup and a bot's screens share one sidebar", async () => {
  setLayout("lineup")
  width(1400)
  await mount(app("/all/chat"), async () => {
    await until(() => Boolean(sidebar()), "a desktop draws the sidebar")
    const first = sidebar()
    assert.equal(document.querySelectorAll('aside[aria-label="Sidebar"]').length, 1)
    await move("/bot/ada/canvas")
    await until(() => !find("[data-device] [data-device]"), "the hub takes the shell's device")
    assert.equal(sidebar(), first, "opening a bot's page keeps the same sidebar")
    await move(-1)
    assert.equal(sidebar(), first, "coming back to Lineup keeps it too")
    assert.equal(document.querySelectorAll('aside[aria-label="Sidebar"]').length, 1)
  })
})

test("switching bots in Spotlight keeps the sidebar", async () => {
  setLayout("spotlight")
  width(1400)
  await mount(app("/bot/ada/chat"), async () => {
    await until(() => Boolean(sidebar()), "a desktop draws the sidebar")
    const first = sidebar()
    await move("/bot/ben/chat")
    assert.equal(sidebar(), first)
    await until(
      () => sidebar()?.textContent?.includes("Ben") === true,
      "the same sidebar now shows Ben",
    )
  })
})

test("a screen with no hub draws no sidebar, and a phone draws none beside its page", async () => {
  setLayout("spotlight")
  width(1400)
  await mount(app("/bot/ada/chat"), async () => {
    await until(() => Boolean(sidebar()), "a desktop draws the sidebar")
    await move("/away")
    await until(() => !sidebar(), "the sidebar leaves with the last hub")
    assert.ok(find("[data-away]"))
  })
  width(600)
  await mount(app("/bot/ada/chat"), async () => {
    await settle()
    assert.equal(sidebar(), null)
  })
})

test("a hub that leaves and comes straight back keeps the sidebar", async () => {
  const { createSideHost } = await import("@/components/side-host")
  const host = createSideHost<string>()
  const hub = {}
  host.set(hub, "Ada")
  // What a remount does, as React's strict effects do in development.
  host.release(hub)
  host.set(hub, "Ada")
  await new Promise((resolve) => setTimeout(resolve, 40))
  assert.equal(host.get(), "Ada")
  host.release(hub)
  await new Promise((resolve) => setTimeout(resolve, 40))
  assert.equal(host.get(), undefined, "once it is gone for a frame, the sidebar goes")
})

test("a sheet opened on a wide screen spans the sidebar too", async () => {
  setLayout("spotlight")
  width(1400)
  await mount(app("/bot/ada/chat"), async () => {
    await until(() => Boolean(sidebar()), "a desktop draws the sidebar")
    await act(async () => {
      sidebar()
        ?.querySelector("button")
        ?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
    })
    await settle()
    const add = [...document.querySelectorAll("button")].find((b) => b.textContent === "New bot")
    assert.ok(add, "Roster offers a new bot")
    await act(async () => {
      add.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
    })
    await settle()
    const layer = find("[data-shell-layer]")
    assert.ok(layer?.childElementCount, "the sheet is drawn in the shell's layer")
    assert.ok(layer?.parentElement?.contains(sidebar()), "the layer's box holds the sidebar")
  })
})
