/** Saved destination orders retain every known place. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  DEFAULT_PLACE_ORDER,
  isDefaultPlaceOrder,
  MAX_PLACE_CANVASES,
  canvasOfPlace,
  canvasPlaceId,
  isCanvasPlace,
  isHubPlace,
  normalizePlaceOrder,
  withCanvasPlace,
} from "../src/lib/place-order.ts"
import { moveNavigationPlace } from "../src/lib/places-navigation.ts"

test("a missing, bad or partial record reads as every place, with its own order first", () => {
  assert.deepEqual(normalizePlaceOrder(undefined), [...DEFAULT_PLACE_ORDER])
  assert.deepEqual(normalizePlaceOrder("shelf"), [...DEFAULT_PLACE_ORDER])
  assert.deepEqual(normalizePlaceOrder([null, 3, "unknown"]), [...DEFAULT_PLACE_ORDER])
  assert.deepEqual(normalizePlaceOrder(["rooms", "rooms", "chat"]), [
    "rooms",
    "chat",
    "canvas",
    "research",
    "meetings",
    "shelf",
    "threads",
    "projects",
    "code",
    "routines",
    "market",
  ])
})

test("a record is default only when it is the table's order with nothing missing", () => {
  assert.equal(isDefaultPlaceOrder([...DEFAULT_PLACE_ORDER]), true)
  assert.equal(isDefaultPlaceOrder([]), true, "an empty record is the default table")
  assert.equal(isDefaultPlaceOrder(moveNavigationPlace(DEFAULT_PLACE_ORDER, "canvas", 4)), false)
  assert.equal(isHubPlace("canvas"), true)
  assert.equal(isHubPlace("settings"), false)
})

test("a canvas place names its bot and canvas, whatever either id holds", () => {
  const id = canvasPlaceId("bot/one", "c 1")
  assert.equal(isCanvasPlace(id), true)
  assert.deepEqual(canvasOfPlace(id), { bot: "bot/one", id: "c 1" })
  for (const bad of [
    "canvas",
    "canvas:",
    "canvas:bot",
    "canvas:/c",
    "canvas:a/b/c",
    "canvas:%E0/c",
  ])
    assert.equal(isCanvasPlace(bad), false, bad)
})

test("a record keeps its canvases where they stand, once each, up to the most it holds", () => {
  const a = canvasPlaceId("hermes", "a")
  const many = Array.from({ length: MAX_PLACE_CANVASES + 2 }, (_, i) =>
    canvasPlaceId("hermes", `c${i}`),
  )
  const order = normalizePlaceOrder(["chat", a, "canvas:bad", a, ...many])
  assert.deepEqual(order.slice(0, 2), ["chat", a])
  assert.equal(order.filter(isCanvasPlace).length, MAX_PLACE_CANVASES)
  assert.equal(order.filter((id) => isHubPlace(id)).length, DEFAULT_PLACE_ORDER.length)
  assert.equal(isDefaultPlaceOrder([...DEFAULT_PLACE_ORDER, a]), false)
})

test("a canvas added to Places goes to the foot of the order, and the pins stay as they were", () => {
  const a = canvasPlaceId("hermes", "a")
  const base = [...DEFAULT_PLACE_ORDER]
  const added = withCanvasPlace(base, 4, a, true)
  assert.deepEqual(added, { order: [...base, a], pinCount: 4 })
  assert.deepEqual(withCanvasPlace(base, 3, a, true), { order: [...base, a], pinCount: 3 })
  // Added twice is added once.
  assert.deepEqual(withCanvasPlace(added.order, 4, a, true), added)
  // Moved into the shortcuts and taken out: gone, and the pins are left as they were.
  const moved = ["chat", a, ...base.slice(1)]
  assert.deepEqual(withCanvasPlace(moved, 4, a, false), { order: base, pinCount: 4 })
  assert.deepEqual(withCanvasPlace(added.order, 4, a, false), { order: base, pinCount: 4 })
})

test("a canvas past the most a Places arrangement keeps is refused, not swapped for another", () => {
  const kept = Array.from({ length: MAX_PLACE_CANVASES }, (_, i) =>
    canvasPlaceId("hermes", `c${i}`),
  )
  const order = [...DEFAULT_PLACE_ORDER, ...kept]
  const next = withCanvasPlace(order, 4, canvasPlaceId("hermes", "one more"), true)
  assert.equal(next.full, true)
  assert.deepEqual(next.order, order, "every canvas already in stays")
  assert.equal(withCanvasPlace(order, 4, kept[0], true).full, undefined, "one already in is no add")
})
