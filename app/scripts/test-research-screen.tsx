/**
 * The Research list's Bar: Research is a lab feature, so the screen hands the Bar its `lab` and the
 * Bar draws the Labs pill beside the title — the one place the mark is drawn (ADR 0187). The screen
 * never wraps its own heading in `LabLabel`; the assertion stands on the mounted screen, so it fails
 * if the list stops passing the flag, even while `ChatHeader` itself draws a lab bar correctly.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { ResearchPage } from "@/routes/research"
import { db } from "@/lib/db"

import {
  atWidth,
  botProfile,
  find,
  json,
  mount,
  seedSettings,
  until,
} from "./component-kit.tsx"

const mission = (id: string, title: string) => ({
  id,
  type: "learn",
  input: "How do worktrees keep two branches apart?",
  title,
  goal: "Say how a worktree differs from a clone.",
  format: "guide",
  audience: "A developer",
  depth: "overview",
  outline: ["What a worktree is", "How it differs from a clone"],
  source_kinds: ["docs"],
  stage: "delivered",
  formats: ["guide"],
  found: 3,
  claims: 4,
  written: 2,
  created_at: 1_000,
  ledger: { sources: [], claims: [] },
  outputs: {},
})

/** A bot's plugin with these missions, as the list reads them. */
function host(missions: Record<string, unknown>[]) {
  const fetch = async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/plugins/gots/info"))
      return json({ name: "gots", features: ["research"] })
    if (url.pathname.endsWith("/plugins/gots/research")) return json({ missions, unavailable: null })
    return json({ error: { message: `no route for ${url.pathname}` } }, 404)
  }
  return { fetch }
}

async function seed(plugin: ReturnType<typeof host>) {
  await seedSettings({ developer: true, activeProfileId: "bot-1" })
  await db.profiles.clear()
  await db.profiles.bulkPut([botProfile("a", { id: "bot-1", botId: "bot-1", name: "A bot" })])
  globalThis.fetch = plugin.fetch as typeof fetch
}

const screen = () => (
  <MemoryRouter initialEntries={["/research"]}>
    <Routes>
      <Route path="research" element={<ResearchPage />} />
    </Routes>
  </MemoryRouter>
)

test(
  "the Research list's bar names the screen and wears the Labs pill",
  atWidth(390, async () => {
    await seed(host([mission("r_1", "Worktrees, explained")]))
    await mount(screen(), async () => {
      await until(async () => Boolean(find('[data-slot="header-title"]')), "the list's bar")
      const title = find('[data-slot="header-title"]')!
      assert.match(title.textContent ?? "", /Research/, "the bar names the screen")
      assert.match(
        title.textContent ?? "",
        /Labs/,
        "and wears the Labs pill: the screen passes `lab` to the Bar",
      )
    })
  }),
)
