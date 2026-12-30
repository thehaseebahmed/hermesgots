/**
 * A list's box goes on a scroll down and comes back on a smaller scroll up, at the top and at the
 * list's end.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { FOOT_SHOWN, HIDE_AFTER_PX, SHOW_AFTER_PX, footOnScroll } from "../src/lib/foot-scroll.ts"

const END = 2000
const run = (tops, from = FOOT_SHOWN) =>
  tops.reduce((was, top) => footOnScroll(was, top, END), from)

test("a scroll down past the threshold hides the box, a shorter one does not", () => {
  assert.equal(run([10, 20]).hidden, false)
  assert.equal(run([10, HIDE_AFTER_PX + 1]).hidden, true)
})

test("a small scroll up brings it back, measured from where the reader turned", () => {
  const down = run([100, 300, 600])
  assert.equal(down.hidden, true)
  assert.equal(run([600 - SHOW_AFTER_PX + 1], down).hidden, true, "less than the threshold")
  assert.equal(run([590, 600 - SHOW_AFTER_PX], down).hidden, false)
})

test("a scroll up after it came back, then down again, hides it again", () => {
  const back = run([100, 300, 600, 500])
  assert.equal(back.hidden, false)
  assert.equal(run([510], back).hidden, false)
  assert.equal(run([510, 500 + HIDE_AFTER_PX], back).hidden, true)
})

test("it stands at the top and at the end, bounces included", () => {
  const down = run([100, 300])
  assert.equal(run([-20], down).hidden, false)
  assert.equal(run([END], down).hidden, false)
  assert.equal(run([END + 30], down).hidden, false)
})

test("a list too short to scroll keeps it", () => {
  assert.equal(footOnScroll(FOOT_SHOWN, 0, 0).hidden, false)
})
