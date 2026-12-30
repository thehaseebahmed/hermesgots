import { App } from "@capacitor/app"

import { isNative } from "@/lib/platform"

/**
 * How long the app must have been out of view before coming back counts as waking. Hermes sends a
 * keepalive every 10s, so a shorter absence rarely costs a connection, and the stream's own idle
 * check still covers one that did.
 */
const AWAY_MS = 5_000

/** One event, one announcement: Android's `resume` and the page's `visibilitychange` both say it. */
const AGAIN_MS = 1_000

const listeners = new Set<() => void>()
const leftListeners = new Set<() => void>()
let last = 0
let lastLeft = 0
let hiddenAt: number | undefined

function announce() {
  const now = Date.now()
  if (now - last < AGAIN_MS) return
  last = now
  for (const listener of [...listeners]) listener()
}

function announceLeft() {
  const now = Date.now()
  if (now - lastLeft < AGAIN_MS) return
  lastLeft = now
  for (const listener of [...leftListeners]) listener()
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    hiddenAt ??= Date.now()
    announceLeft()
    return
  }
  const away = hiddenAt === undefined ? 0 : Date.now() - hiddenAt
  hiddenAt = undefined
  lastLeft = 0
  if (away >= AWAY_MS) announce()
})
window.addEventListener("online", () => announce())
if (isNative()) {
  // `resume` is the phone's own word for coming back, with no minimum absence: the webview does not
  // always report its own visibility, and a phone that slept may not count the time towards a
  // timeout that would end the stream. `pause` is its word for leaving. The debounce keeps the
  // page's own edge and the phone's as one.
  void App.addListener("resume", () => announce())
  void App.addListener("pause", () => announceLeft())
}

/**
 * Calls `listener` when the app comes back after a while away (the screen was off, another app was
 * in front) or the network returns. A connection open from before can be dead without anything
 * having noticed, and a phone that slept may not count that time towards the timeout that would end
 * it. Returns the cleanup.
 */
export function onWake(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/**
 * Calls `listener` when the app leaves the screen: the page hidden, or Android's `pause`. The app is
 * still running and its screen is still drawn, so this is the moment a standing that only the visit
 * deserved is put down, rather than the moment the phone comes back to it. Returns the cleanup.
 */
export function onHidden(listener: () => void) {
  leftListeners.add(listener)
  return () => void leftListeners.delete(listener)
}
