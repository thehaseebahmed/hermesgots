import assert from "node:assert/strict"
import test from "node:test"
import { WIDGET_SIZES, WIDGET_SPAN, nearestWidgetSize } from "../src/lib/widget-sizes.ts"

test("a drag onto a size's own span lands on that size", () => {
  for (const size of WIDGET_SIZES) assert.equal(nearestWidgetSize(...WIDGET_SPAN[size]), size)
})

test("a drag lands on the nearest size the grid can show", () => {
  assert.equal(nearestWidgetSize(1, 1), "2x2")
  assert.equal(nearestWidgetSize(3.4, 2.2), "4x2")
  assert.equal(nearestWidgetSize(4, 3.6), "4x4")
  // No tall size: a narrow drag downward stays 2×2 rather than jumping to 4×4.
  assert.equal(nearestWidgetSize(2, 4), "2x2")
})

test("a tie lands on the smaller size", () => {
  assert.equal(nearestWidgetSize(3, 2), "2x2")
})
