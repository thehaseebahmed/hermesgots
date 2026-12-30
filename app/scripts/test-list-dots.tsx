/**
 * The two lists whose rows are read off a host — Research and Meetings — say their news at the row's
 * end, where the row's time stands, as the Code list and a bot's chats do (ADR 0203): the read point
 * this device holds against the row's own activity, and the time back once the item is read.
 *
 * Geometry is the Code flow's (`e2e/code-list.mjs`); this is the per-screen rule — each screen hands
 * `ItemRow` its `unread`, so dropping either screen's hand-back fails here rather than in a browser.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { MeetingsPage } from "@/routes/meetings"
import { ResearchPage } from "@/routes/research"
import { db } from "@/lib/db"
import { markRead } from "@/lib/read-marks"

import { botProfile, json, missing, mount, seedSettings, until } from "./component-kit.tsx"

/** The features the one plugin read answers with, both lists' own: the store caches them per bot. */
const BOTH = ["research", "meetings"]

const CREATED = 1_000
const MOVED = 2_000

const mission = (id: string, title: string) => ({
  id,
  type: "learn",
  input: "How do worktrees keep two branches apart?",
  title,
  goal: "Say how a worktree differs from a clone.",
  format: "guide",
  audience: "A developer",
  depth: "overview",
  outline: ["What a worktree is"],
  source_kinds: ["docs"],
  stage: "delivered",
  formats: ["guide"],
  found: 3,
  claims: 4,
  written: 2,
  created_at: CREATED,
  updated_at: MOVED,
  ledger: { sources: [], claims: [] },
  outputs: {},
})

const meeting = (id: string, title: string) => ({
  id,
  title,
  kind: "transcript",
  stage: "ready",
  parts: 0,
  parts_stored: 0,
  parts_done: 0,
  error: null,
  duration: 9,
  created_at: CREATED,
  updated_at: MOVED,
})

/** A bot's plugin answering the list the screen reads, and nothing else. */
function host(path: string, list: string, rows: Record<string, unknown>[], features: string[]) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/plugins/gots/info")) return json({ name: "gots", features })
    if (url.pathname.endsWith("/plugins/gots/projects")) return json({ projects: [] })
    if (url.pathname.endsWith(path)) return json({ object: list, [list]: rows, unavailable: null })
    return json({ error: { message: `no route for ${url.pathname}` } }, 404)
  }) as typeof fetch
}

async function seed(settings: Record<string, unknown>) {
  await seedSettings({ developer: true, activeProfileId: "bot-1", ...settings })
  await db.profiles.clear()
  await db.profiles.bulkPut([botProfile("a", { id: "bot-1", botId: "bot-1", name: "A bot" })])
}

const screen = (path: string) => (
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="research" element={<ResearchPage />} />
      <Route path="meetings" element={<MeetingsPage />} />
    </Routes>
  </MemoryRouter>
)

/** The one row the list drew, and what stands at its end. */
const row = () => document.querySelector('[data-slot="row-unread"], [data-slot="row-when"]')

test(
  "a mission read before its last activity wears the dot where its time stood",
  async () => {
    await seed({})
    host("/plugins/gots/research", "missions", [mission("r_1", "Worktrees, explained")], BOTH)
    markRead("r_1", CREATED)
    await mount(screen("/research"), async () => {
      await until(async () => Boolean(row()), "the row")
      assert.ok(
        document.querySelector('[data-slot="row-unread"] [data-unread]'),
        "the dot stands in the row's end slot",
      )
      const time = document.querySelector('[data-slot="row-when"]')
      assert.ok(time, "and the time still says how long ago")
      assert.ok(time.classList.contains("text-info"), "wearing the dot's own blue")
    })

    markRead("r_1", MOVED)
    await mount(screen("/research"), async () => {
      await until(async () => Boolean(row()), "the row")
      assert.ok(missing("[data-unread]"), "read: no dot")
      const time = document.querySelector('[data-slot="row-when"]')
      assert.ok(time, "and the time stands at the row's end")
      assert.ok(time.classList.contains("text-muted-foreground"), "in the muted grey")
    })
  },
)

test(
  "a meeting read before its last activity wears the dot where its time stood",
  async () => {
    await seed({ meetings: true })
    host("/plugins/gots/meetings", "meetings", [meeting("m_1", "Sprint retro")], BOTH)
    markRead("m_1", CREATED)
    await mount(screen("/meetings"), async () => {
      await until(async () => Boolean(row()), "the row")
      assert.ok(
        document.querySelector('[data-slot="row-unread"] [data-unread]'),
        "the dot stands in the row's end slot",
      )
      const time = document.querySelector('[data-slot="row-when"]')
      assert.ok(time, "and the time still says how long ago")
      assert.ok(time.classList.contains("text-info"), "wearing the dot's own blue")
    })

    markRead("m_1", MOVED)
    await mount(screen("/meetings"), async () => {
      await until(async () => Boolean(row()), "the row")
      assert.ok(missing("[data-unread]"), "read: no dot")
      const time = document.querySelector('[data-slot="row-when"]')
      assert.ok(time, "and the time stands at the row's end")
      assert.ok(time.classList.contains("text-muted-foreground"), "in the muted grey")
    })
  },
)
