/**
 * Every place that waits on its host says so. A host that has not answered yet leaves loading rows
 * under the title in both layouts, never a blank page that reads as broken.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { db, type Profile } from "@/lib/db"
import { BotHubScreen } from "@/screens/bot-hub"
import { LineupScreen } from "@/screens/lineup-hub"
import { setLayout, type Layout } from "@/lib/layout-choice"
import { find, mount, until } from "./component-kit"

/** What the plugin offers is known; every other read is still on its way. */
const features = ["projects", "routines", "research", "meetings", "canvas", "shelf"]
globalThis.fetch = (async (input: RequestInfo | URL) =>
  String(input).endsWith("/plugins/gots/info")
    ? new Response(JSON.stringify({ features }), {
        headers: { "Content-Type": "application/json" },
      })
    : new Promise<Response>(() => undefined)) as typeof fetch

const bot = (id: string, createdAt: number): Profile => ({
  id,
  name: id,
  baseUrl: `https://${id}.invalid/v1`,
  apiKey: id,
  model: "",
  botId: id,
  createdAt,
  updatedAt: 1,
})

const LAYOUTS: Record<Layout, string> = { lineup: "/all", spotlight: "/bot/ada" }
for (const [layout, base] of Object.entries(LAYOUTS))
  for (const place of features)
    test(`${place} in ${layout} shows loading rows while its host is slow`, async () => {
      await db.profiles.bulkPut([bot("ada", 1), bot("ben", 2)])
      setLayout(layout as Layout)
      await mount(
        <MemoryRouter initialEntries={[`${base}/${place}`]}>
          <Routes>
            <Route path="/all/*" element={<LineupScreen />} />
            <Route path="/bot/:botId/*" element={<BotHubScreen />} />
          </Routes>
        </MemoryRouter>,
        async () => {
          await until(() => Boolean(find("main [data-skeleton]")), "loading rows are on the page")
          assert.ok(find("main [data-skeleton] .sr-only")?.textContent, "and are said aloud")
        },
      )
    })
