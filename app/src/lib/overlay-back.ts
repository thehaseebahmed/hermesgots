/**
 * The stack of open overlays and the history entry each one takes.
 *
 * Every overlay that opens through `useOverlayOpen` registers here while it is open. The stack
 * lets one rule close the frontmost layer: the browser's back (the entry makes back close the
 * sheet instead of leaving its page), Android's back button, and the web's Escape path all end
 * in the same dismissal. A layer leaves the stack when its own effect cleans up; the history
 * entry it pushed is stepped off once, unless the browser's pop already took it.
 *
 * Two layers can leave in one commit — a selection and the question asked over it — and the lower
 * one's entry is then not the current one. It is left as spent, and the step off the layer above it
 * takes it too: left behind, it was an entry no layer answers, and the hub's next move back landed
 * on it and stayed on the same page.
 */

const ENTRY = "gotsOverlay"

interface Layer {
  token: string
  close: () => void
  popped: boolean
  /** The overlay entry this one was pushed over, if it stood on one. */
  below: string | undefined
}

/** A detached layer's entry, waiting one task to see whether the overlay replacing it takes it. */
interface Released {
  token: string
  below: string | undefined
}

const layers: Layer[] = []
let next = 0
let listening = false
let released: Released | null = null
/** Entries whose layer left while a layer above it held the current entry, and what each stood on. */
const spent = new Map<string, string | undefined>()

/** How many entries one step off `below` has to take with it: the spent run directly under it. */
function spentUnder(below: string | undefined): number {
  let count = 0
  while (below !== undefined && spent.has(below)) {
    const next = spent.get(below)
    spent.delete(below)
    below = next
    count++
  }
  return count
}

function tokenNow(): string | undefined {
  if (typeof window === "undefined") return undefined
  const state = window.history.state as Record<string, unknown> | null
  const token = state?.[ENTRY]
  return typeof token === "string" ? token : undefined
}

function stepOff(one: Released) {
  if (released !== one) return
  released = null
  if (tokenNow() === one.token) window.history.go(-1 - spentUnder(one.below))
}

function onPop() {
  const top = layers[layers.length - 1]
  if (top && tokenNow() !== top.token) {
    top.popped = true
    layers.pop()
    top.close()
  }
  // Back landed on a spent entry: step past it too.
  const now = tokenNow()
  if (now !== undefined && spent.has(now)) {
    const below = spent.get(now)
    spent.delete(now)
    window.history.go(-1 - spentUnder(below))
  }
}

function listen() {
  if (listening || typeof window === "undefined" || typeof window.addEventListener !== "function")
    return
  listening = true
  window.addEventListener("popstate", onPop)
}

export interface OverlayLayer {
  /** Removes this layer when its component leaves and steps off the history entry it took. */
  detach: () => void
}

/** Registers an open overlay and gives it a history entry; `close` is called when back pops it. */
export function registerOverlay(close: () => void): OverlayLayer {
  const token = String(++next)
  const layer: Layer = { token, close, popped: false, below: tokenNow() }
  layers.push(layer)
  listen()
  if (typeof window !== "undefined") {
    const state = (window.history.state as Record<string, unknown> | null) ?? {}
    // A menu that closes to open a page hands its entry over: the page replaces the entry instead
    // of pushing a second one that the closing layer's queued back would then pop.
    const handed = released
    released = null
    if (handed && tokenNow() === handed.token) {
      layer.below = handed.below
      window.history.replaceState({ ...state, [ENTRY]: token }, "")
    } else window.history.pushState({ ...state, [ENTRY]: token }, "")
  }
  return {
    detach: () => {
      const at = layers.indexOf(layer)
      if (at >= 0) layers.splice(at, 1)
      if (layer.popped || typeof window === "undefined") return
      if (tokenNow() !== token) {
        // A layer above still holds the current entry: its step off takes this one too.
        const covered =
          layers.some((above) => above.below === token) ||
          released?.below === token ||
          [...spent.values()].includes(token)
        if (covered) spent.set(token, layer.below)
        return
      }
      // Wait for the effects this commit mounts: an overlay opened in the same turn takes this
      // entry over; otherwise the entry is stepped off once the turn ends.
      const one: Released = { token, below: layer.below }
      released = one
      queueMicrotask(() => stepOff(one))
    },
  }
}

/** Whether the overlay closing now should leave with no transition of its own. */
let closingStill = false
export const overlayClosingStill = () => closingStill

/** Closes the frontmost registered overlay, as a system back press does. Returns whether one was open. */
export function closeTopOverlay(): boolean {
  const top = layers.pop()
  if (!top) return false
  top.close()
  return true
}

/** How many registered overlays are open, for the tests that need the stack's order. */
export function openOverlayCount(): number {
  return layers.length
}

/** A navigation leaves the overlay entries before it adds the destination's entry. */
export function leaveOverlays(still = false): Promise<void> | undefined {
  const top = layers[layers.length - 1]
  if (!top || tokenNow() !== top.token) return
  const leaving = layers.splice(0)
  for (const layer of leaving) layer.popped = true
  return new Promise((resolve) => {
    window.addEventListener("popstate", () => resolve(), { once: true })
    closingStill = still
    try {
      for (const layer of leaving.toReversed()) layer.close()
    } finally {
      closingStill = false
    }
    window.history.go(
      -leaving.length - leaving.reduce((n, layer) => n + spentUnder(layer.below), 0),
    )
  })
}
