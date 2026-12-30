/**
 * The held finger behind the rail's peek (`lib/press-hold.ts`): a touch press that rests is a hold,
 * one that drifts or lifts early is not, the press a hold ends in is swallowed, and a mouse press is
 * never a hold. Pure, so the unit tier runs it as a rule.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { HOLD_SLOP_PX, IDLE, holdsMenu, stepHold } from "../src/lib/press-hold.ts"

/** The steps of a run of events from rest, and the hold they leave. */
function run(events) {
  let hold = IDLE
  const steps = events.map((event) => {
    const step = stepHold(hold, event)
    hold = step.hold
    return step
  })
  return { hold, steps }
}

const down = (x = 0, y = 0, touch = true) => ({ type: "down", touch, x, y })

test("a touch press arms the timer, and its running out fires the hold", () => {
  const { hold, steps } = run([down(), { type: "elapsed" }])
  assert.equal(steps[0].arm, true)
  assert.equal(steps[1].fire, true)
  assert.equal(hold.phase, "held")
})

test("the click a hold ends in is swallowed, once", () => {
  const { hold, steps } = run([down(), { type: "elapsed" }, { type: "up" }, { type: "click" }])
  assert.equal(steps[3].swallow, true)
  assert.deepEqual(hold, IDLE)
  assert.equal(stepHold(hold, { type: "click" }).swallow, undefined, "the next click is a click")
})

test("a lift before the timer is a tap: disarmed, and its click goes through", () => {
  const { hold, steps } = run([down(), { type: "up" }, { type: "click" }])
  assert.equal(steps[1].disarm, true)
  assert.equal(steps[2].swallow, undefined)
  assert.deepEqual(hold, IDLE)
  assert.equal(stepHold(hold, { type: "elapsed" }).fire, undefined, "a late timer fires nothing")
})

test("a finger that drifts past the slop is a scroll, never a hold", () => {
  const near = run([down(10, 10), { type: "move", x: 10 + HOLD_SLOP_PX, y: 10 }])
  assert.equal(near.hold.phase, "pressing", "drift within the slop keeps the press")
  const far = run([
    down(10, 10),
    { type: "move", x: 10, y: 11 + HOLD_SLOP_PX },
    { type: "elapsed" },
  ])
  assert.equal(far.steps[1].disarm, true)
  assert.equal(far.steps[2].fire, undefined)
})

test("a mouse press is never a hold, and puts any hold away", () => {
  const { hold, steps } = run([down(0, 0, true), { type: "elapsed" }, down(0, 0, false)])
  assert.equal(steps[2].disarm, true)
  assert.deepEqual(hold, IDLE)
})

test("a hold that sent no click is forgotten by the next press", () => {
  // iOS lifts a long press without a click: the next tap is a tap, not the hold's swallowed click.
  const { steps } = run([
    down(),
    { type: "elapsed" },
    { type: "up" },
    down(),
    { type: "up" },
    { type: "click" },
  ])
  assert.equal(steps[5].swallow, undefined)
})

test("the phone's own menu is held back while a press is under way or has fired", () => {
  assert.equal(holdsMenu(IDLE), false)
  assert.equal(holdsMenu(run([down()]).hold), true)
  assert.equal(holdsMenu(run([down(), { type: "elapsed" }]).hold), true)
})
