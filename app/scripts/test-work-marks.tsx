/**
 * The step ring's count sits inside its hole at every size, upright while the arc turns, and
 * shrinks when a count is wider than two digits a side.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { StepRing } from "@/components/work-marks"
import { mount } from "./component-kit"

// Measured in Figtree semibold tabular-nums at 13px: "99/99" spans 38.11px, "100/100" 54.47px.
const EM = { "99/99": 38.11 / 13, "100/100": 54.47 / 13 }
// The ring draws a 40-unit hole inside its 52-unit viewBox (r 22, stroke 4). Keep 2 units clear of
// the stroke on each side.
const FIT = 40 - 4

test("StepRing draws 99/99 inside its hole, upright, at 52 and 44", async () => {
  for (const size of [52, 44]) {
    await mount(<StepRing done={99} total={99} size={size} />, async () => {
      const ring = document.querySelector('[role="img"][aria-label="99 of 99 steps done"]')!
      const text = ring.querySelector("svg text")!
      assert.equal(text.textContent, "99/99")
      const units = Number(text.getAttribute("font-size"))
      assert.ok(
        units * EM["99/99"] < FIT,
        `${units} units of 99/99 (${(units * EM["99/99"]).toFixed(2)}) stays inside the hole`,
      )
      assert.equal(text.closest("g"), null, "the count is not turned with the arc")
      assert.equal(
        ring.querySelector("[data-step-arc]")?.closest("g")?.getAttribute("transform"),
        "rotate(-90 26 26)",
        "the arc turns from the top, not the count",
      )
    })
  }
})

test("StepRing shrinks a count wider than 99/99 to stay inside the hole", async () => {
  await mount(<StepRing done={100} total={100} />, async () => {
    const text = document.querySelector('[aria-label="100 of 100 steps done"] svg text')!
    const units = Number(text.getAttribute("font-size"))
    assert.ok(units < 11, "the longer count is drawn smaller than 99/99")
    assert.ok(units * EM["100/100"] < FIT, "100/100 stays inside the hole")
  })
})
