/**
 * The composer's local take panel: the Dune animation's transcript carries the streamed words, and
 * Cancel, Stop and Send keep the voice bar's 44 px controls and Escape rule while a local take runs.
 */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"
import { act, useState } from "react"

import { LocalVoiceBar } from "@/components/local-voice-bar"
import { click, find, mount, settle } from "./component-kit"

const realGetContext = window.HTMLCanvasElement.prototype.getContext
afterEach(() => {
  window.HTMLCanvasElement.prototype.getContext = realGetContext
})

/** No canvas in jsdom: the panel still draws its transcript and controls, which is what this pins. */
function withoutCanvas() {
  Object.defineProperty(window.HTMLCanvasElement.prototype, "getContext", {
    configurable: true,
    writable: true,
    value: () => null,
  })
}

function panel() {
  return find('[data-slot="local-dictation"]')
}

function control(label: string) {
  return panel()?.querySelector(`[aria-label="${label}"]`) ?? null
}

test("a local take's words stream into the Dune transcript with its controls", async () => {
  withoutCanvas()
  let add: (() => void) | undefined
  const calls: string[] = []
  function Harness() {
    const [words, setWords] = useState<string[]>(["Pack", "the"])
    add = () => setWords((one) => [...one, "tent"])
    return (
      <LocalVoiceBar
        state="listening"
        words={words}
        levels={[0.2, 0.4]}
        onCancel={() => calls.push("cancel")}
        onStop={() => calls.push("stop")}
        onSend={() => calls.push("send")}
      />
    )
  }
  await mount(<Harness />, async () => {
    const box = panel()
    assert.ok(box, "the local dictation panel stands in the composer")
    if (!box) return
    assert.equal(box.getAttribute("role"), "group")
    assert.equal(box.getAttribute("aria-label"), "Talking to the bot")
    assert.ok(
      panel()?.querySelector('[data-look="dots"]'),
      "the Dune mound uses the dots look, as Android's does",
    )
    assert.match(box.textContent ?? "", /Pack\s+the/, "the streamed words are in the transcript")
    assert.ok(control("Cancel") && control("Stop") && control("Send"), "the three controls draw")
    await act(async () => add?.())
    await settle()
    assert.match(panel()?.textContent ?? "", /Pack\s+the\s+tent/, "a new word joins the transcript")
    await click(control("Stop"))
    await click(control("Send"))
    await click(control("Cancel"))
    assert.deepEqual(calls, ["stop", "send", "cancel"])
  })
})

test("while the phone writes the words down the corner reads Writing and Stop and Send wait", async () => {
  withoutCanvas()
  let cancelled = 0
  await mount(
    <LocalVoiceBar
      state="hearing"
      words={["hello"]}
      onCancel={() => (cancelled += 1)}
      onStop={() => undefined}
      onSend={() => undefined}
    />,
    async () => {
      assert.equal(control("Stop")?.hasAttribute("disabled"), true)
      assert.equal(control("Send")?.hasAttribute("disabled"), true)
      assert.equal(control("Cancel")?.hasAttribute("disabled"), false)
      const timer = panel()?.querySelector('[data-status="timer"]')
      const stage = panel()?.querySelector('[data-status="stage"]')
      assert.equal(timer?.getAttribute("data-on"), "0", "the time hides once the status shows")
      assert.equal(stage?.getAttribute("data-on"), "1")
      assert.equal(stage?.textContent?.trim(), "Writing", "the stage is one small word")
      assert.equal(stage?.querySelector('[class*="-dot"]'), null, "the stage has no dot")
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
      })
      assert.equal(cancelled, 1, "Escape cancels the local take")
    },
  )
})

test("the timer shows in the corner while listening", async () => {
  withoutCanvas()
  await mount(
    <LocalVoiceBar
      state="listening"
      words={["hello"]}
      onCancel={() => undefined}
      onStop={() => undefined}
      onSend={() => undefined}
    />,
    async () => {
      const timer = panel()?.querySelector('[data-status="timer"]')
      const stage = panel()?.querySelector('[data-status="stage"]')
      assert.equal(timer?.getAttribute("data-on"), "1")
      assert.match(timer?.textContent ?? "", /\d+:\d{2}/)
      assert.equal(timer?.querySelector('[class*="-dot"]'), null, "the timer has no record dot")
      assert.equal(stage?.getAttribute("data-on"), "0", "no stage shows while listening")
    },
  )
})

test("cleanup with the Smart model reads Tidying and hides the time", async () => {
  withoutCanvas()
  await mount(
    <LocalVoiceBar
      state="hearing"
      cleaning
      words={["hello"]}
      onCancel={() => undefined}
      onStop={() => undefined}
      onSend={() => undefined}
    />,
    async () => {
      const timer = panel()?.querySelector('[data-status="timer"]')
      const stage = panel()?.querySelector('[data-status="stage"]')
      assert.equal(timer?.getAttribute("data-on"), "0", "the time hides once the status shows")
      assert.equal(stage?.getAttribute("data-on"), "1")
      assert.equal(stage?.textContent?.trim(), "Tidying", "one small word for Smart cleanup")
      assert.equal(stage?.querySelector('[class*="-dot"]'), null, "the stage has no dot")
    },
  )
})

test("a hosted live take reads Tidying while the host tidies and keeps its words", async () => {
  withoutCanvas()
  await mount(
    <LocalVoiceBar
      state="hearing"
      hosted
      words={["hello", "there"]}
      onCancel={() => undefined}
      onStop={() => undefined}
      onSend={() => undefined}
    />,
    async () => {
      const stage = panel()?.querySelector('[data-status="stage"]')
      assert.equal(stage?.getAttribute("data-on"), "1")
      assert.equal(stage?.textContent?.trim(), "Tidying", "the host cleanup names itself")
      assert.match(panel()?.textContent ?? "", /hello\s+there/, "the streamed words stay")
    },
  )
})

test("the transcript keeps four whole lines above the composer's controls", async () => {
  withoutCanvas()
  await mount(
    <LocalVoiceBar
      state="listening"
      words={["Pack", "the"]}
      onCancel={() => undefined}
      onStop={() => undefined}
      onSend={() => undefined}
    />,
    async () => {
      const root = panel()?.querySelector("[data-mode]") as HTMLElement | null
      const box = panel()?.querySelector('[data-dune="box"]') as HTMLElement | null
      const text = panel()?.querySelector('[role="log"]') as HTMLElement | null
      assert.ok(root && box && text, "the box and its transcript draw")
      if (!root || !box || !text) return
      const s = parseFloat(root.style.getPropertyValue("--s"))
      const height = parseFloat(text.style.height)
      const line = 20.5 * s
      assert.ok(
        Math.abs(height / line - 4) < 0.001,
        "the viewport is four whole lines, not a cut one",
      )
      assert.equal(text.style.bottom, "auto", "the viewport is sized by its lines, not stretched")
      const clearance = parseFloat(box.style.height) - 2 - parseFloat(text.style.top) - height
      assert.ok(
        clearance >= 8 + 44 + 6,
        `the transcript ends ${clearance.toFixed(1)} px above the box's inside bottom, under the 52 px controls`,
      )
    },
  )
})

test("the local dictation box fills the composer it sits in", async () => {
  withoutCanvas()
  await mount(
    <LocalVoiceBar
      state="listening"
      words={["hello"]}
      onCancel={() => undefined}
      onStop={() => undefined}
      onSend={() => undefined}
    />,
    async () => {
      const box = panel()?.querySelector('[data-dune="box"]') as HTMLElement | null
      assert.ok(box, "the Dune box draws inside the panel")
      assert.equal(box?.getAttribute("data-fill"), "1", "the box fills the composer's width")
    },
  )
})

test("the panel opens from the single-line height to the measured Dune box", async () => {
  withoutCanvas()
  const real = window.Element.prototype.getBoundingClientRect
  window.Element.prototype.getBoundingClientRect = function (this: Element) {
    if (this.getAttribute?.("data-dune") === "box") {
      return {
        width: 342,
        height: 132,
        top: 0,
        left: 0,
        right: 342,
        bottom: 132,
        x: 0,
        y: 0,
        toJSON() {},
      } as DOMRect
    }
    return real.call(this)
  }
  try {
    await mount(
      <LocalVoiceBar
        state="listening"
        words={[]}
        onCancel={() => undefined}
        onStop={() => undefined}
        onSend={() => undefined}
      />,
      async () => {
        const shell = panel()?.querySelector("[data-grown]") as HTMLElement | null
        assert.ok(shell, "the expanding shell draws")
        if (!shell) return
        await settle()
        assert.equal(shell.getAttribute("data-grown"), "1", "the panel opens after the first frame")
        assert.equal(shell.style.height, "132px", "it grows to the Dune box's double-line height")
        assert.match(shell.className, /transition-\[height\]/, "and the height change is animated")
      },
    )
  } finally {
    window.Element.prototype.getBoundingClientRect = real
  }
})
