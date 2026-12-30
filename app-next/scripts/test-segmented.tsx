/** The shared switch both the sidebar and the + menu draw: it picks, disables while saving and moves by arrow key. */
import assert from "node:assert/strict"
import test from "node:test"
import { act, useState } from "react"

import { DeviceProvider } from "@/components/responsive"
import { Segmented } from "@/components/segmented"
import { click, find, mount, settle } from "./component-kit"

type Mode = "plan" | "accept_edits" | "auto"
const OPTIONS: { value: Mode; label: string }[] = [
  { value: "plan", label: "Plan" },
  { value: "accept_edits", label: "Accept edits" },
  { value: "auto", label: "Auto" },
]

const tabs = () =>
  [...document.querySelectorAll('[role="tablist"][aria-label="Mode"] [role="tab"]')] as HTMLElement[]

function Picker({ onPick }: { onPick?: (value: Mode) => void }) {
  const [value, setValue] = useState<Mode>("auto")
  return (
    <DeviceProvider device="phone">
      <Segmented
        label="Mode"
        options={OPTIONS}
        value={value}
        onChange={(next) => {
          setValue(next)
          onPick?.(next)
        }}
      />
    </DeviceProvider>
  )
}

test("Segmented picks a part, marks it selected and slides the pill onto it", async () => {
  const picked: Mode[] = []
  await mount(<Picker onPick={(value) => picked.push(value)} />, async () => {
    assert.deepEqual(
      tabs().map((tab) => tab.textContent),
      ["Plan", "Accept edits", "Auto"],
    )
    assert.equal(tabs()[2].getAttribute("aria-selected"), "true", "Auto starts selected")
    await click(tabs()[1])
    assert.deepEqual(picked, ["accept_edits"])
    assert.equal(tabs()[1].getAttribute("aria-selected"), "true")
    const pill = find('[role="tablist"][aria-label="Mode"] > [aria-hidden="true"]')
    assert.ok(pill?.getAttribute("style")?.includes("translateX(100%)"), "the pill slides one step")
    assert.ok(tabs()[1].classList.contains("whitespace-nowrap"), "labels never wrap")
  })
})

test("Segmented disables the other parts at 50% and spins the picked one while saving", async () => {
  const picked: Mode[] = []
  function Saving() {
    const [value, setValue] = useState<Mode>("plan")
    return (
      <DeviceProvider device="phone">
        <Segmented
          label="Mode"
          options={OPTIONS}
          value={value}
          onChange={(next) => {
            picked.push(next)
            setValue(next)
          }}
          saving
        />
      </DeviceProvider>
    )
  }
  await mount(<Saving />, async () => {
    const [plan, edits, auto] = tabs()
    assert.ok(plan.querySelector('[data-slot="spinner"]'), "the picked part spins before its word")
    assert.ok(edits.hasAttribute("disabled") && auto.hasAttribute("disabled"), "the others disable")
    assert.ok(edits.classList.contains("opacity-50") && auto.classList.contains("opacity-50"))
    assert.ok(!plan.classList.contains("opacity-50"), "the picked part stays at full strength")
    await click(auto)
    assert.deepEqual(picked, [], "a tap while saving is ignored")
    await act(async () => {
      plan.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
    })
    await settle()
    assert.deepEqual(picked, [], "arrow keys change nothing while saving")
  })
})

test("Segmented moves between parts with the arrow keys, wrapping at the ends", async () => {
  const picked: Mode[] = []
  await mount(<Picker onPick={(value) => picked.push(value)} />, async () => {
    tabs()[2].focus()
    assert.equal(document.activeElement, tabs()[2])
    await act(async () => {
      tabs()[2].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
    })
    await settle()
    assert.deepEqual(picked, ["plan"], "Right wraps from Auto to Plan")
    assert.equal(tabs()[0].getAttribute("aria-selected"), "true")
    assert.equal(document.activeElement, tabs()[0], "and focus follows the selected part")
    await act(async () => {
      tabs()[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }))
    })
    await settle()
    assert.deepEqual(picked, ["plan", "auto"], "Left wraps back to Auto")
    assert.equal(tabs()[2].getAttribute("aria-selected"), "true")
  })
})
