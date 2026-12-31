import { useEffect, useLayoutEffect, useRef } from "react"

import { mountThreads, type Threads, type ThreadsState } from "@/lib/setup-threads"

/** How far a coin's eyes move towards the pointer, in the coin's own 48 units. */
const GAZE = 2.2

/**
 * First run's threads, drawn behind everything in the element that holds it. The elements the lines run to say so
 * themselves: `data-threads="card"` is what the cable plugs into, `"coin"` the mark or the large
 * coin, and `"beside"` each other bot's coin, in their order.
 */
export function ThreadsCanvas({
  state,
  pulse,
}: {
  state: ThreadsState
  /** Counts up each time light should run down the cable, as when the command is copied. */
  pulse: number
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const threads = useRef<Threads>(null)

  useLayoutEffect(() => {
    const el = canvas.current
    // The page around it, by the DOM: a parent's own ref isn't set yet when a child's effect runs.
    const root = el?.parentElement
    if (!el || !root) return
    const made = mountThreads(el, () => {
      const origin = el.getBoundingClientRect()
      const box = (one: Element) => {
        const { left, top, width, height } = one.getBoundingClientRect()
        return { x: left - origin.left, y: top - origin.top, w: width, h: height }
      }
      const card = root.querySelector('[data-threads="card"]')
      const coins = [
        ...root.querySelectorAll('[data-threads="coin"]'),
        ...root.querySelectorAll('[data-threads="beside"]'),
      ].map((one) => {
        const { x, y, w, h } = box(one)
        // A coin fills 17 of the 24 units from its middle to its box's edge (`bot-coin.tsx`).
        return { x: x + w / 2, y: y + h / 2, r: (w / 2) * (17 / 24) }
      })
      return { card: card ? box(card) : undefined, coins }
    })
    threads.current = made
    // A press on the page itself, not on what stands over it, sends a ring out through the lines.
    const pressed = (event: PointerEvent) => {
      if ((event.target as Element).closest("[data-threads='card'], button, input, label")) return
      const origin = el.getBoundingClientRect()
      made.tap(event.clientX - origin.left, event.clientY - origin.top)
    }
    // The eyes follow a mouse. A finger leaves nothing to look at, so there they look ahead.
    const watched = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return
      for (const coin of root.querySelectorAll<HTMLElement>("span[data-threads]")) {
        const { left, top, width, height } = coin.getBoundingClientRect()
        const x = event.clientX - left - width / 2
        const y = event.clientY - top - height / 2
        const far = Math.max(1, Math.hypot(x, y) / GAZE)
        coin.style.setProperty("--look-x", `${(x / far).toFixed(2)}px`)
        coin.style.setProperty("--look-y", `${(y / far).toFixed(2)}px`)
      }
    }
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches
    root.addEventListener("pointerdown", pressed)
    if (!still) root.addEventListener("pointermove", watched, { passive: true })
    return () => {
      root.removeEventListener("pointermove", watched)
      root.removeEventListener("pointerdown", pressed)
      made.destroy()
      threads.current = null
    }
  }, [])

  const key = JSON.stringify(state)
  useLayoutEffect(() => threads.current?.set(JSON.parse(key) as ThreadsState), [key])
  useEffect(() => {
    if (pulse) threads.current?.pulse()
  }, [pulse])

  return <canvas ref={canvas} aria-hidden="true" className="absolute inset-0 -z-10 size-full" />
}
