/**
 * A canvas with the host away: the copy this device kept draws at once, the header says
 * the bot isn't answering, and a page's write is refused rather than queued — there is no queue. The
 * copy is written by every read and write the host answers, and goes with the bot that answered it.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes } from "react-router"

import { AppShell } from "@/components/app-shell"
import { BRIDGE_MESSAGE, type CanvasDoc } from "@/lib/canvas-bridge"
import { awayLine } from "@/lib/away"
import {
  cachedCanvas,
  cachedList,
  canvasCacheKey,
  canvasListKey,
  forgetCanvas,
  keepCanvas,
  recordOf,
} from "@/lib/canvas-cache"
import { cachedDocs, keepDocs, keepWrite } from "@/lib/canvas-docs"
import {
  drainCanvas,
  drainOutbox,
  enqueueWrite,
  holdOutboxBound,
  holdWriteCooldown,
} from "@/lib/canvas-outbox"
import {
  canvasMarkWrites,
  deleteCanvas,
  refreshCanvas,
  refreshCanvases,
  undoCanvas,
  useCanvasRecord,
  useCanvasStore,
  writeCanvasData,
  type Canvas,
  type CanvasRecord,
} from "@/lib/canvases"
import { connectionKey } from "@/lib/connection"
import { holdLive, noteChange } from "@/lib/live"
import { db, deleteProfile, updateProfile } from "@/lib/db"
import { CanvasEdit, CanvasPage, CanvasView } from "@/routes/canvas"

import {
  atWidth,
  botProfile,
  click,
  find,
  findText,
  json,
  missing,
  mount,
  pinnedHost,
  seedSettings,
  serveOnCue,
  settle,
  text,
  until,
  withNotes,
  withToasts,
  wordsOf,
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

const DOC: CanvasDoc = { collection: "items", id: "one", doc: { n: 1 }, at: 3 }

/** The canvas as this device last read it: its page, its version, its tools and its own data. */
const KEPT = {
  id: "c1",
  profileId: "bot-1",
  title: "A tip calculator",
  version: 3,
  pinned: false,
  hidden: false,
  at: 5,
  createdAt: 1,
  sessionId: "gots-chat-1",
  chatId: "chat-1",
  canUndo: true,
  html: PAGE,
  tools: ["files.search"],
}

/** The bot, its canvas's chat, and no copy left over from another case. */
async function seedCanvasChat(name: string, id = KEPT.id) {
  await seedSettings()
  await db.profiles.clear()
  await db.profiles.put(botProfile(name))
  await db.messages.clear()
  await db.conversations.clear()
  await db.canvasCache.clear()
  await db.canvasDocs.clear()
  await db.canvasSweeps.clear()
  await db.canvasOutbox.clear()
  await db.conversations.put({
    id: "chat-1",
    profileId: "bot-1",
    title: KEPT.title,
    titleEdited: true,
    hermesSessionId: KEPT.sessionId,
    createdAt: 1,
    updatedAt: 2,
    changedAt: 2,
    canvasId: id,
  })
  return (await db.profiles.get("bot-1"))!
}

/** The canvas as its host answers it, at the version and clock the host is at. */
const hostAnswer = (
  docs: CanvasDoc[] = [DOC],
  at: { version: number; at: number } = { version: KEPT.version, at: KEPT.at },
) => ({
  id: KEPT.id,
  title: KEPT.title,
  session_id: KEPT.sessionId,
  chat_id: KEPT.chatId,
  version: at.version,
  pinned: false,
  hidden: false,
  at: at.at,
  created_at: KEPT.createdAt,
  html: PAGE,
  tools: KEPT.tools,
  can_undo: at.version > 1,
  data: docs,
})

interface Host {
  docs: CanvasDoc[]
  calls: { shape: string; args: Record<string, unknown> }[]
  version?: number
  at?: number
  /** Holds the next one-canvas read until it is released, so a slow read can be raced. */
  holdRead?: () => Promise<void>
  /** Holds the next call until it is released, so two writes can be raced. */
  holdCall?: () => Promise<void>
}

/** The bot's plugin, as far as a canvas's screen asks it: its features, the list, one canvas, a call. */
function serveCanvases(host: Host) {
  host.version ??= KEPT.version
  host.at ??= KEPT.at
  const here = () => ({ version: host.version!, at: host.at! })
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/info")) return json({ version: "0.113.0", features: ["canvas"] })
    if (/\/canvases\/[^/]+\/call$/.test(url.pathname)) {
      const body = JSON.parse(String(init?.body)) as {
        shape: string
        args: { collection: string; id: string; doc: unknown }
      }
      host.calls.push(body)
      if (host.holdCall) {
        const held = host.holdCall
        host.holdCall = undefined
        await held()
      }
      const result =
        body.shape === "data.put"
          ? { ...body.args, at: 100 }
          : { collection: body.args.collection, id: body.args.id, removed: true }
      host.docs =
        body.shape === "data.put"
          ? [...host.docs.filter((row) => row.id !== body.args.id), result]
          : host.docs.filter((row) => row.id !== body.args.id)
      return json({ object: "gots.canvas.call", result })
    }
    if (/\/canvases\/[^/]+\/undo$/.test(url.pathname)) {
      host.version! -= 1
      host.at! += 4
      return json({ object: "gots.canvas", canvas: hostAnswer(host.docs, here()) })
    }
    if (/\/canvases\/[^/]+$/.test(url.pathname)) {
      // A held read answers the version and the clock the host had when it was asked, as a slow one
      // would: the answer can land after the canvas has moved on.
      const snapshot = here()
      if (host.holdRead) {
        const held = host.holdRead
        host.holdRead = undefined
        await held()
      }
      return json({ object: "gots.canvas", canvas: hostAnswer(host.docs, snapshot) })
    }
    if (/\/canvases$/.test(url.pathname))
      return json({ object: "gots.canvases", canvases: [hostAnswer(host.docs, here())] })
    return json({ error: { message: "no route" } }, 404)
  }) as unknown as typeof fetch
}

function serveNothing(asked: string[]) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    asked.push(String(input))
    throw new TypeError("Failed to fetch")
  }) as unknown as typeof fetch
}

/**
 * Runs `body` with the write window at `ms` — none at all is `0`, which is how a case gets past the
 * fifteen seconds the app really waits — and puts the real window back however the body ends. A case
 * that ran under a window of none would otherwise hand every case after it one.
 */
function withCooldown(ms: number, body: () => Promise<void>) {
  return async () => {
    const ends = holdWriteCooldown(ms)
    try {
      await body()
    } finally {
      ends()
    }
  }
}

const screenFor = (id: string) => (
  <MemoryRouter initialEntries={[`/canvas/${id}`]}>
    <Routes>
      <Route path="/canvas/:id" element={<CanvasView />} />
    </Routes>
  </MemoryRouter>
)

const screen = screenFor(KEPT.id)

/** The canvas's own page on its phone: the screen that says a record is still being read. */
const editFor = (id: string) => (
  <MemoryRouter initialEntries={[`/canvas/${id}/edit`]}>
    <Routes>
      <Route path="/canvas/:id/edit" element={<CanvasEdit />} />
    </Routes>
  </MemoryRouter>
)

const drawn = () => find("iframe[data-canvas-frame]")?.getAttribute("srcdoc") ?? ""

/** The page's own half, stood in for: what the app posts back is what the page would have settled on. */
function speak(collect: { reply: number; ok: boolean; error?: string; value?: unknown }[]) {
  const page = (find("iframe[data-canvas-frame]") as HTMLIFrameElement).contentWindow
  assert.ok(page, "the frame has a window of its own")
  Object.defineProperty(page, "postMessage", {
    configurable: true,
    value: (data: { reply: number; ok: boolean; error?: string; value?: unknown }) =>
      collect.push(data),
  })
  return (data: unknown) =>
    act(async () => {
      window.dispatchEvent(new window.MessageEvent("message", { data, source: page }))
    })
}

/** A canvas host whose first `misses` reads of the page get no answer and every one after lands. */
function serveAfterMisses(misses: number, reads: number[] = []) {
  const from = reads.length
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (/\/canvases\/c1$/.test(url.pathname)) {
      reads.push(Date.now())
      if (reads.length - from <= misses) throw new TypeError("Failed to fetch")
      return json({ object: "gots.canvas", canvas: hostAnswer() })
    }
    return json({ error: { message: "no route" } }, 404)
  }) as unknown as typeof fetch
  return reads
}

/**
 * A canvas kept at an id of its own, with the page this case gives it — or no page at all. The store
 * is one for the whole run, so a case that seeds a canvas by another id never draws the page a case
 * before it read.
 */
async function seedKeptCopy(name: string, id: string, canvas: Canvas) {
  const bot = await seedCanvasChat(name)
  await db.canvasCache.put({
    key: canvasCacheKey(bot, id),
    connection: connectionKey(bot),
    canvasId: id,
    canvas,
  })
  return bot
}

/** The canvas as a list keeps it — its record with the pin, and no page — for a sidebar row. */
const PINNED_RECORD: CanvasRecord = {
  ...recordOf(KEPT),
  title: "A pinned tip calculator",
  pinned: true,
}

/**
 * A bot with the list this device kept for it, on an id of its own: the store is one for the whole
 * run, so the rows a case seeds are never the rows another case is still drawing.
 */
async function seedKeptList(id: string, rows: CanvasRecord[]) {
  await seedSettings({ activeProfileId: id })
  await db.profiles.clear()
  await db.profiles.put(botProfile(id, { id, botId: id }))
  await db.conversations.clear()
  await db.canvasCache.clear()
  const bot = (await db.profiles.get(id))!
  await db.canvasCache.put({
    key: canvasListKey(bot),
    connection: connectionKey(bot),
    canvases: rows.map((row) => ({ ...row, profileId: id })),
  })
  return bot
}

/** The app as a tablet draws it: the shell and its sidebar, which draws the pins, and Canvas's screens. */
const shell = (entries: string[]) => (
  <MemoryRouter initialEntries={entries}>
    <Routes>
      <Route element={<AppShell />}>
        <Route path="canvas" element={<CanvasPage />} />
        <Route path="canvas/:id" element={<CanvasView />} />
        <Route path="*" element={<p data-elsewhere />} />
      </Route>
    </Routes>
  </MemoryRouter>
)

/** The row the sidebar draws a pinned canvas as, or nothing where it draws none. */
const pinnedRow = (id: string) => find(`a[data-canvas-pinned][href="/canvas/${id}"]`)

test(
  "a pinned row paints before its bot answers",
  atWidth(900, async () => {
    // The row is drawn from the copy this device kept: a bot that hasn't answered yet is no reason
    // for the pin to be missing, and an answer that names nothing of it is what takes it away.
    // Its own id, since the answer calls that canvas gone for the rest of the run.
    const id = "c-pinned-copy"
    await seedKeptList("canvas-copy-pinned", [{ ...PINNED_RECORD, id }])
    const answer = serveOnCue(pinnedHost([]))
    await mount(shell(["/canvas"]), async () => {
      try {
        await until(() => Boolean(pinnedRow(id)), "the pinned row, before the bot has answered")
      } finally {
        await answer()
      }
      await until(() => !pinnedRow(id), "the row an answer that named nothing of it takes away")
    })
  }),
)

test(
  "the list read paints the copy this device kept before a bot answers",
  async () => {
    // One entry point: a read of the lists paints this device's copy first and asks the bots after,
    // so a screen that only asks for the lists has its rows before any answer. The paint is not a
    // second thing each screen has to remember to call.
    const id = "c-painted-by-the-read"
    await seedKeptList("canvas-painted-by-the-read", [{ ...PINNED_RECORD, id }])
    const answer = serveOnCue(pinnedHost([]))
    function Kept() {
      const { canvases } = useCanvasStore()
      return <p data-kept>{canvases.map((canvas) => canvas.id).join(",")}</p>
    }
    await mount(<Kept />, async () => {
      const read = refreshCanvases()
      try {
        await act(async () => {
          await new Promise((done) => setTimeout(done, 300))
        })
        assert.match(
          find("[data-kept]")?.textContent ?? "",
          new RegExp(id),
          "the kept row, before a bot has answered",
        )
      } finally {
        await answer()
        await read
      }
    })
  },
)

test(
  "a canvas with a page kept draws it while a read is out",
  atWidth(390, async () => {
    // The page this device holds is on screen before the bot answers, and nothing over it says it is
    // being read: the read that is still out is marked in the head instead, once it is slow enough to
    // be worth saying.
    const id = "c-kept-reading"
    await seedKeptCopy("canvas-reading-kept", id, { ...KEPT, id })
    const answer = serveOnCue(pinnedHost([]))
    await mount(screenFor(id), async () => {
      try {
        await until(() => Boolean(find("iframe[data-canvas-frame]")), "the kept page to draw")
        assert.doesNotMatch(
          find("[data-canvas-page]")?.textContent ?? "",
          /Loading…/,
          "the pane says no loading words over a page it draws",
        )
        await until(
          () => Boolean(find("[data-canvas-reading]")),
          "the head to mark the read that is still out",
        )
        // Words, not a spinner: the page under it is drawn, so nothing on this screen is busy.
        assert.equal(
          wordsOf(find("[data-canvas-reading]")),
          "Syncing",
          "the head says the read is out in words",
        )
        assert.ok(
          missing("[data-canvas-reading] svg"),
          "and draws no spinner over a page it already has",
        )
      } finally {
        await answer()
      }
    })
  }),
)

test(
  "a canvas with nothing kept says Loading…",
  atWidth(390, async () => {
    // A record this device kept names a canvas whose page it never held: the pane waits with
    // "Loading…" rather than saying it is reading words of its own.
    const id = "c-no-page"
    await seedKeptCopy("canvas-reading-empty", id, recordOf({ ...KEPT, id }))
    const answer = serveOnCue(pinnedHost([]))
    await mount(screenFor(id), async () => {
      try {
        await until(
          () => (find("[data-canvas-page]")?.textContent ?? "").includes("Loading…"),
          "the pane to say Loading…",
        )
        assert.equal(
          wordsOf(find("[data-canvas-page]")),
          "Loading…",
          "the pane's line is the loading words, and nothing else",
        )
      } finally {
        await answer()
      }
    })
  }),
)

test(
  "the edit screen marks only its own canvas's read, never another bot's list",
  atWidth(390, async () => {
    // A sweep is every bot's list, and a bot whose list is slow is no read of a canvas another bot
    // answered at once: the record is drawn, its own GET has landed, and there is nothing to say.
    const id = "c-mark-own-read"
    await seedSettings()
    await db.profiles.clear()
    await db.conversations.clear()
    await db.canvasCache.clear()
    const here = botProfile("canvas-mark-own")
    const away = botProfile("canvas-mark-other", { id: "bot-2", botId: "bot-2" })
    await db.profiles.bulkPut([here, away])
    await db.canvasCache.put({
      key: canvasListKey(here),
      connection: connectionKey(here),
      canvases: [recordOf({ ...KEPT, id })],
    })
    await db.canvasCache.put({
      key: canvasCacheKey(here, id),
      connection: connectionKey(here),
      canvasId: id,
      canvas: { ...KEPT, id },
    })
    let slowLists = 0
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith("/info")) return json({ version: "0.113.0", features: ["canvas"] })
      if (url.pathname.endsWith("/canvases")) {
        if (!url.host.startsWith("canvas-mark-other"))
          return json({ object: "gots.canvases", canvases: [{ ...hostAnswer(), id }] })
        slowLists += 1
        await new Promise((done) => setTimeout(done, 1_500))
        return json({ object: "gots.canvases", canvases: [] })
      }
      if (/\/canvases\/[^/]+$/.test(url.pathname))
        return json({ object: "gots.canvas", canvas: { ...hostAnswer(), id } })
      return json({ error: { message: "no route" } }, 404)
    }) as unknown as typeof fetch
    await mount(editFor(id), async () => {
      await until(() => Boolean(find("[data-canvas-options-open]")), "the record to draw")
      // The open's own sweep is out, and it is this canvas's read: nothing here names its bot until
      // it answers. It is marked, and settles when the other bot's slow list does — which is also
      // when this device first knows the bot holding the canvas.
      await until(() => Boolean(find("[data-canvas-reading]")), "the open's read to be marked")
      await until(() => !find("[data-canvas-reading]"), "the open's sweep to settle", 8_000)
      // A canvas change on this canvas's own bot: its list answers at once, and the other bot's is
      // still out when the mark's delay passes.
      await act(async () => noteChange(connectionKey(here), "canvas"))
      await act(async () => {
        await new Promise((done) => setTimeout(done, 700))
      })
      assert.ok(missing("[data-canvas-reading]"), "no mark: this canvas's own read answered at once")
      // The sweep finishes before the screen is taken down, so no later case inherits its writes.
      await act(async () => {
        await new Promise((done) => setTimeout(done, 1_200))
      })
      await settle()
      assert.ok(slowLists > 1, "a second sweep went out, and its other bot was what a mark would be")
    })
  }),
)

test(
  "the mark stays while a second read of the canvas is out",
  atWidth(390, async () => {
    // A poll and an Undo can be out at once, and one of them settling says nothing about the other:
    // the head owes a mark until the last read of the canvas is in, not until the first one is.
    const id = "c-two-reads"
    await seedKeptCopy("canvas-two-reads", id, { ...KEPT, id })
    let holding = false
    let undoAsked = false
    let releaseGet: () => void = () => {}
    let releaseUndo: () => void = () => {}
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith("/info")) return json({ version: "0.113.0", features: ["canvas"] })
      if (url.pathname.endsWith("/undo")) {
        undoAsked = true
        // The Undo writes the version before the one drawn (ADR 0177): its own read of the canvas.
        if (holding) await new Promise<void>((done) => (releaseUndo = done))
        return json({ object: "gots.canvas", canvas: { ...hostAnswer([DOC], { version: 2, at: 9 }), id } })
      }
      if (/\/canvases\/[^/]+$/.test(url.pathname)) {
        if (holding) await new Promise<void>((done) => (releaseGet = done))
        return json({ object: "gots.canvas", canvas: { ...hostAnswer(), id } })
      }
      if (url.pathname.endsWith("/canvases"))
        return json({ object: "gots.canvases", canvases: [{ ...hostAnswer(), id }] })
      return json({ error: { message: "no route" } }, 404)
    }) as unknown as typeof fetch
    await mount(canvases(`/canvas/${id}`), async () => {
      await until(() => Boolean(find("iframe[data-canvas-frame]")), "the kept page to draw")
      await settle()
      holding = true
      const slow = refreshCanvas(id)
      const undo = undoCanvas(id)
      slow.catch(() => undefined)
      undo.catch(() => undefined)
      await until(() => Boolean(find("[data-canvas-reading]")), "the head to mark the reads")
      await until(() => undoAsked, "the Undo's read to be out")
      // The poll answers; the Undo is still waiting on its host.
      await act(async () => {
        releaseGet()
        await slow
      })
      await settle()
      assert.ok(find("[data-canvas-reading]"), "still marked: the Undo's own read is out")
      await act(async () => {
        releaseUndo()
        await undo
      })
      await until(() => !find("[data-canvas-reading]"), "the mark to go with the last read")
    })
  }),
)

test(
  "a read that answers at once shows no mark",
  atWidth(390, async () => {
    // The head's mark is for a read that is genuinely slow: one that lands at once must not flash,
    // not even for the moment before its delay would have shown it. Waiting out the delay only says
    // none is standing at the end — a mark added and taken away again looks the same — so every node
    // the head gains is watched from before the screen is mounted.
    await seedCanvasChat("canvas-reading-fast")
    serveCanvases({ docs: [DOC], calls: [] })
    const marks: string[] = []
    const look = (records: MutationRecord[]) => {
      for (const record of records)
        for (const node of record.addedNodes)
          if (node instanceof Element && node.closest("[data-canvas-reading]"))
            marks.push(node.outerHTML)
    }
    const watch = new MutationObserver(look)
    watch.observe(document.body, { childList: true, subtree: true })
    try {
      await mount(screen, async () => {
        await until(() => drawn().includes("<h1>Tip</h1>"), "the answered page to draw")
        await act(async () => {
          await new Promise((done) => setTimeout(done, 600))
        })
        assert.deepEqual(marks, [], "no mark was ever added for a read that answered at once")
        assert.ok(!find("[data-canvas-reading]"), "and none is left standing")
      })
    } finally {
      look(watch.takeRecords())
      watch.disconnect()
    }
  }),
)

test(
  "a read that answers inside the delay writes nothing to the store's mark",
  atWidth(390, async () => {
    // The delay that decides whether a reader ever sees a mark is the store's now, so a read that
    // answers before it must not write the mark record at all. A screen that never drew a mark looks
    // the same whether the store said so twice or never, so this is read off the record's own writes.
    await seedCanvasChat("canvas-mark-writes")
    serveCanvases({ docs: [DOC], calls: [] })
    await mount(screen, async () => {
      await until(() => drawn().includes("<h1>Tip</h1>"), "the answered page to draw")
      await settle()
      const before = canvasMarkWrites()
      await act(() => refreshCanvas(KEPT.id).catch(() => undefined))
      assert.equal(canvasMarkWrites(), before, "the read wrote nothing to the store's mark")
      assert.ok(!find("[data-canvas-reading]"), "and no mark stands")
    })
  }),
)

test(
  "a miss is asked about again within seconds, not at the screen's own pace",
  atWidth(390, async () => {
    // With no stream the screen's own timer is a minute off, and one read that lands is what takes
    // the words back.
    await seedKeptCopy("canvas-missed-once", KEPT.id, KEPT)
    const reads = serveAfterMisses(1)
    await mount(screen, async () => {
      await until(() => Boolean(find("[data-away]")), "the header to say the bot is away")
      const missed = Date.now()
      const before = reads.length
      await until(() => !find("[data-away]"), "the next read to take the words back", 8_000)
      assert.ok(Date.now() - missed < 8_000, "asked again within seconds, not at the minute's poll")
      assert.equal(reads.length - before, 1, "one more read after the miss, not a burst")
    })
  }),
)

test(
  "beside the bot's open stream one miss says nothing, and the second says the bot is away",
  atWidth(390, async () => {
    const bot = await seedKeptCopy("canvas-missed-live", KEPT.id, KEPT)
    const reads = serveAfterMisses(0)
    const release = holdLive(bot)
    try {
      await mount(screen, async () => {
        await until(() => reads.length >= 1, "the open's own read")
        await new Promise((resolve) => setTimeout(resolve, 300))
        // The open has settled; the next two reads get no answer, and the one after lands.
        const settled = reads.length
        serveAfterMisses(2, reads)
        await act(() => refreshCanvas(KEPT.id).catch(() => undefined))
        assert.equal(reads.length, settled + 1, "one read went out")
        assert.ok(!find("[data-away]"), "and one miss is a slow read")
        await until(() => Boolean(find("[data-away]")), "the retry to miss too", 8_000)
        assert.equal(reads.length, settled + 2, "the words come with the second miss")
        await until(() => !find("[data-away]"), "the third read to land", 8_000)
      })
    } finally {
      release()
    }
  }),
)

test(
  "a write with the bot away is read back at once and lands when it comes back, in order",
  // The window a failed write opens has cases of its own below; this one is the queue's order, so
  // every write is asked of the host that isn't there.
  atWidth(390, withCooldown(0, async () => {
    const bot = await seedCanvasChat("canvas-away")
    await db.canvasCache.put({
      key: canvasCacheKey(bot, KEPT.id),
      connection: connectionKey(bot),
      canvasId: KEPT.id,
      canvas: KEPT,
    })
    // The documents this device last read, as rows: the host is away, so nothing fills them again.
    await keepDocs(bot, KEPT.id, [DOC])
    const asked: string[] = []
    serveNothing(asked)
    await mount(screen, async () => {
      // The copy draws although every request to the host has failed.
      await until(() => drawn().includes("<h1>Tip</h1>"), "the device's copy to draw")
      assert.ok(asked.length > 0, "the host was asked, and answered nothing")
      await until(() => Boolean(find("[data-away]")), "the header to say the bot is away")
      assert.equal(find("[data-away]")!.textContent, awayLine(true, true))

      // A write with the bot away is kept on this device at once, marked pending: the page's promise
      // is kept and it reads back the document it wrote rather than the one the host last answered.
      // A host that isn't there to hear a write is no refusal of it (ADR 0149).
      const posted: { reply: number; ok: boolean; error?: string; value?: unknown }[] = []
      const say = speak(posted)
      await say({
        type: BRIDGE_MESSAGE,
        call: 1,
        method: "put",
        collection: "items",
        id: "one",
        doc: { n: 7 },
      })
      await until(() => posted.length > 0, "the first write to be kept")
      assert.equal(posted[0].ok, true, "the page's promise is kept")
      const first = posted[0].value as CanvasDoc
      assert.deepEqual(first.doc, { n: 7 }, "with the document it wrote")
      assert.equal(first.pending, true, "marked pending, since the bot has not answered it")

      // A second document, so the queue is two writes and the order they are sent in can be read.
      await say({
        type: BRIDGE_MESSAGE,
        call: 2,
        method: "put",
        collection: "items",
        id: "two",
        doc: { n: 8 },
      })
      await until(() => posted.length > 1, "the second write to be kept")

      // Both are readable at once, from the page's own read, with the host still silent.
      await say({ type: BRIDGE_MESSAGE, call: 3, method: "list", collection: "items" })
      await until(() => posted.length > 2, "the page's list to be answered")
      const listed = posted[2].value as CanvasDoc[]
      assert.deepEqual(
        listed.map((row) => row.id),
        ["one", "two"],
        "both writes are readable at once",
      )
      assert.deepEqual(
        listed.map((row) => row.pending),
        [true, true],
        "as pending writes",
      )
      // No sweep ever reached this canvas's last page: the list is what the phone holds, and the
      // verb that says whether that is the canvas whole says so.
      await say({ type: BRIDGE_MESSAGE, call: 4, method: "partial", collection: "items" })
      await until(() => posted.length > 3, "the page's partial to be answered")
      assert.equal(posted[3].value, true)

      // The bot comes back, and the list's poll is what sends what this device kept: the write the
      // page made first goes first, so the host ends on the document the page last wrote.
      const host: Host = { docs: [], calls: [] }
      serveCanvases(host)
      await refreshCanvases()
      assert.deepEqual(
        host.calls.map((one) => one.shape),
        ["data.put", "data.put"],
        "both writes were sent",
      )
      assert.deepEqual(
        host.calls.map((one) => one.args.id),
        ["one", "two"],
        "in the order the page made them",
      )

      // The host's answer is what the row holds now: its clock, and no pending flag.
      assert.deepEqual(
        await cachedDocs(bot, KEPT.id),
        [
          { collection: "items", id: "one", doc: { n: 7 }, at: 100 },
          { collection: "items", id: "two", doc: { n: 8 }, at: 100 },
        ],
        "the row carries the host's clock and no pending flag",
      )
      assert.deepEqual(await db.canvasOutbox.toArray(), [], "and nothing is left to send")
    })
    })),
)

test(
  "a second write to one document while away is one queued row",
  atWidth(390, withCooldown(0, async () => {
    // The host's data is last-write-wins by its own clock, so a queue that sent both writes to one
    // document would say the same document twice — and end on the older one if sent last.
    const bot = await seedCanvasChat("canvas-coalesce")
    await db.canvasCache.put({
      key: canvasCacheKey(bot, KEPT.id),
      connection: connectionKey(bot),
      canvasId: KEPT.id,
      canvas: KEPT,
    })
    const asked: string[] = []
    serveNothing(asked)
    await writeCanvasData(KEPT.id, { method: "put", collection: "items", id: "one", doc: { n: 1 } })
    await writeCanvasData(KEPT.id, { method: "put", collection: "items", id: "one", doc: { n: 2 } })
    const queued = await db.canvasOutbox.toArray()
    assert.equal(queued.length, 1, "one row for the document, however many writes it took")
    assert.deepEqual(queued[0].doc, { n: 2 }, "holding the write the page made last")
    assert.equal(queued[0].seq, 2, "at the later write's place in the queue")

    // A remove collapses the put it follows: the document is gone from this device at once, and the
    // host is sent the removal rather than the value it would have been sent.
    await writeCanvasData(KEPT.id, { method: "remove", collection: "items", id: "one" })
    assert.deepEqual(await cachedDocs(bot, KEPT.id), [], "the document is gone from this device")
    const host: Host = { docs: [], calls: [] }
    serveCanvases(host)
    await refreshCanvases()
    assert.deepEqual(host.calls.map((one) => one.shape), ["data.remove"], "one removal, and no put")
    assert.deepEqual(await db.canvasOutbox.toArray(), [], "and the queue is empty")
    })),
)

test(
  "a host that fails fast is asked once a window, and the reader told once",
  async () => {
    // A host that answers a write with 503 in twenty milliseconds was asked — and had a note said —
    // on every tick a page made: ten writes a second is six hundred round-trips and six hundred
    // toasts a minute. The canvas's first failed write opens a window, and a write inside it is kept
    // without asking the host at all.
    const bot = await seedCanvasChat("canvas-cooldown")
    await db.canvasCache.put({
      key: canvasCacheKey(bot, KEPT.id),
      connection: connectionKey(bot),
      canvasId: KEPT.id,
      canvas: KEPT,
    })
    const posts: string[] = []
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input))
      if (/\/canvases\/[^/]+\/call$/.test(url.pathname)) {
        const body = JSON.parse(String(init?.body)) as { args: { id: string } }
        posts.push(body.args.id)
        return json({ error: { message: "Service Unavailable" } }, 503)
      }
      return json({ error: { message: "no route" } }, 404)
    }) as unknown as typeof fetch
    await withNotes(async (said) => {
      await writeCanvasData(KEPT.id, {
        method: "put",
        collection: "items",
        id: "one",
        doc: { n: 1 },
      })
      await writeCanvasData(KEPT.id, {
        method: "put",
        collection: "items",
        id: "two",
        doc: { n: 2 },
      })
      assert.deepEqual(posts, ["one"], "the second write asks nothing of a host that just failed")
      assert.equal(said.length, 1, "and the reader is told once, not once a write")
      assert.match(said[0], /Saved on this phone/, "in the words a write kept here is said in")
      assert.deepEqual(
        (await db.canvasOutbox.toArray()).map((row) => row.docId),
        ["one", "two"],
        "while both writes wait their turn",
      )
    })
    // The drain keeps the window too: asking now is the round-trip the window was opened to spare.
    assert.equal(await drainCanvas(bot, KEPT.id), false, "a drain inside the window sends nothing")
    assert.deepEqual(posts, ["one"], "and asks the host nothing either")
  },
)

test(
  "the window ending is what finds the host again, and an answer clears it",
  async () => {
    // A window must not shut a host that is really back out of the queue: the ask after it is the one
    // that settles whether the host answers, and an answer leaves no window behind for the next write.
    const bot = await seedCanvasChat("canvas-cooldown-end")
    await db.canvasCache.put({
      key: canvasCacheKey(bot, KEPT.id),
      connection: connectionKey(bot),
      canvasId: KEPT.id,
      canvas: KEPT,
    })
    const posts: string[] = []
    let away = true
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input))
      if (!/\/canvases\/[^/]+\/call$/.test(url.pathname))
        return json({ error: { message: "no route" } }, 404)
      const body = JSON.parse(String(init?.body)) as {
        args: { collection: string; id: string; doc: unknown }
      }
      posts.push(body.args.id)
      if (away) return json({ error: { message: "Service Unavailable" } }, 503)
      return json({ object: "gots.canvas.call", result: { ...body.args, at: 100 } })
    }) as unknown as typeof fetch
    await writeCanvasData(KEPT.id, { method: "put", collection: "items", id: "one", doc: { n: 1 } })
    assert.equal(await db.canvasOutbox.count(), 1, "the write the host failed waits")
    away = false
    // A window of none is how a case reaches the end of fifteen seconds: the drain is the attempt
    // after it, and the one that says the host is back.
    const ends = holdWriteCooldown(0)
    try {
      assert.equal(await drainCanvas(bot, KEPT.id), true, "the drain past the window sends it")
    } finally {
      ends()
    }
    assert.deepEqual(posts, ["one", "one"], "asking the host again")
    assert.deepEqual(await db.canvasOutbox.toArray(), [], "and nothing is left waiting")
    assert.deepEqual(
      await cachedDocs(bot, KEPT.id),
      [{ collection: "items", id: "one", doc: { n: 1 }, at: 100 }],
      "the row is the host's answer",
    )
    // The answer cleared the window, so a page's next write is asked at once rather than kept behind
    // a window opened by a host that has since answered.
    await writeCanvasData(KEPT.id, { method: "put", collection: "items", id: "two", doc: { n: 2 } })
    assert.deepEqual(posts, ["one", "one", "two"], "a write after an answer asks the host at once")
  },
)

test(
  "a refusal the host gives while the app is online is still thrown, never queued",
  atWidth(390, async () => {
    // A host that answered and refused said what it thinks of this write: that is the page's own
    // answer, said in the host's words, and nothing waits behind it for a later try.
    const bot = await seedCanvasChat("canvas-refused-write")
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith("/info")) return json({ version: "0.113.0", features: ["canvas"] })
      if (/\/canvases\/[^/]+\/call$/.test(url.pathname))
        return json({ error: { message: "A document can hold 256 KB." } }, 409)
      if (/\/canvases\/[^/]+$/.test(url.pathname))
        return json({ object: "gots.canvas", canvas: hostAnswer() })
      if (/\/canvases$/.test(url.pathname))
        return json({ object: "gots.canvases", canvases: [hostAnswer()] })
      return json({ error: { message: "no route" } }, 404)
    }) as unknown as typeof fetch
    await mount(screen, async () => {
      await until(() => drawn().includes("<h1>Tip</h1>"), "the canvas to draw")
      const posted: { reply: number; ok: boolean; error?: string; value?: unknown }[] = []
      const say = speak(posted)
      await say({
        type: BRIDGE_MESSAGE,
        call: 1,
        method: "put",
        collection: "items",
        id: "one",
        doc: { n: 7 },
      })
      await until(() => posted.length > 0, "the write to be refused")
      assert.equal(posted[0].ok, false, "the page's promise is refused")
      assert.equal(posted[0].error, "A document can hold 256 KB.", "in the host's own words")
      assert.deepEqual(await db.canvasOutbox.toArray(), [], "and nothing is kept for a later try")
      assert.deepEqual(
        await cachedDocs(bot, KEPT.id),
        [DOC],
        "the copy still holds what the host last answered",
      )
    })
  }),
)

test(
  "a canvas the host answers is kept on the device",
  atWidth(390, async () => {
    const bot = await seedCanvasChat("canvas-kept")
    const host = { docs: [DOC], calls: [] as Record<string, unknown>[] }
    serveCanvases(host)
    await mount(screen, async () => {
      await until(() => drawn().includes("<h1>Tip</h1>"), "the canvas to draw")
      await until(
        async () => Boolean(await db.canvasCache.get(canvasCacheKey(bot, KEPT.id))),
        "the canvas to be kept",
      )
      const kept = (await db.canvasCache.get(canvasCacheKey(bot, KEPT.id)))!.canvas!
      assert.equal(kept.version, 3)
      assert.match(kept.html ?? "", /<h1>Tip<\/h1>/, "the page its record points at")
      assert.deepEqual(kept.tools, ["files.search"], "the tools it declared")
      assert.deepEqual(await cachedDocs(bot, KEPT.id), [DOC], "and its own data")

      // The list keeps the record and not the page: a listing answers records alone.
      const list = (await db.canvasCache.get(canvasListKey(bot)))!.canvases!
      assert.deepEqual(
        list.map((row) => row.id),
        [KEPT.id],
      )
      assert.equal(list[0].html, undefined, "a list row carries no page")
      assert.equal(list[0].tools, undefined, "nor the tools a version declared")

      // A write the host answers is kept too, so the page reads back what it stored with the host away.
      const posted: { reply: number; ok: boolean; error?: string }[] = []
      const say = speak(posted)
      await say({
        type: BRIDGE_MESSAGE,
        call: 1,
        method: "put",
        collection: "items",
        id: "one",
        doc: { n: 7 },
      })
      await until(() => posted.length > 0, "the write to reach the host")
      const stored = { collection: "items", id: "one", doc: { n: 7 }, at: 100 }
      await until(
        async () =>
          JSON.stringify(await cachedDocs(bot, KEPT.id)) === JSON.stringify([stored]),
        "the write to be kept",
      )
    })
  }),
)

test(
  "a page's writes are asked one at a time",
  atWidth(390, async () => {
    // The host handles the calls in the order it is asked, so two in flight could come back in the
    // other order: a remove's answer has no clock to sort it against a put's, and the copy would hold
    // a document the host doesn't — or lose one it does.
    const bot = await seedCanvasChat("canvas-writes")
    const host: Host = { docs: [DOC], calls: [] }
    serveCanvases(host)
    await mount(screen, async () => {
      await until(() => drawn().includes("<h1>Tip</h1>"), "the canvas to draw")
      let release: () => void = () => {}
      host.holdCall = () => new Promise<void>((done) => (release = done))
      const put = writeCanvasData("c1", {
        method: "put",
        collection: "items",
        id: "one",
        doc: { n: 7 },
      })
      await until(() => host.calls.length === 1, "the first write to reach the host")
      const remove = writeCanvasData("c1", { method: "remove", collection: "items", id: "one" })
      await settle()
      assert.equal(host.calls.length, 1, "the second is not asked while the first is out")
      release()
      await put
      await remove
      assert.deepEqual(
        host.calls.map((one) => one.shape),
        ["data.put", "data.remove"],
        "and the two are asked in the order the page wrote them",
      )
      assert.deepEqual(await cachedDocs(bot, "c1"), [], "the copy holds what the host kept")
    })
  }),
)

test(
  "a read served before an undo doesn't put its version in the kept list",
  atWidth(390, async () => {
    // The answer's document is already refused when the canvas has moved on; its record is no more
    // the canvas's than its document is, or an offline list would name a version the canvas left.
    const bot = await seedCanvasChat("canvas-stale")
    const host: Host = { docs: [DOC], calls: [] }
    serveCanvases(host)
    await mount(screen, async () => {
      await until(() => drawn().includes("<h1>Tip</h1>"), "the canvas to draw")
      let release: () => void = () => {}
      host.holdRead = () => new Promise<void>((done) => (release = done))
      const slow = refreshCanvas("c1")
      await until(() => Boolean(host.holdRead), "the read to reach the host")
      await undoCanvas("c1")
      release()
      await slow
      await until(async () => (await cachedList(bot))[0]?.version === 2, "the kept list to say v2")
      assert.equal((await cachedCanvas(bot, "c1"))?.version, 2, "and the page's copy with it")
    })
    // The list a screen draws is the store's, and a stale record must not move that either: /canvas
    // would draw the record the canvas has left until the next sweep. The host is away, so the list
    // is what this device holds — and it names no version, since the app shows none (ADR 0232).
    serveNothing([])
    await mount(
      <MemoryRouter initialEntries={["/canvas"]}>
        <Routes>
          <Route path="/canvas" element={<CanvasPage />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(
          () => (document.body.textContent ?? "").includes(KEPT.title),
          "the list to draw the canvas this device holds",
        )
        assert.doesNotMatch(document.body.textContent ?? "", /\bv\d+\b|version/i)
      },
    )
  }),
)

test(
  "the list a host answered draws with the host away",
  atWidth(390, async () => {
    // A host that answers nothing is not a plugin without canvases: the list this device kept is what
    // the screen draws, and the bot is said to be away rather than unable to hold canvases.
    const bot = await seedCanvasChat("canvas-listed")
    await db.canvasCache.put({
      key: canvasListKey(bot),
      connection: connectionKey(bot),
      canvases: [recordOf(KEPT)],
    })
    const asked: string[] = []
    serveNothing(asked)
    await mount(
      <MemoryRouter initialEntries={["/canvas"]}>
        <Routes>
          <Route path="/canvas" element={<CanvasPage />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(
          () => (document.body.textContent ?? "").includes(KEPT.title),
          "the kept list to draw",
        )
        const words = document.body.textContent ?? ""
        assert.match(words, /didn't answer/, "the bot is said to be away")
        assert.doesNotMatch(words, /can't hold canvases yet/, "which is not the same as unable")
        assert.ok(asked.length > 0, "the host was asked, and answered nothing")
      },
    )
  }),
)

test(
  "a list answer this device can't read is no list at all",
  atWidth(390, async () => {
    // A plugin that answers `/canvases` with something that isn't a list of them has not said its bot
    // holds none: read as an empty list it would call every canvas it draws deleted, and forget the
    // copies of all of them. It is a bot that didn't answer, and the rows stay.
    const id = "c-unreadable-list"
    const bot = await seedKeptList("canvas-unreadable-list", [{ ...recordOf(KEPT), id }])
    const host = { broken: false }
    const raw = { ...hostAnswer(), id }
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith("/info")) return json({ version: "0.113.0", features: ["canvas"] })
      if (url.pathname.endsWith("/canvases"))
        return host.broken
          ? // The route's rows under a name this build doesn't read: a shape, not a list.
            json({ object: "gots.canvases", items: [raw] })
          : json({ object: "gots.canvases", canvases: [raw] })
      if (/\/canvases\/[^/]+$/.test(url.pathname))
        return json({ object: "gots.canvas", canvas: raw })
      return json({ error: { message: "no route" } }, 404)
    }) as unknown as typeof fetch
    await withToasts(async (said) => {
      await mount(
        <MemoryRouter initialEntries={["/canvas"]}>
          <Routes>
            <Route path="/canvas" element={<CanvasPage />} />
          </Routes>
        </MemoryRouter>,
        async () => {
          await until(() => text().includes(KEPT.title), "the canvas's tile")
          host.broken = true
          await act(() => refreshCanvases())
          await settle()
          assert.match(text(), new RegExp(KEPT.title), "the tile the answer didn't name is still drawn")
          assert.match(text(), /didn't answer/, "and the bot is said to be away")
          assert.doesNotMatch(text(), /No canvases yet\./, "not a bot that holds none")
          assert.deepEqual(
            (await cachedList(bot)).map((row) => row.id),
            [id],
            "and the copy it was drawn from is kept",
          )
          assert.deepEqual(said, [], "nothing is said of a bot whose answer couldn't be read")
        },
      )
    })
  }),
)

test("a copy is never replaced by an older one", async () => {
  // A read and a write's answer can land in either order: the row keeps the newer copy, so a device
  // reopened with the host away draws the page and the data the app last had, not an older pair.
  const bot = await seedCanvasChat("canvas-order")
  const older = KEPT
  const newer = {
    ...KEPT,
    version: 4,
    at: 9,
    data: [{ collection: "items", id: "one", doc: { n: 99 }, at: 9 }],
  }
  keepCanvas(bot, older)
  keepCanvas(bot, newer)
  await until(
    async () => (await cachedCanvas(bot, KEPT.id))?.version === 4,
    "the newer copy to be kept",
  )
  // The older answer arrives last, as a slow read's would, and is not what the row ends on.
  keepCanvas(bot, older)
  await settle()
  assert.equal((await cachedCanvas(bot, KEPT.id))?.version, 4, "the newer copy stands")
  assert.equal((await cachedCanvas(bot, KEPT.id))?.at, newer.at, "and its clock with it")
})

test(
  "a bot that refused the info read says why",
  atWidth(390, async () => {
    // The remembered feature list answers `null` for every failure, so a host that answered 401 was
    // read as one that didn't answer. The sweep asks and hears which it was.
    const bot = await seedCanvasChat("canvas-refused")
    await db.canvasCache.put({
      key: canvasListKey(bot),
      connection: connectionKey(bot),
      canvases: [recordOf(KEPT)],
    })
    globalThis.fetch = (async () =>
      json({ error: { message: "Hermes rejected the API key." } }, 401)) as unknown as typeof fetch
    await mount(
      <MemoryRouter initialEntries={["/canvas"]}>
        <Routes>
          <Route path="/canvas" element={<CanvasPage />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(
          () => (document.body.textContent ?? "").includes("Hermes rejected the API key."),
          "the host's refusal to be said",
        )
        const words = document.body.textContent ?? ""
        assert.doesNotMatch(words, /didn't answer/, "a refusal is not an outage")
        assert.match(words, new RegExp(KEPT.title), "and the copy it holds is still drawn")
      },
    )
  }),
)

test(
  "a drain that cannot read its answer says so",
  // The window has cases of its own; this one is about what a drain makes of an answer it can't read.
  atWidth(390, withCooldown(0, async () => {
    // The host answered, but not with a write's answer: this device learned nothing about the
    // document, so the write stays queued — and a drain that stopped on that silence would leave the
    // reader thinking the write landed.
    const bot = await seedCanvasChat("canvas-unreadable-answer")
    await db.canvasCache.put({
      key: canvasCacheKey(bot, KEPT.id),
      connection: connectionKey(bot),
      canvasId: KEPT.id,
      canvas: KEPT,
    })
    serveNothing([])
    await writeCanvasData(KEPT.id, { method: "put", collection: "items", id: "one", doc: { n: 7 } })
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      if (/\/canvases\/[^/]+\/call$/.test(url.pathname)) return json({ object: "gots.canvas.call" })
      return json({ error: { message: "no route" } }, 404)
    }) as unknown as typeof fetch
    await withToasts(async (said) => {
      assert.equal(await drainCanvas(bot, KEPT.id), false, "the drain says it didn't finish")
      assert.equal(await db.canvasOutbox.count(), 1, "the write is still queued")
      assert.equal(said.length, 1, "and the reader is told")
      assert.match(said[0], /items \/ one/, "naming the document that is still waiting")
    })
    })),
)

test(
  "a 503 on drain leaves the write queued",
  // Each status is asked in turn, so the window a failure opens is out of this case's way: what is
  // under test is which of the two verdicts a client of the host is given.
  atWidth(390, withCooldown(0, async () => {
    // A bot that is starting up, a proxy in front of it, a rate limit: none of them is the host
    // refusing the write, so the write waits — only a statused refusal is an answer that decides.
    const bot = await seedCanvasChat("canvas-503")
    await db.canvasCache.put({
      key: canvasCacheKey(bot, KEPT.id),
      connection: connectionKey(bot),
      canvasId: KEPT.id,
      canvas: KEPT,
    })
    serveNothing([])
    await writeCanvasData(KEPT.id, { method: "put", collection: "items", id: "one", doc: { n: 7 } })
    for (const status of [503, 429]) {
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = new URL(String(input))
        if (/\/canvases\/[^/]+\/call$/.test(url.pathname))
          return json({ error: { message: "Service Unavailable" } }, status)
        return json({ error: { message: "no route" } }, 404)
      }) as unknown as typeof fetch
      await withToasts(async (said) => {
        assert.equal(await drainCanvas(bot, KEPT.id), false, `a ${status} is the bot not answering`)
        assert.equal(await db.canvasOutbox.count(), 1, "so the write stays queued")
        assert.equal(said.length, 0, "and nothing is said about a refusal, because there was none")
      })
    }
    assert.equal(
      (await cachedDocs(bot, KEPT.id)).find((row) => row.id === "one")?.pending,
      true,
      "the page still reads back its own write",
    )
    })),
)

test(
  "a 503 on a page's own write keeps it rather than refusing it",
  atWidth(390, async () => {
    // The same rule where the page writes directly: a bot that isn't answering has not refused the
    // write, so the page reads its own write back and the queue takes it for the bot's return.
    const bot = await seedCanvasChat("canvas-live-503")
    await db.canvasCache.put({
      key: canvasCacheKey(bot, KEPT.id),
      connection: connectionKey(bot),
      canvasId: KEPT.id,
      canvas: KEPT,
    })
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      if (/\/canvases\/[^/]+\/call$/.test(url.pathname))
        return json({ error: { message: "Service Unavailable" } }, 503)
      return json({ error: { message: "no route" } }, 404)
    }) as unknown as typeof fetch
    const answered = (await writeCanvasData(KEPT.id, {
      method: "put",
      collection: "items",
      id: "one",
      doc: { n: 7 },
    })) as CanvasDoc
    assert.equal(answered.pending, true, "the page's promise is kept, marked pending")
    assert.deepEqual(
      (await db.canvasOutbox.toArray()).map((row) => row.method),
      ["put"],
      "and the write waits in the queue",
    )
  }),
)

test(
  "a queue at its bound refuses the next write, and still takes one that replaces what waits",
  async () => {
    // A queue's rows are excused from a sweep's prune and from the device's budget, so a bot that never
    // comes back would grow the device past 32 MB with nothing said. Past the bound a write is refused
    // in words that name what is waiting, and nothing of it is kept: no row in the queue, no Pending
    // row in the copy. A write that replaces a document already queued is that document said again
    // rather than a new row, so the bound has no say about it.
    const bot = await seedCanvasChat("canvas-full")
    await db.canvasCache.put({
      key: canvasCacheKey(bot, KEPT.id),
      connection: connectionKey(bot),
      canvasId: KEPT.id,
      canvas: KEPT,
    })
    serveNothing([])
    const release = holdOutboxBound(2, 4 * 1024 * 1024)
    try {
      await writeCanvasData(KEPT.id, { method: "put", collection: "items", id: "one", doc: { n: 1 } })
      await writeCanvasData(KEPT.id, { method: "put", collection: "items", id: "two", doc: { n: 2 } })
      const kept = await cachedDocs(bot, KEPT.id)
      await assert.rejects(
        () =>
          writeCanvasData(KEPT.id, {
            method: "put",
            collection: "items",
            id: "three",
            doc: { n: 3 },
          }),
        /This phone already has 2 writes waiting to be sent, so this one wasn't kept\./,
        "the page's promise is refused, naming the writes that wait",
      )
      assert.equal(await db.canvasOutbox.count(), 2, "and nothing is enqueued for it")
      assert.deepEqual(
        await cachedDocs(bot, KEPT.id),
        kept,
        "the copy is the host's last answer, with no Pending row for the write that was refused",
      )
      // The same document, written again: the row it would replace is already there.
      await writeCanvasData(KEPT.id, { method: "put", collection: "items", id: "two", doc: { n: 9 } })
      assert.equal(await db.canvasOutbox.count(), 2, "still two rows")
      const waiting = (await db.canvasOutbox.toArray()).find((row) => row.docId === "two")
      assert.deepEqual(waiting?.doc, { n: 9 }, "holding the write the page made last")
      const pending = (await cachedDocs(bot, KEPT.id)).find((row) => row.id === "two")
      assert.deepEqual(pending?.doc, { n: 9 }, "and read back at once")
    } finally {
      release()
    }
  },
)

test(
  "a queue past its bytes refuses a write it has no room for",
  async () => {
    // The count is not the whole bound: a handful of documents can carry more than the device has room
    // for, so the bytes the queue holds are bounded too, and the refusal says what is waiting.
    const bot = await seedCanvasChat("canvas-full-bytes")
    await db.canvasCache.put({
      key: canvasCacheKey(bot, KEPT.id),
      connection: connectionKey(bot),
      canvasId: KEPT.id,
      canvas: KEPT,
    })
    serveNothing([])
    const release = holdOutboxBound(500, 64)
    try {
      await writeCanvasData(KEPT.id, { method: "put", collection: "items", id: "one", doc: { n: 1 } })
      await assert.rejects(
        () =>
          writeCanvasData(KEPT.id, {
            method: "put",
            collection: "items",
            id: "two",
            doc: { text: "x".repeat(200) },
          }),
        /saved writes already hold \d+ B, and 64 B is all they may take, so this one wasn't kept\./,
        "the page's promise is refused, naming the bytes that wait",
      )
      assert.deepEqual(
        (await db.canvasOutbox.toArray()).map((row) => row.docId),
        ["one"],
        "and only the write there was room for waits",
      )
      assert.deepEqual(
        (await cachedDocs(bot, KEPT.id)).map((row) => row.id),
        ["one"],
        "the copy holds no row for a write that was never kept",
      )
    } finally {
      release()
    }
  },
)

test("a bot that goes takes its canvas copies with it, and a twin's stay", async () => {
  const bot = await seedCanvasChat("canvas-dropped")
  // A twin is a second bot on the same server and key: the rows are keyed by that connection, so they
  // are only this bot's while no other bot reads them.
  const twin = botProfile("canvas-twin", {
    id: "bot-2",
    botId: "bot-2",
    baseUrl: bot.baseUrl,
    apiKey: bot.apiKey,
  })
  const elsewhere = botProfile("canvas-elsewhere", { id: "bot-3", botId: "bot-3" })
  await db.profiles.put(twin)
  await db.profiles.put(elsewhere)
  for (const one of [twin, elsewhere]) {
    await db.canvasCache.put({
      key: canvasCacheKey(one, KEPT.id),
      connection: connectionKey(one),
      canvasId: KEPT.id,
      canvas: { ...KEPT, profileId: one.id },
    })
    await db.canvasCache.put({
      key: canvasListKey(one),
      connection: connectionKey(one),
      canvases: [recordOf({ ...KEPT, profileId: one.id })],
    })
  }
  assert.equal(await deleteProfile(bot.id), true, "the bot goes")
  assert.ok(
    await db.canvasCache.get(canvasCacheKey(twin, KEPT.id)),
    "a twin on the same connection keeps the copy",
  )
  assert.ok(
    await db.canvasCache.get(canvasCacheKey(elsewhere, KEPT.id)),
    "and a bot reached another way keeps its own",
  )
})

test("a bot moved to another key doesn't keep the copy it can't reach", async () => {
  const bot = await seedCanvasChat("canvas-rotated")
  await db.canvasCache.put({
    key: canvasCacheKey(bot, KEPT.id),
    connection: connectionKey(bot),
    canvasId: KEPT.id,
    canvas: KEPT,
  })
  await updateProfile(bot.id, { apiKey: "another-key" })
  assert.equal(await db.canvasCache.count(), 0, "the copy goes with the key it was read with")
})

test(
  "a canvas the host says is gone takes its record with it",
  atWidth(390, async () => {
    // A 404 is a canvas another device deleted, so the reader leaves it for the list. What this case
    // is about is the copy: the page row and the record go together, since a listing would prune the
    // record too, but a device opened with the host away never runs one.
    const bot = await seedCanvasChat("canvas-gone")
    await db.canvasCache.put({
      key: canvasListKey(bot),
      connection: connectionKey(bot),
      canvases: [recordOf(KEPT)],
    })
    await db.canvasCache.put({
      key: canvasCacheKey(bot, KEPT.id),
      connection: connectionKey(bot),
      canvasId: KEPT.id,
      canvas: KEPT,
    })
    globalThis.fetch = (async () =>
      json({ error: { message: "no such canvas" } }, 404)) as unknown as typeof fetch
    await mount(screen, async () => {
      await until(
        async () => (await cachedCanvas(bot, KEPT.id)) === undefined,
        "the page row to go",
      )
      assert.deepEqual(await cachedList(bot), [], "and the record with it")
    })
  }),
)

test(
  "a canvas no bot holds says it is gone, not that another device deleted it",
  atWidth(390, async () => {
    // A read's 404 says the canvas is not the host's, and says nothing about how it left: a stale
    // link to one no bot holds is the GONE sentence, with no cause named and nothing said out loud.
    // Only a sweep whose answer leaves out a canvas this device was drawing has that other reason.
    const id = "c-gone-with-no-cause"
    await seedKeptCopy("canvas-gone-with-no-cause", id, { ...KEPT, id })
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith("/info")) return json({ version: "0.113.0", features: ["canvas"] })
      if (url.pathname.endsWith("/canvases"))
        return json({ object: "gots.canvases", canvases: [] })
      return json({ error: { message: "no such canvas" } }, 404)
    }) as unknown as typeof fetch
    await withToasts(async (said) => {
      await mount(canvases(`/canvas/${id}`), async () => {
        // The read lands on a canvas that isn't the host's: the page it drew goes with it, and what
        // the screen says is what the store called it.
        await until(() => !find("iframe[data-canvas-frame]"), "the kept page to go")
        await settle()
        assert.match(
          find("[data-canvas-page]")?.textContent ?? "",
          /This canvas is gone\./,
          "the GONE sentence, with no cause named",
        )
        assert.deepEqual(said, [], "nothing is said of a canvas that is simply gone")
        assert.ok(missing("[data-canvas-list]"), "and the reader is not sent anywhere")
      })
    })
  }),
)

test(
  "a canvas the host no longer holds empties its queue and leaves the rest to be drained",
  atWidth(390, async () => {
    // A canvas deleted on another device answers 404 to a put as it does to a remove: the queue row
    // goes, the Pending row it kept goes with it, and the pass moves on to the next canvas. A pass
    // that stopped at the first 404 would keep every other canvas's writes queued behind a canvas no
    // host holds.
    const bot = await seedCanvasChat("canvas-gone-queued")
    // The canvas the host has forgotten sorts first, so a pass that returned on it would never ask
    // for the one the host still holds.
    const gone = "a-gone"
    for (const [canvasId, id, n] of [
      [gone, "one", 7],
      [KEPT.id, "two", 8],
    ] as const) {
      await keepWrite(bot, canvasId, { collection: "items", id, doc: { n }, at: 5, pending: true })
      await enqueueWrite(bot, canvasId, { method: "put", collection: "items", id, doc: { n } })
    }
    const calls: string[] = []
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input))
      if (new RegExp(`/canvases/${gone}/call$`).test(url.pathname)) {
        calls.push(gone)
        return json({ error: { message: "There is no such canvas." } }, 404)
      }
      if (/\/canvases\/[^/]+\/call$/.test(url.pathname)) {
        calls.push(KEPT.id)
        const body = JSON.parse(String(init?.body)) as { args: Record<string, unknown> }
        return json({ object: "gots.canvas.call", result: { ...body.args, at: 100 } })
      }
      return json({ error: { message: "no route" } }, 404)
    }) as unknown as typeof fetch

    await withToasts(async (said) => {
      await drainOutbox(bot)
      assert.equal(said.length, 1, "the 404 is said once")
      assert.match(said[0], /items \/ one/, "naming the document the host no longer holds")
    })
    assert.deepEqual(calls, [gone, KEPT.id], "the pass went on to the canvas the host still holds")
    assert.deepEqual(await db.canvasOutbox.toArray(), [], "neither canvas has anything left queued")
    assert.deepEqual(
      await cachedDocs(bot, KEPT.id),
      [{ collection: "items", id: "two", doc: { n: 8 }, at: 100 }],
      "the write the host answered is the row it kept",
    )
    assert.deepEqual(await cachedDocs(bot, gone), [], "and the gone canvas kept nothing of its own")
  }),
)

test("a canvas the host no longer holds takes the writes queued for it", async () => {
  // A canvas deleted on the host leaves no queue: the writes it kept are for a canvas no bot holds,
  // and a queue row the device still lists is a document the budget would spare for ever.
  const bot = await seedCanvasChat("canvas-forget-queued")
  await enqueueWrite(bot, KEPT.id, { method: "put", collection: "items", id: "one", doc: { n: 7 } })
  assert.equal(await db.canvasOutbox.count(), 1, "the write waits")
  await forgetCanvas(bot, KEPT.id)
  assert.deepEqual(await db.canvasOutbox.toArray(), [], "and goes with the canvas")
})

test(
  "a drain takes the canvas's own turn, so a queued write cannot overtake a page's",
  atWidth(390, async () => {
    // The host handles a canvas's writes in the order it is asked, and the drain sends one a page
    // kept earlier. It takes the same per-canvas turn a page's own write takes, so the queue is sent
    // after the write already out rather than alongside it.
    const bot = await seedCanvasChat("canvas-drain-lock")
    await db.canvasCache.put({
      key: canvasCacheKey(bot, KEPT.id),
      connection: connectionKey(bot),
      canvasId: KEPT.id,
      canvas: KEPT,
    })
    const host: Host = { docs: [DOC], calls: [] }
    serveCanvases(host)
    await enqueueWrite(bot, KEPT.id, { method: "put", collection: "items", id: "two", doc: { n: 1 } })
    let release: () => void = () => {}
    host.holdCall = () => new Promise<void>((done) => (release = done))
    const page = writeCanvasData("c1", { method: "put", collection: "items", id: "one", doc: { n: 2 } })
    await until(() => host.calls.length === 1, "the page's write to reach the host")
    const queued = drainCanvas(bot, KEPT.id)
    await settle()
    assert.equal(host.calls.length, 1, "the queued write waits the page's turn out")
    release()
    await page
    await queued
    assert.deepEqual(
      host.calls.map((one) => one.args.id),
      ["one", "two"],
      "and the queue is sent after it, not beside it",
    )
  }),
)

/**
 * The words the app says when another device's delete takes the canvas the reader is on — one
 * sentence, naming no canvas, since the record it was about just left the store.
 */
const ELSEWHERE = "This canvas was deleted on another device."

/**
 * Canvas's two screens and the list they leave for, at their own addresses: the shape a canvas that
 * goes from under the reader is walked in.
 */
const canvases = (entry: string) => (
  <MemoryRouter initialEntries={[entry]}>
    <Routes>
      <Route path="/canvas" element={<CanvasPage />} />
      <Route path="/canvas/:id" element={<CanvasView />} />
      <Route path="/canvas/:id/edit" element={<CanvasEdit />} />
    </Routes>
  </MemoryRouter>
)

/** A canvas's delete, from its chat head's `…`: the row, the question and its own word (G9). */
async function deleteFromChat() {
  await click(find('button[aria-label="Canvas options"]'))
  await until(() => Boolean(find('[data-bar-menu-item="delete"]')), "the chat's menu")
  await click(find('[data-bar-menu-item="delete"]'))
  await until(() => Boolean(document.querySelector('[role="alertdialog"]')), "the question")
  const yes = findText('[role="alertdialog"] button', "Delete")
  await click(yes ?? null)
}

/**
 * A host holding one canvas, by its own id: the record and the page it answers a read with, and the
 * list that names it. `held.on` false is the state a delete made anywhere leaves the bot in — its
 * list names nothing — and the delete's own answer moves it there, so both ways out of a canvas are
 * one fake. A read after it is a 404, which is a canvas gone by the read's own rule.
 */
function serveOne(id: string, held: { on: boolean }) {
  const answer = () => ({ ...hostAnswer(), id })
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/info")) return json({ version: "0.113.0", features: ["canvas"] })
    if (/\/canvases\/[^/]+$/.test(url.pathname) && init?.method === "DELETE") {
      held.on = false
      return json({ object: "gots.canvas.deleted" })
    }
    if (/\/canvases\/[^/]+$/.test(url.pathname))
      return held.on
        ? json({ object: "gots.canvas", canvas: answer() })
        : json({ error: { message: "no such canvas" } }, 404)
    if (url.pathname.endsWith("/canvases"))
      return json({ object: "gots.canvases", canvases: held.on ? [answer()] : [] })
    return json({ error: { message: "no route" } }, 404)
  }) as unknown as typeof fetch
}

test(
  "a deletion another device made leaves the canvas for the list, once",
  atWidth(390, async () => {
    // A canvas this device kept and is drawing, whose bot's next answer doesn't name it: the answer
    // is the whole of what the bot holds, so the canvas went somewhere else — and the reader on it
    // lands on the Canvas list, told once, rather than left on a canvas no bot has.
    const id = "c-deleted-elsewhere"
    await seedKeptCopy("canvas-deleted-elsewhere", id, { ...KEPT, id })
    const held = { on: true }
    serveOne(id, held)
    await withToasts(async (said) => {
      await mount(canvases(`/canvas/${id}`), async () => {
        await until(() => Boolean(find("iframe[data-canvas-frame]")), "the kept page to draw")
        // The sweep the change stream runs, with the bot's list naming nothing any more.
        held.on = false
        await act(() => refreshCanvases())
        await until(() => Boolean(find("[data-canvas-list]")), "the Canvas list to land on")
        assert.ok(missing("iframe[data-canvas-frame]"), "and the canvas's screen to be gone")
        assert.deepEqual(said, [ELSEWHERE], "one toast, in the words it is said in")
      })
    })
  }),
)

test(
  "a deletion another device made leaves the edit screen for the list, once",
  atWidth(390, async () => {
    // The same departure, on the canvas's other screen: the reader is on its chat, its bot's next
    // answer names nothing, and the screen they are on is no more theirs than the page was — one
    // toast, and the Canvas list in its place.
    const id = "c-edit-deleted-elsewhere"
    const bot = await seedKeptCopy("canvas-edit-deleted-elsewhere", id, { ...KEPT, id })
    const held = { on: true }
    serveOne(id, held)
    await withToasts(async (said) => {
      await mount(
        <MemoryRouter initialEntries={[`/canvas/${id}/edit`]}>
          <Routes>
            <Route path="/canvas" element={<CanvasPage />} />
            <Route path="/canvas/:id/edit" element={<CanvasEdit />} />
          </Routes>
        </MemoryRouter>,
        async () => {
          await until(() => Boolean(find("[data-canvas-options-open]")), "the record to draw")
          // The canvas change the bot's delete notes, which is what this screen reads its record
          // on, and a list that names nothing any more.
          held.on = false
          await act(async () => noteChange(connectionKey(bot), "canvas"))
          await until(() => Boolean(find("[data-canvas-list]")), "the Canvas list to land on")
          await settle()
          assert.ok(
            missing('button[aria-label="Back to the page"]'),
            "and the edit screen to be gone",
          )
          assert.deepEqual(said, [ELSEWHERE], "one toast, in the words it is said in")
        },
      )
    })
  }),
)

test(
  "the reason a canvas was first called gone outlasts the read that called it",
  atWidth(390, async () => {
    // The edit screen's read is the sweep, and the sweep's answer is what calls the canvas gone
    // elsewhere. That read must not then restate the same departure as a plain gone — the reason
    // written first is the one kept — or the toast it owes is never said and its address is locked.
    const id = "c-edit-mark-kept"
    const bot = await seedKeptCopy("canvas-edit-mark-kept", id, { ...KEPT, id })
    const held = { on: true }
    serveOne(id, held)
    // The hook both screens read, drawn as a word: what the store says of the canvas, not the
    // screen it is said on.
    function Probe() {
      const { missing, elsewhere } = useCanvasRecord(id)
      return <p data-probe>{`${missing}/${elsewhere}`}</p>
    }
    await mount(<Probe />, async () => {
      await until(() => find("[data-probe]")?.textContent === "false/false", "the record's first word")
      held.on = false
      await act(async () => noteChange(connectionKey(bot), "canvas"))
      await until(() => find("[data-probe]")?.textContent === "true/true", "the sweep's elsewhere")
      // A moment later the read's own continuation has run: the mark is the one it found.
      await act(async () => {
        await new Promise((done) => setTimeout(done, 50))
      })
      assert.equal(find("[data-probe]")?.textContent, "true/true", "and the reason it went is kept")
    })
  }),
)

test(
  "a canvas another device deleted is looked at once more, and no more",
  async () => {
    // The one look a canvas another device deleted is owed is recorded by the store, not inferred
    // from the reason it went: a look that finds nothing — a bot that can't be reached — is still the
    // look, so the next ask about that address is no look at all.
    const id = "c-looked-at-once"
    await seedKeptCopy("canvas-looked-at-once", id, { ...KEPT, id })
    const asked: string[] = []
    let holds = true
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith("/info")) return json({ version: "0.113.0", features: ["canvas"] })
      if (/\/canvases\/[^/]+$/.test(url.pathname))
        return json({ object: "gots.canvas", canvas: { ...hostAnswer(), id } })
      if (url.pathname.endsWith("/canvases"))
        return json({ object: "gots.canvases", canvases: holds ? [{ ...hostAnswer(), id }] : [] })
      return json({ error: { message: "no route" } }, 404)
    }) as unknown as typeof fetch
    // The canvas as this device read it, and then a bot whose answer leaves it out.
    await act(() => refreshCanvas(id).catch(() => undefined))
    holds = false
    await act(() => refreshCanvases())
    // The address is looked at once more, and the bot it names isn't answering.
    serveNothing(asked)
    await act(() => refreshCanvas(id).catch(() => undefined))
    const looked = asked.length
    await act(() => refreshCanvas(id).catch(() => undefined))
    assert.equal(looked, 1, "the one look another device's delete is owed went out")
    assert.equal(asked.length, 1, "and no look after it")
  },
)

test(
  "a canvas this device deleted is never looked at again",
  async () => {
    // The other end of the same rule: a delete from here is final, so an address it left is never
    // asked about — the store says so rather than the read deciding it again.
    const id = "c-deleted-and-never-looked"
    await seedKeptCopy("canvas-deleted-never-looked", id, { ...KEPT, id })
    const held = { on: true }
    serveOne(id, held)
    await act(() => refreshCanvas(id).catch(() => undefined))
    await act(() => deleteCanvas(id))
    const asked: string[] = []
    serveNothing(asked)
    await act(() => refreshCanvas(id).catch(() => undefined))
    assert.deepEqual(asked, [], "nothing was asked about a canvas this device deleted")
  },
)

test(
  "a listing that names a canvas called gone brings it back",
  async () => {
    // The fourth way the rule runs: a bot's answer that names an id this device called gone is newer
    // evidence than the look that called it gone, so the address is read again, and — the look it was
    // owed going with the mark — a canvas that goes a second time is still owed its own one look.
    const id = "c-revived-by-a-listing"
    await seedKeptCopy("canvas-revived-by-a-listing", id, { ...KEPT, id })
    // The chat that carried this canvas names it, which is how the app still finds its bot once the
    // copy has gone; the seeded chat names the default canvas, so this case says its own.
    const chat = await db.conversations.toCollection().first()
    if (chat) await db.conversations.put({ ...chat, canvasId: id })
    const state = { names: true }
    const reads: string[] = []
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith("/info")) return json({ version: "0.113.0", features: ["canvas"] })
      if (/\/canvases\/[^/]+$/.test(url.pathname)) {
        reads.push(url.pathname)
        return state.names
          ? json({ object: "gots.canvas", canvas: { ...hostAnswer(), id } })
          : json({ error: { message: "no such canvas" } }, 404)
      }
      if (url.pathname.endsWith("/canvases"))
        return json({
          object: "gots.canvases",
          canvases: state.names ? [{ ...hostAnswer(), id }] : [],
        })
      return json({ error: { message: "no route" } }, 404)
    }) as unknown as typeof fetch
    // The host has forgotten it: the read drops it, and the look that found nothing settles it.
    await act(() => refreshCanvas(id).catch(() => undefined))
    state.names = false
    await act(() => refreshCanvas(id).catch(() => undefined))
    const looked = reads.length
    await act(() => refreshCanvas(id).catch(() => undefined))
    assert.equal(reads.length, looked, "a canvas a look found nothing of is not read again")
    // A bot's list names it, which is newer than the look.
    state.names = true
    await act(() => refreshCanvases())
    await act(() => refreshCanvas(id).catch(() => undefined))
    assert.equal(reads.length, looked + 1, "the listing brought the address back")
    // Gone again, by another device's answer this time: the look it is owed is its own, not the one
    // the address was already spent on.
    state.names = false
    await act(() => refreshCanvases())
    const left = reads.length
    await act(() => refreshCanvas(id).catch(() => undefined))
    await act(() => refreshCanvas(id).catch(() => undefined))
    assert.equal(reads.length, left + 1, "one look for the departure the revival put behind it")
  },
)

test(
  "a bot that did not answer leaves the canvas where it is",
  atWidth(390, async () => {
    // A bot that didn't answer proves nothing about a canvas it didn't name: the sweep changes
    // nothing, the reader stays on the canvas, and nothing is said about it.
    const id = "c-kept-past-silence"
    await seedKeptCopy("canvas-kept-past-silence", id, { ...KEPT, id })
    serveOne(id, { on: true })
    await withToasts(async (said) => {
      await mount(canvases(`/canvas/${id}`), async () => {
        await until(() => Boolean(find("iframe[data-canvas-frame]")), "the kept page to draw")
        serveNothing([])
        await act(() => refreshCanvases())
        assert.ok(find("iframe[data-canvas-frame]"), "the canvas stays drawn")
        assert.ok(missing("[data-canvas-list]"), "and the list never takes its place")
        assert.deepEqual(said, [], "nothing is said of a canvas no answer named")
      })
    })
  }),
)

test(
  "a canvas opened while a list answer is out is not called gone",
  atWidth(390, async () => {
    // The answer was read before the canvas was made, so it names nothing of it: what a sweep judges
    // is what this device was drawing when it asked, and a record that landed after the ask is no
    // evidence either way. Judged against what is drawn when the answer lands, the canvas would be
    // called deleted elsewhere — and the reader taken off a canvas no one deleted.
    const id = "c-made-during-a-sweep"
    await seedCanvasChat("canvas-made-during-a-sweep", id)
    let release: () => void = () => {}
    let asked = false
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith("/info")) return json({ version: "0.113.0", features: ["canvas"] })
      if (url.pathname.endsWith("/canvases")) {
        asked = true
        await new Promise<void>((done) => (release = done))
        return json({ object: "gots.canvases", canvases: [] })
      }
      if (/\/canvases\/[^/]+$/.test(url.pathname))
        return json({ object: "gots.canvas", canvas: { ...hostAnswer(), id } })
      return json({ error: { message: "no route" } }, 404)
    }) as unknown as typeof fetch
    await withToasts(async (said) => {
      // The sweep goes out before the canvas is opened, and its list answer is held until the
      // canvas's own read has landed: an answer older than the row it leaves out.
      const swept = refreshCanvases()
      await until(() => asked, "the list read to be out")
      await mount(canvases(`/canvas/${id}`), async () => {
        await until(() => Boolean(find("iframe[data-canvas-frame]")), "the canvas to draw")
        await act(async () => {
          release()
          await swept
        })
        await settle()
        assert.deepEqual(said, [], "nothing is said: no answer named the canvas, and none had seen it")
        assert.ok(find("iframe[data-canvas-frame]"), "and the reader stays where they are")
        assert.ok(missing("[data-canvas-list]"), "never on the list an answer would send them to")
      })
    })
  }),
)

test(
  "the reader's own delete is not renamed by the read its change sends",
  atWidth(390, async () => {
    // The plugin notes a canvas change inside its own delete, so the read that change sends can
    // land while the delete is still out — and answer 404, since the host has already let the
    // canvas go. That read is the reader's own delete seen a second time, not another device's,
    // so the only words are the delete's.
    const id = "c-deleted-with-a-slow-host"
    const bot = await seedKeptCopy("canvas-deleted-slowly", id, { ...KEPT, id })
    const held = { on: true, asked: false }
    let release: () => void = () => {}
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith("/info")) return json({ version: "0.113.0", features: ["canvas"] })
      if (/\/canvases\/[^/]+$/.test(url.pathname) && init?.method === "DELETE") {
        held.on = false
        held.asked = true
        // The host has deleted it; its answer is slow to come back, as a phone's link can be.
        await new Promise<void>((done) => (release = done))
        return json({ object: "gots.canvas.deleted" })
      }
      if (/\/canvases\/[^/]+$/.test(url.pathname))
        return held.on
          ? json({ object: "gots.canvas", canvas: { ...hostAnswer(), id } })
          : json({ error: { message: "no such canvas" } }, 404)
      if (url.pathname.endsWith("/canvases"))
        return json({ object: "gots.canvases", canvases: held.on ? [{ ...hostAnswer(), id }] : [] })
      return json({ error: { message: "no route" } }, 404)
    }) as unknown as typeof fetch
    await withToasts(async (said) => {
      await mount(canvases(`/canvas/${id}/edit`), async () => {
        await until(() => Boolean(find("[data-canvas-options-open]")), "the canvas's options")
        await deleteFromChat()
        // The delete is out; the change it noted sends a read, which comes back 404.
        await until(() => held.asked, "the delete to reach the host")
        await act(async () => noteChange(connectionKey(bot), "canvas"))
        await settle()
        release()
        await until(() => Boolean(find("[data-canvas-list]")), "the list the delete lands on")
        assert.ok(said.includes("Canvas deleted."), "the delete's own words")
        assert.equal(said.includes(ELSEWHERE), false, "and no other-device sentence beside them")
      })
    })
  }),
)

test(
  "a canvas deleted from its own options says Canvas deleted., not another device",
  atWidth(390, async () => {
    // The reader's own delete is no news about another device: the words are the ones the delete
    // has always said, and the elsewhere sentence is never said over it.
    const id = "c-deleted-here"
    await seedKeptCopy("canvas-deleted-here", id, { ...KEPT, id })
    serveOne(id, { on: true })
    await withToasts(async (said) => {
      await mount(canvases(`/canvas/${id}/edit`), async () => {
        await until(() => Boolean(find("[data-canvas-options-open]")), "the canvas's options")
        await deleteFromChat()
        await until(() => Boolean(find("[data-canvas-list]")), "the list the delete lands on")
        assert.ok(said.includes("Canvas deleted."), "the delete's own words")
        assert.equal(said.includes(ELSEWHERE), false, "and only those")
      })
    })
  }),
)
