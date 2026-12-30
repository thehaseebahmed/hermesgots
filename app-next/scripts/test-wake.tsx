import assert from "node:assert/strict"
import test from "node:test"

import { onWake } from "@/lib/wake"

test("the app wakes only after five seconds away, once per return", () => {
  const realNow = Date.now
  const previous = Object.getOwnPropertyDescriptor(document, "visibilityState")
  let clock = realNow()
  Date.now = () => clock
  let state: "visible" | "hidden" = "visible"
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state })
  const visibility = (next: "visible" | "hidden") => {
    state = next
    document.dispatchEvent(new Event("visibilitychange"))
  }
  let wakes = 0
  const stop = onWake(() => {
    wakes += 1
  })
  try {
    visibility("hidden")
    clock += 4000
    visibility("visible")
    assert.equal(wakes, 0, "a short absence keeps the stream")
    visibility("hidden")
    clock += 6000
    visibility("visible")
    assert.equal(wakes, 1, "coming back after five seconds wakes it")
    clock += 2000
    window.dispatchEvent(new Event("online"))
    assert.equal(wakes, 2, "coming back online wakes it")
    clock += 500
    window.dispatchEvent(new Event("online"))
    assert.equal(wakes, 2, "one return inside the debounce is the same wake")
  } finally {
    stop()
    Date.now = realNow
    if (previous) Object.defineProperty(document, "visibilityState", previous)
    else delete (document as { visibilityState?: string }).visibilityState
  }
})
