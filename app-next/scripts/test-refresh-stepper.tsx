/**
 * The widget's Refresh stepper: one end is every 15 minutes, the other by hand, the arrow keys
 * step between them and save each step, and a pace the host set off the steps sits on the nearest.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act, useState } from "react"

import { RefreshStepper } from "@/components/refresh-stepper"
import { find, mount, settle } from "./component-kit"

function Harness({ start, saved }: { start: number; saved: number[] }) {
  const [minutes, setMinutes] = useState(start)
  return (
    <RefreshStepper
      minutes={minutes}
      onChange={(m) => {
        saved.push(m)
        setMinutes(m)
      }}
    />
  )
}

const slider = () => find('[role="slider"]') as HTMLElement
const press = async (key: string) => {
  await act(async () => {
    slider().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }))
  })
  await settle()
}

test("the ends are 15 minutes and by hand, and each key step is saved", async () => {
  const saved: number[] = []
  await mount(<Harness start={30} saved={saved} />, async () => {
    assert.equal(slider().getAttribute("aria-valuetext"), "Every 30 minutes")
    await press("Home")
    assert.equal(slider().getAttribute("aria-valuetext"), "Every 15 minutes")
    await press("End")
    assert.equal(slider().getAttribute("aria-valuetext"), "By hand")
    await press("ArrowRight")
    await press("ArrowLeft")
    assert.deepEqual(saved, [15, 0, 1440])
  })
})

test("a pace off the steps shows its own words on the nearest step", async () => {
  await mount(<Harness start={120} saved={[]} />, async () => {
    assert.equal(slider().getAttribute("aria-valuetext"), "Every 2 hours")
    assert.equal(slider().getAttribute("aria-valuenow"), "2")
  })
})
