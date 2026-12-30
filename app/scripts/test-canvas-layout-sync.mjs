/**
 * Canvas's layout rides the appearance document: which canvases show as their widget and at which
 * size, the order and the small cards each land on another device, a refresh of what a tile caches
 * moves no clock, and the newer side wins.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { boardRecord, setBoard, syncBoard } from "../src/lib/canvas-board.ts"
import {
  orderRecord,
  setCanvasOrder,
  setCardSmall,
  smallCardsRecord,
} from "../src/lib/canvas-order.ts"
import { syncThemeDocument } from "../src/lib/theme-sync.ts"

const memory = new Map()
globalThis.localStorage = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: (key) => memory.delete(key),
  clear: () => memory.clear(),
  key: (index) => [...memory.keys()][index] ?? null,
  get length() {
    return memory.size
  },
}
globalThis.document = { documentElement: { dataset: {} } }

function host() {
  let remote = undefined
  return {
    transport: {
      async getDoc() {
        return remote
      },
      async putDoc(_name, entries) {
        remote = { data: entries, etag: String(Math.random()) }
        return true
      },
      async deleteDoc() {},
    },
    data: () => remote?.data ?? {},
  }
}

/** Another device: nothing kept, nothing in memory. */
function anotherDevice() {
  memory.clear()
  for (const r of [boardRecord, orderRecord, smallCardsRecord]) r.reset()
}

const tile = { bot: "p1", id: "c1", size: "4x2", title: "Plants", version: 3, refresh: 30 }

test("a layout made on one device is the layout of the next", async () => {
  anotherDevice()
  const h = host()
  setBoard(() => [tile])
  setCanvasOrder(() => ["p1/c2", "p1/c1"])
  setCardSmall("p1/c2", true)
  await syncThemeDocument(h.transport)
  assert.deepEqual(h.data().canvasBoard.value, [{ bot: "p1", id: "c1", size: "4x2" }], "no cache")
  anotherDevice()
  await syncThemeDocument(h.transport)
  assert.deepEqual(boardRecord.read(), [{ bot: "p1", id: "c1", size: "4x2" }])
  assert.deepEqual(orderRecord.read(), ["p1/c2", "p1/c1"])
  assert.deepEqual(smallCardsRecord.read(), ["p1/c2"])
})

test("refreshing a tile's cache moves no clock; resizing it does", async () => {
  anotherDevice()
  setBoard(() => [{ bot: "p1", id: "c1", size: "4x2" }])
  const at = boardRecord.entry().at
  const list = [
    {
      id: "c1",
      title: "Plants",
      archived: false,
      version: 4,
      widget: { sizes: ["2x2", "4x2"], refreshMinutes: 30 },
    },
  ]
  syncBoard("p1", list)
  assert.equal(boardRecord.read()[0].title, "Plants")
  assert.equal(boardRecord.entry().at, at, "a read is not the reader's change")
  setBoard((all) => all.map((t) => ({ ...t, size: "2x2" })))
  assert.ok(boardRecord.entry().at > at)
})

test("another device's newer board keeps what this one caches, and an older one changes nothing", async () => {
  anotherDevice()
  setBoard(() => [tile])
  const mine = boardRecord.entry().at
  boardRecord.adopt({ at: mine + 10, value: [{ bot: "p1", id: "c1", size: "2x2" }] })
  assert.deepEqual(boardRecord.read(), [{ ...tile, size: "2x2" }])
  boardRecord.adopt({ at: mine + 5, value: [] })
  assert.equal(boardRecord.read().length, 1, "older loses")
  orderRecord.adopt({ at: 1, value: "not a list" })
  assert.deepEqual(orderRecord.read(), [])
})

test("a layout kept before it had a clock is offered at the oldest clock", () => {
  anotherDevice()
  memory.set("gots-next:canvas-order", JSON.stringify(["p1/c1"]))
  assert.deepEqual(orderRecord.entry(), { at: 1, value: ["p1/c1"] })
  orderRecord.adopt({ at: 2, value: ["p1/c9"] })
  assert.deepEqual(orderRecord.read(), ["p1/c9"])
})
