/**
 * Every tap lights what it pressed: a touch that rests or lifts lights the control under it and keeps
 * it lit for the press's minimum, a scroll that starts on a control never leaves it lit, and fields,
 * disabled controls and opt-outs never light. A pressed control sinks the same few pixels whatever
 * its size.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  PRESS_DELAY_MS,
  PRESS_MIN_MS,
  PRESS_MIN_SCALE,
  PRESS_SINK_PX,
  pressTarget,
  scaleFactors,
  sinkScale,
  watchPresses,
} from "@/lib/press"

watchPresses()

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function pointer(el: Element, type: string, at: { x?: number; y?: number; kind?: string } = {}) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: at.x ?? 0,
    clientY: at.y ?? 0,
  })
  Object.defineProperty(event, "pointerType", { value: at.kind ?? "touch" })
  Object.defineProperty(event, "pointerId", { value: 1 })
  Object.defineProperty(event, "isPrimary", { value: true })
  el.dispatchEvent(event)
}

function mount(html: string) {
  document.body.innerHTML = html
  return document.body
}

test("a quick tap lights its control as it lifts and keeps it for the minimum", async (t) => {
  // The minimum runs from the moment the lift lights it, inside the dispatch, and a cold first style
  // read can spend most of it on a loaded runner. A clock held still makes the whole minimum start
  // once the dispatch returns, so the wait below always lands inside it.
  t.mock.method(performance, "now", () => 0)
  const root = mount(`<button id="b"><span id="in">Open</span></button>`)
  const button = root.querySelector("#b")!
  pointer(root.querySelector("#in")!, "pointerdown")
  assert.equal(button.hasAttribute("data-pressed"), false, "a touch waits before it lights")
  pointer(button, "pointerup")
  assert.equal(button.hasAttribute("data-pressed"), true, "the lift lights it before its click")
  await wait(PRESS_MIN_MS / 2)
  assert.equal(button.hasAttribute("data-pressed"), true, "still lit inside the minimum")
  await wait(PRESS_MIN_MS)
  assert.equal(button.hasAttribute("data-pressed"), false, "then it lets go")
})

test("a resting finger lights after the delay; a scroll from it does not stay lit", async () => {
  const root = mount(`<div role="option" id="row">Row</div>`)
  const row = root.querySelector("#row")!
  pointer(row, "pointerdown", { x: 10, y: 10 })
  await wait(PRESS_DELAY_MS + 30)
  assert.equal(row.hasAttribute("data-pressed"), true)
  pointer(row, "pointermove", { x: 10, y: 60 })
  pointer(row, "pointerup", { x: 10, y: 60 })
  await wait(PRESS_MIN_MS + 30)
  assert.equal(row.hasAttribute("data-pressed"), false)

  pointer(row, "pointerdown", { x: 10, y: 10 })
  pointer(row, "pointermove", { x: 10, y: 60 })
  await wait(PRESS_DELAY_MS + 30)
  assert.equal(row.hasAttribute("data-pressed"), false, "a scroll before the delay never lights")
  pointer(row, "pointerup", { x: 10, y: 60 })
  assert.equal(row.hasAttribute("data-pressed"), false)
})

test("a mouse lights at once", () => {
  const root = mount(`<a href="/x" id="a">Link</a>`)
  const link = root.querySelector("#a")!
  pointer(link, "pointerdown", { kind: "mouse" })
  assert.equal(link.hasAttribute("data-pressed"), true)
  pointer(link, "pointercancel", { kind: "mouse" })
})

test("fields, disabled controls, opt-outs and plain labels never light", () => {
  const root = mount(`
    <button disabled id="off">Off</button>
    <button aria-disabled="true" id="aria">Off</button>
    <div data-press="off"><button id="opt">Opt out</button></div>
    <input id="text" />
    <textarea id="area"></textarea>
    <label id="field" for="text">Name</label>
    <label id="check"><input type="checkbox" /> Mute</label>
    <label id="checkOff"><input type="checkbox" disabled /> Muted</label>
    <div id="plain">Text</div>
    <div data-press id="reveal">Reply</div>
  `)
  for (const id of ["off", "aria", "opt", "text", "area", "field", "plain", "checkOff"])
    assert.equal(pressTarget(root.querySelector(`#${id}`)), undefined, id)
  const check = root.querySelector("#check")
  assert.equal(pressTarget(check), check, "a label that flips a box lights")
  assert.equal(pressTarget(root.querySelector("#check input")), check, "and so does its box")
  assert.equal(pressTarget(root.querySelector("#reveal")), root.querySelector("#reveal"))
})

test("a keyboard click flashes its control", async () => {
  const root = mount(`<button id="b">Go</button>`)
  const button = root.querySelector("#b")!
  button.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }))
  assert.equal(button.hasAttribute("data-pressed"), true)
  await wait(PRESS_MIN_MS + 30)
  assert.equal(button.hasAttribute("data-pressed"), false)
})

test("a press sinks a control's longer sides the same few pixels, a small one no further than the floor", () => {
  for (const [width, height] of [
    [120, 48],
    [360, 56],
    [56, 360],
    [1200, 48],
  ]) {
    const scale = sinkScale(width, height)
    const longer = ((1 - scale) * Math.max(width, height)) / 2
    const shorter = ((1 - scale) * Math.min(width, height)) / 2
    assert.ok(Math.abs(longer - PRESS_SINK_PX) < 1e-9, `${width}x${height} longer`)
    assert.ok(shorter <= PRESS_SINK_PX, `${width}x${height} shorter`)
  }
  assert.equal(sinkScale(44, 44), PRESS_MIN_SCALE, "a 44px button stops at the floor")
  assert.equal(sinkScale(0, 0), 1, "a box with no size stays put")
})

test("a control with a scale of its own sinks from it and comes back to it", async () => {
  const root = mount(`<button id="b" style="scale: 1.05">Face</button>`)
  const button = root.querySelector<HTMLElement>("#b")!
  button.getBoundingClientRect = () => ({ width: 70, height: 70 }) as DOMRect
  const runs: Keyframe[][] = []
  button.animate = ((frames: Keyframe[]) => {
    runs.push(frames)
    return { finished: Promise.resolve(), cancel() {} } as unknown as Animation
  }) as HTMLElement["animate"]
  pointer(button, "pointerdown", { kind: "mouse" })
  pointer(button, "pointerup", { kind: "mouse" })
  await wait(PRESS_MIN_MS + 30)
  const depth = sinkScale(70, 70)
  const sunk = `${1.05 * depth} ${1.05 * depth}`
  assert.deepEqual(
    runs.filter((frames) => "scale" in frames[0]).map((frames) => frames.map((f) => f.scale)),
    [
      ["1.05 1.05", sunk],
      [sunk, "1.05 1.05"],
    ],
  )
})

test("a computed scale reads as its two factors", () => {
  assert.deepEqual(scaleFactors("none"), [1, 1])
  assert.deepEqual(scaleFactors("1.05"), [1.05, 1.05])
  assert.deepEqual(scaleFactors("105%"), [1.05, 1.05])
  assert.deepEqual(scaleFactors("1.02 0.98"), [1.02, 0.98])
})
