/**
 * A canvas page that asks for a library draws with it inside its frame: the frame reads the page's
 * asks, loads the sources they name, and inlines them where the asks stood (ADR 0147).
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { db, type Profile } from "@/lib/db"
import { BotHubScreen } from "@/screens/bot-hub"

import { mount, until } from "./component-kit"

const PAGE = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>Chart</title></head>
  <body>
    <h1>Chart</h1>
    <script data-canvas-lib="chart"></script>
    <script>window.Chart && new Chart(document.createElement("canvas"), {})</script>
  </body>
</html>`

const RECORD = {
  id: "c1",
  title: "Chart",
  session_id: "s1",
  chat_id: "",
  version: 1,
  pinned: false,
  archived: false,
  vault: false,
  builds: true,
  foreign: false,
  at: Date.now(),
  docs_at: 0,
  has_widget: false,
  widget: null,
}

const PROFILE: Profile = {
  id: "p1",
  name: "Hermes",
  baseUrl: "https://libraries.invalid/v1",
  ["apiKey"]: "test-key",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
}

test("a page asking for chart draws with Chart.js in its frame", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    const at = url.indexOf("/api/plugins/gots")
    const path = at >= 0 ? url.slice(at + "/api/plugins/gots".length) : new URL(url).pathname
    if (path === "/info") return new Response(JSON.stringify({ features: ["canvas"] }))
    if (path === "/canvases") return new Response(JSON.stringify({ canvases: [RECORD] }))
    if (path.startsWith("/canvases/c1?") || path === "/canvases/c1")
      return new Response(
        JSON.stringify({ canvas: { ...RECORD, html: PAGE, tools: [], grants: [] } }),
      )
    if (path === "/canvases/c1/builds") return new Response(JSON.stringify({ builds: [] }))
    if (path === "/canvases/c1/data") return new Response(JSON.stringify({ collections: [] }))
    return new Response(JSON.stringify({}), { status: 404 })
  }) as typeof fetch

  try {
    await db.profiles.put(PROFILE)
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/canvas/c1"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        // The page is read through the device's copy of host answers, so it lands a write later.
        await until(
          () => Boolean(document.querySelector("iframe[data-canvas-frame]")),
          "the page frame is drawn",
        )
        const frame = document.querySelector("iframe[data-canvas-frame]")
        assert.ok(frame, "the page frame is drawn")
        const drawn = frame.getAttribute("srcdoc") ?? ""
        assert.match(drawn, /window\.Chart=/, "Chart.js is inlined where the ask stood")
        assert.doesNotMatch(
          document.body.textContent ?? "",
          /doesn’t draw yet/,
          "and the screen no longer says the library is missing",
        )
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})
