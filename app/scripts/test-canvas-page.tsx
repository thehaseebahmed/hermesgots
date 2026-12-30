/**
 * A page reading its own data off this phone's rows, and knowing what it doesn't have.
 *
 * The rows are filled by a sweep (`canvas-sweep.ts`); these cases write them directly, because what is
 * under test is what a read answers, not how the rows got there. A read never reaches the host, so
 * every case here runs with the host silent — and what makes a read honest is the sweep's mark: until
 * a sweep has reached its last page, a list says it is partial and a get refuses to call a document it
 * can't find missing, since absence is only evidence after a completed sweep.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes } from "react-router"

import { BRIDGE_MESSAGE, type CanvasDoc } from "@/lib/canvas-bridge"
import { canvasCacheKey } from "@/lib/canvas-cache"
import { cachedDocs, beginSweep, completeSweep, keepDocs } from "@/lib/canvas-docs"
import { CANVAS_UNREACHABLE } from "@/lib/canvases"
import { connectionKey } from "@/lib/connection"
import { db } from "@/lib/db"
import { CanvasView } from "@/routes/canvas"

import { botProfile, find, json, mount, seedSettings, until } from "./component-kit.tsx"

const PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Reading</title>
  </head>
  <body><h1>Reading</h1></body>
</html>`

const CANVAS = {
  id: "c1",
  profileId: "bot-1",
  title: "A reading list",
  version: 3,
  pinned: false,
  hidden: false,
  at: 5,
  createdAt: 1,
  sessionId: "gots-chat-1",
  chatId: "chat-1",
  canUndo: true,
  html: PAGE,
}

/** A document of the one collection every case here reads. */
const doc = (n: number): CanvasDoc => ({
  collection: "items",
  id: `d${String(n).padStart(4, "0")}`,
  doc: { n },
  at: n + 1,
})

/** A host that answers nothing at all: every read and every write here is the device's own. */
function serveNothing() {
  globalThis.fetch = (async () => {
    throw new TypeError("Failed to fetch")
  }) as unknown as typeof fetch
}

/** The bot, its canvas's chat, its kept copy and no rows left over from another case. */
async function seed(name: string) {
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
    id: CANVAS.chatId,
    profileId: "bot-1",
    title: CANVAS.title,
    titleEdited: true,
    hermesSessionId: CANVAS.sessionId,
    createdAt: 1,
    updatedAt: 2,
    changedAt: 2,
    canvasId: CANVAS.id,
  })
  const bot = (await db.profiles.get("bot-1"))!
  await db.canvasCache.put({
    key: canvasCacheKey(bot, CANVAS.id),
    connection: connectionKey(bot),
    canvasId: CANVAS.id,
    canvas: { ...CANVAS, profileId: bot.id },
  })
  return bot
}

const screen = (
  <MemoryRouter initialEntries={[`/canvas/${CANVAS.id}`]}>
    <Routes>
      <Route path="/canvas/:id" element={<CanvasView />} />
    </Routes>
  </MemoryRouter>
)

const drawn = () => find("iframe[data-canvas-frame]")?.getAttribute("srcdoc") ?? ""

/** A page's call, as the app hears it from the frame, and the reply it posts back. */
function speak() {
  const posted: { reply: number; ok: boolean; error?: string; code?: string; value?: unknown }[] = []
  const page = (find("iframe[data-canvas-frame]") as HTMLIFrameElement).contentWindow
  assert.ok(page, "the frame has a window of its own")
  Object.defineProperty(page, "postMessage", {
    configurable: true,
    value: (data: { reply: number; ok: boolean; error?: string; code?: string; value?: unknown }) =>
      posted.push(data),
  })
  const ask = async (data: Record<string, unknown>) => {
    posted.length = 0
    await act(async () => {
      window.dispatchEvent(new window.MessageEvent("message", { data, source: page }))
    })
    await until(() => posted.length > 0, `the page's '${String(data.method)}' to be answered`)
    return posted[0]
  }
  return ask
}

/** The page as the app draws it, with the rows this device holds behind it. */
async function open(
  name: string,
  rows: CanvasDoc[],
  story: (asked: {
    bot: Awaited<ReturnType<typeof seed>>
    ask: ReturnType<typeof speak>
    /** The keys the rows were kept under: what a completed sweep of them prunes against. */
    keys: string[]
  }) => Promise<void>,
) {
  const bot = await seed(name)
  const { keys } = await keepDocs(bot, CANVAS.id, rows)
  serveNothing()
  await mount(screen, async () => {
    await until(() => drawn().includes("<h1>Reading</h1>"), "the canvas to draw")
    await story({ bot, ask: speak(), keys })
  })
}

test("a page lists what the sweep has and asks whether it is partial", async () => {
  // A list answers its collection's documents — the bare array every canvas already written reads —
  // and whether the device can claim they are the canvas whole is a verb of its own, so a page that
  // needs to know asks `canvas.data.partial` instead of reading a second field off its rows. A sweep
  // begun again is no longer whole either, since a document it hasn't reached yet is not gone.
  const rows = [doc(0), doc(1), doc(2)]
  await open("page-partial", rows, async ({ bot, ask, keys }) => {
    let reply = await ask({ type: BRIDGE_MESSAGE, call: 1, method: "list", collection: "items" })
    assert.deepEqual(reply, { type: BRIDGE_MESSAGE, reply: 1, ok: true, value: rows })

    let partial = await ask({ type: BRIDGE_MESSAGE, call: 2, method: "partial", collection: "items" })
    assert.deepEqual(partial, { type: BRIDGE_MESSAGE, reply: 2, ok: true, value: true })

    await completeSweep(bot, CANVAS.id, 0, 3, keys)
    reply = await ask({ type: BRIDGE_MESSAGE, call: 3, method: "list", collection: "items" })
    assert.equal(reply.ok, true)
    assert.deepEqual(reply.value, rows)
    partial = await ask({ type: BRIDGE_MESSAGE, call: 4, method: "partial", collection: "items" })
    assert.equal(partial.value, false, "a completed sweep is the whole of it")

    await beginSweep(bot, CANVAS.id)
    partial = await ask({ type: BRIDGE_MESSAGE, call: 5, method: "partial", collection: "items" })
    assert.equal(partial.value, true, "a sweep under way is not whole either")
  })
})

test("a get of an unswept id throws instead of answering null", async () => {
  // Absence is only evidence after a completed sweep: before one, the rows the device holds are a part
  // of the canvas, and a document it can't find may simply not have been read yet. A page told `null`
  // would draw it as deleted.
  await open("page-unswept-get", [doc(0)], async ({ bot, ask, keys }) => {
    let reply = await ask({
      type: BRIDGE_MESSAGE,
      call: 1,
      method: "get",
      collection: "items",
      id: "d0009",
    })
    assert.equal(reply.ok, false, "a get of a document the rows don't hold is refused")
    assert.match(reply.error ?? "", /partial/)
    assert.equal(reply.code, "partial", "and says so in a code a page can branch on")
    assert.equal(reply.value, undefined, "and answers no document at all")

    // The same read after a completed sweep is an answer: this device has seen the canvas whole, and
    // the document really isn't in it.
    await completeSweep(bot, CANVAS.id, 0, 1, keys)
    reply = await ask({
      type: BRIDGE_MESSAGE,
      call: 2,
      method: "get",
      collection: "items",
      id: "d0009",
    })
    assert.deepEqual(reply, { type: BRIDGE_MESSAGE, reply: 2, ok: true, value: null })

    // The one it does hold answers either way, partial or whole.
    reply = await ask({
      type: BRIDGE_MESSAGE,
      call: 3,
      method: "get",
      collection: "items",
      id: "d0000",
    })
    assert.deepEqual(reply, { type: BRIDGE_MESSAGE, reply: 3, ok: true, value: doc(0) })
  })
})

test("a get reads one row and a page reads one page of the table", async () => {
  // A collection of five thousand is what the rows are for: a `get` that carries it to find one row
  // costs a collection per document, and a `page` that carries it is the read `page` exists to
  // replace. What each call reads off the table is what this counts — the index it was answered from.
  const rows = Array.from({ length: 5000 }, (_, n) => doc(n))
  await open("page-point", rows, async ({ ask }) => {
    assert.ok(
      db.canvasDocs.schema.indexes.some((one) => one.name === "[canvasId+collection+id]"),
      "the table carries the index a page's keyset is read on",
    )

    const reads: string[] = []
    const table = db.canvasDocs as unknown as Record<string, unknown>
    const where = table.where as (index: string) => Record<string, unknown>
    const get = table.get as (key: string) => Promise<unknown>
    table.get = (key: string) => {
      reads.push("one row")
      return get.call(db.canvasDocs, key)
    }
    table.where = (index: string) => {
      const clause = where.call(db.canvasDocs, index)
      // What the clause is *asked* for is the cost: a page read off the keyset is the rows it asked
      // for, while a read of the collection is every row of it and then a cut. `.limit` and `.offset`
      // answer another collection, so the watch rides them too.
      const watched = (collection: Record<string, unknown>): Record<string, unknown> => {
        const toArray = collection.toArray as () => Promise<unknown>
        collection.toArray = () => {
          reads.push(`rows from ${index}`)
          return toArray.call(collection)
        }
        for (const name of ["limit", "offset"]) {
          const next = collection[name] as (...args: unknown[]) => Record<string, unknown>
          collection[name] = (...args: unknown[]) => watched(next.apply(collection, args))
        }
        const count = collection.count as () => Promise<number>
        collection.count = () => {
          reads.push(`count from ${index}`)
          return count.call(collection)
        }
        return collection
      }
      for (const name of ["between", "equals"]) {
        const narrowed = clause[name] as (...args: unknown[]) => Record<string, unknown>
        clause[name] = (...args: unknown[]) => watched(narrowed.apply(clause, args))
      }
      return clause
    }
    try {
      const got = await ask({
        type: BRIDGE_MESSAGE,
        call: 1,
        method: "get",
        collection: "items",
        id: "d0007",
      })
      assert.deepEqual(got, { type: BRIDGE_MESSAGE, reply: 1, ok: true, value: doc(7) })
      assert.deepEqual(reads, ["one row"], "a get is one row by its key, and no collection at all")

      reads.length = 0
      const paged = await ask({
        type: BRIDGE_MESSAGE,
        call: 2,
        method: "page",
        collection: "items",
        limit: 5,
      })
      assert.equal((paged.value as { rows: CanvasDoc[] }).rows.length, 5)
      assert.deepEqual(
        [...new Set(reads.filter((one) => one.startsWith("rows from")))],
        ["rows from [canvasId+collection+id]"],
        "a page's rows come off the keyset, never off the collection they belong to",
      )
      assert.ok(
        reads.includes("count from [canvasId+collection]"),
        "and its total is the index's count, which carries no document",
      )
    } finally {
      table.where = where
      table.get = get
    }
  })
})

test("a list of 5001 refuses and names page", async () => {
  // The goal is five thousand bookmarks in one collection; a silently short array is a wrong answer no
  // page can detect, so a list past that is refused whole and says which call does answer it.
  const cap = 5000
  const many = Array.from({ length: cap + 1 }, (_, n) => doc(n))
  await open("page-too-many", many, async ({ ask }) => {
    const refused = await ask({
      type: BRIDGE_MESSAGE,
      call: 1,
      method: "list",
      collection: "items",
    })
    assert.equal(refused.ok, false)
    assert.match(
      refused.error ?? "",
      /canvas\.data\.page/,
      "the refusal names the call that answers it",
    )
    assert.match(refused.error ?? "", /5001/, "and says how many documents the collection holds")

    // What it names works: the first page of the same collection.
    const first = await ask({
      type: BRIDGE_MESSAGE,
      call: 2,
      method: "page",
      collection: "items",
      limit: 500,
    })
    assert.equal(first.ok, true)
    const page = first.value as {
      rows: CanvasDoc[]
      next: string | null
      total: number
      partial: boolean
    }
    assert.equal(page.rows.length, 500)
    assert.equal(page.rows[0].id, "d0000")
    assert.equal(page.next, "d0499", "the next page starts after this one's last row")
    assert.equal(page.total, cap + 1)
    assert.equal(page.partial, true)
  })
})

test("a page asks the host for fifty rows and holds fifty", async () => {
  // A collection of five thousand is not the page's to filter: it asks the host for one filtered,
  // sorted page and holds only what came back. With the bot away there is no such answer, so the
  // refusal is the one every host read gives and `page` still reads this device's own rows.
  const rows = [doc(0), doc(1)]
  await open("page-query", rows, async ({ bot, ask }) => {
    const spec = {
      collection: "items",
      where: [{ field: "done", op: "eq", value: false }],
      order: { field: "at", dir: "desc" },
      limit: 50,
      offset: 0,
    }

    const away = await ask({ type: BRIDGE_MESSAGE, call: 1, method: "query", ...spec })
    assert.equal(away.ok, false, "a query needs the host, and the host is away")
    assert.equal(away.error, CANVAS_UNREACHABLE)

    // The call the guide names as the one that works without the host.
    const paged = await ask({
      type: BRIDGE_MESSAGE,
      call: 2,
      method: "page",
      collection: "items",
      limit: 50,
    })
    assert.equal(paged.ok, true, "the device's own rows still answer a page")
    assert.equal((paged.value as { rows: CanvasDoc[] }).rows.length, rows.length)

    // The host answers the query with fifty of its five thousand.
    const asked: { shape: string; args: Record<string, unknown> }[] = []
    const fifty = Array.from({ length: 50 }, (_, n) => ({
      collection: "items",
      id: `f${String(n).padStart(3, "0")}`,
      doc: { n },
      at: 1_000 + n,
    }))
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input))
      if (/\/canvases\/[^/]+\/call$/.test(url.pathname)) {
        asked.push(JSON.parse(String(init?.body)))
        return json({ object: "gots.canvas.call", result: { documents: fifty, total: 5_000 } })
      }
      throw new TypeError("Failed to fetch")
    }) as unknown as typeof fetch

    const answer = await ask({ type: BRIDGE_MESSAGE, call: 3, method: "query", ...spec })
    assert.equal(answer.ok, true)
    const held = answer.value as { documents: CanvasDoc[]; total: number }
    assert.equal(held.documents.length, 50, "the page holds the page it was given, not the canvas")
    assert.deepEqual(held.documents, fifty)
    assert.equal(held.total, 5_000, "and the whole filter's total beside it")

    // One call, carrying the spec and no document: the host is what filters, sorts and pages.
    assert.deepEqual(asked, [{ shape: "data.query", args: spec }])
    // The phone's own rows are what the sweep left: a query reads the host, it fills nothing here.
    assert.deepEqual(
      (await cachedDocs(bot, CANVAS.id, "items")).map((row) => row.id),
      rows.map((row) => row.id),
    )
  })
})

test("a page reads one page of its rows and a count without them", async () => {
  // A page of five thousand bookmarks is read a page at a time, and asks how many there are without
  // carrying one: the count is the device's index, and every page says where the next starts.
  const rows = [doc(0), doc(1), doc(2)]
  await open("page-of-rows", rows, async ({ ask }) => {
    const first = await ask({
      type: BRIDGE_MESSAGE,
      call: 1,
      method: "page",
      collection: "items",
      limit: 2,
    })
    assert.deepEqual(first.value, {
      rows: [doc(0), doc(1)],
      next: "d0001",
      total: 3,
      partial: true,
    })

    const last = await ask({
      type: BRIDGE_MESSAGE,
      call: 2,
      method: "page",
      collection: "items",
      after: "d0001",
      limit: 2,
    })
    assert.deepEqual(last.value, { rows: [doc(2)], next: null, total: 3, partial: true })

    const counted = await ask({
      type: BRIDGE_MESSAGE,
      call: 3,
      method: "count",
      collection: "items",
    })
    assert.deepEqual(counted, { type: BRIDGE_MESSAGE, reply: 3, ok: true, value: 3 })
  })
})

test("a page reads its own bot's rows when two bots name one canvas", async () => {
  // A canvas's id is its host's uuid, so two bots can hold a canvas by the same id: the rows are
  // filed under the connection as well, and a page or a count that read the index alone would repeat
  // the other bot's documents and call the doubled number the total.
  const mine = [doc(0), doc(2), doc(4)]
  const theirs = [doc(1), doc(3), doc(5)]
  await open("page-two-bots", mine, async ({ bot, ask, keys }) => {
    await completeSweep(bot, CANVAS.id, 0, 5, keys)
    const other = botProfile("page-two-bots-other", { id: "bot-2", botId: "bot-2" })
    await db.profiles.put(other)
    await completeSweep(other, CANVAS.id, 0, 6, (await keepDocs(other, CANVAS.id, theirs)).keys)

    // Theirs interleave with ours, so a page that read the index alone would answer one of theirs in
    // place of one of ours and count six.
    const first = await ask({
      type: BRIDGE_MESSAGE,
      call: 1,
      method: "page",
      collection: "items",
      limit: 2,
    })
    assert.deepEqual(first.value, {
      rows: [doc(0), doc(2)],
      next: "d0002",
      total: 3,
      partial: false,
    })

    const counted = await ask({ type: BRIDGE_MESSAGE, call: 2, method: "count", collection: "items" })
    assert.deepEqual(counted, { type: BRIDGE_MESSAGE, reply: 2, ok: true, value: 3 })

    // And the other bot's rows are still its own, untouched by the read.
    assert.deepEqual(
      (await cachedDocs(other, CANVAS.id, "items")).map((row) => row.id),
      theirs.map((row) => row.id),
    )
  })
})
