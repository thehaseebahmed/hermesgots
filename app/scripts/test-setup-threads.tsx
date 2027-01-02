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
async function drawing(
  run: (drawn: {
    lines: number
    inks: Set<string>
    ends: { x: number; y: number }[]
  }) => Promise<void>,
) {
  const drawn = { lines: 0, inks: new Set<string>(), ends: [] as { x: number; y: number }[] }
  const context = new Proxy({} as Record<string, unknown>, {
    get: (held, key: string) => {
      if (key in held) return held[key]
      if (key === "createRadialGradient") return () => ({ addColorStop() {} })
      if (key === "getImageData") return () => ({ data: [10, 20, 30, 255] })
      if (key === "lineTo") return (x: number, y: number) => void drawn.ends.push({ x, y })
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

test("the cable follows the link card when it changes height", async () => {
  const motion = globalThis as unknown as { __reducedMotion?: boolean }
  const wasReduced = motion.__reducedMotion
  motion.__reducedMotion = true
  try {
    await drawing(async (drawn) => {
      await mount(<SetupPreview start="link" />, async () => {
        const card = find('[data-threads="card"]')
        assert.ok(card, "the link card is on screen")
        const own = Object.getOwnPropertyDescriptor(card, "getBoundingClientRect")
        let top = 596
        Object.defineProperty(card, "getBoundingClientRect", {
          configurable: true,
          value: () =>
            ({
              x: 0,
              y: top,
              left: 0,
              top,
              width: 390,
              height: 260,
              right: 390,
              bottom: top + 260,
            }) as DOMRect,
        })
        try {
          const watcher = (
            globalThis as unknown as {
              __resizeObservers: { watching: Element[]; report: () => void }[]
            }
          ).__resizeObservers.find((one) => one.watching.includes(card))
          assert.ok(watcher, "a ResizeObserver watches the link card")
          drawn.ends.length = 0
          top = 429
          await act(async () => watcher!.report())
          await wait(0)
          assert.ok(drawn.ends.length >= 52, `the cable is drawn again, ${drawn.ends.length} ends`)
          const off = drawn.ends.filter((end) => Math.abs(end.y - (top - 30)) > 0.5)
          assert.equal(
            off.length,
            0,
            `every line ends 30 px above the card, not ${JSON.stringify(off.slice(0, 3))}`,
          )
        } finally {
          if (own) Object.defineProperty(card, "getBoundingClientRect", own)
          else delete (card as unknown as Record<string, unknown>).getBoundingClientRect
        }
      })
    })
  } finally {
    motion.__reducedMotion = wasReduced
  }
})
