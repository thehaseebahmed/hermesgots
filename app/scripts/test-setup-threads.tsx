/**
 * Setup's threads run behind its page. The component tier's canvas can't size or stroke, so here it
 * can: a stub that counts lines stands in, and what is asked is only that setup's own markup starts
 * the drawing, keeps it moving and passes on its steps.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"

import { SetupPreview } from "@/components/setup/setup-preview"
import { click, find, mount } from "./component-kit"

/** Gives every canvas a size and a context that counts strokes, until `run` ends. */
async function drawing(run: (drawn: { lines: number; inks: Set<string> }) => Promise<void>) {
  const drawn = { lines: 0, inks: new Set<string>() }
  const context = new Proxy({} as Record<string, unknown>, {
    get: (held, key: string) => {
      if (key in held) return held[key]
      if (key === "createRadialGradient") return () => ({ addColorStop() {} })
      if (key === "getImageData") return () => ({ data: [10, 20, 30, 255] })
      if (key === "stroke") return () => drawn.lines++
      return () => undefined
    },
    set: (held, key: string, value) => {
      if (key === "strokeStyle") drawn.inks.add(String(value))
      held[key] = value
      return true
    },
  })
  const proto = Object.getPrototypeOf(document.createElement("canvas")) as object
  const kept = ["getContext", "clientWidth", "clientHeight"].map(
    (key) => [key, Object.getOwnPropertyDescriptor(proto, key)] as const,
  )
  Object.defineProperty(proto, "getContext", { value: () => context, configurable: true })
  Object.defineProperty(proto, "clientWidth", { value: 390, configurable: true })
  Object.defineProperty(proto, "clientHeight", { value: 844, configurable: true })
  try {
    await run(drawn)
  } finally {
    for (const [key, own] of kept) {
      if (own) Object.defineProperty(proto, key, own)
      else delete (proto as unknown as Record<string, unknown>)[key]
    }
  }
}

const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })

test("the threads are drawn behind setup and keep moving", async () => {
  await drawing(async (drawn) => {
    await mount(<SetupPreview start="welcome" />, async () => {
      await wait(30)
      const early = drawn.lines
      assert.ok(early >= 52, `every line is drawn, ${early} so far`)
      await wait(60)
      assert.ok(drawn.lines > early, "and drawn again as they move")
    })
    const last = drawn.lines
    await wait(30)
    assert.equal(drawn.lines, last, "they stop when setup goes")
  })
})

test("the threads go on through every step", async () => {
  await drawing(async (drawn) => {
    await mount(<SetupPreview start="wrong" />, async () => {
      await wait(30)
      await click(find('button[aria-label="Back"]'))
      await wait(30)
      const before = drawn.lines
      await wait(60)
      assert.ok(drawn.lines > before, "the same canvas draws the next step")
      assert.equal(document.querySelectorAll("canvas").length, 1)
    })
  })
})
