/**
 * A device opened cold: nothing of it in the canvas store yet, and a bot that has not answered. What
 * the app draws in that moment is the copy this device kept — the Canvas list's tile and a canvas's
 * page — and, where there is nothing kept, the words that say it is waiting rather than that the bot
 * holds none. A file of its own, and in its own process, because "no sweep has answered yet" is a
 * state only the cases before every answer can be in.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { canvasCacheKey, canvasListKey, recordOf } from "@/lib/canvas-cache"
import { connectionKey } from "@/lib/connection"
import { db } from "@/lib/db"
import type { Canvas, CanvasRecord } from "@/lib/canvases"
import { CanvasPage, CanvasView } from "@/routes/canvas"

import {
  atWidth,
  botProfile,
  find,
  mount,
  pinnedHost,
  seedSettings,
  serveOnCue,
  settle,
  text,
  until,
} from "./component-kit.tsx"

const PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Tip</title>
    <meta name="viewport" content="width=device-width, initial-scale=1">
  </head>
  <body><h1>Tip</h1></body>
</html>`

/** The canvas as this device last read it: its page, its version, its chat and its own data. */
const KEPT: Canvas = {
  id: "c1",
  profileId: "bot-1",
  title: "A tip calculator",
  version: 3,
  pinned: false,
  archived: false,
  vault: false,
  at: 5,
  createdAt: 1,
  sessionId: "gots-chat-1",
  chatId: "chat-1",
  canUndo: true,
  html: PAGE,
  tools: [],
}

/**
 * One bot of the case's own — the store is one for the whole run, so a bot by another id is never
 * a list another case already painted — and whatever of its canvases this case says the device kept:
 * the rows a list answers and one canvas's own record with its page. No sweep has run, so nothing of
 * it is in the store.
 */
async function seedCold(id: string, kept: { rows?: CanvasRecord[]; canvas?: Canvas } = {}) {
  await seedSettings({ activeProfileId: id })
  await db.profiles.clear()
  await db.conversations.clear()
  await db.canvasCache.clear()
  const bot = botProfile(id, { id, botId: id })
  await db.profiles.put(bot)
  if (kept.rows)
    await db.canvasCache.put({
      key: canvasListKey(bot),
      connection: connectionKey(bot),
      canvases: kept.rows,
    })
  if (kept.canvas)
    await db.canvasCache.put({
      key: canvasCacheKey(bot, kept.canvas.id),
      connection: connectionKey(bot),
      canvasId: kept.canvas.id,
      canvas: kept.canvas,
    })
  return bot
}

/** The Canvas list at its own address: where a device with nothing kept is sent first. */
const list = () => (
  <MemoryRouter initialEntries={["/canvas"]}>
    <Routes>
      <Route path="/canvas" element={<CanvasPage />} />
    </Routes>
  </MemoryRouter>
)

/** One canvas's page, at its own address. */
const view = (id: string) => (
  <MemoryRouter initialEntries={[`/canvas/${id}`]}>
    <Routes>
      <Route path="/canvas/:id" element={<CanvasView />} />
    </Routes>
  </MemoryRouter>
)

test(
  "an empty copy says Loading…, not No canvases yet",
  // First in the file: the store is one for the whole run, and "no sweep has answered yet" is a state
  // only the case that runs before every answer can be in.
  atWidth(390, async () => {
    // Nothing kept and nothing answered: the list waits rather than saying its bot holds no
    // canvases, and the empty answer it is waiting for is what lets it say so.
    await seedCold("canvas-copy-empty", { rows: [] })
    const answer = serveOnCue(pinnedHost([]))
    await mount(list(), async () => {
      try {
        await until(() => text().includes("Loading…"), "the list to wait for its first answer")
        assert.doesNotMatch(text(), /No canvases yet/, "and to claim nothing before it has one")
      } finally {
        await answer()
      }
      await until(() => text().includes("No canvases yet."), "the empty answer to land")
    })
  }),
)

test(
  "the Canvas list draws a kept tile before its bot answers",
  atWidth(390, async () => {
    // A tile is a record, and the record this device kept is on screen at once: a bot that hasn't
    // answered is no reason for the list to look like one that holds nothing.
    const bot = "canvas-cold-tile"
    const id = "c-cold-tile"
    await seedCold(bot, { rows: [recordOf({ ...KEPT, id, profileId: bot })] })
    const answer = serveOnCue(pinnedHost([]))
    await mount(list(), async () => {
      try {
        await until(() => text().includes(KEPT.title), "the tile, before the bot has answered")
        assert.doesNotMatch(text(), /No canvases yet\./, "not a bot that holds none")
        assert.doesNotMatch(text(), /Loading…/, "and not a list still waiting on it")
      } finally {
        await answer()
        await settle()
      }
    })
  }),
)

test(
  "a canvas's kept page opens with the host away",
  atWidth(390, async () => {
    // The page this device kept draws with every request to the host failing: the open does not wait
    // on a bot that isn't answering, and no sweep has landed to name the canvas either.
    const bot = "canvas-cold-open"
    const id = "c-cold-open"
    await seedCold(bot, { canvas: { ...KEPT, id, profileId: bot } })
    const asked: string[] = []
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      asked.push(String(input))
      throw new TypeError("Failed to fetch")
    }) as unknown as typeof fetch
    await mount(view(id), async () => {
      await until(
        () =>
          (find("iframe[data-canvas-frame]")?.getAttribute("srcdoc") ?? "").includes("<h1>Tip</h1>"),
        "the kept page to draw",
      )
      assert.ok(asked.length > 0, "the host was asked, and answered nothing")
    })
  }),
)
