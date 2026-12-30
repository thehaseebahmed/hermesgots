import test from "node:test"
import assert from "node:assert/strict"
import {
  splitPlaces,
  moveNavigationPlace,
  pinNavigationPlace,
  unpinNavigationPlace,
  normalizePinCount,
  sortByAttention,
  orderAfterPlaceEdit,
} from "../src/lib/places-navigation.ts"
import { DEFAULT_PLACE_ORDER } from "../src/lib/place-order.ts"

test("quick places preserve the full order, with no overflow control for five or fewer", () => {
  const { quick, more } = splitPlaces(DEFAULT_PLACE_ORDER)
  assert.deepEqual(quick, ["chat", "canvas", "research", "meetings"])
  assert.deepEqual(more, ["shelf", "threads", "projects", "code", "routines", "rooms", "market"])
  assert.deepEqual([...quick, ...more], DEFAULT_PLACE_ORDER)
  assert.deepEqual(splitPlaces(["chat", "research", "code", "meetings", "threads"]), {
    quick: ["chat", "research", "code", "meetings", "threads"],
    more: [],
  })
  const future = [...DEFAULT_PLACE_ORDER, "calendar", "files", "tasks"]
  assert.deepEqual([...splitPlaces(future).quick, ...splitPlaces(future).more], future)
})
test("pinning or reordering moves a place once without deleting another or mutating saved order", () => {
  const reordered = moveNavigationPlace(DEFAULT_PLACE_ORDER, "code", 3)
  assert.deepEqual(reordered.slice(0, 4), ["chat", "canvas", "research", "code"])
  assert.equal(reordered[4], "meetings")
  assert.equal(new Set(reordered).size, DEFAULT_PLACE_ORDER.length)
  assert.equal(DEFAULT_PLACE_ORDER[3], "meetings")
  assert.deepEqual(moveNavigationPlace(reordered, "code", 0).slice(0, 4), [
    "code",
    "chat",
    "canvas",
    "research",
  ])
  const pinned = pinNavigationPlace(DEFAULT_PLACE_ORDER, "code")
  assert.deepEqual(pinned.order.slice(0, 4), ["chat", "canvas", "research", "code"])
  assert.equal(pinned.order[4], "meetings")
  assert.equal(pinned.pinCount, 4)
  const unpinned = unpinNavigationPlace(pinned.order, "canvas", pinned.pinCount)
  assert.deepEqual(splitPlaces(unpinned.order, unpinned.pinCount).quick, [
    "chat",
    "research",
    "code",
  ])
  assert.equal(unpinned.order[3], "canvas")
  assert.equal(unpinned.pinCount, 3)
})

test("pin count can shrink to two, grow to four and never loses a place", () => {
  const three = unpinNavigationPlace(DEFAULT_PLACE_ORDER, "canvas", 4)
  const two = unpinNavigationPlace(three.order, "research", three.pinCount)
  assert.equal(two.pinCount, 2)
  assert.deepEqual(splitPlaces(two.order, two.pinCount).quick, ["chat", "meetings"])
  assert.deepEqual(unpinNavigationPlace(two.order, "chat", 2), two)
  const pinned = pinNavigationPlace(two.order, "code", 2)
  assert.equal(pinned.pinCount, 3)
  assert.deepEqual(splitPlaces(pinned.order, 3).quick, ["chat", "meetings", "code"])
  assert.deepEqual(new Set(pinned.order), new Set(DEFAULT_PLACE_ORDER))
  assert.equal(normalizePinCount(undefined), 4)
  assert.equal(normalizePinCount(0), 2)
  assert.equal(normalizePinCount(99), 4)
})

test("reordering pins does not turn a temporary unread promotion into a saved preference", () => {
  const { quick, more } = splitPlaces(DEFAULT_PLACE_ORDER)
  const visible = [...quick, ...sortByAttention(more, { code: { dot: true } })]
  assert.equal(visible[4], "code")
  const dragged = moveNavigationPlace(visible, "canvas", 0)
  assert.deepEqual(orderAfterPlaceEdit(DEFAULT_PLACE_ORDER, visible, dragged, 4, 4), [
    "canvas",
    "chat",
    "research",
    "meetings",
    "shelf",
    "threads",
    "projects",
    "code",
    "routines",
    "rooms",
    "market",
  ])
  const changedOverflow = moveNavigationPlace(visible, "projects", 4)
  assert.deepEqual(
    orderAfterPlaceEdit(DEFAULT_PLACE_ORDER, visible, changedOverflow, 4, 4),
    changedOverflow,
  )
  const unpinned = unpinNavigationPlace(visible, "chat", 4)
  assert.deepEqual(orderAfterPlaceEdit(DEFAULT_PLACE_ORDER, visible, unpinned.order, 4, 3), [
    "canvas",
    "research",
    "meetings",
    "chat",
    ...more,
  ])
  const pinned = pinNavigationPlace(visible, "shelf", 4)
  assert.deepEqual(orderAfterPlaceEdit(DEFAULT_PLACE_ORDER, visible, pinned.order, 4, 4), [
    "chat",
    "canvas",
    "research",
    "shelf",
    "meetings",
    "threads",
    "projects",
    "code",
    "routines",
    "rooms",
    "market",
  ])
  const unpinCanvas = unpinNavigationPlace(visible, "canvas", 4)
  assert.deepEqual(orderAfterPlaceEdit(DEFAULT_PLACE_ORDER, visible, unpinCanvas.order, 4, 3), [
    "chat",
    "research",
    "meetings",
    "canvas",
    ...more,
  ])
  const repinCode = pinNavigationPlace(unpinCanvas.order, "code", 3)
  assert.deepEqual(
    orderAfterPlaceEdit(
      ["chat", "research", "meetings", "canvas", ...more],
      unpinCanvas.order,
      repinCode.order,
      3,
      4,
    ),
    [
      "chat",
      "research",
      "meetings",
      "code",
      "canvas",
      "shelf",
      "threads",
      "projects",
      "routines",
      "rooms",
      "market",
    ],
  )
  const swapped = moveNavigationPlace(visible, "meetings", 4)
  assert.deepEqual(orderAfterPlaceEdit(DEFAULT_PLACE_ORDER, visible, swapped, 4, 4), [
    "chat",
    "canvas",
    "research",
    "code",
    "meetings",
    "shelf",
    "threads",
    "projects",
    "routines",
    "rooms",
    "market",
  ])
})
